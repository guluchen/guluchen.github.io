//! Low-noise detector-history decoding. Compare logical classes first at
//! one physical fault, then at two. The weights here are leading-order
//! coefficients, not a normalized failure probability or exact MAP.
use super::history::{Event, Mask, Site};
use crate::binary::Bits;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Clone)]
struct Term<D> {
    event: Event<D>,
    mass: f64,
    singles: usize,
}
pub(super) struct Block<D> {
    singles: Vec<Term<D>>,
    // Outcomes at the same physical location are mutually exclusive.
    // Subtract their cross terms after aggregating identical signatures.
    exclusive: Vec<Vec<(Event<D>, f64)>>,
}

impl<D: Mask> Block<D> {
    pub fn new(sites: &[Site<D>]) -> Self {
        let mut all = BTreeMap::new();
        let mut exclusive = vec![];
        for site in sites {
            let p = site.rate / site.outcomes.len() as f64;
            let mut within = BTreeMap::new();
            for e in &site.outcomes {
                let s = all.entry(e).or_insert((0.0, 0));
                s.0 += p;
                s.1 += 1;
                if p > 0.0 {
                    *within.entry(e.clone()).or_insert(0.0) += p;
                }
            }
            if within.len() > 1 {
                exclusive.push(within.into_iter().collect());
            }
        }
        Self {
            singles: all
                .into_iter()
                .map(|(e, (mass, singles))| Term {
                    event: e.clone(),
                    mass,
                    singles,
                })
                .collect(),
            exclusive,
        }
    }
}

#[derive(Default, Clone, Copy, Serialize, serde::Deserialize)]
pub(super) struct Cost {
    pub single_outcomes: usize,
    pub single_failures: usize,
    pub ambiguous_keys: usize,
    pub single_mass: f64,
    pub pair_mass: f64,
    pub signature_count: usize,
    pub pair_inputs: usize,
    pub pair_truncated: bool,
}

#[derive(Default, Clone, Copy)]
struct Vote {
    logical: Bits,
    mass: f64,
    single: usize,
    pair: f64,
}

impl Vote {
    fn rank(&self) -> (bool, i64, usize, i64, std::cmp::Reverse<Bits>) {
        // Floating sums that differ only in their last few bits are ties.
        (
            self.single > 0,
            quantize(self.mass),
            self.single,
            quantize(self.pair),
            std::cmp::Reverse(self.logical),
        )
    }
}
pub(super) fn quantize(x: f64) -> i64 {
    (x * 1.0e14).round() as i64
}

#[derive(Default)]
pub(super) struct Decoder<D> {
    lookup: HashMap<D, Vote>,
    first: Vec<Term<D>>,
    by_detector: Vec<Vec<usize>>,
    pivots: HashMap<usize, Event<D>>,
    extra: HashMap<D, (Bits, bool)>,
}

// Ranking only needs keys with competing logical classes. Fold the detector
// bits linearly, so a pair's bucket can be computed from its two indices.
// Bucket collisions only cause extra work. All competing keys are compared
// and scored using their full, uncompressed detector and observable bits.
struct Conflicts {
    buckets: Vec<u8>,
    tags: Vec<(usize, Bits)>,
}
impl Conflicts {
    fn new<D: Mask>(terms: &[Term<D>], active: &[usize]) -> Self {
        let size = (active.len() * active.len() * 4)
            .next_power_of_two()
            .clamp(4096, 1 << 20);
        let mut buckets = vec![0; size];
        let tags = terms
            .iter()
            .map(|t| (Self::tag(t.event.d.folded(), size), t.event.logical))
            .collect::<Vec<_>>();
        let mut mark = |i: usize, l: Bits| {
            let label = if l < 254 { 1 + l as u8 } else { u8::MAX };
            let b = &mut buckets[i];
            if *b == 0 {
                *b = label;
            } else if *b != label {
                *b = u8::MAX;
            }
        };
        mark(0, 0);
        for &(i, l) in &tags {
            mark(i, l);
        }
        for (j, &b) in active.iter().enumerate() {
            let (key, label) = tags[b];
            for &a in &active[..j] {
                mark(tags[a].0 ^ key, tags[a].1 ^ label);
            }
        }
        Self { buckets, tags }
    }

    fn tag(mut v: u64, size: usize) -> usize {
        // Xorshifts keep the projection linear over GF(2).
        v ^= v >> 19;
        v ^= v << 17;
        v ^= v >> 31;
        v ^= v >> 11;
        (v as usize) & (size - 1)
    }
    fn relevant(&self, a: usize, b: usize) -> bool {
        self.buckets[self.tags[a].0 ^ self.tags[b].0] == u8::MAX
    }
    fn keep<D: Mask>(&self, a: &Event<D>, b: &Event<D>) -> bool {
        self.buckets[Self::tag(a.d.folded() ^ b.d.folded(), self.buckets.len())] == u8::MAX
    }
}

pub(super) fn evaluate<D: Mask>(
    blocks: [&Block<D>; 3],
    cap: usize,
    mut decoder: Option<&mut Decoder<D>>,
) -> Cost {
    let mut score = Cost::default();
    let mut all = BTreeMap::new();
    for b in blocks {
        for t in &b.singles {
            let s = all.entry(&t.event).or_insert((0.0, 0));
            s.0 += t.mass;
            s.1 += t.singles;
        }
    }
    score.signature_count = all.len();
    let mut terms: Vec<_> = all
        .into_iter()
        .map(|(e, (mass, singles))| Term {
            event: e.clone(),
            mass,
            singles,
        })
        .collect();
    // Leading-order screening can be bounded on large layouts. Never
    // prune the single-fault audit, including zero-rate Pauli outcomes.
    let mut active: Vec<_> = terms
        .iter()
        .enumerate()
        .filter(|(_, t)| t.mass > 0.0)
        .map(|(i, _)| i)
        .collect();
    let truncated = active.len() > cap;
    if cap == 0 {
        active.clear();
    } else if truncated {
        active.sort_by_key(|&i| std::cmp::Reverse(quantize(terms[i].mass)));
        active.truncate(cap);
    }
    score.pair_inputs = active.len();
    score.pair_truncated = truncated;
    let allowed = truncated.then(|| {
        active
            .iter()
            .map(|&i| terms[i].event.clone())
            .collect::<HashSet<_>>()
    });
    if let Some(dec) = decoder.as_mut() {
        dec.index(&terms);
    }
    let collisions =
        (decoder.is_none() && active.len() > 32).then(|| Conflicts::new(&terms, &active));
    if collisions.is_none() {
        terms.reserve(active.len() * active.len() / 2);
    }
    for (j, &b) in active.iter().enumerate() {
        for &a in &active[..j] {
            if collisions.as_ref().is_some_and(|c| !c.relevant(a, b)) {
                continue;
            }
            terms.push(Term {
                event: terms[a].event.xor(&terms[b].event),
                mass: terms[a].mass * terms[b].mass,
                singles: 0,
            });
        }
    }
    for block in blocks {
        if active.is_empty() {
            break;
        }
        for site in &block.exclusive {
            for (j, (b, q)) in site.iter().enumerate() {
                if allowed.as_ref().is_some_and(|s| !s.contains(b)) {
                    continue;
                }
                for (a, p) in &site[..j] {
                    if collisions.as_ref().is_some_and(|c| !c.keep(a, b)) {
                        continue;
                    }
                    if allowed.as_ref().is_some_and(|s| !s.contains(a)) {
                        continue;
                    }
                    terms.push(Term {
                        event: a.xor(b),
                        mass: -p * q,
                        singles: 0,
                    });
                }
            }
        }
    }
    // Two identical signatures cancel and never contribute to failure.
    terms.sort_unstable_by(|a, b| a.event.cmp(&b.event));
    let mut i = 0;
    while i < terms.len() {
        let key = &terms[i].event.d;
        let mut best = Vote::default();
        let mut total = Vote::default();
        let clear = key == &D::default();
        let mut classes = usize::from(clear);
        while i < terms.len() && terms[i].event.d == *key {
            let e = &terms[i].event;
            let mut v = Vote {
                logical: e.logical,
                ..Vote::default()
            };
            while i < terms.len() && &terms[i].event == e {
                let t = &terms[i];
                if t.singles > 0 {
                    v.mass += t.mass;
                    v.single += t.singles;
                } else {
                    v.pair += t.mass;
                }
                i += 1;
            }
            v.pair = v.pair.max(0.0);
            if v.single > 0 && (!clear || e.logical != 0) {
                classes += 1;
            }
            total.mass += v.mass;
            total.single += v.single;
            total.pair += v.pair;
            if (clear && e.logical == 0) || (!clear && v.rank() > best.rank()) {
                best = v;
            }
        }
        if classes > 1 {
            score.ambiguous_keys += 1;
        }
        score.single_outcomes += total.single;
        score.single_failures += total.single - best.single;
        score.single_mass += (total.mass - best.mass).max(0.0);
        score.pair_mass += (total.pair - best.pair).max(0.0);
        if let Some(dec) = decoder.as_mut() {
            if best.single != 0 || best.pair > 0.0 || clear {
                dec.lookup.insert(key.clone(), best);
            }
        }
    }
    score
}

impl<D: Mask> Decoder<D> {
    pub fn keys(&self) -> usize {
        self.lookup.len()
    }

    fn index(&mut self, singles: &[Term<D>]) {
        self.first = singles
            .iter()
            .filter(|t| t.mass > 0.0 && t.event.d != D::default())
            .cloned()
            .collect();
        self.first
            .sort_by_key(|t| std::cmp::Reverse(quantize(t.mass)));
        for (j, t) in self.first.iter().enumerate() {
            for v in t.event.d.positions() {
                if v >= self.by_detector.len() {
                    self.by_detector.resize_with(v + 1, Vec::new);
                }
                self.by_detector[v].push(j);
            }
            // A weighted column basis supplies a last-resort, syndrome-
            // consistent correction for larger histories.
            let mut e = t.event.clone();
            while let Some(&v) = e.d.positions().first() {
                if let Some(p) = self.pivots.get(&v) {
                    e = e.xor(p);
                } else {
                    self.pivots.insert(v, e);
                    break;
                }
            }
        }
    }

    /// Condition on one fired detector. Try likely faults touching it,
    /// decoding the remainder from the table. On longer histories peel
    /// the best reduction and repeat. This is approximate beyond pairs.
    fn extended(&self, key: &D) -> (Bits, bool) {
        let mut d = key.clone();
        let mut l = 0;
        for _ in 0..8 {
            let positions = d.positions();
            let Some(candidates) = positions
                .iter()
                .filter_map(|&i| self.by_detector.get(i))
                .min_by_key(|v| v.len())
            else {
                break;
            };
            let mut votes = BTreeMap::new();
            let mut next = None;
            let mut min = d.weight();
            for &j in candidates.iter().take(128) {
                let t = &self.first[j];
                let rest = d.xor(&t.event.d);
                if let Some(v) = self.lookup.get(&rest) {
                    let w = t.mass * if v.single != 0 { v.mass } else { v.pair };
                    if w > 0.0 {
                        *votes.entry(v.logical ^ t.event.logical).or_insert(0.0) += w;
                    }
                }
                let weight = rest.weight();
                if weight < min {
                    next = Some((rest, l ^ t.event.logical));
                    min = weight;
                }
            }
            if let Some((correction, _)) = votes
                .into_iter()
                .max_by(|a, b| a.1.total_cmp(&b.1).then_with(|| b.0.cmp(&a.0)))
            {
                return (l ^ correction, false);
            }
            let Some((rest, logical)) = next else {
                break;
            };
            d = rest;
            l = logical;
        }
        while let Some(&v) = d.positions().first() {
            let Some(p) = self.pivots.get(&v) else {
                return (0, true);
            };
            d = d.xor(&p.d);
            l ^= p.logical;
        }
        (l, false)
    }

    /// Only the detector key is available to the decoder. The sampler
    /// compares the prediction to the actual observable separately.
    pub fn predict(&mut self, key: &D) -> (Bits, bool, bool) {
        if let Some(v) = self.lookup.get(key) {
            return (v.logical, false, false);
        }
        if let Some(&(l, miss)) = self.extra.get(key) {
            return (l, true, miss);
        }
        let result = self.extended(key);
        if self.extra.len() < 65536 {
            self.extra.insert(key.clone(), result);
        }
        (result.0, true, result.1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fast_screen_matches_every_pair_of_distinct_physical_locations() {
        let mut rng = fastrand::Rng::with_seed(73);
        for logical_bits in [1, 3, 9] {
            let sites = (0..20)
                .map(|i| {
                    let outcomes = (0..[1, 3, 15][i % 3])
                        .map(|_| Event {
                            d: (rng.u128(..1024) << 72) | rng.u128(..4),
                            logical: rng.u128(..1 << logical_bits),
                        })
                        .collect();
                    Site {
                        rate: [0.001, 0.00001, 0.002, 0.0][i % 4],
                        outcomes,
                    }
                })
                .collect::<Vec<Site<Bits>>>();
            let blocks = [
                Block::new(&sites[..5]),
                Block::new(&sites[5..11]),
                Block::new(&sites[11..]),
            ];
            let quick = evaluate(blocks.each_ref(), 768, None);
            assert!(quick.pair_inputs > 32);
            let mut decoder = Decoder::default();
            let full = evaluate(blocks.each_ref(), 768, Some(&mut decoder));
            assert_eq!(full.single_failures, quick.single_failures);
            assert_eq!(full.ambiguous_keys, quick.ambiguous_keys);
            assert!((full.single_mass - quick.single_mass).abs() < 1e-14);
            assert!((full.pair_mass - quick.pair_mass).abs() < 1e-14);
            let (mut one, mut two) = (0., 0.);
            for (j, s) in sites.iter().enumerate() {
                for a in &s.outcomes {
                    let w = s.rate / s.outcomes.len() as f64;
                    if decoder.predict(&a.d).0 != a.logical {
                        one += w;
                    }
                    for t in &sites[..j] {
                        for b in &t.outcomes {
                            let e = a.xor(b);
                            if decoder.predict(&e.d).0 != e.logical {
                                two += w * t.rate / t.outcomes.len() as f64;
                            }
                        }
                    }
                }
            }
            assert!((one - quick.single_mass).abs() < 1e-14);
            assert!((two - quick.pair_mass).abs() < 1e-14);
            let capped = evaluate(blocks.each_ref(), 37, None);
            let truth = evaluate(blocks.each_ref(), 37, Some(&mut Decoder::default()));
            assert!(capped.pair_truncated);
            assert_eq!(capped.single_outcomes, full.single_outcomes);
            assert!((truth.pair_mass - capped.pair_mass).abs() < 1e-14);
        }
    }

    #[test]
    fn late_flag_bits_do_not_alias_and_many_faults_get_an_explicit_prediction() {
        let mut sites = vec![];
        let mut many = Vec::<u64>::new();
        for i in [0, 64, 127, 128, 192, 384, 512] {
            let mut d = Vec::<u64>::new();
            d.flip(i);
            many.flip(i);
            sites.push(Site {
                rate: 0.001,
                outcomes: vec![Event { d, logical: 1 }],
            });
        }
        let mut decoder = Decoder::default();
        let block = Block::new(&sites);
        let audit = evaluate([&block; 3], 256, Some(&mut decoder));
        assert_eq!(audit.single_failures, 0);
        assert_eq!(audit.signature_count, 7);
        assert_eq!(decoder.predict(&many), (1, true, false));
        many.flip(193);
        assert_eq!(decoder.predict(&many), (0, true, true));
    }
}

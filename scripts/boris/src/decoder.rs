//! Lookup by (raised flags, *opposite* check syndrome) in one sector.
use super::binary::{bit, indices, mask, parity, Bits, Span};
use super::events::{self, Event};
use super::flags::{Flag, Plan};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

// Boris uses fixed-size sector masks. A Basic round can collect many more
// flag measurements than it has data columns, especially with bridge reuse.
pub(super) trait FlagKey: Clone + Eq + Default + std::hash::Hash {
    fn is_clear(&self) -> bool;
    fn positions(&self) -> Vec<usize>;
    fn include(&mut self, other: Self);
}
impl FlagKey for Bits {
    fn is_clear(&self) -> bool {
        *self == 0
    }
    fn positions(&self) -> Vec<usize> {
        indices(*self)
    }
    fn include(&mut self, other: Self) {
        *self |= other;
    }
}

struct Entry<F> {
    flags: F,
    syndrome: Bits,
    correction: Bits,
    sources: Vec<Value>,
}

// Unflagged minimum weight is over data columns plus distinct additional
// single-fault syndromes. Traverse equal-cost paths in input-column order.
// For unusually high rank switch to iterative deepening to bound memory.
pub(super) struct Minimum {
    columns: Vec<(Bits, Bits)>,
    reachable: Span,
    paths: HashMap<Bits, Bits>,
    queue: VecDeque<Bits>,
}

impl Minimum {
    pub fn data_only(n: usize, checks: &[Bits]) -> Self {
        Self::new::<Bits>(n, checks, &[], false)
    }

    fn new<F: FlagKey>(n: usize, checks: &[Bits], entries: &[Entry<F>], extended: bool) -> Self {
        let mut seen = HashSet::from([0]);
        let mut columns = Vec::new();
        for q in 0..n {
            let s = parity(checks, bit(q));
            if seen.insert(s) {
                columns.push((s, bit(q)));
            }
        }
        if extended {
            for e in entries {
                if e.flags.is_clear() && seen.insert(e.syndrome) {
                    columns.push((e.syndrome, e.correction));
                }
            }
        }
        let reachable = Span::new(&columns.iter().map(|p| p.0).collect::<Vec<_>>());
        Self {
            columns,
            reachable,
            paths: HashMap::from([(0, 0)]),
            queue: VecDeque::from([0]),
        }
    }

    pub fn correction(&mut self, syndrome: Bits) -> Option<Bits> {
        if self.reachable.reduce(syndrome) != 0 {
            return None;
        }
        while !self.paths.contains_key(&syndrome) {
            if self.paths.len() >= 1 << 18 {
                return (1..=self.columns.len())
                    .find_map(|w| Self::exact(&self.columns, w, syndrome));
            }
            let s = self.queue.pop_front()?;
            let base = self.paths[&s];
            for &(col, err) in &self.columns {
                let t = s ^ col;
                if let std::collections::hash_map::Entry::Vacant(e) = self.paths.entry(t) {
                    e.insert(base ^ err);
                    self.queue.push_back(t);
                }
            }
        }
        self.paths.get(&syndrome).copied()
    }

    fn exact(cols: &[(Bits, Bits)], left: usize, s: Bits) -> Option<Bits> {
        if left == 0 {
            return (s == 0).then_some(0);
        }
        (0..=cols.len().checked_sub(left)?).find_map(|i| {
            Self::exact(&cols[i + 1..], left - 1, s ^ cols[i].0).map(|e| e ^ cols[i].1)
        })
    }
}

pub(super) struct Rules {
    pub extended: bool,
    pub backprop: bool,
    pub detect: bool,
    pub dangerous: bool,
}

pub(super) struct Decoder<'a, F = Bits> {
    pub n: usize,
    pub checks: &'a [Bits],
    pub flags: &'a [Flag],
    pub stab: Span,
    d: usize,
    events: Vec<Event<F>>,
    entries: Vec<Entry<F>>,
    index: HashMap<(F, Bits), usize>,
    conflicts: Vec<Value>,
    rules: Rules,
    minimum: Minimum,
}

impl<'a> Decoder<'a> {
    pub fn new(
        n: usize,
        checks: &'a [Bits],
        order: &[Vec<usize>],
        flags: &'a [Flag],
        d: usize,
        rules: Rules,
    ) -> Self {
        let stab = Span::new(&order.iter().map(|v| mask(v)).collect::<Vec<_>>());
        let events = events::enumerate(n, order, flags, rules.backprop);
        Self::from_events(n, checks, stab, flags, d, rules, events)
    }
}

impl<'a, F: FlagKey> Decoder<'a, F> {
    pub fn from_events(
        n: usize,
        checks: &'a [Bits],
        stab: Span,
        flags: &'a [Flag],
        d: usize,
        rules: Rules,
        events: Vec<Event<F>>,
    ) -> Self {
        let harmless: HashSet<_> = std::iter::once(0)
            .chain((0..n).map(|q| stab.reduce(bit(q))))
            .collect();
        let mut entries = Vec::<Entry<F>>::new();
        let mut index = HashMap::new();
        let mut conflicts = vec![];
        for ev in &events {
            if rules.dangerous && !ev.raised.is_clear() && harmless.contains(&stab.reduce(ev.error))
            {
                continue;
            }
            let syndrome = parity(checks, ev.error);
            let i = *index
                .entry((ev.raised.clone(), syndrome))
                .or_insert_with(|| {
                    let i = entries.len();
                    entries.push(Entry {
                        flags: ev.raised.clone(),
                        syndrome,
                        correction: ev.error,
                        sources: vec![],
                    });
                    i
                });
            let e = &mut entries[i];
            e.sources.push(ev.source.clone());
            if stab.reduce(e.correction ^ ev.error) != 0 {
                let mut other = ev.error;
                if other.count_ones() < e.correction.count_ones() {
                    std::mem::swap(&mut e.correction, &mut other);
                }
                conflicts.push(
                    json!({"flags":ev.raised.positions(), "syndrome":indices(syndrome),
                    "kept":indices(e.correction), "other":indices(other), "source":ev.source}),
                );
            }
        }
        let minimum = Minimum::new(n, checks, &entries, rules.extended);
        Self {
            n,
            checks,
            flags,
            stab,
            d,
            events,
            entries,
            index,
            conflicts,
            rules,
            minimum,
        }
    }

    pub fn ambiguous_keys(&self) -> usize {
        self.conflicts
            .iter()
            .map(|e| (&e["flags"], &e["syndrome"]))
            .collect::<HashSet<_>>()
            .len()
    }

    /// Basic circuits identify flags by acquisition bit, without Boris intervals.
    pub fn basic_table(&self) -> Vec<Value> {
        self.entries
            .iter()
            .map(|e| {
                json!({
                    "flags":e.flags.positions(), "syndrome":indices(e.syndrome),
                    "correction":indices(e.correction)
                })
            })
            .collect()
    }

    pub fn decode(&mut self, flags: F, s: Bits) -> Option<Bits> {
        if !flags.is_clear() {
            if let Some(&i) = self.index.get(&(flags, s)) {
                return Some(self.entries[i].correction);
            }
            if self.rules.detect && !self.rules.dangerous {
                return None;
            }
        }
        if self.rules.detect && s == 0 {
            return Some(0);
        }
        if self.rules.extended || self.rules.detect {
            if let Some(&i) = self.index.get(&(F::default(), s)) {
                return Some(self.entries[i].correction);
            }
        }
        if self.rules.detect {
            return None;
        }
        self.minimum.correction(s)
    }
}

impl Decoder<'_> {
    fn single(&mut self) -> (Value, Vec<Value>) {
        let mut stats = BTreeMap::new();
        let mut failures = Vec::new();
        for i in 0..self.events.len() {
            let ev = &self.events[i];
            let (raised, error, name) = (ev.raised, ev.error, ev.kind);
            let correction = self.decode(raised, parity(self.checks, error));
            let count = stats.entry(name).or_insert([0usize; 2]);
            count[0] += 1;
            if correction.is_some_and(|v| self.stab.reduce(v ^ error) == 0) {
                count[1] += 1;
            } else {
                failures.push(
                    json!({"source":self.events[i].source, "flags":indices(raised),
                    "error":indices(error),"correction":correction.map(indices)}),
                );
            }
        }
        let counts = stats
            .into_iter()
            .map(|(name, [total, ok])| (name.to_string(), json!({"events":total,"corrected":ok})))
            .collect();
        (Value::Object(counts), failures)
    }

    fn pairs(&mut self) -> Value {
        let (mut corrected, mut detected, mut logical) = (0usize, 0usize, 0usize);
        let mut examples = vec![];
        let syndromes: Vec<_> = self
            .events
            .iter()
            .map(|e| parity(self.checks, e.error))
            .collect();
        for i in 0..self.events.len() {
            for j in i + 1..self.events.len() {
                let a = &self.events[i];
                let b = &self.events[j];
                let (raised, error) = (a.raised ^ b.raised, a.error ^ b.error);
                let Some(c) = self.decode(raised, syndromes[i] ^ syndromes[j]) else {
                    detected += 1;
                    continue;
                };
                if self.stab.reduce(error ^ c) == 0 {
                    corrected += 1;
                } else {
                    logical += 1;
                    if examples.len() < 20 {
                        examples.push(json!({"faults":[self.events[i].source,self.events[j].source],
                            "flags":indices(raised),"error":indices(error),"correction":indices(c)}));
                    }
                }
            }
        }
        json!({"pairs":corrected+detected+logical,"corrected":corrected,"detected":detected,
               "logical":logical,"examples":examples})
    }

    pub fn report(&mut self, plan: &Plan) -> Value {
        let (counts, failures) = self.single();
        let pairs = self.pairs();
        let ok = plan.d_fext == self.d
            && plan.brute.is_none_or(|b| b >= self.d)
            && failures.is_empty()
            && self.conflicts.is_empty()
            && (self.d < 4 || pairs["logical"] == 0);
        let mut flagged = vec![];
        let mut bare = vec![];
        for entry in &self.entries {
            let mut row = json!({"syndrome": indices(entry.syndrome),
                "correction":indices(entry.correction), "sources":entry.sources});
            if entry.flags == 0 {
                bare.push(row);
            } else {
                row["flags"] = json!(indices(entry.flags)
                    .iter()
                    .map(|&i| self.flags[i])
                    .collect::<Vec<_>>());
                flagged.push(row);
            }
        }
        json!({"d_code":self.d,"d_ext":plan.d_ext,"d_fext":plan.d_fext,
            "flags":self.flags, "unflagged_rule": if self.rules.extended {"extended"} else {"plain"},
            "miss_rule": if self.rules.detect {"detect"} else {"mw"},
            "table_rule": if self.rules.dangerous {"dangerous"} else {"all"},
            "flag_table":flagged, "unflagged_table": self.rules.extended.then_some(bare),
            "conflicts":self.conflicts,
            "verification":{"counts":counts,"failures":failures,"pairs":pairs,"ok":ok,
                (format!("brute_force_K{}",self.d-1)):plan.brute}})
    }
}

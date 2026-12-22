//! Exact interval placement for sector distance three or four.
//!
//! The largest relevant failure uses three faults. Enumerating these
//! small witnesses and solving the resulting minimum multicover avoids a
//! second SAT runtime in the browser. No flags are required for failures
//! with raw weight at least d_code.

use super::binary::{bit, mask, parity, Bits};
use super::{placement::Code, Sectors};
use anyhow::{bail, ensure, Result};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(super) struct Flag(pub usize, pub usize, pub usize);

impl Flag {
    pub fn covers(self, c: usize, location: usize) -> bool {
        self.0 == c && self.1 < location && location < self.2
    }
}

#[derive(Debug)]
pub(super) struct Plan {
    pub flags: Vec<Flag>,
    pub d_ext: usize,
    pub d_fext: usize,
    pub brute: Option<usize>,
}

#[derive(Clone, Copy)]
struct Column {
    syndrome: Bits,
    logical: Bits,
    // The two possible locations for a hook begin at this odd position.
    hook: Option<(usize, usize)>,
}

fn columns(n: usize, order: &[Vec<usize>], checks: &[Bits], dual: &[Bits]) -> Vec<Column> {
    let column = |e, hook| Column {
        syndrome: parity(checks, e),
        logical: parity(dual, e),
        hook,
    };
    let mut out = (0..n).map(|q| column(bit(q), None)).collect::<Vec<_>>();
    for (c, row) in order.iter().enumerate() {
        // Never drop a suffix that is equivalent to a weight-one error.
        for i in 1..row.len() {
            out.push(column(mask(&row[i..]), Some((c, 2 * i + 1))));
        }
    }
    out
}

// Enumerate distinct columns in increasing order. Only the syndrome
// bucket cancelling the prefix can complete it to a logical error.
fn failures(cols: &[Column], d: usize, mut visit: impl FnMut(&[usize])) {
    let mut by_syndrome: HashMap<Bits, Vec<usize>> = HashMap::new();
    for (i, col) in cols.iter().enumerate() {
        by_syndrome.entry(col.syndrome).or_default().push(i);
    }
    let mut finish = |prefix: &[usize], s: Bits, l: Bits| {
        let start = prefix.last().map_or(0, |&q| q + 1);
        if let Some(bucket) = by_syndrome.get(&s) {
            for &k in &bucket[bucket.partition_point(|&q| q < start)..] {
                if l == cols[k].logical {
                    continue;
                }
                let mut ids = [k; 3];
                ids[..prefix.len()].copy_from_slice(prefix);
                visit(&ids[..=prefix.len()]);
            }
        }
    };
    finish(&[], 0, 0);
    for (i, a) in cols.iter().enumerate() {
        finish(&[i], a.syndrome, a.logical);
        if d == 4 {
            for (j, b) in cols.iter().enumerate().skip(i + 1) {
                finish(&[i, j], a.syndrome ^ b.syndrome, a.logical ^ b.logical);
            }
        }
    }
}

fn realizations(cols: &[Column], ids: &[usize], mut visit: impl FnMut(&[(usize, usize)])) {
    let mut locs = [(0, 0); 3];
    let mut count = 0;
    for &i in ids {
        if let Some(hook) = cols[i].hook {
            locs[count] = hook;
            count += 1;
        }
    }
    for choices in 0..(1 << count) {
        let mut s = locs;
        for (j, loc) in s[..count].iter_mut().enumerate() {
            loc.1 += (choices >> j) & 1;
        }
        visit(&s[..count]);
    }
}

fn fires(f: Flag, locations: &[(usize, usize)]) -> bool {
    let mut parity = false;
    for &(c, l) in locations {
        if c == f.0 && (l == f.1 || l == f.2) {
            return false;
        }
        parity ^= f.covers(c, l);
    }
    parity
}

struct Requirement {
    choices: Vec<usize>,
    count: usize,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    Free,
    In,
    Out,
}

struct Cover<'a> {
    requirements: &'a [Requirement],
    state: Vec<State>,
    best: Option<Vec<usize>>,
}

impl Cover<'_> {
    // Branch on a tight requirement. A collection of disjoint unresolved
    // requirements gives a lower bound on additional flags.
    fn search(&mut self, selected: &mut Vec<usize>, fits: &mut impl FnMut(&[usize]) -> bool) {
        let limit = self.best.as_ref().map_or(self.state.len() + 1, Vec::len);
        if selected.len() >= limit {
            return;
        }
        let mut pivot = None;
        let mut slack = usize::MAX;
        let mut bound = selected.len();
        let mut marked = vec![false; self.state.len()];
        let mut score = vec![0usize; self.state.len()];
        for q in self.requirements {
            let mut need = q.count;
            let mut open = 0;
            let mut disjoint = true;
            for &v in &q.choices {
                match self.state[v] {
                    State::In => need = need.saturating_sub(1),
                    State::Out => (),
                    State::Free => {
                        open += 1;
                        disjoint &= !marked[v];
                    }
                }
            }
            if need == 0 {
                continue;
            }
            if open < need {
                return;
            }
            if disjoint {
                bound += need;
                if bound >= limit {
                    return;
                }
            }
            for &v in &q.choices {
                score[v] += 1;
                if disjoint {
                    marked[v] = true;
                }
            }
            if open - need < slack {
                pivot = Some(q);
                slack = open - need;
            }
        }
        let Some(rule) = pivot else {
            self.best = Some(selected.clone());
            return;
        };
        let v = rule
            .choices
            .iter()
            .copied()
            .filter(|&v| self.state[v] == State::Free)
            .max_by_key(|&v| (score[v], std::cmp::Reverse(v)))
            .expect("positive unmet demand");
        self.state[v] = State::In;
        selected.push(v);
        if fits(selected) {
            self.search(selected, fits);
        }
        selected.pop();
        if slack > 0 && self.best.as_ref().is_none_or(|best| bound < best.len()) {
            self.state[v] = State::Out;
            self.search(selected, fits);
        }
        self.state[v] = State::Free;
    }
}

fn problem(cols: &[Column], order: &[Vec<usize>], d: usize) -> (Vec<Flag>, Vec<Requirement>) {
    let mut candidates = Vec::new();
    let mut ranges = Vec::new();
    for (c, row) in order.iter().enumerate() {
        let start = candidates.len();
        for a in (3..2 * row.len()).step_by(2) {
            for b in (a + 2..2 * row.len()).step_by(2) {
                candidates.push(Flag(c, a, b));
            }
        }
        ranges.push(start..candidates.len());
    }
    let mut demands = BTreeMap::<Vec<usize>, usize>::new();
    failures(cols, d, |ids| {
        if ids.len() >= d {
            return;
        }
        realizations(cols, ids, |s| {
            let mut cover = vec![];
            for (i, &(c, _)) in s.iter().enumerate() {
                if !s[..i].iter().any(|&(prev, _)| prev == c) {
                    cover.extend(ranges[c].clone().filter(|&j| fires(candidates[j], s)));
                }
            }
            cover.sort_unstable();
            let q = demands.entry(cover).or_default();
            *q = (*q).max(d - ids.len());
        });
    });
    let mut requirements: Vec<_> = demands
        .into_iter()
        .map(|(choices, count)| Requirement { choices, count })
        .collect();
    requirements.sort_by_key(|r| r.choices.len());
    (candidates, requirements)
}

fn minimum(cols: &[Column], order: &[Vec<usize>], d: usize) -> Result<Vec<Flag>> {
    let (candidates, requirements) = problem(cols, order, d);
    let mut solver = Cover {
        requirements: &requirements,
        state: vec![State::Free; candidates.len()],
        best: None,
    };
    solver.search(&mut Vec::new(), &mut |_| true);
    let Some(mut best) = solver.best else {
        bail!("No interval flag set reaches distance {d} for this order");
    };
    best.sort_unstable();
    Ok(best.into_iter().map(|i| candidates[i]).collect())
}

// Once bare distance is maximized, spend the available flag sites on
// protecting the weaker sector first. X and Z compete for physical sites.
pub(super) fn fit(
    code: &Code,
    order: &Sectors<Vec<Vec<usize>>>,
    logical: &Sectors<Vec<Bits>>,
    full: (usize, usize),
    bare: (usize, usize),
) -> Sectors<Vec<Flag>> {
    let cx = columns(code.n, &order.x, &code.rows.z, &logical.z);
    let cz = columns(code.n, &order.z, &code.rows.x, &logical.x);
    let mut targets: Vec<_> = (bare.0..=full.0)
        .flat_map(|x| (bare.1..=full.1).map(move |z| (x, z)))
        .collect();
    targets.sort_by_key(|&(x, z)| std::cmp::Reverse((x.min(z), x + z)));
    let mut cache = HashMap::new();
    let mut best: Option<(usize, usize, Sectors<Vec<Flag>>)> = None;
    for (x, z) in targets {
        let score = (x.min(z), x + z);
        if best.as_ref().is_some_and(|(a, b, _)| (*a, *b) > score) {
            break;
        }
        let (xs, mut rules) = problem(&cx, &order.x, x);
        let (zs, other) = problem(&cz, &order.z, z);
        rules.extend(other.into_iter().map(|mut r| {
            for i in &mut r.choices {
                *i += xs.len();
            }
            r
        }));
        let split = |ids: &[usize]| {
            let mut f = Sectors::<Vec<Flag>>::default();
            for &i in ids {
                if i < xs.len() {
                    f.x.push(xs[i]);
                } else {
                    f.z.push(zs[i - xs.len()]);
                }
            }
            f
        };
        let mut solver = Cover {
            requirements: &rules,
            state: vec![State::Free; xs.len() + zs.len()],
            best: None,
        };
        solver.search(&mut Vec::new(), &mut |selected| {
            let flags = split(selected);
            if flags.x.len() > 128 || flags.z.len() > 128 {
                return false;
            }
            let mut counts = vec![0usize; order.x.len() + order.z.len()];
            for f in &flags.x {
                counts[f.0] += 1;
            }
            for f in &flags.z {
                counts[order.x.len() + f.0] += 1;
            }
            // Adding more required flag slots cannot rescue a failed binding.
            *cache
                .entry(counts)
                .or_insert_with(|| code.mapping(&flags).is_ok())
        });
        if let Some(mut ids) = solver.best {
            if best
                .as_ref()
                .is_none_or(|(_, _, b)| ids.len() < b.x.len() + b.z.len())
            {
                ids.sort_unstable();
                best = Some((score.0, score.1, split(&ids)));
            }
        }
    }
    // The empty plan always implements the optimized bare distances.
    best.map(|(_, _, f)| f).unwrap_or_default()
}

// Independent check over location columns as in the reference brute-force
// check. Here both locations for the same suffix are distinct columns.
fn brute(cols: &[Column], flags: &[Flag], d: usize) -> Option<usize> {
    let mut locs = vec![];
    let mut fired = vec![];
    for &col in cols {
        let mut add = |f| {
            locs.push(col);
            fired.push(f);
        };
        if let Some((c, start)) = col.hook {
            for loc in [start, start + 1] {
                add(raised(flags, c, loc));
            }
        } else {
            add(0);
        }
    }
    let mut best = None;
    failures(&locs, d, |ids| {
        let net = ids.iter().fold(0, |v, &i| v ^ fired[i]);
        let cost = ids.len() + net.count_ones() as usize;
        best = Some(best.map_or(cost, |v: usize| v.min(cost)));
    });
    best
}

pub(super) fn raised(flags: &[Flag], c: usize, loc: usize) -> Bits {
    flags.iter().enumerate().fold(0, |mask, (i, f)| {
        if f.covers(c, loc) {
            mask | bit(i)
        } else {
            mask
        }
    })
}

pub(super) fn synthesize(
    n: usize,
    order: &[Vec<usize>],
    checks: &[Bits],
    dual: &[Bits],
    d: usize,
    given: Option<&[Flag]>,
) -> Result<Plan> {
    let cols = columns(n, order, checks, dual);
    let flags = match given {
        Some(fs) => {
            let mut seen = HashSet::new();
            for &f @ Flag(c, a, b) in fs {
                ensure!(
                    c < order.len()
                        && a >= 3
                        && a < b
                        && b < 2 * order[c].len()
                        && a % 2 == 1
                        && b % 2 == 1
                        && seen.insert(f),
                    "Invalid or duplicate interval {f:?}"
                );
            }
            fs.to_vec()
        }
        None => minimum(&cols, order, d)?,
    };
    ensure!(
        flags.len() <= Bits::BITS as usize,
        "This implementation supports up to 128 flags per sector"
    );
    let mut d_ext = d;
    let mut d_fext = d;
    failures(&cols, d, |ids| {
        d_ext = d_ext.min(ids.len());
        realizations(&cols, ids, |s| {
            let net = s.iter().fold(0, |v, &(c, l)| v ^ raised(&flags, c, l));
            d_fext = d_fext.min(ids.len() + net.count_ones() as usize);
        });
    });
    let brute = brute(&cols, &flags, d);
    Ok(Plan {
        flags,
        d_ext,
        d_fext,
        brute,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cover_matches_exhaustive_subsets() {
        // Include overlapping demands, requirements with no choices,
        // impossible demands and equal optima.
        let mut random = fastrand::Rng::with_seed(42);
        for _ in 0..1000 {
            let n = random.usize(1..=9);
            let requirements: Vec<_> = (0..random.usize(0..=12))
                .map(|_| Requirement {
                    choices: (0..n).filter(|_| random.bool()).collect(),
                    count: random.usize(1..=3),
                })
                .collect();
            let mut solver = Cover {
                requirements: &requirements,
                state: vec![State::Free; n],
                best: None,
            };
            solver.search(&mut Vec::new(), &mut |_| true);
            let valid = |subset: &usize| {
                requirements.iter().all(|r| {
                    r.choices
                        .iter()
                        .filter(|&&i| subset & (1 << i) != 0)
                        .count()
                        >= r.count
                })
            };
            let optimum = (0..1 << n).filter(valid).map(usize::count_ones).min();
            let found = solver.best.map(|solution| {
                let mask = solution.iter().fold(0, |m, i| m | (1 << i));
                assert!(valid(&mask));
                solution.len() as u32
            });
            assert_eq!(found, optimum);
        }
    }

    #[test]
    fn boundary_faults_do_not_guarantee_a_flag() {
        let f = Flag(0, 3, 7);
        assert!(fires(f, &[(0, 4), (1, 3)]));
        assert!(!fires(f, &[(0, 4), (0, 6)]));
        for endpoint in [3, 7] {
            assert!(!fires(f, &[(0, 4), (0, endpoint)]));
        }
    }
}

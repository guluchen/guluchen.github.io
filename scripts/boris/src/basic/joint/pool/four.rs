//! Direct CSS rounds of up to four entangling layers. This smaller search
//! can interleave sectors more freely than the conservative list scheduler.
use super::{at, timed, Circuit, Readout, Row};
use crate::binary::{bit, parity, Bits};

type Hook = (Bits, Bits);
struct Choice {
    times: Vec<u8>,
    hooks: Vec<Hook>,
}
fn conflict(a: Hook, b: Hook) -> bool {
    a.0 == b.0 && a.1 != b.1
}

fn domain(row: &Row, view: &Readout, n: usize, pinned: bool) -> Vec<Choice> {
    let effect = |e| (parity(&view.checks, e), parity(&view.logicals, e));
    let singles: Vec<_> = (0..n).map(|q| effect(bit(q))).chain([effect(0)]).collect();
    let mut options = vec![vec![0; n]];
    for (q, _) in row.terms.iter().flatten() {
        let mut next = vec![];
        for v in options {
            for t in 1..=4 {
                if v.contains(&t) || (pinned && v.iter().any(|&x| x >= t)) {
                    continue;
                }
                let mut a = v.clone();
                a[*q] = t;
                next.push(a);
            }
        }
        options = next;
    }
    options
        .into_iter()
        .filter_map(|times| {
            let mut hooks = Vec::new();
            let mut error = 0;
            for t in (1..=4).rev() {
                if let Some(q) = times.iter().position(|&s| s == t) {
                    error |= bit(q);
                    let h = effect(error);
                    if singles.iter().chain(&hooks).any(|&s| conflict(h, s)) {
                        return None;
                    }
                    hooks.push(h);
                }
            }
            Some(Choice { times, hooks })
        })
        .collect()
}

fn compatible(a: &Choice, b: &Choice, same: bool) -> bool {
    let mut odd = false;
    for (&u, &v) in a.times.iter().zip(&b.times) {
        if u == 0 || v == 0 {
            continue;
        }
        if u == v {
            return false;
        }
        odd ^= u < v;
    }
    if same {
        a.hooks
            .iter()
            .all(|&s| b.hooks.iter().all(|&t| !conflict(s, t)))
    } else {
        // An even number of X-before-Z overlaps cancels the induced
        // ancilla-to-ancilla coupling.
        !odd
    }
}
struct Search {
    table: Vec<Vec<Vec<u32>>>,
    remaining: usize,
    solutions: Vec<Vec<usize>>,
}
impl Search {
    fn visit(&mut self, mut domain: Vec<u32>, selected: &mut [usize]) {
        let Some(i) = (0..domain.len())
            .filter(|&j| selected[j] == usize::MAX)
            .min_by_key(|&j| domain[j].count_ones())
        else {
            self.solutions.push(selected.to_vec());
            return;
        };
        while domain[i] != 0 && self.remaining > 0 && self.solutions.len() < 8192 {
            self.remaining -= 1;
            let k = domain[i].trailing_zeros() as usize;
            domain[i] &= domain[i] - 1;
            selected[i] = k;
            let mut next = domain.clone();
            if next.iter_mut().enumerate().all(|(j, set)| {
                if selected[j] != usize::MAX {
                    return true;
                }
                *set &= self.table[i][k][j];
                *set != 0
            }) {
                self.visit(next, selected);
            }
            selected[i] = usize::MAX;
        }
    }
}

pub(super) fn enumerate(
    c: &Circuit,
    rows: &[Row],
    views: &[Readout; 2],
    pinned: bool,
    limit: usize,
) -> Vec<Circuit> {
    let x: Vec<_> = rows.iter().map(|r| r.terms[0].unwrap().1 == 0).collect();
    let options: Vec<_> = rows
        .iter()
        .enumerate()
        .map(|(i, r)| domain(r, &views[x[i] as usize], c.data.len(), pinned))
        .collect();
    if options.iter().any(Vec::is_empty) {
        return vec![];
    }
    let mut table = vec![];
    for (i, values) in options.iter().enumerate() {
        let mut masks = Vec::new();
        for a in values {
            let mut per_row = vec![0; rows.len()];
            for (j, domain) in options.iter().enumerate() {
                for (k, b) in domain.iter().enumerate() {
                    if i != j && compatible(a, b, x[i] == x[j]) {
                        per_row[j] |= 1 << k;
                    }
                }
            }
            masks.push(per_row);
        }
        table.push(masks);
    }
    let mut search = Search {
        table,
        remaining: 100_000,
        solutions: vec![],
    };
    search.visit(
        options.iter().map(|d| (1 << d.len()) - 1).collect(),
        &mut vec![usize::MAX; rows.len()],
    );
    let mut ids = search.solutions;
    ids.sort_unstable();
    // Sample the solution space in both directions, not just the first
    // subtree of a lexicographic enumeration.
    let take = ids.len().min(limit);
    (0..take)
        .map(|idx| {
            let pick = &ids[idx * (ids.len() - 1) / (take - 1).max(1)];
            let mut gates = Vec::with_capacity(c.gates.len());
            for (i, row) in rows.iter().enumerate() {
                let t = &options[i][pick[i]].times;
                let min = *t.iter().filter(|&&v| v > 0).min().unwrap() as usize;
                let max = *t.iter().max().unwrap() as usize;
                gates.push(at(&row.prepare[0], min));
                for (j, g) in row.gates.iter().enumerate() {
                    gates.push(at(g, 1 + t[row.terms[j].unwrap().0] as usize));
                }
                gates.push(at(&row.read[0], max + 2));
            }
            // A low-weight code need not use all four slots. Close only
            // globally empty layers.
            let mut candidate = timed(c, gates);
            let (mut previous, mut tick) = (0, 0);
            for g in &mut candidate.gates {
                if g.tick != Some(previous) {
                    previous = g.tick.unwrap();
                    tick += 1;
                }
                g.tick = Some(tick);
            }
            candidate
        })
        .collect()
}

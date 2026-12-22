//! Recover the largest bare extended distance on a fixed CSS placement.
//! Both sectors can be optimized independently. A change of CNOT order does
//! not change the edges a syndrome ancilla needs.
use crate::binary::{bit, parity, Bits};
use std::collections::HashMap;

type Column = (Bits, Bits); // projected syndrome and logical signature

struct Search {
    target: usize,
    data: Vec<Column>,
    seen: HashMap<Bits, Bits>,
    order: Vec<Vec<usize>>,
    rows: Vec<usize>,
}

impl Search {
    // The data columns already satisfy the code distance. Test each new
    // hook against every possible shorter failure containing that hook.
    fn allowed(&self, (s, l): Column) -> bool {
        if self.target == 2 {
            return s != 0 || l == 0;
        }
        if let Some(&old) = self.seen.get(&s) {
            return old == l;
        }
        if self.target == 4 {
            for (&u, &v) in &self.seen {
                if self.seen.get(&(s ^ u)).is_some_and(|&w| w != (v ^ l)) {
                    return false;
                }
            }
        }
        true
    }

    fn visit(&mut self, depth: usize, pos: usize, prefix: Column) -> bool {
        let Some(&i) = self.rows.get(depth) else {
            return true;
        };
        let w = self.order[i].len();
        if pos == w - 2 {
            // Swapping the last two qubits changes only a data-equivalent
            // suffix. Reversing the row preserves the set of signatures.
            if self.order[i][0] > self.order[i][pos].min(self.order[i][pos + 1]) {
                return false;
            }
            return self.visit(depth + 1, 0, (0, 0));
        }
        for j in pos..w {
            let q = self.order[i][j];
            if pos == 1 && q < self.order[i][0] {
                continue;
            }
            let (s, l) = self.data[q];
            // The prefix and suffix differ by a whole stabilizer. Only
            // prefixes of length 2 through w-2 can add new constraints.
            let col = (prefix.0 ^ s, prefix.1 ^ l);
            if !self.allowed(col) {
                continue;
            }
            let added = self.target >= 3 && self.seen.insert(col.0, col.1).is_none();
            self.order[i].swap(pos, j);
            if self.visit(depth, pos + 1, col) {
                return true;
            }
            self.order[i].swap(pos, j);
            if added {
                self.seen.remove(&col.0);
            }
        }
        false
    }
}

pub(super) fn maximize(
    n: usize,
    original: &[Vec<usize>],
    checks: &[Bits],
    dual: &[Bits],
    code_distance: usize,
    current: usize,
) -> (Vec<Vec<usize>>, usize) {
    if current == code_distance {
        return (original.to_vec(), current);
    }
    let data: Vec<_> = (0..n)
        .map(|q| (parity(checks, bit(q)), parity(dual, bit(q))))
        .collect();
    let mut seen = HashMap::from([(0, 0)]);
    seen.extend(data.iter().copied());
    let mut rows: Vec<_> = (0..original.len())
        .filter(|&i| original[i].len() >= 4)
        .collect();
    rows.sort_by_key(|&i| original[i].len());
    let mut search = Search {
        target: code_distance,
        data,
        seen,
        order: original.to_vec(),
        rows,
    };
    for target in (current + 1..=code_distance).rev() {
        search.target = target;
        if search.visit(0, 0, (0, 0)) {
            return (search.order, target);
        }
    }
    (original.to_vec(), current)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::binary::{distance, indices, mask, Span};

    // Independent exhaustive reference. Enumerate every order and enumerate
    // all fault combinations of size less than the code distance in each.
    fn all_orders(
        rows: &mut [Vec<usize>],
        i: usize,
        pos: usize,
        visit: &mut impl FnMut(&[Vec<usize>]),
    ) {
        if i == rows.len() {
            visit(rows);
            return;
        }
        if pos == rows[i].len() {
            all_orders(rows, i + 1, 0, visit);
            return;
        }
        for k in pos..rows[i].len() {
            rows[i].swap(pos, k);
            all_orders(rows, i, pos + 1, visit);
            rows[i].swap(pos, k);
        }
    }

    #[test]
    fn optimality_matches_full_permutations_for_three_and_four() {
        for (d, mut rows, logical) in [
            (3, vec![vec![0, 1, 2, 3], vec![4, 5, 1, 6]], vec![0, 1, 4]),
            (3, vec![vec![5, 4, 3, 2, 1, 0]], vec![3, 4, 5]),
            (
                4,
                vec![vec![0, 1, 2, 3], vec![2, 4, 5, 6]],
                vec![0, 1, 4, 7],
            ),
            (4, vec![vec![1, 0, 4, 3, 2]], vec![0, 1, 5, 6]),
            (4, vec![vec![5, 4, 3, 2, 1, 0]], vec![3, 4, 5, 6]),
        ] {
            let n = 8;
            let mut generators: Vec<_> = rows.iter().map(|r| mask(r)).collect();
            generators.push(mask(&logical));
            let checks = Span::default().logicals(&generators, n);
            let dual = Span::new(&checks).logicals(&generators[..rows.len()], n);
            assert_eq!(distance(n, &checks, &dual), Some(d));
            let metric = |o: &[Vec<usize>]| {
                let mut faults: Vec<_> = (0..n).map(bit).collect();
                for r in o {
                    for k in 1..r.len() {
                        faults.push(mask(&r[k..]));
                    }
                }
                let bad = |e| parity(&checks, e) == 0 && parity(&dual, e) != 0;
                for &a in &faults {
                    if bad(a) {
                        return 1;
                    }
                }
                for &a in &faults {
                    for &b in &faults {
                        if bad(a ^ b) {
                            return 2;
                        }
                    }
                }
                if d == 4 {
                    for &a in &faults {
                        for &b in &faults {
                            for &c in &faults {
                                if bad(a ^ b ^ c) {
                                    return 3;
                                }
                            }
                        }
                    }
                }
                d
            };
            let (found, maximum) = maximize(n, &rows, &checks, &dual, d, metric(&rows));
            assert_eq!(metric(&found), maximum);
            for (r, s) in rows.iter().zip(&found) {
                assert_eq!(indices(mask(r)), indices(mask(s)));
            }
            let mut reference = 0;
            all_orders(&mut rows, 0, 0, &mut |o| {
                reference = reference.max(metric(o))
            });
            assert_eq!(maximum, reference);
        }
    }
}

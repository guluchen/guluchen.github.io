//! Mixed Pauli checks can have random first measurement outcomes on a
//! product input. Use only deterministic products, changes between rounds,
//! measured flags and the final data parities. Never decode a hidden syndrome.
use super::{
    circuit::Plan,
    faults::{Effect, Raised},
    Readout,
};
use crate::binary::{bit, indices, parity, Bits};
use crate::decoder::Minimum;
use crate::rounds::Outcome;
use std::collections::HashMap;

#[derive(Default, PartialEq, Eq, Hash)]
struct Key {
    checks: [Bits; 4],
    flags: [Raised; 3],
}

fn signature(view: &Readout, records: &[Effect; 3], syndrome: Bits) -> Key {
    let [a, b, c] = records;
    Key {
        checks: [
            parity(&view.combinations, a.s),
            b.s ^ a.s,
            c.s ^ b.s,
            syndrome ^ parity(&view.combinations, c.s),
        ],
        flags: std::array::from_fn(|i| records[i].f.clone()),
    }
}

pub(super) struct Mixed {
    table: HashMap<Key, Bits>,
    fallback: Minimum,
    pub ambiguous: usize,
}

impl Mixed {
    pub fn new(plan: &Plan, view: &Readout) -> Self {
        // Each entry predicts the flip of the measured logical observables.
        // All 1, 3 or 15 outcomes of a noisy location share probability p.
        let mut scores = HashMap::<Key, HashMap<Bits, usize>>::new();
        let mut add = |records: &[Effect; 3], data: Bits, weight| {
            let key = signature(view, records, parity(&view.checks, data));
            let obs = parity(&view.logicals, data);
            *scores.entry(key).or_default().entry(obs).or_default() += weight;
        };
        for q in 0..plan.n {
            let a = Effect {
                s: parity(&view.on_basis, bit(q)),
                ..Effect::default()
            };
            add(&std::array::from_fn(|_| a.clone()), bit(q), 15);
            add(&Default::default(), bit(q), 15);
        }
        for site in &plan.faults.sites {
            for e in site {
                let mut later = Effect::default();
                for q in indices(e.x) {
                    later.s ^= plan.faults.x[q].s;
                }
                for q in indices(e.z) {
                    later.s ^= plan.faults.z[q].s;
                }
                for r in 0..3 {
                    let mut records: [Effect; 3] = Default::default();
                    records[r] = e.clone();
                    records[r + 1..].fill(later.clone());
                    add(&records, view.data(e), 15 / site.len());
                }
            }
        }
        let ambiguous = scores.values().filter(|votes| votes.len() > 1).count();
        let mut table = scores
            .into_iter()
            .map(|(key, votes)| {
                let (winner, _) = votes
                    .into_iter()
                    .max_by_key(|&(o, w)| (w, std::cmp::Reverse(o)))
                    .unwrap();
                (key, winner)
            })
            .collect::<HashMap<_, _>>();
        table.insert(Key::default(), 0);
        Self {
            table,
            ambiguous,
            fallback: Minimum::data_only(plan.n, &view.checks),
        }
    }

    pub fn classify(&mut self, view: &Readout, rounds: &[Effect; 3], data: Bits) -> Outcome {
        let syndrome = parity(&view.checks, data);
        let key = signature(view, rounds, syndrome);
        let predicted = match self.table.get(&key) {
            Some(&v) => v,
            None => {
                let correction = self
                    .fallback
                    .correction(syndrome)
                    .expect("computed from measured data");
                parity(&view.logicals, correction)
            }
        };
        if predicted == parity(&view.logicals, data) {
            Outcome::Pass
        } else {
            Outcome::Logical
        }
    }
}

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
use crate::noise::{Counts, Location, NoiseModel, LOCATIONS};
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
    pub fn new(plan: &Plan, view: &Readout, rates: NoiseModel) -> Self {
        // First-order single-fault votes. Count multiplicities exactly in
        // units of 1/15 per location, then apply each channel's probability.
        // Normalization preserves integer ties for uniform noise and avoids
        // giving an unused gate type any influence over the lookup.
        let scale = plan
            .faults
            .sites
            .iter()
            .map(|s| s.kind)
            .chain([Location::Reset, Location::Measurement])
            .map(|k| rates.rate(k))
            .fold(0.0, f64::max);
        let weights = LOCATIONS.map(|k| {
            if scale == 0.0 {
                1.0
            } else {
                rates.rate(k).min(scale) / scale
            }
        });
        let score = |counts: &Counts| {
            counts
                .iter()
                .zip(weights)
                .map(|(&n, p)| n as f64 * p)
                .sum::<f64>()
        };
        let mut scores = HashMap::<Key, HashMap<Bits, Counts>>::new();
        let mut add = |records: &[Effect; 3], data: Bits, kind: Location, weight: usize| {
            if weights[kind as usize] == 0.0 {
                return;
            }
            let key = signature(view, records, parity(&view.checks, data));
            let obs = parity(&view.logicals, data);
            scores.entry(key).or_default().entry(obs).or_default()[kind as usize] += weight;
        };
        for q in 0..plan.n {
            let a = Effect {
                s: parity(&view.on_basis, bit(q)),
                ..Effect::default()
            };
            add(
                &std::array::from_fn(|_| a.clone()),
                bit(q),
                Location::Reset,
                15,
            );
            add(&Default::default(), bit(q), Location::Measurement, 15);
        }
        for site in &plan.faults.sites {
            for e in &site.outcomes {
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
                    add(&records, view.data(e), site.kind, 15 / site.outcomes.len());
                }
            }
        }
        let ambiguous = scores.values().filter(|votes| votes.len() > 1).count();
        let mut table = scores
            .into_iter()
            .map(|(key, votes)| {
                let (winner, _) = votes
                    .into_iter()
                    .max_by(|(a, ca), (b, cb)| {
                        score(ca).total_cmp(&score(cb)).then_with(|| b.cmp(a))
                    })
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

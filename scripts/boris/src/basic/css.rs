//! Use Boris's agreement controller on the flags and syndromes measured
//! by the Basic circuit. Only the emitted gates generate lookup entries.
use super::circuit::Plan;
use super::faults::Effect;
use super::Readout;
use crate::binary::{bit, distance, indices, parity, Bits, Span};
use crate::decoder::{Decoder, Rules};
use crate::events::Event;
use crate::rounds::{decide_ordered, Outcome, Reading};
use serde_json::{json, Value};
use std::collections::HashSet;

pub(super) struct Css<'a> {
    decoder: Decoder<'a>,
    before: Bits,
    during: Bits,
    after: Bits,
    pub distance: Option<usize>,
}

impl<'a> Css<'a> {
    pub fn new(plan: &Plan, view: &'a Readout) -> Self {
        let m = plan.rows.len();
        let rows: Vec<_> = view
            .combinations
            .iter()
            .map(|v| v.trailing_zeros() as usize)
            .collect();
        let first = rows.iter().map(|&i| plan.record[i]).min().unwrap_or(0);
        let last = rows.iter().map(|&i| plan.record[i]).max().unwrap_or(0);
        let (mut before, mut during, mut after) = (0, 0, 0);
        for (f, &row) in plan.flag_owners.iter().enumerate() {
            if rows.contains(&row) {
                continue;
            }
            let r = plan.record[m + f];
            if r < first {
                before |= bit(f)
            } else if r > last {
                after |= bit(f)
            } else {
                during |= bit(f)
            }
        }
        let mut unique = HashSet::from([(0, 0)]);
        // Include input data errors. A missing entry has the same extended
        // minimum-weight fallback as Boris, with detection at distance 4.
        for q in 0..plan.n {
            unique.insert((0, bit(q)));
        }
        for e in plan.faults.sites.iter().flatten() {
            unique.insert((e.f & (before | during | after), view.data(*e)));
        }
        let mut candidates = unique.into_iter().collect::<Vec<_>>();
        candidates.sort_by_key(|&(flags, error)| (error.count_ones(), indices(error), flags));
        let events = candidates
            .into_iter()
            .map(|(raised, error)| Event {
                raised,
                error,
                kind: "basic",
                source: Value::Null,
            })
            .collect();
        let d = distance(plan.n, &view.checks, &view.logicals);
        let decoder = Decoder::from_events(
            plan.n,
            &view.checks,
            Span::new(&view.other),
            &[],
            d.unwrap_or(5),
            Rules {
                extended: true,
                detect: d == Some(4),
                backprop: true,
                dangerous: false,
            },
            events,
        );
        Self {
            decoder,
            before,
            during,
            after,
            distance: d,
        }
    }

    pub fn report(&self) -> Value {
        json!({"kind":"css-agreement","sector_distance":self.distance,
            "ambiguous_keys":self.decoder.ambiguous_keys(),
            "flags_before":indices(self.before), "flags_during":indices(self.during),
            "flags_after":indices(self.after), "lookup":self.decoder.basic_table()})
    }

    pub fn classify(&mut self, view: &Readout, rounds: &[Effect; 3], data: Bits) -> Outcome {
        let history = rounds.iter().map(|e| Reading {
            syndrome: parity(&view.combinations, e.s),
            before: e.f & self.before,
            during: e.f & self.during,
            after: e.f & self.after,
        });
        let boundary = parity(&view.checks, data);
        let decision = decide_ordered(
            &mut self.decoder,
            history,
            2,
            Some(boundary),
            |_, _, _, _, _| {},
        );
        decision.classify(&self.decoder, data)
    }
}

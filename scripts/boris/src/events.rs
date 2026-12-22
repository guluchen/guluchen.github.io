//! Sector event model. Abstract hook locations and slots in the physical
//! CNOT list are separate fault sources and both enter the verification.
use super::binary::{bit, mask, Bits};
use super::flags::{raised, Flag};
use serde_json::{json, Value};

#[derive(Clone, Copy)]
pub(super) enum Target {
    Data(usize),
    Open(usize),
    Close(usize),
}

pub(super) fn sequence(c: usize, row: &[usize], flags: &[Flag]) -> Vec<Target> {
    let mut seq = Vec::new();
    for (i, &q) in row.iter().enumerate() {
        for (k, &Flag(check, a, _)) in flags.iter().enumerate() {
            if check == c && a == 2 * i + 1 {
                seq.push(Target::Open(k));
            }
        }
        seq.push(Target::Data(q));
        for (k, &Flag(check, _, b)) in flags.iter().enumerate() {
            if check == c && b == 2 * i + 3 {
                seq.push(Target::Close(k));
            }
        }
    }
    seq
}

#[derive(Debug)]
pub(super) struct Event<F = Bits> {
    pub error: Bits,
    pub raised: F,
    pub kind: &'static str,
    pub source: Value,
}

pub(super) fn enumerate(
    n: usize,
    order: &[Vec<usize>],
    flags: &[Flag],
    backprop: bool,
) -> Vec<Event> {
    let mut events = vec![];
    let mut add = |error, raised, kind, i, j: Option<usize>| {
        let source = match j {
            Some(j) => json!([kind, i, j]),
            None => json!([kind, i]),
        };
        events.push(Event {
            error,
            raised,
            kind,
            source,
        });
    };
    for q in 0..n {
        add(bit(q), 0, "data", q, None);
    }
    for (c, row) in order.iter().enumerate() {
        for loc in 1..=2 * row.len() {
            add(
                mask(&row[(loc - 1) / 2..]),
                raised(flags, c, loc),
                "loc",
                c,
                Some(loc),
            );
        }
    }
    for (k, &Flag(c, _, b)) in flags.iter().enumerate() {
        add(0, bit(k), "flag_meas", k, None);
        if backprop {
            for source in ["backprop", "flag_close"] {
                add(
                    mask(&order[c][b / 2..]),
                    raised(flags, c, b),
                    source,
                    k,
                    None,
                );
            }
        }
    }
    for (c, row) in order.iter().enumerate() {
        let seq = sequence(c, row, flags);
        let mut done = 0;
        for i in 0..=seq.len() {
            // A fault before an interval CNOT can pass through that gate.
            // A fault on its close is at the endpoint, so its own flag is off.
            let loc = match seq.get(i) {
                Some(Target::Open(k)) => flags[*k].1 + 1,
                Some(Target::Close(k)) => flags[*k].2 - 1,
                _ => match i.checked_sub(1).map(|j| seq[j]) {
                    Some(Target::Close(k)) => flags[k].2,
                    _ => (2 * done).max(1),
                },
            };
            add(
                mask(&row[done..]),
                raised(flags, c, loc),
                "gate",
                c,
                Some(i),
            );
            if matches!(seq.get(i), Some(Target::Data(_))) {
                done += 1;
            }
        }
    }
    events
}

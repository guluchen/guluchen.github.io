//! Construct physical rounds, never new couplings. Parallelism is limited by
//! the full lifetime of the measurement sites and by per-data commutation.
use super::super::circuit::{Circuit, Gate, Plan};
use super::super::Readout;
use anyhow::{ensure, Context, Result};
use std::collections::{HashMap, HashSet};

mod four;

struct Row {
    prepare: Vec<Gate>,
    gates: Vec<Gate>,
    read: Vec<Gate>,
    // (data column, Pauli) by body slot, independent of CNOT direction.
    terms: Vec<Option<(usize, usize)>>,
}

impl Row {
    fn new(c: &Circuit, i: usize) -> Result<Self> {
        let check = &c.checks[i];
        let mut prepare = Vec::new();
        let mut gates = Vec::new();
        let mut read = Vec::new();
        let mut terms = Vec::new();
        let mut seen = HashSet::new();
        for g in c.gates.iter().filter(|g| g.check == i) {
            match g.kind.as_str() {
                "prepare" => prepare.push(g.clone()),
                "measure" => read.push(g.clone()),
                _ => {
                    let term = g.qubits.iter().find(|q| c.data.contains(q));
                    if let Some(&v) = term {
                        let t = check
                            .support
                            .iter()
                            .find(|t| t.vertex == v)
                            .context("Gate outside scheduled check support")?;
                        ensure!(
                            seen.insert(v)
                                && g.qubits.iter().filter(|q| c.data.contains(q)).count() == 1,
                            "Need one physical interaction per check term"
                        );
                        let p = match t.pauli.as_str() {
                            "X" => 0,
                            "Y" => 1,
                            _ => 2,
                        };
                        terms.push(Some((t.q, p)));
                    } else {
                        terms.push(None);
                    }
                    gates.push(g.clone());
                }
            }
        }
        ensure!(
            seen.len() == check.support.len()
                && prepare.len() == read.len()
                && read.len() == 1 + check.flags.len(),
            "Incomplete physical check"
        );
        Ok(Self {
            prepare,
            gates,
            read,
            terms,
        })
    }

    fn order(&self, pinned: bool, variant: usize, rng: &mut fastrand::Rng) -> Vec<usize> {
        let mut order: Vec<_> = (0..self.gates.len()).collect();
        if pinned {
            return order;
        }
        // Permute only within a contiguous block of data interactions.
        // Never cross a tree edge, basis change or flag boundary.
        let mut start = 0;
        while start < order.len() {
            let mut end = start;
            while end < order.len() && self.terms[end].is_some() {
                end += 1;
            }
            let items = &mut order[start..end];
            if variant == 1 || variant == 3 {
                items.reverse();
            }
            if variant >= 4 && !variant.is_multiple_of(3) {
                shuffle(items, rng);
            }
            start = end + 1;
        }
        order
    }
}

// Use fixed-width random draws so a portable replay generates the same pool.
fn shuffle(items: &mut [usize], rng: &mut fastrand::Rng) {
    for k in (1..items.len()).rev() {
        items.swap(k, rng.u64(..=k as u64) as usize);
    }
}

fn at(g: &Gate, tick: usize) -> Gate {
    let mut gate = g.clone();
    gate.tick = Some(tick);
    gate
}

fn timed(c: &Circuit, mut gates: Vec<Gate>) -> Circuit {
    gates.sort_by_key(|g| (g.tick, g.check));
    Circuit {
        data: c.data.clone(),
        checks: c.checks.clone(),
        flags: c.flags,
        gates,
    }
}

fn pack(
    c: &Circuit,
    rows: &[Row],
    pinned: bool,
    variant: usize,
    rng: &mut fastrand::Rng,
) -> Circuit {
    let mut priority: Vec<_> = (0..rows.len()).collect();
    match variant {
        0 | 1 => (),
        2 | 3 => priority.reverse(),
        4 => priority.sort_by_key(|&i| std::cmp::Reverse(rows[i].gates.len())),
        5 => priority.sort_by_key(|&i| rows[i].terms.iter().flatten().next().unwrap().1),
        _ => shuffle(&mut priority, rng),
    }
    let mut free = HashMap::<usize, usize>::new();
    let mut slots = HashSet::new();
    let mut last = vec![[0usize; 3]; c.data.len()];
    let mut gates = Vec::with_capacity(c.gates.len());
    for i in priority {
        let row = &rows[i];
        let mut t = row
            .prepare
            .iter()
            .filter_map(|g| free.get(&g.qubits[0]).copied())
            .max()
            .unwrap_or(1)
            + 1;
        let prep = gates.len();
        for slot in row.order(pinned, variant, rng) {
            if let Some((q, p)) = row.terms[slot] {
                // For every anticommuting pair of terms the earlier check
                // in the priority list must go first, on *every* overlap.
                for (k, &prev) in last[q].iter().enumerate() {
                    if p != k {
                        t = t.max(prev + 1);
                    }
                }
                while !slots.insert((q, t)) {
                    t += 1;
                }
                last[q][p] = last[q][p].max(t);
            }
            gates.push(at(&row.gates[slot], t));
            t += 1;
        }
        let start = gates[prep].tick.unwrap() - 1;
        for g in &row.prepare {
            gates.push(at(g, start));
        }
        for g in &row.read {
            gates.push(at(g, t));
            free.insert(g.qubits[0], t + 1);
        }
    }
    timed(c, gates)
}

/// Keep the input schedule, a bounded sample of the four-layer CSS search
/// and general list schedules. An unbounded search is unsuitable for WASM.
pub(super) fn rounds(
    c: &Circuit,
    plan: &Plan,
    views: &[Readout; 2],
    pinned: bool,
) -> Result<Vec<Circuit>> {
    let rows = (0..c.checks.len())
        .map(|i| Row::new(c, i))
        .collect::<Result<Vec<_>>>()?;
    let mut original = c.clone();
    for (i, g) in original.gates.iter_mut().enumerate() {
        g.tick.get_or_insert(i + 1);
    }
    let mut candidates = vec![original];
    let count = match c.gates.len() {
        ..=110 => 32,
        111..=240 => 16,
        241..=600 => 8,
        _ => 4,
    };
    if plan.css
        && c.flags == 0
        && c.checks.len() <= 24
        && c.checks
            .iter()
            .map(|r| r.ancilla)
            .collect::<HashSet<_>>()
            .len()
            == c.checks.len()
        && rows
            .iter()
            .all(|r| r.gates.len() <= 4 && r.terms.iter().all(Option::is_some))
    {
        candidates.extend(four::enumerate(c, &rows, views, pinned, count));
    }
    let mut rng = fastrand::Rng::with_seed(0);
    for variant in 0..count {
        let v = pack(c, &rows, pinned, variant, &mut rng);
        if !candidates.contains(&v) {
            candidates.push(v);
        }
    }
    Ok(candidates)
}

//! Physical realization of the already chosen order and Boris intervals.
//! A Z check uses the dual of the X cat tree (all CNOTs reversed).
use super::super::circuit::{Check, Circuit, Flag, Gate, Term};
use crate::{
    events::{sequence, Target},
    flags,
    placement::Code,
    schedule, Basis, Sectors,
};

pub(super) fn build(
    code: &Code,
    order: &Sectors<Vec<Vec<usize>>>,
    intervals: &Sectors<Vec<flags::Flag>>,
    wires: &[usize],
    original: &Sectors<schedule::Block>,
) -> Circuit {
    let n = code.n;
    let m = order.x.len() + order.z.len();
    let mut circuit = Circuit {
        data: wires[..n].to_vec(),
        checks: vec![],
        flags: intervals.x.len() + intervals.z.len(),
        gates: vec![],
    };
    let routes = code.routes();
    let direct = routes.is_none_or(|rs| rs.iter().all(|r| r.edges.is_empty()));
    let times = schedule::check_ticks(original);
    for axis in [Basis::X, Basis::Z] {
        let x = axis == Basis::X;
        let (basis, opposite) = if x { ("X", "Z") } else { ("Z", "X") };
        let base = if x { 0 } else { intervals.x.len() };
        let flags = intervals.get(axis);
        for (local, row) in order.get(axis).iter().enumerate() {
            let i = circuit.checks.len();
            let pcm = code.indices.get(axis)[local];
            let route = routes.map(|r| &r[pcm]);
            let root = wires[n + i];
            let support = row
                .iter()
                .map(|&q| Term {
                    q,
                    vertex: wires[q],
                    pauli: basis.into(),
                })
                .collect();
            let interval_site = |k: usize| wires[n + m + base + k];
            let mut bits: Vec<_> = flags
                .iter()
                .enumerate()
                .filter(|(_, f)| f.0 == local)
                .map(|(k, _)| Flag {
                    vertex: interval_site(k),
                    index: base + k,
                    bridge: false,
                })
                .collect();
            if let Some(r) = route {
                for &vertex in &r.members[1..] {
                    bits.push(Flag {
                        vertex,
                        index: circuit.flags,
                        bridge: true,
                    });
                    circuit.flags += 1;
                }
            }
            let mut add =
                |kind: &str, op: &str, qubits: Vec<usize>, at: usize, bit: Option<usize>| {
                    circuit.gates.push(Gate {
                        kind: kind.into(),
                        op: op.into(),
                        check: i,
                        qubits,
                        tick: direct.then(|| times[i][at]),
                        bit,
                    });
                };
            add("prepare", basis, vec![root], 0, None);
            for f in &bits {
                add("prepare", opposite, vec![f.vertex], 0, None);
            }
            let mut t = 1;
            let mut cx = |a, b| {
                add(
                    "control",
                    "X",
                    if x { vec![a, b] } else { vec![b, a] },
                    t,
                    None,
                );
                t += 1;
            };
            if let Some(r) = route {
                for &(a, b) in &r.edges {
                    cx(a, b);
                }
            }
            for target in sequence(local, row, flags) {
                match target {
                    Target::Data(q) => {
                        // Controllers are stored in PCM column order, not
                        // the optimized order of the interval synthesis.
                        let u = route
                            .map_or(root, |r| r.controls[row.iter().filter(|&&v| v < q).count()]);
                        cx(u, wires[q]);
                    }
                    Target::Open(k) | Target::Close(k) => cx(root, interval_site(k)),
                }
            }
            if let Some(r) = route {
                for &(a, b) in r.edges.iter().rev() {
                    cx(a, b);
                }
            }
            add("measure", basis, vec![root], t, Some(i));
            for f in &bits {
                add("measure", opposite, vec![f.vertex], t, Some(m + f.index));
            }
            circuit.checks.push(Check {
                label: None,
                ancilla: root,
                support,
                flags: bits,
            });
        }
    }
    circuit.gates.sort_by_key(|g| g.tick);
    circuit
}

//! Basic primary circuits for validated tree and direct placements.
use crate::hardware::Placement;
use anyhow::{ensure, Result};
use serde_json::{json, Value};

/// Build the primary circuit from a validated direct or routed witness.
/// The order of controls is the order of nonidentity PCM columns.
pub(super) fn circuit(layout: &Placement) -> Result<Value> {
    let mut gates = vec![];
    let mut checks = vec![];
    let mut flag_count = 0;
    for (i, &root) in layout.ancilla_of_stab.iter().enumerate() {
        let support: Vec<_> = layout
            .data_of_qubit
            .iter()
            .enumerate()
            .filter_map(|(q, &v)| {
                let p = match (layout.h_x[i][v], layout.h_z[i][v]) {
                    (1, 0) => 'X',
                    (0, 1) => 'Z',
                    (1, 1) => 'Y',
                    _ => 'I',
                };
                (p != 'I').then_some((q, v, p))
            })
            .collect();
        ensure!(!support.is_empty(), "Empty stabilizer {i}");
        let terms: Vec<_> = support
            .iter()
            .map(|&(q, v, p)| json!({"q":q, "vertex":v, "pauli":p}))
            .collect();
        let route = layout.bridge_of_stab.as_ref().map(|routes| &routes[i]);
        let mut sites = Vec::new();
        let mut flags = Vec::new();
        let base = flag_count;
        if let Some(r) = route {
            for &v in &r.members[1..] {
                flags.push(json!({"vertex":v, "index":flag_count, "bridge":true}));
                sites.push(v);
                flag_count += 1;
            }
        }
        for &v in &layout.flags_of_stab[i] {
            flags.push(json!({"vertex":v, "index":flag_count}));
            sites.push(v);
            flag_count += 1;
        }

        let first = gates.len();
        let mut gate = |kind: &str, op: char, qubits: &[usize], bit: Option<usize>| {
            let mut g = json!({"kind":kind, "op":op, "qubits":qubits, "check":i});
            if let Some(index) = bit {
                g["bit"] = json!(index);
            }
            gates.push(g);
        };
        // Direct Z checks use data controls. A tree always uses an X root
        // and a Z readout on each uncomputed child, including idle flags.
        let direct_z = route.is_none() && support.iter().all(|&(_, _, p)| p == 'Z');
        let (basis, opposite) = if direct_z { ('Z', 'X') } else { ('X', 'Z') };
        gate("prepare", basis, &[root], None);
        for &v in &sites {
            gate("prepare", opposite, &[v], None);
        }
        let mut tree: Vec<_> = layout.flags_of_stab[i]
            .iter()
            .map(|&f| if direct_z { (f, root) } else { (root, f) })
            .collect();
        if let Some(r) = route {
            tree.extend_from_slice(&r.edges);
        }
        let bracket = usize::from(route.is_none() && !sites.is_empty() && support.len() > 2);
        for j in 0..=support.len() {
            if j == bracket {
                for &(a, b) in &tree {
                    gate("control", 'X', &[a, b], None);
                }
            }
            if j == support.len() - bracket {
                for &(a, b) in tree.iter().rev() {
                    gate("control", 'X', &[a, b], None);
                }
            }
            if let Some(&(_, v, p)) = support.get(j) {
                if direct_z {
                    gate("control", 'X', &[v, root], None);
                } else {
                    let u = route.map_or(root, |r| r.controls[j]);
                    gate("control", p, &[u, v], None);
                }
            }
        }
        gate("measure", basis, &[root], Some(i));
        for (j, &v) in sites.iter().enumerate() {
            gate("measure", opposite, &[v], Some(layout.m + base + j));
        }
        checks.push(json!({"ancilla":root,"support":terms,"flags":flags,
            "firstGate":first,"endGate":gates.len()}));
    }
    Ok(json!({"data":layout.data_of_qubit,"checks":checks,"gates":gates,"flagCount":flag_count}))
}

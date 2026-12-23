//! Input validation and physical binding for a *fixed* CSS placement.
//! A mathematical flag set can exist even when hardware has no free site.
use super::allocation::Binding;
use super::binary::{bit, Bits};
use super::flags::Flag;
use super::hardware::{Hardware, Placement, Route};
use super::{Request, Sectors};
use anyhow::{bail, ensure, Context, Result};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;

#[derive(Serialize)]
pub(super) struct Mapping {
    ok: bool,
    pub wires: Vec<usize>,
    physical_ids: Vec<u32>,
    flags_of_stab: Vec<Vec<usize>>,
    active_couplers: Vec<(usize, usize)>,
    /// Index by a virtual circuit wire to get its compact Stim qubit.
    pub stim_wires: Vec<usize>,
    /// Index by a Stim qubit to get the original graph vertex.
    stim_vertices: Vec<usize>,
}

pub(super) struct Code {
    pub n: usize,
    pub rows: Sectors<Vec<Bits>>,
    pub indices: Sectors<Vec<usize>>,
    device: Option<(Hardware, Placement)>,
    pub binding: Option<Binding>,
}

fn row(v: &[u8], n: usize) -> Result<Bits> {
    ensure!(
        v.len() == n && v.iter().all(|&b| b < 2),
        "Expected a binary check of width {n}"
    );
    let m = v
        .iter()
        .enumerate()
        .fold(0, |r, (i, &b)| r | (Bits::from(b) << i));
    ensure!(m != 0, "Checks must be nonempty");
    Ok(m)
}

fn bounds(n: usize, mx: usize, mz: usize) -> Result<()> {
    ensure!(
        (1..=128).contains(&n) && (1..=128).contains(&mx) && (1..=128).contains(&mz),
        "Expected 1–128 data qubits and 1–128 checks in each CSS sector"
    );
    Ok(())
}

impl Code {
    pub fn routes(&self) -> Option<&[Route]> {
        self.device.as_ref()?.1.bridge_of_stab.as_deref()
    }

    pub fn read(req: &Request, scheduled: bool) -> Result<Self> {
        let Some(document) = &req.layout else {
            ensure!(req.graph.is_none(), "Hardware requires a layout");
            let (x, z) = (&req.h_x, &req.h_z);
            let n = req
                .n
                .or_else(|| x.first().map(Vec::len))
                .context("Supply a CSS matrix or a layout")?;
            bounds(n, x.len(), z.len())?;
            let read = |v: &[Vec<u8>]| {
                v.iter()
                    .map(|values| row(values, n))
                    .collect::<Result<Vec<_>>>()
            };
            return Ok(Code {
                n,
                rows: Sectors {
                    x: read(x)?,
                    z: read(z)?,
                },
                indices: Sectors {
                    x: (0..x.len()).collect(),
                    z: (x.len()..x.len() + z.len()).collect(),
                },
                device: None,
                binding: None,
            });
        };
        ensure!(
            req.h_x.is_empty() && req.h_z.is_empty() && req.n.is_none(),
            "Use either a layout or CSS matrices"
        );
        if let Some(status) = document.get("status") {
            ensure!(status == "found", "Case must have status found");
        }
        let value = document.get("layout").unwrap_or(document);
        ensure!(
            value.get("bridge_profile").is_none_or(Value::is_null),
            "Boris FT protocol requires direct single-ancilla checks"
        );
        let mut layout: Placement = serde::Deserialize::deserialize(value)?;
        if let Some(policy) = document.pointer("/params/distinct_ancilla") {
            let distinct = policy
                .as_bool()
                .context("Invalid distinct_ancilla policy")?;
            ensure!(
                layout.distinct_ancilla.is_none_or(|d| d == distinct),
                "Conflicting placement policies"
            );
            layout.distinct_ancilla = Some(distinct);
        }
        let graph = Hardware::build(
            req.graph
                .as_ref()
                .context("A placement requires its hardware graph")?,
        )?;
        layout.validate(&graph)?;
        if let Some(routes) = &layout.bridge_of_stab {
            let limit = document
                .pointer("/params/bridge_qubits")
                .map(|n| n.as_u64().context("Invalid bridge budget"))
                .transpose()?
                .unwrap_or(2);
            ensure!(
                limit <= 2 && routes.iter().all(|r| r.edges.len() <= limit as usize),
                "Bridge budget exceeded"
            );
            ensure!(scheduled || routes.iter().all(|r| r.edges.is_empty()),
                "Boris FT protocol requires direct single-ancilla checks without joint or repeat scheduling");
        }
        let mut rows = Sectors::<Vec<Bits>>::default();
        let mut indices = Sectors::<Vec<usize>>::default();
        let n = layout.n;
        ensure!((1..=128).contains(&n), "Expected 1–128 data qubits");
        for (i, (x, z)) in layout.h_x.iter().zip(&layout.h_z).enumerate() {
            let pack = |r: &[u8]| {
                layout
                    .data_of_qubit
                    .iter()
                    .enumerate()
                    .fold(0, |m, (q, &v)| if r[v] == 1 { m | bit(q) } else { m })
            };
            match (pack(x), pack(z)) {
                (0, 0) => bail!("Check {} is empty", i + 1),
                (v, 0) => {
                    rows.x.push(v);
                    indices.x.push(i);
                }
                (0, v) => {
                    rows.z.push(v);
                    indices.z.push(i);
                }
                _ => bail!(
                    "Check {} mixes X and Z. Boris FT protocol requires CSS checks",
                    i + 1
                ),
            }
        }
        bounds(n, rows.x.len(), rows.z.len())?;
        let rank = super::binary::rank(&rows.x) + super::binary::rank(&rows.z);
        ensure!(
            rank <= n
                && layout.rank.is_none_or(|r| r == rank)
                && layout.k.is_none_or(|k| k == n - rank),
            "Reported rank or k disagrees with the PCM"
        );
        Ok(Code {
            n,
            rows,
            indices,
            device: Some((graph, layout)),
            binding: None,
        })
    }

    pub fn mapping(&self, flags: &Sectors<Vec<Flag>>) -> Result<Option<Mapping>> {
        let Some((graph, layout)) = &self.device else {
            return Ok(None);
        };
        let shared = layout.distinct_ancilla == Some(false);
        let mut placed = layout.clone();
        let mut taken = layout.data.iter().map(|&b| b != 0).collect::<Vec<_>>();
        let mut wires = layout.data_of_qubit.clone();
        for rows in [&self.indices.x, &self.indices.z] {
            let mut batch = HashSet::new();
            for &i in rows {
                let a = layout.ancilla_of_stab[i];
                ensure!(shared || batch.insert(a),
                    "Two checks in the same sector share v{}. Run with Distinct ancillas for this schedule",
                    graph.id_at(a));
                wires.push(a);
                taken[a] = true;
                if let Some(routes) = self.routes() {
                    for &v in &routes[i].members {
                        taken[v] = true;
                    }
                }
            }
        }
        // In serial mode all reservations remain available to other checks.
        // Data and syndrome sites stay unavailable throughout the round.
        if !shared {
            for &f in layout.flags_of_stab.iter().flatten() {
                taken[f] = true;
            }
        }
        let flag_rows: Vec<_> = flags
            .x
            .iter()
            .map(|f| self.indices.x[f.0])
            .chain(flags.z.iter().map(|f| self.indices.z[f.0]))
            .collect();
        let mut need = vec![0; layout.m];
        for &i in &flag_rows {
            need[i] += 1;
        }
        if let Some(binding) = self.binding {
            super::allocation::flags::place(&mut placed, graph, &need, binding, true)?;
        } else {
            let mut missing = vec![];
            for (i, fs) in placed.flags_of_stab.iter_mut().enumerate() {
                fs.truncate(need[i]);
                let a = layout.ancilla_of_stab[i];
                let available = graph
                    .neighbors(a)
                    .iter()
                    .filter(|&&v| !taken[v] && !fs.contains(&v))
                    .count();
                ensure!(
                    available + fs.len() >= need[i],
                    "S{} needs {} flag sites next to v{}. Only {} available",
                    i + 1,
                    need[i],
                    graph.id_at(a),
                    available + fs.len()
                );
                for _ in fs.len()..need[i] {
                    missing.push(i);
                }
            }
            missing.sort_by_key(|&i| graph.neighbors(placed.ancilla_of_stab[i]).len());
            if shared {
                ensure!(
                    assign_shared(&mut placed, graph, &taken, &missing, 0),
                    "No serial flag assignment satisfies the coupling constraints"
                );
            } else {
                let mut owner = vec![None; taken.len()];
                for &i in &missing {
                    ensure!(
                        augment(i, &placed, graph, &mut owner, &mut taken.clone()),
                        "There are not enough distinct neighbors for all requested flags"
                    );
                }
                // Matching solves the ordinary graph case. If simultaneous optional
                // edges conflict, search the remaining admissible assignments.
                let reserved = placed.flags_of_stab.clone();
                for (v, i) in owner.into_iter().enumerate() {
                    if let Some(i) = i {
                        placed.flags_of_stab[i].push(v);
                    }
                }
                if placed.activated_edges(graph).is_err() {
                    placed.flags_of_stab = reserved;
                    ensure!(assign(&mut placed, graph, &mut taken, &missing),
                    "No joint assignment of exclusive flag neighbors satisfies the coupling constraints");
                }
            }
            placed.validate(graph)?;
        }
        let mut next = vec![0; layout.m];
        for i in flag_rows {
            wires.push(placed.flags_of_stab[i][next[i]]);
            next[i] += 1;
        }
        // Keep the original virtual order for data, roots and interval flags.
        // Bridge readouts get independent record bits, even on reused sites.
        if let Some(routes) = self.routes() {
            for &i in self.indices.x.iter().chain(&self.indices.z) {
                wires.extend_from_slice(&routes[i].members[1..]);
            }
        }
        let ids = wires.iter().map(|&v| graph.id_at(v)).collect::<Vec<_>>();
        let active = placed.activated_edges(graph)?;
        let mut index = vec![None; taken.len()];
        let mut stim_vertices = vec![];
        let mut stim_wires = vec![];
        for &vertex in &wires {
            let q = index[vertex].get_or_insert_with(|| {
                stim_vertices.push(vertex);
                stim_vertices.len() - 1
            });
            stim_wires.push(*q);
        }
        Ok(Some(Mapping {
            ok: true,
            wires,
            physical_ids: ids,
            flags_of_stab: placed.flags_of_stab,
            active_couplers: active,
            stim_wires,
            stim_vertices,
        }))
    }
}

// The missing slots for each row are contiguous. Visit combinations in
// increasing order to avoid permuting interchangeable slots. AMO groups
// constrain the entire hardware configuration, including across batches.
fn assign_shared(
    layout: &mut Placement,
    g: &Hardware,
    busy: &[bool],
    todo: &[usize],
    start: usize,
) -> bool {
    let Some((&i, more)) = todo.split_first() else {
        return true;
    };
    let neighbors = g.neighbors(layout.ancilla_of_stab[i]);
    for (j, &v) in neighbors.iter().enumerate().skip(start) {
        if busy[v] || layout.flags_of_stab[i].contains(&v) {
            continue;
        }
        layout.flags_of_stab[i].push(v);
        let next = if more.first() == Some(&i) { j + 1 } else { 0 };
        if layout.activated_edges(g).is_ok() && assign_shared(layout, g, busy, more, next) {
            return true;
        }
        layout.flags_of_stab[i].pop();
    }
    false
}

fn augment(
    i: usize,
    layout: &Placement,
    g: &Hardware,
    owner: &mut [Option<usize>],
    seen: &mut [bool],
) -> bool {
    for &v in g.neighbors(layout.ancilla_of_stab[i]) {
        if seen[v] {
            continue;
        }
        seen[v] = true;
        if owner[v].is_none_or(|old| augment(old, layout, g, owner, seen)) {
            owner[v] = Some(i);
            return true;
        }
    }
    false
}

fn assign(layout: &mut Placement, g: &Hardware, used: &mut [bool], todo: &[usize]) -> bool {
    let Some((&i, more)) = todo.split_first() else {
        return true;
    };
    for &v in g.neighbors(layout.ancilla_of_stab[i]) {
        if used[v] {
            continue;
        }
        used[v] = true;
        layout.flags_of_stab[i].push(v);
        if layout.activated_edges(g).is_ok() && assign(layout, g, used, more) {
            return true;
        }
        layout.flags_of_stab[i].pop();
        used[v] = false;
    }
    false
}

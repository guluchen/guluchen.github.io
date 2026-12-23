//! Bounded placement search for a solved PCM. Keep logical column and
//! stabilizer order intact, including Y terms and dependent checks.
mod blocks;
mod search;
#[cfg(test)]
mod tests;

use super::{flags, Binding, Limits, Preference};
use crate::hardware::{Hardware, Placement, Route};
use anyhow::{ensure, Result};
use std::{
    cmp::Reverse,
    collections::{BTreeMap, BTreeSet},
};

struct Candidate {
    data: Vec<usize>,
    trees: Vec<Route>,
    rank: (usize, usize, Reverse<usize>, usize, usize),
    // Used for diversification only, never as a proof of equivalence.
    shape: Vec<usize>,
}

#[derive(Default)]
struct Pool {
    choices: Vec<Candidate>,
    examined: usize,
    clipped: bool,
}

impl Pool {
    fn offer(
        &mut self,
        seed: &Placement,
        graph: &Hardware,
        limits: Limits,
        data: &[usize],
        trees: Vec<Route>,
    ) {
        let roots = || trees.iter().map(|t| t.members[0]);
        if data == seed.data_of_qubit && roots().eq(seed.ancilla_of_stab.iter().copied()) {
            return;
        }
        if self
            .choices
            .iter()
            .any(|other| data == other.data && roots().eq(other.trees.iter().map(|t| t.members[0])))
        {
            return;
        }
        let mut loads = BTreeMap::new();
        let mut shape = vec![];
        let mut bridges = 0;
        for r in &trees {
            bridges += r.edges.len();
            shape.push(r.members.len());
            for &v in &r.members {
                let id = loads.len();
                let (index, n) = loads.entry(v).or_insert((id, 0usize));
                *n += 1;
                shape.push(*index);
            }
        }
        let busy: BTreeSet<_> = data.iter().chain(loads.keys()).copied().collect();
        let mut opportunities = 0;
        if limits.max_flags > 0 && limits.max_flag_sites > 0 && busy.len() < limits.max_qubits {
            for (i, a) in roots().enumerate() {
                if trees[i].controls.len() < 4 {
                    continue;
                }
                let free = graph
                    .neighbors(a)
                    .iter()
                    .filter(|v| !busy.contains(v))
                    .take(limits.max_flags)
                    .count();
                opportunities += free;
                shape.push(free);
            }
        }
        let collisions = loads.values().map(|(_, n)| n * (n - 1) / 2).sum::<usize>();
        let moved = data
            .iter()
            .zip(&seed.data_of_qubit)
            .filter(|(a, b)| a != b)
            .count()
            + roots()
                .zip(&seed.ancilla_of_stab)
                .filter(|(a, b)| a != *b)
                .count();
        self.choices.push(Candidate {
            data: data.to_vec(),
            trees,
            rank: (
                bridges,
                collisions,
                Reverse(opportunities),
                busy.len(),
                moved,
            ),
            shape,
        });
    }
}

/// The search operates on indices. Project the logical matrix into the new
/// physical columns in one copy, even when data and readout sites exchange.
fn relocate(seed: &Placement, next: Candidate) -> Placement {
    let mut out = seed.clone();
    out.data.fill(0);
    for i in 0..seed.m {
        out.h_x[i].fill(0);
        out.h_z[i].fill(0);
        for (&old, &new) in seed.data_of_qubit.iter().zip(&next.data) {
            out.h_x[i][new] = seed.h_x[i][old];
            out.h_z[i][new] = seed.h_z[i][old];
        }
        out.ancilla_of_stab[i] = next.trees[i].members[0];
        out.flags_of_stab[i].clear();
    }
    for &v in &next.data {
        out.data[v] = 1;
    }
    out.data_of_qubit = next.data;
    out.bridge_of_stab = next
        .trees
        .iter()
        .any(|r| !r.edges.is_empty())
        .then_some(next.trees);
    out
}

pub(super) fn verify(seed: &Placement, next: &Placement) -> Result<()> {
    ensure!(
        seed.n == next.n
            && seed.m == next.m
            && seed.rank == next.rank
            && seed.k == next.k
            && seed.distinct_ancilla == next.distinct_ancilla,
        "Placement changed the code or reuse policy"
    );
    for i in 0..seed.m {
        for (&a, &b) in seed.data_of_qubit.iter().zip(&next.data_of_qubit) {
            ensure!(
                seed.h_x[i][a] == next.h_x[i][b] && seed.h_z[i][a] == next.h_z[i][b],
                "Placement changed the PCM at S{}",
                i + 1
            );
        }
    }
    Ok(())
}

#[derive(Default)]
pub(super) struct SearchResult {
    pub layouts: Vec<Placement>,
    pub examined: usize,
    pub feasible: usize,
    pub clipped: bool,
}

pub(super) fn alternatives(
    seed: &Placement,
    graph: &Hardware,
    limits: Limits,
    limit: usize,
) -> Result<SearchResult> {
    let min = seed.n
        + if seed.distinct_ancilla == Some(true) {
            seed.m
        } else {
            1
        };
    ensure!(
        limits.max_qubits >= min,
        "Data and readout ancillas need at least {min} qubits under the selected reuse policy"
    );
    let support: Vec<Vec<_>> = (0..seed.m)
        .map(|i| {
            seed.data_of_qubit
                .iter()
                .enumerate()
                .filter_map(|(q, &v)| (seed.h_x[i][v] | seed.h_z[i][v] != 0).then_some(q))
                .collect()
        })
        .collect();
    ensure!(
        support.iter().all(|s| !s.is_empty()),
        "Cannot place an empty stabilizer"
    );
    let mut pool = Pool::default();
    for cap in 0..=limits.max_bridges.min(limits.max_bridge_sites) {
        search::Search::run(
            graph,
            seed,
            Limits {
                max_bridges: cap,
                ..limits
            },
            &support,
            &mut pool,
        );
    }
    // Shortlist on physical feasibility. Evaluation of these assignments
    // uses the original single-fault and pair score on actual circuits.
    let mut result = SearchResult {
        layouts: vec![],
        examined: pool.examined,
        feasible: pool.choices.len(),
        clipped: pool.clipped,
    };
    pool.choices.sort_by_key(|v| v.rank);
    let mut shapes = BTreeSet::new();
    let mut choices = Vec::new();
    let mut rest = Vec::new();
    for c in pool.choices {
        if shapes.insert(c.shape.clone()) {
            choices.push(c);
        } else {
            rest.push(c);
        }
    }
    // Preserve a flag-friendly alternative when a shorter route uses
    // all idle neighbors. This is only a heuristic for shortlisting.
    // The binding step checks actual sharing, AMO and site budgets.
    if limit > 1 && choices.len() > 1 {
        let best = (0..choices.len())
            .min_by_key(|&i| choices[i].rank.2)
            .unwrap();
        if best > 1 {
            let option = choices.remove(best);
            choices.insert(1, option);
        }
    }
    let binding = Binding {
        max_qubits: limits.max_qubits,
        max_flag_sites: limits.max_flag_sites,
        max_flags: limits.max_flags,
        preference: Preference::Parallel,
    };
    let desired: Vec<_> = support
        .iter()
        .map(|s| usize::from(s.len() >= 4).min(limits.max_flags))
        .collect();
    for c in choices.into_iter().chain(rest).take(limit) {
        let mut layout = relocate(seed, c);
        layout.validate(graph)?;
        verify(seed, &layout)?;
        flags::place(&mut layout, graph, &desired, binding, false)?;
        result.layouts.push(layout);
    }
    Ok(result)
}

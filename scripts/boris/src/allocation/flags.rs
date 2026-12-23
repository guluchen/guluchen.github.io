//! Assign *physical* flag sites after the bridge tree has been chosen.
//! Idle neighbors may be shared across checks only under explicit reuse.
use super::{Binding, Preference};
use crate::hardware::{Hardware, Placement};
use anyhow::{ensure, Result};
use std::collections::BTreeSet;

pub(super) fn carriers(layout: &Placement) -> BTreeSet<usize> {
    let mut used: BTreeSet<_> = layout
        .data_of_qubit
        .iter()
        .chain(&layout.ancilla_of_stab)
        .copied()
        .collect();
    if let Some(routes) = &layout.bridge_of_stab {
        used.extend(routes.iter().flat_map(|r| r.members.iter().copied()));
    }
    used
}

struct Assignment<'a> {
    graph: &'a Hardware,
    choices: Vec<Vec<usize>>,
    taken: Vec<usize>,
    distinct: bool,
    remaining: usize,
    preference: Preference,
    edges: BTreeSet<(usize, usize)>,
    nodes: usize,
}

impl Assignment<'_> {
    fn sites(&self, row: usize, already: &[usize]) -> Vec<usize> {
        let mut sites: Vec<_> = self.choices[row]
            .iter()
            .copied()
            .filter(|&v| {
                !already.contains(&v)
                    && if self.taken[v] == 0 {
                        self.remaining > 0
                    } else {
                        !self.distinct
                    }
            })
            .collect();
        match self.preference {
            Preference::Reserved => (),
            Preference::Compact => sites.sort_by_key(|&v| self.taken[v] == 0),
            Preference::Parallel => sites.sort_by_key(|&v| self.taken[v]),
        }
        sites
    }

    fn try_site(&mut self, layout: &mut Placement, i: usize, v: usize) -> bool {
        let a = layout.ancilla_of_stab[i];
        let edge = (v.min(a), v.max(a));
        if self.edges.insert(edge) && !self.graph.allows(&self.edges) {
            self.edges.remove(&edge);
            return false;
        }
        self.remaining -= usize::from(self.taken[v] == 0);
        self.taken[v] += 1;
        layout.flags_of_stab[i].push(v);
        true
    }

    // A complete requested set is required by Boris. The number of slots
    // is bounded by 128 in each sector. A node budget bounds AMO backtracking.
    fn bind(&mut self, layout: &mut Placement, todo: &[usize]) -> bool {
        let Some((&i, tail)) = todo.split_first() else {
            return true;
        };
        let a = layout.ancilla_of_stab[i];
        for v in self.sites(i, &layout.flags_of_stab[i]) {
            if self.nodes == 0 {
                break;
            }
            self.nodes -= 1;
            let edge = (v.min(a), v.max(a));
            let new = !self.edges.contains(&edge);
            if !self.try_site(layout, i, v) {
                continue;
            }
            if self.bind(layout, tail) {
                return true;
            }
            layout.flags_of_stab[i].pop();
            self.taken[v] -= 1;
            self.remaining += usize::from(self.taken[v] == 0);
            if new {
                self.edges.remove(&edge);
            }
        }
        false
    }
}

/// Basic can request a subset of the available flags. For interval flags
/// the caller requires all slots and may synthesize another feasible plan.
pub(crate) fn place(
    layout: &mut Placement,
    graph: &Hardware,
    need: &[usize],
    binding: Binding,
    exact: bool,
) -> Result<()> {
    ensure!(
        need.len() == layout.m && need.iter().all(|&n| n <= binding.max_flags),
        "Flag limit per check exceeded"
    );
    let busy = carriers(layout);
    ensure!(
        busy.len() <= binding.max_qubits,
        "Measurement tree exceeds the qubit budget"
    );
    let distinct = layout.distinct_ancilla != Some(false);
    let remaining = (binding.max_qubits - busy.len()).min(binding.max_flag_sites);
    if exact && distinct {
        ensure!(
            need.iter().sum::<usize>() <= remaining,
            "Distinct flags exceed the qubit budget"
        );
    }
    let mut degree = vec![0; layout.data.len()];
    let mut choices: Vec<Vec<_>> = layout
        .ancilla_of_stab
        .iter()
        .zip(need)
        .map(|(&a, &count)| {
            if count == 0 {
                return vec![];
            }
            graph
                .neighbors(a)
                .iter()
                .copied()
                .filter(|v| !busy.contains(v))
                .inspect(|&v| degree[v] += 1)
                .collect()
        })
        .collect();
    for (i, sites) in choices.iter_mut().enumerate() {
        let reserved = &layout.flags_of_stab[i];
        if exact {
            ensure!(
                sites.len() >= need[i],
                "S{} needs {} flag neighbors, only {} available",
                i + 1,
                need[i],
                sites.len()
            );
        }
        match binding.preference {
            Preference::Reserved => {
                sites.sort_by_key(|v| reserved.iter().position(|u| u == v).unwrap_or(usize::MAX))
            }
            Preference::Compact if !distinct => {
                sites.sort_by_key(|&v| std::cmp::Reverse(degree[v]))
            }
            _ => sites.sort_by_key(|&v| degree[v]),
        }
    }
    layout.flags_of_stab = vec![vec![]; layout.m];
    let edges = layout.activated_edges(graph)?.into_iter().collect();
    let mut order: Vec<_> = (0..layout.m).filter(|&i| need[i] > 0).collect();
    order.sort_by_key(|&i| (choices[i].len().saturating_sub(need[i]), i));
    let mut a = Assignment {
        graph,
        choices,
        taken: vec![0; layout.data.len()],
        distinct,
        remaining,
        preference: binding.preference,
        edges,
        nodes: 20_000,
    };
    if exact {
        let slots: Vec<_> = order
            .iter()
            .flat_map(|&i| std::iter::repeat_n(i, need[i]))
            .collect();
        ensure!(
            a.bind(layout, &slots),
            "No flag assignment found within the qubit, sharing and coupler limits"
        );
    } else {
        // Spend a first flag on as many requested rows as possible before
        // attempting a second flag on the same check.
        for slot in 0..need.iter().copied().max().unwrap_or(0) {
            for &i in &order {
                if need[i] <= slot {
                    continue;
                }
                for v in a.sites(i, &layout.flags_of_stab[i]) {
                    if a.try_site(layout, i, v) {
                        break;
                    }
                }
            }
        }
    }
    layout.validate(graph)
}

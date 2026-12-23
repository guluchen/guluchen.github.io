//! Bounded enumeration of physical readout trees for given data sites.
//! Every nonidentity PCM term gets one adjacent controller.
use super::Limits;
use crate::hardware::{Hardware, Placement, Route};
use anyhow::{ensure, Result};
use std::collections::BTreeSet;

#[derive(Clone)]
pub(super) struct OptionRow {
    route: Route,
    edges: BTreeSet<(usize, usize)>,
}

fn keep(rows: &mut Vec<OptionRow>, graph: &Hardware, data: &[usize], r: Route) -> bool {
    if !rows.iter().any(|opt| opt.route == r) {
        let edges = r
            .edges
            .iter()
            .copied()
            .chain(r.controls.iter().copied().zip(data.iter().copied()))
            .map(|(a, b)| (a.min(b), a.max(b)))
            .collect();
        if graph.allows(&edges) {
            rows.push(OptionRow { route: r, edges });
        }
    }
    rows.len() >= 64
}

/// Accept an ordered tree and consider its physically legal term controls.
/// This is common to fixed-root routing and movable-root search.
pub(super) fn expand(
    rows: &mut Vec<OptionRow>,
    graph: &Hardware,
    data: &[usize],
    root: usize,
    edges: &[(usize, usize)],
) -> bool {
    let members: Vec<_> = std::iter::once(root)
        .chain(edges.iter().map(|e| e.1))
        .collect();
    let mut choices = vec![];
    for &v in data {
        let available: Vec<_> = members
            .iter()
            .copied()
            .filter(|&u| graph.neighbors(u).binary_search(&v).is_ok())
            .collect();
        if available.is_empty() {
            return false;
        }
        choices.push(available);
    }
    // Include controller variations on the very same tree. For high
    // weight checks we sample a bounded set in both directions.
    let n = choices.iter().fold(1, |a, r| (a * r.len()).min(16));
    for k in 0..n {
        let mut index = k / 2;
        let controls: Vec<_> = choices
            .iter()
            .map(|row| {
                let j = index % row.len();
                index /= row.len();
                if k % 2 == 0 {
                    row[j]
                } else {
                    row[row.len() - 1 - j]
                }
            })
            .collect();
        // A leaf that never controls data only adds an unused bridge.
        if edges
            .iter()
            .any(|&(_, v)| !controls.contains(&v) && !edges.iter().any(|&(a, _)| a == v))
        {
            continue;
        }
        if keep(
            rows,
            graph,
            data,
            Route {
                members: members.clone(),
                edges: edges.to_vec(),
                controls,
            },
        ) {
            return true;
        }
    }

    false
}

fn row_options(layout: &Placement, graph: &Hardware, i: usize, cap: usize) -> Vec<OptionRow> {
    let root = layout.ancilla_of_stab[i];
    let data: Vec<_> = layout
        .data_of_qubit
        .iter()
        .copied()
        .filter(|&v| layout.h_x[i][v] | layout.h_z[i][v] != 0)
        .collect();
    let usable = |v: usize| {
        layout.data[v] == 0
            && v != root
            && (layout.distinct_ancilla != Some(true) || !layout.ancilla_of_stab.contains(&v))
    };
    let mut rows = Vec::<OptionRow>::new();
    if let Some(routes) = &layout.bridge_of_stab {
        if routes[i].edges.len() <= cap {
            keep(&mut rows, graph, &data, routes[i].clone());
        }
    }
    let mut probes = 0;
    let mut visit = |edges: &[(usize, usize)]| {
        probes += 1;
        if probes > 2048 {
            return true;
        }
        expand(&mut rows, graph, &data, root, edges)
    };
    if visit(&[]) || cap == 0 {
        return rows;
    }
    let children: Vec<_> = graph
        .neighbors(root)
        .iter()
        .copied()
        .filter(|&v| usable(v))
        .collect();
    for &a in &children {
        if visit(&[(root, a)]) {
            return rows;
        }
    }
    if cap == 2 {
        for &a in &children {
            // A three-qubit bridge can be a chain or a two-child tree.
            for parent in [a, root] {
                for &b in graph.neighbors(parent) {
                    if b != a && usable(b) && visit(&[(root, a), (parent, b)]) {
                        return rows;
                    }
                }
            }
        }
    }
    rows
}

struct RouteSearch<'a> {
    options: &'a [Vec<OptionRow>],
    graph: &'a Hardware,
    distinct: bool,
    // Fixed roots are already in occupied. New roots are charged with the tree.
    fixed_roots: bool,
    occupied: Vec<usize>,
    remaining: usize,
    bridge_uses: Vec<usize>,
    bridge_left: usize,
    active: BTreeSet<(usize, usize)>,
    assignment: Vec<usize>,
    pass: usize,
    nodes: usize,
}

impl RouteSearch<'_> {
    fn solve(&mut self, rows: &[usize]) -> bool {
        let Some((&i, rest)) = rows.split_first() else {
            return true;
        };
        let options = &self.options[i];
        let mut order: Vec<_> = (0..options.len()).collect();
        order.sort_by_cached_key(|&j| {
            let r = &options[j].route;
            let extra = &r.members[usize::from(self.fixed_roots)..];
            let fresh = extra.iter().filter(|&&v| self.occupied[v] == 0).count();
            let conflict = extra.iter().map(|&v| self.occupied[v]).sum::<usize>();
            let count = r.edges.len();
            let load = r
                .members
                .iter()
                .map(|v| r.controls.iter().filter(|&u| u == v).count())
                .max()
                .unwrap_or(0);
            match self.pass {
                0 => (count, fresh, load, j),
                1 => (fresh, count, load, j),
                2 => (conflict, count, load, j),
                3 => (load, count, fresh, j),
                // Rotate the first choice in a subset of rows, then use
                // the least costly compatible completions of the others.
                pass => {
                    let offset = if !self.fixed_roots {
                        pass - 3
                    } else if (i + pass).is_multiple_of(2 + pass % 3) {
                        1 + pass / 3
                    } else {
                        0
                    };
                    let shift = (j + options.len() - offset % options.len()) % options.len();
                    (shift, count, conflict, j)
                }
            }
        });
        for j in order {
            if self.nodes == 0 {
                break;
            }
            self.nodes -= 1;
            let opt = &options[j];
            let extra = &opt.route.members[usize::from(self.fixed_roots)..];
            let children = &opt.route.members[1..];
            let fresh = extra.iter().filter(|&&v| self.occupied[v] == 0).count();
            let bridges = children
                .iter()
                .filter(|&&v| self.bridge_uses[v] == 0)
                .count();
            if bridges > self.bridge_left
                || fresh > self.remaining
                || (self.distinct && fresh != extra.len())
            {
                continue;
            }
            let adds: Vec<_> = opt.edges.difference(&self.active).copied().collect();
            self.active.extend(&adds);
            if self.graph.allows(&self.active) {
                for &v in extra {
                    self.occupied[v] += 1;
                }
                for &v in children {
                    self.bridge_uses[v] += 1;
                }
                self.remaining -= fresh;
                self.bridge_left -= bridges;
                self.assignment[i] = j;
                if self.solve(rest) {
                    return true;
                }
                for &v in extra {
                    self.occupied[v] -= 1;
                }
                for &v in children {
                    self.bridge_uses[v] -= 1;
                }
                self.remaining += fresh;
                self.bridge_left += bridges;
            }
            for e in adds {
                self.active.remove(&e);
            }
        }
        false
    }
}

/// Choose all roots and their trees together. Only the data sites are
/// preoccupied. A site which is a root in one row and a bridge in another
/// still consumes one bridge site and one physical site in the union.
pub(super) fn choose_roots(
    options: &[Vec<OptionRow>],
    graph: &Hardware,
    data: &[u8],
    distinct: bool,
    limits: Limits,
    pass: usize,
    clipped: &mut bool,
) -> Option<Vec<Route>> {
    let mut order: Vec<_> = (0..options.len()).collect();
    order.sort_by_key(|&i| options[i].len());
    let mut search = RouteSearch {
        graph,
        options,
        distinct,
        fixed_roots: false,
        occupied: data.iter().map(|&v| v as usize).collect(),
        remaining: limits
            .max_qubits
            .checked_sub(data.iter().filter(|&&v| v != 0).count())?,
        bridge_left: limits.max_bridge_sites,
        bridge_uses: vec![0; data.len()],
        active: BTreeSet::new(),
        assignment: vec![0; options.len()],
        pass,
        nodes: 1200,
    };
    let found = search.solve(&order);
    *clipped |= !found && search.nodes == 0;
    found.then(|| {
        search
            .assignment
            .iter()
            .enumerate()
            .map(|(i, &j)| options[i][j].route.clone())
            .collect()
    })
}

pub(super) fn variants(
    layout: &Placement,
    graph: &Hardware,
    limits: Limits,
) -> Result<Vec<Placement>> {
    let pinned: BTreeSet<_> = layout
        .data_of_qubit
        .iter()
        .chain(&layout.ancilla_of_stab)
        .copied()
        .collect();
    ensure!(
        pinned.len() <= limits.max_qubits,
        "The fixed data and readout roots already require {} qubits",
        pinned.len()
    );
    let mut choices = vec![];
    for i in 0..layout.m {
        let options = row_options(layout, graph, i, limits.max_bridges);
        ensure!(
            !options.is_empty(),
            "No route found for S{} within the {}-bridge limit and fixed root",
            i + 1,
            limits.max_bridges
        );
        choices.push(options);
    }
    let mut variants = vec![];
    let mut add = |routes: Option<Vec<Route>>| {
        let mut copy = layout.clone();
        copy.bridge_of_stab = routes;
        copy.flags_of_stab = vec![vec![]; layout.m];
        if super::flags::carriers(&copy).len() <= limits.max_qubits
            && copy
                .bridge_of_stab
                .iter()
                .flatten()
                .flat_map(|r| &r.members[1..])
                .collect::<BTreeSet<_>>()
                .len()
                <= limits.max_bridge_sites
            && copy.validate(graph).is_ok()
            && !variants
                .iter()
                .any(|v: &Placement| v.bridge_of_stab == copy.bridge_of_stab)
        {
            variants.push(copy);
        }
        variants.len() >= limits.limit.saturating_mul(2)
    };
    if layout
        .bridge_of_stab
        .as_ref()
        .is_none_or(|routes| routes.iter().all(|r| r.edges.len() <= limits.max_bridges))
    {
        add(layout.bridge_of_stab.clone());
    }
    let mut order: Vec<_> = (0..layout.m).collect();
    order.sort_by_key(|&i| choices[i].len());
    let mut occupied = vec![0; layout.data.len()];
    for &v in &pinned {
        occupied[v] = 1;
    }
    let passes = if choices.iter().all(|c| c.len() == 1) {
        1
    } else {
        (2 * limits.limit + 4).min(32)
    };
    for pass in 0..passes {
        let mut search = RouteSearch {
            options: &choices,
            graph,
            distinct: layout.distinct_ancilla == Some(true),
            fixed_roots: true,
            occupied: occupied.clone(),
            remaining: limits.max_qubits - pinned.len(),
            bridge_left: limits.max_bridge_sites,
            bridge_uses: vec![0; layout.data.len()],
            active: BTreeSet::new(),
            assignment: vec![0; layout.m],
            pass,
            nodes: 5000,
        };
        if search.solve(&order) {
            let routes: Vec<_> = search
                .assignment
                .iter()
                .enumerate()
                .map(|(i, &j)| choices[i][j].route.clone())
                .collect();
            let tree =
                layout.bridge_of_stab.is_some() || routes.iter().any(|r| !r.edges.is_empty());
            if add(tree.then_some(routes)) {
                break;
            }
        }
    }
    ensure!(
        !variants.is_empty(),
        "No bridge allocation found within the qubit and coupler limits"
    );
    Ok(variants)
}

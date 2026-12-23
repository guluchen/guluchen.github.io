//! Assign data columns with forward checking, then assign all measurement
//! trees together. A deterministic work budget keeps replay independent of
//! CPU speed and the Monte Carlo seed. A cutoff never means UNSAT.
use super::{blocks::Groups, Pool};
use crate::allocation::{routes, Limits};
use crate::hardware::{Hardware, Placement};
use std::cmp::Reverse;

pub(super) struct Search<'a> {
    graph: &'a Hardware,
    seed: &'a Placement,
    limits: Limits,
    groups: Groups,
    support: &'a [Vec<usize>],
    incidence: Vec<Vec<usize>>,
    order: Vec<usize>,
    occupied: Vec<u8>,
    assigned: Vec<usize>,
    left: Vec<usize>,
    work: usize,
    leaves: usize,
    pool: &'a mut Pool,
}

impl<'a> Search<'a> {
    pub fn run(
        graph: &'a Hardware,
        seed: &'a Placement,
        limits: Limits,
        support: &'a [Vec<usize>],
        pool: &'a mut Pool,
    ) {
        let size = seed.data.len();
        let mut incidence = vec![vec![]; seed.n];
        for (i, cols) in support.iter().enumerate() {
            for &q in cols {
                incidence[q].push(i);
            }
        }
        // Prefer columns that further constrain partially assigned checks.
        let mut order = Vec::with_capacity(seed.n);
        let mut hits = vec![0usize; seed.m];
        let mut pending: Vec<_> = (0..seed.n).collect();
        while !pending.is_empty() {
            let k = (0..pending.len())
                .max_by_key(|&j| {
                    let q = pending[j];
                    (
                        incidence[q]
                            .iter()
                            .map(|&i| 1u32 << hits[i].min(20))
                            .sum::<u32>(),
                        Reverse(q),
                    )
                })
                .unwrap();
            let q = pending.swap_remove(k);
            order.push(q);
            for &i in &incidence[q] {
                hits[i] += 1;
            }
        }
        let groups = Groups::build(
            graph,
            size,
            limits.max_bridges,
            support.iter().map(Vec::len).min().unwrap_or(1),
        );
        pool.clipped |= groups.clipped;
        if support
            .iter()
            .any(|cols| !groups.blocks.iter().any(|b| b.outer.len() >= cols.len()))
        {
            return;
        }
        let mut s = Self {
            graph,
            seed,
            limits,
            groups,
            support,
            incidence,
            order,
            occupied: vec![0; size],
            assigned: vec![usize::MAX; seed.n],
            left: support.iter().map(Vec::len).collect(),
            work: 0,
            leaves: 0,
            pool,
        };
        let domains = vec![vec![]; seed.m];
        for pass in 0..3 {
            // Search alternative readout roots on the supplied data first,
            // a new embedding next, then the neighborhood of the input.
            s.work = if pass == 0 { 1_000_000 } else { 4_000_000 };
            s.leaves = if pass == 0 { 1 } else { 36 };
            s.assign(0, &domains, pass);
            if s.work == 0 || (pass != 0 && s.leaves == 0) {
                s.pool.clipped = true;
            }
        }
    }

    fn spend(&mut self, work: usize) -> bool {
        self.work = self.work.saturating_sub(work);
        self.work > 0
    }

    fn sites(&mut self, q: usize, domains: &[Vec<usize>], pass: usize) -> Vec<usize> {
        let home = self.seed.data_of_qubit[q];
        if pass == 0 {
            return vec![home];
        }
        let size = self.occupied.len();
        if !self.spend(size) {
            return vec![];
        }
        let mut scores = vec![Some(0usize); size];
        for &i in &self.incidence[q] {
            if domains[i].is_empty() {
                continue;
            }
            let mut count = vec![0usize; size];
            for &k in &domains[i] {
                let b = &self.groups.blocks[k];
                self.work = self.work.saturating_sub(1 + b.outer.len());
                if self.work == 0 {
                    return vec![];
                }
                // A direct connection needs fewer two-qubit operations.
                for &v in &b.outer {
                    count[v] += 1 << (3 - b.members.len());
                }
            }
            for (s, n) in scores.iter_mut().zip(count) {
                *s = s.filter(|_| n > 0).map(|a| a + n);
            }
        }
        let mut sites: Vec<_> = (0..size)
            .filter(|&v| {
                self.occupied[v] == 0
                    && scores[v].is_some()
                    && (self.seed.distinct_ancilla != Some(true)
                        || self.graph.neighbors(v).len() >= self.incidence[q].len())
            })
            .collect();
        sites.sort_unstable_by_key(|&v| {
            (
                pass == 2 && v != home,
                Reverse(scores[v]),
                Reverse(self.groups.by_site[v].len()),
                self.seed.data[v] == 1 && pass == 1,
                v,
            )
        });
        sites
    }

    /// Remove groups that use data sites, miss a required column or
    /// have too few remaining neighbors to cover a check.
    fn restrict(&mut self, q: usize, v: usize, domains: &[Vec<usize>]) -> Option<Vec<Vec<usize>>> {
        let mut next = Vec::with_capacity(self.seed.m);
        let mut needed = 0;
        for (i, old) in domains.iter().enumerate() {
            let touches = self.incidence[q].binary_search(&i).is_ok();
            if old.is_empty() && !touches {
                next.push(vec![]);
                needed += 1;
                continue;
            }
            let source = if old.is_empty() {
                &self.groups.by_site[v]
            } else {
                old
            };
            let mut kept = Vec::new();
            for &k in source {
                let b = &self.groups.blocks[k];
                self.work = self.work.saturating_sub(1 + b.outer.len());
                if self.work == 0 {
                    return None;
                }
                if b.outer.len() < self.support[i].len()
                    || b.members.iter().any(|&u| self.occupied[u] != 0)
                    || (touches && !old.is_empty() && b.outer.binary_search(&v).is_err())
                    || b.outer
                        .iter()
                        .filter(|&&u| self.occupied[u] == 0)
                        .take(self.left[i])
                        .count()
                        < self.left[i]
                {
                    continue;
                }
                kept.push(k);
            }
            // The blocks are built in increasing order of group size.
            needed += self.groups.blocks[*kept.first()?].members.len();
            next.push(kept);
        }
        if self.seed.distinct_ancilla == Some(true)
            && (self.seed.n + needed > self.limits.max_qubits
                || needed - self.seed.m > self.limits.max_bridge_sites)
        {
            return None;
        }
        Some(next)
    }

    fn assign(&mut self, depth: usize, domains: &[Vec<usize>], pass: usize) {
        if depth == self.seed.n {
            self.leaves -= 1;
            self.pool.examined += 1;
            self.measure(domains);
            return;
        }
        let q = self.order[depth];
        let sites = self.sites(q, domains, pass);
        for &i in &self.incidence[q] {
            self.left[i] -= 1;
        }
        for v in sites {
            if self.leaves == 0 || !self.spend(1 + self.seed.m) {
                break;
            }
            self.occupied[v] = 1;
            self.assigned[q] = v;
            if let Some(next) = self.restrict(q, v, domains) {
                self.assign(depth + 1, &next, pass);
            }
            self.occupied[v] = 0;
        }
        for &i in &self.incidence[q] {
            self.left[i] += 1;
        }
    }

    fn measure(&mut self, domains: &[Vec<usize>]) {
        let mut rows = Vec::with_capacity(self.seed.m);
        for (i, domain) in domains.iter().enumerate() {
            let terms: Vec<_> = self.support[i].iter().map(|&q| self.assigned[q]).collect();
            let mut choices = vec![];
            for &k in domain {
                if !self.spend(8 + terms.len()) {
                    return;
                }
                if self.groups.blocks[k].append(self.graph, &terms, &mut choices) {
                    self.pool.clipped = true;
                    break;
                }
            }
            if choices.is_empty() {
                return;
            }
            rows.push(choices);
        }
        let distinct = self.seed.distinct_ancilla == Some(true);
        for pass in [0, 2, 1, 4, 5] {
            if let Some(trees) = routes::choose_roots(
                &rows,
                self.graph,
                &self.occupied,
                distinct,
                self.limits,
                pass,
                &mut self.pool.clipped,
            ) {
                self.pool
                    .offer(self.seed, self.graph, self.limits, &self.assigned, trees);
            }
            if rows.iter().all(|r| r.len() == 1) {
                break;
            }
        }
    }
}

//! Candidate measurement groups, as in EasyQECC's small-PCM placement
//! search. A connected group of at most three sites has a center. Any
//! member can be the readout root. External neighbors can carry data.
use super::super::routes::{expand, OptionRow};
use crate::hardware::Hardware;

pub(super) struct Block {
    pub members: Vec<usize>,
    pub outer: Vec<usize>,
}

impl Block {
    /// Try the central root and each orientation of a chain. A triangle
    /// is generated once per center to retain distinct optional couplers.
    pub fn append(&self, graph: &Hardware, terms: &[usize], choices: &mut Vec<OptionRow>) -> bool {
        match *self.members.as_slice() {
            [a] => expand(choices, graph, terms, a, &[]),
            [a, b] => {
                expand(choices, graph, terms, a, &[(a, b)])
                    || expand(choices, graph, terms, b, &[(b, a)])
            }
            [a, b, c] => {
                expand(choices, graph, terms, a, &[(a, b), (a, c)])
                    || expand(choices, graph, terms, b, &[(b, a), (a, c)])
                    || expand(choices, graph, terms, c, &[(c, a), (a, b)])
            }
            _ => unreachable!(),
        }
    }
}

pub(super) struct Groups {
    pub blocks: Vec<Block>,
    pub by_site: Vec<Vec<usize>>,
    pub clipped: bool,
}

impl Groups {
    pub fn build(graph: &Hardware, size: usize, cap: usize, min_weight: usize) -> Self {
        let mut groups = Self {
            blocks: vec![],
            by_site: vec![vec![]; size],
            clipped: false,
        };
        // Bound both memory and work on dense devices and custom graphs.
        let mut remaining = 300_000usize;
        let mut add = |members: &[usize]| {
            let cost = 1 + members
                .iter()
                .map(|&u| graph.neighbors(u).len())
                .sum::<usize>();
            if cost > remaining || groups.blocks.len() >= 24_000 {
                groups.clipped = true;
                return false;
            }
            remaining -= cost;
            let mut outer: Vec<_> = members
                .iter()
                .flat_map(|&v| graph.neighbors(v))
                .copied()
                .filter(|v| !members.contains(v))
                .collect();
            outer.sort_unstable();
            outer.dedup();
            if outer.len() >= min_weight {
                let i = groups.blocks.len();
                for &v in &outer {
                    groups.by_site[v].push(i);
                }
                groups.blocks.push(Block {
                    members: members.to_vec(),
                    outer,
                });
            }
            true
        };
        for a in 0..size {
            if !add(&[a]) {
                return groups;
            }
        }
        if cap >= 1 {
            for a in 0..size {
                for &b in graph.neighbors(a) {
                    if a < b && !add(&[a, b]) {
                        return groups;
                    }
                }
            }
        }
        if cap >= 2 {
            for a in 0..size {
                let neighbors = graph.neighbors(a);
                for (j, &b) in neighbors.iter().enumerate() {
                    for &c in &neighbors[..j] {
                        if !add(&[a, b, c]) {
                            return groups;
                        }
                    }
                }
            }
        }
        groups
    }
}

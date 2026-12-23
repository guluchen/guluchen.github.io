//! Transport for the browser and the standalone executable. Coupler
//! endpoints are hardware IDs. Layout and wire indices refer to vertices
//! in the supplied order. An optional group allows at most one edge.

use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};

#[derive(Deserialize)]
pub(super) struct GraphSpec {
    pub vertices: Vec<u32>,
    edges: Vec<[u32; 2]>,
    #[serde(default)]
    amo_groups: Vec<Vec<[u32; 2]>>,
}

type Edge = (usize, usize);

fn edge(a: usize, b: usize) -> Edge {
    (a.min(b), a.max(b))
}

pub(super) struct Hardware {
    ids: Vec<u32>,
    adj: Vec<Vec<usize>>,
    groups: Vec<BTreeSet<Edge>>,
}

impl Hardware {
    pub fn build(spec: &GraphSpec) -> Result<Self> {
        let ids = &spec.vertices;
        let index: HashMap<_, _> = ids
            .iter()
            .copied()
            .enumerate()
            .map(|(i, v)| (v, i))
            .collect();
        ensure!(index.len() == ids.len(), "Duplicate hardware identifiers");
        let mut adj = vec![Vec::new(); ids.len()];
        let mut connect = |&[a, b]: &[u32; 2]| -> Result<Edge> {
            let u = *index.get(&a).context("Coupler uses an unknown vertex")?;
            let v = *index.get(&b).context("Coupler uses an unknown vertex")?;
            ensure!(u != v, "Self coupling on v{a}");
            adj[u].push(v);
            adj[v].push(u);
            Ok(edge(u, v))
        };
        let hard = spec
            .edges
            .iter()
            .map(&mut connect)
            .collect::<Result<HashSet<_>>>()?;
        let mut groups = vec![];
        for raw in &spec.amo_groups {
            let mut set = raw
                .iter()
                .map(&mut connect)
                .collect::<Result<BTreeSet<_>>>()?;
            set.retain(|e| !hard.contains(e));
            if set.len() > 1 {
                groups.push(set);
            }
        }
        for row in &mut adj {
            row.sort_unstable();
            row.dedup();
        }
        Ok(Self {
            ids: ids.clone(),
            adj,
            groups,
        })
    }

    pub fn id_at(&self, i: usize) -> u32 {
        self.ids[i]
    }
    pub fn allows(&self, edges: &BTreeSet<Edge>) -> bool {
        self.groups
            .iter()
            .all(|g| edges.intersection(g).nth(1).is_none())
    }

    pub fn neighbors(&self, i: usize) -> &[usize] {
        &self.adj[i]
    }
}

#[derive(Deserialize, Serialize, Clone, PartialEq, Eq)]
pub(super) struct Route {
    pub members: Vec<usize>,
    pub edges: Vec<Edge>,
    pub controls: Vec<usize>,
}

#[derive(Deserialize, Serialize, Clone, PartialEq, Eq)]
pub(super) struct Placement {
    pub n: usize,
    pub m: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub k: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rank: Option<usize>,
    pub data_of_qubit: Vec<usize>,
    pub ancilla_of_stab: Vec<usize>,
    pub flags_of_stab: Vec<Vec<usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bridge_of_stab: Option<Vec<Route>>,
    /// Absent on legacy inputs which used exclusive flags.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub distinct_ancilla: Option<bool>,
    pub data: Vec<u8>,
    pub h_x: Vec<Vec<u8>>,
    pub h_z: Vec<Vec<u8>>,
}

impl Placement {
    pub fn validate(&self, graph: &Hardware) -> Result<()> {
        let size = graph.ids.len();
        ensure!(
            self.m == self.ancilla_of_stab.len()
                && self.m == self.flags_of_stab.len()
                && self.m == self.h_x.len()
                && self.m == self.h_z.len(),
            "Inconsistent check counts"
        );
        let mut data = vec![0u8; size];
        ensure!(
            self.data_of_qubit.len() == self.n,
            "Inconsistent data column count"
        );
        for &q in &self.data_of_qubit {
            ensure!(q < size && data[q] == 0, "Invalid data placement");
            data[q] = 1;
        }
        ensure!(
            self.data == data,
            "Data mask does not match the column placement"
        );
        let mut busy: HashSet<_> = self.data_of_qubit.iter().copied().collect();
        for &a in &self.ancilla_of_stab {
            ensure!(a < size && data[a] == 0, "Invalid syndrome ancilla");
            ensure!(
                busy.insert(a) || self.distinct_ancilla != Some(true),
                "Distinct syndrome ancillas requested"
            );
        }
        if let Some(routes) = &self.bridge_of_stab {
            ensure!(routes.len() == self.m, "Incorrect number of bridge routes");
            let mut occupied = HashSet::new();
            for (i, r) in routes.iter().enumerate() {
                let root = self.ancilla_of_stab[i];
                ensure!(
                    r.members.first() == Some(&root)
                        && r.members.len() <= 3
                        && r.edges.len() + 1 == r.members.len(),
                    "Invalid bridge tree at S{}",
                    i + 1
                );
                let mut tree = HashSet::from([root]);
                for (&v, &(u, child)) in r.members[1..].iter().zip(&r.edges) {
                    ensure!(
                        v < size
                            && data[v] == 0
                            && child == v
                            && tree.contains(&u)
                            && tree.insert(v),
                        "Invalid parent or child at S{}",
                        i + 1
                    );
                }
                ensure!(
                    self.distinct_ancilla != Some(true) || tree.is_disjoint(&occupied),
                    "Distinct measurement groups overlap"
                );
                ensure!(
                    r.controls.iter().all(|u| tree.contains(u)),
                    "Control outside its bridge tree"
                );
                busy.extend(&tree);
                occupied.extend(tree);
            }
        }
        let mut claimed = HashSet::new();
        for row in &self.flags_of_stab {
            let mut local = HashSet::new();
            for &f in row {
                ensure!(
                    f < size && !busy.contains(&f) && local.insert(f),
                    "Each check needs distinct idle flag neighbors"
                );
                ensure!(
                    self.distinct_ancilla == Some(false) || claimed.insert(f),
                    "Each flag needs an exclusive idle neighbor"
                );
            }
        }
        for row in self.h_x.iter().chain(&self.h_z) {
            ensure!(
                row.len() == size && row.iter().zip(&data).all(|(v, d)| v <= d),
                "Expected binary PCM rows supported only on data vertices"
            );
        }
        self.activated_edges(graph)?;
        Ok(())
    }

    pub fn activated_edges(&self, graph: &Hardware) -> Result<Vec<Edge>> {
        let mut active = BTreeSet::new();
        let mut require = |a: usize, v: usize| -> Result<()> {
            ensure!(
                graph.adj[a].binary_search(&v).is_ok(),
                "Missing coupling v{}–v{}",
                graph.id_at(a),
                graph.id_at(v)
            );
            active.insert(edge(a, v));
            Ok(())
        };
        for (i, &a) in self.ancilla_of_stab.iter().enumerate() {
            let support = self
                .data_of_qubit
                .iter()
                .filter(|&&v| self.h_x[i][v] | self.h_z[i][v] != 0);
            if let Some(routes) = &self.bridge_of_stab {
                let r = &routes[i];
                for &(u, v) in &r.edges {
                    require(u, v)?;
                }
                ensure!(
                    r.controls.len() == support.clone().count(),
                    "Incorrect bridge control count at S{}",
                    i + 1
                );
                for (&u, &v) in r.controls.iter().zip(support) {
                    require(u, v)?;
                }
            } else {
                for &v in support {
                    require(a, v)?;
                }
            }
            for &v in &self.flags_of_stab[i] {
                require(a, v)?;
            }
        }
        for group in &graph.groups {
            ensure!(
                active.intersection(group).nth(1).is_none(),
                "Required edges conflict in an at-most-one group"
            );
        }
        Ok(active.into_iter().collect())
    }
}

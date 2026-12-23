//! A direct embedding of these three dependent XX checks on three
//! columns with distinct roots exists exactly when the device has a
//! simple six-cycle. Compare to a graph-only oracle, not to our router.
use super::*;
use crate::hardware::GraphSpec;
use serde_json::json;

fn has_cycle(edges: &[[u32; 2]]) -> bool {
    fn dfs(adj: &[[bool; 7]; 7], first: usize, at: usize, seen: u8) -> bool {
        if seen.count_ones() == 6 {
            return adj[at][first];
        }
        (0..7).any(|v| seen & (1 << v) == 0 && adj[at][v] && dfs(adj, first, v, seen | (1 << v)))
    }
    let mut adj = [[false; 7]; 7];
    for &[a, b] in edges {
        adj[a as usize][b as usize] = true;
        adj[b as usize][a as usize] = true;
    }
    (0..7).any(|v| dfs(&adj, v, v, 1 << v))
}

#[test]
fn direct_placement_matches_small_graph_oracle() {
    let seed: Placement = serde_json::from_value(json!({"n":3,"m":3,"rank":2,"k":1,
        "data":[1,1,1,0,0,0,0],"data_of_qubit":[0,1,2],"ancilla_of_stab":[3,4,5],
        "flags_of_stab":[[],[],[]],"distinct_ancilla":true,
        "h_x":[[1,1,0,0,0,0,0],[0,1,1,0,0,0,0],[1,0,1,0,0,0,0]],
        "h_z":vec![vec![0;7];3],
        "bridge_of_stab":[{"members":[3,6],"edges":[[3,6]],"controls":[3,6]},
                          {"members":[4],"edges":[],"controls":[4,4]},
                          {"members":[5],"edges":[],"controls":[5,5]}]}))
    .unwrap();
    let limits = Limits {
        max_qubits: 6,
        max_bridges: 0,
        max_bridge_sites: 0,
        max_flags: 0,
        max_flag_sites: 0,
        limit: 1,
    };
    let chords = [
        [0, 1],
        [0, 2],
        [0, 4],
        [0, 6],
        [1, 3],
        [1, 5],
        [2, 3],
        [2, 6],
    ];
    let mut sat = 0;
    for mask in 0..1 << chords.len() {
        let mut edges = vec![[0, 3], [3, 6], [6, 1], [1, 4], [4, 2], [2, 5], [5, 0]];
        for (i, &e) in chords.iter().enumerate() {
            if mask & (1 << i) != 0 {
                edges.push(e);
            }
        }
        let expected = has_cycle(&edges);
        let spec: GraphSpec =
            serde_json::from_value(json!({"vertices":[0,1,2,3,4,5,6],"edges":edges})).unwrap();
        let graph = Hardware::build(&spec).unwrap();
        seed.validate(&graph).unwrap();
        let search = alternatives(&seed, &graph, limits, 1).unwrap();
        assert_eq!(!search.layouts.is_empty(), expected, "chords {mask:#x}");
        if let Some(layout) = search.layouts.first() {
            layout.validate(&graph).unwrap();
            assert!(layout.bridge_of_stab.is_none());
            assert_eq!(flags::carriers(layout).len(), 6);
            verify(&seed, layout).unwrap();
            sat += 1;
        }
    }
    assert!((1..256).contains(&sat));
}

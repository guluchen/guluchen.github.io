use easyqecc_boris::run;
use serde_json::{json, Value};

fn shared_steane() -> Value {
    let mut hx = vec![vec![0; 11]; 6];
    let mut hz = hx.clone();
    let mut edges = vec![];
    for (c, b) in [4, 2, 1].iter().enumerate() {
        for q in 0..7 {
            if (7 - q) & b != 0 {
                hx[c][q] = 1;
                hz[c + 3][q] = 1;
                edges.push([7 + c, q]);
            }
        }
        edges.push([7 + c, 10]);
    }
    json!({"graph":{"vertices":(0..11).collect::<Vec<_>>(), "edges":edges},
        "layout":{"params":{"distinct_ancilla":false}, "layout":{
            "n":7, "m":6, "data":[1,1,1,1,1,1,1,0,0,0,0],
            "data_of_qubit":[0,1,2,3,4,5,6], "ancilla_of_stab":[7,8,9,7,8,9],
            "flags_of_stab":[[10],[10],[10],[10],[10],[10]], "h_x":hx,"h_z":hz}}})
}

#[test]
fn one_physical_flag_six_verified_intervals_and_two_memory_bases() {
    let mut req = shared_steane();
    let result = run(req.clone()).unwrap();
    assert_eq!(result["verified"], true);
    assert!(result.get("fallback").is_none());
    assert_eq!(result["mapping"]["ok"], true);
    assert_eq!(
        result["mapping"]["stim_vertices"],
        json!((0..11).collect::<Vec<_>>())
    );
    for basis in ["X", "Z"] {
        let block = &result["circuit"][basis];
        assert_eq!(block["batches"].as_array().unwrap().len(), 3);
        req["memory"] = json!({"basis":basis,"p":0.0,"rounds":3,"sample":{"shots":128,"seed":1}});
        // Use an interval list whose readout order differs from the batch order.
        req["flags"] = result["flags"].clone();
        for kind in ["X", "Z"] {
            req["flags"][kind].as_array_mut().unwrap().rotate_right(1);
        }
        let checked = run(req.clone()).unwrap();
        assert_eq!(checked["circuit"][basis]["batches"][0]["flags"], json!([1]));
        let memory = &checked["memory"];
        assert_eq!(memory["num_qubits"], 11);
        assert_eq!(memory["sample"]["pass"], 128);
        assert_eq!(memory["sample"]["undecided"], 0);
        let stim = memory["stim"].as_str().unwrap();
        for op in ["R 10", "RX 10", "M 10", "MX 10"] {
            assert_eq!(stim.lines().filter(|&l| l == op).count(), 9);
        }
        assert_eq!(stim.matches("DETECTOR ").count(), 30);
    }
}

#[test]
fn shared_neighbor_can_be_allocated_but_cannot_alias_other_roles() {
    let mut req = shared_steane();
    let empty = vec![Vec::<usize>::new(); 6];
    req["layout"]["layout"]["flags_of_stab"] = json!(empty);
    let auto = run(req.clone()).unwrap();
    assert_eq!(
        auto["mapping"]["flags_of_stab"],
        json!([[10], [10], [10], [10], [10], [10]])
    );
    assert_eq!(auto["verified"], true);
    for row in [json!([10, 10]), json!([0]), json!([9])] {
        let mut invalid = req.clone();
        invalid["layout"]["layout"]["flags_of_stab"][0] = row;
        assert!(run(invalid).is_err());
    }
    req["layout"]["params"]["distinct_ancilla"] = json!(true);
    assert!(run(req).is_err());
    let mut conflict = shared_steane();
    conflict["graph"]["edges"]
        .as_array_mut()
        .unwrap()
        .retain(|pair| pair[1] != 10);
    conflict["graph"]["amo_groups"] = json!([[[7, 10], [8, 10], [9, 10]]]);
    assert!(run(conflict).is_err());
}

#[test]
fn only_direct_witnesses_from_a_bridge_enabled_solver_use_boris() {
    let mut req = shared_steane();
    let routes =
        [7, 8, 9, 7, 8, 9].map(|root| json!({"members":[root],"edges":[],"controls":vec![root;4]}));
    req["layout"]["layout"]["bridge_of_stab"] = json!(routes);
    assert_eq!(run(req.clone()).unwrap()["verified"], true);
    for route in [
        json!({"members":[7,10],"edges":[[7,10]],"controls":[7,7,7,10]}),
        json!({"members":[7],"edges":[],"controls":[7,7,7,8]}),
        json!({"members":[7],"edges":[],"controls":[7,7,7]}),
    ] {
        req["layout"]["layout"]["bridge_of_stab"][0] = route;
        assert!(run(req.clone()).is_err());
    }
}

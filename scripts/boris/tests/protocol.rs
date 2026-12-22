use easyqecc_boris::run;
use serde_json::{json, Value};

fn steane() -> Value {
    let h: Vec<Vec<u8>> = [4, 2, 1]
        .iter()
        .map(|b| (1..=7).rev().map(|q| u8::from(q & b != 0)).collect())
        .collect();
    json!({"h_x":h,"h_z":h})
}

#[test]
fn exact_flags_tables_and_replay() {
    let mut input = steane();
    let auto = run(input.clone()).unwrap();
    let mut export = auto.clone();
    export["request"] = input.clone();
    export["verified"] = json!(false);
    export["n"] = json!(9999);
    assert_eq!(run(export).unwrap(), auto);
    assert!(run(auto.clone()).is_err());
    assert_eq!(auto["k"], 1);
    assert!(auto["mapping"].is_null());
    assert_eq!(auto["verified"], true);
    let x = &auto["sectors"]["X"];
    assert_eq!(x["d_code"], 3);
    assert_eq!(x["d_ext"], 2);
    assert_eq!(x["d_fext"], 3);
    assert_eq!(x["flags"], json!([[0, 3, 7], [1, 3, 7], [2, 3, 7]]));
    assert_eq!(x["flag_table"].as_array().unwrap().len(), 12);
    assert_eq!(x["unflagged_table"].as_array().unwrap().len(), 8);
    input["flags"] = auto["flags"].clone();
    let replay = run(input.clone()).unwrap();
    assert_eq!(replay["sectors"], auto["sectors"]);
    input["flags"]["X"] = json!([]);
    assert_eq!(run(input.clone()).unwrap()["verified"], false);
    input["flags"]["X"] = json!([[0, 2, 5]]);
    assert!(run(input).is_err());
}

#[test]
fn alternate_rules_and_redundant_checks() {
    let mut input = steane();
    input["table"] = json!("dangerous");
    input["miss"] = json!("detect");
    input["unflagged"] = json!("plain");
    input["backprop"] = json!(false);
    let model = run(input.clone()).unwrap();
    let x = &model["sectors"]["X"];
    assert!(x["flag_table"].as_array().unwrap().len() < 12);
    assert!(x["unflagged_table"].is_null());
    assert!(x["verification"]["counts"].get("backprop").is_none());
    input["table"] = json!("bad");
    assert!(run(input).is_err());
    let mut redundant = steane();
    let duplicate = redundant["h_z"][0].clone();
    redundant["h_z"].as_array_mut().unwrap().push(duplicate);
    redundant["readouts"] = json!([{"sector":"X","rounds":[{"syndrome":"0001","flags":"000"}]}]);
    let r = run(redundant).unwrap();
    assert_eq!(r["k"], 1);
    assert_eq!(r["readouts"][0]["declined"], true);
}

#[test]
fn non_contiguous_graph_ids_and_exclusive_flags() {
    let matrix = steane();
    let ids: Vec<_> = (0..16).map(|i| 10 * i + 2).collect();
    let mut edges = vec![];
    let mut hx = vec![vec![0; 16]; 6];
    let mut hz = hx.clone();
    for c in 0..3 {
        for q in 0..7 {
            if matrix["h_x"][c][q] == 1 {
                hx[c][q] = 1;
                hz[c + 3][q] = 1;
                edges.push([ids[7 + c], ids[q]]);
            }
        }
        for j in 0..2 {
            edges.push([ids[7 + c], ids[10 + 2 * c + j]]);
        }
    }
    let mut req = json!({"graph":{"vertices":ids,"edges":edges},
        "layout":{"n":7,"m":6,"data":[1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0],
            "data_of_qubit":[0,1,2,3,4,5,6],"ancilla_of_stab":[7,8,9,7,8,9],
            "flags_of_stab":[[],[],[],[],[],[]],"h_x":hx,"h_z":hz}});
    let output = run(req.clone()).unwrap();
    assert_eq!(output["mapping"]["ok"], true);
    assert_eq!(output["mapping"]["physical_ids"][7], 72);
    let e = req["graph"]["edges"].as_array_mut().unwrap();
    let exclusive = e.split_off(e.len() - 2);
    req["graph"]["amo_groups"] = json!([exclusive]);
    let blocked = run(req.clone()).unwrap();
    assert_eq!(blocked["mapping"]["ok"], true);
    assert_eq!(blocked["verified"], false);
    assert_eq!(blocked["fallback"]["max_d_ext"], json!({"X":2,"Z":2}));
    let mut distances = ["X", "Z"].map(|s| blocked["sectors"][s]["d_fext"].as_u64().unwrap());
    distances.sort_unstable();
    assert_eq!(distances, [2, 3]);
    // Explicit intervals must still be diagnosed exactly as supplied.
    let mut pinned = req.clone();
    pinned["flags"] = output["flags"].clone();
    let explicit = run(pinned).unwrap();
    assert_eq!(explicit["mapping"]["ok"], false);
    assert_eq!(explicit["verified"], true);
    assert!(explicit.get("fallback").is_none());
    req["layout"]["data_of_qubit"][1] = json!(13);
    assert!(run(req).is_err());
}

#[test]
fn reject_malformed_codes() {
    for input in [
        json!({"h_x":[[1,1,1,1]],"h_z":[[1,1,1,1]]}),
        json!({"h_x":[[1,1,0]],"h_z":[[0,1,1]]}),
        json!({"h_x":[[2,1,0]],"h_z":[[1,1]]}),
        json!({"h_x":[[0,0]],"h_z":[[1,1]]}),
    ] {
        assert!(run(input).is_err());
    }
}

#[test]
fn both_memory_bases_and_agreement_order() {
    let mut req = steane();
    req["readouts"] = json!([
        {"sector":"X","rounds":[{"syndrome":"100","flags":"100"},{"syndrome":"100","flags":"000"}]},
        {"sector":"Z","rounds":[{"syndrome":"100","flags":"100"},{"syndrome":"100","flags":"000"}]},
        {"sector":"Z","rounds":[{"syndrome":"000","flags":"000"}],"final_syndrome":"111","data_error":"1000000"}
    ]);
    for (basis, sector) in [("X", "Z"), ("Z", "X")] {
        req["memory"] = json!({"basis":basis,"rounds":3,"p":0.001});
        let report = run(req.clone()).unwrap();
        let memory = &report["memory"];
        assert_eq!(memory["sector"], sector);
        assert_eq!(memory["num_qubits"], 19);
        let stim = memory["stim"].as_str().unwrap();
        assert_eq!(stim.matches("DETECTOR ").count(), 30);
        assert_eq!(stim.matches("OBSERVABLE_INCLUDE(").count(), 1);
        assert!(stim.contains("DEPOLARIZE1(0.001)"));
        let shots = &report["readouts"];
        assert_eq!(shots[0]["trace"][0]["round"], 2);
        assert_eq!(shots[1]["trace"][0]["round"], 0);
        assert_eq!(shots[2]["outcome"], "pass");
        assert_eq!(shots[2]["correction"], json!([0]));
    }
    req["readouts"][1]["rounds"][0]["flags"] = json!("20");
    assert!(run(req).is_err());
}

#[test]
fn distance_four_corrects_or_detects_and_declines_unseen_flags() {
    // Two levels of [[4,2,2]] checks, giving a CSS [[16,4,4]] with Hx = Hz.
    let mut rows: Vec<Vec<u8>> = (0..4)
        .map(|b| (0..16).map(|q| u8::from(q / 4 == b)).collect())
        .collect();
    rows.extend([[1, 1, 0, 0].repeat(4), [1, 0, 1, 0].repeat(4)]);
    let report = run(json!({"h_x":rows,"h_z":rows,
        "memory":{"basis":"Z","rounds":3,"p":0.003,"sample":{"shots":512,"seed":7}},
        "readouts":[
        {"sector":"X","rounds":[{"syndrome":"000000","flags":"1111111111"}]},
        {"sector":"X","rounds":[{"syndrome":"000000","flags":"1111111111"}],
         "final_syndrome":"000000","data_error":"0000000000000000"}
    ]}))
    .unwrap();
    assert_eq!(report["verified"], true);
    for axis in ["X", "Z"] {
        let s = &report["sectors"][axis];
        assert_eq!(s["d_code"], 4);
        assert_eq!(s["d_ext"], 1);
        assert_eq!(s["d_fext"], 4);
        assert_eq!(s["flags"].as_array().unwrap().len(), 10);
        let p = &s["verification"]["pairs"];
        assert_eq!(p["pairs"], 14028);
        assert_eq!(p["logical"], 0);
        assert!(p["detected"].as_u64().unwrap() > 0);
    }
    assert_eq!(report["readouts"][0]["declined"], true);
    assert_eq!(report["readouts"][0]["rejected"], false);
    assert_eq!(report["readouts"][1]["outcome"], "rejected");
    let sample = &report["memory"]["sample"];
    assert_eq!(sample["final"], "decode");
    assert_eq!(sample["undecided"], 0);
    assert!(sample["rejected"].as_u64().unwrap() > 0);
}

#[test]
fn final_data_readout_is_the_default_and_preserves_all_shots() {
    for basis in ["X", "Z"] {
        let mut req = steane();
        req["memory"] = json!({"basis":basis,"rounds":3,"p":0.002,
            "sample":{"shots":1000,"seed":19}});
        let default = run(req.clone()).unwrap();
        let stats = &default["memory"]["sample"];
        assert_eq!(stats["final"], "decode");
        assert_eq!(stats["undecided"], 0);
        assert_eq!(stats["rejected"], 0);
        assert_eq!(stats["shots"], 1000);
        assert_eq!(
            stats["pass"].as_u64().unwrap() + stats["logical"].as_u64().unwrap(),
            1000
        );
        req["memory"]["sample"]["final"] = json!("decode");
        assert_eq!(run(req.clone()).unwrap()["memory"], default["memory"]);
        req["memory"]["sample"]["final"] = json!("check");
        let history = run(req).unwrap();
        assert_eq!(history["memory"]["stim"], default["memory"]["stim"]);
        assert!(history["memory"]["sample"]["undecided"].as_u64().unwrap() > 0);
    }
}

#[test]
fn seeded_memory_runs_obey_counts_and_boundary_rules() {
    for basis in ["X", "Z"] {
        let mut req = steane();
        req["memory"] = json!({"rounds":3,"basis":basis,"p":0.0,
            "sample":{"shots":100,"seed":5,"final":"check"}});
        let clean = run(req.clone()).unwrap();
        assert_eq!(clean["memory"]["sample"]["pass"], 100);
        req["memory"]["p"] = json!(0.01);
        req["memory"]["sample"]["final"] = json!("decode");
        req["memory"]["sample"]["max_failures"] = json!(4);
        let a = run(req.clone()).unwrap();
        let b = run(req.clone()).unwrap();
        let stats = &a["memory"]["sample"];
        assert_eq!(*stats, b["memory"]["sample"]);
        assert_eq!(stats["logical"], 4);
        assert_eq!(stats["undecided"], 0);
        assert_eq!(stats["rejected"], 0);
        assert_eq!(
            stats["shots"].as_u64().unwrap(),
            stats["pass"].as_u64().unwrap() + 4
        );
        req["memory"]["sample"]["agree"] = json!(0);
        assert!(run(req).is_err());
    }
}

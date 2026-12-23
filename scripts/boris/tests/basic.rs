//! Gate-level requests in the same format as the inspector's primary circuit.
use easyqecc_boris::run;
use serde_json::{json, Value};

const SURFACE: &[&str] = &[
    "ZZ.ZZ....",
    "..Z..Z...",
    "...Z..Z..",
    "....ZZ.ZZ",
    "XX.......",
    ".XX.XX...",
    "...XX.XX.",
    ".......XX",
];

fn experiment(rows: &[&str], basis: &str, shared: bool) -> Value {
    let n = rows[0].len();
    let mut checks = vec![];
    let mut gates = vec![];
    for (i, row) in rows.iter().enumerate() {
        let ancilla = if shared { n } else { n + i };
        let is_z = row.chars().all(|c| matches!(c, 'Z' | '.'));
        let b = if is_z { "Z" } else { "X" };
        let mut support = vec![];
        gates.push(json!({"kind":"prepare","op":b,"qubits":[ancilla],"check":i}));
        for (q, p) in row.chars().enumerate().filter(|(_, p)| *p != '.') {
            support.push(json!({"q":q,"vertex":q,"pauli":p}));
            let (gate, qs) = if is_z {
                ('X', [q, ancilla])
            } else {
                (p, [ancilla, q])
            };
            gates.push(json!({"kind":"control","op":gate,"qubits":qs,"check":i}));
        }
        gates.push(json!({"kind":"measure","op":b,"qubits":[ancilla],"check":i,"bit":i}));
        checks.push(json!({"ancilla":ancilla,"support":support,"flags":[]}));
    }
    json!({"protocol":"basic-syndrome-extraction","circuit":{"data":(0..n).collect::<Vec<_>>(),
          "checks":checks,"gates":gates,"flagCount":0},
          "memory":{"basis":basis,"rounds":3,"p":0.001,"sample":{"shots":10000}}})
}

#[test]
fn three_rounds_cover_preparation_idle_gates_and_noisy_data_readout() {
    for (basis, logical, ambiguous) in [("X", 642, 2), ("Z", 673, 0)] {
        let mut req = experiment(SURFACE, basis, false);
        let r = run(req.clone()).unwrap();
        assert_eq!(r["layers_per_round"], 40);
        assert_eq!(r["k"], 1);
        assert_eq!(r["css"], true);
        assert_eq!(r["decoder"]["sector_distance"], 3);
        assert_eq!(r["decoder"]["ambiguous_keys"], ambiguous);
        let m = &r["memory"];
        assert_eq!(m["sample"]["logical"], logical);
        assert_eq!(m["sample"]["pass"], 10000 - logical);
        assert_eq!(m["sample"]["undecided"], 0);
        assert_eq!(m["sample"]["rejected"], 0);
        assert_eq!(m["sample"]["final"], "decode");
        assert_eq!(m["sample"]["agree"], 2);
        assert_eq!(m["num_qubits"], 17);
        assert_eq!(m["final_det"], json!([20, 21, 22, 23]));
        let stim = m["stim"].as_str().unwrap();
        assert_eq!(stim.matches("TICK\n").count(), 1 + 3 * 40);
        assert_eq!(stim.matches("DEPOLARIZE2(0.001)").count(), 3 * 24);
        assert_eq!(stim.matches("DEPOLARIZE1(0.001)").count(), 3 * 40);
        assert_eq!(stim.matches("_ERROR(0.001)").count(), 2 + 3 * 16);
        assert_eq!(stim.matches("DETECTOR").count(), 24);
        assert_eq!(stim.matches("OBSERVABLE_INCLUDE").count(), 1);
        let end = if basis == "X" {
            "Z_ERROR(0.001) 0 1 2 3 4 5 6 7 8\nMX 0 1 2 3 4 5 6 7 8\nDETECTOR"
        } else {
            "X_ERROR(0.001) 0 1 2 3 4 5 6 7 8\nM 0 1 2 3 4 5 6 7 8\nDETECTOR"
        };
        assert!(stim.contains(end));
        req["memory"]["idle"] = json!(false);
        req["memory"]["sample"] = Value::Null;
        let noiseless_idle = run(req).unwrap();
        assert!(!noiseless_idle["memory"]["stim"]
            .as_str()
            .unwrap()
            .contains("DEPOLARIZE1"));
        assert!(noiseless_idle["memory"]["sample"].is_null());
    }
}

#[test]
fn shared_wires_and_non_css_histories_never_need_hidden_outcomes() {
    for rows in [
        SURFACE,
        &["XY.ZY", "XXYX.", "YYY.X", "X.ZYX"][..],
        &["ZZ.", ".ZZ"][..],
    ] {
        for b in ["X", "Z"] {
            let mut q = experiment(rows, b, true);
            q["memory"]["p"] = json!(0);
            let r = run(q.clone()).unwrap();
            assert_eq!(r["memory"]["num_qubits"], rows[0].len() + 1);
            assert_eq!(r["memory"]["sample"]["pass"], 10000);
            if rows[0].contains('Y') {
                assert_eq!(r["decoder"]["kind"], "mixed-history");
                assert!(r["memory"]["stim"].as_str().unwrap().contains("CY "));
            }
            q["memory"]["p"] = json!(1);
            q["memory"]["sample"]["shots"] = json!(25);
            let noisy = run(q).unwrap();
            let s = &noisy["memory"]["sample"];
            assert_eq!(
                s["logical"].as_u64().unwrap() + s["pass"].as_u64().unwrap(),
                25
            );
        }
    }
}

#[test]
fn replay_discards_results_and_validates_gate_stream() {
    let q = experiment(SURFACE, "Z", false);
    let re = run(
        json!({"schema":"EasyQECC-memory-comparison-v1","runs":[{"request":q,"report":{"k":42}}]}),
    )
    .unwrap();
    assert_eq!(re["runs"][0]["report"]["k"], 1);
    assert_eq!(re["runs"][0]["report"], run(q.clone()).unwrap());
    for (path, bad) in [
        ("/circuit/data/1", json!(0)),
        ("/circuit/checks/0/ancilla", json!(5)),
        ("/circuit/gates/0/qubits/0", json!(3)),
        ("/circuit/gates/1/qubits/0", json!(8)),
        ("/circuit/gates/5/bit", json!(1)),
        ("/circuit/gates/1/tick", json!(1)),
        ("/memory/rounds", json!(4)),
        ("/memory/sample/shots", json!(0)),
        ("/memory/p", json!(1.1)),
        ("/memory/basis", json!("Y")),
    ] {
        let mut bad_q = q.clone();
        if path.ends_with("tick") {
            bad_q["circuit"]["gates"][1]["tick"] = bad;
        } else {
            *bad_q.pointer_mut(path).unwrap() = bad;
        }
        assert!(run(bad_q).is_err(), "{path}");
    }
    let mut bad = q;
    bad["memory"]["sample"]["final"] = json!("check");
    assert!(run(bad).is_err());
}

#[test]
fn schedules_reject_bad_entangling_order_and_invalid_replay_options() {
    let mut req = experiment(&["XX.", "ZZ."], "X", false);
    req["memory"] =
        json!({"basis":"X","scheduling":"joint","rounds":3,"p":0.0,"sample":{"shots":16}});
    let valid = run(req.clone()).unwrap();
    assert_eq!(valid["memory"]["sample"]["pass"], 16);
    // Both checks commute but interleaving the shared data gates in
    // opposite orders induces an uncancelled ancilla CNOT.
    let mut bad = req.clone();
    let gates = req["circuit"]["gates"].as_array().unwrap();
    bad["circuit"]["gates"] = json!([0, 4, 1, 6, 2, 5, 3, 7].map(|i| gates[i].clone()));
    assert!(run(bad).unwrap_err().to_string().contains("entangles"));
    for (key, value) in [
        ("rounds", json!(2)),
        ("scheduling", json!("other")),
        ("predict", json!([[999]])),
        ("sample", json!({"shots":0})),
        ("sample", json!({"shots":10,"final":"check"})),
    ] {
        let mut wrong = req.clone();
        wrong["memory"][key] = value;
        assert!(run(wrong).is_err());
    }
}

#[test]
fn schedule_replay_keeps_shot_seed_independent_of_search_and_pins_fixed_mode() {
    let mut req = experiment(&["XZ..", ".ZX."], "X", true);
    let original = run(req.clone()).unwrap();
    req["memory"]["scheduling"] = json!("fixed");
    assert_eq!(run(req.clone()).unwrap(), original);
    req["memory"]["scheduling"] = json!("joint");
    req["memory"]["sample"] = json!({"shots":100,"seed":73});
    req["memory"]["predict"] = json!([[], [0], [1, 1]]);
    let report = run(req.clone()).unwrap();
    assert_eq!(
        report["memory"]["predictions"][0],
        report["memory"]["predictions"][2]
    );
    assert_eq!(report, run(req.clone()).unwrap());
    req["memory"]["sample"] = json!({"shots":50,"seed":502});
    let other = run(req).unwrap();
    assert_eq!(other["scheduling"], report["scheduling"]);
    assert_eq!(other["memory"]["stim"], report["memory"]["stim"]);
    assert_eq!(other["memory"]["sample"]["shots"], 50);
}

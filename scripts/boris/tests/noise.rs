//! End-to-end checks on emitted gates, count units and sampled errors.
use easyqecc_boris::run;
use serde_json::{json, Value};

fn basic() -> Value {
    // The middle HH cancels ideally. A fault between them can propagate
    // to just one data qubit through the second controlled gate.
    let gates = [
        ("prepare", "Z", vec![2]),
        ("h", "H", vec![2]),
        ("control", "X", vec![2, 0]),
        ("h", "H", vec![2]),
        ("h", "H", vec![2]),
        ("control", "X", vec![2, 1]),
        ("h", "H", vec![2]),
        ("measure", "Z", vec![2]),
    ]
    .map(|(kind, op, qs)| {
        json!({"kind":kind,"op":op,"check":0,"qubits":qs,
        "bit":(kind=="measure").then_some(0)})
    });
    json!({"protocol":"basic-syndrome-extraction",
        "circuit":{"data":[0,1],"checks":[{"ancilla":2,"flags":[],"support":[
          {"q":0,"vertex":0,"pauli":"X"},{"q":1,"vertex":1,"pauli":"X"}]}],
          "flagCount":0,"gates":gates},
        "memory":{"basis":"Z","rounds":3,"sample":{"shots":512,"seed":9}}})
}

fn boris() -> Value {
    let h: Vec<Vec<u8>> = [4, 2, 1]
        .iter()
        .map(|b| (1..=7).rev().map(|q| u8::from(q & b != 0)).collect())
        .collect();
    json!({"h_x":h,"h_z":h,"memory":{"basis":"Z","rounds":3,"sample":{"shots":512,"seed":9}}})
}

#[test]
fn default_rates_and_counts_separate_h_from_live_idle_and_count_each_pair_once() {
    let r = run(basic()).unwrap();
    let m = &r["memory"];
    assert!(m.get("p").is_none());
    assert_eq!(
        m["noise"],
        json!({"single_qubit":1e-5,"two_qubit":1e-3,
        "idle":1e-3,"reset":1e-3,"measurement":1e-3})
    );
    assert_eq!(
        m["noise_locations"],
        json!({"single_qubit":12,"two_qubit":6,
        "idle":42,"reset":5,"measurement":5})
    );
    let stim = m["stim"].as_str().unwrap();
    assert_eq!(stim.matches("H 2\nDEPOLARIZE1(0.00001) 2\n").count(), 12);
    assert_eq!(stim.matches("DEPOLARIZE2(0.001)").count(), 6);
    assert!(stim.contains("DEPOLARIZE1(0.001) 0 1\n"));
}

#[test]
fn all_channels_reach_stim_and_disabled_idle_is_respected() {
    for mut req in [basic(), boris()] {
        req["memory"]["noise"] = json!({"single_qubit":0.01,"two_qubit":0.02,
            "idle":0.03,"reset":0.04,"measurement":0.05});
        let r = run(req.clone()).unwrap();
        let m = &r["memory"];
        assert_eq!(m["noise"], req["memory"]["noise"]);
        let stim = m["stim"].as_str().unwrap();
        assert!(stim.contains("DEPOLARIZE2(0.02)"));
        assert!(stim.contains("DEPOLARIZE1(0.03)"));
        assert!(stim.contains("X_ERROR(0.04) 0 1"));
        assert!(stim.contains("X_ERROR(0.05) 0 1"));
        let has_h = req.get("circuit").is_some();
        assert_eq!(stim.contains("DEPOLARIZE1(0.01)"), has_h);
        req["memory"]["idle"] = json!(false);
        let off = run(req).unwrap();
        let m = &off["memory"];
        assert_eq!(m["noise"]["idle"], 0.0);
        assert_eq!(m["noise_locations"]["idle"], 0);
        let stim = m["stim"].as_str().unwrap();
        assert!(!stim.contains("DEPOLARIZE1(0.03)"));
        assert_eq!(stim.contains("DEPOLARIZE1(0.01)"), has_h);
    }
}

#[test]
fn isolate_channels_in_the_sampler() {
    for mut req in [basic(), boris()] {
        req["memory"]["p"] = json!(0);
        let clean = run(req.clone()).unwrap();
        let m = &clean["memory"];
        assert_eq!(m["sample"]["pass"], 512);
        assert!(m.get("noise").is_none());
        for key in ["single_qubit", "two_qubit", "idle", "reset", "measurement"] {
            req["memory"]["noise"] = json!({(key):0.17});
            let r = run(req.clone()).unwrap();
            let updated = &r["memory"];
            if key == "single_qubit" && req.get("circuit").is_none() {
                assert_eq!(updated["noise_locations"][key], 0);
                assert_eq!(updated["sample"], m["sample"]);
                assert_eq!(updated["stim"], m["stim"]);
            } else {
                assert!(updated["sample"]["logical"].as_u64().unwrap() > 0, "{key}");
            }
        }
    }
}

#[test]
fn legacy_replay_uses_the_same_seed_and_allows_sparse_overrides() {
    for mut req in [basic(), boris()] {
        req["memory"]["p"] = json!(0.008);
        let scalar = run(req.clone()).unwrap();
        req["memory"]["noise"] = json!({"single_qubit":0.008});
        let split = run(req.clone()).unwrap();
        for key in ["sample", "stim"] {
            assert_eq!(scalar["memory"][key], split["memory"][key]);
        }
        req["memory"]["noise"] = json!({"two_qubit":1});
        let r = run(req).unwrap();
        assert_eq!(
            r["memory"]["noise"],
            json!({"single_qubit":0.008,"two_qubit":1.0,
            "idle":0.008,"reset":0.008,"measurement":0.008})
        );
    }
}

#[test]
fn invalid_rates_and_unrecognized_channels_are_rejected() {
    for req in [basic(), boris()] {
        for bad in [
            json!({"two_qubit":-0.1}),
            json!({"idle":1.1}),
            json!({"measurement":null}),
            json!({"single_qubit":"0.002"}),
            json!({"typo":0}),
            Value::Null,
        ] {
            let mut q = req.clone();
            q["memory"]["noise"] = bad;
            assert!(run(q).is_err());
        }
        let mut q = req;
        q["memory"]["p"] = Value::Null;
        assert!(run(q).is_err());
    }
}

#[test]
fn calibrated_rates_round_trip_through_json_without_drift() {
    let mut req = basic();
    let p = 1.0 / 99123.0;
    req["memory"]["noise"] = json!({"single_qubit": p});
    let from_file = serde_json::from_str(&req.to_string()).unwrap();
    let r = run(from_file).unwrap();
    assert_eq!(r["memory"]["noise"]["single_qubit"], p);
    assert!(r["memory"]["stim"]
        .as_str()
        .unwrap()
        .contains(&format!("DEPOLARIZE1({p}) 2")));
}

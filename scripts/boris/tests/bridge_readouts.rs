//! Reuse physical wires across many commuting checks. Each measurement
//! must have its own detector, including indices on both sides of bit 128.
use easyqecc_boris::run;
use serde_json::{json, Value};

fn repeated(mixed: bool) -> Value {
    let mut gates = Vec::new();
    let mut checks = Vec::new();
    let m = 44;
    for i in 0..m {
        let terms = if mixed {
            ["Y", "X"]
        } else if i == 0 {
            ["Z", "Z"]
        } else {
            ["X", "X"]
        };
        let mut flags = vec![];
        let mut gate = |kind: &str, op: &str, qs: &[usize], bit: Option<usize>| {
            gates.push(json!({"kind":kind,"op":op,"qubits":qs,"check":i,"bit":bit}));
        };
        gate("prepare", "X", &[3], None);
        for (j, v) in [4, 5, 6].into_iter().enumerate() {
            gate("prepare", "Z", &[v], None);
            flags.push(json!({"vertex":v,"bridge":j<2,"index":3*i+j}));
        }
        for v in [6, 4, 5] {
            gate("control", "X", &[3, v], None);
        }
        gate("control", terms[0], &[4, 0], None);
        gate("control", terms[1], &[5, 1], None);
        for v in [5, 4, 6] {
            gate("control", "X", &[3, v], None);
        }
        gate("measure", "X", &[3], Some(i));
        for (j, v) in [4, 5, 6].into_iter().enumerate() {
            gate("measure", "Z", &[v], Some(m + 3 * i + j));
        }
        checks.push(
            json!({"ancilla":3,"support":[{"q":0,"vertex":0,"pauli":terms[0]},
            {"q":1,"vertex":1,"pauli":terms[1]}],"flags":flags}),
        );
    }
    json!({"protocol":"basic-syndrome-extraction","circuit":{"data":[0,1,2],
        "checks":checks,"gates":gates,"flagCount":m*3},
        "memory":{"basis":"Z","rounds":3,"p":0.0,"sample":{"shots":64}}})
}

#[test]
fn high_bridge_and_extra_flag_bits_survive_reuse_and_css_decoding() {
    let request = repeated(false);
    let report = run(request.clone()).unwrap();
    let summary = &report["readouts_per_round"];
    assert_eq!(summary["flag_sites"], 1);
    assert_eq!(summary["bridge_sites"], 2);
    assert_eq!(summary["flags_per_check"], json!(vec![1; 44]));
    assert_eq!(
        summary["flag_bits"],
        json!((2..132).step_by(3).collect::<Vec<_>>())
    );
    assert_eq!(
        summary["bridge_bits"],
        json!((0..132).filter(|i| i % 3 != 2).collect::<Vec<_>>())
    );
    assert_eq!(report["memory"]["sample"]["pass"], 64);
    let mask = &report["decoder"]["flags_after"];
    assert_eq!(mask, &json!((3..132).collect::<Vec<_>>()));
    let table = report["decoder"]["lookup"].as_array().unwrap();
    for bit in [0, 1, 2] {
        assert!(!table.iter().any(|e| e["flags"] == json!([bit])));
    }
    for bit in [127, 128, 129, 130, 131] {
        assert!(table
            .iter()
            .any(|e| e["flags"] == json!([bit]) && e["syndrome"] == json!([])));
    }
    let mut bad = request;
    bad["circuit"]["flagCount"] = json!(128);
    assert!(run(bad).is_err());
}

#[test]
fn high_measurement_indices_stay_distinct_in_mixed_history() {
    let mut request = repeated(true);
    let clean = run(request.clone()).unwrap();
    assert_eq!(clean["decoder"]["kind"], "mixed-history");
    assert_eq!(clean["memory"]["sample"]["pass"], 64);
    for r in 0..3 {
        let det = clean["memory"]["flag_det"][r].as_array().unwrap();
        assert_eq!(det.len(), 132);
        assert_ne!(det[128], det[0]);
    }
    request["memory"]["p"] = json!(0.0002);
    request["memory"]["sample"]["shots"] = json!(2048);
    let noisy = run(request.clone()).unwrap();
    // Change bit names without changing any gates or their acquisition order.
    // Move entire triples, preserving the assignment of physical Stim
    // wires and therefore the order in which idle noise is sampled.
    let permute = |i: usize| (i + 3) % 132;
    for c in request["circuit"]["checks"].as_array_mut().unwrap() {
        for f in c["flags"].as_array_mut().unwrap() {
            f["index"] = json!(permute(f["index"].as_u64().unwrap() as usize));
        }
    }
    for g in request["circuit"]["gates"].as_array_mut().unwrap() {
        if let Some(i) = g["bit"].as_u64().filter(|&i| i >= 44) {
            g["bit"] = json!(44 + permute(i as usize - 44));
        }
    }
    let renamed = run(request).unwrap();
    assert_eq!(noisy["decoder"], renamed["decoder"]);
    assert_eq!(noisy["memory"]["sample"], renamed["memory"]["sample"]);
}

#[test]
fn scheduler_keeps_the_full_history_when_a_single_round_has_more_than_128_bits() {
    let mut req = repeated(true);
    req["memory"]["scheduling"] = json!("joint");
    req["memory"]["predict"] = json!([[1], [129], [131]]);
    let report = run(req).unwrap();
    let mem = &report["memory"];
    assert!(mem["detectors"].as_u64().unwrap() > 400);
    assert_eq!(mem["predictions"].as_array().unwrap().len(), 3);
    assert_eq!(mem["sample"]["pass"], 64);
    for round in mem["flag_det"].as_array().unwrap() {
        assert_eq!(round.as_array().unwrap().len(), 132);
    }
}

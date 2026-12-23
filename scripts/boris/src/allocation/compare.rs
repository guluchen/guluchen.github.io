use super::*;
use crate::allocation::proposals::Proposal;

struct Trial {
    input: Value,
    binding: Binding,
    physical: Placement,
    summary: Value,
    rank: ([i64; 7], usize, usize),
}

fn evaluate(
    request: &Value,
    graph: &Hardware,
    candidate: Proposal,
    boris: bool,
    cache: &mut joint::Cache,
) -> Result<Trial> {
    let Proposal {
        label,
        mut layout,
        binding,
    } = candidate;
    let input = for_layout(request, &layout, boris)?;
    let report = crate::run_inner(input.clone(), cache, Some(binding))?;
    if boris {
        layout.flags_of_stab =
            serde::Deserialize::deserialize(&report["mapping"]["flags_of_stab"])?;
    }
    layout.validate(graph)?;
    let qubits = qubit_count(&layout);
    ensure!(
        qubits <= binding.max_qubits && report["memory"]["num_qubits"] == qubits,
        "Physical qubit count disagrees with the allocation"
    );
    ensure!(
        layout
            .flags_of_stab
            .iter()
            .all(|row| row.len() <= binding.max_flags),
        "Flag limit exceeded"
    );
    ensure!(
        layout.k.is_none_or(|k| report["k"] == k)
            && layout
                .rank
                .is_none_or(|r| r <= layout.n && report["k"] == layout.n - r),
        "Reported rank or k disagrees with the PCM"
    );
    let scheduling = &report["scheduling"];
    let score = &scheduling["chosen"];
    let rank = joint::allocation_key(score)?;
    let depth = score["layers"]
        .as_array()
        .context("Missing selected layers")?
        .iter()
        .map(|x| x.as_u64().unwrap() as usize)
        .sum();
    let usage = &report["readouts_per_round"];
    ensure!(
        usage["flag_sites"]
            .as_u64()
            .is_some_and(|n| n <= binding.max_flag_sites as u64),
        "Physical flag limit exceeded"
    );
    let summary = json!({"source":label,"qubits":qubits,
        "bridge_sites":usage["bridge_sites"],"flag_sites":usage["flag_sites"],
        "bridge_bits":usage["bridge_bits"].as_array().unwrap().len(),
        "flag_bits":usage["flag_bits"].as_array().unwrap().len(),
        "interval_verified":report["interval_verified"],
        "single_fault_ok":scheduling["single_fault_ok"],
        "score":score,"tested_triples":scheduling["tested_triples"]});
    Ok(Trial {
        input,
        binding,
        physical: layout,
        summary,
        rank: (rank, qubits, depth),
    })
}

pub(super) fn optimize(
    request: Value,
    key: Value,
    options: Options,
    boris: bool,
    cache: &mut joint::Cache,
) -> Result<Selection> {
    let (graph, seed) = load(&request["graph"], &request["layout"])?;
    let limits = options.limits(&seed, &request["layout"])?;
    let proposals = proposals::generate(&seed, &graph, limits, boris)?;
    let mut trials = vec![];
    let mut rejected = Vec::new();
    let mut duplicate = 0;
    for proposal in proposals {
        let label = proposal.label;
        let trial = match evaluate(&request, &graph, proposal, boris, cache) {
            Ok(v) => v,
            Err(e) => {
                rejected.push(json!({"source":label,"reason":format!("{e:#}")}));
                continue;
            }
        };
        // Several budgets can synthesize the same Boris circuit. Do not
        // count a duplicate binding as a new physical alternative.
        if trials.iter().any(|t: &Trial| {
            t.physical == trial.physical && t.summary["score"] == trial.summary["score"]
        }) {
            duplicate += 1;
            continue;
        }
        trials.push(trial);
        #[cfg(target_arch = "wasm32")]
        {
            // Optional worker feedback. Native and headless replays do not
            // need a host callback, and it cannot influence ranking.
            use wasm_bindgen::prelude::*;
            #[wasm_bindgen]
            extern "C" {
                #[wasm_bindgen(catch, js_namespace=globalThis, js_name=easyQeccAllocationProgress)]
                fn notify(completed: usize, limit: usize) -> std::result::Result<(), JsValue>;
            }
            let _ = notify(trials.len(), limits.limit);
        }
        if trials.len() >= limits.limit {
            break;
        }
    }
    if trials.is_empty() {
        let reason = rejected
            .first()
            .and_then(|v| v["reason"].as_str())
            .unwrap_or("No admissible candidate");
        bail!("No allocation found within the requested budgets. {reason}");
    }
    // Prefer safety across both views, then a verified interval circuit.
    // Only compare qubit counts and depth after the joint fault score.
    let best = trials
        .iter()
        .enumerate()
        .min_by_key(|(_, t)| (t.rank.0[0], t.summary["interval_verified"] == false, t.rank))
        .unwrap()
        .0;
    let summaries: Vec<_> = trials.iter().map(|t| &t.summary).collect();
    let chosen = &trials[best].physical;
    let best_stats = &trials[best].summary;
    ensure!(
        best_stats["bridge_sites"]
            .as_u64()
            .is_some_and(|n| n <= limits.max_bridge_sites as u64)
            && chosen
                .bridge_of_stab
                .iter()
                .flatten()
                .all(|r| r.edges.len() <= limits.max_bridges),
        "Physical bridge limit exceeded"
    );
    let summary = json!({
        "limits":limits,"strategy":"auto","bounded":true,
        "placed_qubits":qubit_count(&seed), "changed":chosen!=&seed,
        "chosen":best, "layout":chosen, "active_couplers":chosen.activated_edges(&graph)?,
        "candidates":summaries, "duplicates":duplicate, "rejected":rejected,
    });
    let winner = trials.swap_remove(best);
    Ok(Selection {
        key,
        input: winner.input,
        binding: winner.binding,
        summary,
    })
}

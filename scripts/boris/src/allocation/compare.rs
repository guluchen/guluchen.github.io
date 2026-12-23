use super::*;
use crate::allocation::proposals::Proposal;

struct Trial {
    input: Value,
    binding: Binding,
    physical: Placement,
    summary: Value,
    rank: ([i64; 7], usize, usize),
}

impl Trial {
    fn key(&self) -> (i64, bool, ([i64; 7], usize, usize)) {
        (
            self.rank.0[0],
            self.summary["interval_verified"] == false,
            self.rank,
        )
    }
}

fn changes(old: &[usize], new: &[usize]) -> usize {
    old.iter().zip(new).filter(|(a, b)| a != b).count()
}

fn moves(old: &[usize], new: &[usize], graph: &Hardware) -> Vec<Value> {
    old.iter()
        .zip(new)
        .enumerate()
        .filter(|(_, (a, b))| a != b)
        .map(|(index, (&a, &b))| json!({"index":index,"from":graph.id_at(a),"to":graph.id_at(b)}))
        .collect()
}

#[cfg(not(target_arch = "wasm32"))]
fn notify(_: usize, _: usize) {}

#[cfg(target_arch = "wasm32")]
fn notify(completed: usize, limit: usize) {
    // Optional feedback. The host cannot influence the order or scores.
    use wasm_bindgen::prelude::*;
    #[wasm_bindgen]
    extern "C" {
        #[wasm_bindgen(catch, js_namespace=globalThis, js_name=easyQeccAllocationProgress)]
        fn progress(completed: usize, limit: usize) -> std::result::Result<(), JsValue>;
    }
    let _ = progress(completed, limit);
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
    let alternative_limit = options.alternatives()?;
    let moving = alternative_limit != 0;
    let search = if moving {
        positions::alternatives(&seed, &graph, limits, alternative_limit)?
    } else {
        positions::SearchResult::default()
    };
    let mut placements = Vec::new();
    let mut trials = Vec::<Trial>::new();
    let mut rejected = Vec::new();
    let mut duplicate = 0;
    let overall_limit = limits.limit * (1 + search.layouts.len());
    for (index, base) in std::iter::once(&seed).chain(&search.layouts).enumerate() {
        let start = trials.len();
        let prior = rejected.len();
        let candidates = match proposals::generate(base, &graph, limits, boris) {
            Ok(p) => p,
            Err(err) if moving => {
                rejected
                    .push(json!({"position":index,"source":"routing","reason":format!("{err:#}")}));
                vec![]
            }
            Err(err) => return Err(err),
        };
        for proposal in candidates {
            let label = proposal.label;
            let mut trial = match evaluate(&request, &graph, proposal, boris, cache) {
                Ok(t) => t,
                Err(e) => {
                    let mut failure = json!({"source":label,"reason":format!("{e:#}")});
                    if moving {
                        failure["position"] = json!(index);
                    }
                    rejected.push(failure);
                    continue;
                }
            };
            if trials[start..].iter().any(|prev| {
                prev.physical == trial.physical && prev.summary["score"] == trial.summary["score"]
            }) {
                duplicate += 1;
                continue;
            }
            if moving {
                positions::verify(&seed, &trial.physical)?;
                trial.summary["position"] = json!(index);
                if index != 0 && label == "placed" {
                    trial.summary["source"] = json!("remapped");
                }
            }
            trials.push(trial);
            notify(trials.len(), overall_limit);
            if trials.len() - start >= limits.limit {
                break;
            }
        }
        if moving {
            let best = (start..trials.len()).min_by_key(|&i| trials[i].key());
            placements.push(json!({
                "data_of_qubit":base.data_of_qubit,"ancilla_of_stab":base.ancilla_of_stab,
                "moved_data":changes(&seed.data_of_qubit,&base.data_of_qubit),
                "moved_ancillas":changes(&seed.ancilla_of_stab,&base.ancilla_of_stab),
                "rated":trials.len()-start,"best":best,"rejected":rejected.len()-prior,
            }));
        }
    }
    if trials.is_empty() {
        let reason = rejected
            .first()
            .and_then(|v| v["reason"].as_str())
            .unwrap_or("No admissible candidate");
        if moving {
            bail!("No allocation found within the bounded placement search and budgets. First attempt: {reason}");
        }
        bail!("No allocation found within the requested budgets. {reason}");
    }
    // Prefer safety across both views, then a verified interval circuit.
    // Only compare qubit counts and depth after the joint fault score.
    let best = trials
        .iter()
        .enumerate()
        .min_by_key(|(_, t)| t.key())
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
    let mut summary = json!({
        "limits":limits,"strategy":"auto","bounded":true,
        "placed_qubits":qubit_count(&seed), "changed":chosen!=&seed,
        "chosen":best, "layout":chosen, "active_couplers":chosen.activated_edges(&graph)?,
        "candidates":summaries, "duplicates":duplicate, "rejected":rejected,
    });
    if moving {
        summary["placement"] = json!({
            "mode":"auto","limit":alternative_limit,"positions":placements,
            "selected":best_stats["position"],
            "examined":search.examined,"shortlist_pool":search.feasible,"cutoff":search.clipped,
            "data_moves":moves(&seed.data_of_qubit,&chosen.data_of_qubit,&graph),
            "ancilla_moves":moves(&seed.ancilla_of_stab,&chosen.ancilla_of_stab,&graph),
        });
    }
    let winner = trials.swap_remove(best);
    Ok(Selection {
        key,
        input: winner.input,
        binding: winner.binding,
        summary,
    })
}

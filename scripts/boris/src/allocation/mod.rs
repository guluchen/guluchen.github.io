//! Resource search on a *solved* PCM. The supplied witness is validated
//! first. Candidate changes are local to the memory experiment.
mod compare;
use compare::optimize;
pub(crate) mod flags;
mod positions;
mod primary;
mod proposals;
mod routes;

use crate::{
    basic::joint,
    hardware::{GraphSpec, Hardware, Placement},
};
use anyhow::{bail, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Preference {
    Reserved,
    Compact,
    Parallel,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Binding {
    max_flags: usize,
    max_flag_sites: usize,
    max_qubits: usize,
    preference: Preference,
}

#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum PositionMode {
    Auto,
    Fixed,
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Options {
    placement: Option<PositionMode>,
    placement_limit: Option<usize>,
    max_bridges: Option<usize>,
    max_flags: Option<usize>,
    max_bridge_sites: Option<usize>,
    max_flag_sites: Option<usize>,
    max_qubits: Option<usize>,
    limit: Option<usize>,
}

#[derive(Clone, Copy, Serialize)]
struct Limits {
    max_bridges: usize,
    max_flags: usize,
    max_qubits: usize,
    max_bridge_sites: usize,
    max_flag_sites: usize,
    limit: usize,
}

impl Options {
    /// Number of alternative data/root assignments, in addition to the
    /// original. No placement request preserves the legacy allocation report.
    fn alternatives(&self) -> Result<usize> {
        if let Some(n) = self.placement_limit {
            ensure!(
                self.placement != Some(PositionMode::Fixed),
                "Fixed placement cannot use a placement limit"
            );
            ensure!(
                (1..=8).contains(&n),
                "Use a placement limit between 1 and 8"
            );
            return Ok(n);
        }
        Ok(if self.placement == Some(PositionMode::Auto) {
            2
        } else {
            0
        })
    }

    fn limits(&self, layout: &Placement, doc: &Value) -> Result<Limits> {
        let used = layout
            .bridge_of_stab
            .iter()
            .flatten()
            .map(|r| r.edges.len())
            .max()
            .unwrap_or(0);
        let reserved = layout.flags_of_stab.iter().map(Vec::len).max().unwrap_or(0);
        let max_bridges = self.max_bridges.unwrap_or_else(|| {
            doc.pointer("/params/bridge_qubits")
                .and_then(Value::as_u64)
                .map_or(used, |n| n as usize)
        });
        let max_flags = self.max_flags.unwrap_or(reserved);
        let max_qubits = self
            .max_qubits
            .unwrap_or(layout.data.len())
            .min(layout.data.len());
        let limit = self.limit.unwrap_or(4);
        ensure!(max_bridges <= 2, "Use 0, 1 or 2 extra bridges per check");
        ensure!(max_flags <= 128, "Use at most 128 extra flags per check");
        ensure!(
            (1..=32).contains(&limit),
            "Use an allocation limit between 1 and 32"
        );
        Ok(Limits {
            max_bridges,
            max_flags,
            max_qubits,
            max_bridge_sites: self.max_bridge_sites.unwrap_or(max_qubits).min(max_qubits),
            max_flag_sites: self.max_flag_sites.unwrap_or(max_qubits).min(max_qubits),
            limit,
        })
    }
}

fn qubit_count(p: &Placement) -> usize {
    let mut sites = flags::carriers(p);
    sites.extend(p.flags_of_stab.iter().flatten().copied());
    sites.len()
}

fn load(graph: &Value, doc: &Value) -> Result<(Hardware, Placement)> {
    let spec: GraphSpec = serde::Deserialize::deserialize(graph)
        .context("Allocation needs the hardware graph. Start from a placed case")?;
    let graph = Hardware::build(&spec)?;
    ensure!(
        doc.get("status").is_none_or(|s| s == "found"),
        "Expected a successful placement"
    );
    ensure!(
        doc.get("vertex_ids")
            .is_none_or(|v| *v == json!(spec.vertices)),
        "Graph vertex order differs from the placement"
    );
    let raw = doc.get("layout").unwrap_or(doc);
    ensure!(
        raw["bridge_profile"].is_null(),
        "Adaptive bridge profiles have fixed resources. Use the placed primary circuit"
    );
    let mut layout: Placement = serde::Deserialize::deserialize(raw)
        .context("Allocation needs a solved physical layout")?;
    ensure!(
        (1..=128).contains(&layout.m) && (1..=128).contains(&layout.n),
        "Scheduling needs 1–128 data sites and 1–128 checks"
    );
    if let Some(policy) = doc.pointer("/params/distinct_ancilla") {
        let value = policy
            .as_bool()
            .context("Invalid distinct_ancilla policy")?;
        ensure!(
            layout.distinct_ancilla.is_none_or(|d| d == value),
            "Conflicting placement policies"
        );
        layout.distinct_ancilla = Some(value);
    }
    layout.validate(&graph)?;
    if let Some(p) = doc.pointer("/params/flags_per_ancilla") {
        let phi = p.as_u64().context("Invalid flag reservation")?;
        ensure!(
            layout.flags_of_stab.iter().all(|f| f.len() as u64 == phi),
            "Incorrect reserved flag count"
        );
    }
    if let Some(p) = doc.pointer("/params/bridge_qubits") {
        let b = p.as_u64().context("Invalid bridge budget")?;
        ensure!(
            b <= 2
                && layout
                    .bridge_of_stab
                    .iter()
                    .flatten()
                    .all(|r| r.edges.len() as u64 <= b),
            "Bridge budget exceeded in the input placement"
        );
    }
    Ok((graph, layout))
}

/// Validate an ordinary physical placement before building its Basic
/// gate stream. Adaptive profiles require their supplied primary sequence.
pub fn primary_circuit(graph: &Value, doc: &Value) -> Result<Value> {
    primary::circuit(&load(graph, doc)?.1)
}

fn for_layout(request: &Value, layout: &Placement, boris: bool) -> Result<Value> {
    if boris {
        let mut next = request.clone();
        next["layout"] = json!(layout);
        Ok(next)
    } else {
        Ok(
            json!({"protocol":"basic-syndrome-extraction","circuit":primary::circuit(layout)?,
            "memory":request["memory"]}),
        )
    }
}

/// A pair of X/Z queries with identical constraints shares all of the
/// physical search. Never key this on samples, predictions or a result.
struct Selection {
    key: Value,
    input: Value,
    binding: Binding,
    summary: Value,
}

#[derive(Default)]
pub(super) struct Cache {
    selections: Vec<Selection>,
    schedules: joint::Cache,
}

impl Cache {
    pub(super) fn run(&mut self, mut request: Value) -> Result<Value> {
        // A browser export bundles the original input with the results. Always
        // recompute from its input, even if the exported results were edited.
        if request
            .get("schema")
            .is_some_and(|s| s == "EasyQECC-Boris-v1")
        {
            request = request
                .get_mut("request")
                .context("This report has no replay request")?
                .take();
        }
        let basic = request["protocol"] == "basic-syndrome-extraction";
        let allocation = request
            .get_mut("memory")
            .and_then(Value::as_object_mut)
            .and_then(|m| m.remove("allocation"));
        if basic && (allocation.is_some() || request.get("layout").is_some()) {
            ensure!(
                request.as_object().unwrap().keys().all(|s| {
                    matches!(s.as_str(), "protocol" | "layout" | "graph" | "memory")
                }),
                "Resource search needs a graph and placement. For a circuit-only Basic export, start from basic GRAPH.el CASE.json --allocation auto"
            );
        }
        let Some(settings) = allocation else {
            if basic && request.get("layout").is_some() {
                let circuit = primary_circuit(&request["graph"], &request["layout"])?;
                request = json!({"protocol":"basic-syndrome-extraction","circuit":circuit,"memory":request["memory"]});
            }
            return crate::run_inner(request, &mut self.schedules, None);
        };
        ensure!(
            matches!(
                request["memory"]["scheduling"].as_str(),
                Some("repeat" | "joint")
            ),
            "Allocation requires joint or repeat scheduling"
        );
        let mut key = request.clone();
        let memory = key["memory"]
            .as_object_mut()
            .context("Expected a memory request")?;
        memory.remove("sample");
        memory.remove("predict");
        memory.insert("basis".into(), json!("X"));
        let signature = json!([key, settings]);
        let selection = if let Some(hit) = self.selections.iter().find(|s| s.key == signature) {
            hit
        } else {
            let chosen = optimize(
                key,
                signature,
                serde_json::from_value(settings).context("Invalid allocation options")?,
                !basic,
                &mut self.schedules,
            )?;
            self.selections.push(chosen);
            self.selections.last().unwrap()
        };
        let mut input = selection.input.clone();
        input["memory"] = request["memory"].take();
        let mut report = crate::run_inner(input, &mut self.schedules, Some(selection.binding))?;
        ensure!(
            report["scheduling"]["chosen"]
                == selection.summary["candidates"]
                    [selection.summary["chosen"].as_u64().unwrap() as usize]["score"],
            "Resource search and replay selected different schedules"
        );
        report["allocation"] = selection.summary.clone();
        Ok(report)
    }
}

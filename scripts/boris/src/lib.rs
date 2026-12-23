//! Boris FT for CSS codes with sector distances 3 and 4, and three-round
//! memory sampling of the actual Basic syndrome extraction circuit.
//!
//! A distance calculation, event verification and a physical mapping are
//! different results. The report retains each even when another fails.

mod allocation;
mod basic;
pub use allocation::primary_circuit;
mod binary;
mod decoder;
mod events;
mod flags;
mod hardware;
pub mod noise;
mod orders;
mod placement;
mod rounds;
mod schedule;
mod simulation;

use anyhow::{bail, ensure, Context, Result};
use binary::{indices, Bits};
use decoder::{Decoder, Rules};
use flags::{Flag, Plan};
use placement::Code;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, PartialEq, Eq, Clone, Copy, Serialize, Deserialize)]
enum Basis {
    X,
    Z,
}

#[derive(Deserialize, Serialize, Default)]
#[serde(rename_all = "UPPERCASE", deny_unknown_fields)]
struct Sectors<T> {
    x: T,
    z: T,
}

impl<T> Sectors<T> {
    fn get(&self, kind: Basis) -> &T {
        match kind {
            Basis::X => &self.x,
            Basis::Z => &self.z,
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    layout: Option<Value>,
    graph: Option<hardware::GraphSpec>,
    n: Option<usize>,
    #[serde(default)]
    h_x: Vec<Vec<u8>>,
    #[serde(default)]
    h_z: Vec<Vec<u8>>,
    orders: Option<Sectors<Vec<Vec<i32>>>>,
    flags: Option<Sectors<Vec<Flag>>>,
    unflagged: Option<String>,
    miss: Option<String>,
    table: Option<String>,
    backprop: Option<bool>,
    #[serde(default)]
    readouts: Vec<rounds::Query>,
    memory: Option<schedule::Memory>,
}

fn orders(checks: &[Bits], custom: Option<&Vec<Vec<i32>>>) -> Result<Vec<Vec<usize>>> {
    let Some(raw) = custom else {
        return Ok(checks.iter().map(|&m| indices(m)).collect());
    };
    ensure!(
        raw.len() == checks.len(),
        "Order count must match the number of checks"
    );
    raw.iter()
        .zip(checks)
        .enumerate()
        .map(|(i, (row, &support))| {
            let seq: Vec<usize> = row
                .iter()
                .copied()
                .filter(|&q| q != -1)
                .map(|q| q as usize)
                .collect();
            let mut sorted = seq.clone();
            sorted.sort_unstable();
            ensure!(
                sorted == indices(support),
                "Order {i} must be a permutation of the check support"
            );
            Ok(seq)
        })
        .collect()
}

fn sector_distance(n: usize, h: &[Bits], logical: &[Bits], axis: Basis) -> Result<usize> {
    match binary::distance(n, h, logical) {
        Some(d @ (3 | 4)) => Ok(d),
        Some(d) => {
            bail!("{axis:?} distance is {d}. Boris FT protocol requires 3 or 4 in each sector")
        }
        None => {
            bail!("{axis:?} distance exceeds 4. Boris FT protocol requires 3 or 4 in each sector")
        }
    }
}

fn process(
    req: Request,
    joint: Option<(basic::joint::Search<'_>, basic::Memory)>,
    binding: Option<allocation::Binding>,
) -> Result<Value> {
    let mut code = Code::read(&req, joint.is_some())?;
    code.binding = binding;
    let n = code.n;
    let logical = binary::logicals(&code.rows, n)?;
    let k = logical.x.len();
    let dx = sector_distance(n, &code.rows.z, &logical.z, Basis::X)?;
    let dz = sector_distance(n, &code.rows.x, &logical.x, Basis::Z)?;
    let mut order = Sectors {
        x: orders(&code.rows.x, req.orders.as_ref().map(|o| &o.x)).context("X checks")?,
        z: orders(&code.rows.z, req.orders.as_ref().map(|o| &o.z)).context("Z checks")?,
    };
    let extended = match req.unflagged.as_deref().unwrap_or("extended") {
        "extended" => true,
        "plain" => false,
        _ => bail!("Unknown unflagged rule"),
    };
    let backprop = req.backprop.unwrap_or(true);
    let dangerous = match req.table.as_deref().unwrap_or("all") {
        "auto" | "all" => false,
        "dangerous" => true,
        _ => bail!("Expected table to be all or dangerous"),
    };
    let synth = |seq: &Sectors<Vec<Vec<usize>>>,
                 given: Option<&Sectors<Vec<Flag>>>|
     -> Result<Sectors<Plan>> {
        let make = |kind, other, d| {
            flags::synthesize(
                n,
                seq.get(kind),
                code.rows.get(other),
                logical.get(other),
                d,
                given.map(|fs| fs.get(kind).as_slice()),
            )
            .with_context(|| format!("{kind:?} interval synthesis"))
        };
        Ok(Sectors {
            x: make(Basis::X, Basis::Z, dx)?,
            z: make(Basis::Z, Basis::X, dz)?,
        })
    };
    let chosen = |p: &Sectors<Plan>| Sectors {
        x: p.x.flags.clone(),
        z: p.z.flags.clone(),
    };
    let original = synth(&order, req.flags.as_ref());
    let mut fallback = None;
    let empty = Sectors::<Vec<Flag>>::default();
    // Explicit flag lists are pinned to their intervals. A bare round must
    // already be physically valid before any change of order can help.
    let reason = if req.flags.is_none() && req.layout.is_some() && code.mapping(&empty).is_ok() {
        match &original {
            Ok(initial) => code.mapping(&chosen(initial)).err().map(|e| e.to_string()),
            Err(e) => Some(format!("{e:#}")),
        }
    } else {
        None
    };
    let plans = if let Some(reason) = reason {
        let bare = synth(&order, Some(&empty))?;
        // In allocation mode preserve an explicitly applied interaction order.
        let pinned = binding.is_some() && req.orders.is_some();
        let (x, bx) = if pinned {
            (order.x.clone(), bare.x.d_ext)
        } else {
            orders::maximize(n, &order.x, &code.rows.z, &logical.z, dx, bare.x.d_ext)
        };
        let (z, bz) = if pinned {
            (order.z.clone(), bare.z.d_ext)
        } else {
            orders::maximize(n, &order.z, &code.rows.x, &logical.x, dz, bare.z.d_ext)
        };
        fallback = Some(
            json!({"objective":if pinned {"fixed-order"}else{"max-d-ext"},"reason":reason,
            "requested_orders":order,"original_d_ext":{"X":bare.x.d_ext,"Z":bare.z.d_ext},
            "max_d_ext":{"X":bx,"Z":bz}}),
        );
        order = Sectors { x, z };
        let feasible = flags::fit(&code, &order, &logical, (dx, dz), (bx, bz));
        let p = synth(&order, Some(&feasible))?;
        ensure!(
            (p.x.d_ext, p.z.d_ext) == (bx, bz),
            "Optimized distance check failed"
        );
        code.mapping(&feasible)?;
        p
    } else {
        original?
    };
    let flags = chosen(&plans);
    let mapping = code.mapping(&flags);
    let virtual_count = n + order.x.len() + order.z.len() + flags.x.len() + flags.z.len();
    let identity;
    let wires = match &mapping {
        Ok(Some(physical)) => &physical.stim_wires,
        _ => {
            identity = (0..virtual_count).collect::<Vec<_>>();
            &identity
        }
    };
    let circuit = schedule::schedule(n, &order, &flags, wires);
    let mut reports = json!({});
    let mut memory = None;
    let mut ok = true;
    let mut readouts = vec![Value::Null; req.readouts.len()];
    for (kind, other, d) in [(Basis::X, Basis::Z, dx), (Basis::Z, Basis::X, dz)] {
        let checks = code.rows.get(other);
        let seq = order.get(kind);
        let plan: &Plan = plans.get(kind);
        let detect = match req.miss.as_deref().unwrap_or("auto") {
            "auto" => d == 4,
            "detect" => true,
            "mw" => false,
            _ => bail!("Expected miss to be auto, detect or mw"),
        };
        let rules = Rules {
            extended,
            backprop,
            detect,
            dangerous,
        };
        let mut dec = Decoder::new(n, checks, seq, &plan.flags, d, rules);
        let mut report = dec.report(plan);
        ok &= report["verification"]["ok"] == true;
        report["sector"] = json!(kind);
        report["check_rows"] = json!(code.indices.get(kind));
        report["syndrome_rows"] = json!(code.indices.get(other));
        for (i, query) in req
            .readouts
            .iter()
            .enumerate()
            .filter(|(_, q)| q.sector == kind)
        {
            readouts[i] = query
                .run(&mut dec)
                .with_context(|| format!("Readout {}", i + 1))?;
        }
        reports[format!("{kind:?}")] = report;
        if let Some(m) = req.memory.as_ref().filter(|m| m.basis == other) {
            memory = Some(m.build(n, &circuit, wires, &code.rows, &logical, &mut dec)?);
        }
    }
    let scheduled = if let Some((search, opts)) = joint {
        let physical = mapping
            .as_ref()
            .map_err(|e| anyhow::anyhow!("Cannot schedule unmapped Boris checks: {e}"))?;
        let vertices = physical.as_ref().map_or(wires, |p| &p.wires);
        let mut report =
            basic::joint::boris_memory(&code, &order, &flags, vertices, &circuit, opts, search)?;
        memory = Some(report["memory"].take());
        Some(report)
    } else {
        None
    };
    let mapping = match mapping {
        Ok(physical) => json!(physical),
        Err(e) => json!({"ok":false, "reason":e.to_string()}),
    };
    let mut result = json!({"schema":"EasyQECC-Boris-v1","protocol":{"id":"boris-ft","name":"Boris FT protocol"},
        "n":n,"k":k, "orders":order,"flags":flags,"sectors":reports,
        "flag_source":if req.flags.is_some() {"provided"} else {"minimum"},
        "backprop":backprop,"verified":ok,"mapping":mapping,"readouts":readouts,
        "circuit":circuit, "memory":memory});
    if let Some(mut report) = scheduled {
        for key in [
            "scheduling",
            "decoder",
            "wires",
            "readouts_per_round",
            "layers_per_round",
        ] {
            result[key] = report[key].take();
        }
        result["scheduling"]["pcm_rows"] = json!(code
            .indices
            .x
            .iter()
            .chain(&code.indices.z)
            .collect::<Vec<_>>());
        result["interval_verified"] = json!(ok);
        result["verified"] = json!(ok && result["scheduling"]["single_fault_ok"] == true);
        // A routed CNOT list cannot be represented by the virtual direct
        // blocks. The timed physical layers are exported in scheduling.
        if code
            .routes()
            .is_some_and(|rs| rs.iter().any(|r| !r.edges.is_empty()))
        {
            result["circuit"] = Value::Null;
        }
    }
    if let Some(info) = fallback {
        result["flag_source"] = json!("hardware-d-ext");
        result["fallback"] = info;
    }
    Ok(result)
}

/// Build, verify and optionally decode a protocol request. This entry point
/// is shared by the native CLI and the web worker.
pub fn run(mut request: Value) -> Result<Value> {
    let mut cache = allocation::Cache::default();
    if request["schema"] == "EasyQECC-memory-comparison-v1" {
        let rows = request["runs"]
            .as_array_mut()
            .context("Missing memory runs")?;
        ensure!((1..=4).contains(&rows.len()), "Expected 1–4 memory runs");
        let mut runs = Vec::new();
        for row in rows {
            let input = row
                .get_mut("request")
                .context("Missing replay request")?
                .take();
            ensure!(input.get("memory").is_some(), "Missing memory options");
            let report = cache.run(input.clone())?;
            runs.push(json!({"request":input, "report":report}));
        }
        return Ok(json!({"schema":"EasyQECC-memory-comparison-v1","runs":runs}));
    }
    cache.run(request)
}

fn run_inner(
    mut request: Value,
    cache: &mut basic::joint::Cache,
    binding: Option<allocation::Binding>,
) -> Result<Value> {
    let strategy = request
        .get_mut("memory")
        .and_then(Value::as_object_mut)
        .and_then(|m| m.remove("scheduling"))
        .map(serde_json::from_value)
        .transpose()
        .context("Invalid memory scheduling")?
        .unwrap_or_default();
    let search = basic::joint::Search { strategy, cache };
    if request
        .get("protocol")
        .is_some_and(|s| s == "basic-syndrome-extraction")
    {
        return basic::run(request, search);
    }
    let joint = if strategy == basic::joint::Strategy::Fixed {
        None
    } else {
        Some((
            search,
            serde_json::from_value(request["memory"].take())
                .context("Invalid scheduled memory request")?,
        ))
    };
    process(
        serde_json::from_value(request).context("Invalid Boris FT protocol request")?,
        joint,
        binding,
    )
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn boris_protocol(request: &str) -> Result<String, wasm_bindgen::JsValue> {
    let run_json = || -> Result<String> {
        let input = serde_json::from_str(request)?;
        Ok(serde_json::to_string(&run(input)?)?)
    };
    run_json().map_err(|e| wasm_bindgen::JsValue::from_str(&format!("{e:#}")))
}

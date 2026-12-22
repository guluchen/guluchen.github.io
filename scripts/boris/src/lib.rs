//! Boris FT protocol for CSS codes with sector distances 3 and 4.
//!
//! A distance calculation, event verification and a physical mapping are
//! different results. The report retains each even when another fails.

mod binary;
mod decoder;
mod events;
mod flags;
mod hardware;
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

fn process(req: Request) -> Result<Value> {
    let code = Code::read(&req)?;
    let n = code.n;
    let logical = binary::logicals(&code.rows, n)?;
    let k = logical.x.len();
    let dx = sector_distance(n, &code.rows.z, &logical.z, Basis::X)?;
    let dz = sector_distance(n, &code.rows.x, &logical.x, Basis::Z)?;
    let order = Sectors {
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
    let synth = |kind, other, d| {
        let given = req.flags.as_ref().map(|fs| fs.get(kind).as_slice());
        flags::synthesize(
            n,
            order.get(kind),
            code.rows.get(other),
            logical.get(other),
            d,
            given,
        )
        .with_context(|| format!("{kind:?} interval synthesis"))
    };
    let plans = Sectors {
        x: synth(Basis::X, Basis::Z, dx)?,
        z: synth(Basis::Z, Basis::X, dz)?,
    };
    let flags = Sectors {
        x: plans.x.flags.clone(),
        z: plans.z.flags.clone(),
    };
    let circuit = schedule::schedule(n, &order, &flags);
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
            memory = Some(m.build(n, &circuit, &code.rows, &logical, &mut dec)?);
        }
    }
    let mapping = code
        .mapping(&flags)
        .unwrap_or_else(|e| json!({"ok":false, "reason":e.to_string()}));
    Ok(
        json!({"schema":"EasyQECC-Boris-v1","protocol":{"id":"boris-ft","name":"Boris FT protocol"},
        "n":n,"k":k, "orders":order,"flags":flags,"sectors":reports,
        "flag_source":if req.flags.is_some() {"provided"} else {"minimum"},
        "backprop":backprop,"verified":ok,"mapping":mapping,"readouts":readouts,
        "circuit":circuit, "memory":memory}),
    )
}

/// Build, verify and optionally decode a protocol request. This entry point
/// is shared by the native CLI and the web worker.
pub fn run(mut request: Value) -> Result<Value> {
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
    process(serde_json::from_value(request).context("Invalid Boris FT protocol request")?)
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

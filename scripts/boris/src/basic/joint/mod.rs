//! Bounded three-round scheduling for both extraction protocols.
mod boris;
mod decode;
mod history;
mod pool;
mod sample;
mod select;
pub(crate) use select::allocation_key;

use super::{Circuit, Memory, Plan, Readout};
use crate::{
    binary::{indices, Bits},
    flags,
    noise::NoiseModel,
    placement::Code,
    schedule, Basis, Sectors,
};
use anyhow::{ensure, Result};
use decode::{Block, Decoder};
use history::{History, Mask};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize, Serialize, PartialEq, Eq, Clone, Copy, Default)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Strategy {
    #[default]
    Fixed,
    Repeat,
    Joint,
}

/// Local to a single comparison request. A pair of X and Z runs with
/// identical hardware, constraints and rates should only be optimized once.
#[derive(Default)]
pub(crate) struct Cache(Vec<Selection>);

struct Selection {
    input: Circuit,
    rates: NoiseModel,
    pinned: bool,
    strategy: Strategy,
    rounds: [Circuit; 3],
    stats: Value,
}

pub(crate) struct Search<'a> {
    pub strategy: Strategy,
    pub cache: &'a mut Cache,
}

struct Candidate {
    circuit: Circuit,
    plan: Plan,
}

pub(crate) fn boris_memory(
    code: &Code,
    orders: &Sectors<Vec<Vec<usize>>>,
    intervals: &Sectors<Vec<flags::Flag>>,
    wires: &[usize],
    original: &Sectors<schedule::Block>,
    opts: Memory,
    search: Search<'_>,
) -> Result<Value> {
    run(
        boris::build(code, orders, intervals, wires, original),
        opts,
        search,
        true,
    )
}

pub(super) fn run(
    circuit: Circuit,
    opts: Memory,
    search: Search<'_>,
    pinned: bool,
) -> Result<Value> {
    ensure!(
        opts.rounds == 3,
        "Joint and repeat scheduling require three memory rounds"
    );
    let idle = opts.idle.unwrap_or(true);
    let rates = NoiseModel::new(opts.p, &opts.noise, idle)?;
    let original = circuit.compile(idle, rates)?;
    ensure!(
        original.faults.deterministic_resets,
        "Input schedule entangles check or flag readouts"
    );
    let views = [
        Readout::new(&original, Basis::X)?,
        Readout::new(&original, Basis::Z)?,
    ];
    let history = views.each_ref().map(|v| History::new(&original, v));
    let strategy = search.strategy;
    let short = history.iter().all(|h| h.detectors <= 128);
    let selected = if let Some(prev) = search.cache.0.iter().find(|s| {
        s.input == circuit && s.strategy == strategy && s.pinned == pinned && s.rates == rates
    }) {
        prev
    } else {
        let mut pool = vec![];
        for c in pool::rounds(&circuit, &original, &views, pinned)? {
            let plan = c.compile(idle, rates)?;
            ensure!(
                plan.wires == original.wires && plan.record.len() == original.record.len(),
                "Scheduler changed physical sites or readout count"
            );
            if plan.faults.deterministic_resets {
                pool.push(Candidate { circuit: c, plan });
            }
        }
        let (ids, stats) = if short {
            select::select::<Bits>(&pool, &history, rates, strategy)
        } else {
            select::select::<Vec<u64>>(&pool, &history, rates, strategy)
        };
        search.cache.0.push(Selection {
            input: circuit,
            rates,
            strategy,
            pinned,
            rounds: ids.map(|i| pool[i].circuit.clone()),
            stats,
        });
        search.cache.0.last().unwrap()
    };
    let index = usize::from(opts.basis == Basis::Z);
    if short {
        finish::<Bits>(selected, &opts, &views[index], &history[index])
    } else {
        finish::<Vec<u64>>(selected, &opts, &views[index], &history[index])
    }
}

fn finish<D: Mask>(
    selected: &Selection,
    opts: &Memory,
    view: &Readout,
    h: &History,
) -> Result<Value> {
    let mut scheduling = selected.stats.clone();
    let (strategy, pinned, rates) = (selected.strategy, selected.pinned, selected.rates);
    let rounds = &selected.rounds;
    let compiled = rounds
        .iter()
        .map(|c| c.compile(opts.idle.unwrap_or(true), rates))
        .collect::<Result<Vec<_>>>()?;
    let plans = [&compiled[0], &compiled[1], &compiled[2]];
    let plan = plans[0];
    let layers = plans.map(|p| p.layers);
    scheduling["rounds"] = json!(rounds);
    scheduling["pinned_intervals"] = json!(pinned);
    let acq = Plan::emit_rounds(
        &plans,
        view.basis,
        rates,
        &view.combinations,
        &view.checks,
        &view.logicals,
    );
    let mut sites = vec![];
    let blocks: [Block<D>; 3] = std::array::from_fn(|r| {
        let raw = h.block(plans[r], r, rates);
        let block = Block::new(&raw);
        sites.extend(raw);
        block
    });
    let mut decoder = Decoder::default();
    let limit = D::PAIR_LIMIT;
    let cost = decode::evaluate(blocks.each_ref(), limit, Some(&mut decoder));
    let predictions = if let Some(queries) = &opts.predict {
        let mut answers = Vec::with_capacity(queries.len());
        for ids in queries {
            let mut key = D::default();
            for &i in ids {
                ensure!(i < h.detectors, "Detector D{i} outside the emitted circuit");
                key.flip(i);
            }
            let (observable, extended, fallback) = decoder.predict(&key);
            answers.push(json!({
                "observables": indices(observable),
                "extended": extended,
                "identity_fallback": fallback
            }));
        }
        Some(answers)
    } else {
        None
    };
    let counts = opts
        .sample
        .as_ref()
        .map(|s| sample::sample(&sites, &mut decoder, s))
        .transpose()?;
    let syn_det = plan.css.then(|| {
        let mut ids = vec![acq.check_det[0].clone()];
        for full in &acq.check_det[1..] {
            ids.push(
                view.combinations
                    .iter()
                    .map(|v| full[v.trailing_zeros() as usize])
                    .collect(),
            );
        }
        ids
    });
    let lists = |masks: &[Bits]| masks.iter().copied().map(indices).collect::<Vec<_>>();
    let mut memory = json!({
        "n":plan.n,"num_qubits":plan.wires.len(),"basis":view.basis,"rounds":3,"idle":opts.idle.unwrap_or(true),
        "sample":counts,"stim":acq.stim,"check_products":lists(&view.combinations),
        "syn_det":syn_det,"check_det":acq.check_det,"flag_det":acq.flag_det,"final_det":acq.final_det,
        "readout_checks":lists(&view.checks),"observables":lists(&view.logicals),
        "scheduling":strategy,"detectors":h.detectors
    });
    if let Some(results) = predictions {
        memory["predictions"] = json!(results);
    }
    rates.report(&mut memory, acq.locations);
    Ok(json!({"schema":"EasyQECC-Basic-memory-v1",
        "protocol":{"id":"basic-syndrome-extraction","name":"Basic syndrome extraction"},
        "n":plan.n,"k":view.logicals.len(),"css":plan.css,"wires":plan.wires,
        "layers_per_round":layers,"readouts_per_round":rounds[0].readouts_per_round(),
        "decoder":{"kind":"detector-history","keys":decoder.keys(),"single_fault_ok":cost.single_failures==0,
            "audit":cost,"pair_input_limit":limit,"ambiguous_keys":cost.ambiguous_keys},
        "scheduling":scheduling,"memory":memory}))
}

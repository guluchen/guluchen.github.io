//! Three-round memory experiment for Basic syndrome extraction.
mod circuit;
mod css;
mod faults;
pub(super) mod joint;
mod mixed;

use crate::{
    binary::{bit, indices, Bits, Span},
    noise::{Location, NoiseModel, Overrides},
    rounds::Outcome,
    Basis,
};
use anyhow::{ensure, Context, Result};
use circuit::{Circuit, Plan};
use faults::{Effect, Noise};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    protocol: String,
    circuit: Circuit,
    memory: Memory,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Memory {
    basis: Basis,
    #[serde(default, deserialize_with = "crate::noise::probability")]
    p: Option<f64>,
    #[serde(default)]
    noise: Overrides,
    rounds: usize,
    idle: Option<bool>,
    sample: Option<Sample>,
    predict: Option<Vec<Vec<usize>>>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Sample {
    shots: usize,
    seed: Option<u64>,
    agree: Option<usize>,
    #[serde(rename = "final")]
    boundary: Option<String>,
}

struct Readout {
    basis: Basis,
    on_basis: Vec<Bits>,
    other: Vec<Bits>,
    combinations: Vec<Bits>,
    checks: Vec<Bits>,
    logicals: Vec<Bits>,
}
impl Readout {
    fn new(plan: &Plan, basis: Basis) -> Result<Self> {
        let (on_basis, off): (Vec<_>, Vec<_>) = plan
            .rows
            .iter()
            .map(|r| {
                if basis == Basis::X {
                    (r.x, r.z)
                } else {
                    (r.z, r.x)
                }
            })
            .unzip();
        let mut combinations = vec![];
        let mut checks = vec![];
        let mut other = vec![];
        // Eliminate the off-basis component while tracking products of
        // measured rows. The survivors can be read in the chosen basis.
        let mut pivots = vec![None; plan.n];
        for i in 0..plan.rows.len() {
            let (mut v, mut mask, mut comb) = (off[i], on_basis[i], bit(i));
            if plan.css && v != 0 {
                other.push(v);
                continue;
            }
            while v != 0 {
                let q = v.trailing_zeros() as usize;
                if let Some((u, w, k)) = pivots[q] {
                    v ^= u;
                    mask ^= w;
                    comb ^= k;
                } else {
                    pivots[q] = Some((v, mask, comb));
                    break;
                }
            }
            if v == 0 {
                combinations.push(comb);
                checks.push(mask);
            }
        }
        let logicals = Span::new(&checks).logicals(&off, plan.n);
        ensure!(
            !logicals.is_empty(),
            "Memory requires at least one logical qubit"
        );
        Ok(Self {
            basis,
            on_basis,
            other,
            combinations,
            checks,
            logicals,
        })
    }
    fn data(&self, e: &Effect) -> Bits {
        if self.basis == Basis::X {
            e.z
        } else {
            e.x
        }
    }
}

fn simulate(
    plan: &Plan,
    view: &Readout,
    rates: NoiseModel,
    sample: &Sample,
    mut classify: impl FnMut(&[Effect; 3], Bits) -> Outcome,
) -> Result<Value> {
    let seed = sample.seed.unwrap_or(0);
    ensure!(sample.shots > 0, "Shots must be positive");
    ensure!(
        sample.boundary.as_deref().unwrap_or("decode") == "decode",
        "Basic memory uses final data readout"
    );
    ensure!(
        sample.agree.unwrap_or(2) == 2,
        "Basic CSS memory uses two matching rounds"
    );
    let mut rng = fastrand::Rng::with_seed(seed);
    let flips: Vec<_> = (0..plan.n)
        .map(|q| {
            [if view.basis == Basis::X {
                Effect {
                    z: bit(q),
                    ..Effect::default()
                }
            } else {
                Effect {
                    x: bit(q),
                    ..Effect::default()
                }
            }]
        })
        .collect();
    let boundary = |kind| Noise::new(flips.iter().map(|f| (rates.rate(kind), f.as_slice())));
    let prepare = boundary(Location::Reset);
    let measure = boundary(Location::Measurement);
    let noise = Noise::new(
        plan.faults
            .sites
            .iter()
            .map(|s| (rates.rate(s.kind), s.outcomes.as_slice())),
    );
    let (mut pass, mut logical, mut undecided, mut rejected) = (0usize, 0usize, 0usize, 0usize);
    for _ in 0..sample.shots {
        let mut data = prepare.sample(&mut rng);
        let mut records = std::array::from_fn(|_| Effect::default());
        for record in &mut records {
            let mut e = noise.sample(&mut rng);
            // The pre-existing data frame flips the appropriate syndrome
            // records. A fresh reset clears every ancilla at each use.
            let mut x = data.x;
            while x != 0 {
                e.s ^= plan.faults.x[x.trailing_zeros() as usize].s;
                x &= x - 1;
            }
            let mut z = data.z;
            while z != 0 {
                e.s ^= plan.faults.z[z.trailing_zeros() as usize].s;
                z &= z - 1;
            }
            data.x ^= e.x;
            data.z ^= e.z;
            *record = e;
        }
        data ^= &measure.sample(&mut rng);
        let readout = view.data(&data);
        match classify(&records, readout) {
            Outcome::Pass => pass += 1,
            Outcome::Logical => logical += 1,
            Outcome::Undecided => undecided += 1,
            Outcome::Rejected => rejected += 1,
        }
    }
    Ok(
        json!({"shots":sample.shots,"final":"decode","seed":seed,"pass":pass,"logical":logical,
        "undecided":undecided,"rejected":rejected,"agree":plan.css.then_some(2)}),
    )
}

pub(super) fn run(req: Value, search: joint::Search<'_>) -> Result<Value> {
    let Request {
        protocol,
        circuit,
        memory,
    } = serde_json::from_value(req).context("Invalid Basic request")?;
    if search.strategy != joint::Strategy::Fixed {
        return joint::run(circuit, memory, search, false);
    }
    ensure!(
        memory.predict.is_none(),
        "Detector prediction requires joint or repeat scheduling"
    );
    let Memory {
        predict: _,
        basis,
        p,
        noise,
        rounds,
        idle,
        sample,
    } = memory;
    ensure!(rounds == 3, "Use three memory rounds");
    let idle = idle.unwrap_or(true);
    let rates = NoiseModel::new(p, &noise, idle)?;
    let plan = circuit.compile(idle, rates)?;
    let view = Readout::new(&plan, basis)?;
    let acq = plan.emit(
        basis,
        rates,
        rounds,
        &view.combinations,
        &view.checks,
        &view.logicals,
    );
    let (decoder, counts) = if plan.css {
        let mut dec = css::Css::new(&plan, &view);
        let s = sample
            .as_ref()
            .map(|s| simulate(&plan, &view, rates, s, |h, d| dec.classify(&view, h, d)))
            .transpose()?;
        (dec.report(), s)
    } else {
        let mut dec = mixed::Mixed::new(&plan, &view, rates);
        let s = sample
            .as_ref()
            .map(|s| simulate(&plan, &view, rates, s, |h, d| dec.classify(&view, h, d)))
            .transpose()?;
        (
            json!({"kind":"mixed-history","ambiguous_keys":dec.ambiguous,"sector_distance":null}),
            s,
        )
    };
    // First-round detectors can only contain observable products. From
    // round 2 on there is one detector per measured check, in PCM order.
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
    let mut memory = json!({"n":plan.n,"num_qubits":plan.wires.len(),"basis":basis,"rounds":rounds,"idle":idle,
        "sample":counts,"stim":acq.stim,"check_products":lists(&view.combinations),
        "syn_det":syn_det,"check_det":acq.check_det,"flag_det":acq.flag_det,"final_det":acq.final_det,
        "readout_checks":lists(&view.checks),"observables":lists(&view.logicals)});
    rates.report(&mut memory, acq.locations);
    Ok(
        json!({"schema":"EasyQECC-Basic-memory-v1","protocol":{"id":protocol,"name":"Basic syndrome extraction"},
        "n":plan.n,"k":view.logicals.len(),"css":plan.css,"wires":plan.wires,
        "layers_per_round":plan.layers,"readouts_per_round":circuit.readouts_per_round(),"decoder":decoder,
        "memory":memory}),
    )
}

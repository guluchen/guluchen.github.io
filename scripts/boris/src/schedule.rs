//! X then Z extraction. Each sector is split only when physical qubits
//! alias. The report retains virtual wires, Stim uses compact physical wires.
use super::binary::{indices, Bits};
use super::decoder::Decoder;
use super::events::{sequence, Target};
use super::flags::Flag;
use super::noise::{Counts, Location, NoiseModel, Overrides};
use super::simulation::{Program, Sample};
use super::Sectors;
use crate::Basis;
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fmt::Write;

/// Indices into one sector's check and interval lists. Layers are a
/// half-open range in the sector's flattened CNOT schedule.
#[derive(Serialize, Default)]
struct Batch {
    checks: Vec<usize>,
    flags: Vec<usize>,
    start: usize,
    end: usize,
}

fn single_batch(batches: &[Batch]) -> bool {
    batches.len() == 1
}

#[derive(Serialize)]
pub(super) struct Block {
    ancillas: Vec<usize>,
    flags: Vec<usize>,
    #[serde(skip_serializing_if = "single_batch")]
    batches: Vec<Batch>,
    // (control, target, sector-local check)
    layers: Vec<Vec<(usize, usize, usize)>>,
}

impl Block {
    fn new(
        kind: Basis,
        order: &[Vec<usize>],
        flags: &[Flag],
        start: usize,
        flag_start: usize,
        wires: &[usize],
    ) -> Self {
        let ancillas: Vec<_> = (start..start + order.len()).collect();
        let fq: Vec<_> = (flag_start..flag_start + flags.len()).collect();
        let mut layers: Vec<Vec<(usize, usize, usize)>> = vec![];
        // Keep a check together from reset through measurement. First-fit
        // packs disjoint checks into the same batch, independent of data
        // collisions which are handled one CNOT layer at a time below.
        let mut occupied: Vec<HashSet<usize>> = vec![];
        let mut batches: Vec<Batch> = vec![];
        for (i, &a) in ancillas.iter().enumerate() {
            let ids: Vec<_> = flags
                .iter()
                .enumerate()
                .filter_map(|(k, f)| (f.0 == i).then_some(k))
                .collect();
            let mut sites = vec![wires[a]];
            sites.extend(ids.iter().map(|&k| wires[fq[k]]));
            let index = occupied
                .iter()
                .position(|used| sites.iter().all(|q| !used.contains(q)))
                .unwrap_or_else(|| {
                    occupied.push(HashSet::new());
                    batches.push(Batch::default());
                    batches.len() - 1
                });
            occupied[index].extend(sites);
            batches[index].checks.push(i);
            batches[index].flags.extend(ids);
        }
        for batch in &mut batches {
            batch.start = layers.len();
            // Preserve the user-supplied order of interval bits.
            batch.flags.sort_unstable();
            for &i in &batch.checks {
                let row = &order[i];
                let a = ancillas[i];
                let mut l = batch.start;
                for target in sequence(i, row, flags) {
                    let q = match target {
                        Target::Data(q) => q,
                        Target::Open(k) | Target::Close(k) => fq[k],
                    };
                    while l < layers.len()
                        && layers[l]
                            .iter()
                            .any(|&(u, v, _)| u == q || v == q || u == a || v == a)
                    {
                        l += 1;
                    }
                    if l == layers.len() {
                        layers.push(vec![]);
                    }
                    layers[l].push(if kind == Basis::X {
                        (a, q, i)
                    } else {
                        (q, a, i)
                    });
                    l += 1;
                }
            }
            batch.end = layers.len();
        }
        Self {
            batches,
            ancillas,
            flags: fq,
            layers,
        }
    }
}

pub(super) fn schedule(
    n: usize,
    order: &Sectors<Vec<Vec<usize>>>,
    flags: &Sectors<Vec<Flag>>,
    wires: &[usize],
) -> Sectors<Block> {
    let first_flag = n + order.x.len() + order.z.len();
    Sectors {
        x: Block::new(Basis::X, &order.x, &flags.x, n, first_flag, wires),
        z: Block::new(
            Basis::Z,
            &order.z,
            &flags.z,
            n + order.x.len(),
            first_flag + flags.x.len(),
            wires,
        ),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Memory {
    pub basis: Basis,
    rounds: usize,
    #[serde(default, deserialize_with = "crate::noise::probability")]
    p: Option<f64>,
    #[serde(default)]
    noise: Overrides,
    idle: Option<bool>,
    sample: Option<Sample>,
}

/// A sampler records exactly the operations written to the Stim circuit.
pub(super) trait Emit {
    fn emit(&mut self, gate: &str, qs: &[usize], noise: Option<Location>);
}

pub(super) struct Stim<P> {
    pub program: Option<P>,
    pub text: String,
    rates: NoiseModel,
    pub locations: Counts,
    measurements: usize,
    detectors: usize,
}

impl<P: Emit> Stim<P> {
    pub fn new(rates: NoiseModel, program: Option<P>) -> Self {
        Self {
            program,
            rates,
            locations: Counts::default(),
            text: String::new(),
            measurements: 0,
            detectors: 0,
        }
    }

    pub fn gate(&mut self, name: &str, qs: &[usize], noise: Option<Location>) {
        if qs.is_empty() && name != "TICK" {
            return;
        }
        if let Some(sim) = &mut self.program {
            sim.emit(name, qs, noise);
        }
        if matches!(name, "M" | "MX") {
            self.measurements += qs.len();
        }
        self.text.push_str(name);
        if let Some(kind) = noise {
            self.locations[kind as usize] += if kind == Location::TwoQubit {
                qs.len() / 2
            } else {
                qs.len()
            };
            write!(self.text, "({})", self.rates.rate(kind)).unwrap();
        }
        for q in qs {
            write!(self.text, " {q}").unwrap();
        }
        self.text.push('\n');
    }
    pub fn tick(&mut self) {
        self.gate("TICK", &[], None);
    }

    fn flip(&mut self, x: bool, qs: &[usize], kind: Location) {
        self.gate(if x { "Z_ERROR" } else { "X_ERROR" }, qs, Some(kind));
    }

    pub fn reset(&mut self, x: bool, qs: &[usize]) {
        self.gate(if x { "RX" } else { "R" }, qs, None);
        self.flip(x, qs, Location::Reset);
    }

    pub fn measure(&mut self, x: bool, qs: &[usize]) -> usize {
        let offset = self.measurements;
        self.flip(x, qs, Location::Measurement);
        self.gate(if x { "MX" } else { "M" }, qs, None);
        offset
    }

    pub fn record(&mut self, name: &str, refs: &[usize]) {
        self.text.push_str(name);
        for &r in refs {
            write!(self.text, " rec[-{}]", self.measurements - r).unwrap();
        }
        self.text.push('\n');
    }

    pub fn detector(&mut self, refs: &[usize]) -> usize {
        self.record("DETECTOR", refs);
        self.detectors += 1;
        self.detectors - 1
    }
}

impl Memory {
    pub fn build(
        &self,
        n: usize,
        blocks: &Sectors<Block>,
        wires: &[usize],
        rows: &Sectors<Vec<Bits>>,
        logicals: &Sectors<Vec<Bits>>,
        decoder: &mut Decoder<'_>,
    ) -> Result<Value> {
        ensure!(
            self.rounds > 0 && self.rounds <= 10000,
            "Use 1–10000 memory rounds"
        );
        let idle = self.idle.unwrap_or(true);
        let rates = NoiseModel::new(self.p, &self.noise, idle)?;
        let basis = self.basis;
        let sector = if basis == Basis::Z {
            Basis::X
        } else {
            Basis::Z
        };
        let data = (0..n).collect::<Vec<_>>();
        let nwire = wires.iter().max().unwrap() + 1;
        let mut stim = Stim::new(rates, self.sample.as_ref().map(|_| Program::new(sector)));
        stim.reset(basis == Basis::X, &data);
        stim.tick();
        let mut syn_det = vec![];
        let mut flag_det = vec![];
        let mut last: Option<Vec<usize>> = None;
        for _ in 0..self.rounds {
            let mut records = (vec![], vec![]);
            for kind in [Basis::X, Basis::Z] {
                let b = blocks.get(kind);
                let is_x = kind == Basis::X;
                let mut anc = vec![0; b.ancillas.len()];
                let mut flags = vec![0; b.flags.len()];
                for batch in &b.batches {
                    let aq = batch
                        .checks
                        .iter()
                        .map(|&i| wires[b.ancillas[i]])
                        .collect::<Vec<_>>();
                    let fq = batch
                        .flags
                        .iter()
                        .map(|&k| wires[b.flags[k]])
                        .collect::<Vec<_>>();
                    stim.reset(is_x, &aq);
                    stim.reset(!is_x, &fq);
                    if idle {
                        stim.gate("DEPOLARIZE1", &data, Some(Location::Idle));
                    }
                    stim.tick();
                    for layer in &b.layers[batch.start..batch.end] {
                        let active = layer
                            .iter()
                            .flat_map(|&(a, b, _)| [wires[a], wires[b]])
                            .collect::<Vec<_>>();
                        stim.gate("CX", &active, None);
                        stim.gate("DEPOLARIZE2", &active, Some(Location::TwoQubit));
                        if idle {
                            let others = data
                                .iter()
                                .chain(&aq)
                                .chain(&fq)
                                .filter(|v| !active.contains(v))
                                .copied()
                                .collect::<Vec<_>>();
                            stim.gate("DEPOLARIZE1", &others, Some(Location::Idle));
                        }
                        stim.tick();
                    }
                    let a0 = stim.measure(is_x, &aq);
                    let f0 = stim.measure(!is_x, &fq);
                    for (j, &i) in batch.checks.iter().enumerate() {
                        anc[i] = a0 + j;
                    }
                    for (j, &k) in batch.flags.iter().enumerate() {
                        flags[k] = f0 + j;
                    }
                    if idle {
                        stim.gate("DEPOLARIZE1", &data, Some(Location::Idle));
                    }
                    stim.tick();
                }
                let ds = flags
                    .iter()
                    .map(|&r| stim.detector(&[r]))
                    .collect::<Vec<_>>();
                if kind == sector {
                    flag_det.push(ds);
                    records.1 = flags;
                }
                if kind == basis {
                    syn_det.push(
                        anc.iter()
                            .enumerate()
                            .map(|(i, &r)| match &last {
                                Some(prev) => stim.detector(&[r, prev[i]]),
                                None => stim.detector(&[r]),
                            })
                            .collect::<Vec<_>>(),
                    );
                    records.0 = anc.clone();
                    last = Some(anc);
                }
            }
            if let Some(program) = &mut stim.program {
                program.records.push(records);
            }
        }
        let start = stim.measure(basis == Basis::X, &data);
        let last = last.expect("at least one complete memory round");
        let readout = |v| indices(v).iter().map(|q| start + q).collect::<Vec<_>>();
        let mut final_det = vec![];
        for (j, &v) in rows.get(basis).iter().enumerate() {
            let mut refs = readout(v);
            refs.push(last[j]);
            final_det.push(stim.detector(&refs));
        }
        for (i, &v) in logicals.get(basis).iter().enumerate() {
            stim.record(&format!("OBSERVABLE_INCLUDE({i})"), &readout(v));
        }
        let sample = self
            .sample
            .as_ref()
            .zip(stim.program.as_ref())
            .map(|(s, program)| s.run(program, nwire, decoder, rates))
            .transpose()?;
        let mut memory = json!({"stim":stim.text,"sample":sample,"basis":basis,"sector":sector,"n":n,"num_qubits":nwire,
            "idle":idle,"rounds": self.rounds,"syn_det":syn_det,"flag_det":flag_det,"final_det":final_det});
        rates.report(&mut memory, stim.locations);
        Ok(memory)
    }
}

/// Return the physical preparation, CNOT and readout ticks in virtual
/// check order. Used to keep the original direct Boris circuit in the pool.
pub(super) fn check_ticks(blocks: &Sectors<Block>) -> Vec<Vec<usize>> {
    let mut ticks = vec![vec![]; blocks.x.ancillas.len() + blocks.z.ancillas.len()];
    let mut offset = 0;
    let mut tick = 1;
    for block in [&blocks.x, &blocks.z] {
        for batch in &block.batches {
            for &i in &batch.checks {
                ticks[offset + i].push(tick);
            }
            tick += 1;
            for layer in &block.layers[batch.start..batch.end] {
                for &(_, _, i) in layer {
                    ticks[offset + i].push(tick);
                }
                tick += 1;
            }
            for &i in &batch.checks {
                ticks[offset + i].push(tick);
            }
            tick += 1;
        }
        offset += block.ancillas.len();
    }
    ticks
}

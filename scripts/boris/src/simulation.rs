//! Memory shots on the same operations emitted to Stim. For a CSS memory
//! only one Pauli component can affect the relevant measurements. This
//! projection is valid for a CNOT-only circuit with X/Z resets and readout.

use super::{
    binary::{bits, parity, Bits},
    decoder::Decoder,
    noise::{Location, NoiseModel},
    rounds::{decide, Outcome},
};
use crate::Basis;
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize, Serialize, Clone, Copy, Default)]
#[serde(rename_all = "lowercase")]
enum FinalMode {
    Check,
    #[default]
    Decode,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Sample {
    shots: usize,
    seed: Option<u64>,
    max_failures: Option<usize>,
    agree: Option<usize>,
    #[serde(default, rename = "final")]
    boundary: FinalMode,
    trace: Option<usize>,
}

enum Action {
    Reset(usize),
    Add(usize, usize),
    Read(usize),
    Flip(usize, Location),
    Depolarize(usize, Location),
    Pair(usize, usize),
}

pub(super) struct Program {
    pub sector: Basis,
    actions: Vec<Action>,
    // Measurements in decoder order, even across physical reuse batches.
    pub records: Vec<(Vec<usize>, Vec<usize>)>,
}

impl Program {
    pub fn new(sector: Basis) -> Self {
        Self {
            sector,
            actions: vec![],
            records: vec![],
        }
    }
}

impl super::schedule::Emit for Program {
    fn emit(&mut self, gate: &str, qs: &[usize], noise: Option<Location>) {
        let x = self.sector == Basis::X;
        match gate {
            "CX" | "DEPOLARIZE2" => {
                for pair in qs.chunks_exact(2) {
                    let (a, b) = (pair[0], pair[1]);
                    self.actions.push(if gate == "DEPOLARIZE2" {
                        Action::Pair(a, b)
                    } else if x {
                        Action::Add(a, b)
                    } else {
                        Action::Add(b, a)
                    });
                }
            }
            "X_ERROR" if !x => (),
            "Z_ERROR" if x => (),
            _ => {
                for &q in qs {
                    self.actions.push(match gate {
                        "R" | "RX" => Action::Reset(q),
                        "M" | "MX" => Action::Read(q),
                        "X_ERROR" | "Z_ERROR" => Action::Flip(q, noise.expect("flip location")),
                        "DEPOLARIZE1" => {
                            Action::Depolarize(q, noise.expect("depolarizing location"))
                        }
                        _ => unreachable!("invalid CSS memory gate"),
                    });
                }
            }
        }
    }
}

impl Program {
    // Project a uniform nonidentity Pauli onto the chosen CSS component.
    // Two of three one-qubit Paulis toggle it. Of the fifteen two-qubit
    // Paulis, four each toggle only a, only b, or both.
    fn shot(
        &self,
        rates: NoiseModel,
        rng: &mut fastrand::Rng,
        frame: &mut [u8],
        record: &mut Vec<u8>,
    ) {
        record.clear();
        for action in &self.actions {
            match *action {
                Action::Reset(q) => frame[q] = 0,
                Action::Add(a, b) => frame[b] ^= frame[a],
                Action::Read(q) => record.push(frame[q]),
                Action::Flip(q, kind) => frame[q] ^= u8::from(rng.f64() < rates.rate(kind)),
                Action::Depolarize(q, kind) => {
                    frame[q] ^= u8::from(rng.f64() < 2.0 * rates.rate(kind) / 3.0)
                }
                Action::Pair(a, b) => {
                    if rng.f64() < 4.0 * rates.rate(Location::TwoQubit) / 5.0 {
                        let pauli = rng.u8(1..=3);
                        frame[a] ^= pauli & 1;
                        frame[b] ^= pauli >> 1;
                    }
                }
            }
        }
    }
}

fn readout(row: &[u8]) -> Bits {
    row.iter()
        .enumerate()
        .fold(0, |m, (i, &b)| m | (Bits::from(b) << i))
}

impl Sample {
    pub fn run(
        &self,
        program: &Program,
        nwire: usize,
        dec: &mut Decoder<'_>,
        rates: NoiseModel,
    ) -> Result<Value> {
        let agree = self.agree.unwrap_or(2);
        let seed = self.seed.unwrap_or(0);
        ensure!(
            agree > 0 && self.shots > 0 && self.max_failures != Some(0),
            "Shots, agreement and failure limit must be positive"
        );
        let mut rng = fastrand::Rng::with_seed(seed);
        let mut frame = vec![0; nwire];
        let mut record = vec![];
        let mut rounds = vec![(0, 0); program.records.len()];
        let (mut pass, mut logical, mut undecided, mut rejected) = (0, 0, 0, 0);
        let mut traces = vec![];
        for _ in 0..self.shots {
            program.shot(rates, &mut rng, &mut frame, &mut record);
            let gather = |indices: &[usize]| {
                indices
                    .iter()
                    .enumerate()
                    .fold(0, |m, (i, &r)| m | (Bits::from(record[r]) << i))
            };
            for ((m, f), (syndrome, flags)) in rounds.iter_mut().zip(&program.records) {
                debug_assert_eq!(syndrome.len(), dec.checks.len());
                debug_assert_eq!(flags.len(), dec.flags.len());
                *m = gather(syndrome);
                *f = gather(flags);
            }
            let data = readout(&record[record.len() - dec.n..]);
            let boundary =
                matches!(self.boundary, FinalMode::Decode).then(|| parity(dec.checks, data));
            let answer = decide(
                dec,
                program.sector,
                &rounds,
                agree,
                boundary,
                |_, _, _, _, _| {},
            );
            let class = answer.classify(dec, data);
            match class {
                Outcome::Pass => pass += 1,
                Outcome::Logical => logical += 1,
                Outcome::Undecided => undecided += 1,
                Outcome::Rejected => rejected += 1,
            }
            if !matches!(class, Outcome::Pass) && traces.len() < self.trace.unwrap_or(0) {
                traces.push(json!({"class":class,"error":bits(data,dec.n),"correction":bits(answer.frame,dec.n),
                    "residual":bits(data ^ answer.frame,dec.n)}));
            }
            if self.max_failures == Some(logical) {
                break;
            }
        }
        Ok(
            json!({"shots":pass+logical+undecided+rejected,"seed":seed,"agree":agree,"final":self.boundary,
            "pass":pass,"logical":logical,"undecided":undecided,"rejected":rejected,"traces":traces}),
        )
    }
}

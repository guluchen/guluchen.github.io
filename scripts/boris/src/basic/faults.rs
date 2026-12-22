//! Propagate each local Pauli through the remainder of a Basic round.
//! A noise location is sampled once, including both arms of DEPOLARIZE2.
use super::circuit::Row;
use crate::{
    binary::{bit, Bits},
    schedule::{Emit, Stim},
};
use anyhow::{bail, ensure, Result};
use std::ops::{BitXor, BitXorAssign};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub(super) struct Effect {
    pub x: Bits,
    pub z: Bits,
    pub s: Bits,
    pub f: Bits,
}
impl BitXorAssign for Effect {
    fn bitxor_assign(&mut self, b: Self) {
        self.x ^= b.x;
        self.z ^= b.z;
        self.s ^= b.s;
        self.f ^= b.f;
    }
}
impl BitXor for Effect {
    type Output = Self;
    fn bitxor(mut self, b: Self) -> Self {
        self ^= b;
        self
    }
}

#[derive(Default)]
pub(super) struct Operations(Vec<(String, Vec<usize>)>);
impl Emit for Operations {
    fn emit(&mut self, gate: &str, qs: &[usize]) {
        self.0.push((gate.to_string(), qs.to_vec()))
    }
}
impl Operations {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn replay(&self, stim: &mut Stim<Self>) {
        for (name, qs) in &self.0 {
            stim.gate(
                name,
                qs,
                matches!(
                    name.as_str(),
                    "X_ERROR" | "Z_ERROR" | "DEPOLARIZE1" | "DEPOLARIZE2"
                ),
            );
        }
    }
}

pub(super) struct Faults {
    pub ops: Operations,
    // Nonidentity Pauli outcomes have equal probability within each site.
    pub sites: Vec<Vec<Effect>>,
    pub x: Vec<Effect>,
    pub z: Vec<Effect>,
}

impl Faults {
    pub fn compile(
        ops: Operations,
        n: usize,
        nwire: usize,
        record: &[usize],
        rows: &[Row],
    ) -> Result<Self> {
        let mut x = vec![Effect::default(); nwire];
        let mut z = x.clone();
        for q in 0..n {
            x[q].x = bit(q);
            z[q].z = bit(q);
        }
        let mut read = vec![Effect::default(); record.len()];
        for (i, &r) in record.iter().enumerate() {
            if i < rows.len() {
                read[r].s = bit(i)
            } else {
                read[r].f = bit(i - rows.len())
            }
        }
        let mut sites = vec![];
        for (name, qs) in ops.0.iter().rev() {
            match name.as_str() {
                "TICK" => (),
                "CX" | "CY" | "CZ" => {
                    let (a, b) = (qs[0], qs[1]);
                    let from = match name.as_str() {
                        "CX" => x[b],
                        "CY" => x[b] ^ z[b],
                        _ => z[b],
                    };
                    let back = z[a];
                    x[a] ^= from;
                    if name != "CX" {
                        x[b] ^= back;
                    }
                    if name != "CZ" {
                        z[b] ^= back;
                    }
                }
                "H" => std::mem::swap(&mut x[qs[0]], &mut z[qs[0]]),
                "DEPOLARIZE2" => {
                    let (a, b) = (qs[0], qs[1]);
                    let mut outcomes = Vec::with_capacity(15);
                    for left in [Effect::default(), x[a], z[a], x[a] ^ z[a]] {
                        for right in [Effect::default(), x[b], z[b], x[b] ^ z[b]] {
                            outcomes.push(left ^ right);
                        }
                    }
                    outcomes.remove(0);
                    sites.push(outcomes);
                }
                gate => {
                    for &q in qs.iter().rev() {
                        match gate {
                            "R" | "RX" => {
                                x[q] = Effect::default();
                                z[q] = Effect::default();
                            }
                            "M" | "MX" => {
                                let m = read.pop().unwrap();
                                x[q] = if gate == "M" { m } else { Effect::default() };
                                z[q] = if gate == "MX" { m } else { Effect::default() };
                            }
                            "X_ERROR" => sites.push(vec![x[q]]),
                            "Z_ERROR" => sites.push(vec![z[q]]),
                            "DEPOLARIZE1" => sites.push(vec![x[q], z[q], x[q] ^ z[q]]),
                            _ => bail!("Unhandled gate {gate}"),
                        }
                    }
                }
            }
        }
        ensure!(read.is_empty(), "Missing measurements");
        x.truncate(n);
        z.truncate(n);
        for q in 0..n {
            let mut ex = Effect {
                x: bit(q),
                ..Effect::default()
            };
            let mut ez = Effect {
                z: bit(q),
                ..Effect::default()
            };
            for (i, row) in rows.iter().enumerate() {
                if row.z & bit(q) != 0 {
                    ex.s |= bit(i);
                }
                if row.x & bit(q) != 0 {
                    ez.s |= bit(i);
                }
            }
            ensure!(
                x[q] == ex && z[q] == ez,
                "Gate sequence disagrees with the measured checks on data column {q}"
            );
        }
        sites.reverse();
        Ok(Self { ops, sites, x, z })
    }
}

pub(super) struct Noise {
    rng: fastrand::Rng,
    log_survival: f64,
}

impl Noise {
    pub fn new(p: f64, seed: u64) -> Self {
        Self {
            rng: fastrand::Rng::with_seed(seed),
            log_survival: (-p).ln_1p(),
        }
    }

    // All locations have the same p. Skip independent clean locations
    // using their geometric waiting time, then select a uniform Pauli.
    pub fn sample(&mut self, sites: &[Vec<Effect>]) -> Effect {
        let mut net = Effect::default();
        if self.log_survival == 0. {
            return net;
        }
        let mut i = 0;
        while i < sites.len() {
            let skip = ((-self.rng.f64()).ln_1p() / self.log_survival) as usize;
            if skip >= sites.len() - i {
                break;
            }
            i += skip;
            let choices = &sites[i];
            // Draw a fixed-width value so that seed replay is identical on
            // wasm32 and native 64-bit targets.
            net ^= choices[self.rng.u64(..choices.len() as u64) as usize];
            i += 1;
        }
        net
    }
}

//! Propagate each local Pauli through the remainder of a Basic round.
//! A noise location is sampled once, including both arms of DEPOLARIZE2.
use super::circuit::Row;
use crate::{
    binary::{bit, Bits},
    noise::Location,
    schedule::{Emit, Stim},
};
use anyhow::{bail, ensure, Result};
use std::{
    collections::BTreeSet,
    ops::{BitXor, BitXorAssign},
};

// A flag is identified by its measurement index, even when several
// measurements share a physical site. Propagated single faults and sampled
// rounds generally raise only a few flags. Store just these positions.
pub(super) type Raised = BTreeSet<usize>;

impl crate::decoder::FlagKey for Raised {
    fn is_clear(&self) -> bool {
        self.is_empty()
    }
    fn positions(&self) -> Vec<usize> {
        self.iter().copied().collect()
    }
    fn include(&mut self, other: Self) {
        self.extend(other);
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Hash)]
pub(super) struct Effect {
    pub x: Bits,
    pub z: Bits,
    pub s: Bits,
    pub f: Raised,
}
impl BitXorAssign<&Self> for Effect {
    fn bitxor_assign(&mut self, b: &Self) {
        self.x ^= b.x;
        self.z ^= b.z;
        self.s ^= b.s;
        for &f in &b.f {
            if !self.f.remove(&f) {
                self.f.insert(f);
            }
        }
    }
}
impl BitXor for &Effect {
    type Output = Effect;
    fn bitxor(self, b: Self) -> Effect {
        let mut ret = self.clone();
        ret ^= b;
        ret
    }
}

#[derive(Default)]
pub(super) struct Operations(Vec<(String, Vec<usize>, Option<Location>)>);
impl Emit for Operations {
    fn emit(&mut self, gate: &str, qs: &[usize], noise: Option<Location>) {
        self.0.push((gate.to_string(), qs.to_vec(), noise))
    }
}
impl Operations {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn replay(&self, stim: &mut Stim<Self>) {
        for (name, qs, noise) in &self.0 {
            stim.gate(name, qs, *noise);
        }
    }
}

pub(super) struct Site {
    pub kind: Location,
    pub outcomes: Vec<Effect>,
}

pub(super) struct Faults {
    pub ops: Operations,
    // Conjugate the prepared ancilla stabilizers through the circuit, too.
    // If one flips a record then this schedule can leave checks entangled
    // even when both incoming data Pauli frames look correct.
    pub deterministic_resets: bool,
    // Nonidentity Pauli outcomes have equal probability within each site.
    pub sites: Vec<Site>,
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
                read[r].f.insert(i - rows.len());
            }
        }
        let mut sites = vec![];
        let mut deterministic_resets = true;
        for (name, qs, noise) in ops.0.iter().rev() {
            let mut add_site = |outcomes| {
                sites.push(Site {
                    kind: noise.expect("noise location"),
                    outcomes,
                })
            };
            match name.as_str() {
                "TICK" => (),
                "CX" | "CY" | "CZ" => {
                    let (a, b) = (qs[0], qs[1]);
                    let from = match name.as_str() {
                        "CX" => x[b].clone(),
                        "CY" => &x[b] ^ &z[b],
                        _ => z[b].clone(),
                    };
                    let back = z[a].clone();
                    x[a] ^= &from;
                    if name != "CX" {
                        x[b] ^= &back;
                    }
                    if name != "CZ" {
                        z[b] ^= &back;
                    }
                }
                "H" => std::mem::swap(&mut x[qs[0]], &mut z[qs[0]]),
                "DEPOLARIZE2" => {
                    let (a, b) = (qs[0], qs[1]);
                    let mut outcomes = Vec::with_capacity(15);
                    let id = Effect::default();
                    let ya = &x[a] ^ &z[a];
                    let yb = &x[b] ^ &z[b];
                    for (i, left) in [&id, &x[a], &z[a], &ya].into_iter().enumerate() {
                        for right in [&id, &x[b], &z[b], &yb]
                            .into_iter()
                            .skip(usize::from(i == 0))
                        {
                            outcomes.push(left ^ right);
                        }
                    }
                    add_site(outcomes);
                }
                gate => {
                    for &q in qs.iter().rev() {
                        match gate {
                            "R" | "RX" => {
                                let stab = if gate == "R" { &z[q] } else { &x[q] };
                                deterministic_resets &= stab.s == 0
                                    && stab.f.is_empty()
                                    && ((stab.x == 0 && stab.z == 0)
                                        || rows
                                            .iter()
                                            .any(|row| row.x == stab.x && row.z == stab.z));
                                x[q] = Effect::default();
                                z[q] = Effect::default();
                            }
                            "M" | "MX" => {
                                let m = read.pop().unwrap();
                                if gate == "M" {
                                    x[q] = m;
                                    z[q] = Effect::default();
                                } else {
                                    z[q] = m;
                                    x[q] = Effect::default();
                                }
                            }
                            "X_ERROR" => add_site(vec![x[q].clone()]),
                            "Z_ERROR" => add_site(vec![z[q].clone()]),
                            "DEPOLARIZE1" => {
                                add_site(vec![x[q].clone(), z[q].clone(), &x[q] ^ &z[q]])
                            }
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
        Ok(Self {
            ops,
            sites,
            x,
            z,
            deterministic_resets,
        })
    }
}

struct Bucket<'a> {
    rate: f64,
    log_survival: f64,
    sites: Vec<&'a [Effect]>,
}

// Equal-rate locations are independent. Group once, preserving circuit order
// within a bucket, so uniform experiments keep their original seeded stream.
pub(super) struct Noise<'a>(Vec<Bucket<'a>>);
impl<'a> Noise<'a> {
    pub fn new(sites: impl Iterator<Item = (f64, &'a [Effect])>) -> Self {
        let mut buckets: Vec<Bucket<'a>> = vec![];
        for (rate, effects) in sites {
            if rate == 0.0 {
                continue;
            }
            if let Some(bucket) = buckets.iter_mut().find(|b| b.rate == rate) {
                bucket.sites.push(effects);
            } else {
                buckets.push(Bucket {
                    rate,
                    log_survival: (-rate).ln_1p(),
                    sites: vec![effects],
                });
            }
        }
        Self(buckets)
    }

    // Skip independent clean locations using the geometric waiting time
    // for this bucket. Sample a pair gate once across all 15 Pauli outcomes.
    pub fn sample(&self, rng: &mut fastrand::Rng) -> Effect {
        let mut net = Effect::default();
        for bucket in &self.0 {
            let mut i = 0;
            while i < bucket.sites.len() {
                let skip = ((-rng.f64()).ln_1p() / bucket.log_survival) as usize;
                if skip >= bucket.sites.len() - i {
                    break;
                }
                i += skip;
                let choices = bucket.sites[i];
                // Fixed-width draws keep wasm32 and native replay identical.
                net ^= &choices[rng.u64(..choices.len() as u64) as usize];
                i += 1;
            }
        }
        net
    }
}

//! Compile the Basic inspector's primary gate stream, retaining wire reuse,
//! row order and explicit layer numbers from scheduled bridge programs.
use super::faults::{Faults, Operations};
use crate::binary::{bit, indices, Bits};
use crate::noise::{Counts, Location, NoiseModel};
use crate::schedule::Stim;
use crate::Basis;
use anyhow::{bail, ensure, Context, Result};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};

#[derive(Deserialize)]
pub(super) struct Circuit {
    pub data: Vec<usize>,
    pub checks: Vec<Check>,
    #[serde(rename = "flagCount")]
    pub flags: usize,
    gates: Vec<Gate>,
}

#[derive(Deserialize)]
pub(super) struct Check {
    ancilla: usize,
    support: Vec<Term>,
    flags: Vec<Flag>,
}
#[derive(Deserialize)]
struct Flag {
    vertex: usize,
    index: usize,
    #[serde(default)]
    bridge: bool,
}
#[derive(Deserialize)]
struct Term {
    q: usize,
    vertex: usize,
    pauli: String,
}
#[derive(Deserialize)]
struct Gate {
    kind: String,
    op: String,
    check: usize,
    qubits: Vec<usize>,
    tick: Option<usize>,
    bit: Option<usize>,
}

#[derive(Clone, Copy, Default)]
pub(super) struct Row {
    pub x: Bits,
    pub z: Bits,
}

pub(super) struct Plan {
    pub n: usize,
    pub wires: Vec<usize>,
    pub rows: Vec<Row>,
    pub flag_owners: Vec<usize>,
    pub record: Vec<usize>,
    pub layers: usize,
    pub faults: Faults,
    pub css: bool,
}

// Measurement record offsets are in acquisition order. PCM rows and flags
// may be interleaved on the same physical ancilla after a fresh reset.
impl Circuit {
    /// Indices in `flag_det[round]` follow the recorded flag index. A bridge
    /// also produces a bit, but does not consume one of the φ flag slots.
    /// Physical sites can be reset and reused by several checks.
    pub fn readouts_per_round(&self) -> serde_json::Value {
        let mut bridge_sites = HashSet::new();
        let mut flag_sites = HashSet::new();
        let mut bridge_bits = vec![];
        let mut flag_bits = vec![];
        let mut per_check = vec![];
        for check in &self.checks {
            let mut count = 0;
            for f in &check.flags {
                if f.bridge {
                    bridge_sites.insert(f.vertex);
                    bridge_bits.push(f.index);
                } else {
                    flag_sites.insert(f.vertex);
                    flag_bits.push(f.index);
                    count += 1;
                }
            }
            per_check.push(count);
        }
        bridge_bits.sort_unstable();
        flag_bits.sort_unstable();
        serde_json::json!({
            "bridge_sites":bridge_sites.len(), "bridge_bits":bridge_bits,
            "flag_sites":flag_sites.len(), "flag_bits":flag_bits, "flags_per_check":per_check
        })
    }

    pub fn compile(&self, idle: bool, rates: NoiseModel) -> Result<Plan> {
        let n = self.data.len();
        let m = self.checks.len();
        ensure!(
            (1..=128).contains(&n) && (1..=128).contains(&m),
            "Basic memory supports 1–128 data qubits and 1–128 checks"
        );
        // Bound allocations by the actual records in the request.
        ensure!(
            self.flags == self.checks.iter().map(|c| c.flags.len()).sum::<usize>(),
            "Flag count does not match the bridge and flag records"
        );
        let mut rows = vec![Row::default(); m];
        let mut flag_owners = vec![usize::MAX; self.flags];
        let mut wires = self.data.clone();
        let mut index: HashMap<_, _> = wires.iter().enumerate().map(|(i, &v)| (v, i)).collect();
        ensure!(index.len() == n, "Duplicate data site");
        let mut measure = vec![None; m + self.flags];
        for (i, c) in self.checks.iter().enumerate() {
            let mut used = HashSet::new();
            ensure!(!c.support.is_empty(), "Empty check");
            for t in &c.support {
                ensure!(
                    self.data.get(t.q) == Some(&t.vertex) && used.insert(t.q),
                    "Invalid check support"
                );
                match t.pauli.as_str() {
                    "X" => rows[i].x |= bit(t.q),
                    "Z" => rows[i].z |= bit(t.q),
                    "Y" => {
                        rows[i].x |= bit(t.q);
                        rows[i].z |= bit(t.q);
                    }
                    _ => bail!("Unknown data Pauli"),
                }
            }
            measure[i] = Some((c.ancilla, i));
            for f in &c.flags {
                ensure!(
                    f.index < self.flags && measure[m + f.index].is_none(),
                    "Invalid flag record"
                );
                measure[m + f.index] = Some((f.vertex, i));
                flag_owners[f.index] = i;
            }
        }
        for (i, a) in rows.iter().enumerate() {
            for b in &rows[..i] {
                ensure!(
                    ((a.x & b.z) ^ (a.z & b.x)).count_ones() % 2 == 0,
                    "Noncommuting Basic checks"
                );
            }
        }
        for entry in &measure {
            let (site, _) = entry.context("Missing flag record")?;
            let q = *index.entry(site).or_insert_with(|| {
                wires.push(site);
                wires.len() - 1
            });
            ensure!(q >= n, "Ancilla overlaps data");
        }
        let scheduled = self.gates.first().is_some_and(|g| g.tick.is_some());
        let mut ops = Operations::new();
        let mut live = vec![None; wires.len()];
        let mut busy = vec![false; wires.len()];
        let mut record = vec![usize::MAX; m + self.flags];
        let mut acquired = 0;
        let mut layers = 0;
        // Capture one noisy round with the same emitter as Boris. Its
        // operations are replayed for both the sampler and the Stim export.
        let mut tmp = Stim::new(rates, Some(ops));
        for (i, g) in self.gates.iter().enumerate() {
            let tick = g.tick.unwrap_or(i + 1);
            ensure!(
                g.tick.is_some() == scheduled
                    && g.check < m
                    && tick > 0
                    && tick >= layers
                    && tick <= layers + 1,
                "Invalid Basic tick or check index"
            );
            if tick != layers {
                layers = tick;
                busy.fill(false);
            }
            let mut qs = vec![];
            for site in &g.qubits {
                let q = *index.get(site).context("Unknown gate wire")?;
                ensure!(!busy[q], "Wire collision within a layer");
                busy[q] = true;
                if q >= n && g.kind != "prepare" {
                    ensure!(
                        live[q] == Some(g.check),
                        "Ancilla used before preparation or after measurement"
                    );
                }
                qs.push(q);
            }
            match (g.kind.as_str(), g.op.as_str(), qs.as_slice()) {
                ("prepare", b @ ("X" | "Z"), &[a]) => {
                    ensure!(a >= n && live[a].is_none(), "Invalid ancilla preparation");
                    live[a] = Some(g.check);
                    tmp.reset(b == "X", &qs);
                }
                ("measure", b @ ("X" | "Z"), &[a]) => {
                    let k = g.bit.context("Missing measurement bit")?;
                    ensure!(
                        a >= n
                            && k < record.len()
                            && record[k] == usize::MAX
                            && measure[k] == Some((wires[a], g.check)),
                        "Invalid acquisition record"
                    );
                    record[k] = acquired;
                    acquired += 1;
                    tmp.measure(b == "X", &qs);
                    live[a] = None;
                }
                ("control", p @ ("X" | "Y" | "Z"), [_, _]) => {
                    tmp.gate(
                        match p {
                            "X" => "CX",
                            "Y" => "CY",
                            _ => "CZ",
                        },
                        &qs,
                        None,
                    );
                    tmp.gate("DEPOLARIZE2", &qs, Some(Location::TwoQubit));
                }
                ("h", "H", &[a]) if a >= n => {
                    tmp.gate("H", &qs, None);
                    tmp.gate("DEPOLARIZE1", &qs, Some(Location::SingleQubit));
                }
                _ => bail!("Invalid Basic gate at index {i}"),
            }
            if !scheduled || self.gates.get(i + 1).and_then(|g| g.tick) != Some(tick) {
                if idle {
                    let idle: Vec<_> = (0..wires.len())
                        .filter(|&q| !busy[q] && (q < n || live[q].is_some()))
                        .collect();
                    tmp.gate("DEPOLARIZE1", &idle, Some(Location::Idle));
                }
                tmp.tick();
            }
        }
        ensure!(
            acquired == record.len() && live.iter().all(Option::is_none),
            "Incomplete Basic round"
        );
        ops = tmp.program.take().unwrap();
        let faults = Faults::compile(ops, n, wires.len(), &record, &rows)?;
        let css = rows.iter().all(|r| r.x == 0 || r.z == 0);
        Ok(Plan {
            n,
            wires,
            rows,
            flag_owners,
            record,
            layers,
            faults,
            css,
        })
    }
}

pub(super) struct Acquisition {
    pub stim: String,
    pub locations: Counts,
    pub check_det: Vec<Vec<usize>>,
    pub flag_det: Vec<Vec<usize>>,
    pub final_det: Vec<usize>,
}

impl Plan {
    pub fn emit(
        &self,
        b: Basis,
        rates: NoiseModel,
        rounds: usize,
        combinations: &[Bits],
        checks: &[Bits],
        logicals: &[Bits],
    ) -> Acquisition {
        let data: Vec<_> = (0..self.n).collect();
        let mut stim = Stim::<Operations>::new(rates, None);
        let x = b == Basis::X;
        let m = self.rows.len();
        stim.reset(x, &data);
        stim.tick();
        let mut check_det = Vec::new();
        let mut flag_det = Vec::new();
        let mut final_det = Vec::new();
        for r in 0..rounds {
            self.faults.ops.replay(&mut stim);
            let offset = r * self.record.len();
            flag_det.push(
                self.record[m..]
                    .iter()
                    .map(|&loc| stim.detector(&[offset + loc]))
                    .collect(),
            );
            let mut ids = Vec::new();
            if r == 0 {
                for &comb in combinations {
                    ids.push(
                        stim.detector(
                            &indices(comb)
                                .iter()
                                .map(|&i| self.record[i])
                                .collect::<Vec<_>>(),
                        ),
                    );
                }
            } else {
                for &pos in &self.record[..m] {
                    ids.push(stim.detector(&[offset + pos, offset + pos - self.record.len()]));
                }
            }
            check_det.push(ids);
        }
        let start = stim.measure(x, &data);
        let read = |v| indices(v).iter().map(|q| start + q).collect::<Vec<_>>();
        for (&mask, &comb) in checks.iter().zip(combinations) {
            let mut refs = read(mask);
            refs.extend(
                indices(comb)
                    .iter()
                    .map(|&i| start - self.record.len() + self.record[i]),
            );
            final_det.push(stim.detector(&refs));
        }
        for (i, &l) in logicals.iter().enumerate() {
            stim.record(&format!("OBSERVABLE_INCLUDE({i})"), &read(l));
        }
        Acquisition {
            stim: stim.text,
            locations: stim.locations,
            check_det,
            flag_det,
            final_det,
        }
    }
}

//! Raw cumulative syndrome readouts in measurement order, not detector
//! differences. A sector X correction uses Z syndromes and X flags.
use super::binary::{bits, indices, parity, parse, Bits};
use super::decoder::Decoder;
use crate::Basis;
use anyhow::{ensure, Result};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Readout {
    syndrome: String,
    #[serde(default)]
    flags: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Query {
    pub sector: Basis,
    #[serde(default)]
    rounds: Vec<Readout>,
    agree: Option<usize>,
    final_syndrome: Option<String>,
    data_error: Option<String>,
}

impl Query {
    pub fn run(&self, dec: &mut Decoder<'_>) -> Result<Value> {
        let agree = self.agree.unwrap_or(2);
        ensure!(
            agree > 0 && !self.rounds.is_empty(),
            "At least one round and positive agreement are required"
        );
        let mut inputs = Vec::with_capacity(self.rounds.len());
        for round in &self.rounds {
            inputs.push((
                parse(&round.syndrome, dec.checks.len(), "syndrome")?,
                parse(&round.flags, dec.flags.len(), "flags")?,
            ));
        }
        let boundary = self
            .final_syndrome
            .as_deref()
            .map(|s| parse(s, dec.checks.len(), "final syndrome"))
            .transpose()?;
        let mut trace = Vec::new();
        let decision = decide(
            dec,
            self.sector,
            &inputs,
            agree,
            boundary,
            |r, f, s, d, c| trace.push(step(r, f, s, d, c)),
        );
        let outcome = self
            .data_error
            .as_deref()
            .map(|s| parse(s, dec.n, "data error"))
            .transpose()?
            .map(|e| decision.classify(dec, e));
        Ok(
            json!({"sector":self.sector,"frame":bits(decision.frame,dec.n),"correction":indices(decision.frame),
            "final":if boundary.is_some() {"decode"} else {"check"},
            "declined":decision.declined,"rejected":decision.rejected,"outcome":outcome,"trace":trace}),
        )
    }
}

#[derive(Debug, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Outcome {
    Pass,
    Logical,
    Undecided,
    Rejected,
}

pub(super) struct Decision {
    pub frame: Bits,
    pub declined: bool,
    pub rejected: bool,
}

impl Decision {
    pub fn classify(&self, dec: &Decoder<'_>, error: Bits) -> Outcome {
        let residual = error ^ self.frame;
        if self.rejected {
            Outcome::Rejected
        } else if parity(dec.checks, residual) != 0 {
            Outcome::Undecided
        } else if dec.stab.reduce(residual) == 0 {
            Outcome::Pass
        } else {
            Outcome::Logical
        }
    }
}

pub(super) fn decide(
    dec: &mut Decoder<'_>,
    sector: Basis,
    rounds: &[(Bits, Bits)],
    agree: usize,
    boundary: Option<Bits>,
    mut observe: impl FnMut(usize, Bits, Bits, Option<Bits>, Bits),
) -> Decision {
    let mut pending = 0;
    let mut frame = 0;
    let mut last = 0;
    let mut run = 0;
    let mut stuck = false;
    for (i, &(m, f)) in rounds.iter().enumerate() {
        // X checks always come first. Z memory observes flags before
        // its syndrome, X memory observes them after its syndrome.
        if sector == Basis::X && f != 0 {
            pending |= f;
            run = 0;
        }
        run = if last == m { run + 1 } else { 1 };
        last = m;
        let s = last ^ parity(dec.checks, frame);
        if !stuck && run >= agree && (pending | s) != 0 {
            let delta = dec.decode(pending, s);
            stuck = delta.is_none();
            frame ^= delta.unwrap_or(0);
            observe(i + 1, pending, s, delta, frame);
            pending = 0;
        }
        if sector == Basis::Z && f != 0 {
            pending |= f;
            run = 0;
        }
    }
    let final_value = boundary.unwrap_or(last);
    let s = final_value ^ parity(dec.checks, frame);
    if !stuck && (pending | s) != 0 {
        let delta = dec.decode(pending, s);
        stuck = delta.is_none();
        frame ^= delta.unwrap_or(0);
        observe(0, pending, s, delta, frame);
    }
    Decision {
        frame,
        declined: stuck,
        rejected: stuck && boundary.is_some(),
    }
}

fn step(round: usize, f: Bits, s: Bits, delta: Option<Bits>, frame: Bits) -> Value {
    json!({"round":round,"flags":indices(f),"syndrome":indices(s),
        "correction":delta.map(indices),"frame":indices(frame)})
}

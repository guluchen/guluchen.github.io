//! Raw cumulative syndrome readouts in measurement order, not detector
//! differences. A sector X correction uses Z syndromes and X flags.
use super::binary::{bits, indices, parity, parse, Bits};
use super::decoder::{Decoder, FlagKey};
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
    pub fn classify<F>(&self, dec: &Decoder<'_, F>, error: Bits) -> Outcome {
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
    observe: impl FnMut(usize, Bits, Bits, Option<Bits>, Bits),
) -> Decision {
    // Boris measures X then Z. Basic follows the actual acquisition order.
    let history = rounds.iter().map(|&(syndrome, flags)| Reading {
        syndrome,
        before: if sector == Basis::X { flags } else { 0 },
        during: 0,
        after: if sector == Basis::Z { flags } else { 0 },
    });
    decide_ordered(dec, history, agree, boundary, observe)
}

pub(super) struct Reading<F> {
    pub syndrome: Bits,
    pub before: F,
    pub during: F,
    pub after: F,
}

pub(super) fn decide_ordered<F: FlagKey>(
    dec: &mut Decoder<'_, F>,
    history: impl Iterator<Item = Reading<F>>,
    agree: usize,
    boundary: Option<Bits>,
    mut observe: impl FnMut(usize, F, Bits, Option<Bits>, Bits),
) -> Decision {
    let mut pending = F::default();
    let mut frame = 0;
    let mut last = 0;
    let mut run = 0;
    let mut stuck = false;
    for (i, reading) in history.enumerate() {
        let m = reading.syndrome;
        if !reading.before.is_clear() {
            pending.include(reading.before);
            run = 0;
        }
        run = if last == m { run + 1 } else { 1 };
        last = m;
        // A flag inside a split syndrome invalidates this observation for
        // agreement. Preserve the flag for the next full syndrome or final readout.
        if !reading.during.is_clear() {
            pending.include(reading.during);
            pending.include(reading.after);
            run = 0;
            continue;
        }
        let s = last ^ parity(dec.checks, frame);
        if !stuck && run >= agree && (!pending.is_clear() || s != 0) {
            let delta = dec.decode(pending.clone(), s);
            stuck = delta.is_none();
            frame ^= delta.unwrap_or(0);
            observe(i + 1, pending, s, delta, frame);
            pending = F::default();
        }
        if !reading.after.is_clear() {
            pending.include(reading.after);
            run = 0;
        }
    }
    let final_value = boundary.unwrap_or(last);
    let s = final_value ^ parity(dec.checks, frame);
    if !stuck && (!pending.is_clear() || s != 0) {
        let delta = dec.decode(pending.clone(), s);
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

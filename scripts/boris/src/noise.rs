//! Per-location error probabilities shared by the native and browser samplers.
//! Explicit single-qubit gates and idle layers both use DEPOLARIZE1 in
//! Stim. Keep their origin until after sampling and circuit export.
use anyhow::{ensure, Result};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Location {
    SingleQubit,
    TwoQubit,
    Idle,
    Reset,
    Measurement,
}

pub(crate) const LOCATIONS: [Location; 5] = [
    Location::SingleQubit,
    Location::TwoQubit,
    Location::Idle,
    Location::Reset,
    Location::Measurement,
];

pub type Overrides = BTreeMap<Location, f64>;
pub(crate) type Counts = [usize; LOCATIONS.len()];

/// Omission selects the operation defaults. A supplied value must be numeric.
pub(crate) fn probability<'de, D: Deserializer<'de>>(d: D) -> Result<Option<f64>, D::Error> {
    f64::deserialize(d).map(Some)
}

#[derive(Clone, Copy, PartialEq)]
pub struct NoiseModel {
    probabilities: [f64; LOCATIONS.len()],
    uniform: Option<f64>,
    idle: bool,
}

impl NoiseModel {
    /// A scalar p is the legacy uniform model. Individual overrides win.
    /// If idle is false the circuit emits no idle locations.
    pub fn new(p: Option<f64>, overrides: &Overrides, idle: bool) -> Result<Self> {
        if let Some(p) = p {
            ensure!(
                (0.0..=1.0).contains(&p),
                "Noise probability p must be in [0,1]"
            );
        }
        let mut probabilities = [p.unwrap_or(1e-3); LOCATIONS.len()];
        probabilities[Location::SingleQubit as usize] = p.unwrap_or(1e-5);
        for (&location, &rate) in overrides {
            ensure!(
                (0.0..=1.0).contains(&rate),
                "Noise probability for {location:?} must be in [0,1]"
            );
            probabilities[location as usize] = rate;
        }
        if !idle {
            probabilities[Location::Idle as usize] = 0.0;
        }
        Ok(Self {
            probabilities,
            uniform: p.filter(|_| overrides.is_empty()),
            idle,
        })
    }

    pub(crate) fn rate(self, location: Location) -> f64 {
        self.probabilities[location as usize]
    }

    /// Canonical request form. Preserve scalar-only inputs and their reports.
    pub fn write_options(self, memory: &mut Map<String, Value>) {
        if !self.idle {
            memory.insert("idle".into(), json!(false));
        }
        if let Some(p) = self.uniform {
            memory.remove("noise");
            memory.insert("p".into(), json!(p));
        } else {
            memory.remove("p");
            memory.insert(
                "noise".into(),
                json!(LOCATIONS
                    .map(|k| (k, self.rate(k)))
                    .into_iter()
                    .collect::<Overrides>()),
            );
        }
    }

    pub(crate) fn report(self, memory: &mut Value, counts: Counts) {
        self.write_options(memory.as_object_mut().unwrap());
        if self.uniform.is_none() {
            memory["noise_locations"] = json!(LOCATIONS
                .into_iter()
                .map(|k| (k, counts[k as usize]))
                .collect::<BTreeMap<_, _>>());
        }
    }
}

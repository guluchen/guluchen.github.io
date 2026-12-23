//! Full detector responses of physical noise locations. A fault in round r
//! changes the acquired parity in r and persists on the data in all later
//! rounds. In the *difference* records only boundaries r and r+1 survive.
//! Ancilla resets make each flag or uncomputed bridge bit a local detector.
use super::super::{circuit::Plan, faults::Effect, Readout};
use crate::{
    binary::{bit, indices, parity, Bits},
    noise::{Location, NoiseModel},
};
use std::hash::Hash;

pub(super) trait Mask: Clone + Ord + Hash + Default {
    // Both memory views share one representation and the same pair budget.
    const PAIR_LIMIT: usize;
    fn positions(&self) -> Vec<usize>;
    fn weight(&self) -> u32;
    fn folded(&self) -> u64;
    fn flip(&mut self, i: usize);
    fn xor(&self, other: &Self) -> Self;
}
impl Mask for Bits {
    const PAIR_LIMIT: usize = 768;
    fn folded(&self) -> u64 {
        (*self as u64) ^ ((*self >> 64) as u64).rotate_left(23)
    }
    fn positions(&self) -> Vec<usize> {
        indices(*self)
    }
    fn weight(&self) -> u32 {
        self.count_ones()
    }
    fn flip(&mut self, i: usize) {
        *self ^= bit(i);
    }
    fn xor(&self, other: &Self) -> Self {
        *self ^ *other
    }
}
// No truncation or probabilistic hashes for long bridge/flag histories.
impl Mask for Vec<u64> {
    const PAIR_LIMIT: usize = 384;
    fn folded(&self) -> u64 {
        self.iter()
            .enumerate()
            .fold(0, |h, (i, v)| h ^ v.rotate_left((23 * i) as u32))
    }
    fn positions(&self) -> Vec<usize> {
        self.iter()
            .enumerate()
            .flat_map(|(i, &chunk)| {
                indices(Bits::from(chunk))
                    .into_iter()
                    .map(move |j| 64 * i + j)
            })
            .collect()
    }
    fn weight(&self) -> u32 {
        self.iter().map(|v| v.count_ones()).sum()
    }
    fn flip(&mut self, i: usize) {
        if self.len() <= i / 64 {
            self.resize(i / 64 + 1, 0);
        }
        self[i / 64] ^= 1 << (i % 64);
        while self.last() == Some(&0) {
            self.pop();
        }
    }
    fn xor(&self, other: &Self) -> Self {
        let (a, b) = if self.len() >= other.len() {
            (self, other)
        } else {
            (other, self)
        };
        let mut d = a.clone();
        for (u, v) in d.iter_mut().zip(b) {
            *u ^= *v;
        }
        while d.last() == Some(&0) {
            d.pop();
        }
        d
    }
}

#[derive(Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Default)]
pub(super) struct Event<D> {
    pub d: D,
    pub logical: Bits,
}
impl<D: Mask> Event<D> {
    pub fn xor(&self, other: &Self) -> Self {
        Self {
            d: self.d.xor(&other.d),
            logical: self.logical ^ other.logical,
        }
    }
}

pub(super) struct Site<D> {
    pub rate: f64,
    pub outcomes: Vec<Event<D>>,
}

pub(super) struct History<'a> {
    view: &'a Readout,
    x: Vec<Bits>,
    z: Vec<Bits>,
    flags: [usize; 3],
    checks: [usize; 4],
    pub detectors: usize,
}
impl<'a> History<'a> {
    pub fn new(p: &Plan, view: &'a Readout) -> Self {
        let f = p.flag_owners.len();
        let m = p.rows.len();
        let b = view.combinations.len();
        let flags = [0, f + b, 2 * f + b + m];
        let checks = [f, 2 * f + b, 3 * f + b + m, 3 * f + b + 2 * m];
        Self {
            view,
            x: p.rows.iter().map(|r| r.x).collect(),
            z: p.rows.iter().map(|r| r.z).collect(),
            flags,
            checks,
            detectors: checks[3] + b,
        }
    }

    fn check<D: Mask>(&self, d: &mut D, r: usize, flips: Bits) {
        let v = if r == 0 || r == 3 {
            parity(&self.view.combinations, flips)
        } else {
            flips
        };
        for i in indices(v) {
            d.flip(self.checks[r] + i);
        }
    }
    fn response<D: Mask>(&self, r: usize, e: &Effect) -> Event<D> {
        let mut d = D::default();
        for &j in &e.f {
            d.flip(self.flags[r] + j);
        }
        self.check(&mut d, r, e.s);
        let next = e.s ^ parity(&self.x, e.z) ^ parity(&self.z, e.x);
        self.check(&mut d, r + 1, next);
        Event {
            d,
            logical: parity(&self.view.logicals, self.view.data(e)),
        }
    }
    pub fn block<D: Mask>(&self, p: &Plan, r: usize, rates: NoiseModel) -> Vec<Site<D>> {
        let mut sites = vec![];
        let boundary = |kind: Location, k: usize| {
            (0..p.n).map(move |q| {
                let mut d = D::default();
                self.check(&mut d, k, parity(&self.view.on_basis, bit(q)));
                let logical = parity(&self.view.logicals, bit(q));
                Site {
                    rate: rates.rate(kind),
                    outcomes: vec![Event { d, logical }],
                }
            })
        };
        if r == 0 {
            sites.extend(boundary(Location::Reset, 0));
        }
        sites.extend(p.faults.sites.iter().map(|s| Site {
            rate: rates.rate(s.kind),
            outcomes: s.outcomes.iter().map(|e| self.response(r, e)).collect(),
        }));
        if r == 2 {
            sites.extend(boundary(Location::Measurement, 3));
        }
        sites
    }
}

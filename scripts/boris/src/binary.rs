//! Binary vectors for small CSS codes. Bit i is the ith input column.
//! Keep the wire/row order when emitting vectors, including redundant checks.

use super::Sectors;
use anyhow::{ensure, Result};

pub(super) type Bits = u128;

pub(super) fn bit(q: usize) -> Bits {
    1 << q
}

pub(super) fn mask(qs: &[usize]) -> Bits {
    qs.iter().fold(0, |m, &q| m | bit(q))
}

pub(super) fn indices(mut v: Bits) -> Vec<usize> {
    let mut out = Vec::with_capacity(v.count_ones() as usize);
    while v != 0 {
        out.push(v.trailing_zeros() as usize);
        v &= v - 1;
    }
    out
}

pub(super) fn parse(s: &str, n: usize, name: &str) -> Result<Bits> {
    ensure!(
        s.len() == n && s.bytes().all(|b| b == b'0' || b == b'1'),
        "{name} needs {n} bits in measurement order"
    );
    Ok(s.bytes()
        .enumerate()
        .fold(0, |m, (i, b)| m | (Bits::from(b - b'0') << i)))
}

pub(super) fn bits(v: Bits, n: usize) -> String {
    (0..n)
        .map(|q| if v & bit(q) == 0 { '0' } else { '1' })
        .collect()
}

pub(super) fn parity(rows: &[Bits], v: Bits) -> Bits {
    rows.iter().enumerate().fold(0, |s, (i, &row)| {
        s | (Bits::from((row & v).count_ones() & 1) << i)
    })
}

#[derive(Clone, Default)]
pub(super) struct Span(Vec<Bits>);

pub(super) fn rank(rows: &[Bits]) -> usize {
    Span::new(rows).0.len()
}

impl Span {
    pub(super) fn new(rows: &[Bits]) -> Self {
        let mut s = Self::default();
        for &v in rows {
            s.insert(v);
        }
        s
    }

    pub(super) fn reduce(&self, mut v: Bits) -> Bits {
        for &row in &self.0 {
            if v & bit(row.trailing_zeros() as usize) != 0 {
                v ^= row;
            }
        }
        v
    }

    fn insert(&mut self, v: Bits) -> bool {
        let r = self.reduce(v);
        if r == 0 {
            return false;
        }
        let pivot = bit(r.trailing_zeros() as usize);
        for row in &mut self.0 {
            if *row & pivot != 0 {
                *row ^= r;
            }
        }
        self.0.push(r);
        true
    }

    pub fn logicals(&self, checks: &[Bits], n: usize) -> Vec<Bits> {
        let mut extended = self.clone();
        let kernel = Span::new(checks);
        let pivots = kernel
            .0
            .iter()
            .fold(0, |p, &r| p | bit(r.trailing_zeros() as usize));
        let mut out = vec![];
        for q in 0..n {
            if pivots & bit(q) != 0 {
                continue;
            }
            let mut v = bit(q);
            for &r in &kernel.0 {
                if r & bit(q) != 0 {
                    v |= bit(r.trailing_zeros() as usize);
                }
            }
            if extended.insert(v) {
                out.push(v);
            }
        }
        out
    }
}

// The logical X basis fixes the dual logical Z basis. Reduce the pairing
// matrix to identity by applying the same row operations to the Z operators.
pub(super) fn logicals(rows: &Sectors<Vec<Bits>>, n: usize) -> Result<Sectors<Vec<Bits>>> {
    ensure!(
        rows.x.iter().all(|&r| parity(&rows.z, r) == 0),
        "X and Z checks do not commute"
    );
    let x = Span::new(&rows.x).logicals(&rows.z, n);
    let mut z = Span::new(&rows.z).logicals(&rows.x, n);
    ensure!(
        !x.is_empty() && z.len() == x.len(),
        "A CSS code must encode at least one logical qubit"
    );
    let mut pairing = z.iter().map(|&r| parity(&x, r)).collect::<Vec<_>>();
    for i in 0..x.len() {
        let p = (i..x.len())
            .find(|&j| pairing[j] & bit(i) != 0)
            .ok_or_else(|| anyhow::anyhow!("Singular logical pairing"))?;
        pairing.swap(i, p);
        z.swap(i, p);
        for j in 0..x.len() {
            if i != j && pairing[j] & bit(i) != 0 {
                pairing[j] ^= pairing[i];
                z[j] ^= z[i];
            }
        }
    }
    Ok(Sectors { x, z })
}

// A pure sector error is logical iff it has zero syndrome and a nonzero
// pairing with a complementary logical operator. No distance is assumed.
pub(super) fn distance(n: usize, checks: &[Bits], dual: &[Bits]) -> Option<usize> {
    let columns = (0..n)
        .map(|q| (parity(checks, bit(q)), parity(dual, bit(q))))
        .collect::<Vec<_>>();
    fn search(columns: &[(Bits, Bits)], left: usize, s: Bits, l: Bits) -> bool {
        if left == 0 {
            return s == 0 && l != 0;
        }
        if left > columns.len() {
            return false;
        }
        (0..=columns.len() - left).any(|i| {
            search(
                &columns[i + 1..],
                left - 1,
                s ^ columns[i].0,
                l ^ columns[i].1,
            )
        })
    }
    (1..=4).find(|&d| search(&columns, d, 0, 0))
}

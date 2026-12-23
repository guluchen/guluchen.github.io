//! Deterministic candidates for joint scheduling. Keep the supplied
//! placement in contention whenever it meets the requested budgets.
use super::{flags, routes, Binding, Limits, Preference};
use crate::hardware::{Hardware, Placement};
use anyhow::Result;

pub(super) struct Proposal {
    pub label: &'static str,
    pub layout: Placement,
    pub binding: Binding,
}

pub(super) fn generate(
    seed: &Placement,
    graph: &Hardware,
    limits: Limits,
    boris: bool,
) -> Result<Vec<Proposal>> {
    let variants = routes::variants(seed, graph, limits)?;
    let least = variants
        .iter()
        .min_by_key(|p| {
            (
                flags::carriers(p).len(),
                p.bridge_of_stab
                    .iter()
                    .flatten()
                    .map(|r| r.edges.len())
                    .sum::<usize>(),
            )
        })
        .unwrap();
    let mut pool = vec![];
    let weights: Vec<_> = (0..seed.m)
        .map(|i| {
            seed.data_of_qubit
                .iter()
                .filter(|&&v| seed.h_x[i][v] | seed.h_z[i][v] != 0)
                .count()
        })
        .collect();
    let mut push = |base: &Placement, label, pref, n, desired: &[usize]| -> Result<bool> {
        let binding = Binding {
            max_flags: n,
            max_flag_sites: limits.max_flag_sites,
            max_qubits: limits.max_qubits,
            preference: pref,
        };
        let mut layout = base.clone();
        if boris {
            // These are preferred sites, not commitments. The interval
            // synthesizer will request its own counts for this candidate.
            if pref == Preference::Reserved {
                layout.flags_of_stab.clone_from(&seed.flags_of_stab);
            }
        } else if pref == Preference::Reserved {
            layout.flags_of_stab.clone_from(&seed.flags_of_stab);
            if layout.flags_of_stab.iter().any(|f| f.len() > n)
                || super::qubit_count(&layout) > limits.max_qubits
                || layout
                    .flags_of_stab
                    .iter()
                    .flatten()
                    .collect::<std::collections::BTreeSet<_>>()
                    .len()
                    > limits.max_flag_sites
            {
                return Ok(false);
            }
        } else {
            flags::place(&mut layout, graph, desired, binding, false)?;
        }
        if !pool
            .iter()
            .any(|p: &Proposal| p.layout == layout && (!boris || p.binding == binding))
        {
            pool.push(Proposal {
                layout,
                binding,
                label,
            });
        }
        Ok(pool.len()
            >= if boris {
                3 * limits.limit
            } else {
                limits.limit
            })
    };
    let cap = limits.max_flags;
    let none = vec![0; seed.m];
    let all = vec![cap; seed.m];
    let interior: Vec<_> = weights
        .iter()
        .map(|&w| usize::from(w >= 4).min(cap))
        .collect();
    if let Some(original) = variants
        .iter()
        .find(|p| p.bridge_of_stab == seed.bridge_of_stab)
    {
        if push(original, "placed", Preference::Reserved, cap, &none)? {
            return Ok(pool);
        }
    }
    if push(least, "compact", Preference::Compact, cap, &interior)? {
        return Ok(pool);
    }
    if cap > 0 && push(least, "no-extra-flags", Preference::Compact, 0, &none)? {
        return Ok(pool);
    }
    // If a caller raises the flag cap, include a full allocation before
    // further route variants can consume the shortlist.
    if !boris
        && cap > 1
        && cap > seed.flags_of_stab.iter().map(Vec::len).max().unwrap_or(0)
        && push(least, "parallel", Preference::Parallel, cap, &all)?
    {
        return Ok(pool);
    }
    for variant in variants
        .iter()
        .filter(|p| p.bridge_of_stab != seed.bridge_of_stab)
    {
        if push(variant, "rerouted", Preference::Parallel, cap, &interior)? {
            return Ok(pool);
        }
        if cap > 0 && push(variant, "rerouted-bare", Preference::Compact, 0, &none)? {
            return Ok(pool);
        }
    }
    if cap > 0 {
        for base in &variants {
            if push(base, "parallel", Preference::Parallel, cap, &all)? {
                return Ok(pool);
            }
            if push(base, "shared", Preference::Compact, cap, &all)? {
                return Ok(pool);
            }
            if boris {
                if cap > 1 && push(base, "single-flag", Preference::Compact, 1, &none)? {
                    return Ok(pool);
                }
                continue;
            }
            // Nonuniform protection can save sites on lower-weight checks.
            for i in 0..seed.m {
                if weights[i] < 3 {
                    continue;
                }
                let mut need = vec![0; seed.m];
                need[i] = 1;
                if push(base, "selective", Preference::Compact, cap, &need)? {
                    return Ok(pool);
                }
            }
        }
    }
    Ok(pool)
}

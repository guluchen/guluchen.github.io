//! Rank a *single* triple for both complementary memory bases. All
//! periodic candidates compete as well. No shot data enters the search.
use super::{
    decode::{evaluate, quantize, Block, Cost},
    history::{History, Mask},
    Candidate, Strategy,
};
use crate::noise::NoiseModel;
use serde::Serialize;
use serde_json::{json, Value};

#[derive(Clone, Copy, Serialize, serde::Deserialize)]
struct Score {
    ids: [usize; 3],
    layers: [usize; 3],
    #[serde(rename = "X")]
    x: Cost,
    #[serde(rename = "Z")]
    z: Cost,
}
impl Score {
    fn joint(&self) -> bool {
        self.ids[0] != self.ids[1] || self.ids[1] != self.ids[2]
    }
    fn key(&self) -> ([i64; 6], bool, usize, [usize; 3]) {
        let a = self.x;
        let b = self.z;
        let failures = a.single_failures + b.single_failures;
        (
            [
                i64::from(failures > 0),
                quantize(a.single_mass.max(b.single_mass)),
                quantize(a.single_mass + b.single_mass),
                failures as i64,
                quantize(a.pair_mass.max(b.pair_mass)),
                quantize(a.pair_mass + b.pair_mass),
            ],
            self.joint(),
            self.layers.iter().sum(),
            self.ids,
        )
    }
}

/// Reuse the schedule objective across physical allocations. A truncated
/// pair sum must not beat a complete sum merely because it omits terms.
pub(crate) fn allocation_key(chosen: &Value) -> anyhow::Result<[i64; 7]> {
    let score: Score = serde_json::from_value(chosen.clone())?;
    let [a, b, c, d, e, f] = score.key().0;
    Ok([
        a,
        b,
        c,
        d,
        i64::from(score.x.pair_truncated || score.z.pair_truncated),
        e,
        f,
    ])
}

type Summary<D> = [[Block<D>; 3]; 2];
fn summarize<D: Mask>(c: &Candidate, h: &[History; 2], rates: NoiseModel) -> Summary<D> {
    std::array::from_fn(|i| std::array::from_fn(|r| Block::new(&h[i].block(&c.plan, r, rates))))
}

pub(super) fn select<D: Mask>(
    pool: &[Candidate],
    h: &[History; 2],
    rates: NoiseModel,
    strategy: Strategy,
) -> ([usize; 3], Value) {
    // Every schedule gets a complete single-site audit.
    let cap = D::PAIR_LIMIT;
    let score = |ids: [usize; 3], s: [&Summary<D>; 3], cap: usize| {
        let cost = |i: usize| evaluate([&s[0][i][0], &s[1][i][1], &s[2][i][2]], cap, None);
        Score {
            ids,
            layers: ids.map(|id| pool[id].plan.layers),
            x: cost(0),
            z: cost(1),
        }
    };
    let mut fixed: Vec<_> = pool
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let summary = summarize::<D>(c, h, rates);
            score([i; 3], [&summary; 3], cap)
        })
        .collect();
    let input = fixed[0];
    fixed.sort_by_key(Score::key);
    let repeat = fixed[0];
    let mut chosen = repeat;
    let mut tried = fixed.len();
    let mut screened = 0;
    let mut ids = Vec::new();
    if strategy == Strategy::Joint && pool.len() > 1 {
        let size = repeat.x.signature_count.max(repeat.z.signature_count);
        let bound = match size {
            ..=120 => 8,
            121..=220 => 6,
            221..=380 => 5,
            _ => 4,
        };
        // Retain both the minimax leaders and strong individual-basis
        // rounds. A good first round can be a poor last round.
        for s in fixed.iter().take(bound - 2) {
            ids.push(s.ids[0]);
        }
        for x in [true, false] {
            let basis = |s: &Score| {
                let v = if x { s.x } else { s.z };
                (
                    v.single_failures,
                    quantize(v.single_mass),
                    quantize(v.pair_mass),
                    s.key(),
                )
            };
            if let Some(s) = fixed
                .iter()
                .filter(|s| !ids.contains(&s.ids[0]))
                .min_by_key(|s| basis(s))
            {
                ids.push(s.ids[0]);
            }
        }
        let blocks: Vec<_> = ids
            .iter()
            .map(|&id| summarize::<D>(&pool[id], h, rates))
            .collect();
        for (a, ra) in blocks.iter().enumerate() {
            for (b, rb) in blocks.iter().enumerate() {
                for (c, rc) in blocks.iter().enumerate() {
                    if a == b && b == c {
                        continue;
                    }
                    tried += 1;
                    let triple = [ids[a], ids[b], ids[c]];
                    // If a schedule already loses on the primary objective,
                    // evaluating fault pairs cannot promote it.
                    if repeat.x.single_failures + repeat.z.single_failures > 0 {
                        let single = score(triple, [ra, rb, rc], 0);
                        if single.key().0[..4] > chosen.key().0[..4] {
                            screened += 1;
                            continue;
                        }
                    }
                    let s = score(triple, [ra, rb, rc], cap);
                    if s.key() < chosen.key() {
                        chosen = s;
                    }
                }
            }
        }
    }
    let record = json!({
        "strategy":strategy, "selected":if chosen.joint(){"joint"}else{"repeat"},
        "objective":"single-fault safety, then worst-basis leading pair mass",
        "candidate_rounds":pool.len(), "shortlist":ids, "tested_triples":tried,
        "screened_on_singles":screened, "pair_input_limit":cap, "original":input,"best_repeat":repeat,"chosen":chosen,
        "single_fault_ok":chosen.x.single_failures==0 && chosen.z.single_failures==0,
    });
    (chosen.ids, record)
}

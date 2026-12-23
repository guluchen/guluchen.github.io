//! The Monte Carlo pass is separate from the deterministic schedule search.
//! Sample one mutually exclusive Pauli outcome per affected location.
use super::super::Sample;
use super::{
    decode::Decoder,
    history::{Event, Mask, Site},
};
use anyhow::{ensure, Result};
use serde_json::{json, Value};

struct Bucket<'a, D> {
    rate: f64,
    log_survival: f64,
    sites: Vec<&'a [Event<D>]>,
}

pub(super) fn sample<D: Mask>(
    sites: &[Site<D>],
    decoder: &mut Decoder<D>,
    opt: &Sample,
) -> Result<Value> {
    ensure!(opt.shots > 0, "Shots must be positive");
    ensure!(
        opt.boundary.as_deref().unwrap_or("decode") == "decode",
        "Joint scheduling uses final data readout"
    );
    ensure!(
        opt.agree.unwrap_or(2) == 2,
        "Agreement options do not apply to full-history decoding"
    );
    let mut buckets: Vec<Bucket<D>> = vec![];
    for site in sites {
        if site.rate == 0.0 {
            continue;
        }
        if let Some(b) = buckets.iter_mut().find(|b| b.rate == site.rate) {
            b.sites.push(&site.outcomes);
        } else {
            buckets.push(Bucket {
                rate: site.rate,
                log_survival: (-site.rate).ln_1p(),
                sites: vec![&site.outcomes],
            });
        }
    }
    let seed = opt.seed.unwrap_or(0);
    let mut rng = fastrand::Rng::with_seed(seed);
    let (mut logical, mut extended, mut fallback) = (0usize, 0usize, 0usize);
    for _ in 0..opt.shots {
        let mut net = Event::default();
        for b in &buckets {
            let mut i = 0;
            while i < b.sites.len() {
                let skip = ((-rng.f64()).ln_1p() / b.log_survival) as usize;
                if skip >= b.sites.len() - i {
                    break;
                }
                i += skip;
                let outcomes = b.sites[i];
                net = net.xor(&outcomes[rng.u64(..outcomes.len() as u64) as usize]);
                i += 1;
            }
        }
        let (prediction, peeled, miss) = decoder.predict(&net.d);
        logical += usize::from(prediction != net.logical);
        extended += usize::from(peeled);
        fallback += usize::from(miss);
    }
    Ok(
        json!({"shots":opt.shots,"seed":seed,"pass":opt.shots-logical,"logical":logical,
        "final":"decode","undecided":0,"rejected":0,"agree":null,
        "extended_lookups":extended,"identity_fallbacks":fallback}),
    )
}

// Detector-only decoding. The logical part of the sampled word is read
// solely by score(), after the decoder has returned a prediction.
import { high, indices } from "./readout.js?v=verify1";
import { buildLookup } from "./lut.js?v=wide1";

export const MAX_SHOTS = 100_000_000;

export function checkShots(shots) {
  if (!Number.isInteger(shots) || shots < 1 || shots > MAX_SHOTS)
    throw Error("Use a whole number of shots or trials from 1 to " + MAX_SHOTS.toLocaleString("en-US") + ".");
}

export const decoders = {
  bp:"BP + OSD-0",
  osd:"OSD-0 · channel priors",
  lut:"LUT · up to 2 events",
  "lut-bp":"LUT → BP + OSD-0",
};

// Order-zero ordered statistics decoding. Preserve the hard decision on
// the reliable information set, then solve the residual syndrome using the
// least reliable independent columns. A pivot carries its logical effect.
function basis(columns, reliability) {
  const pivot = [];
  for (const j of columns.map((_,i) => i).sort((a,b) => Math.abs(reliability[a])-Math.abs(reliability[b]))) {
    let { syndrome, logical } = columns[j];
    while (syndrome) {
      const pos = high(syndrome);
      const v = pivot[pos];
      if (v == null) { pivot[pos] = { syndrome, logical }; break; }
      syndrome ^= v.syndrome;
      logical ^= v.logical;
    }
  }
  return syndrome => {
    let logical = 0n;
    while (syndrome) {
      const v = pivot[high(syndrome)];
      if (v == null) throw Error("The sampled syndrome is outside the detector model.");
      syndrome ^= v.syndrome;
      logical ^= v.logical;
    }
    return logical;
  };
}

export function buildDecoder(model, method) {
  const predict = decoderWithStatus(model,method);
  return syndrome => predict(syndrome).mask;
}

// Track misses with the prediction so cached, repeated records are counted
// once per shot. A LUT hit predicting zero is final, even in the hybrid.
function decoderWithStatus(model,method) {
  if (!Object.hasOwn(decoders,method)) throw Error("Unknown decoder.");
  const hybrid = method === "lut-bp";
  const decode = hybrid || method === "lut" ? buildLookup(model.columns) : softDecoder(model,method);
  let fallback;
  return syndrome => {
    const mask=decode(syndrome);
    if (mask!==null || !hybrid) return {mask, missed:mask===null};
    fallback ??= softDecoder(model,"bp");
    return {mask:fallback(syndrome), missed:true};
  };
}

function softDecoder(model,method) {
  const columns = model.columns.filter(c => c.syndrome !== 0n);
  const prior = Float64Array.from(columns, c => Math.log1p(-c.p)-Math.log(c.p));
  if (method === "osd") return basis(columns, prior);
  const rows = Array.from({length:Number(model.shift)}, () => []);
  const vars = [];
  columns.forEach((col,j) => {
    for (const i of indices(col.syndrome)) rows[i].push(vars.push(j)-1);
  });
  const input = new Float64Array(vars.length), output = new Float64Array(vars.length);
  const soft = new Float64Array(columns.length);
  const checks = rows.map((edges,i) => ({edges, bit:1n << BigInt(i)})).filter(r => r.edges.length);
  return syndrome => {
    if (!syndrome) return 0n;
    for (let e = 0; e < vars.length; e++) input[e] = prior[vars[e]];
    let residual, predicted;
    for (let iter = 0; iter < 20; iter++) {
      soft.set(prior);
      for (const check of checks) {
        let min = 80, second = 80, smallest = -1;
        let sign = syndrome & check.bit ? -1 : 1;
        for (const e of check.edges) {
          const v = Math.abs(input[e]);
          if (v < min) { second = min; min = v; smallest = e; }
          else if (v < second) second = v;
          if (input[e] < 0) sign = -sign;
        }
        for (const e of check.edges) {
          output[e] = 0.75 * (input[e] < 0 ? -sign : sign) * (e === smallest ? second : min);
          soft[vars[e]] += output[e];
        }
      }
      residual = syndrome;
      predicted = 0n;
      for (let j = 0; j < columns.length; j++) if (soft[j] < 0) {
        residual ^= columns[j].syndrome;
        predicted ^= columns[j].logical;
      }
      if (!residual) return predicted;
      for (let e = 0; e < vars.length; e++) input[e] = soft[vars[e]] - output[e];
    }
    return predicted ^ basis(columns,soft)(residual);
  };
}

// A deterministic PRNG keeps paired decoder comparisons on the same shots.
export function random(seed) {
  return () => {
    let t = seed = (seed + 0x6D2B79F5) | 0;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const z95=1.959963984540054;

// At zero failures the Wilson upper endpoint is z²/(n+z²). Use a strict
// inequality because equality does not establish a rate below the guide.
export function zeroFailureSamples(rate) {
  if(!(rate>0 && rate<=1)) return null;
  const n=Math.floor(z95*z95*(1-rate)/rate)+1;
  return Number.isSafeInteger(n)?n:null;
}

export function wilson(failed,n) {
  if(!n) return null;
  const z = z95, p = failed/n;
  const mid = p + z*z/(2*n), delta = z*Math.sqrt((p*(1-p)+z*z/(4*n))/n);
  // Keep exact boundary counts exact in the report as well as on the plot.
  return [failed===0?0:Math.max(0,(mid-delta)/(1+z*z/n)), failed===n?1:Math.min(1,(mid+delta)/(1+z*z/n))];
}

// A shot is one attempted preparation. Reject only on the verifier
// readouts. The logical result is never consulted by this decision.
export function acceptance(attempts,accepted) {
  return {attempts,accepted,rejected:attempts-accepted,rate:accepted/attempts,
    interval:wilson(accepted,attempts),attempts_per_accept:accepted?attempts/accepted:null};
}

export function score(model, {decoder, shots, seed}, progress = () => {}) {
  checkShots(shots);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error("Invalid seed.");
  const rng = random(seed), decode = decoderWithStatus(model,decoder);
  const cache = new Map(), wide=model.shift>64n;
  let failures = 0, misses = 0, missFailures = 0, accepted=0;
  const select=model.postselect??0n;
  if((select&model.mask)!==select) throw Error("Postselection must use detector bits only.");
  let rescued = 0, added = 0;
  const chunk = 8192;
  for (let start = 0; start < shots; start += chunk) {
    const size = Math.min(shots-start,chunk);
    const samples = Array(size).fill(0n);
    // Geometric gaps avoid visiting every fault column on every shot.
    for (const {bits,p} of model.columns) {
      const log = Math.log1p(-p);
      for (let i = -1; ; ) {
        i += 1 + Math.floor(Math.log1p(-rng()) / log);
        if (i >= size) break;
        samples[i] ^= bits;
      }
    }
    for (let j = 0; j < size; j++) {
      const syn = samples[j] & model.mask;
      if(select && (syn&select)) continue;
      accepted++;
      // Include high detector bits in the cache key even on engines that
      // hash only the lowest word of a BigInt. Zero needs no allocation.
      const key=wide && syn!==0n ? syn.toString(16) : syn;
      let prediction=cache.get(key);
      if (!prediction) {
        if (cache.size > 50000) cache.clear();
        prediction=decode(syn);
        cache.set(key,prediction);
      }
      const {mask,missed} = prediction;
      const actual = samples[j] >> model.shift;
      const failed = (mask ?? 0n) !== actual;
      if (failed) failures++;
      if (missed) {
        misses++;
        if (failed) missFailures++;
        // Compare with the uncorrected prediction only after decoding.
        if (!failed && actual!==0n) rescued++;
        if (failed && actual===0n) added++;
      }
      if ((j & 255) === 255) progress(start+j+1);
    }
    progress(start+size);
  }
  const result = { shots, seed, failures, rate:accepted?failures/accepted:null, interval:wilson(failures,accepted),
    columns:model.columns.length, detectors:Number(model.shift) };
  if(select) result.postselection=acceptance(shots,accepted);
  const hybrid = decoder==="lut-bp";
  if (decoder==="lut" || hybrid) {
    result.lut = {max_events:2, miss_policy:hybrid ? "bp_osd0" : "identity",
      hits:accepted-misses, misses, miss_failures:missFailures};
    if (hybrid) Object.assign(result.lut, {rescued, added_failures:added,
      lut_only_failures:failures+rescued-added});
  }
  return result;
}

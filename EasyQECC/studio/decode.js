// Detector-only decoding. The logical part of the sampled word is read
// solely by score(), after the decoder has returned a prediction.
import { high, indices } from "./readout.js";
import { buildLookup } from "./lut.js";

export const decoders = {
  bp:"BP + OSD-0",
  osd:"OSD-0 · channel priors",
  lut:"LUT · up to 2 events",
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
  if (!Object.hasOwn(decoders,method)) throw Error("Unknown decoder.");
  if (method === "lut") return buildLookup(model.columns);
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

export function wilson(failed,n) {
  const z = 1.959963984540054, p = failed/n;
  const mid = p + z*z/(2*n), delta = z*Math.sqrt((p*(1-p)+z*z/(4*n))/n);
  return [Math.max(0,(mid-delta)/(1+z*z/n)), Math.min(1,(mid+delta)/(1+z*z/n))];
}

export function score(model, {decoder, shots, seed}, progress = () => {}) {
  if (!Number.isInteger(shots) || shots < 1 || shots > 1000000 ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error("Invalid shots or seed.");
  const rng = random(seed), decode = buildDecoder(model, decoder);
  const cache = new Map();
  let failures = 0, misses = 0, missFailures = 0;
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
      if (!cache.has(syn)) {
        if (cache.size > 50000) cache.clear();
        cache.set(syn, decode(syn));
      }
      const predicted = cache.get(syn);
      // A missed lookup applies the identity frame. Keep the shot in LER.
      const failed = (predicted ?? 0n) !== (samples[j] >> model.shift);
      if (failed) failures++;
      if (predicted === null) {
        misses++;
        if (failed) missFailures++;
      }
      if ((j & 255) === 255) progress(start+j+1);
    }
    progress(start+size);
  }
  return { shots, seed, failures, rate:failures/shots, interval:wilson(failures,shots),
    columns:model.columns.length, detectors:Number(model.shift),
    ...(decoder==="lut" && {lut:{max_events:2,miss_policy:"identity",hits:shots-misses,
      misses,miss_failures:missFailures}}) };
}

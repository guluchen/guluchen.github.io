import { defaults } from "../memory-noise.js?v=20261223-placement1";
import { score } from "./decode.js?v=lutbp1";
import { errorModel, memory, stimText } from "./memory.js";
import { runFlagCycle } from "./flag-bridge.js";

export function validateRates(input) {
  const noise = {};
  for (const key of Object.keys(defaults)) {
    const p = input[key];
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 0.5) {
      throw Error("Set each physical error probability between 0 and 0.5.");
    }
    noise[key] = p;
  }
  return noise;
}

// Rate presets change only the physical probabilities. They never choose a
// protocol, boundary, decoder, or another placement.
export function physicalRates(model,p,split) {
  if (model==="split") return validateRates(split);
  const active = model==="ideal" ? 0 : p;
  const noise=Object.fromEntries(Object.keys(defaults).map(key=>[key,active]));
  if (model==="tree") noise.idle=p/5;
  else if (model==="active") noise.idle=0;
  else if (model==="scaled") noise.single_qubit=noise.reset=noise.idle=p/10;
  else if (!["ideal","uniform"].includes(model)) throw Error("Unknown noise model.");
  return validateRates(noise);
}

export function runMemory(p, plan, setting, progress) {
  const { decoder, shots, seed } = setting;
  const noise = validateRates(setting.noise);
  if (plan.id === "flag-bridge") {
    const cycle = runFlagCycle(p,plan,{shots,seed,noise},progress);
    return {noise,decoder:"flag",shots,seed,runs:[cycle],adaptive:true};
  }
  const runs = plan.probes.axes.map((axes,i) => {
    const experiment = memory(p,plan,axes,noise);
    const model = errorModel(experiment);
    const run = score(model, { decoder, shots, seed:(seed+i) >>> 0 }, done => progress?.(i,done));
    return { ...run, axes, locations:experiment.locations, ticks:experiment.ticks };
  });
  return { noise, decoder, shots, seed, runs };
}

export async function fingerprint(text) {
  if (!globalThis.crypto?.subtle) throw Error("Use HTTPS or localhost for circuit fingerprints.");
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2,"0")).join("");
}

export async function circuitFiles(p, plan, noise) {
  const rates = validateRates(noise);
  return Promise.all(plan.probes.axes.map(async (axes,i) => {
    const experiment = memory(p,plan,axes,rates);
    const stim = stimText(experiment);
    return { axis:i ? "B" : "A", axes, stim, stim_sha256:await fingerprint(stim),
      detectors:experiment.detectors.length, observables:experiment.obs.length };
  }));
}

// Results are external measurements. Match the complete circuit including
// preparation, frame controls, noise, detectors and final observables.
export function acceptDistance(record, files) {
  const file = files.find(f => f.stim_sha256 === record?.stim_sha256);
  if (!file || record.axis != null && record.axis !== file.axis ||
      record.axes != null && record.axes !== file.axes ||
      record.detectors != null && record.detectors !== file.detectors ||
      record.observables != null && record.observables !== file.observables) {
    throw Error("This result does not match either current Stim file. Check the circuit, noise and basis.");
  }
  if (record.error || record.timed_out || record.status != null && !["exact","lower_bound","upper_bound"].includes(record.status)
      || !Number.isSafeInteger(record.distance) || record.distance < 1) {
    throw Error("Supply a completed distance result or an explicit positive bound.");
  }
  return { axis:file.axis, stim_sha256:file.stim_sha256, status:record.status || "reported",
    distance:record.distance, tool:typeof record.tool === "string" ? record.tool.slice(0,140) : "Imported result" };
}

import { validateRates } from "./noise.js?v=timing1";
export { physicalRates, validateRates } from "./noise.js?v=timing1";
import { score } from "./decode.js?v=lutbp1";
import { errorModel, memory, stimText } from "./memory.js?v=timing1";
import { runFlagCycle } from "./flag-bridge.js?v=timing1";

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
    return { ...run, axes, locations:experiment.locations, ticks:experiment.ticks,
      ...(noise.model ? {timing:experiment.timing} : {}) };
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
      detectors:experiment.detectors.length, observables:experiment.obs.length,
      ...(rates.model ? {timing:experiment.timing} : {}) };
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

// Apply the same defaults to the encoder, distance and sampling CLIs.
import { json } from "./cli-plan.mjs";
import { defaultCustom, physicalRates, validateRates } from "./noise.js";
import { isDevice } from "./device-noise.js";

const noiseFrom=obj=>obj.report?.noise ?? obj.analysisNoise ?? obj.noise;
export function noiseSettings(opts,record) {
  if (opts.noise!=null) {
    if (opts.model!=null || opts.p!=null) throw Error("--noise cannot be combined with --model or --p.");
    const cfg=json(opts.noise);
    return validateRates(noiseFrom(cfg) ?? cfg);
  }
  const saved=noiseFrom(record);
  if (opts.model==null && opts.p==null && saved) return validateRates(saved);
  const model=opts.model ?? saved?.model ?? (saved ? "custom" : "sd6");
  if (opts.p!=null && (!["sd6","si1000"].includes(model) || !opts.p.trim()))
    throw Error("--p needs a probability and a model of sd6 or si1000.");
  if (model==="custom") return defaultCustom();
  if (isDevice(model)) return physicalRates(model);
  return physicalRates(model,Number(opts.p ?? .001));
}

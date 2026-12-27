// Repeat a locally saved Studio circuit with the same analysis code as the UI.
// Input is a trusted Circuit JSON, project with a plan, or downloaded report.
// We check the hardware and schedule, derive readouts again and drop old results.
import { preparePlan, json } from "./cli-plan.mjs";
import { parseArgs } from "node:util";
import { runMemory } from "./analysis.js";
import { decoders } from "./decode.js";
import { defaultCustom, physicalRates, validateRates } from "./noise.js";
import { chooseReadout } from "./readout.js";

const usage = [
  "node analyze.mjs circuit.json [--model sd6|si1000|custom|noiseless] [--p 0.001]",
  "  [--align] [--noise settings.json] [--shots 10000] [--seed 0] [--decoder bp|osd|lut|lut-bp]",
  "Use --align to group resets and readouts before sampling the saved plan.",
  "Use --noise instead of --model and --p to read a noise object or saved report.",
  "Without overrides, reuse saved settings or SD6 at p = 0.001. Write a fresh report to stdout.",
].join("\n");
const noiseFrom=obj=>obj.report?.noise ?? obj.analysisNoise ?? obj.noise;
function noiseSettings(opts,record) {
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
  return physicalRates(model,Number(opts.p ?? .001));
}
async function run() {
  const string={type:"string"};
  const {values:opts,positionals}=parseArgs({allowPositionals:true,options:{
    help:{type:"boolean"},align:{type:"boolean"},model:string,p:string,noise:string,shots:string,seed:string,decoder:string,
  }});
  if(opts.help) return console.log(usage);
  if(positionals.length!==1) throw Error(usage);
  const record=json(positionals[0]);
  const prior=record.report;
  const circuit=await preparePlan(record,{requireSaved:true,align:opts.align});
  const {point:p,plan}=circuit;
  const noise=noiseSettings(opts,record);
  const shots=Number(opts.shots ?? prior?.shots ?? 10000), seed=Number(opts.seed ?? prior?.seed ?? 0);
  if(!Number.isInteger(shots) || shots<1 || shots>1000000 || !Number.isInteger(seed) || seed<0 ||
      seed>4294967294 || opts.seed?.trim()==="") throw Error("Invalid shots or seed.");
  const adaptive=plan.id==="flag-bridge";
  const decoder=opts.decoder ?? prior?.decoder ?? (adaptive ? "flag" : "bp");
  if(adaptive ? decoder!=="flag" : !Object.hasOwn(decoders,decoder))
    throw Error(adaptive ? "Flag-Bridge uses its adaptive LUT." : "Unknown fixed-circuit decoder.");
  const probes=adaptive ? null : chooseReadout(p);
  const report=runMemory(p,{...plan,probes},{decoder,noise,shots,seed});
  console.log(JSON.stringify({...circuit,probes,
    history:[],distances:{},report},null,2));
}
run().catch(e=>{console.error(e.message); process.exitCode=1;});

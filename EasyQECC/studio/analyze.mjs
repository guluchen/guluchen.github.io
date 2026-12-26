// Repeat a locally saved Studio circuit with the same analysis code as the UI.
// Input is a trusted Circuit JSON, project with a plan, or downloaded report.
// We check the hardware and schedule, derive readouts again and drop old results.
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { runMemory } from "./analysis.js";
import { decoders } from "./decode.js";
import { defaultCustom, physicalRates, validateRates } from "./noise.js";
import { graphInfo } from "./pcm.js";
import { verifyPlan } from "./planner.js";
import { importPlacement } from "./project.js";
import { chooseReadout } from "./readout.js";

const usage = [
  "node analyze.mjs circuit.json [--model sd6|si1000|custom|noiseless] [--p 0.001]",
  "  [--noise settings.json] [--shots 10000] [--seed 0] [--decoder bp|osd|lut|lut-bp]",
  "Use --noise instead of --model and --p to read a noise object or saved report.",
  "Without overrides, reuse saved settings or SD6 at p = 0.001. Write a fresh report to stdout.",
].join("\n");
const local=f=>new URL(f,import.meta.url);
const json=f=>JSON.parse(readFileSync(f,"utf8"));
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
    help:{type:"boolean"},model:string,p:string,noise:string,shots:string,seed:string,decoder:string,
  }});
  if(opts.help) return console.log(usage);
  if(positionals.length!==1) throw Error(usage);
  const record=json(positionals[0]);
  const {hardware,point,request,pcmMethod,plan,report:prior}=record;
  const rounds={basic:3,boris:3,routed:3,geher:1,"flag-bridge":2};
  if(record.schema!=="EasyQECC-project-v1" || !point || record.witnesses || !Object.hasOwn(rounds,plan?.id)
      || plan.rounds?.length!==rounds[plan.id]) throw Error("Use a Studio export with a planned extraction circuit.");
  const noise=noiseSettings(opts,record);
  const shots=Number(opts.shots ?? prior?.shots ?? 10000), seed=Number(opts.seed ?? prior?.seed ?? 0);
  if(!Number.isInteger(shots) || shots<1 || shots>1000000 || !Number.isInteger(seed) || seed<0 ||
      seed>4294967294 || opts.seed?.trim()==="") throw Error("Invalid shots or seed.");
  const adaptive=plan.id==="flag-bridge";
  const decoder=opts.decoder ?? prior?.decoder ?? (adaptive ? "flag" : "bp");
  if(adaptive ? decoder!=="flag" : !Object.hasOwn(decoders,decoder))
    throw Error(adaptive ? "Flag-Bridge uses its adaptive LUT." : "Unknown fixed-circuit decoder.");
  const pkg=existsSync(local("./pkg/easyqecc_wasm.js"))?"./pkg/":"../pkg/";
  const {initSync,parseGraphEl}=await import(local(pkg+"easyqecc_wasm.js"));
  initSync({module:readFileSync(local(pkg+"easyqecc_wasm_bg.wasm"))});
  const {hw,list:[{p}]}=await importPlacement(record,json(local("./graphs.json")),
    (id,el)=>graphInfo(JSON.parse(parseGraphEl(id,el)),el));
  plan.stats=verifyPlan(hw,p,plan);
  if(adaptive && JSON.stringify(plan.rounds[0])!==JSON.stringify(plan.rounds[1]))
    throw Error("Flag-Bridge requires matching sweeps.");
  const probes=adaptive ? null : chooseReadout(p);
  const report=runMemory(p,{...plan,probes},{decoder,noise,shots,seed});
  console.log(JSON.stringify({schema:record.schema,hardware,request,pcmMethod,point:p,plan,probes,
    history:[],distances:{},report},null,2));
}
run().catch(e=>{console.error(e.message); process.exitCode=1;});

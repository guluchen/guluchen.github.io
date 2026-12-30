// Repeat a locally saved Studio circuit with the same analysis code as the UI.
// Input is a trusted Circuit JSON, project with a plan, or downloaded report.
// We check the hardware and schedule, derive readouts again and drop old results.
import { preparePlan, json } from "./cli-plan.mjs";
import { parseArgs } from "node:util";
import { DATA_EXIT } from "./adaptive-io.js";
import { savedPreparation } from "./project.js";
import { runMemory } from "./analysis.js";
import { checkShots, decoders, MAX_SHOTS } from "./decode.js";
import { noiseSettings } from "./cli-noise.mjs";
import { bit, chooseReadout, readout } from "./readout.js";
import { pairMemories } from "./memory-bases.js";
import { atProbability, curveData, sweepValues } from "./ler-curve.js";

const usage = [
  "node analyze.mjs circuit.json [--model sd6|si1000|custom|noiseless|garnet-20261230|emerald-20261230|cepheus-20261230|cepheus-202604] [--p 0.001]",
  "  [--align] [--noise settings.json] [--shots 10000] [--seed 0] [--decoder bp|osd|lut|lut-bp]",
  "  [--preparation product|ideal|projected|hardware|verified-once|verified]",
  "  [--sweep 3|5|9|near] varies p in SD6 or SI1000 and saves the measured points with the report at p.",
  "  Use near for nine values spaced by 1% of the selected p.",
  `  --shots accepts integers from 1 to ${MAX_SHOTS} per memory and p value, or total trials for legacy ideal recovery.`,
  "Verified inputs attempt one or two logical checks per observable. Shots count attempts, LER uses accepted runs.",
  "Use --align to group resets and readouts before sampling the saved plan.",
  "Use --noise instead of --model and --p to read a noise object or saved report.",
  "Without overrides, reuse saved settings or SD6 at p = 0.001. Write a fresh report to stdout.",
].join("\n");
async function run() {
  const string={type:"string"};
  const {values:opts,positionals}=parseArgs({allowPositionals:true,options:{
    help:{type:"boolean"},align:{type:"boolean"},model:string,p:string,noise:string,shots:string,seed:string,decoder:string,preparation:string,sweep:string,
  }});
  if(opts.help) return console.log(usage);
  if(positionals.length!==1) throw Error(usage);
  const record=json(positionals[0]);
  const prior=record.report;
  const {hw,...circuit}=await preparePlan(record,{requireSaved:true,align:opts.align,withHardware:true});
  const {point:p,plan}=circuit;
  const noise=noiseSettings(opts,record);
  const shots=Number(opts.shots ?? prior?.shots ?? 10000), seed=Number(opts.seed ?? prior?.seed ?? 0);
  checkShots(shots);
  if(!Number.isInteger(seed) || seed<0 || seed>4294967294 || opts.seed?.trim()==="") throw Error("Invalid seed.");
  const adaptive=plan.id==="flag-bridge";
  const decoder=opts.decoder ?? prior?.decoder ?? (adaptive ? "flag" : "bp");
  if(adaptive ? decoder!=="flag" : !Object.hasOwn(decoders,decoder))
    throw Error(adaptive ? "Flag-Bridge uses its adaptive LUT." : "Unknown fixed-circuit decoder.");
  const legacy=adaptive && plan.exit!==DATA_EXIT;
  const probes=legacy ? null : chooseReadout(p);
  const preparation=opts.preparation ?? savedPreparation(record);
  const settings={decoder,noise,shots,seed,preparation};
  const sample=s=>runMemory(p,{...plan,probes,hw},s);
  if(opts.sweep!=null) {
    const rows=new Map();
    for(const value of sweepValues(noise,opts.sweep==="near" ? opts.sweep : Number(opts.sweep))) {
      const s=atProbability(settings,value);
      rows.set(value,{settings:s,report:sample(s)});
    }
    const memories=legacy?null:pairMemories(probes.axes.map((axes,i)=>({
      axis:i?"B":"A",axes,logicals:readout(p,axes).logicals.map(m=>
        [...axes].map((a,j)=>m&bit(j)?a:"I").join("")),
    })));
    console.log(JSON.stringify({...circuit,probes,history:[...rows.values()],distances:{},
      report:rows.get(noise.p).report,sweepGrid:opts.sweep,curve:curveData(rows,memories,plan)},null,2));
    return;
  }
  const report=sample(settings);
  console.log(JSON.stringify({...circuit,probes,
    history:[],distances:{},report},null,2));
}
run().catch(e=>{console.error(e.message); process.exitCode=1;});

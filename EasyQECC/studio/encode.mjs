// Step 2. Compile the two logical inputs. Noisy projection alone needs a
// fixed extraction round, supplied by a saved plan or a schedule preview.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { preparePlan, json } from "./cli-plan.mjs";
import { noiseSettings } from "./cli-noise.mjs";
import { circuitFiles, encodingStim, prepareInputs } from "./analysis.js";
import { savedPreparation } from "./project.js";

const usage=[
  "node encode.mjs placement.json [--solution 1] [--model sd6|si1000|custom|noiseless] [--p 0.001]",
  "  [--preparation product|ideal|projected|hardware|verified-once|verified] [--geher]",
  "  [--noise settings.json] [--preview] [--export-dir DIR] > encoding.json",
  "New placements default to hardware. Saved inputs retain their method unless overridden.",
  "Feed encoding.json to schedule.mjs. --geher selects the",
  "paper CZ boundary for Custom or Noiseless before the Gehér extraction schedule.",
  "Verified inputs check known +1 logical values once or twice and accept all-zero",
  "verifier readouts. Estimates are per attempt.",
  "Projected uses the saved first round. With a placement, --preview or --export-dir",
  "builds a provisional round. Without either option the round is deferred to scheduling.",
  "noiseless lists the signed stabilizer and raw logical expectations for each compiled input.",
  "input_state estimates the state before correction, conditioned on acceptance.",
  "This diagnostic is null above 18 combined verification, check and logical bits.",
  "--export-dir writes A.encoding.stim and B.encoding.stim for compiled inputs.",
  "These prefixes have no terminal logical readout. Use distance.mjs on the planned circuit."
].join("\n");

async function run() {
  const str={type:"string"};
  const {values:o,positionals}=parseArgs({allowPositionals:true,options:{
    help:{type:"boolean"},model:str,p:str,noise:str,"export-dir":str,
    solution:str,preparation:str,geher:{type:"boolean"},preview:{type:"boolean"},
  }});
  if(o.help) return console.log(usage);
  if(positionals.length!==1) throw Error(usage);
  const record=json(positionals[0]);
  const preparation=o.preparation??savedPreparation(record)??"hardware";
  if(o.preview && preparation!=="projected") throw Error("--preview applies to projected preparation only.");
  const saved=record.plan && o.solution==null && !o.geher;
  const preview=!saved && preparation==="projected" && (o.preview || o["export-dir"] || record.projectionSchedule);
  const choice=preview?(o.geher?{protocol:"geher"}:record.projectionSchedule):null;
  const {point,plan,hw,hardware,request,pcmMethod}=await preparePlan(record,
    {protocol:choice?.protocol,strategy:choice?.strategy,align:choice?.align,
      withHardware:true,placementOnly:!saved && !preview,solution:o.solution});
  if(plan?.id==="flag-bridge") throw Error("Adaptive Flag-Bridge uses its own ideal input and exit.");
  const noise=noiseSettings(o,record);
  const boundary=plan??{id:o.geher?"geher":record.inputBoundary??"routed"};
  const inputs=await prepareInputs(point,hw,noise,preparation,boundary);
  const {encoders,probes}=inputs;
  if(plan && encoders[0].encoding) {
    const files=await circuitFiles(point,{...plan,hw,probes},noise,preparation);
    files.forEach((file,i)=>{
      if(encodingStim(file)!==encoders[i].stim) throw Error("The planned preparation prefix changed.");
      encoders[i].memory_sha256=file.stim_sha256;
    });
  }
  if(o["export-dir"]) {
    if(encoders.some(e=>e.deferred)) throw Error("A first extraction round is required to export projection.");
    mkdirSync(o["export-dir"],{recursive:true});
    for(const f of encoders) writeFileSync(join(o["export-dir"],f.axis+".encoding.stim"),f.stim);
  }
  console.log(JSON.stringify({schema:"EasyQECC-encoding-v1",hardware,request,pcmMethod,point,
    analysisPreparation:preparation,analysisNoise:noise,...inputs,
    vertices:hw.ids,data:point.data,pcm:point.pcm},null,2));
}
run().catch(e=>{console.error(e.message||String(e));process.exitCode=1;});

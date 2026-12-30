// Local CLI for exactly the same WASM module as Studio. Node 22.12+.
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {parseArgs} from "node:util";
import {preparePlan,json} from "./cli-plan.mjs";
import {chooseReadout,pauliWord,rank} from "./readout.js";
import {noiseSettings} from "./cli-noise.mjs";
import {circuitFiles,hasFaults,encodingStim} from "./analysis.js";
import {build,codeDistance,circuitDistance,loadDistance} from "./distance.js";
import {savedPreparation} from "./project.js";
import {adaptiveExperiments,adaptiveReport} from "./adaptive-distance.js";
import {solverStim} from "./cc-stim.js";
import {bellProbe} from "./encoding.js";
import {routedInput} from "./verification.js";

const usage="node distance.mjs circuit.json [--code-only] [--preparation product|ideal|projected|hardware|verified-once|verified]\n"+
  "  [--model sd6|si1000|custom|noiseless|garnet-20261230|emerald-20261230|cepheus-20261230|cepheus-202604] [--p 0.001] [--noise settings.json] [--limit 600] [--export-dir DIR]\n"+
  "  Adaptive Flag-Bridge returns silent circuit distance and minimum LUT failure weight.\n"+
  "node distance.mjs code.pcm   # One Pauli string per row, code distance only.";
function readCode(path) {
  const pcm=readFileSync(path,"utf8").split(/\r?\n/).map(s=>s.split("#")[0].trim().toUpperCase()).filter(Boolean);
  if(!pcm.length || pcm.some(s=>s.length!==pcm[0].length || /[^IXYZ]/.test(s))) throw Error("Invalid PCM.");
  const n=pcm[0].length;
  return {pcm,n,k:n-rank(pcm.map(pauliWord))};
}
async function run() {
  const str={type:"string"},bool={type:"boolean"};
  const {values:o,positionals}=parseArgs({allowPositionals:true,options:{
    help:bool,"code-only":bool,model:str,p:str,noise:str,limit:str,preparation:str,"export-dir":str,
  }});
  if(o.help) return console.log(usage);
  if(positionals.length!==1) throw Error(usage);
  const file=positionals[0],raw=file.endsWith(".pcm"), record=raw?{}:json(file);
  const p=raw?readCode(file):record.point??record;
  if(!p.pcm) throw Error("Supply a Studio project, report, or Pauli .pcm file.");
  const options={limitMs:Number(o.limit??600)*1000};
  const dest=o["export-dir"];
  if(dest) mkdirSync(dest,{recursive:true});
  await loadDistance(readFileSync(new URL("./cc/distqldpc2_bg.wasm",import.meta.url)));
  const code=codeDistance(p,options);
  const out={schema:"EasyQECC-distance-v1",version:build,n:p.n,k:p.k,pcm:p.pcm,code,circuits:[]};
  if(dest && code.method==="data_only_bell") writeFileSync(join(dest,"code-data-only.stim"),bellProbe(p).stim);
  if(!raw && !o["code-only"] && record.plan?.id==="flag-bridge" && code.status!=="exact") {
    out.skipped="Flag-Bridge requires a confirmed code distance of three.";
  } else if(!raw && !o["code-only"]) {
    const {point,plan,hw}=await preparePlan(record,{requireSaved:true,withHardware:true,codeProof:code});
    if(plan.id==="flag-bridge") {
      const prep=o.preparation??savedPreparation(record);
      const experiments=await adaptiveExperiments(point,plan,noiseSettings(o,record),hw,prep);
      Object.assign(out,await adaptiveReport(experiments,options));
      if(dest) {
        for(const {file:f,io} of experiments) {
          if(io) {
            writeFileSync(join(dest,f.axis+".no-trigger.stim"),f.stim);
            if(f.encoding) writeFileSync(join(dest,f.axis+".encoding.stim"),encodingStim(f));
          }
          if(!out.skipped) writeFileSync(join(dest,(io?f.axis+".":"")+"no-trigger.cc.stim"),solverStim(f.stim));
        }
        writeFileSync(join(dest,"adaptive.json"),JSON.stringify(out,null,2)+"\n");
      }
    }
    else {
      const noise=noiseSettings(o,record);
      const prep=o.preparation??record.report?.preparation??record.analysisPreparation??"product";
      const inputs=await circuitFiles(point,{...plan,hw,probes:chooseReadout(point)},noise,prep);
      out.noise=noise;
      out.preparation=prep;
      if(routedInput(prep) || prep==="projected") out.encoders=inputs.map(({axis,encoding})=>({axis,...encoding}));
      for(const input of inputs) {
        if(dest) {
          writeFileSync(join(dest,input.axis+".stim"),input.stim);
          writeFileSync(join(dest,input.axis+".cc.stim"),solverStim(input.stim));
          if(input.encoding) writeFileSync(join(dest,input.axis+".encoding.stim"),encodingStim(input));
        }
        if(!hasFaults(input.stim)) {
          out.skipped="No positive noise locations. Circuit distance not evaluated.";
          continue;
        }
        out.circuits.push(await circuitDistance(input,options));
      }
    }
  }
  console.log(JSON.stringify(out,null,2));
}
run().catch(e=>{console.error(e.message||String(e));process.exitCode=1;});

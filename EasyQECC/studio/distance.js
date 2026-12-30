// This module is loaded in a disposable worker or by distance.mjs.
import init,{ConnectedCluster} from "./cc/distqldpc2.js";
import {bellProbe,cssMatrices,verifyCodeWord} from "./encoding.js";
import {solverStim,faultLocations} from "./cc-stim.js";
import {fingerprint} from "./analysis.js?v=device1";

export const build="1984b74e6899ef722bfc06238e66b42207507143";
export const loadDistance=bytes=>init({module_or_path:bytes ?? new URL("./cc/distqldpc2_bg.wasm?v=1984b74",import.meta.url)});
const tool="DistQLDPC2 "+build.slice(0,7);
function run(factory,{limitMs=600000,progress}={}) {
  if(!Number.isFinite(limitMs) || limitMs<0 || limitMs>600000) throw Error("Invalid CC time budget.");
  const start=performance.now(), cc=factory();
  try {
    let next=start, done=false;
    while(!done && performance.now()-start<limitMs) {
      done=cc.advance(512);
      const now=performance.now();
      if(!done && now>=next) {
        progress?.(JSON.parse(cc.snapshot()));
        next=now+300;
      }
    }
    const result=JSON.parse(cc.snapshot());
    result.elapsed_ms=performance.now()-start;
    result.tool=tool+" · "+(result.profile==="css"?"CSS CC":"full");
    result.version=build;
    if(!done || result.elapsed_ms>limitMs) {
      delete result.distance;
      result.status="bounded";
      result.timed_out=true;
    }
    return result;
  } finally {cc.free();}
}

export function codeDistance(p,options) {
  const matrices=cssMatrices(p);
  const probe=matrices?null:bellProbe(p);
  const result=run(()=>matrices ?
    ConnectedCluster.css(p.n,p.k,JSON.stringify(matrices)) : ConnectedCluster.circuit(probe.stim),options);
  result.kind="code";
  result.method=matrices?"css":"data_only_bell";
  if(result.status==="no_logical_fault") throw Error("Data-only probe found no logical operator.");
  if(result.upper_bound!=null) {
    const word=Array(p.n).fill("I");
    if(matrices) {
      const {pauli,support}=result.witness;
      for(const q of support) word[q]=pauli;
    } else {
      for(const id of result.faults) {
        const q=Math.floor(id/16)-probe.firstFault;
        if(q<0 || q>=p.n || id%16<1 || id%16>3) throw Error("Invalid data-only fault location.");
        word[q]="IXZY"[id%16];
      }
    }
    result.pauli=word.join("");
    verifyCodeWord(p,result.pauli,result.upper_bound);
  }
  return result;
}

export async function circuitDistance(file,options) {
  const {axis,axes,stim,stim_sha256,detectors,observables}=file;
  if(await fingerprint(stim)!==stim_sha256) throw Error("The Stim fingerprint is stale.");
  const text=solverStim(stim);
  const result=run(()=>ConnectedCluster.circuit(text),options);
  if(detectors!==result.detectors || observables!==result.observables)
    throw Error("The solver changed the number of detectors or logical outputs.");
  const locations=faultLocations(text,result.faults);
  if(file.encoding) for(const loc of locations)
    loc.phase=loc.tick>=file.encoding.timing.layers?"memory":
      loc.tick>=file.encoding.verification?.first_layer?"verification":"encoding";
  return {...result,kind:"circuit",axis,axes,stim_sha256,solver_sha256:await fingerprint(text),locations,
    ...(file.encoding?{encoding:file.encoding}:{})};
}

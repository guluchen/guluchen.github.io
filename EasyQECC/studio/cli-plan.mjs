// Load the same graph and verified PCM as Studio. The web distribution
// keeps the layout WASM under studio/pkg, the source checkout one level up.
import { existsSync, readFileSync } from "node:fs";
import { graphInfo } from "./pcm.js";
import { importPlacement } from "./project.js";
import { makePlan, protocols, finalizePlan } from "./planner.js";
const local=file=>new URL(file,import.meta.url);
export const json=file=>JSON.parse(readFileSync(file,"utf8"));

async function nativeSchedule(input) {
  const {initSync,boris_protocol}=await import("../pkg/boris/boris.js");
  initSync({module:readFileSync(local("../pkg/boris/boris_bg.wasm"))});
  return JSON.parse(boris_protocol(JSON.stringify(input)));
}

export async function preparePlan(record,{protocol,strategy,solution,align=false,requireSaved=false,withHardware=false,placementOnly=false,codeProof}={}) {
  const saved=record.plan && !protocol && !strategy && solution==null;
  if(requireSaved && !saved) throw Error("Use a Studio export with a planned extraction circuit.");
  const pkg=existsSync(local("./pkg/easyqecc_wasm.js"))?"./pkg/":"../pkg/";
  const {initSync,parseGraphEl,runSolve}=await import(local(pkg+"easyqecc_wasm.js"));
  initSync({module:readFileSync(local(pkg+"easyqecc_wasm_bg.wasm"))});
  const {hw,list}=await importPlacement(record,json(local("./graphs.json")),
    (id,el)=>graphInfo(JSON.parse(parseGraphEl(id,el)),el));
  const index=Number(solution??1);
  if(!Number.isInteger(index) || index<1 || index>list.length) throw Error("Choose a placement from 1 to "+list.length+".");
  const candidate=list[index-1],{p,pcmMethod}=candidate;
  const hardware=record.hardware??{id:hw.graph.id,el:hw.el,vertices:hw.ids};
  if(placementOnly) return {hardware,request:record.request,pcmMethod,point:p,hw};
  // A placement may omit d, and an imported d is not a certificate. Apply
  // the same exact eligibility check as the UI, before building the LUT.
  if((saved?record.plan.id:protocol)==="flag-bridge") {
    if(!codeProof) {
      const {loadDistance,codeDistance}=await import("./distance.js");
      await loadDistance(readFileSync(local("./cc/distqldpc2_bg.wasm")));
      codeProof=codeDistance(p,{limitMs:600000});
    }
    if(codeProof.status!=="exact" || codeProof.distance!==3)
      throw Error("Adaptive Flag-Bridge requires a confirmed code distance of three.");
    p.d=codeProof.distance; p.t=1; p.score=p.k/p.n; p.distance_check="distqldpc2";
  }
  let plan;
  if(saved) {
    const rounds={basic:3,boris:3,routed:3,geher:1,"flag-bridge":2};
    const src=record.plan;
    if(src.inputBoundary!=null && !["routed","geher"].includes(src.inputBoundary)) throw Error("Unknown input gate set.");
    if(record.schema!=="EasyQECC-project-v1" || !record.point || record.witnesses || !Object.hasOwn(rounds,src.id)
        || src.rounds?.length!==rounds[src.id]) throw Error("Use a Studio export with a planned extraction circuit.");
    plan=finalizePlan(hw,p,src,align);
  } else {
    const options=protocols(candidate);
    const chosen=protocol==null?options[0]:options.find(o=>o.id===protocol);
    if(!chosen || chosen.disabled) throw Error(chosen?.disabled || "Choose a compatible extraction protocol.");
    let input=candidate;
    if(!["basic","boris"].includes(chosen.id)) {
      let out;
      runSolve(JSON.stringify({mode:"plan",graph:hw.graph.id,el:hw.el,routes:p.routes}),
        s=>{out=JSON.parse(s);});
      if(!out?.layers?.length) throw Error(out?.message || "Route compiler returned no layers.");
      input={...candidate,p:{...p,layers:out.layers}};
    }
    plan=await makePlan(input,hw,chosen.id,strategy??chosen.options[0][0],undefined,
      {align,runRequest:nativeSchedule});
  }
  // Keep the parsed graph out of serialized projects. Never trust saved adjacency.
  return {schema:"EasyQECC-project-v1",hardware,request:record.request,pcmMethod,point:p,plan,
    ...(withHardware?{hw}:{})};
}

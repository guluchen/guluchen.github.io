#!/usr/bin/env node
// Run a saved Studio synthesis job with the same worker and WASM modules.
// No browser, npm packages or online services are required.
import { Worker as Thread, isMainThread, parentPort } from "node:worker_threads";
import { existsSync, readFileSync } from "node:fs";
import { workerTask } from "../worker-task.js";
import { graphInfo, candidates, noResult } from "./pcm.js";
import { bridgeExample, searchSizes, solverAttempt, attemptLabels } from "./size-search.js";

const local=path=>new URL(path,import.meta.url);
const pages=existsSync(local("../studio-worker.js"));
const workerURL=local(pages ? "../studio-worker.js" : "../worker.js");

// Match the browser worker interface so startup, retries, timeouts and
// termination all follow the same path as the interactive workspace.
class LocalWorker extends Thread {
  constructor() {
    super(new URL(import.meta.url));
    this.on("message",data=>this.onmessage?.({data}));
    this.on("error",err=>this.onerror?.({message:err.message,preventDefault(){}}));
    this.on("messageerror",()=>this.onmessageerror?.());
    this.on("exit",code=>this.onerror?.({message:"Solver worker exited ("+code+").",preventDefault(){}}));
  }
}

async function run(file) {
  const job=file==="--bridge-demo" ? null : JSON.parse(readFileSync(file,"utf8"));
  const req=file==="--bridge-demo" ?
    {...bridgeExample,el:JSON.parse(readFileSync(local("./graphs.json"),"utf8")).find(g=>g.id===bridgeExample.graph).el} :
    job?.schema==="EasyQECC-search-v1" && job.request;
  const space=req?.synth?.engine==="space";
  if(req?.mode!=="synth" || !req.synth || typeof req.el!=="string" ||
      (req.max_shared_ancilla!=null && (!Number.isInteger(req.max_shared_ancilla) ||
        req.max_shared_ancilla<0 || req.max_shared_ancilla>255)) ||
      (!space && (!Number.isInteger(req.n) || req.n<2 || req.n>255)) ||
      (req.m!=null && (!Number.isInteger(req.m) || req.m<1 || req.m>256)) ||
      (!space && (!Number.isInteger(req.synth.solutions) || req.synth.solutions<1 || req.synth.solutions>64)) ||
      !Number.isInteger(req.k_min) || req.k_min<1 || req.k_min>254 ||
      !Number.isInteger(req.synth.d_min) || req.synth.d_min<2 ||
      !Number.isInteger(req.timeout_secs) || req.timeout_secs<1 || req.timeout_secs>86400 ||
      !Number.isInteger(req.flags_per_ancilla) || req.flags_per_ancilla<0 || req.flags_per_ancilla>255) {
    throw Error("Expected a synthesis JSON from Search options → Save search settings.");
  }
  const signal=new AbortController().signal;
  const graph=await workerTask(workerURL,{type:"parseGraph",id:req.graph,el:req.el},
    {label:"Graph reader",signal,budget:10000});
  const hw=graphInfo(graph,req.el), sweepMode=!space && req.m==null;
  const attempt=solverAttempt(workerURL,{sweepMode,signal,update:console.error});
  const progress=sweep=>{
    const row=sweep.attempts.at(-1);
    console.error("n="+row.n+" m="+row.m+" · "+attemptLabels[row.status]+
      (row.elapsed_ms==null ? "" : " · "+row.elapsed_ms+" ms"));
  };
  const {request,result,sweep}=sweepMode ?
    await searchSizes(req,hw,{attempt,signal,progress}) :
    {request:req,result:await attempt(req)};
  const list=result ? candidates(result,hw,null,request) : [];
  if(!list.length) {
    console.error(result ? noResult(result) : "No placement found in this run.");
    process.exitCode=2;
  }
  const report={schema:"EasyQECC-project-v1",hardware:{id:req.graph,el:req.el,vertices:hw.ids},
    request:request ?? req,point:list[0]?.p,search:{stats:result?.synth?.stats,counts:result?.synth?.counts,
      elapsed_ms:result?.synth?.elapsed_ms,sweep}};
  if(list.length>1) report.witnesses=list.map(c=>c.p);
  process.stdout.write(JSON.stringify(report,null,2)+"\n");
}

if(!isMainThread) {
  globalThis.self=globalThis;
  globalThis.postMessage=data=>parentPort.postMessage(data);
  // wasm-bindgen normally fetches this one local binary over HTTPS.
  const wasm=local((pages?"./":"../")+"pkg/easyqecc_wasm_bg.wasm");
  globalThis.fetch=async url=>{
    const asset=new URL(url);
    asset.search="";
    if(asset.href!==wasm.href) throw Error("Unexpected worker asset.");
    return new Response(readFileSync(wasm),{headers:{"Content-Type":"application/wasm"}});
  };
  await import(workerURL);
  parentPort.on("message",data=>self.onmessage({data}));
} else if(process.argv.length!==3 || ["--help","-h"].includes(process.argv[2])) {
  console.error("Usage: node studio/synth.mjs --bridge-demo | <search.json>");
  if (process.argv.length!==3) process.exitCode=1;
} else {
  globalThis.Worker=LocalWorker;
  try { await run(process.argv[2]); }
  catch(e) { console.error(e.message); process.exitCode=1; }
}

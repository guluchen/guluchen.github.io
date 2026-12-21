// One cancellable worker runs the selected Rust backend and Z3.
// Each Rust invocation uses a fresh Z3 context.
"use strict";
const asset=file=>new URL(file+self.location.search,self.location.href).href;
importScripts(asset("./solver.js"));
const ready = createQuantumSMT({
  locateFile: asset
});
ready.then(() => postMessage({type:"ready"})).catch(() => postMessage({type:"load-error"}));
onmessage = async ({data}) => {
  const {source,sigma,id,backend} = data;
  let engine;
  try { engine = await ready; } catch { return; }
  for (const [field,text] of Object.entries({source,sigma})) {
    const name=field==='source'?'C':'Σ';
    if (typeof text!=='string'||text.includes('\x00')) {
      postMessage({type:"done",id,result:{status:"ERROR",field,message:name+" must be text without null characters."},ms:0});
      return;
    }
    if (new TextEncoder().encode(text).byteLength > 16384) {
      postMessage({type:"done",id,result:{status:"LIMIT",field,message:name+" exceeds the 16 KiB input limit."},ms:0});
      return;
    }
  }
  postMessage({type:"started", id});
  const start = performance.now();
  try {
    const entry={swta:'qsmt_solve',matrix:'qsmt_matrix',syntax:'qsmt_syntax',construction:'qsmt_construction'}[backend];
    if(!entry)throw Error("Unknown request.");
    const ptr=engine.ccall(entry,"number",["string","string"],[source,sigma]);
    if (!ptr) throw new Error("Missing result");
    let result;
    try { result = JSON.parse(engine.UTF8ToString(ptr)); }
    finally { engine._qsmt_free(ptr); }
    postMessage({type:"done",id,result,ms:performance.now()-start});
  } catch (error) {
    const detail=String(error?.message||error||"WebAssembly trap").slice(0,240);
    postMessage({type:"worker-error",id,detail});
  }
};

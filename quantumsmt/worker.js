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
  const {source,id,backend} = data;
  let engine;
  try { engine = await ready; } catch { return; }
  if (typeof source !== "string" || source.includes("\x00")) {
    postMessage({type:"done",id,result:{status:"ERROR",message:"Unexpected null character."},ms:0});
    return;
  }
  if (new TextEncoder().encode(source).byteLength > 16384) {
    postMessage({type:"done",id,result:{status:"UNKNOWN",message:"Demo limit: 16 KiB of source."},ms:0});
    return;
  }
  postMessage({type:"started", id});
  const start = performance.now();
  try {
    const ptr = backend==="gate-window"?
      engine.ccall("qsmt_gate_window","number",["string","number"],[source,data.first]):
      engine.ccall(backend==="construction"?"qsmt_construction":backend==="matrix"?"qsmt_matrix":"qsmt_solve","number",["string"],[source]);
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

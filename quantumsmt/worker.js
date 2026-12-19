// A single, cancellable worker runs the same parser, normalizer, Z3 and
// quantum check as the Rust CLI. No SharedArrayBuffer or remote service.
"use strict";
importScripts("./solver.js");
const ready = createQuantumSMT({
  locateFile: file => new URL(file, self.location.href).href
});
ready.then(() => postMessage({type:"ready"})).catch(() => postMessage({type:"load-error"}));
onmessage = async ({data}) => {
  const {source,id} = data;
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
    const ptr = engine.ccall("qsmt_solve","number",["string"],[source]);
    if (!ptr) throw new Error("Missing result");
    let result;
    try { result = JSON.parse(engine.UTF8ToString(ptr)); }
    finally { engine._qsmt_free(ptr); }
    postMessage({type:"done",id,result,ms:performance.now()-start});
  } catch {
    postMessage({type:"worker-error",id});
  }
};

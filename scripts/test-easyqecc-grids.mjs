// Run with Node 22+. Exercise the same WASM reader, solver and graph data as Studio.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PLANAR_HARDWARE } from "../EasyQECC/planar-hardware.js";
import { hasPrecomputedPlanarity } from "../EasyQECC/auto-pcm.js";
import { placementIndexRows } from "../EasyQECC/extended-pcm.js";
import { sizeRange } from "../EasyQECC/studio/size-search.js";
import { graphInfo, candidates } from "../EasyQECC/studio/pcm.js";
const root = new URL("../EasyQECC/",import.meta.url);
const read = file => readFileSync(new URL(file,root));
globalThis.fetch = async url => {
  const file = new URL(url,root);
  return new Response(readFileSync(file),{headers:{"Content-Type":file.pathname.endsWith(".wasm")?"application/wasm":"application/json"}});
};
const events = [];
globalThis.self=globalThis;
globalThis.postMessage=message=>events.push(message.event??message);
await import(new URL("studio-worker.js",root));
async function ask(msg) {
  events.length=0;
  await self.onmessage({data:msg});
  return events.find(e=>["graph","error","done"].includes(e.type));
}
const presets=JSON.parse(read("studio/graphs.json"));
assert.equal(new Set(presets.map(g=>g.id)).size,presets.length);
for (let side=6;side<=20;side++) {
  const id="grid-"+side+"x"+side;
  const {el,label}=presets.find(g=>g.id===id);
  assert.equal(label,side+" × "+side+" grid");
  const {graph}=await ask({type:"parseGraph",id,el});
  const hw=graphInfo(graph,el);
  assert.equal(hw.N,side*side);
  assert.equal(hw.edges.length,2*side*(side-1));
  assert.equal(hw.groups.length,0);
  for(const q of hw.vertices) {
    const x=q%side, y=Math.floor(q/side);
    assert.equal(hw.ids[q],q);
    assert.deepEqual(graph.coords[q],[x,y]);
    const expected=[];
    if(x>0) expected.push(q-1);
    if(x+1<side) expected.push(q+1);
    if(y>0) expected.push(q-side);
    if(y+1<side) expected.push(q+side);
    assert.deepEqual([...hw.adj[q]].sort((a,b)=>a-b),expected.sort((a,b)=>a-b));
  }
  assert.equal(PLANAR_HARDWARE[id],createHash("sha256").update(el).digest("hex"));
  const req={graph:id,el,distinct_ancilla:true};
  assert(await hasPrecomputedPlanarity(req));
  assert(!await hasPrecomputedPlanarity({...req,el:el+"0 "+(side+1)+"\n"}));
  assert(!await hasPrecomputedPlanarity({...req,distinct_ancilla:false}));
  if (side!==20) continue;
  const sizing={n:9,k_min:1,flags_per_ancilla:0,max_shared_ancilla:0,synth:{d_min:3}};
  assert.equal(sizeRange(hw,sizing).max,200);
  assert.equal(sizeRange(hw,{...sizing,max_shared_ancilla:4}).max,255);
  for (const method of ["direct","bridge","tangled","mixed"]) {
    const request={graph:id,el,mode:"place",matrix:"custom",matrix_text:"XXXX",
      max_shared_ancilla:0,place_method:method,flags_per_ancilla:0,timeout_secs:15,
      bridge_qubits:Number(method==="bridge"||method==="mixed")};
    const event=await ask({type:"solve",request});
    assert.equal(event.status,"found",event.message);
    assert.deepEqual(candidates(event,hw,null,request)[0].p.pcm,["XXXX"]);
  }
  const tooLarge=await ask({type:"parseGraph",id:"custom",el:el+"399 400\n"});
  assert.equal(tooLarge.type,"error");
  assert.match(tooLarge.message,/400 physical qubits/);
}
const index=await placementIndexRows(async path=>new Response(read("pcm/"+path)),"weight-4-6");
assert(index.some(c=>c.id==="8-3-3"));
assert(index.every(c=>c.n<=255 && c.m<=256));
console.log("PASS all 15 squares, adjacency, coordinates, planarity, 400-site placement, PCM limits and graph boundary");

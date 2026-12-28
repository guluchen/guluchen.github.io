// Run with Node 22+. Use the deployed catalogue and the real worker.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {extendedIndexes, matrixReader} from "../EasyQECC/extended-pcm.js";
import {readMatrix, bridgeBounds} from "../EasyQECC/bridge-placement.js";
import {bridgeCandidates} from "../EasyQECC/bridge-auto.js";
import {graphInfo, candidates} from "../EasyQECC/studio/pcm.js";
import {routeLimits, rankedRoutes} from "../EasyQECC/studio/place-index.js";
import {catalogSource} from "../EasyQECC/studio/papers.js";

const root=new URL("../EasyQECC/",import.meta.url);
const paths=[];
const read=path=>readFileSync(new URL(path,root));
const asset=async path=>{
  paths.push(path);
  return new Response(read("pcm/"+path));
};
const json=path=>JSON.parse(read(path));
const old=json("pcm/catalog.json");
const seen=new Set(old.map(c=>c.id));
const lower=await extendedIndexes(asset,255,6);
assert.deepEqual(lower,[]);
assert.equal(paths.length,0);
const small=(await extendedIndexes(asset,10,8)).flat();
assert.deepEqual(paths,["extended/n32-w8.json"]);
assert(small.some(c=>c.id==="10-4-3-c"));
assert(small.every(c=>c.n<=10&&c.weight<=8));
const all=(await extendedIndexes(asset,255,32)).flat();
assert.equal(all.length,3860);
const planar=(await extendedIndexes(asset,255,32,true)).flat();
assert.deepEqual(planar,all.filter(c=>c.planar));
const text=matrixReader(asset);
for(const c of all) {
  assert.equal(catalogSource(c.id)?.id,c.id);
  assert(!seen.has(c.id));
  seen.add(c.id);
  assert(c.n<=255&&c.m<=256&&c.weight>=7&&c.weight<=32);
  const source=await text(c);
  assert(source.startsWith("# [["+[c.n,c.k,c.d].join(",")+"]] |"));
  assert.match(source,/^# QEC Challenge attribution .+$/m);
  const {support,rows}=readMatrix(source,c);
  assert.deepEqual(c.checksAtLeast,Array.from({length:c.weight},(_,i)=>support.filter(s=>s.length>i).length));
  assert.equal(c.maxColumn,Math.max(...Array.from({length:c.n},(_,q)=>rows.filter(s=>s[q]!=="I").length)));
}
assert.equal(paths.filter(p=>p.includes("/pack-")).length,new Set(all.map(c=>c.pack)).size);
await assert.rejects(text({id:"missing",pack:0}),/Missing packed matrix/);
console.log("Verified",all.length,"additional PCMs and their ranks, commutation, weights, column loads and attributions.");

const events=[],files=[];
globalThis.self=globalThis;
globalThis.postMessage=msg=>events.push(msg.event??msg);
globalThis.fetch=async(url,{signal}={})=>{
  signal?.throwIfAborted();
  const path=new URL(url,root);
  files.push(path.pathname.slice(root.pathname.length));
  return new Response(read(path),{headers:{"Content-Type":path.pathname.endsWith(".wasm")?"application/wasm":"application/json"}});
};
await import("../EasyQECC/studio-worker.js");
async function parse({id,el}) {
  events.length=0;
  await self.onmessage({data:{type:"parseGraph",id,el}});
  const {graph,message}=events.at(-1);
  assert(graph,message);
  return graphInfo(graph,el);
}
const graphs=json("studio/graphs.json");
let checked=0;
for(const entry of graphs) {
  const hw=await parse(entry);
  for(const extra of [1,2]) for(const flags of [0,1,2]) {
    const req={place_method:"bridge",bridge_qubits:extra,flags_per_ancilla:flags,el:entry.el};
    const cap=routeLimits(hw.graph,req);
    const actual=bridgeBounds(hw,req);
    assert.deepEqual(cap.slice(0,extra+2),actual.capacity,entry.id);
    const mixed=routeLimits(hw.graph,{...req,place_method:"mixed"});
    const tangled=routeLimits(hw.graph,{...req,place_method:"tangled"});
    assert.deepEqual(mixed,cap.map((c,i)=>Math.max(c,tangled[i])));
    checked++;
  }
}
console.log("Compared",checked,"per-graph support bounds with the connected-group enumerator.");
const trihex=await parse(graphs.find(g=>g.id==="trihex-3"));
const filtered={el:trihex.el,max_shared_ancilla:5,bridge_qubits:2,flags_per_ancilla:0,auto_n_max:10,
  auto_k_min:4,auto_d_min:3,place_method:"mixed"};
const base=[json("pcm/place-weight-4-6.json"),json("pcm/place-weight-4-5.json"),all];
const opts={...filtered,auto_k_min:1,auto_d_min:1};
for(const method of ["bridge","tangled","mixed"]) {
  const req={...opts,place_method:method,bridge_qubits:method==="tangled"?0:2};
  const hits=method==="bridge"?bridgeCandidates(base,trihex,bridgeBounds(trihex,req),req):
    rankedRoutes(base,trihex.graph,req,routeLimits(trihex.graph,req));
  assert(hits.some(c=>c.weight>6)&&hits.some(c=>c.weight<=6));
  assert.equal(new Set(hits.map(c=>c.id)).size,hits.length);
  assert.deepEqual(hits,[...hits].sort((a,b)=>b.k*b.d*b.d*a.n-a.k*a.d*a.d*b.n || (a.id<b.id?-1:a.id>b.id?1:0)));
}

async function solve(hw,options,id) {
  const req={...filtered,mode:"place",graph:hw.graph.id,el:hw.el,matrix:"qecchallenge:auto",css:false,timeout_secs:15,...options};
  events.length=files.length=0;
  await self.onmessage({data:{type:"solve",request:req}});
  const result=events.find(e=>e.type==="done"||e.type==="error");
  assert.equal(result?.status,id?"found":"none",result?.message);
  if(!id)return;
  const {p}=candidates(result,hw,null,req)[0];
  assert.equal(result.params.matrix,id);
  assert.deepEqual(p.pcm,readMatrix(await text(all.find(c=>c.id===id))).rows);
  return p;
}
for(const place_method of ["bridge","tangled","mixed"]) {
  const req={place_method,bridge_qubits:place_method==="tangled"?0:2};
  await solve(trihex,{...req,auto_weight_max:6});
  assert(!files.some(f=>f.includes("/extended/")));
  for(const opt of [{auto_n_max:9},{auto_weight_max:7},{auto_k_min:5},{auto_d_min:4},{css:true},{max_shared_ancilla:0}]) {
    await solve(trihex,{...req,...opt});
  }
  const placed=await solve(trihex,req,"10-4-3-c");
  assert(placed.routes.some(r=>r.kind!=="direct"));
}
await solve(trihex,{place_method:"direct",bridge_qubits:0});
assert(!files.some(f=>f.includes("/extended/")));

// Even the last band is usable. Two disjoint checks each need both helpers.
// The pair shares two corners in the Tangled graph and a link in Bridge.
for(const kind of ["bridge","tangled"]) {
  const edges=[];
  for(const a of [32,34]) {
    if(kind==="bridge") edges.push([a,a+1]);
    for(let q=0;q<32;q++){
      if(q<(kind==="tangled"?17:16)) edges.push([a,q]);
      if(q>=(kind==="tangled"?15:16)) edges.push([a+1,q]);
    }
  }
  const hw=await parse({id:"custom",el:edges.map(row=>row.join(" ")).join("\n")});
  const opt={max_shared_ancilla:0,auto_k_min:30,auto_d_min:2,auto_n_max:32,css:true};
  for(const method of [kind,"mixed"]) {
    const req={...opt,place_method:method,bridge_qubits:method==="tangled"?0:1};
    await solve(hw,{...req,auto_weight_max:31});
    const p=await solve(hw,req,"32-30-2");
    assert(p.routes.every(r=>r.kind===kind));
  }
}
console.log("PASS disjoint weight 32, Trihex weight 8, original Pauli rows, direct scope, manual caps and global ranking.");

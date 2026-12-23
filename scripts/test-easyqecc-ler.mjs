// Node 22+. Run the same requests and WASM as the three-round comparison panel.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { initSync, boris_protocol } from "../EasyQECC/pkg/boris/boris.js";
import { basicId, borisId, compareMemory, resources, wilson } from "../EasyQECC/memory-experiment.js";
import { hardware, layoutForRoutes, readMatrix } from "../EasyQECC/bridge-placement.js";
import { profileLayout } from "../EasyQECC/bridge-profile.js";

const root = new URL("../EasyQECC/",import.meta.url);
const read = file => readFileSync(new URL(file,root));
const json = file => JSON.parse(read(file + ".json"));
initSync({ module: read("pkg/boris/boris_bg.wasm") });
const run = req => JSON.parse(boris_protocol(JSON.stringify(req)));
const compare = (c,p,shots) => compareMemory(c,{p,shots},new AbortController().signal,run);
const context = (layout, graph) => ({layout,graph,graphEl:()=>graph.el});
let basic = 0, paired = 0, mixed = 0, recovered = 0;
let demo;
for (const file of readdirSync(new URL("cases/",root))) {
  if (!file.endsWith(".json") || file === "index.json") continue;
  const {layout, graph:id, params} = JSON.parse(read("cases/"+file));
  if (!layout?.data_of_qubit) continue;
  if (params?.distinct_ancilla != null) layout.distinct_ancilla = params.distinct_ancilla;
  const c = context(layout,json("graphs/"+id));
  const out = await compare(c,0.001,512);
  assert.ok(out.runs.length === 2 || out.runs.length === 4, file);
  assert.equal(out.runs[0].report.protocol.id, basicId);
  basic++;
  if (!out.runs[0].report.css) mixed++;
  if (out.runs.length === 4) {
    paired++;
    assert.equal(out.runs[2].report.protocol.id,borisId);
    assert.equal(out.runs[2].report.verified,true);
    assert.equal(out.runs[2].report.mapping.ok,true);
    if (out.runs[2].report.fallback) recovered++;
  } else {
    assert.match(out.unavailable[borisId], /direct CSS/);
  }
  for (const [i,{report,request}] of out.runs.entries()) {
    const m = report.memory;
    const {sample:s} = m;
    assert.equal(m.basis, "XZ"[i%2]);
    assert.equal(m.num_qubits,resources(report,request).qubits);
    assert.deepEqual(request.memory,{basis:m.basis,p:0.001,rounds:3,idle:true,
      sample:{agree:2,shots:512,seed:0,final:"decode"}});
    assert.equal(s.undecided,0);
    assert.equal(s.logical+s.pass+s.rejected,512);
    assert.equal(s.final,"decode");
    assert.equal(m.idle,true);
    assert.equal(m.rounds,3);
    assert.equal(m.stim.match(/^TICK$/gm).length,1+resources(report,request).layers*3);
    assert.equal(m.stim.match(/^OBSERVABLE_INCLUDE/gm).length,report.k);
    const clean = run({...request,memory:{...request.memory,p:0}});
    assert.equal(clean.memory.sample.pass,512);
  }
  if (file==="grid-5x5-diag-place-surface-9-1-3.json") {
    demo=c;
    assert.deepEqual(out.runs.map(r => resources(r.report,r.request).qubits),[17,17,19,19]);
    assert.equal(resources(out.runs[2].report,out.runs[2].request).extra,2);
    out.runs[0].report.k=999;
    const replay=run(out);
    assert.equal(replay.runs[0].report.k,1);
    assert.deepEqual(replay.runs,JSON.parse(JSON.stringify((await compare(c,0.001,512)).runs)));
  }
  if (file==="grid-5x5-diag-place-surface-9-1-3-fpa1.json") {
    assert.deepEqual(out.runs.map(r => resources(r.report,r.request).flags),[8,8,2,2]);
    assert.equal(resources(out.runs[2].report,out.runs[2].request).extra,0);
  }
}
assert.ok(basic>=25 && paired>=12 && mixed && recovered>=6);

const defaults={single_qubit:1e-5,two_qubit:1e-3,idle:1e-3,reset:1e-3,measurement:1e-3};
const split=(c,settings={})=>compareMemory(c,{shots:256,...settings},new AbortController().signal,run);
const direct=await split(demo);
assert.equal(direct.runs.length,4);
const precise=await split(demo,{noise:{two_qubit:1/99123}});
assert.equal(precise.runs.length,4);
assert.ok(precise.runs.every(r=>r.report.memory.noise.two_qubit===1/99123));
const unused=await split(demo,{noise:{single_qubit:1}});
for (const [i,{request,report}] of direct.runs.entries()) {
  const m=report.memory;
  assert.equal(m.noise_locations.single_qubit,0);
  assert.equal(m.noise_locations.two_qubit,i<2?72:84);
  assert.deepEqual(request.memory.noise,defaults);
  assert.deepEqual(m.noise,defaults);
  assert.deepEqual(m.sample,unused.runs[i].report.memory.sample);
  assert.equal(m.stim,unused.runs[i].report.memory.stim);
}
for (const noise of [null,[],{other:0},{single_qubit:NaN},{reset:-1},{idle:"0.1"},{two_qubit:1.01}]) {
  await assert.rejects(split(demo,{noise}));
}
const g=json("graphs/trihex-36");
const pcm=readMatrix(read("pcm/matrices/9-3-3.pcm").toString());
for (const limit of [1,2]) {
  const layout=profileLayout(hardware(g,g.el),pcm,
    {bridge_qubits:limit,distinct_ancilla:false,css:false,flags_per_ancilla:0},json("bridge-933"));
  const c=context(layout,g);
  const out=await compare(c,0.001,256);
  const standard=await split(c);
  const custom={single_qubit:0.000013,two_qubit:0.0011,idle:0.00021,reset:0.00039,measurement:0.00044};
  const tuned=await split(c,{noise:custom});
  for(const result of [standard,tuned]) {
    assert.equal(result.runs.length,2);
    assert.deepEqual(run(result).runs,JSON.parse(JSON.stringify(result.runs)));
    for(const {request,report} of result.runs) {
      const expected=result===standard?defaults:custom;
      assert.deepEqual(request.memory.noise,expected);
      assert.deepEqual(report.memory.noise,expected);
      assert.deepEqual(report.memory.noise_locations,{single_qubit:42,two_qubit:153,idle:1281,reset:51,measurement:51});
      const stim=report.memory.stim;
      assert.ok(stim.includes("DEPOLARIZE1("+expected.single_qubit+")"));
      assert.ok(stim.includes("DEPOLARIZE2("+expected.two_qubit+")"));
      assert.ok(stim.includes("DEPOLARIZE1("+expected.idle+")"));
      assert.ok(stim.includes("_ERROR("+expected.reset+")"));
      assert.ok(stim.includes("_ERROR("+expected.measurement+")"));
    }
  }
  const equivalent=await split(c,{p:0.001,noise:{single_qubit:0.001}});
  for(const [i,{report}] of equivalent.runs.entries()) {
    assert.equal(report.memory.stim,out.runs[i].report.memory.stim);
    assert.deepEqual(report.memory.sample,out.runs[i].report.memory.sample);
  }
  assert.equal(out.runs.length,2);
  for (const {request,report} of out.runs) {
    assert.equal(report.decoder.kind,"mixed-history");
    assert.equal(report.layers_per_round,51);
    assert.equal(report.k,3);
    assert.equal(report.memory.num_qubits,12);
    assert.equal(report.memory.sample.undecided,0);
    assert.equal(request.circuit.flagCount,7);
    assert.match(report.memory.stim,/CY /);
    assert.match(report.memory.stim,/^H /m);
  }
}

// A two-node cat-state bridge on the first row of a direct CSS placement.
const routed=structuredClone(demo.layout);
routed.bridge_of_stab=routed.ancilla_of_stab.map((a,i)=>{
  const controls=routed.data_of_qubit.filter(v=>routed.h_x[i][v]||routed.h_z[i][v]).map(()=>a);
  return {members:[a],edges:[],controls};
});
const noHops = await compare(context(routed,demo.graph),0,32);
assert.equal(noHops.runs.length,4);
assert.ok(noHops.runs.every(({report})=>report.memory.sample.pass===32));
const first=routed.bridge_of_stab[0];
first.members.push(5);
first.edges.push([first.members[0],5]);
first.controls[0]=5;
const routedOut=await compare(context(routed,demo.graph),0.001,500);
assert.equal(routedOut.runs.length,2,JSON.stringify(routedOut.unavailable));
assert.ok(routedOut.runs.every(r=>r.report.css && r.request.circuit.flagCount===1));
assert.ok((await compare(context(routed,demo.graph),0,500)).runs.every(r=>r.report.memory.sample.pass===500));

// Repeated measurements on nine physical sites give 132 auxiliary bits.
// A bridge and an extra flag need separate detector indices even after bit 127.
const chip={vertices:[0,1,2,3,4,5,6,7,8],
  edges:[[0,5],[1,5],[2,6],[3,7],[4,7],[5,6],[6,7],[6,8]]};
const repeated=readMatrix("XZZXI\nIXZZX\nXIXZZ\nZXIXZ\n".repeat(11));
const routes=repeated.support.map(cols=>({members:[6,5,7],edges:[[6,5],[6,7]],
  controls:cols.map(q=>[5,5,6,7,7][q])}));
const large=layoutForRoutes(hardware(chip),repeated,
  {bridge_qubits:2,flags_per_ancilla:1,distinct_ancilla:false},[0,1,2,3,4],routes,routes.map(()=>[8]));
let partials=0;
const many=await compareMemory(context(large,chip),{p:0,shots:32},
  new AbortController().signal,run,()=>partials++);
assert.equal(partials,0);
assert.deepEqual(many.runs.map(r=>r.report.memory.basis),["X","Z"]);
for(const {request,report} of many.runs){
  const summary=report.readouts_per_round;
  assert.equal(request.circuit.flagCount,132);
  assert.equal(summary.flag_sites,1);
  assert.equal(summary.bridge_sites,2);
  assert.deepEqual(summary.flags_per_check,Array(44).fill(1));
  assert.deepEqual(summary.flag_bits.slice(-2),[128,131]);
  assert.deepEqual(summary.bridge_bits.slice(-2),[129,130]);
  assert.ok(report.memory.flag_det.every(r=>r.length===132 && new Set(r).size===132));
  assert.equal(report.memory.sample.pass,32);
}

const abort=new AbortController();
abort.abort();
await assert.rejects(compareMemory(demo,{p:0.001,shots:1},abort.signal,run),{name:"AbortError"});
for(const [p,s] of [[NaN,1],[1.1,1],[0,0],[0.5,2**32]]) await assert.rejects(compare(demo,p,s));
assert.ok(wilson(0,10000)[1]>0 && wilson(0,10000)[1]<0.0004);
console.log(`Basic memory on ${basic} placements, ${mixed} mixed, ${paired} comparisons, ${recovered} max d_ext recoveries, bridge circuits, replay and cancellation passed.`);

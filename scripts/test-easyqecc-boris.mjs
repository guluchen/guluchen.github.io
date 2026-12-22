// Run in Node 22+. Check all archived placements against the shipped WASM.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { initSync, boris_protocol } from "../EasyQECC/pkg/boris/boris.js";
import { borisGraph, mappedCircuit } from "../EasyQECC/boris-protocol.js";
import { availableProtocols, basicSyndromeExtraction as basic, borisFT } from "../EasyQECC/extraction-protocols.js";
import { extractionCircuit, decoderRows } from "../EasyQECC/syndrome-circuit.js";

const root = new URL("../EasyQECC/", import.meta.url);
const read = path => readFileSync(new URL(path, root));
const run = input => JSON.parse(boris_protocol(JSON.stringify(input)));
initSync({ module: read("pkg/boris/boris_bg.wasm") });
const steane = run(JSON.parse(readFileSync(new URL("./boris/steane.json", import.meta.url))));
assert.equal(steane.verified, true);
assert.deepEqual(steane.readouts[0].correction, [0]);
assert.equal(steane.memory.sample.shots, 10000);
assert.equal(steane.memory.sample.final, "decode");
assert.equal(steane.memory.sample.undecided, 0);
assert.deepEqual(availableProtocols(null, {}), []);
let compared = 0, eligible = 0, mapped = 0, unmapped = 0, recovered = 0;

function checkGates(circuit, graph, layout, report) {
  const busy = new Map();
  const ids = graph.vertices;
  const edge = (u,v) => [Math.min(u,v), Math.max(u,v)].join();
  const edges = new Set(graph.edges.map(([a,b]) => edge(a,b)));
  const measured = [];
  let z = false;
  const live = new Map();
  for (const gate of circuit.gates) {
    const tick = busy.get(gate.tick) ?? new Set();
    busy.set(gate.tick,tick);
    for (const wire of gate.qubits) {
      assert.ok(Number.isInteger(ids[wire]) && !tick.has(wire));
      tick.add(wire);
      if (!circuit.data.includes(wire)) {
        if (gate.kind === "prepare") {
          assert.ok(!live.has(wire));
          live.set(wire, gate.check);
        } else {
          assert.equal(live.get(wire), gate.check);
          if (gate.kind === "measure") live.delete(wire);
        }
      }
    }
    if (gate.kind === "measure") measured.push(gate.bit);
    if (gate.kind !== "control") continue;
    const [a,b] = gate.qubits;
    assert.ok(edges.has(edge(ids[a],ids[b])));
    const check = circuit.checks[gate.check];
    if (layout.h_x[check.row].some(Boolean)) {
      assert.ok(!z);
      assert.equal(a,check.ancilla);
    } else {
      z = true;
      assert.equal(b,check.ancilla);
    }
  }
  assert.deepEqual(measured.sort((a,b) => a-b), Array.from({length: layout.m + circuit.flagCount}, (_,i) => i));
  assert.ok(z);
  assert.equal(live.size,0);
  for (const [i, check] of circuit.checks.entries()) {
    const gates = circuit.gates.slice(check.firstGate, check.endGate).filter(g => g.check === i);
    const targets = gates.filter(g => g.kind === "control")
      .map(g => g.qubits.find(v => v !== check.ancilla));
    assert.deepEqual(targets.filter(q => circuit.data.includes(q)), check.support.map(t => t.vertex));
    for (const f of check.flags) {
      const [a,b] = f.interval;
      const count = k => targets.slice(0,k).filter(q => circuit.data.includes(q)).length;
      assert.equal(count(targets.indexOf(f.vertex)),(a-1)/2);
      assert.equal(count(targets.lastIndexOf(f.vertex)),(b-1)/2);
      assert.equal(targets.filter(v => v === f.vertex).length,2);
    }
  }
  assert.deepEqual(report.mapping.wires.map(i=>ids[i]),report.mapping.physical_ids);
}

for (const file of readdirSync(new URL("cases/",root))) {
  if (!file.endsWith(".json") || file === "index.json") continue;
  const { layout, graph:id, params } = JSON.parse(read("cases/" + file));
  if (layout && params?.distinct_ancilla != null) layout.distinct_ancilla = params.distinct_ancilla;
  const graph = JSON.parse(read(`graphs/${id}.json`));
  const methods = availableProtocols(layout,graph);
  const old = extractionCircuit(layout);
  const built = methods[0]?.build({layout,graph}).circuit ?? null;
  assert.deepEqual(built,old);
  if (built) {
    for (const mode of ["data","circuit"]) assert.deepEqual(basic.lookup(built,mode),decoderRows(old,mode));
  }
  compared++;
  if (!methods.includes(borisFT)) continue;
  eligible++;
  const input = { layout, graph:borisGraph(graph,graph.el) };
  const report = run(input);
  if (file === "grid-6x6-diag-place-surface-9-1-3-fpa1.json") {
    assert.equal(layout.distinct_ancilla, false);
    assert.ok(["X","Z"].some(k => report.circuit[k].batches?.length > 1));
    assert.throws(() => run({ ...input, layout: { ...layout, distinct_ancilla:true } }), /Distinct syndrome/);
    const legacy = structuredClone(input);
    delete legacy.layout.distinct_ancilla;
    assert.match(run(legacy).mapping.reason, /same sector share/);
  }
  if (file === "grid-5x5-diag-place-surface-9-1-3.json") {
    for (const basis of ["X", "Z"]) {
      const memory = {basis, rounds: 3, p: 0.001, sample: {shots: 10000, seed: 0}};
      const result = run({...input, memory}).memory;
      assert.equal(result.sample.final, "decode");
      assert.equal(result.sample.undecided, 0);
      assert.equal(result.sample.pass + result.sample.logical, 10000);
      memory.sample.final = "decode";
      assert.deepEqual(run({...input, memory}).memory, result);
      memory.sample.final = "check";
      const noisy = run({...input, memory}).memory;
      assert.equal(noisy.stim, result.stim);
      assert.ok(noisy.sample.undecided > 0);
    }
  }
  const replay = { ...report, verified: false, request: { ...input, orders: report.fallback?.requested_orders ?? report.orders } };
  assert.deepEqual(run(replay),report);
  assert.equal(report.protocol.id, borisFT.id);
  assert.equal(report.verified,true);
  for (const s of Object.values(report.sectors)) {
    assert.equal(s.d_code,s.d_fext);
    assert.ok(s.d_ext <= s.d_fext);
    assert.deepEqual(s.verification.failures,[]);
    assert.deepEqual(s.conflicts,[]);
  }
  const circuit = mappedCircuit(report);
  if (report.fallback) {
    assert.equal(report.fallback.objective, "max-d-ext");
    assert.deepEqual(report.fallback.max_d_ext, {X:3, Z:3});
    assert.ok(report.mapping.ok && report.verified);
    assert.deepEqual(report.flags, {X:[], Z:[]});
    assert.equal(report.sectors.X.d_ext, 3);
    assert.equal(report.sectors.Z.d_ext, 3);
    recovered++;
  }
  if (!report.mapping.ok) {
    assert.match(report.mapping.reason, /same sector share/);
    assert.equal(circuit,null);
    unmapped++;
  } else {
    checkGates(circuit,graph,layout,report);
    mapped++;
  }
  assert.deepEqual(basic.build({layout,graph}).circuit,old);
}
assert.ok(mapped > 0 && unmapped === 0 && mapped === eligible);
assert.ok(recovered >= 6);
assert.throws(() => run({ h_x:[[1,1,1,1]],h_z:[[1,1,1,1]] }), /distance is 2/);
console.log(`Basic compared on ${compared} cases. Boris checked ${eligible} CSS cases, ${mapped} mapped, ${unmapped} with reported resource constraints.`);

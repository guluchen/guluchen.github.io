// Run with Node 22.16+ from anywhere. Uses the same WASM solver as the site.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Cadical, createModule } from "../EasyQECC/vendor/cadical-wasm/index.js";
import {
  hardware, readMatrix, bridgeBounds, fitsBridgeBudget, checkLayout, compactLayout, searchGroups, solveBridge,
  bridgeSatSearch,
} from "../EasyQECC/bridge-placement.js";
import { bridgeCandidates, findBridgePcm } from "../EasyQECC/bridge-auto.js";
import { decodeBridge, profileLayout } from "../EasyQECC/bridge-profile.js";
import { extractionCircuit, scheduledCircuit, decoderRows } from "../EasyQECC/syndrome-circuit.js";
import { exportBridge } from "../EasyQECC/bridge-view.js";
import { availableProtocols, basicSyndromeExtraction as basic } from "../EasyQECC/extraction-protocols.js";

const root = new URL("../EasyQECC/", import.meta.url);
const read = file => readFileSync(new URL(file, root), "utf8");
const json = file => JSON.parse(read(file + ".json"));
const cadical = await createModule({ wasmBinary: readFileSync(new URL("vendor/cadical-wasm/cadical.wasm", root)) });
const createSolver = () => new Cadical(cadical, { quiet: 1 });
const matrix = id => readMatrix(read(`pcm/matrices/${id}.pcm`));
const program = json("bridge-933");
const code = matrix("9-3-3");
const base = { bridge_qubits: 2, distinct_ancilla: false, css: false, flags_per_ancilla: 0 };
const range = n => Array.from({ length: n }, (_, i) => i);
const graph = (n, edges) => ({ n_vertices: n, vertices: range(n).map(i => i * 7 + 10),
  edges: edges.map(e => e.map(i => i * 7 + 10)) });
const countAtLeast = pcm => range(pcm.weight).map(i => pcm.support.filter(s => s.length > i).length);
function budget(pcm, hw, bounds, req) {
  const checkOverlaps = pcm.support.flatMap((a, i) => pcm.support.slice(i + 1).map(b =>
    [a.length, b.length, a.filter(v => b.includes(v)).length])).filter(row => row[2]);
  return fitsBridgeBudget({ ...pcm, checksAtLeast: countAtLeast(pcm), checkOverlaps }, hw, bounds, req);
}

// Independent brute-force oracle. Try every injection of data, then every
// connected subset and every root, allowing cross-check flag reuse only in serial mode.
function brute(g, pcm, req) {
  const { n, support } = pcm;
  if (req.css && !pcm.css) return false;
  const N = g.vertices.length, all = range(N), data = [];
  const adj = all.map(i => new Set());
  for (const [a, b] of g.edges) {
    const u = g.vertices.indexOf(a), v = g.vertices.indexOf(b);
    adj[u].add(v);
    adj[v].add(u);
  }
  const subsets = range(1 << N).map(mask => all.filter(i => mask & (1 << i)));
  const flagSets = subsets.filter(f => f.length === req.flags_per_ancilla);
  const blocks = subsets.filter(B => {
    if (!B.length || B.length > req.bridge_qubits + 1) return false;
    const seen = new Set([B[0]]);
    for (const u of seen) for (const v of B) if (adj[u].has(v)) seen.add(v);
    return seen.size === B.length;
  });
  function place(i, taken, flags) {
    if (i === support.length) return true;
    for (const B of blocks) {
      if (B.some(u => data.includes(u) || flags.includes(u) || (req.distinct_ancilla && taken.includes(u)))) continue;
      if (!support[i].every(q => B.some(u => adj[u].has(data[q])))) continue;
      for (const F of flagSets) {
        if (F.some(v => data.includes(v) || (req.distinct_ancilla && flags.includes(v)) || B.includes(v) || taken.includes(v))) continue;
        if (B.some(u => F.every(v => adj[u].has(v))) && place(i + 1, [...taken, ...B], [...flags, ...F])) return true;
      }
    }
    return false;
  }
  function assign() {
    if (data.length === n) return place(0, [], []);
    for (const v of all) if (!data.includes(v)) {
      data.push(v);
      if (assign()) return true;
      data.pop();
    }
    return false;
  }
  return assign();
}

let comparisons = 0;
function compare(g, pcm, req, el = "", variants = [g]) {
  const expected = variants.some(v => brute(v, pcm, req));
  const hw = hardware(g, el);
  const bounds = bridgeBounds(hw, req);
  if (expected) assert.ok(budget(pcm, hw, bounds, req), "unsafe prefilter");
  const answer = solveBridge(hw, pcm, req, bounds, createSolver, performance.now() + 3000);
  assert.equal(answer.status, expected ? "found" : "none", JSON.stringify({ g, pcm, req, el }));
  const groups = searchGroups(hw, pcm, req, bounds, performance.now() + 3000);
  if (el) assert.equal(groups, null);
  else assert.equal(groups?.status, answer.status, JSON.stringify({ g, pcm, req }));
  const quick = compactLayout(hw, pcm, req, bounds);
  if (quick) assert.ok(expected);
  for (const layout of [answer.layout, groups?.layout, quick].filter(Boolean)) {
    checkLayout(hw, pcm, req, layout);
    const circuit = extractionCircuit(layout);
    assert.deepEqual(availableProtocols(layout, g), [basic]);
    assert.deepEqual(basic.build({ layout, graph: g }).circuit, circuit);
    assert.equal(circuit.checks.length, pcm.m);
    for (const [i, check] of circuit.checks.entries()) {
      const row = Array(pcm.n).fill("I");
      const controls = circuit.gates.filter(g => g.check === i && g.kind === "control");
      for (const { qubits: [a, b], op } of controls) {
        assert.ok(hw.adj[a].includes(b));
        if (circuit.data.includes(b)) row[circuit.data.indexOf(b)] = op;
      }
      assert.equal(row.join(""), pcm.rows[i]);
      const tree = controls.filter(g => !circuit.data.includes(g.qubits[1])).map(g => g.qubits);
      assert.deepEqual(tree.slice(check.flags.length), tree.slice(0, check.flags.length).reverse());
    }
  }
  comparisons++;
}

const samples = ["XX\nZZ", "XY", "XII\nIXX", "XXX", "XXI\nIXX"].map(s => readMatrix(s));
for (let n = 1; n <= 4; n++) {
  const edges = range(n).flatMap(i => range(i).map(j => [i, j]));
  for (const mask of range(1 << edges.length)) {
    const g = graph(n, edges.filter((_, i) => mask & (1 << i)));
    for (const pcm of samples) for (const distinct_ancilla of [true, false]) {
      for (const bridge_qubits of [1, 2]) for (const flags_per_ancilla of [0, 1]) {
        compare(g, pcm, { ...base, distinct_ancilla, bridge_qubits, flags_per_ancilla });
      }
    }
  }
}
let seed = 179;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
for (let j = 0; j < 240; j++) {
  const n = 5 + (j % 4);
  const edges = range(n).flatMap(i => range(i).map(k => [i, k]));
  const p = 0.18 + 0.65 * random();
  const hard = edges.filter(() => random() < p);
  const g = graph(n, hard);
  const pcm = j % 9 ? samples[j % samples.length] : readMatrix("XXXX\nZZZZ");
  const req = { ...base, distinct_ancilla: random() < 0.5, bridge_qubits: random() < 0.5 ? 1 : 2,
    flags_per_ancilla: j % 3 };
  const opt = edges.filter(e => !hard.includes(e)).slice(0, 2);
  if (j % 2 && opt.length === 2) {
    const alt = opt.map(e => graph(n, [...hard, e]));
    const line = graph(n, opt).edges.map(e => e.join(" ")).join(" or ");
    compare(g, pcm, req, "amo " + line, [g, ...alt]);
  } else compare(g, pcm, req);
}
console.log("Placement comparisons with brute force:", comparisons);

// Catalog selection and the exact score, including ties and redundant checks.
const indexes = ["4-5", "4-6"].map(k => json("pcm/place-weight-" + k));
const records = new Map(indexes.flat().map(c => [c.id, c]));
for (const record of records.values()) {
  const pcm = readMatrix(read("pcm/matrices/" + record.id + ".pcm"), record);
  assert.equal(pcm.css, record.type === "CSS");
  assert.deepEqual(countAtLeast(pcm), record.checksAtLeast);
}
assert.equal(matrix("4-2-2").k, 2);
assert.equal(matrix("4-2-2").m, 4);
assert.throws(() => readMatrix("XI\nZI"), /noncommuting/);
assert.throws(() => readMatrix("XIII\nXX"), /equal-length/);
const g = json("graphs/trihex-36");
const hw = hardware(g, g.el);
const bounds = bridgeBounds(hw, base);
assert.equal(searchGroups(hw, code, base, bounds, 0), null);
assert.equal(solveBridge(hw, code, base, bounds, createSolver, 0).status, "timeout");
assert.equal(solveBridge(hw, code, base, bounds, () => ({
  setTerminate() {}, addClause() {}, solve() { return "unknown"; }, dispose() {},
}), Infinity).status, "interrupted");
const candidates = bridgeCandidates(indexes, hw, bounds, base);
assert.equal(candidates.length, new Set(candidates.map(c => c.id)).size);
for (const w of [4, 5, 6]) assert.ok(candidates.some(c => c.weight === w));
for (let i = 1; i < candidates.length; i++) {
  const a = candidates[i - 1], b = candidates[i];
  const delta = a.k * a.d ** 2 * b.n - b.k * b.d ** 2 * a.n;
  assert.ok(delta > 0 || (delta === 0 && a.id < b.id));
}
const focus = { ...base, auto_k_min: 3, auto_d_min: 3, auto_n_max: 9, auto_weight_max: 5 };
assert.deepEqual(bridgeCandidates(indexes, hw, bounds, focus).map(c => c.id), ["9-3-3"]);
for (const tweak of [{ css: true }, { auto_n_max: 8 }, { auto_weight_max: 4 }, { auto_d_min: 4 }, { auto_k_min: 4 }]) {
  assert.equal(bridgeCandidates(indexes, hw, bounds, { ...focus, ...tweak }).length, 0);
}
console.log("Checked matrices against the catalog:", records.size);

// A concrete placement that needs two extra qubits. One extra cannot reach
// five data sites on this graph. Different vertices use different physical IDs.
const chain = graph(8, [[0, 1], [1, 2], [0, 3], [0, 4], [1, 5], [2, 6], [2, 7]]);
const five = readMatrix("XYYZZ");
for (const bridge_qubits of [1, 2]) {
  const req = { ...base, bridge_qubits };
  const h = hardware(chain);
  assert.equal(bridgeBounds(h, req).max, bridge_qubits + 3);
  compare(chain, five, req);
}
const blocked = graph(6, [[0, 1], [0, 2], [1, 4]]);
compare(blocked, matrix("4-2-2"), base, "10 31 | 17 45", [
  graph(6, [[0, 1], [0, 2], [1, 4], [0, 3]]), graph(6, [[0, 1], [0, 2], [1, 4], [1, 5]])]);

function bits(i, n) { return i.toString(2).padStart(n, "0"); }
function multiply(a, b) {
  const digits = "IXZY";
  return [...a].map((p, i) => digits[digits.indexOf(p) ^ digits.indexOf(b[i])]).join("");
}
function flip(frame, label) {
  const probe = program.tests[label].pauli;
  return [...frame].filter((v, j) => v !== "I" && probe[j] !== "I" && v !== probe[j]).length % 2;
}
for (const limit of [1, 2]) {
  const req = { ...base, bridge_qubits: limit };
  const controller = program.controllers[limit];
  for (const name of ["trihex-6", "trihex-36"]) {
    const g = json("graphs/" + name);
    const h = hardware(g, g.el);
    const layout = profileLayout(h, code, req, program);
    assert.ok(layout);
    assert.equal(new Set(layout.bridge_profile.wires).size, 12);
    const primary = extractionCircuit(layout);
    assert.equal(basic.bridgeProfile({ layout }), layout.bridge_profile);
    assert.deepEqual(basic.build({ layout, graph: g }).circuit, primary);
    assert.deepEqual(primary.checks.map(c => c.label), program.checks);
    assert.equal(primary.flagCount, 7);
    assert.equal(primary.gates.at(-1).tick, 51);
    assert.equal(primary.gates.filter(g => g.qubits.length === 2).length, 51);
    const file = exportBridge(layout, g, primary, program);
    assert.deepEqual(file.protocol, { id: basic.id, name: basic.name });
    assert.deepEqual(file.pcm, program.rows);
    assert.equal(file.adaptive.limit, limit);
    assert.equal(Boolean(file.adaptive.probes["S2·S5"]), limit === 2);
    const probes = Object.values(program.tests).filter(t => t.flags <= limit);
    for (const circuit of [primary, ...probes.map(t => scheduledCircuit(layout, t.ops))]) {
      const used = new Set();
      for (const { tick, qubits: [a, b] } of circuit.gates) {
        if (b != null) assert.ok(h.adj[a].includes(b));
        for (const v of b == null ? [a] : [a, b]) {
          assert.ok(!used.has(tick + "," + v));
          used.add(tick + "," + v);
        }
      }
      for (const check of circuit.checks) {
        const row = Array(9).fill("I");
        for (const { q, pauli } of check.support) row[q] = pauli;
        assert.equal(row.join(""), program.tests[check.label].pauli);
      }
    }
    for (const mode of ["data", "circuit"]) {
      const table = decoderRows(primary, mode);
      assert.ok(table.length >= 28);
      assert.equal(table.filter(t => t.corrections.length > 1).length, 0);
    }
    const faulty = structuredClone(layout);
    faulty.bridge_of_stab[0].controls[0] = layout.data_of_qubit[1];
    assert.throws(() => checkLayout(h, code, req, faulty), /witness/);
  }
  for (const tweak of [{ distinct_ancilla: true }, { flags_per_ancilla: 1 }, { css: true }]) {
    assert.equal(profileLayout(hw, code, { ...req, ...tweak }, program), null);
  }
  assert.equal(profileLayout(hardware(json("graphs/grid-5x5")), code, req, program), null);
  // The same program can use a selectable coupler, but never two from
  // one AMO group, even when one of the gates belongs only to a probe.
  const { wires, required } = profileLayout(hw, code, req, program).bridge_profile;
  const links = required.map(e => e.map(v => wires.indexOf(v)));
  const [first, second, ...rest] = links;
  const pair = e => e.map(v => 7 * v + 10).join(" ");
  const allowed = hardware(graph(14, [second, ...rest]), pair(first) + " | 94 101");
  const mapped = profileLayout(allowed, code, req, program);
  assert.equal(mapped.active_couplers.length, 1);
  const conflict = hardware(graph(12, rest), pair(first) + " | " + pair(second));
  assert.equal(profileLayout(conflict, code, req, program), null);
  assert.equal(profileLayout(hw, matrix("4-2-2"), req, program), null);
  assert.throws(() => decodeBridge(program, limit, "10100000000000"), /Inconsistent/);
  assert.throws(() => decodeBridge(program, limit, "100"), /14 primary/);
  assert.equal(decodeBridge(program, limit, "10000000010001").delta, "IIYYIIIII");
  assert.equal(decodeBridge(program, limit, "00000000010001", [], "IIIIIIIIX").delta, "IIIIIIIII");
  let leaves = 0, depth = 0;
  // Walk every branch with and without a nontrivial physical Pauli frame.
  for (const [raw, start] of Object.entries(controller.roots)) {
    const frame = "XYZZIXIZY";
    const physical = [...raw].map((b, i) => i % 2 ? Number(b) ^ flip(frame, program.checks[i >> 1]) : b).join("");
    function follow(node, replies, framed) {
      const normal = () => decodeBridge(program, limit, raw, replies);
      const carried = () => decodeBridge(program, limit, physical, framed, frame);
      if (node < 0) {
        assert.throws(normal, /Inconsistent/);
        assert.throws(carried, /Inconsistent/);
        return;
      }
      const [label, status, count, result] = controller.nodes[node];
      const a = normal(), b = carried();
      for (const out of [a, b]) {
        assert.equal(out.status, status);
        assert.equal(out.count, count);
        assert.equal(out.time, 51 + replies.reduce((s, [k]) => s + program.tests[k].time, 0));
        assert.equal(out.twoQubit, 51 + replies.reduce((s, [k]) => s + program.tests[k].twoQubit, 0));
      }
      if (!label) {
        assert.equal(a.delta, result);
        assert.equal(b.delta, result);
        assert.equal(b.cumulative, multiply(frame, result));
        leaves++;
        depth = Math.max(depth, replies.length);
        return;
      }
      assert.equal(a.next, label);
      assert.equal(b.next, label);
      const nf = program.tests[label].flags;
      assert.ok(nf <= limit);
      for (const [j, child] of result.entries()) {
        const y = j >> nf, flags = bits(j % (1 << nf), nf);
        follow(child, [...replies, [label, y, flags]], [...framed, [label, y ^ flip(frame, label), flags]]);
      }
    }
    follow(start, [], []);
  }
  assert.equal(leaves, controller.histories);
  assert.equal(depth, controller.maxProbes);
  console.log("Cap", limit, "exhaustive histories", leaves, "max probes", depth);
}

// Trigger the real CaDiCaL terminator only after it has learned clauses.
// A second solve must finish the same native instance without adding CNF.
const square = hardware(json("graphs/grid-6x6"));
for (const [id, sharing, expected] of [["8-2-3", 3, "found"], ["12-3-3-s", 0, "none"]]) {
  const pcm = matrix(id);
  const req = { ...base, distinct_ancilla: !sharing, max_shared_ancilla: sharing };
  let now = 0, learned = 0, clauses = 0, native;
  const search = bridgeSatSearch(square, req, bridgeBounds(square, req), () => {
    assert.equal(native, undefined);
    native = createSolver();
    const add = native.addClause.bind(native);
    native.addClause = row => { clauses++; add(row); };
    native.setLearn(16, () => { if (++learned === 12) now = 100; });
    return native;
  });
  try {
    performance.now = () => now;
    assert.equal(search.solve(pcm, 100).status, "timeout");
    delete performance.now;
    assert(learned >= 12);
    assert.equal(native.disposed, false);
    const count = clauses;
    const out = search.solve(pcm, performance.now() + 15000);
    assert.equal(out.status, expected);
    if (out.layout) checkLayout(square, pcm, req, out.layout);
    assert.equal(search.stats.resumed, 1);
    assert.equal(clauses, count);
    assert(native.disposed);
  } finally {
    delete performance.now;
    search.dispose();
  }
}
console.log("Resumed live CaDiCaL after learning clauses, verified SAT and UNSAT.");

// Exercise the overall ranking contract, independent of WASM runtime speed.
// Simulate a short per-code slice expiring, then either time out globally
// or finish proving that every higher-ranked code was infeasible.
const originalFetch = globalThis.fetch;
const originalNow = performance.now;
try {
  let now = 0;
  performance.now = () => now;
  const catalog = ["16-4-4", "8-3-3", "9-3-3"].map(id => records.get(id));
  globalThis.fetch = async url => {
    const name = new URL(url).pathname;
    if (name.includes("place-weight-")) {
      return Response.json(catalog.filter(c => c.weight === (name.includes("4-5") ? 5 : 6)));
    }
    return new Response(readFileSync(new URL(url)));
  };
  for (const finish of [true, false]) {
    const events = [];
    let calls = 0, created = 0, disposed = 0;
    const res = await findBridgePcm(g, { ...base, el: g.el, timeout_secs: 3 }, {
      assetVersion: "test", report: e => events.push(e), planar: false, auto: true,
      createSolver: () => ({
        id: ++created,
        setTerminate(check) { this.expired = check; },
        addClause() { assert.equal(calls, 0); },
        dispose() { disposed++; },
        solve() {
          assert.equal(this.id, 1);
          assert.equal(this.expired(), false);
          if (++calls === 1) { now += 701; return "unknown"; }
          if (finish) return "unsatisfiable";
          now += 5000;
          return "unknown";
        },
      }),
    });
    assert.equal(res.status, "found");
    assert.equal(res.params.matrix, "8-3-3");
    assert.equal(res.params.proven_best, finish);
    assert.equal(events.filter(e => e.type === "incumbent").length, 1);
    assert.match(res.message, finish ? /Best placeable/ : /Optimality is not proven/);
    assert.equal(calls, 2);
    assert.equal(created, 1);
    assert.equal(disposed, 1);
    assert.equal(res.params.bridge_sat.resumed, 1);
  }
  // A partial CNF is unusable. An uncached or discarded solver must
  // start from scratch, never from the paused state of another PCM.
  const a = matrix("8-2-3"), b = matrix("8-3-3"), c = matrix("9-3-3");
  const native = [];
  const pool = bridgeSatSearch(hw, base, bounds, () => {
    const solver = {
      calls: 0, adds: 0, disposed: false,
      setTerminate(check) { this.expired = check; },
      addClause() {
        assert.equal(this.calls, 0);
        if (++this.adds === 1 && native.length === 1) now += 2;
      },
      solve() {
        assert(!this.disposed && !this.expired());
        this.calls++;
        now += 2;
        return "unknown";
      },
      dispose() { assert(!this.disposed); this.disposed = true; },
    };
    native.push(solver);
    return solver;
  }, 32768);
  try {
    const timeout = pcm => assert.equal(pool.solve(pcm, now + 1).status, "timeout");
    timeout(a);
    assert.equal(native[0].calls, 0);
    assert(native[0].disposed);
    timeout(a); timeout(b); timeout(c);
    assert.deepEqual(native.map(s => s.disposed), [true, false, false, true]);
    pool.prune(new Set([a]));
    assert(native[2].disposed);
    timeout(a); timeout(b);
    assert.deepEqual(native.map(s => s.calls), [0, 2, 1, 1, 1]);
    assert.equal(pool.stats.incomplete, 1);
    assert.equal(pool.stats.uncached, 1);
    assert.equal(pool.stats.resumed, 1);
    // A larger paused solver can be replaced by a smaller one. Its PCM
    // remains eligible and is re-encoded if tried again.
    pool.prune(new Set());
    const big = matrix("23-3-3");
    timeout(big);
    const firstBig = native.at(-1);
    assert(!firstBig.disposed);
    timeout(c);
    assert(firstBig.disposed);
    assert.equal(pool.stats.evicted, 1);
    timeout(big);
    assert.notEqual(native.at(-1), firstBig);
    assert.equal(native.at(-1).adds, firstBig.adds);
  } finally {
    pool.dispose();
    assert(native.every(s => s.disposed));
  }
  let released = 0;
  const broken = bridgeSatSearch(hw, base, bounds, () => ({
    setTerminate() {}, addClause() {}, solve() { throw Error("solver exception"); },
    dispose() { released++; },
  }));
  assert.throws(() => broken.solve(a, now + 1), /solver exception/);
  broken.dispose();
  assert.equal(released, 1);
  delete performance.now;
  globalThis.fetch = (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("timed out")), { once: true });
  });
  const expired = await findBridgePcm(g, { ...base, timeout_secs: 0.02 }, {
    assetVersion: "test", report() {}, createSolver, planar: false, auto: true,
  });
  assert.equal(expired.status, "timeout");
} finally {
  delete performance.now;
  assert.equal(performance.now, originalNow);
  globalThis.fetch = originalFetch;
}
console.log("Unknown, timeout, incumbent and optimality checks passed.");

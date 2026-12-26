// Verified [[9,3,3]] program. Its wire numbers are logical slots, never
// hardware IDs. Match every required edge, including all possible probes.
import { layoutForRoutes } from "./bridge-placement.js?v=sharing1";

let cached;
export async function bridgeProgram(signal) {
  signal?.throwIfAborted();
  if (cached) return cached;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, 30000);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const url = new URL("./bridge-933.json?v=20261223-placement1", import.meta.url);
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error("Could not load the adaptive decoder.");
    const program = await response.json();
    if (!program?.controllers || !program.tests) throw new Error("Incomplete adaptive decoder.");
    cached = program;
    return program;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export function profileLayout(hw, pcm, request, program, deadline = Infinity) {
  if ((request.max_shared_ancilla != null && request.max_shared_ancilla + 1 < pcm.m) ||
      request.distinct_ancilla || request.flags_per_ancilla || request.css ||
      !program.controllers[request.bridge_qubits] || program.rows.join() !== pcm.rows.join()) return null;
  const n = pcm.n;
  const tests = Object.values(program.tests).filter(t => t.flags <= request.bridge_qubits);
  const edges = new Set();
  const neighbors = Array.from({ length: n + 3 }, () => new Set());
  for (const ops of [program.primary, ...tests.map(t => t.ops)]) {
    for (const [, , , a, b] of ops) {
      if (b < 0) continue;
      neighbors[a].add(b);
      neighbors[b].add(a);
      edges.add([Math.min(a, b), Math.max(a, b)].join(":"));
    }
  }
  // Reserve optional couplers globally, even for mutually exclusive
  // measurement histories. Each logical edge is added once, on its second end.
  const adj = hw.adj.map(ns => new Set(ns));
  const groups = new Map(), active = new Set();
  for (const [i, group] of hw.groups.entries()) for (const edge of group) {
    if (!groups.has(edge)) groups.set(edge, []);
    groups.get(edge).push(i);
  }
  const wires = Array(neighbors.length).fill(-1);
  const taken = new Set();
  const order = [n, n + 1, n + 2, ...Array.from({ length: n }, (_, q) => q)
    .sort((a, b) => neighbors[b].size - neighbors[a].size)];
  function embed(i) {
    if (i === order.length) return true;
    if (performance.now() >= deadline) return false;
    const slot = order[i];
    const placed = [...neighbors[slot]].map(q => wires[q]).filter(v => v >= 0);
    const domain = placed.length ? adj[placed[0]] : hw.vertices;
    for (const v of domain) {
      if (taken.has(v) || adj[v].size < neighbors[slot].size || placed.some(u => !adj[v].has(u))) continue;
      const reserve = groups.size ? placed.flatMap(u =>
        groups.get(Math.min(u, v) + ":" + Math.max(u, v)) ?? []) : [];
      if (reserve.some(i => active.has(i)) || (reserve.length > 1 && new Set(reserve).size !== reserve.length)) continue;
      for (const g of reserve) active.add(g);
      wires[slot] = v;
      taken.add(v);
      if (embed(i + 1)) return true;
      for (const g of reserve) active.delete(g);
      taken.delete(v);
      wires[slot] = -1;
    }
    return false;
  }
  if (!embed(0)) return null;
  const routes = pcm.support.map((s, i) => {
    const ops = program.tests["S" + (i + 1)].ops;
    const [a] = ops.filter(g => g[5] === "s").map(g => wires[g[3]]);
    const [b] = ops.filter(g => g[5] === "f").map(g => wires[g[3]]);
    const controls = s.map(q => wires[ops.find(g => g[4] === q)[3]]);
    return { members: [a, b], edges: [[a, b]], controls };
  });
  const required = [...edges].map(key => key.split(":").map(s => wires[Number(s)]));
  return layoutForRoutes(hw, pcm, request, wires.slice(0, n), routes, routes.map(() => []), {
    bridge_profile: { limit: request.bridge_qubits, wires, required, primary: program.primary },
  });
}

function anticommutes(a, b) {
  let flip = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== "I" && b[i] !== "I" && a[i] !== b[i]) flip ^= 1;
  }
  return flip;
}

// Accept physical readouts, including when a classical Pauli frame is active.
// At no point is the actual residual error or an ideal syndrome required.
export function decodeBridge(program, limit, raw, replies = [], frame = "IIIIIIIII") {
  if (!/^[01]{14}$/.test(raw)) throw new Error("Enter all 14 primary readouts.");
  if (!/^[IXYZ]{9}$/.test(frame)) throw new Error("Enter nine Pauli letters in q1–q9 order.");
  const { nodes, roots } = program.controllers[limit];
  const bits = [...raw];
  for (const [i, label] of program.checks.entries()) {
    bits[2 * i + 1] = Number(bits[2 * i + 1]) ^ anticommutes(frame, program.tests[label].pauli);
  }
  let node = nodes[roots[bits.join("")]];
  let time = 51, twoQubit = 51;
  for (const [k, s, flags] of replies) {
    if (!node || !node[0] || k !== node[0]) throw new Error("Unexpected probe. Hold the frame.");
    const task = program.tests[k];
    if ((s !== 0 && s !== 1) || typeof flags !== "string" ||
        flags.length !== task.flags || /[^01]/.test(flags)) throw new Error("Invalid probe readouts.");
    const y = s ^ anticommutes(frame, task.pauli);
    node = nodes[node[3][parseInt(String(y) + flags, 2)]];
    time += task.time;
    twoQubit += task.twoQubit;
  }
  if (!node) throw new Error("Inconsistent with a single fault. Hold the frame and check the readouts.");
  const [next, status, count, result] = node;
  if (next) return { next, status, count, time, twoQubit };
  const p = "IXZY";
  const cumulative = [...frame].map((x, i) => p[p.indexOf(x) ^ p.indexOf(result[i])]).join("");
  return { status, count, time, twoQubit, delta: result, cumulative };
}

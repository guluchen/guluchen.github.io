import { hardware } from "./bridge-placement.js?v=20261222-bridge1";

// Interval flags use one directly connected syndrome ancilla per check.
// Rust revalidates the full placement, graph, CSS checks, rank and distances.
export function supportsBoris({ layout }) {
  if (!layout?.data_of_qubit || layout.bridge_of_stab || layout.bridge_profile) return false;
  let hasX = false, hasZ = false;
  for (let i = 0; i < layout.m; i++) {
    const x = layout.h_x?.[i]?.some(Boolean);
    const z = layout.h_z?.[i]?.some(Boolean);
    if (x === z) return false;
    hasX ||= x;
    hasZ ||= z;
  }
  return hasX && hasZ;
}

export function request(input, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const worker = new Worker(new URL("./boris-worker.js?v=20261222-ler2", import.meta.url), { type: "module" });
    function stop() {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    }
    function abort() {
      stop();
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => {
      stop();
      if (data.error) reject(new Error(data.error));
      else resolve(data.report);
    };
    worker.onerror = event => {
      stop();
      reject(new Error(event.message || "Could not start the circuit worker. Reload and try again."));
    };
    try {
      worker.postMessage(input);
    } catch (error) {
      stop();
      reject(error);
    }
  });
}

// Adapt the Rust layer schedule to the existing circuit inspector. Check
// indices in the display are X then Z. S labels retain the original PCM row.
export function mappedCircuit(report) {
  if (!report.mapping?.ok) return null;
  const { wires } = report.mapping;
  const data = wires.slice(0, report.n);
  const checks = [], gates = [];
  const count = report.orders.X.length + report.orders.Z.length;
  let tick = 0, flagCount = 0;
  for (const kind of ["X", "Z"]) {
    const sector = report.sectors[kind];
    const block = report.circuit[kind];
    const base = checks.length;
    const flagBasis = kind === "X" ? "Z" : "X";
    function gate(i, type, op, qs, bit) {
      const check = checks[base + i];
      check.firstGate ??= gates.length;
      gates.push({ kind: type, op, bit, check: base + i, tick, qubits: qs.map(q => wires[q]) });
      check.endGate = gates.length;
    }
    tick++;
    block.ancillas.forEach((a, i) => {
      const row = sector.check_rows[i];
      const label = `S${row + 1} · ${kind}`;
      const support = report.orders[kind][i].map(q => ({ q, vertex: data[q], pauli: kind }));
      checks.push({ label, row, ancilla: wires[a], flags: [], support });
      gate(i, "prepare", kind, [a]);
    });
    block.flags.forEach((f, k) => {
      const [i, a, b] = sector.flags[k];
      checks[base + i].flags.push({ vertex: wires[f], index: flagCount + k,
        label: `F${kind}${k + 1}`, interval: [a,b] });
      gate(i, "prepare", flagBasis, [f]);
    });
    for (const layer of block.layers) {
      tick++;
      for (const [a, b, i] of layer) gate(i, "control", "X", [a,b]);
    }
    tick++;
    block.ancillas.forEach((a, i) => gate(i, "measure", kind, [a], base + i));
    block.flags.forEach((f, k) => gate(sector.flags[k][0], "measure", flagBasis, [f], count + flagCount + k));
    flagCount += block.flags.length;
  }
  return { data, checks, gates, flagCount };
}

export function borisGraph(graph, el) {
  const { ids, groups } = hardware(graph, el);
  const amo_groups = groups.map(group => group.map(key => key.split(":").map(i => ids[Number(i)])));
  return { vertices: ids, edges: graph.edges, amo_groups };
}

export async function buildBoris({ layout, graph, graphEl, signal, orders }) {
  const input = { layout, graph: borisGraph(graph, graphEl()), orders };
  const report = await request(input, signal);
  const circuit = mappedCircuit(report);
  // Do not alter the original placement or the reservations seen by Basic.
  const overlay = circuit ? { ...layout, flags_of_stab: report.mapping.flags_of_stab,
    active_couplers: report.mapping.active_couplers } : null;
  const run = (options, cancel = signal) =>
    request({ ...input, orders: report.orders, flags: report.flags, ...options }, cancel);
  const initialGate = circuit?.checks.find(c => c.flags.length)?.firstGate;
  const replay = { ...input, orders: report.fallback?.requested_orders ?? report.orders };
  return { circuit, overlay, report, replay, run, initialGate };
}

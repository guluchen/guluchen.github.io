import { workerTask } from "./worker-task.js?v=20261223-resources1";
import { hardware } from "./hardware.js?v=20261223-resources1";

// Interval flags use one directly connected syndrome ancilla per check.
// Rust revalidates the full placement, graph, CSS checks, rank and distances.
export function directLayout(layout) {
  if (!layout?.data_of_qubit || layout.bridge_profile) return null;
  if (!layout.bridge_of_stab) return layout;
  // The solver may enable bridges and then choose only one-member groups.
  // Only these exact direct witnesses have the same fault model.
  const { bridge_of_stab: routes, ...direct } = layout;
  if (routes.length !== layout.m || !routes.every((r, i) => {
    const root = layout.ancilla_of_stab[i];
    const terms = layout.data_of_qubit.filter(v => layout.h_x[i][v] || layout.h_z[i][v]).length;
    return r.members.length === 1 && r.members[0] === root && !r.edges.length &&
      r.controls.length === terms && r.controls.every(v => v === root);
  })) return null;
  return direct;
}

export function borisUnavailable(layout, scheduling = "fixed") {
  const scheduled = scheduling !== "fixed";
  const css = scheduled ? "Requires a CSS placement with X and Z checks." :
    "Requires a direct CSS placement with X and Z checks.";
  if (scheduled && layout?.bridge_profile) return "Adaptive bridge profiles use Basic primary checks.";
  if (scheduled ? !layout?.data_of_qubit : !directLayout(layout)) return css;
  if (scheduled && layout.m > 128) return "Scheduled memory supports up to 128 checks.";
  let nx = 0, nz = 0;
  for (let i = 0; i < layout.m; i++) {
    const x = layout.h_x?.[i]?.some(Boolean);
    const z = layout.h_z?.[i]?.some(Boolean);
    if (x === z) return css;
    if (x) nx++;
    else nz++;
  }
  if (!nx || !nz) return css;
  if (layout.n > 128 || nx > 128 || nz > 128) return "Supports up to 128 data qubits and 128 checks per sector.";
  // A known overall distance outside [3,4] rules out at least one sector.
  // The engine still independently measures both sector distances.
  const d = layout.catalog_distance;
  if (d != null && d !== 3 && d !== 4) {
    return `This PCM has d = ${d}. Boris requires distance 3 or 4 in each sector.`;
  }
  if (layout.k === 0) return "A memory experiment needs at least one logical qubit.";
  if (layout.n - layout.k < 4) return "This code has too few independent checks for distance 3.";
  return null;
}

export function supportsBoris({ layout }, scheduling = "fixed") {
  return !borisUnavailable(layout, scheduling);
}

export function request(input, signal, onEvent) {
  return workerTask(new URL("./boris-worker.js?v=20261223-resources1", import.meta.url),
    input, { signal, onEvent, label: "circuit engine" });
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
    block.ancillas.forEach((a, i) => {
      const row = sector.check_rows[i];
      const label = `S${row + 1} · ${kind}`;
      const support = report.orders[kind][i].map(q => ({ q, vertex: data[q], pauli: kind }));
      checks.push({ label, row, ancilla: wires[a], flags: [], support });
    });
    block.flags.forEach((f, k) => {
      const [i, a, b] = sector.flags[k];
      checks[base + i].flags.push({ vertex: wires[f], index: flagCount + k,
        label: `F${kind}${k + 1}`, interval: [a,b] });
    });
    const batches = block.batches ?? [{
      checks: block.ancillas.map((_, i) => i), flags: block.flags.map((_, k) => k),
      start: 0, end: block.layers.length,
    }];
    for (const { checks: rows, flags, start, end } of batches) {
      tick++;
      for (const i of rows) gate(i, "prepare", kind, [block.ancillas[i]]);
      for (const k of flags) gate(sector.flags[k][0], "prepare", flagBasis, [block.flags[k]]);
      for (const layer of block.layers.slice(start, end)) {
        tick++;
        for (const [a, b, i] of layer) gate(i, "control", "X", [a,b]);
      }
      tick++;
      for (const i of rows) gate(i, "measure", kind, [block.ancillas[i]], base + i);
      for (const k of flags) gate(sector.flags[k][0], "measure", flagBasis, [block.flags[k]], count + flagCount + k);
    }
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
  const direct = directLayout(layout);
  if (!direct) throw new Error("Boris needs a direct CSS placement. Use Basic for routed bridge checks.");
  const input = { layout: direct, graph: borisGraph(graph, graphEl()), orders };
  const report = await request(input, signal);
  const circuit = mappedCircuit(report);
  // Do not alter the original placement or the reservations seen by Basic.
  const overlay = circuit ? { ...direct, flags_of_stab: report.mapping.flags_of_stab,
    active_couplers: report.mapping.active_couplers } : null;
  const run = (options, cancel = signal) =>
    request({ ...input, orders: report.orders, flags: report.flags, ...options }, cancel);
  const initialGate = circuit?.checks.find(c => c.flags.length)?.firstGate;
  const replay = { ...input, orders: report.fallback?.requested_orders ?? report.orders };
  return { circuit, overlay, report, replay, run, initialGate };
}

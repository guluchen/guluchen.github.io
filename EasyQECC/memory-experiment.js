import { extractionCircuit } from "./syndrome-circuit.js?v=20261222-bridge1";
import { borisGraph, request, supportsBoris } from "./boris-protocol.js?v=20261222-ler1";

export const basicId = "basic-syndrome-extraction";
export const borisId = "boris-ft";

// Both protocols use the same *physical location* error probability. Build
// from the original placement. The Boris overlay can reserve additional wires.
export async function compareMemory(context, settings, signal, run = request) {
  const { layout, graph, graphEl, orders, boris } = context;
  const { p, shots } = settings;
  if (!(p >= 0 && p <= 1) || !Number.isFinite(p)) throw new Error("Use a probability from 0 to 1.");
  if (!Number.isSafeInteger(shots) || shots < 1 || shots >= 2 ** 32) {
    throw new Error("Use a positive whole number of shots below 2³².");
  }
  const circuit = extractionCircuit(layout);
  if (!circuit) throw new Error("This placement has no Basic circuit.");
  const unavailable = {};
  async function experiment(id) {
    const runs = [];
    try {
      signal.throwIfAborted();
      let input;
      if (id === basicId) {
        input = { protocol: basicId, circuit };
      } else {
        if (!supportsBoris({ layout })) throw new Error("Requires a direct CSS placement with X and Z checks.");
        const setup = { layout, graph: borisGraph(graph, graphEl()), orders };
        const checked = boris ?? await run(setup, signal);
        if (!checked.mapping.ok) throw new Error(checked.mapping.reason || "No physical flag placement.");
        if (!checked.verified && !checked.fallback) throw new Error("Fault verification failed.");
        // A reduced-distance result is still a physical circuit. Replay the
        // original request to keep its selected order and distance evidence.
        input = checked.fallback
          ? { ...setup, orders: checked.fallback.requested_orders }
          : { ...setup, orders: checked.orders, flags: checked.flags };
      }
      for (const basis of ["X", "Z"]) {
        signal.throwIfAborted();
        const memory = { basis, rounds: 3, p, idle: true, sample: { shots, agree: 2, seed: 0, final: "decode" } };
        const request = { ...input, memory };
        const report = await run(request, signal);
        signal.throwIfAborted();
        if (id === borisId && ((!report.verified && !report.fallback) || !report.mapping?.ok)) {
          throw new Error(report.mapping?.reason || "Could not verify the physical circuit.");
        }
        const result = report.memory;
        const s = result?.sample;
        if (report.protocol.id !== id || !s || result.basis !== basis || result.p !== p ||
            result.rounds !== 3 || !result.idle || s.final !== "decode" || s.shots !== shots ||
            s.undecided || s.pass + s.logical + s.rejected !== shots) {
          throw new Error("Incomplete memory result. Reload the site and try again.");
        }
        runs.push({ request, report });
      }
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      unavailable[id] = error.message || String(error);
      return [];
    }
    return runs;
  }

  // At most two workers at a time. A failed Boris placement still leaves
  // the Basic measurements available on this graph.
  const runs = (await Promise.all([experiment(basicId), experiment(borisId)])).flat();
  return { schema: "EasyQECC-memory-comparison-v1", runs, unavailable };
}

export function resources(report, request) {
  if (report.protocol.id === basicId) {
    const flags = new Set(request.circuit.checks.flatMap(c => c.flags.map(f => f.vertex)));
    return { qubits: report.wires.length, flags: flags.size, layers: report.layers_per_round };
  }
  const { X, Z } = report.circuit;
  const reserved = request.layout.flags_of_stab;
  const used = report.mapping.flags_of_stab;
  const extra = used.flatMap((flags, i) => flags.filter(v => !reserved[i].includes(v)));
  return { qubits: new Set(report.mapping.wires).size, flags: used.flat().length,
    extra: extra.length, layers: 4 + X.layers.length + Z.layers.length };
}

export function wilson(logical, shots) {
  const z = 1.959963984540054;
  const p = logical / shots;
  const scale = 1 + z * z / shots;
  const mid = (p + z * z / (2 * shots)) / scale;
  const half = z / scale * Math.sqrt(p * (1 - p) / shots + z * z / (4 * shots * shots));
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

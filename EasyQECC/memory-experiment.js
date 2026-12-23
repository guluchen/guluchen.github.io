import { extractionCircuit, readoutsPerRound } from "./basic-circuit.js?v=20261223-resources1";
import { borisGraph, borisUnavailable, directLayout, request } from "./boris-protocol.js?v=20261223-resources1";
import { noiseOptions, matchesNoise } from "./memory-noise.js?v=20261223-resources1";

export const basicId = "basic-syndrome-extraction";
export const borisId = "boris-ft";

// Both protocols use the same error model for each operation. Build
// from the original placement. The Boris overlay can reserve additional wires.
export async function compareMemory(context, settings, signal, run = request, onPartial, onProgress) {
  const { layout, graph, graphEl, orders, boris } = context;
  const { shots, scheduling = "fixed", allocation } = settings;
  if (!["fixed", "repeat", "joint"].includes(scheduling)) throw new Error("Unknown scheduling mode.");
  const scheduled = scheduling !== "fixed";
  if (allocation && (!scheduled || layout?.bridge_profile)) {
    throw new Error("Choose Joint or Repeat on a placement without an adaptive profile.");
  }
  const physical = noiseOptions(settings);
  if (!Number.isSafeInteger(shots) || shots < 1 || shots >= 2 ** 32) {
    throw new Error("Use a positive whole number of shots below 2³².");
  }
  const circuit = extractionCircuit(layout);
  if (!circuit) throw new Error("This placement has no Basic circuit.");
  const unavailable = {};
  const reason = borisUnavailable(layout, scheduling);
  if (reason) unavailable[borisId] = reason;
  const readouts = readoutsPerRound(circuit);
  async function experiment(id) {
    const runs = [];
    try {
      signal.throwIfAborted();
      let input;
      if (id === basicId) {
        input = allocation ? { protocol: basicId, graph: borisGraph(graph, graphEl()), layout } :
          { protocol: basicId, circuit };
      } else {
        const setup = { layout: scheduled ? layout : directLayout(layout), graph: borisGraph(graph, graphEl()), orders };
        // Routed Boris is compiled by the physical scheduler. A preliminary
        // fixed Boris call would reject its tree before the search starts.
        // The original Boris overlay has already spent its flag budget.
        // Rebind intervals from the original placement when allocating.
        const checked = allocation ? null : boris ?? (scheduled ? null : await run(setup, signal));
        if (checked && !checked.mapping.ok) throw new Error(checked.mapping.reason || "No physical flag placement.");
        if (checked && !scheduled && !checked.verified && !checked.fallback) throw new Error("Fault verification failed.");
        input = !checked ? setup : checked.fallback
          ? { ...setup, orders: checked.fallback.requested_orders }
          : { ...setup, orders: checked.orders, flags: checked.flags };
      }
      const requests = ["X", "Z"].map(basis => {
        const sample = { shots, seed: 0, final: "decode" };
        const memory = { basis, rounds: 3, ...physical, idle: true, sample };
        if (allocation) memory.allocation = allocation;
        if (scheduled) memory.scheduling = scheduling;
        else sample.agree = 2;
        return { ...input, memory };
      });
      // Both bases share one optimization within the worker and remain
      // independently replayable. Preserve the original fixed-mode requests.
      const pair = scheduled ? await run({ schema: "EasyQECC-memory-comparison-v1",
        runs: requests.map(request => ({ request })) }, signal, event => {
          if (!signal.aborted && event.type === "allocation") onProgress?.(id, event);
        }) : null;
      for (const [i, request] of requests.entries()) {
        signal.throwIfAborted();
        const { basis } = request.memory;
        const report = scheduled ? pair?.runs?.[i]?.report : await run(request, signal);
        signal.throwIfAborted();
        if (scheduled && (report?.scheduling?.strategy !== scheduling ||
            report.scheduling.rounds?.length !== 3 || report.decoder?.kind !== "detector-history" ||
            (i && JSON.stringify(report.scheduling) !== JSON.stringify(runs[0].report.scheduling)))) {
          throw new Error("Missing or inconsistent three-round schedule. Reload and try again.");
        }
        if (id === borisId && ((!scheduled && !report.verified && !report.fallback) || !report.mapping?.ok)) {
          throw new Error(report.mapping?.reason || "Could not verify the physical circuit.");
        }
        const result = report.memory;
        const s = result?.sample;
        if (report.protocol.id !== id || !s || result.basis !== basis || !matchesNoise(result, physical) ||
            result.rounds !== 3 || !result.idle || s.final !== "decode" || s.shots !== shots ||
            s.undecided || s.pass + s.logical + s.rejected !== shots) {
          throw new Error("Incomplete memory result. Reload the site and try again.");
        }
        if (allocation) {
          const a = report.allocation;
          const best = a?.candidates?.[a.chosen];
          if (!a || !best || best.qubits !== report.wires.length ||
              best.qubits > a.limits.max_qubits || best.bridge_sites > a.limits.max_bridge_sites ||
              best.flag_sites > a.limits.max_flag_sites || a.candidates.length > a.limits.limit ||
              a.layout.flags_of_stab.some(row => row.length > a.limits.max_flags) ||
              a.layout.bridge_of_stab?.some(r => r.edges.length > a.limits.max_bridges) ||
              ["data_of_qubit", "ancilla_of_stab", "h_x", "h_z"].some(key =>
                JSON.stringify(layout[key]) !== JSON.stringify(a.layout[key])) ||
              (i && JSON.stringify(a) !== JSON.stringify(runs[0].report.allocation))) {
            throw new Error("Invalid physical allocation. Reload and try again.");
          }
        }
        if (id === basicId) {
          const actual = report.readouts_per_round;
          const selected = allocation ? extractionCircuit(report.allocation.layout) : circuit;
          const expected = allocation ? readoutsPerRound(selected) : readouts;
          if (!actual || Object.keys(expected).some(key =>
              JSON.stringify(actual[key]) !== JSON.stringify(expected[key])) ||
              result.flag_det?.length !== 3 ||
              result.flag_det.some(row => row.length !== selected.flagCount)) {
            throw new Error("Basic readouts differ from the circuit. Reload the site and try again.");
          }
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

  // Publish complete X/Z pairs independently. Preserve a deterministic
  // Basic-then-Boris export order no matter which finishes first.
  const ids = reason ? [basicId] : [basicId, borisId];
  const completed = new Map();
  const snapshot = () => ({
    schema: "EasyQECC-memory-comparison-v1",
    runs: ids.flatMap(id => completed.get(id) || []),
    unavailable: { ...unavailable },
  });
  await Promise.all(ids.map(async id => {
    const pair = await experiment(id);
    signal.throwIfAborted();
    completed.set(id, pair);
    if (pair.length && completed.size < ids.length) {
      onPartial?.(snapshot(), ids.find(other => other !== id));
    }
  }));
  return snapshot();
}

export function resources(report, request) {
  if (report.protocol.id === basicId || report.scheduling) {
    const usage = report.readouts_per_round ?? readoutsPerRound(request.circuit);
    const stats = { qubits: report.wires.length, flags: usage.flag_sites, flagBits: usage.flag_bits.length,
      bridges: usage.bridge_sites, bridgeBits: usage.bridge_bits.length, layers: report.layers_per_round };
    if (report.protocol.id === borisId) {
      const reserved = new Set(request.layout.flags_of_stab.flat());
      stats.extra = [...new Set(report.mapping.flags_of_stab.flat())].filter(v => !reserved.has(v)).length;
    }
    return stats;
  }
  const { X, Z } = report.circuit;
  const reserved = new Set(request.layout.flags_of_stab.flat());
  const used = new Set(report.mapping.flags_of_stab.flat());
  const extra = [...used].filter(v => !reserved.has(v));
  const depth = block => 2 * (block.batches?.length ?? 1) + block.layers.length;
  return { qubits: new Set(report.mapping.wires).size, flags: used.size,
    flagBits: report.mapping.flags_of_stab.flat().length, bridges: 0, bridgeBits: 0,
    extra: extra.length, layers: depth(X) + depth(Z) };
}

export function wilson(logical, shots) {
  const z = 1.959963984540054;
  const p = logical / shots;
  const scale = 1 + z * z / shots;
  const mid = (p + z * z / (2 * shots)) / scale;
  const half = z / scale * Math.sqrt(p * (1 - p) / shots + z * z / (4 * shots * shots));
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

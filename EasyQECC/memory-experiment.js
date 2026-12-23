import { extractionCircuit, readoutsPerRound } from "./basic-circuit.js?v=20261223-noise1";
import { borisGraph, borisUnavailable, directLayout, request } from "./boris-protocol.js?v=20261223-noise1";
import { noiseOptions, matchesNoise } from "./memory-noise.js?v=20261223-noise1";

export const basicId = "basic-syndrome-extraction";
export const borisId = "boris-ft";

// Both protocols use the same error model for each operation. Build
// from the original placement. The Boris overlay can reserve additional wires.
export async function compareMemory(context, settings, signal, run = request, onPartial) {
  const { layout, graph, graphEl, orders, boris } = context;
  const { shots } = settings;
  const physical = noiseOptions(settings);
  if (!Number.isSafeInteger(shots) || shots < 1 || shots >= 2 ** 32) {
    throw new Error("Use a positive whole number of shots below 2³².");
  }
  const circuit = extractionCircuit(layout);
  if (!circuit) throw new Error("This placement has no Basic circuit.");
  const unavailable = {};
  const reason = borisUnavailable(layout);
  if (reason) unavailable[borisId] = reason;
  const readouts = readoutsPerRound(circuit);
  async function experiment(id) {
    const runs = [];
    try {
      signal.throwIfAborted();
      let input;
      if (id === basicId) {
        input = { protocol: basicId, circuit };
      } else {
        const setup = { layout: directLayout(layout), graph: borisGraph(graph, graphEl()), orders };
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
        const memory = { basis, rounds: 3, ...physical, idle: true, sample: { shots, agree: 2, seed: 0, final: "decode" } };
        const request = { ...input, memory };
        const report = await run(request, signal);
        signal.throwIfAborted();
        if (id === borisId && ((!report.verified && !report.fallback) || !report.mapping?.ok)) {
          throw new Error(report.mapping?.reason || "Could not verify the physical circuit.");
        }
        const result = report.memory;
        const s = result?.sample;
        if (report.protocol.id !== id || !s || result.basis !== basis || !matchesNoise(result, physical) ||
            result.rounds !== 3 || !result.idle || s.final !== "decode" || s.shots !== shots ||
            s.undecided || s.pass + s.logical + s.rejected !== shots) {
          throw new Error("Incomplete memory result. Reload the site and try again.");
        }
        if (id === basicId) {
          const actual = report.readouts_per_round;
          if (!actual || Object.keys(readouts).some(key =>
              JSON.stringify(actual[key]) !== JSON.stringify(readouts[key])) ||
              result.flag_det?.length !== 3 ||
              result.flag_det.some(row => row.length !== circuit.flagCount)) {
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
  if (report.protocol.id === basicId) {
    const usage = report.readouts_per_round ?? readoutsPerRound(request.circuit);
    return { qubits: report.wires.length, flags: usage.flag_sites, flagBits: usage.flag_bits.length,
      bridges: usage.bridge_sites, bridgeBits: usage.bridge_bits.length, layers: report.layers_per_round };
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

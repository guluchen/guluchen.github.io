import { workerTask } from "./worker-task.js?v=20261223-resources1";
import { extractionCircuit, decoderRows } from "./syndrome-circuit.js?v=20261223-resources1";
import { supportsBoris, buildBoris } from "./boris-protocol.js?v=20261223-resources1";
import { showBoris } from "./boris-view.js?v=20261223-resources1";

// Builders receive a placement and its hardware graph. Each opts into its
// own lookup table and any compatible adaptive controller explicitly.
export const basicSyndromeExtraction = Object.freeze({
  id: "basic-syndrome-extraction",
  name: "Basic syndrome extraction",
  build: ({ layout }) => ({ circuit: extractionCircuit(layout) }),
  lookup: decoderRows,
  buildLookup: (circuit, mode, signal) =>
    workerTask(new URL("./decoder-worker.js?v=20261223-resources1", import.meta.url),
      { circuit, mode }, { label: "lookup table", signal }),
  bridgeProfile: ({ layout }) => layout.bridge_profile ?? null,
});

// Keep the default first. A builder with placement restrictions can supply
// supports({ layout, graph }) to omit itself on incompatible results.
export const borisFT = Object.freeze({
  id: "boris-ft",
  name: "Boris FT protocol",
  supports: supportsBoris,
  build: buildBoris,
  show: showBoris,
});

export const extractionProtocols = Object.freeze([basicSyndromeExtraction, borisFT]);

export function availableProtocols(layout, graph, protocols = extractionProtocols) {
  if (!layout || !graph) return [];
  return protocols.filter(p => !p.supports || p.supports({ layout, graph }));
}

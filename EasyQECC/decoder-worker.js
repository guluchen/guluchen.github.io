import { decoderRows } from "./syndrome-circuit.js?v=20261223-resources1";

// Propagating a fault through the remaining gates can be expensive.
// Keep lookup generation isolated from navigation and placement.
self.onmessage = ({ data }) => {
  try {
    if (data.type === "init") self.postMessage({ type: "ready" });
    else self.postMessage({ report: decoderRows(data.circuit, data.mode) });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};

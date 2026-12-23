// Shared Rust entry point for Boris FT and Basic memory experiments.
import init, { boris_protocol } from "./pkg/boris/boris.js?v=20261223-resources1";

self.easyQeccAllocationProgress = (completed, limit) => {
  self.postMessage({ type: "event", event: { type: "allocation", completed, limit } });
};

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "init") {
      await init({ module_or_path: new URL("./pkg/boris/boris_bg.wasm?v=20261223-resources1", import.meta.url) });
      self.postMessage({ type: "ready" });
      return;
    }
    const report = JSON.parse(boris_protocol(JSON.stringify(data)));
    self.postMessage({ report });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};

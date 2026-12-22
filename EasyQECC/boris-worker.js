// Shared Rust entry point for Boris FT and Basic memory experiments.
import init, { boris_protocol } from "./pkg/boris/boris.js?v=20261222-ler1";

self.onmessage = async ({ data }) => {
  try {
    await init({ module_or_path: new URL("./pkg/boris/boris_bg.wasm?v=20261222-ler1", import.meta.url) });
    const report = JSON.parse(boris_protocol(JSON.stringify(data)));
    self.postMessage({ report });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};

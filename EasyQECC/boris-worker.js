// The same Rust entry point powers easyqecc-circuit boris --request.
import init, { boris_protocol } from "./pkg/boris/boris.js?v=20261222-boris2";

self.onmessage = async ({ data }) => {
  try {
    await init({ module_or_path: new URL("./pkg/boris/boris_bg.wasm?v=20261222-boris2", import.meta.url) });
    const report = JSON.parse(boris_protocol(JSON.stringify(data)));
    self.postMessage({ report });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};

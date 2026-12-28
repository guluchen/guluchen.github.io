// One worker per user-initiated replay. Only the input and backend cross
// this boundary. Timings, expected answers and benchmark IDs stay outside.
"use strict";
const asset = name => new URL("../" + name + "?v=ex2", self.location.href).href;
importScripts(asset("solver.js"));

onmessage = async ({data: {input, explicit}}) => {
  try {
    const engine = await createQuantumSMT({locateFile: asset});
    const call = (name, ...args) => {
      const address = engine.ccall("qsmt_" + name, "number", args.map(() => "string"), args);
      if (!address && name === "push") return null;
      if (!address) throw new Error("Empty solver response.");
      try { return JSON.parse(engine.UTF8ToString(address)); }
      finally { engine._qsmt_free(address); }
    };
    function verify() {
      const sigma = input.sigma || "";
      if (input.qpf) return call(explicit ? "matrix" : "solve", input.qpf, sigma);
      const initial = call("begin", JSON.stringify({...input.stream, matrix: explicit}), sigma);
      if (initial.status !== "READY") return initial;
      try {
        // This archive already stores the gate applications in wp order.
        // Each newline is an independent gate even when calls are batched.
        const gates = input.gates.trimEnd().split("\n");
        if (gates.length !== input.stream.count) throw new Error("Gate count mismatch.");
        let last = performance.now();
        for (let start = 0; start < gates.length; start += 256) {
          const next = Math.min(start + 256, gates.length);
          const problem = call("push", gates.slice(start, next).join("\n") + "\n");
          if (problem) return problem;
          const now = performance.now();
          if (now - last > 160) {
            postMessage({type: "progress", done: next, total: gates.length});
            last = now;
          }
        }
        return call("end");
      } finally { engine._qsmt_abort(); }
    }
    postMessage({type: "started"});
    const start = performance.now();
    const {status, message} = verify();
    postMessage({type: "done", status, message, ms: performance.now() - start});
  } catch {
    postMessage({type: "error"});
  }
};

/* EasyQECC Live Web Worker: Rust encode WASM + JS CaDiCaL (cadical-wasm). */

import { Cadical, createModule } from "./vendor/cadical-wasm/index.js";

import init, {
  setSatBridge,
  runSolve,
  cancelSolve,
  parseGraphEl,
} from "./studio/pkg/easyqecc_wasm.js?v=space1";

/** From `worker.js?v=…` so the wasm binary URL can be cache-busted with the page. */
const ASSET_V = new URL(import.meta.url).searchParams.get("v") || "0";

let ready = null;
let solver = null;
let cadicalMod = null;
let cancelled = false;
let deadlineMs = null;
let placementDeadlineMs = null;
let timedOut = false;
let solverFailure = null;

function pastDeadline() {
  return deadlineMs != null && performance.now() >= deadlineMs;
}

function ensureTerminate() {
  if (!solver) return;
  solver.setTerminate(() => {
    if (cancelled) return true;
    if (pastDeadline()) {
      timedOut = true;
      return true;
    }
    return false;
  });
}

function resetSolver() {
  if (solver) solver.dispose();
  solver = new Cadical(cadicalMod, { quiet: 1 });
  ensureTerminate();
  timedOut = false;
  deadlineMs = null;
}

function recordSolverFailure(stage, error) {
  solverFailure ??= `Browser solver failed ${stage}: ${String(error?.message || error)}`;
}

function wireBridge() {
  setSatBridge(
    () => {
      try {
        resetSolver();
      } catch (error) {
        recordSolverFailure("during initialization", error);
        throw error;
      }
    },
    (lits) => {
      if (solverFailure) return;
      try {
        solver.addClause(lits);
      } catch (error) {
        recordSolverFailure("while loading constraints", error);
      }
    },
    (assumps, conflicts) => {
      if (cancelled || solverFailure) return "unknown";
      if (pastDeadline()) {
        timedOut = true;
        try {
          solver.terminate();
        } catch (_) {
          /* ignore */
        }
        return "unknown";
      }
      const opts = {};
      if (conflicts != null) opts.conflicts = conflicts;
      if (assumps && assumps.length) {
        const a = [];
        for (let i = 0; i < assumps.length; i++) a.push(assumps[i]);
        opts.assumptions = a;
      }
      try {
        const status = solver.solve(opts);
        if (status === "unknown" && !cancelled && pastDeadline()) timedOut = true;
        return status;
      } catch (error) {
        recordSolverFailure("during CaDiCaL search", error);
        return "unknown";
      }
    },
    (lit) => {
      if (solverFailure) return false;
      try {
        return solver.value(lit);
      } catch (error) {
        recordSolverFailure("while reading the layout", error);
        return false;
      }
    },
    (ms) => {
      timedOut = false;
      deadlineMs = Math.min(performance.now() + Number(ms), placementDeadlineMs ?? Infinity);
    },
    () => {
      deadlineMs = null;
      // Do not clear timedOut here: Rust may still ask was_timed_out() after
      // the interrupting solve returns.
    },
    () => timedOut
  );
}

// SPACE, graph parsing and route compilation use only Rust. Keep the SAT
// runtime out of their startup and failure paths, including on mobile.
let satReady = null;
async function ensureReady(needsSAT = true) {
  ready ??= init({module_or_path: new URL(`./studio/pkg/easyqecc_wasm_bg.wasm?v=${ASSET_V}`, import.meta.url)});
  await ready;
  if (!needsSAT) return;
  satReady ??= (async () => {
    cadicalMod = await createModule({
      locateFile: (file) => {
        if (file.endsWith(".wasm")) {
          return new URL("./vendor/cadical-wasm/cadical.wasm", import.meta.url).href;
        }
        return file;
      },
    });
    wireBridge();
  })();
  await satReady;
}

function runBrowserSolve(request, report) {
  solverFailure = null;
  try {
    runSolve(JSON.stringify(request), (raw) => {
      if (!solverFailure) report(JSON.parse(raw));
    });
  } catch (error) {
    if (!(error instanceof WebAssembly.RuntimeError)) throw error;
    recordSolverFailure("in WebAssembly", error);
  }
  if (solverFailure) {
    report({ type: "error", code: "browser-solver-failure", message: solverFailure });
  }
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  try {
    if (msg.type === "init") {
      await ensureReady(!msg.rustOnly);
      self.postMessage({ type: "ready" });
      return;
    }
    if (msg.type === "cancel") {
      cancelled = true;
      cancelSolve();
      if (solver) {
        try {
          solver.terminate();
        } catch (_) {
          /* ignore */
        }
      }
      return;
    }
    if (msg.type === "parseGraph") {
      await ensureReady(false);
      const json = parseGraphEl(msg.id || "custom", msg.el || "");
      self.postMessage({ type: "graph", requestId: msg.requestId, graph: JSON.parse(json) });
      return;
    }
    if (msg.type === "solve") {
      const req = msg.request || {};
      const space = req.mode === "synth" && req.synth?.engine === "space";
      await ensureReady(!space && req.mode !== "plan");
      cancelled = false;
      timedOut = false;
      deadlineMs = null;
      const report = (event) => self.postMessage({ type: "event", event });
      if (req.mode === "synth") report({ type: "synth-start" });
      // The full QEC Challenge catalogue is distributed with the Pages site.
      // Bundled IDs and pasted matrices always use the Rust placement path.
      if (req.mode === "place" && (req.matrix === "qecchallenge:auto" ||
          (req.bridge_qubits && req.place_method !== "mixed" && req.matrix === "9-3-3" && !req.matrix_text))) {
        if (req.max_shared_ancilla!=null) {
          const limit=req.max_shared_ancilla;
          if (!Number.isInteger(limit) || limit<0 || limit>255 ||
              (req.distinct_ancilla!=null && req.distinct_ancilla!==(limit===0))) {
            throw Error("Invalid ancilla sharing settings.");
          }
          req.distinct_ancilla=limit===0;
        }
        const { findBestPcm } = await import("./auto-pcm.js?v=budget1");
        const graph = JSON.parse(parseGraphEl(req.graph, req.el));
        const result = await findBestPcm(graph, req, {
          assetVersion: ASSET_V,
          report,
          createSolver: () => new Cadical(cadicalMod, { quiet: 1 }),
          solve(candidate) {
            let outcome;
            placementDeadlineMs = performance.now() + candidate.timeout_secs * 1000;
            try {
              runBrowserSolve(candidate, (event) => {
                if (["done", "error", "cancelled"].includes(event.type)) outcome = event;
              });
              return outcome;
            } finally {
              placementDeadlineMs = null;
            }
          },
        });
        report(result);
      } else {
        if (req.mode === "place" && req.matrix === "9-3-3" && !req.matrix_text) {
          if (req.css) {
            report({ type: "done", status: "none", message: "This PCM is not CSS. Clear CSS stabilizers to use it." });
            self.postMessage({ type: "solveDone" });
            return;
          }
          const pcm = await fetch(new URL("./pcm/matrices/9-3-3.pcm", import.meta.url));
          if (!pcm.ok) throw new Error("Could not load the [[9,3,3]] PCM.");
          req.matrix_text = await pcm.text();
        }
        runBrowserSolve(req, event => {
          if(req.mode==="place" && req.matrix==="9-3-3" && event.status==="found") {
            event.params={...event.params,matrix:req.matrix,
              attribution:req.matrix_text?.match(/^# QEC Challenge attribution (.+)$/m)?.[1]};
          }
          report(event);
        });
      }
      self.postMessage({ type: "solveDone" });
      return;
    }
  } catch (e) {
    self.postMessage({
      type: "error",
      requestId: msg.requestId,
      message: String(e && e.message ? e.message : e),
    });
  }
};

/* EasyQECC Live Web Worker: Rust encode WASM + JS CaDiCaL (cadical-wasm). */

import { Cadical, createModule } from "./vendor/cadical-wasm/index.js";
import { AUTO_PCM, findBestPcm } from "./auto-pcm.js?v=20261213-auto-pcm-min-k-d";
import init, {
  setSatBridge,
  runSolve,
  cancelSolve,
  parseGraphEl,
} from "./pkg/easyqecc_wasm.js";

/** From `worker.js?v=…` so the wasm binary URL can be cache-busted with the page. */
const ASSET_V = new URL(import.meta.url).searchParams.get("v") || "0";

let ready = null;
let solver = null;
let cadicalMod = null;
let cancelled = false;
let deadlineMs = null;
let placementDeadlineMs = null;
let timedOut = false;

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
  if (solver) {
    try {
      solver.dispose();
    } catch (_) {
      /* ignore */
    }
  }
  solver = new Cadical(cadicalMod, { quiet: 1 });
  ensureTerminate();
  timedOut = false;
  deadlineMs = null;
}

function wireBridge() {
  setSatBridge(
    () => {
      resetSolver();
    },
    (lits) => {
      const arr = [];
      for (let i = 0; i < lits.length; i++) arr.push(lits[i]);
      solver.addClause(arr);
    },
    (assumps) => {
      if (cancelled) return "unknown";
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
      if (assumps && assumps.length) {
        const a = [];
        for (let i = 0; i < assumps.length; i++) a.push(assumps[i]);
        opts.assumptions = a;
      }
      const status = solver.solve(opts);
      // If CaDiCaL returned unknown after the wall deadline, mark timeout even
      // when the terminate callback was late to fire.
      if (status === "unknown" && (cancelled || pastDeadline() || timedOut)) {
        if (!cancelled && (pastDeadline() || timedOut)) timedOut = true;
      }
      return status;
    },
    (lit) => solver.value(lit),
    (ms) => {
      timedOut = false;
      deadlineMs = Math.min(performance.now() + Number(ms), placementDeadlineMs ?? Infinity);
      ensureTerminate();
    },
    () => {
      deadlineMs = null;
      // Do not clear timedOut here: Rust may still ask was_timed_out() after
      // the interrupting solve returns.
    },
    () => timedOut
  );
}

async function ensureReady() {
  if (ready) return ready;
  ready = (async () => {
    cadicalMod = await createModule({
      locateFile: (file) => {
        if (file.endsWith(".wasm")) {
          return new URL("./vendor/cadical-wasm/cadical.wasm", import.meta.url).href;
        }
        return file;
      },
    });
    // Query string forces browsers/CDNs to fetch the wasm that matches this page build.
    await init(new URL(`./pkg/auto-pcm/easyqecc_wasm_bg.wasm?v=${ASSET_V}`, import.meta.url));
    wireBridge();
  })();
  return ready;
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  try {
    if (msg.type === "init") {
      await ensureReady();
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
      await ensureReady();
      const json = parseGraphEl(msg.id || "custom", msg.el || "");
      self.postMessage({ type: "graph", requestId: msg.requestId, graph: JSON.parse(json) });
      return;
    }
    if (msg.type === "solve") {
      await ensureReady();
      cancelled = false;
      timedOut = false;
      deadlineMs = null;
      const req = msg.request || {};
      const report = (event) => self.postMessage({ type: "event", event });
      if (req.mode === "place" && req.matrix === AUTO_PCM) {
        const graph = JSON.parse(parseGraphEl(req.graph, req.el));
        const result = await findBestPcm(graph, req, {
          assetVersion: ASSET_V,
          report,
          solve(candidate) {
            let outcome;
            placementDeadlineMs = performance.now() + candidate.timeout_secs * 1000;
            try {
              runSolve(JSON.stringify(candidate), (raw) => {
                const event = JSON.parse(raw);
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
        runSolve(JSON.stringify(req), (raw) => report(JSON.parse(raw)));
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

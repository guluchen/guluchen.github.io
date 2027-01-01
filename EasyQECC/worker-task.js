// A worker belongs to one task, including its startup. Never carry solver
// state, an invalidated WASM instance or a rejected promise into the next run.
export function workerTask(url, input, {
  label, signal, onEvent, budget = 0, perSize = false, startup = 30000,
} = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(url, { type: "module" });
    let timer;
    let closed = false;
    let ready = false;
    function finish(error, value) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    }
    function cancel() {
      finish(signal.reason || new DOMException("Cancelled", "AbortError"));
    }
    function deadline(ms, message) {
      clearTimeout(timer);
      if (!ms) return;
      // Avoid integer overflow for very large user-specified time limits.
      const end = performance.now() + ms;
      function check() {
        const left = end - performance.now();
        if (left > 0) timer = setTimeout(check, Math.min(2147483647, left));
        else finish(new DOMException(message, "TimeoutError"));
      }
      check();
    }
    function watchSolve() {
      // CaDiCaL has its own cooperative timeout. An independent main-thread
      // timer also covers synchronous encoding and unresponsive WASM.
      deadline(budget ? budget + 2500 : 0,
        `${label} exceeded the time limit. The result is unknown. You can run again.`);
    }
    function post(data) {
      try { worker.postMessage(data); }
      catch (error) { finish(error); }
    }
    signal?.addEventListener("abort", cancel, { once: true });
    worker.onerror = event => {
      event.preventDefault();
      finish(new Error(event.message || `Could not load ${label}. Check your connection and retry.`));
    };
    worker.onmessageerror = () => finish(new Error(`Could not read the ${label} response. Please retry.`));
    worker.onmessage = ({data}) => {
      if (closed) return;
      try {
        if (data.type === "error" || data.error) {
          finish(new Error(data.error || data.message || `${label} failed.`));
        } else if (!ready && data.type === "ready") {
          ready = true;
          watchSolve();
          post(input);
        } else if (ready && data.type === "event" && data.event) {
          if (perSize && data.event.type === "attempt") watchSolve();
          onEvent?.(data.event);
          if (["error", "done", "cancelled"].includes(data.event.type)) finish(null, data.event);
        } else if (ready && data.type === "solveDone") {
          finish(new Error("The solver stopped without a result. Run again."));
        } else if (ready && (data.type === "graph" || "report" in data)) {
          finish(null, data.graph ?? data.report);
        } else {
          finish(new Error(`Unexpected ${label} response. Please retry.`));
        }
      } catch (error) {
        finish(error);
      }
    };
    deadline(startup, `Loading ${label} timed out. Check your connection and retry.`);
    const rustOnly = input.type === "parseGraph" || (input.type === "solve" &&
      (input.request?.mode === "plan" || input.request?.synth?.engine === "space"));
    post(rustOnly ? {type:"init",rustOnly:true} : {type:"init"});
  });
}

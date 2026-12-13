/** Best-first placement of exact-distance QEC Challenge matrices. */
export const AUTO_PCM = "qecchallenge:auto";

export function placementIndex(maxCheckWeight) {
  if (maxCheckWeight < 4) return null;
  if (maxCheckWeight < 5) return "weight-4";
  if (maxCheckWeight < 6) return "weight-4-5";
  return "weight-4-6";
}

export function eligibleMatrices(index, graph, request) {
  const degrees = graph.placement_degrees;
  const maximum = Math.max(0, ...degrees);
  const flags = request.flags_per_ancilla || 0;
  const available = Array.from({ length: maximum + 1 }, (_, threshold) =>
    degrees.filter((degree) => degree >= threshold).length
  );
  // Each check needs its data neighbors and flags. In distinct mode the
  // high-degree checks also need separate vertices at each degree threshold.
  return index.filter((code) => {
    const ancillas = request.distinct_ancilla ? code.m : 1;
    return code.k >= (request.auto_k_min ?? 1)
      && code.d >= (request.auto_d_min ?? 1)
      && code.n + ancillas + code.m * flags <= graph.n_vertices
      && code.weight + flags <= maximum
      && (!request.css || code.type === "CSS")
      && (!request.distinct_ancilla || code.checksAtLeast.every(
        (count, i) => count <= (available[i + 1 + flags] ?? 0)
      ));
  });
}

function done(status, message) {
  return { type: "done", status, message };
}

export async function findBestPcm(graph, request, { assetVersion, solve, report }) {
  if (!Array.isArray(graph.placement_degrees)
      || graph.placement_degrees.length !== graph.n_vertices) {
    throw new Error("The browser solver did not supply placement degrees. Reload the demo.");
  }
  const maximum = Math.max(0, ...graph.placement_degrees);
  const flags = request.flags_per_ancilla || 0;
  const maxCheckWeight = Math.max(0, maximum - flags);
  const indexName = placementIndex(maxCheckWeight);
  if (!indexName) {
    return done("none", `Maximum degree ${maximum} with ${flags} flags per ancilla allows check weight at most ${maxCheckWeight}. The catalog starts at weight 4.`);
  }

  const controller = new AbortController();
  const duration = (request.timeout_secs > 0 ? request.timeout_secs : 90) * 1000;
  const deadline = performance.now() + duration;
  const timer = setTimeout(() => controller.abort(), duration);
  const pool = {
    "weight-4": "weight 4",
    "weight-4-5": "weights 4 and 5",
    "weight-4-6": "weights 4 and 6",
  }[indexName];
  let pending = null;

  async function asset(path) {
    const response = await fetch(`pcm/${path}?v=${encodeURIComponent(assetVersion)}`, {
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Could not load ${path} (HTTP ${response.status}).`);
    return response;
  }

  function timedOut() {
    return done("timeout", pending
      ? `Time limit reached while deciding ${pending.id}. The highest-scoring placement is still undetermined.`
      : "Time limit reached before the highest-scoring placement could be determined.");
  }

  try {
    const index = await (await asset(`place-${indexName}.json`)).json();
    const candidates = eligibleMatrices(index, graph, request);
    const minimums = `k ≥ ${request.auto_k_min ?? 1}, d ≥ ${request.auto_d_min ?? 1}`;
    report({ type: "status", message: `Auto PCM · max degree ${maximum} · ${pool} · ${minimums} · ${candidates.length} eligible` });
    for (const [i, code] of candidates.entries()) {
      pending = code;
      if (performance.now() >= deadline) return timedOut();
      const score = (code.k * code.d ** 2 / code.n).toFixed(3);
      report({ type: "attempt", message: `Trying ${i + 1}/${candidates.length} · ${code.id} [[${code.n},${code.k},${code.d}]] · kd²/n ${score}` });
      const matrixText = await (await asset(`matrices/${encodeURIComponent(code.id)}.pcm`)).text();
      const remaining = deadline - performance.now();
      if (remaining <= 0) return timedOut();
      const result = solve({
        ...request,
        matrix: code.id,
        matrix_text: matrixText,
        timeout_secs: remaining / 1000,
      });
      if (result?.code === "browser-solver-failure") {
        return {
          ...result,
          message: `${result.message}. Placement of ${code.id} is still undetermined.`,
        };
      }
      if (performance.now() >= deadline) return timedOut();
      if (result?.type === "error" && result.message === "solver interrupted") {
        return done("interrupted", `CaDiCaL stopped before deciding ${code.id}. The highest-scoring placement is still undetermined.`);
      }
      if (result?.type === "done" && result.status === "none") continue;
      if (result?.type === "done" && result.status === "timeout") return timedOut();
      if (result?.type === "done" && result.status === "found") {
        return {
          ...result,
          message: `Best placeable PCM · ${code.id} [[${code.n},${code.k},${code.d}]] · weight ${code.weight} · kd²/n ${score}`,
          params: { ...result.params, matrix: code.id, auto_pcm: true },
        };
      }
      return result || { type: "error", message: `Placement status unavailable for ${code.id}.` };
    }
    return done("none", `No PCM with ${minimums} fits the graph and selected placement constraints.`);
  } catch (error) {
    if (controller.signal.aborted) return timedOut();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Best-first placement of exact-distance QEC Challenge matrices. */
import { PLANAR_HARDWARE } from "./planar-hardware.js?v=grid20";
import { extendedIndexes, matrixReader, placementIndexRows } from "./extended-pcm.js?v=grid20";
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
  // Count slots, including flags shared by different subsets of checks.
  const capacity = 1 + (request.max_shared_ancilla ?? (request.distinct_ancilla ? 0 : Infinity));
  return index.filter((code) => {
    const ancillas = Math.max(1, Math.ceil(code.m / capacity));
    const flagSites = Math.max(flags, Math.ceil(code.m * flags / capacity));
    return code.k >= (request.auto_k_min ?? 1)
      && code.d >= (request.auto_d_min ?? 1)
      && code.n <= (request.auto_n_max ?? graph.n_vertices)
      && code.weight <= (request.auto_weight_max ?? maximum)
      && code.n + ancillas + flagSites <= graph.n_vertices
      && code.weight + flags <= maximum
      && (!request.css || code.type === "CSS")
      && (capacity >= code.m || code.checksAtLeast.every(
        (count, i) => count <= capacity * (available[i + 1 + flags] ?? 0)
      ));
  });
}

// The direct-centre overlap filter is used only on the original 4–6 indices.
const CATALOG_MAX_WEIGHT = 6;

function sharedNeighborsByWeight(graph, flags) {
  const degree = graph.placement_degrees;
  const vertexIndex = new Map(graph.vertices.map((id, index) => [id, index]));
  const neighbors = degree.map(() => new Set());
  for (const [a, b] of graph.edges) {
    const u = vertexIndex.get(a);
    const v = vertexIndex.get(b);
    neighbors[u].add(v);
    neighbors[v].add(u);
  }
  // Graph JSON lists hard edges. Any additional potential AMO edge at
  // either endpoint can add at most one to the size of the intersection.
  const extra = degree.map((d, v) => d - neighbors[v].size);
  const capacity = degree.map(d => Math.min(CATALOG_MAX_WEIGHT, d - flags));
  const shared = Array.from({ length: CATALOG_MAX_WEIGHT + 2 },
    () => new Uint8Array(CATALOG_MAX_WEIGHT + 2));

  for (let u = 0; u < degree.length; u++) {
    const a = capacity[u];
    if (a < 1) continue;
    for (let v = u + 1; v < degree.length; v++) {
      const b = capacity[v];
      if (b < 1) continue;
      const limit = Math.min(a, b);
      if (shared[a][b] >= limit) continue;

      const [small, large] = neighbors[u].size <= neighbors[v].size
        ? [neighbors[u], neighbors[v]] : [neighbors[v], neighbors[u]];
      let common = extra[u] + extra[v];
      for (const w of small) {
        if (common >= limit) break;
        if (large.has(w)) common++;
      }
      const bound = Math.min(limit, common);
      if (bound > shared[a][b]) shared[a][b] = shared[b][a] = bound;
    }
  }

  // A pair with more capacity can also host lighter checks.
  for (let a = CATALOG_MAX_WEIGHT; a >= 1; a--) {
    for (let b = CATALOG_MAX_WEIGHT; b >= 1; b--) {
      shared[a][b] = Math.max(shared[a][b], shared[a + 1][b], shared[a][b + 1]);
    }
  }
  return shared;
}

export function filterBySharedNeighbors(candidates, graph, request) {
  if (candidates.length === 0) return candidates;
  const flags = request.flags_per_ancilla || 0;
  const maximum = Math.max(0, ...graph.placement_degrees);
  const shared = sharedNeighborsByWeight(graph, flags);
  return candidates.filter(code => (code.checkOverlaps ?? []).every(([a, b, overlap]) =>
    overlap <= shared[a][b]
    // On a shared ancilla, the support union and one reusable flag set must fit.
    || (!request.distinct_ancilla && a + b - overlap + flags <= maximum)
  ));
}

export async function hasPrecomputedPlanarity(request) {
  if (!request.distinct_ancilla || !globalThis.crypto?.subtle) return false;
  if (!Object.hasOwn(PLANAR_HARDWARE, request.graph)) return false;
  // A graph with edited couplers must not inherit a preset's certificate.
  const input = new TextEncoder().encode(request.el);
  const digest = await crypto.subtle.digest("SHA-256", input);
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  return hash === PLANAR_HARDWARE[request.graph];
}

function done(status, message) {
  return { type: "done", status, message };
}

export async function findBestPcm(graph, request, { assetVersion, solve, report, createSolver }) {
  if (!Array.isArray(graph.placement_degrees)
      || graph.placement_degrees.length !== graph.n_vertices) {
    throw new Error("The browser solver did not supply placement degrees. Reload the demo.");
  }
  const routed = request.place_method === "tangled" || request.place_method === "mixed";
  if (request.bridge_qubits && !routed) {
    // A shared connected group need not satisfy the direct-center degree,
    // Tanner planarity, or pairwise common-neighbor bounds.
    const { findBridgePcm } = await import("./bridge-auto.js?v=budget1");
    return findBridgePcm(graph, request, {
      assetVersion, report, createSolver, auto: request.matrix === AUTO_PCM,
      planar: await hasPrecomputedPlanarity(request),
    });
  }
  const maximum = Math.max(0, ...graph.placement_degrees);
  const flags = request.flags_per_ancilla || 0;
  const routes = request.place_method ? await import("./studio/place-index.js?v=budget1") : null;
  const limits = routed ? routes.routeLimits(graph, request, 32) : null;
  const maxN = Math.min(graph.n_vertices - 1 - flags, request.auto_n_max ?? Infinity);
  const maxCheckWeight = Math.max(0, Math.min(routed ? Math.max(...limits) : maximum - flags,
    request.auto_weight_max ?? Infinity, maxN, routed ? 32 : 6));
  const indexName = placementIndex(maxCheckWeight);
  if (!indexName) {
    return done("none", `Maximum degree ${maximum} · ${flags} flags per check. The geometry and selected limits allow weight up to ${maxCheckWeight}. The catalog starts at weight 4.`);
  }

  const controller = new AbortController();
  const duration = (request.timeout_secs > 0 ? request.timeout_secs : 90) * 1000;
  const deadline = performance.now() + duration;
  const timer = setTimeout(() => controller.abort(), duration);
  const pool = {
    "weight-4": "weight 4",
    "weight-4-5": "weights 4 and 5",
    "weight-4-6": routed ? "weights 4 to " + maxCheckWeight : "weights 4 and 6",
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
    const planar = !routed && await hasPrecomputedPlanarity(request);
    const variant = planar ? `${indexName}-planar` : indexName;
    const loadIndex = name => placementIndexRows(asset, name);
    let candidates, skipped = 0;
    if (routed) {
      const [index, extra, high] = await Promise.all([
        loadIndex(variant),
        maxCheckWeight >= 6 ? loadIndex("weight-4-5") : [],
        extendedIndexes(asset, maxN, maxCheckWeight),
      ]);
      candidates = routes.rankedRoutes([index, extra, ...high], graph, request, limits);
    } else {
      const degreeEligible = eligibleMatrices(await loadIndex(variant), graph, request);
      candidates = filterBySharedNeighbors(degreeEligible, graph, request);
      skipped = degreeEligible.length - candidates.length;
    }
    const minimums = `k ≥ ${request.auto_k_min ?? 1}, d ≥ ${request.auto_d_min ?? 1}`;
    report({ type: "status", message: `Auto PCM · max degree ${maximum} · ${pool} · ${minimums} · ${candidates.length} eligible` });
    if (planar) report({ type: "status", message: "Planar hardware · using the precomputed planar PCM index." });
    if (skipped) report({ type: "status", message: `Shared-neighbor check skipped ${skipped} incompatible PCM candidates before SAT.` });
    const readText = matrixReader(asset);
    for (const [i, code] of candidates.entries()) {
      pending = code;
      if (performance.now() >= deadline) return timedOut();
      const score = (code.k * code.d ** 2 / code.n).toFixed(3);
      report({ type: "attempt", message: `Trying ${i + 1}/${candidates.length} · ${code.id} [[${code.n},${code.k},${code.d}]] · kd²/n ${score}` });
      const matrixText = await readText(code);
      const problem = routes?.capacityProblem(matrixText, {N:graph.n_vertices,degree:maximum});
      if (problem) {
        report({ type: "status", message: code.id+" skipped · "+problem });
        continue;
      }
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
          ...(routed ? { placement: { ...result.placement, d: code.d } }
                     : { layout: { ...result.layout, catalog_distance: code.d } }),
          message: `Best placeable PCM · ${code.id} [[${code.n},${code.k},${code.d}]] · weight ${code.weight} · kd²/n ${score}`,
          params: { ...result.params, matrix: code.id, auto_pcm: true,
            attribution: matrixText.match(/^# QEC Challenge attribution (.+)$/m)?.[1] },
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

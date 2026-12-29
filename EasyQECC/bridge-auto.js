import {
  hardware, readMatrix, bridgeBounds, fitsBridgeBudget, bridgeSatSearch, compactLayout, searchGroups, bridgeTimeout,
} from "./bridge-placement.js?v=resume1";
import { capacityProblem } from "./studio/place-index.js?v=budget1";
import { bridgeProgram, profileLayout } from "./bridge-profile.js?v=sharing1";
import { extendedIndexes, matrixReader, placementIndexRows } from "./extended-pcm.js?v=grid20";

const score = code => (code.k * code.d ** 2 / code.n).toFixed(3);
const rank = (a, b) => b.k * b.d ** 2 * a.n - a.k * a.d ** 2 * b.n || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const done = (status, message) => ({ type: "done", status, message });

export function bridgeCandidates(indexes, hw, bounds, req) {
  // The ordinary degree-six index omits weight five. Merge both pools and
  // deduplicate weight four, preserving exact kd²/n order and the ID tie-break.
  const all = new Map();
  for (const index of indexes) for (const code of index) {
    if (code.k < (req.auto_k_min ?? 1) || code.d < (req.auto_d_min ?? 1) ||
        code.n > (req.auto_n_max ?? hw.N) || code.weight > (req.auto_weight_max ?? bounds.max) ||
        (req.css && code.type !== "CSS") || !fitsBridgeBudget(code, hw, bounds, req)) continue;
    all.set(code.id, code);
  }
  return [...all.values()].sort(rank);
}

export async function findBridgePcm(graph, req, { assetVersion, createSolver, report, planar, auto }) {
  const extra = req.bridge_qubits;
  if (extra !== 1 && extra !== 2) throw new Error("Select one or two additional bridge qubits.");
  const phi = req.flags_per_ancilla ?? 0;
  if (!Number.isSafeInteger(phi) || phi < 0) throw new Error("Invalid flag count.");
  const duration = (req.timeout_secs > 0 ? req.timeout_secs : 90) * 1000;
  const deadline = performance.now() + duration;
  const hw = hardware(graph, req.el);
  const capacity = { N:hw.N, degree:Math.max(0,...hw.adj.map(row=>row.length)) };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), duration);
  const cache = new Map();
  let search;
  let best = null;
  const asset = async path => {
    const url = new URL(path, import.meta.url);
    url.searchParams.set("v", assetVersion);
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error("Could not load " + path + " (HTTP " + response.status + ").");
    return response;
  };
  const status = message => report({ type: "status", message });
  const pcmAsset = path => asset("pcm/" + path);
  const matrixText = matrixReader(pcmAsset);
  function result(proven) {
    if (!best) {
      const event = done("timeout", "Time limit reached. Bridge feasibility is still undetermined.");
      if (search) event.params = { bridge_sat: { ...search.stats } };
      return event;
    }
    const { code, layout } = best;
    const label = auto ? (proven ? "Best placeable PCM" : "Best PCM found") : "Placed PCM";
    const summary = auto ? code.id + " [[" + code.n + "," + code.k + "," + code.d +
      "]] · weight " + code.weight + " · kd²/n " + score(code) : code.id;
    const message = label + " · " + summary + (proven ? "" :
      " · Higher-ranked candidates remain undecided. Optimality is not proven.");
    return { ...done("found", message), layout, params: {
      matrix: code.id, auto_pcm: auto, bridge_qubits: extra, proven_best: auto && proven,
      bridge_sat: { ...search.stats },
      attribution: cache.get(code.id)?.attribution,
    } };
  }

  async function load(code) {
    if (!cache.has(code.id)) {
      const text = await matrixText(code);
      const pcm = readMatrix(text, auto ? code : null);
      pcm.attribution = text.match(/^# QEC Challenge attribution (.+)$/m)?.[1];
      cache.set(code.id, pcm);
    }
    return cache.get(code.id);
  }

  try {
    const bounds = bridgeBounds(hw, req, deadline);
    search = bridgeSatSearch(hw, req, bounds, createSolver);
    const sharing = req.distinct_ancilla ? "disjoint groups" :
      req.max_shared_ancilla == null ? "reuse after reset" : "up to " + (1 + req.max_shared_ancilla) + " checks per site";
    status("Bridge placement · up to " + extra + " extra per check · " + sharing +
      " · " + phi + (req.distinct_ancilla ? " dedicated" : " reusable") + " flags per check · maximum support " + bounds.max);
    let candidates;
    if (auto) {
      // The classic page requests its original 4–6 catalogue without a method.
      const maxN = Math.min(hw.N - 1 - phi, req.auto_n_max ?? Infinity);
      const cap = Math.min(bounds.max, maxN, req.auto_weight_max ?? Infinity,
        req.place_method === "bridge" ? 32 : 6);
      if (cap < 4) return done("none", "No PCM fits the selected limits. The catalogue starts at weight 4.");
      const names = cap === 4 ? ["4"] : cap === 5 ? ["4-5"] : ["4-6", "4-5"];
      const [original, high] = await Promise.all([
        Promise.all(names.map(part =>
          placementIndexRows(pcmAsset, "weight-" + part + (planar ? "-planar" : "")))),
        extendedIndexes(pcmAsset, maxN, cap, planar),
      ]);
      const indexes = [...original, ...high];
      candidates = bridgeCandidates(indexes, hw, bounds, req);
      status("Auto PCM · weights 4–" + cap + " · k ≥ " + (req.auto_k_min ?? 1) +
        ", d ≥ " + (req.auto_d_min ?? 1) + (req.auto_n_max ? ", n ≤ " + req.auto_n_max : "") +
        " · " + candidates.length + " eligible · ranked by kd²/n");
      if (planar) status("Planar hardware · disjoint connected groups preserve the planar PCM requirement.");
    } else {
      const id = req.matrix.split("/").at(-1);
      if (id !== "9-3-3") {
        const packed = await (await asset("bridge-examples.json")).json();
        if (!Object.hasOwn(packed, id)) throw new Error("Unknown example matrix.");
        cache.set(id, readMatrix(packed[id].join("\n")));
      }
      const pcm = await load({ id });
      if (req.css && !pcm.css) return done("none", "This PCM is not CSS. Clear CSS stabilizers to use it.");
      if (planar && req.distinct_ancilla && id === "9-3-3") {
        return done("none", "The [[9,3,3]] Tanner graph is nonplanar. Allow ancilla sharing to try a placement on this planar chip.");
      }
      const checksAtLeast = Array.from({ length: pcm.weight }, (_, j) => pcm.support.filter(s => s.length > j).length);
      if (!fitsBridgeBudget({ ...pcm, checksAtLeast }, hw, bounds, req)) {
        return done("none", "The PCM exceeds the connected support or available qubit budget.");
      }
      candidates = [{ id }];
    }

    let profileUnavailable = false;
    async function shortcut(code, pcm) {
      // Compact controllers can use a common helper on every check.
      if (req.distinct_ancilla || phi || (req.max_shared_ancilla != null && req.max_shared_ancilla + 1 < pcm.m)) return null;
      if (code.id === "9-3-3" && !profileUnavailable) {
        const program = await bridgeProgram(controller.signal).catch(error => {
          if (controller.signal.aborted) throw error;
          profileUnavailable = true;
          status("Verified controller unavailable. Continuing with general bridge placement.");
          return null;
        });
        const profile = program && profileLayout(hw, pcm, req, program, Math.min(deadline, performance.now() + 500));
        if (profile) return profile;
      }
      return compactLayout(hw, pcm, req, bounds);
    }

    // On large pools obtain a cheap, checked incumbent. It never removes any
    // higher-scoring candidate, and is never described as optimal on timeout.
    let stop = candidates.length;
    if (auto && stop > 8 && !req.distinct_ancilla && !phi) {
      for (let i = 0; i < stop; i++) {
        const code = candidates[i];
        if (code.id !== "9-3-3" && (code.n > bounds.max || hw.groups.length)) continue;
        const pcm = await load(code);
        const layout = await shortcut(code, pcm);
        if (layout) {
          best = { code, layout };
          stop = i;
          if (i) report({ type: "incumbent", layout, message:
            "Feasible · " + code.id + " · kd²/n " + score(code) + " · testing higher-ranked PCMs." });
          break;
        }
      }
    }
    let pending = candidates.slice(0, stop);
    let slice = hw.N > 60 ? 700 : 300;
    while (pending.length) {
      const retry = [];
      for (const [i, code] of pending.entries()) {
        if (performance.now() >= deadline) return result(false);
        report({ type: "attempt", message: (auto ?
          "Trying " + (i + 1) + "/" + pending.length + " · " + code.id + " · kd²/n " + score(code)
          : "Trying " + code.id) });
        const pcm = await load(code);
        if (performance.now() >= deadline) return result(false);
        if (auto && req.place_method) {
          const problem = capacityProblem(pcm.rows.join("\n"), capacity);
          if (problem) {
            status(code.id+" skipped · "+problem);
            continue;
          }
        }
        const quick = await shortcut(code, pcm);
        const until = pending.length === 1 ? deadline : Math.min(deadline, performance.now() + slice);
        // Sparse chips have few possible groups, often much faster to
        // enumerate than a global CNF. Keep the rest of the slice for SAT.
        const now = performance.now();
        const localMs = bounds.capacity[1] <= 4 && !req.distinct_ancilla ? 15000 : 100;
        const localEnd = now + Math.min(localMs, (until - now) * 0.65);
        const answer = quick ? { status: "found", layout: quick } :
          searchGroups(hw, pcm, req, bounds, localEnd) ??
          search.solve(pcm, until);
        if (answer.status === "found") {
          best = { code, layout: answer.layout };
          if (retry.length) report({ type: "incumbent", layout: answer.layout,
            message: "Feasible · " + code.id + " · " + retry.length + " higher-ranked candidates still open." });
          break;
        }
        if (answer.status === "interrupted") {
          return best ? result(false) : done("interrupted", "Bridge solver interrupted while deciding " + code.id + ".");
        }
        if (answer.status === "timeout") retry.push(code);
      }
      pending = retry;
      search.prune(new Set(retry.map(code => cache.get(code.id))));
      slice *= 4;
      if (pending.length && performance.now() < deadline) status("Revisiting " + pending.length + " undecided candidates.");
    }
    if (best) return result(true);
    return done("none", "No PCM fits the selected constraints with up to " + extra + " extra bridge qubits per check.");
  } catch (error) {
    if (controller.signal.aborted || bridgeTimeout(error)) return result(false);
    throw error;
  } finally {
    clearTimeout(timer);
    search?.dispose();
  }
}

/* EasyQECC · in-browser or local server synthesis. */
import { workerTask } from "./worker-task.js?v=20261223-placement1";
import { resetNoiseControls } from "./memory-noise.js?v=20261223-placement1";
import { syncMemoryAction } from "./memory-view.js?v=20261223-placement1";
import { createSyndromeView } from "./syndrome-view.js?v=20261223-placement1";

const COLORS = {
  bg: "#162028",
  edge: "#4a5c68",
  edgeOrtho: "#9eb4c2",
  edgeDiag: "#b88858",
  edgeUsed: "#e8eef2",
  gateFocus: "#80f4d6",
  unused: "#6a7a86",
  data: "#247882",
  ancX: "#2860a0",
  ancZ: "#b47828",
  anc: "#b47828",
  flag: "#2e8c46",
  bridge: "#8753a6",
  text: "#e8eef2",
};

const SESSION_KEY = "easyqecc-demo-live-v5";
/** Bump when static catalog/assets change so Pages CDN cannot serve stale JSON. */
const ASSET_V = "resume1";
const DEFAULT_PRESET_ID = "iqm-aphrodite-54";
const DEFAULT_PLACE_CODE = "examples/matrices/surface-9-1-3.pcm";
const AUTO_PCM = "qecchallenge:auto";
/** Default custom edge list (same as examples/graphs/grid-5x5.el). */
const DEFAULT_CUSTOM_EL = `# name: grid-5x5
# 5x5 grid 4-neighbor (row-major 0..24)
#
# xy 0 0.0 0.0
# xy 1 1.0 0.0
# xy 2 2.0 0.0
# xy 3 3.0 0.0
# xy 4 4.0 0.0
# xy 5 0.0 1.0
# xy 6 1.0 1.0
# xy 7 2.0 1.0
# xy 8 3.0 1.0
# xy 9 4.0 1.0
# xy 10 0.0 2.0
# xy 11 1.0 2.0
# xy 12 2.0 2.0
# xy 13 3.0 2.0
# xy 14 4.0 2.0
# xy 15 0.0 3.0
# xy 16 1.0 3.0
# xy 17 2.0 3.0
# xy 18 3.0 3.0
# xy 19 4.0 3.0
# xy 20 0.0 4.0
# xy 21 1.0 4.0
# xy 22 2.0 4.0
# xy 23 3.0 4.0
# xy 24 4.0 4.0
#
# --- hard edges ---
0 1
1 2
2 3
3 4
0 5
1 6
2 7
3 8
4 9
5 6
6 7
7 8
8 9
5 10
6 11
7 12
8 13
9 14
10 11
11 12
12 13
13 14
10 15
11 16
12 17
13 18
14 19
15 16
16 17
17 18
18 19
15 20
16 21
17 22
18 23
19 24
20 21
21 22
22 23
23 24
`;

const state = {
  /** "http" = local `easyqecc serve`; "wasm" = in-browser CaDiCaL. */
  backend: null,
  run: null,
  graphLoad: null,
  stoppingNative: null,
  bridgeRunning: false,
  bridgeMessage: "",
  fitBridge: true,
  /** Cached .el text for WASM Live (keyed by preset id). */
  graphEl: {},
  presets: [],
  jobId: null,
  jobCursor: 0,
  /** Hit targets from the last draw() for canvas edit (nodes/edges). */
  drawHit: null,
  /** { kind:"node"|"edge", ... } under the cursor while editable. */
  hoverHit: null,
  /**
   * Cached graph→canvas layout (scale/size). Hover redraws must reuse this;
   * recomputing from canvas minHeight feeds back and blows up node spacing.
   */
  drawGeom: null,
  // One editable workspace. Keep the existing session format across upgrades.
  live: {
    graph: null,
    layout: null,
    params: null,
    edited: false,
    stageHead: "Select a chip to begin",
    logHtml: "",
    pcmText: "",
    pcmHint: "Qubits & stabilizers indexed 1…n / 1…m",
    pcmHidden: true,
    presetId: null,
  },
};

const el = (id) => document.getElementById(id);

/** Top-bar status. The hint stays on one line; the full text is on the tooltip. */
function setModeHint(text) {
  const node = el("modeHint");
  if (!node) return;
  node.textContent = text;
  node.title = text;
  node.classList.remove("hidden");
}

function updateRunBadge() {
  el("runBadge").classList.toggle("hidden", !state.jobId);
}

function saveLiveSession() {
  try {
    const payload = {
      jobId: typeof state.jobId === "number" ? state.jobId : null,
      browserPending: !!state.run?.browser,
      jobCursor: state.jobCursor,
      live: {
        graph: state.live.graph,
        layout: state.live.layout,
        params: state.live.params,
        edited: state.live.edited,
        stageHead: state.live.stageHead,
        logHtml: state.live.logHtml,
        pcmText: state.live.pcmText,
        pcmHint: state.live.pcmHint,
        pcmHidden: state.live.pcmHidden,
        presetId: state.live.presetId || el("presetSelect")?.value || null,
      },
      form: {
        runMode: el("runMode")?.value,
        kMin: el("kMin")?.value,
        nFixed: el("nFixed")?.value,
        kFixed: el("kFixed")?.value,
        placeCode: el("placeCode")?.value,
        ...bridgeForm(),
        autoKMin: el("autoKMin")?.value,
        autoDMin: el("autoDMin")?.value,
        distanceMode: el("distanceMode")?.value,
        css: el("css")?.checked,
        distinct: el("distinct")?.checked,
        fpa: el("fpa")?.value,
        timeout: el("timeout")?.value,
        customEl: el("customEl")?.value,
      },
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch (_) {
    /* quota / private mode — ignore */
  }
}

function restoreLiveSession() {
  let raw;
  try {
    raw = sessionStorage.getItem(SESSION_KEY);
  } catch (_) {
    return null;
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function applyRestoredForm(form) {
  if (!form) return;
  if (form.runMode) el("runMode").value = form.runMode;
  if (form.kMin != null) el("kMin").value = form.kMin;
  if (form.nFixed != null) el("nFixed").value = form.nFixed;
  if (form.kFixed != null) el("kFixed").value = form.kFixed;
  if (form.placeCode && [...el("placeCode").options].some((o) => o.value === form.placeCode)) {
    el("placeCode").value = form.placeCode;
  }
  if (form.autoKMin != null) el("autoKMin").value = form.autoKMin;
  applyBridgeForm(form);
  if (form.autoDMin != null) el("autoDMin").value = form.autoDMin;
  if (form.distanceMode && [...el("distanceMode").options].some((o) => o.value === form.distanceMode)) {
    el("distanceMode").value = form.distanceMode;
  }
  if (form.css != null) el("css").checked = !!form.css;
  if (form.distinct != null) el("distinct").checked = !!form.distinct;
  if (form.fpa != null) el("fpa").value = form.fpa;
  if (form.timeout != null) el("timeout").value = form.timeout;
  el("customEl").value = preferCustomEl(form.customEl);
  syncTaskParams();
  syncCustomGraphUi();
}

/** True for empty / old triangle placeholder — not a real user graph. */
function isStaleCustomEl(text) {
  const t = (text || "").trim();
  if (!t) return true;
  if (/#\s*name:\s*my-chip/i.test(t)) return true;
  if (/^0\s+1\s*\n\s*1\s+2\s*\n\s*2\s+0\s*$/m.test(t) && !/#\s*xy\b/i.test(t)) return true;
  return false;
}

function preferCustomEl(text) {
  return isStaleCustomEl(text) ? DEFAULT_CUSTOM_EL : text;
}

function ensureCustomElDefault() {
  const box = el("customEl");
  if (!box) return;
  if (isStaleCustomEl(box.value)) box.value = DEFAULT_CUSTOM_EL;
}

/** Parse `# xy id x y` comments from an edge-list string → coords aligned to vertex order. */
function coordsFromElText(text, vertices) {
  if (!text || !vertices?.length) return null;
  const found = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^#\s*xy\s+(\d+)\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*$/i);
    if (!m) continue;
    found.set(Number(m[1]), [Number(m[2]), Number(m[3])]);
  }
  if (found.size !== vertices.length) return null;
  const coords = [];
  for (const id of vertices) {
    const xy = found.get(id);
    if (!xy) return null;
    coords.push(xy);
  }
  return coords;
}

/**
 * If the graph is an R×C 4-neighbor grid under row-major vertex ids 0..n-1,
 * return those lattice coordinates. Otherwise null (caller may use a circle).
 */
function inferRectGridCoords(g) {
  const n = g?.n_vertices | 0;
  if (n < 4 || !Array.isArray(g?.edges) || !Array.isArray(g?.vertices)) return null;
  // Contiguous 0..n-1 labeling only.
  for (let i = 0; i < n; i++) {
    if (g.vertices[i] !== i) return null;
  }
  const edgeSet = new Set();
  for (const e of g.edges) {
    const a = e[0];
    const b = e[1];
    if (a === b || a < 0 || b < 0 || a >= n || b >= n) return null;
    edgeSet.add(`${Math.min(a, b)}-${Math.max(a, b)}`);
  }
  const candidates = [];
  for (let cols = 2; cols * cols <= n; cols++) {
    if (n % cols === 0) {
      const rows = n / cols;
      candidates.push([rows, cols]);
      if (rows !== cols) candidates.push([cols, rows]);
    }
  }
  // Prefer near-square shapes first.
  candidates.sort((a, b) => Math.abs(a[0] - a[1]) - Math.abs(b[0] - b[1]));
  for (const [rows, cols] of candidates) {
    const need = new Set();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = r * cols + c;
        if (c + 1 < cols) need.add(`${v}-${v + 1}`);
        if (r + 1 < rows) need.add(`${v}-${v + cols}`);
      }
    }
    // Accept exact grid, or grid plus extra edges (e.g. diagonals).
    let ok = need.size > 0;
    for (const key of need) {
      if (!edgeSet.has(key)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const coords = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) coords.push([c, r]);
    }
    return coords;
  }
  return null;
}

function resolveGraphCoords(g, elText) {
  if (g?.coords && g.coords.length === g.n_vertices) return g.coords;
  const fromEl = coordsFromElText(elText || state.graphEl?.[g?.id] || el("customEl")?.value, g?.vertices);
  if (fromEl) return fromEl;
  const grid = inferRectGridCoords(g);
  if (grid) return grid;
  const coords = [];
  for (let i = 0; i < g.n_vertices; i++) {
    const ang = (Math.PI * 2 * i) / Math.max(g.n_vertices, 1) - Math.PI / 2;
    coords.push([Math.cos(ang), Math.sin(ang)]);
  }
  return coords;
}

function pcmFieldsFromLayout(layout) {
  if (!layout) {
    return {
      pcmText: "",
      pcmHint: "Qubits & stabilizers indexed 1…n / 1…m",
      pcmHidden: true,
    };
  }
  const rows = stabilizerPauliStrings(layout);
  return {
    // Stabilizers and code qubits both 1-based (matches X1Z2… Pauli strings).
    pcmText: rows.map((s, i) => `S${i + 1}:  ${s}`).join("\n"),
    pcmHint:
      `[[n=${layout.n}, k=${layout.k ?? layout.n - layout.m}, m=${layout.m}]] · qubits & stabilizers 1…${layout.n} / 1…${layout.m}` +
      (layout.css ? " · CSS" : ""),
    pcmHidden: false,
  };
}

let progressFrame = 0;
function liveLog(msg, cls = "info") {
  const line = document.createElement("div");
  line.className = cls;
  line.textContent = msg;
  state.live.logHtml += line.outerHTML;
  el("log").appendChild(line);
  if (!progressFrame) progressFrame = requestAnimationFrame(() => {
    progressFrame = 0;
    el("log").scrollTop = el("log").scrollHeight;
  });
  // Persist at lifecycle boundaries, not on every SAT attempt or PCM row.
  if (!state.run) saveLiveSession();
}

function clearLiveLog() {
  state.live.logHtml = "";
  el("log").textContent = "";
  saveLiveSession();
}

function setLiveGraph(graph, stageHead, presetId) {
  // A custom graph may change edges or coordinates without changing size.
  state.drawGeom = null;
  state.hoverHit = null;
  state.live.graph = graph;
  state.live.layout = null;
  state.live.params = null;
  state.live.edited = false;
  if (!state.bridgeRunning) state.bridgeMessage = "";
  syncBridgeProgress();
  state.live.stageHead = stageHead;
  state.live.presetId = presetId || el("presetSelect")?.value || state.live.presetId;
  Object.assign(state.live, pcmFieldsFromLayout(null));
  applyLiveToDom();
  saveLiveSession();
}

function setLiveLayout(layout, params) {
  state.live.layout = layout;
  state.live.edited = false;
  state.live.params = layout ? { ...state.run?.body, ...params, n:layout.n, m:layout.m } : null;
  if (state.live.params) {
    // The graph and PCM have their own files. Keep only the solver options.
    for (const key of ["el", "matrix_text", "graph"]) delete state.live.params[key];
  }
  syncBridgeProgress();
  Object.assign(state.live, pcmFieldsFromLayout(layout));
  renderPcmDom(layout);
  draw();
  saveLiveSession();
}

function applyLiveToDom() {
  el("stageHead").textContent = state.live.stageHead;
  el("log").innerHTML = state.live.logHtml;
  el("pcm").textContent = state.live.pcmText;
  el("pcmHint").textContent = state.live.pcmHint;
  el("pcmWrap").classList.toggle("hidden", state.live.pcmHidden);
  el("log").scrollTop = el("log").scrollHeight;
  syncEditGraphBtn();
  syncBridgeProgress();
  draw();
}

function syncEditGraphBtn() {
  const btn = el("editGraphBtn");
  if (!btn) return;
  const show = !!state.live.graph;
  btn.hidden = !show;
  btn.disabled = !show || !!state.run;
  el("nextRun").hidden = !show || !state.live.layout || !!state.run;
}

/** Serialize a loaded graph JSON (+ optional cached .el) into editable edge-list text. */
function graphToElText(g, preferredEl) {
  if (preferredEl && preferredEl.trim()) return preferredEl.replace(/\s+$/, "") + "\n";
  if (!g) return "";
  const name = g.name || g.id || "custom";
  const coords = resolveGraphCoords(g, null);
  const lines = [
    `# name: ${name}`,
    `# |V|=${g.n_vertices} |E|=${(g.edges || []).length}`,
    "#",
  ];
  for (let i = 0; i < (g.vertices || []).length; i++) {
    const id = g.vertices[i];
    const [x, y] = coords[i] || [0, 0];
    lines.push(`# xy ${id} ${Number(x).toFixed(6)} ${Number(y).toFixed(6)}`);
  }
  lines.push("#");
  lines.push("# --- hard edges ---");
  const edges = [...(g.edges || [])]
    .map(([a, b]) => [Math.min(a, b), Math.max(a, b)])
    .sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  for (const [a, b] of edges) lines.push(`${a} ${b}`);
  for (const group of g.amo_groups ?? []) lines.push("amo " + group.map(e => e.join(" ")).join(" | "));
  return lines.join("\n") + "\n";
}

async function editCurrentGraphAsCustom(opts = {}) {
  const { silent = false, focusEditor = true } = opts;
  const g = state.live.graph;
  if (!g) {
    liveLog("Load a chip first.", "bad");
    return;
  }
  const presetId = el("presetSelect").value;
  let sourceEl = null;
  if (presetId === "custom") {
    sourceEl = el("customEl").value;
  } else {
    sourceEl = state.graphEl[presetId] || state.graphEl[g.id] || g.el || null;
    if (!sourceEl && presetId && presetId !== "custom") {
      try {
        sourceEl = await fetch(`graphs/${presetId}.el?v=${ASSET_V}`).then((r) => {
          if (!r.ok) throw new Error(r.statusText);
          return r.text();
        });
        state.graphEl[presetId] = sourceEl;
      } catch (_) {
        /* fall through to reconstruct */
      }
    }
  }
  if (state.run || state.live.graph !== g) return;
  const text = graphToElText(g, sourceEl);
  el("presetSelect").value = "custom";
  el("customEl").value = text;
  syncCustomGraphUi();
  if (focusEditor) {
    el("customEl").focus();
    el("customEl").scrollTop = 0;
  }
  await previewCustomGraph();
  if (!silent) {
    liveLog(`Editing as custom edge list (from ${g.name || g.id || "graph"}). Click a node/edge to delete.`, "ok");
  }
  saveLiveSession();
}

function isCanvasGraphEditable() {
  return !!state.live.graph && !state.jobId && !state.bridgeRunning &&
    !(state.fitBridge && state.live.layout?.bridge_of_stab);
}

function distToSegment(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return Math.hypot(px - x0, py - y0);
  let t = ((px - x0) * dx + (py - y0) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}

function hitTestGraph(mx, my) {
  const hit = state.drawHit;
  if (!hit) return null;
  let bestNode = null;
  let bestNodeD = Infinity;
  for (const n of hit.nodes) {
    const d = Math.hypot(mx - n.x, my - n.y);
    if (d <= n.r + 4 && d < bestNodeD) {
      bestNode = n;
      bestNodeD = d;
    }
  }
  if (bestNode) return { kind: "node", id: bestNode.id, x: bestNode.x, y: bestNode.y, r: bestNode.r };
  let bestEdge = null;
  let bestEdgeD = Infinity;
    const lim = 12;
  for (const e of hit.edges) {
    const d = distToSegment(mx, my, e.x0, e.y0, e.x1, e.y1);
    if (d <= lim && d < bestEdgeD) {
      bestEdge = e;
      bestEdgeD = d;
    }
  }
  if (bestEdge) {
    return { kind: "edge", a: bestEdge.a, b: bestEdge.b, x0: bestEdge.x0, y0: bestEdge.y0, x1: bestEdge.x1, y1: bestEdge.y1 };
  }
  return null;
}

function elTextRemoveEdge(text, a, b) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const re = new RegExp(`^\\s*${lo}\\s+${hi}\\s*$`);
  const lines = text.split(/\r?\n/).filter((line) => !re.test(line.trim()));
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

function elTextRemoveNode(text, id) {
  const xyRe = new RegExp(`^#\\s*xy\\s+${id}\\b.*$`);
  const edgeRe = new RegExp(`^\\s*(?:${id}\\s+\\d+|\\d+\\s+${id})\\s*$`);
  const lines = text.split(/\r?\n/).filter((line) => {
    const t = line.trim();
    if (xyRe.test(t)) return false;
    if (edgeRe.test(t)) return false;
    return true;
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

async function applyEditedElText(text, note) {
  el("presetSelect").value = "custom";
  el("customEl").value = text.endsWith("\n") ? text : text + "\n";
  state.graphEl.custom = el("customEl").value;
  syncCustomGraphUi();
  state.hoverHit = null;
  setLiveLayout(null);
  await previewCustomGraph();
  if (note) liveLog(note, "ok");
  saveLiveSession();
}

async function deleteHitFromGraph(hit) {
  if (!hit || !isCanvasGraphEditable()) return;
  if (el("presetSelect").value !== "custom") {
    await editCurrentGraphAsCustom({ silent: true, focusEditor: false });
  }
  let text = el("customEl").value;
  if (hit.kind === "node") {
    text = elTextRemoveNode(text, hit.id);
    await applyEditedElText(text, `Deleted node ${hit.id} (and its couplers).`);
  } else if (hit.kind === "edge") {
    text = elTextRemoveEdge(text, hit.a, hit.b);
    await applyEditedElText(text, `Deleted edge ${hit.a}–${hit.b}.`);
  }
}

function canvasPointerPos(ev) {
  const canvas = el("graphCanvas");
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * (canvas.clientWidth || rect.width),
    y: ((ev.clientY - rect.top) / rect.height) * (canvas.clientHeight || rect.height),
  };
}

/** Compact PCM rows: X1X2, Z1Z3… (1-based code qubit indices). */
function stabilizerPauliStrings(layout) {
  if (!layout) return [];
  if (Array.isArray(layout.stabilizers) && layout.stabilizers.length) {
    return layout.stabilizers;
  }
  const n = layout.n || 0;
  const m = layout.m || 0;
  const map = layout.data_of_qubit || [];
  const out = [];
  for (let i = 0; i < m; i++) {
    let s = "";
    for (let q = 0; q < n; q++) {
      const v = map[q];
      const x = !!(layout.h_x?.[i]?.[v]);
      const z = !!(layout.h_z?.[i]?.[v]);
      const p = x && z ? "Y" : x ? "X" : z ? "Z" : null;
      if (p) s += `${p}${q + 1}`;
    }
    out.push(s || "I");
  }
  return out;
}

// Export the solved placement, independently of unsent form edits or a
// later Boris overlay. The edge list and dense PCM are native CLI inputs.
function downloadPlacement(kind) {
  const { graph, layout, params } = state.live;
  if (!graph || !layout) return;
  const graphId = graph.id || "custom";
  let type = "text/plain";
  let text;
  if (kind === "el") {
    text = graphToElText(graph, graph.el || state.graphEl[graphId]);
  } else if (kind === "pcm") {
    text = layout.h_x.map((row, i) => layout.data_of_qubit.map(v =>
      "IXZY"[Number(row[v]) + 2 * Number(layout.h_z[i][v])]).join("")).join("\n") + "\n";
  } else {
    type = "application/json";
    text = JSON.stringify({
      id: "easyqecc", status: "found", graph: graphId, vertex_ids: graph.vertices,
      params: params ?? {}, layout,
    }, null, 2) + "\n";
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], {type}));
  a.download = "easyqecc." + kind;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
for (const button of document.querySelectorAll("[data-placement-file]")) {
  button.addEventListener("click", () => downloadPlacement(button.dataset.placementFile));
}

function renderPcmDom(layout) {
  const f = pcmFieldsFromLayout(layout);
  el("pcmHint").textContent = f.pcmHint;
  el("pcm").textContent = f.pcmText;
  el("pcmWrap").classList.toggle("hidden", f.pcmHidden);
}

async function fetchResource(url, options = {}, format = "json") {
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  options.signal?.throwIfAborted();
  options.signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 30000);
  try {
    const r = await fetch(url, { ...options, signal: ctrl.signal });
    if (!r.ok) {
      const body = await r.json().catch(() => null);
      const error = new Error(body?.error || body?.message || r.statusText || `HTTP ${r.status}`);
      throw Object.assign(error, { status: r.status, body });
    }
    return await r[format]();
  } catch (error) {
    if (options.signal?.aborted) throw options.signal.reason;
    if (ctrl.signal.aborted) throw new Error("Request timed out. Check your connection and try again.");
    if (/failed to fetch|networkerror|load failed/i.test(String(error.message))) {
      throw new Error("Lost connection. Check your network and try again.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", cancel);
  }
}

function fetchJson(url, opts) {
  return fetchResource(url, opts);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function bridgeForm() {
  return {
    useBridge: el("useBridge").checked, bridgeLimit: el("bridgeLimit").value,
    autoNMax: el("autoNMax").value, autoWeightMax: el("autoWeightMax").value,
  };
}

function applyBridgeForm(form) {
  el("useBridge").checked = !!form.useBridge;
  el("bridgeLimit").value = form.bridgeLimit === "1" ? "1" : "2";
  el("autoNMax").value = form.autoNMax ?? "";
  el("autoWeightMax").value = form.autoWeightMax || "6";
}

function syncBridgeProgress() {
  const result = state.live.layout?.bridge_of_stab;
  const message = state.bridgeMessage || (result ? "Bridge placement available." : "");
  el("bridgeRunInfo").hidden = !message ||
    !el("useBridge").checked;
  el("bridgeRunStatus").textContent = message;
  el("bridgeRunStatus").hidden = message === el("runStatus").textContent;
  el("bridgeRunInfo").classList.toggle("quiet", el("bridgeRunStatus").hidden);
  // The actions and LER always refer to the solved placement. The form
  // can already contain the settings for a different run.
  el("resultActions").hidden = !state.live.layout;
  el("bridgeJump").hidden = !result;
  el("viewCircuit").hidden = !state.live.layout || !!result;
  el("memoryStale").hidden = !state.live.edited;
  syncMemoryAction();
  el("nextRun").hidden = !state.live.layout || !!state.run;
}

function syncRunControls() {
  // The submitted chip and form must stay paired with the returned layout.
  const locked = !!state.run || !!state.jobId || !state.backend;
  for (const id of ["presetSelect", "runMode", "kMin", "nFixed", "kFixed", "placeCode", "useBridge",
    "bridgeLimit", "autoNMax", "autoWeightMax", "bridgeSearchExample", "css", "distinct", "fpa", "timeout",
    "autoKMin", "autoDMin", "previewCustomBtn", "customEl", "distanceMode", "borisExample", "lerExample"]) {
    el(id).disabled = locked;
  }
  el("runBtn").disabled = locked;
  el("cancelBtn").disabled = !state.run;
  el("runStatusLine").hidden = false;
  syncEditGraphBtn();
  syncBridgeProgress();
}

function syncTaskParams() {
  const mode = el("runMode").value;
  const minN = mode === "search-min-n" || mode === "search-min-n-k2";
  el("searchParams").classList.toggle("hidden", mode !== "search");
  el("searchMinNHint").classList.toggle("hidden", !minN);
  if (minN) {
    const k = mode === "search-min-n-k2" ? 2 : 1;
    el("searchMinNHint").textContent =
      `Tries [[n,${k},d≥3]] with n = ${k + 1}, ${k + 2}, … until a layout fits.`;
  }
  el("fixedParams").classList.toggle("hidden", mode !== "fixed");
  el("placeParams").classList.toggle("hidden", mode !== "place");
  const autoPcm = mode === "place" && el("placeCode").value === AUTO_PCM;
  el("autoPcmParams").classList.toggle("hidden", !autoPcm);
  const bridge = el("useBridge").checked;
  el("bridgeParams").classList.toggle("hidden", !bridge);
  el("bridgeSearchExample").hidden = mode === "place";
  if (mode !== "place" && !el("css").checked && el("distanceMode").value === "cegar-distqldpc") {
    el("distanceMode").value = "cegar";
  }
  el("autoBridgeLimits").classList.toggle("hidden", !bridge || !autoPcm);
  el("sharingHint").textContent = el("distinct").checked
    ? "Each check has its own ancilla and flag sites. Clear Distinct ancillas to allow reuse."
    : "Different ancillas can share flags between checks. Shared sites are measured and reset before reuse.";
  el("flagLabel").textContent = bridge ? "Extra flags per check (φ)" : "Flags per ancilla (φ)";
  el("surfaceExamples").hidden = bridge;
  el("directFlagHint").classList.toggle("hidden", bridge);
  el("bridgeFlagHint").classList.toggle("hidden", !bridge);
  el("timeoutLabel").textContent = mode === "place" ? "Time limit (seconds per search)" : "Time limit (seconds per size)";
  syncBridgeProgress();
  el("distanceParams").classList.toggle("hidden", mode === "place");
}

function fillPresetSelect() {
  const sel = el("presetSelect");
  const prev = sel.value;
  sel.innerHTML = "";
  const groups = { vendor: "Vendor (superconducting)", azure: "Azure Quantum", archive: "Historical hardware", local: "Local lattices" };
  for (const g of Object.keys(groups)) {
    const optgroup = document.createElement("optgroup");
    optgroup.label = groups[g];
    for (const p of state.presets.filter((x) => x.group === g)) {
      const o = document.createElement("option");
      o.value = p.id;
      o.textContent = `${p.label}  (${p.n_qubits}q)`;
      optgroup.appendChild(o);
    }
    if (optgroup.childElementCount) sel.appendChild(optgroup);
  }
  const customOpt = document.createElement("option");
  customOpt.value = "custom";
  customOpt.textContent = "Custom edge list…";
  sel.appendChild(customOpt);
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
  syncCustomGraphUi();
}

function liveHintForBackend() {
  return state.backend === "http"
    ? "Using the local demo server (native CaDiCaL)."
    : "Runs in this browser with CaDiCaL WASM.";
}

// The hardware catalog is the only startup request. A failed fetch still
// leaves custom graphs available, and the user can reload the presets.
async function refreshCatalog() {
  let data;
  if (!state.backend && !location.hostname.endsWith(".github.io")) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1200);
    try {
      const r = await fetch("/api/presets?graphs_only=1", { signal: ctrl.signal });
      if (r.ok) data = await r.json();
    } catch (_) {
      // Pages and other file servers run the solver in the browser.
    } finally {
      clearTimeout(timer);
    }
  }
  state.backend = data?.presets ? "http" : "wasm";
  try {
    data ??= await fetchJson("presets.json?v=azure1");
    if (!Array.isArray(data.presets) || !data.presets.length) throw new Error("Missing graph list");
    state.presets = data.presets;
    el("retryCatalog").hidden = true;
  } catch (_) {
    el("retryCatalog").hidden = false;
    liveLog("Could not load presets. Retry or use a custom graph.", "bad");
  }
  fillPresetSelect();
  setModeHint(liveHintForBackend());
}

async function loadPresets(skipDefault = false) {
  await refreshCatalog();
  const hasSession = state.live.graph || state.jobId || state.live.layout || state.live.presetId;
  if (!skipDefault && state.presets.length && !hasSession) {
    const preferred = state.presets.find(p => p.id === DEFAULT_PRESET_ID) || state.presets[0];
    el("presetSelect").value = preferred.id;
    void loadGraph(preferred.id);
  }
}

function syncCustomGraphUi() {
  const custom = el("presetSelect").value === "custom";
  el("customGraphWrap").classList.toggle("hidden", !custom);
  if (custom) ensureCustomElDefault();
}

const solverWorker = () => new URL(`worker.js?v=${ASSET_V}`, window.location.href);

// A slow reply from a previously selected graph must never clear the next
// layout. The active search owns its exact graph and form snapshot.
async function loadGraph(id, run = null) {
  const custom = id === "custom";
  const text = run?.body.el ?? (custom ? el("customEl").value : "");
  if (!run && state.run) return;
  state.graphLoad?.abort();
  const controller = new AbortController();
  state.graphLoad = controller;
  const { signal } = controller;
  const cancel = () => controller.abort();
  run?.signal.addEventListener("abort", cancel, { once: true });
  const fresh = () => !signal.aborted && (!run || state.run === run);
  syncCustomGraphUi();
  if (!run) {
    updateRunStatus("");
    setLiveGraph(null, "Loading graph…", id);
  }
  try {
    let g;
    if (custom) {
      if (!text.trim()) {
        setLiveGraph(null, "Paste a custom edge list and Preview", id);
        return;
      }
      g = state.backend === "http"
        ? await fetchJson("/api/graphs/parse", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ el: text }), signal,
        })
        : await workerTask(solverWorker(), { type: "parseGraph", id, el: text },
          { label: "graph reader", signal, budget: 20000 });
      if (!fresh() || (!run && el("customEl").value !== text)) return;
      g.el = text;
      g.coords = resolveGraphCoords(g, text);
    } else {
      if (state.backend === "http") {
        try { g = await fetchJson(`/api/graphs/${id}`, { signal }); }
        catch (error) { if (!fresh()) return; }
      }
      g ??= await fetchJson(`graphs/${id}.json?v=${ASSET_V}`, { signal });
      if (!fresh()) return;
      if (!g.el && !state.graphEl[id]) {
        try {
          g.el = await fetchResource(`graphs/${id}.el?v=${ASSET_V}`, { signal }, "text");
        } catch (error) {
          if (!fresh()) return;
          if (run?.browser) throw error;
        }
      }
    }
    if (!fresh()) return;
    if (g.el) state.graphEl[id] = g.el;
    else if (state.graphEl[id]) g.el = state.graphEl[id];
    const links = /^(ionq|quantinuum)-/.test(id) ? "gate pairs"
      : id === "rigetti-cepheus-1-108q-azure" ? "design links" : "couplers";
    setLiveGraph(g, `${g.name || id}  ·  ${g.n_vertices} qubits  ·  ${g.edges.length} ${links}`, id);
    if (custom) {
      liveLog(`Loaded custom graph: ${g.n_vertices} qubits, ${g.edges.length} couplers.`, "ok");
      if (!coordsFromElText(text, g.vertices)) {
        liveLog(inferRectGridCoords({ ...g, coords: null })
          ? "No # xy layout in the edge list — drew as a rectangular grid."
          : "No # xy layout in the edge list — drew on a circle. Add # xy lines for a fixed layout.", "info");
      }
    }
    return g;
  } catch (error) {
    if (!fresh()) return;
    setLiveGraph(null, "Graph unavailable", id);
    if (run) throw error;
    updateRunStatus(error.message || String(error), true);
    liveLog(error.message || String(error), "bad");
  } finally {
    run?.signal.removeEventListener("abort", cancel);
    if (state.graphLoad === controller) state.graphLoad = null;
  }
}

function previewCustomGraph() {
  return loadGraph("custom");
}

function roleOfVertex(layout, v) {
  if (!layout) return { kind: "unused", label: String(v) };
  const q = (layout.data_of_qubit || []).indexOf(v);
  // Display indices are 1-based (same as PCM Pauli strings).
  if (q >= 0) return { kind: "data", label: `q${q + 1}` };
  if (layout.bridge_of_stab) {
    const active = syndromeView.activeCheck();
    if (active?.ancilla === v) return { kind: "anc", label: "A" };
    const bit = active?.flags.find(f => f.vertex === v);
    if (bit) return { kind: bit.bridge ? "bridge" : "flag", label: bit.label };
    if (layout.bridge_of_stab.some(r => r.members.includes(v)) ||
        layout.flags_of_stab.some(s => s.includes(v))) return { kind: "idle", label: "·" };
  }
  for (let i = 0; i < (layout.flags_of_stab || []).length; i++) {
    if ((layout.flags_of_stab[i] || []).includes(v)) {
      return { kind: "flag", label: syndromeView.flagLabel(v) || `F${i + 1}` };
    }
  }
  const stabs = [];
  (layout.ancilla_of_stab || []).forEach((a, i) => {
    if (a === v) stabs.push(i + 1);
  });
  if (stabs.length) {
    if (layout.css) {
      // Infer X/Z from h_x / h_z rows (internal 0-based index = label - 1).
      const types = stabs.map((lab) => {
        const i = lab - 1;
        const hx = (layout.h_x[i] || []).some(Boolean);
        const hz = (layout.h_z[i] || []).some(Boolean);
        if (hx && !hz) return "X";
        if (hz && !hx) return "Z";
        return "A";
      });
      const uniq = [...new Set(types)];
      if (uniq.length === 1 && uniq[0] === "X") return { kind: "ancX", label: `X${stabs.join(",")}` };
      if (uniq.length === 1 && uniq[0] === "Z") return { kind: "ancZ", label: `Z${stabs.join(",")}` };
    }
    return { kind: "anc", label: `A${stabs.join(",")}` };
  }
  return { kind: "unused", label: "·" };
}

function usedEdges(layout) {
  const set = new Set();
  if (!layout) return set;
  const add = (a, b) => {
    const u = Math.min(a, b);
    const v = Math.max(a, b);
    set.add(`${u}-${v}`);
  };
  if (layout.bridge_of_stab) {
    for (const [i, route] of layout.bridge_of_stab.entries()) {
      route.edges.forEach(([u, v]) => add(u, v));
      const data = layout.data_of_qubit.filter(v => layout.h_x[i][v] || layout.h_z[i][v]);
      data.forEach((v, j) => add(route.controls[j], v));
      for (const f of layout.flags_of_stab[i]) add(route.members[0], f);
    }
    for (const [a, b] of syndromeView.activeProfile()?.required || []) add(a, b);
    return set;
  }
  for (let i = 0; i < layout.m; i++) {
    const a = layout.ancilla_of_stab[i];
    for (let v = 0; v < layout.data.length; v++) {
      if ((layout.h_x[i] && layout.h_x[i][v]) || (layout.h_z[i] && layout.h_z[i][v])) {
        add(a, v);
      }
    }
    for (const f of layout.flags_of_stab?.[i] ?? []) add(a, f);
  }
  return set;
}

/** Classify coupler as orthogonal grid / diagonal / other from layout coords. */
function edgeKind(coords, ia, ib) {
  const [x0, y0] = coords[ia];
  const [x1, y1] = coords[ib];
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const eps = 1e-3;
  if (Math.abs(dx) < eps && dy > eps) return "ortho";
  if (Math.abs(dy) < eps && dx > eps) return "ortho";
  if (Math.abs(dx - dy) < eps && dx > eps) return "diag";
  // integer lattice neighbors (step 1)
  if (Math.abs(dx - 1) < eps && Math.abs(dy) < eps) return "ortho";
  if (Math.abs(dy - 1) < eps && Math.abs(dx) < eps) return "ortho";
  if (Math.abs(dx - 1) < eps && Math.abs(dy - 1) < eps) return "diag";
  return "other";
}

function measureStageViewport(canvas) {
  const stage = canvas.parentElement;
  const head = stage?.querySelector(".stage-head-row");
  // Clear canvas size overrides so stage reports the grid cell viewport, not
  // the previous content-sized minHeight (that feedback blew up scale on hover).
  const prevMinW = canvas.style.minWidth;
  const prevW = canvas.style.width;
  const prevMinH = canvas.style.minHeight;
  canvas.style.minWidth = "";
  canvas.style.width = "";
  canvas.style.minHeight = "";
  void stage?.offsetHeight;
  const viewW = stage?.clientWidth || canvas.clientWidth || 900;
  const viewH = Math.max(280, (stage?.clientHeight || 420) - (head?.offsetHeight || 48));
  canvas.style.minWidth = prevMinW;
  canvas.style.width = prevW;
  canvas.style.minHeight = prevMinH;
  return { viewW, viewH };
}

function drawGeomKey(g) {
  if (!g) return "";
  return [
    g.id || g.name || "",
    g.n_vertices,
    (g.edges && g.edges.length) || 0,
    state.live.layout ? "L" + (state.live.layout.active_couplers ?? []).join("/") : "0",
    state.fitBridge,
    syndromeView.activeProfile()?.wires.join(",") ?? "",
    window.devicePixelRatio || 1,
    Math.round(window.innerWidth),
    Math.round(window.innerHeight),
  ].join("|");
}

const syndromeView = createSyndromeView(() => draw(),
  g => graphToElText(g, g.el || state.graphEl[g.id]),
  g => resolveGraphCoords(g, g.el || state.graphEl[g.id]));

function draw() {
  syndromeView.update(state.live.layout, state.live.graph);
  const layout = syndromeView.activeLayout();
  const canvas = el("graphCanvas");
  const ctx = canvas.getContext("2d");
  const g = state.live.graph;

  if (!g) {
    state.drawHit = null;
    canvas.style.flex = "";
    canvas.style.height = "";
    state.drawGeom = null;
    canvas.style.cursor = "default";
    canvas.style.minWidth = "";
    canvas.style.width = "";
    canvas.style.minHeight = "";
    const dpr0 = window.devicePixelRatio || 1;
    const w0 = canvas.clientWidth || 900;
    const h0 = canvas.clientHeight || 640;
    canvas.width = Math.floor(w0 * dpr0);
    canvas.height = Math.floor(h0 * dpr0);
    ctx.setTransform(dpr0, 0, 0, dpr0, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w0, h0);
    return;
  }

  const key = drawGeomKey(g);
  let geom = state.drawGeom;
  if (geom?.key !== key || geom.graph !== g || geom.layout !== layout) geom = null;

  if (!geom) {
    canvas.style.flex = "";
    canvas.style.height = "";
    const visible = state.fitBridge && layout?.bridge_of_stab
      ? new Set([...layout.data_of_qubit, ...layout.bridge_of_stab.flatMap(r => r.members),
        ...layout.flags_of_stab.flat(), ...(syndromeView.activeProfile()?.wires || [])]) : null;
    el("bridgeFocus").textContent = visible ? `Full chip (${g.n_vertices})` : "Fit placement";
    el("bridgeFocus").setAttribute("aria-pressed", String(!!visible));
    const coords = resolveGraphCoords(g, state.graphEl?.[g.id] || state.graphEl?.custom);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [v, [x, y]] of coords.entries()) {
      if (visible && !visible.has(v)) continue;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const idToIndex = {};
    g.vertices.forEach((id, i) => { idToIndex[id] = i; });
    const count = visible?.size ?? g.n_vertices;
    const large = count > 60;
    // Keep couplers long enough to click; allow the stage to scroll if needed.
    const MIN_EDGE_PX = large ? 22 : 36;
    let minEdgeData = Infinity;
    const activeEdges = (layout?.active_couplers || []).map(([a, b]) => [g.vertices[a], g.vertices[b]]);
    const edges = [...g.edges, ...activeEdges].filter(([a, b]) => !visible ||
      (visible.has(idToIndex[a]) && visible.has(idToIndex[b])));
    for (const [a, b] of edges) {
      const ia = idToIndex[a];
      const ib = idToIndex[b];
      if (ia == null || ib == null) continue;
      const dx0 = coords[ia][0] - coords[ib][0];
      const dy0 = coords[ia][1] - coords[ib][1];
      minEdgeData = Math.min(minEdgeData, Math.hypot(dx0, dy0));
    }
    const pad = 28;
    const spanX = Math.max(maxX - minX, 1e-6);
    const spanY = Math.max(maxY - minY, 1e-6);
    const sEdge = Number.isFinite(minEdgeData) && minEdgeData > 1e-9
      ? MIN_EDGE_PX / minEdgeData
      : 0;
    const { viewW, viewH: fullHeight } = measureStageViewport(canvas);
    const viewH = visible ? Math.max(280, Math.min(fullHeight, window.innerHeight * 0.5)) : fullHeight;
    const sFit = Math.min((viewW - 2 * pad) / spanX, (viewH - 2 * pad) / spanY);
    const s = Math.max(sFit, sEdge);
    const contentW = Math.ceil(spanX * s + 2 * pad);
    const contentH = Math.ceil(spanY * s + 2 * pad + 36);
    canvas.style.minWidth = contentW > viewW ? `${contentW}px` : "";
    canvas.style.width = contentW > viewW ? `${contentW}px` : "";
    canvas.style.minHeight = `${Math.max(viewH, contentH)}px`;
    if (visible) {
      canvas.style.flex = "0 0 auto";
      canvas.style.height = canvas.style.minHeight;
    }
    void canvas.offsetHeight;
    const w = canvas.clientWidth || contentW;
    const h = canvas.clientHeight || contentH;
    const classified = [];
    for (const [a, b] of edges) {
      const ia = idToIndex[a];
      const ib = idToIndex[b];
      if (ia == null || ib == null) continue;
      classified.push({ a, b, ia, ib, kind: edgeKind(coords, ia, ib) });
    }
    const order = { diag: 0, other: 1, ortho: 2 };
    classified.sort((u, v) => order[u.kind] - order[v.kind]);
    const r = large
      ? Math.max(3.5, Math.min(7, 90 / Math.sqrt(count)))
      : Math.max(8, Math.min(16, 220 / Math.sqrt(count)));
    geom = {
      key,
      graph: g,
      layout,
      visible,
      coords,
      idToIndex,
      large,
      pad,
      minX,
      minY,
      spanX,
      s,
      w,
      h,
      contentW,
      contentH,
      viewW,
      classified,
      r,
      showLabels: !large && (!state.live.layout || g.n_vertices <= 40),
    };
    state.drawGeom = geom;
  } else {
    // Keep CSS size stable on hover redraws (do not re-measure / re-expand).
    canvas.style.minWidth = geom.contentW > geom.viewW ? `${geom.contentW}px` : "";
    canvas.style.width = geom.contentW > geom.viewW ? `${geom.contentW}px` : "";
    canvas.style.minHeight = `${Math.max(geom.h, geom.contentH)}px`;
  }

  const {
    coords, idToIndex, large, pad, minX, minY, spanX, s, w, h, classified, r, showLabels,
  } = geom;

  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, w, h);

  // Horizontally center when it fits; top-align always.
  const map = ([x, y]) => [
    pad + (x - minX) * s + Math.max(0, (w - 2 * pad) - spanX * s) / 2,
    pad + (y - minY) * s,
  ];

  const used = usedEdges(layout);
  const current = layout?.bridge_of_stab || layout !== state.live.layout ? syndromeView.activeLinks() : null;
  const focused = syndromeView.activeGate()?.qubits ?? [];
  const hover = state.hoverHit;
  const hitNodes = [];
  const hitEdges = [];

  for (const { a, b, ia, ib, kind } of classified) {
    const [x0, y0] = map(coords[ia]);
    const [x1, y1] = map(coords[ib]);
    hitEdges.push({ a, b, x0, y0, x1, y1 });
    const edgeKey = `${Math.min(ia, ib)}-${Math.max(ia, ib)}`;
    const isUsed = used.has(edgeKey);
    const isHover = hover?.kind === "edge" &&
      Math.min(hover.a, hover.b) === Math.min(a, b) &&
      Math.max(hover.a, hover.b) === Math.max(a, b);
    if (isHover) {
      ctx.strokeStyle = "#e85d4c";
      ctx.lineWidth = large ? 3.2 : 4.2;
    } else if (current?.has(edgeKey)) {
      ctx.strokeStyle = COLORS.edgeUsed;
      ctx.lineWidth = large ? 2.3 : 3;
    } else if (current) {
      ctx.strokeStyle = isUsed ? "#7996a8" : "#31424e";
      ctx.lineWidth = isUsed ? 1.6 : 1;
    } else if (isUsed) {
      ctx.strokeStyle = COLORS.edgeUsed;
      ctx.lineWidth = large ? 1.6 : 2.4;
    } else if (kind === "diag") {
      ctx.strokeStyle = COLORS.edgeDiag;
      ctx.lineWidth = large ? 1.1 : 1.8;
    } else if (kind === "ortho") {
      ctx.strokeStyle = COLORS.edgeOrtho;
      ctx.lineWidth = large ? 1.2 : 2.0;
    } else {
      ctx.strokeStyle = COLORS.edge;
      ctx.lineWidth = large ? 1.0 : 1.4;
    }
    const faint = !isHover && !isUsed && /^(ionq|quantinuum)-/.test(g.id);
    if (faint) ctx.globalAlpha = used.size ? 0.04 : 0.16;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    if (faint) ctx.globalAlpha = 1;
  }

  if (focused.length === 2 && focused.every(v => coords[v])) {
    const [start, end] = focused.map(v => map(coords[v]));
    ctx.strokeStyle = COLORS.gateFocus;
    ctx.lineWidth = large ? 4 : 5;
    ctx.beginPath();
    ctx.moveTo(...start);
    ctx.lineTo(...end);
    ctx.stroke();
  }

  for (let i = 0; i < g.n_vertices; i++) {
    if (geom.visible && !geom.visible.has(i)) continue;
    const [x, y] = map(coords[i]);
    const vid = g.vertices[i];
    hitNodes.push({ id: vid, x, y, r });
    const role = layout
      ? roleOfVertex(layout, i)
      : { kind: "unused", label: String(vid) };
    const isHover = hover?.kind === "node" && hover.id === vid;
    const isFocused = focused.includes(i);
    const fill =
      isHover ? "#e85d4c" :
      role.kind === "data" ? COLORS.data :
      role.kind === "flag" ? COLORS.flag :
      role.kind === "bridge" ? COLORS.bridge :
      role.kind === "idle" ? "#435364" :
      role.kind === "ancX" ? COLORS.ancX :
      role.kind === "ancZ" ? COLORS.ancZ :
      role.kind === "anc" ? COLORS.anc :
      COLORS.unused;
    ctx.beginPath();
    ctx.arc(x, y, isHover ? r + 2 : r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = isFocused ? COLORS.gateFocus : isHover ? "#ffd2cc" : COLORS.edgeUsed;
    ctx.lineWidth = isFocused ? 3 : large ? 0.6 : 1;
    ctx.stroke();
    if (showLabels || (state.live.layout && role.kind !== "unused") || isHover) {
      const label = large && role.kind === "unused" && !isHover ? "" : role.label;
      if (!label) continue;
      ctx.fillStyle = role.kind === "unused" && !isHover ? "#0e1419" : COLORS.text;
      ctx.font = `${Math.max(large ? 7 : 9, r * 0.7)}px "IBM Plex Mono", monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x, y);
    }
  }

  state.drawHit = { nodes: hitNodes, edges: hitEdges };
  canvas.style.cursor = isCanvasGraphEditable() && hover ? "pointer" : "default";

  // Compact legend for grid+diag readability
  if (classified.some((e) => e.kind === "diag")) {
    const lx = 16;
    let ly = h - 28;
    ctx.font = `12px "IBM Plex Sans", sans-serif`;
    ctx.strokeStyle = COLORS.edgeOrtho;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 22, ly); ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.textAlign = "left";
    ctx.fillText("grid", lx + 28, ly);
    ctx.strokeStyle = COLORS.edgeDiag;
    ctx.beginPath(); ctx.moveTo(lx + 70, ly); ctx.lineTo(lx + 92, ly); ctx.stroke();
    ctx.fillText("diagonal", lx + 98, ly);
  }
}

function startRun(body, browser, id = null) {
  const controller = new AbortController();
  const run = { body, browser, controller, signal: controller.signal, started: performance.now() };
  state.run = run;
  state.jobId = id ?? (browser ? "wasm" : "starting");
  if (id == null) state.jobCursor = 0;
  state.bridgeRunning = !!body.bridge_qubits;
  state.bridgeMessage = state.bridgeRunning ? "Preparing bridge placement…" : "";
  if (state.bridgeRunning) state.fitBridge = true;
  updateRunBadge();
  syncRunControls();
  updateRunStatus(id ? "Resuming search…" : "Preparing graph…");
  run.clock = setInterval(() => {
    if (state.run !== run) return;
    const seconds = Math.floor((performance.now() - run.started) / 1000);
    el("runElapsed").textContent = `${seconds}s`;
  }, 1000);
  saveLiveSession();
  return run;
}

function updateRunStatus(text, warning = false) {
  const status = el("runStatus");
  status.textContent = text;
  status.classList.toggle("warning", warning);
  el("bridgeRunStatus").hidden = el("bridgeRunStatus").textContent === text;
}

function finishRun(run) {
  clearInterval(run.clock);
  if (state.run !== run) return;
  state.run = null;
  state.jobId = null;
  state.jobCursor = 0;
  state.bridgeRunning = false;
  el("runElapsed").textContent = "";
  syncRunControls();
  updateRunBadge();
  saveLiveSession();
  setModeHint(liveHintForBackend());
}

async function runLiveWasm(run) {
  const { body, signal } = run;
  updateRunStatus("Loading solver…");
  return workerTask(solverWorker(), { type: "solve", request: body }, {
    signal, label: "solver", budget: body.timeout_secs * 1000,
    perSize: body.mode === "search" || body.mode === "search-min-n",
    onEvent: event => { if (state.run === run) handleEvent(event); },
  });
}

async function runLive() {
  if (state.run || !state.backend || el("runBtn").disabled) return;
  const mode = el("runMode").value;
  const matrix = mode === "place" ? el("placeCode").value || DEFAULT_PLACE_CODE : null;
  const autoPcm = matrix === AUTO_PCM;
  const bridge = el("useBridge").checked;
  if (autoPcm && (!el("autoKMin").reportValidity() || !el("autoDMin").reportValidity())) return;
  if (bridge && autoPcm && !el("autoNMax").reportValidity()) return;
  const required = ["timeout", "fpa", ...(mode === "fixed" ? ["nFixed","kFixed"] : mode === "search" ? ["kMin"] : [])];
  if (required.some(id => !el(id).reportValidity())) return;
  if (required.some(id => !Number.isSafeInteger(el(id).valueAsNumber))) {
    updateRunStatus("Enter a smaller whole number.", true);
    return;
  }
  if (mode === "fixed" && el("kFixed").valueAsNumber >= el("nFixed").valueAsNumber) {
    updateRunStatus("Use k smaller than n.", true);
    return;
  }
  const graphId = el("presetSelect").value;
  const body = {
    graph: graphId,
    mode,
    distance_mode: el("distanceMode").value || "cegar-distqldpc",
    css: el("css").checked,
    distinct_ancilla: el("distinct").checked,
    flags_per_ancilla: Math.max(0, Math.floor(Number(el("fpa").value) || 0)),
    timeout_secs: Number(el("timeout").value) || 90,
  };
  if (graphId === "custom") {
    const text = el("customEl").value;
    if (!text.trim()) {
      updateRunStatus("Paste a custom edge list first.", true);
      liveLog("Paste a custom edge list first.", "bad");
      return;
    }
    body.el = text;
  }
  if (body.mode === "search") body.k_min = Number(el("kMin").value) || 1;
  if (body.mode === "search-min-n") {
    body.k_min = 1;
  } else if (body.mode === "search-min-n-k2") {
    body.mode = "search-min-n";
    body.k_min = 2;
  }
  if (body.mode === "fixed") {
    body.n = Number(el("nFixed").value);
    body.k = Number(el("kFixed").value);
  }
  if (matrix) body.matrix = matrix;
  if (bridge) body.bridge_qubits = Number(el("bridgeLimit").value);
  if (autoPcm) {
    body.auto_k_min = el("autoKMin").valueAsNumber;
    body.auto_d_min = el("autoDMin").valueAsNumber;
    if (bridge) {
      if (el("autoNMax").value) body.auto_n_max = el("autoNMax").valueAsNumber;
      body.auto_weight_max = Number(el("autoWeightMax").value);
    }
  }

  const browser = state.backend !== "http" || autoPcm || (bridge && mode === "place") || matrix === "9-3-3";
  clearLiveLog();
  setLiveLayout(null);
  const run = startRun(body, browser);
  const { signal } = run;
  liveLog("Starting…", "info");
  try {
    const graph = await loadGraph(graphId, run);
    signal.throwIfAborted();
    if (!graph) throw new Error("Graph unavailable. Select a graph and retry.");
    if (browser) {
      body.el ??= state.graphEl[graphId];
      if (!body.el) throw new Error(`Missing edge list for ${graphId}. Reload the graph and retry.`);
      if (graph.n_vertices >= 50 && ["search", "search-min-n"].includes(body.mode)) {
        liveLog(`Searching a ${graph.n_vertices}-qubit graph in the browser may take several attempts.`, "info");
      }
      await runLiveWasm(run);
    } else {
      // Cancellation may still be waiting for a server-assigned id. Queue
      // our next submit behind it without blocking the form.
      if (state.stoppingNative) {
        updateRunStatus("Finishing previous search…");
        await state.stoppingNative;
        signal.throwIfAborted();
      }
      updateRunStatus("Submitting search…");
      run.submission = fetchJson("/api/solve", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const { job_id } = await run.submission;
      signal.throwIfAborted();
      if (!Number.isSafeInteger(job_id) || job_id < 1) throw new Error("Invalid job ID. Retry the search.");
      state.jobId = job_id;
      updateRunBadge();
      saveLiveSession();
      await pollJob(run, job_id);
    }
  } catch (error) {
    if (signal.aborted) return;
    const message = String(error.message || error);
    liveLog(message, "bad");
    updateRunStatus(message, true);
    if (bridge) state.bridgeMessage = message;
  } finally {
    finishRun(run);
  }
  if (!signal.aborted) return state.live.layout;
}

async function pollJob(run, jobId, startCursor = 0) {
  let cursor = startCursor;
  let gaps = 0;
  const {signal} = run;
  while (state.run === run && !signal.aborted) {
    let data;
    try {
      data = await fetchJson(`/api/jobs/${jobId}/events?cursor=${cursor}`, {signal});
      if (gaps) updateRunStatus("Reconnected. Waiting for the solver…");
      gaps = 0;
    } catch (error) {
      if (signal.aborted || state.run !== run) return;
      if (error.status === 404 && error.body?.done) {
        data = error.body;
        if (!data.events?.length) throw new Error("Search interrupted. You can run again.");
      } else {
        if ((error.status && error.status < 500) || ++gaps > 3) throw error;
        updateRunStatus(`Reconnecting to solver (${gaps}/3)…`);
        await sleep(Math.min(1000 * gaps, 4000));
        continue;
      }
    }
    if (signal.aborted || state.run !== run) return;
    for (const ev of data.events || []) handleEvent(ev);
    if (data.done) return;
    if (!Number.isSafeInteger(data.cursor) || data.cursor < cursor) {
      throw new Error("Invalid server response. Run the search again.");
    }
    if (data.cursor === cursor) await sleep(150);
    cursor = data.cursor;
    state.jobCursor = cursor;
    saveLiveSession();
  }
}

function handleEvent(ev) {
  if (ev.type === "error" && ev.message?.endsWith("solver interrupted")) {
    ev = { ...ev, message: ev.message + ". Feasibility is still unknown. Run again or try a smaller graph." };
  }
  if (state.bridgeRunning && ev.type === "done" && !ev.layout && ev.status !== "found") {
    const message = ev.message || "No bridge layout returned.";
    ev = { ...ev, message: message + (/[.!?]$/.test(message) ? " " : ". ") +
      "Run LER needs a placement." };
  }
  if (ev.message) updateRunStatus(ev.message, ev.type === "error" ||
    (ev.type === "done" && ev.status !== "found"));
  if (ev.layout && state.run) {
    ev.layout.distinct_ancilla = ev.params?.distinct_ancilla ?? state.run.body.distinct_ancilla;
  }
  if (state.bridgeRunning) {
    if (ev.type === "done" || ev.type === "error" || ev.type === "incumbent" || !state.live.layout) {
      state.bridgeMessage = ev.message || "";
    }
    syncBridgeProgress();
  }
  if (ev.type === "status" || ev.type === "attempt" || ev.type === "log") {
    liveLog(ev.message || JSON.stringify(ev), ev.status === "found" ? "ok" : "info");
  } else if (ev.type === "incumbent") {
    liveLog(ev.message, "info");
    setLiveLayout(ev.layout, ev.params);
    syncBridgeProgress();
  } else if (ev.type === "done") {
    const cls = ev.status === "found" ? "ok" : "bad";
    liveLog(ev.message || "Done", cls);
    if (ev.layout) {
      setLiveLayout(ev.layout, ev.params);
      const sites = ev.layout.flags_of_stab?.flat() ?? [];
      const unique = new Set(sites).size;
      if (sites.length !== unique) liveLog(`Reused flags · ${unique} site${unique === 1 ? "" : "s"} for ${sites.length} flag measurements per round.`, "ok");
      if (ev.layout.bridge_of_stab) {
        const blocks = ev.layout.bridge_of_stab;
        const total = new Set(blocks.flatMap(r => r.members)).size;
        const profiled = ev.layout.bridge_profile;
        const extras = blocks.filter(r => r.members.length > 1).length;
        liveLog(`Bridge placement · ${total} physical ancillas · ${extras}/${blocks.length} PCM checks use bridges.`, "ok");
        if (profiled) liveLog("Verified [[9,3,3]] schedule · 7 checks · 51 layers. Open Adaptive bridge decoder for live readouts.", "ok");
        else if (!extras) liveLog("All checks are direct. Eligible CSS placements can also use Boris FT.", "info");
        else liveLog("Serial bridge extraction · inspect Single circuit fault for ambiguous corrections. Placement alone does not certify fault tolerance.", "info");
      }
      const rows = stabilizerPauliStrings(ev.layout);
      if (rows.length) {
        liveLog("Parity checks:", "info");
        for (let i = 0; i < rows.length; i++) liveLog(`  S${i + 1}: ${rows[i]}`, "ok");
      }
    } else {
      setLiveLayout(null);
    }
    if (ev.status !== "found") {
      const fpa = state.run?.body.flags_per_ancilla ?? 0;
      if (fpa > 0) {
        liveLog(
          `Each check needs ${fpa} separate idle flag site${fpa === 1 ? '' : 's'}. ` +
            (state.run.body.distinct_ancilla ? "Clear Distinct ancillas to allow sharing between checks." : "Try fewer flags or a denser graph."),
          "info"
        );
      }
    }
  } else if (ev.type === "cancelled") {
    liveLog(ev.message || "Cancelled", "bad");
  } else if (ev.type === "error") {
    liveLog(ev.message || "Error", "bad");
  }
}

async function cancelJob() {
  const run = state.run;
  if (!run) return;
  const id = state.jobId;
  run.controller.abort();
  const message = state.bridgeRunning && state.live.layout
    ? "Search cancelled. Showing a feasible placement. Optimality is unknown."
    : state.bridgeRunning ? "Bridge search cancelled." : "Search cancelled.";
  if (state.bridgeRunning) state.bridgeMessage = message;
  updateRunStatus(message);
  liveLog(message, "info");
  finishRun(run);
  const submitted = run.submission ?? (typeof id === "number" ? Promise.resolve({ job_id: id }) : null);
  if (submitted) {
    const stop = submitted.then(({ job_id }) =>
      fetchJson(`/api/jobs/${job_id}/cancel`, { method: "POST" })
    ).catch(error => {
      if (!state.run) liveLog(error.message || String(error), "bad");
    }).finally(() => {
      if (state.stoppingNative === stop) state.stoppingNative = null;
    });
    state.stoppingNative = stop;
  }
}

el("retryCatalog").addEventListener("click", async () => {
  const retry = el("retryCatalog");
  retry.disabled = true;
  try {
    await refreshCatalog();
  } finally {
    retry.disabled = false;
  }
});
for (const name of ["boris", "ler"]) {
  el(name + "Example").addEventListener("click", () => prepareExample(name).catch(reportError));
}
el("runMode").addEventListener("change", syncTaskParams);
for (const id of ["bridgeJump", "viewCircuit"]) {
  el(id).addEventListener("click", () => {
    const head = el("stageHead").parentElement;
    head.scrollIntoView({ block: matchMedia("(max-width: 980px)").matches ? "start" : "nearest" });
  });
}
el("nextRun").addEventListener("click", () => {
  if (state.run) return;
  const controls = el("controls");
  controls.scrollTop = 0;
  controls.scrollIntoView({ block: "start" });
  el("presetSelect").focus({ preventScroll: true });
});
el("controlsBody").addEventListener("change", event => {
  if (state.run || event.target.id === "presetSelect") return;
  state.live.edited = !!state.live.layout;
  if (state.live.layout) {
    state.bridgeMessage = "";
    updateRunStatus("Settings changed. Run to update the placement.");
    syncBridgeProgress();
  }
  saveLiveSession();
});
el("bridgeFocus").addEventListener("click", () => {
  state.fitBridge = !state.fitBridge;
  state.hoverHit = null;
  draw();
});
for (const id of ["useBridge", "bridgeLimit", "autoNMax", "autoWeightMax", "css", "distinct", "fpa"]) {
  el(id).addEventListener("change", () => { syncTaskParams(); saveLiveSession(); });
}
async function prepareTrihexExample() {
  if (state.jobId) return;
  el("presetSelect").value = "trihex-36";
  el("runMode").value = "place";
  el("placeCode").value = AUTO_PCM;
  applyBridgeForm({ useBridge: true, bridgeLimit: "2", autoNMax: "9", autoWeightMax: "5" });
  el("autoKMin").value = "3";
  el("autoDMin").value = "3";
  el("css").checked = el("distinct").checked = false;
  el("fpa").value = "0";
  syncTaskParams();
  syncCustomGraphUi();
  clearLiveLog();
  if (!await loadGraph("trihex-36")) return;
  liveLog("[[9,3,3]] example ready · Auto PCM · k ≥ 3, d ≥ 3, n ≤ 9, weight ≤ 5. Press Run.");
  saveLiveSession();
}
el("bridgeSearchExample").addEventListener("click", () => prepareExample("bridge-search").catch(reportError));
el("placeCode").addEventListener("change", () => {
  syncTaskParams();
  saveLiveSession();
});
el("autoKMin").addEventListener("change", saveLiveSession);
el("autoDMin").addEventListener("change", saveLiveSession);
el("distanceMode").addEventListener("change", () => {
  // DistQLDPC path is CSS-only; keep the checkbox aligned with the CLI default.
  if (el("distanceMode").value === "cegar-distqldpc") el("css").checked = true;
});
el("presetSelect").addEventListener("change", () => {
  syncCustomGraphUi();
  loadGraph(el("presetSelect").value);
});
el("editGraphBtn").addEventListener("click", () => {
  editCurrentGraphAsCustom().catch((e) => liveLog(String(e.message || e), "bad"));
});
el("graphCanvas").addEventListener("mousemove", (ev) => {
  if (!isCanvasGraphEditable()) {
    if (state.hoverHit) {
      state.hoverHit = null;
      draw();
    }
    el("graphCanvas").style.cursor = "default";
    return;
  }
  const { x, y } = canvasPointerPos(ev);
  const hit = hitTestGraph(x, y);
  const prev = state.hoverHit;
  const same =
    (!prev && !hit) ||
    (prev && hit && prev.kind === hit.kind &&
      ((hit.kind === "node" && prev.id === hit.id) ||
        (hit.kind === "edge" &&
          Math.min(prev.a, prev.b) === Math.min(hit.a, hit.b) &&
          Math.max(prev.a, prev.b) === Math.max(hit.a, hit.b))));
  if (same) {
    el("graphCanvas").style.cursor = hit ? "pointer" : "default";
    return;
  }
  state.hoverHit = hit;
  draw();
});
el("graphCanvas").addEventListener("mouseleave", () => {
  if (!state.hoverHit) return;
  state.hoverHit = null;
  draw();
});
el("graphCanvas").addEventListener("click", (ev) => {
  if (!isCanvasGraphEditable()) return;
  const { x, y } = canvasPointerPos(ev);
  const hit = hitTestGraph(x, y);
  if (!hit) return;
  deleteHitFromGraph(hit).catch((e) => liveLog(String(e.message || e), "bad"));
});
el("previewCustomBtn").addEventListener("click", previewCustomGraph);
el("runBtn").addEventListener("click", runLive);
el("cancelBtn").addEventListener("click", cancelJob);
el("cancelBadgeBtn").addEventListener("click", cancelJob);
window.addEventListener("resize", draw);

function reportError(error) {
  const message = error.message || String(error);
  liveLog(message, "bad");
  updateRunStatus(message, true);
}

// All examples use the same graph reader, solver and protocol builders as Run.
async function prepareExample(name, plainGrid = false, reuse = false) {
  if (name === "bridge-933") return prepareTrihexExample();
  if (state.jobId) return;
  const shared = name === "shared";
  const flagDemo = name === "bridge-flags";
  const chain = flagDemo || name === "bridge-search";
  const relocate = name === "placement";
  const resources = name === "resources" || relocate;
  const gridPlacement = relocate && plainGrid;
  const jointBridge = name === "joint-bridge" || (resources && !gridPlacement);
  const joint = name === "joint" || jointBridge || gridPlacement;
  const compare = joint || name === "ler" || name === "boris";
  const id = jointBridge ? "iqm-aphrodite-54" : shared || chain ? "custom" :
    compare && plainGrid ? "grid-5x5" : "grid-5x5-diag";
  if (![...el("presetSelect").options].some(o => o.value === id)) {
    throw new Error("Example graph unavailable. Reload presets and try again.");
  }
  el("presetSelect").value = id;
  if (shared) {
    const points = [[3,2.4],[1.5,1.8],[4.5,1.8],[3,0],[3,4.6],
      [0,4.6],[6,4.6],[3,1.2],[1.5,3.5],[4.5,3.5],[3,3.5]];
    const rows = [[0,1,2,3], [0,1,4,5], [0,2,4,6]];
    el("customEl").value = [
      "# name: shared-flag-steane",
      ...points.map(([x,y],i) => `# xy ${i} ${x} ${y}`),
      ...rows.flatMap((row,i) => [...row,10].map(v => `${7+i} ${v}`)),
    ].join("\n");
  }
  if (chain) {
    const points = [[0,0],[0,2],[2,0],[4,0],[4,2],[1,1],[2,1],[3,1]];
    const edges = [[0,5],[1,5],[2,6],[3,7],[4,7],[5,6],[6,7]];
    if (flagDemo) {
      points.push([1.5,2.2],[2.5,2.2]);
      edges.push([8,6],[9,6]);
    }
    el("customEl").value = [
      flagDemo ? "# name: bridge-flags" : "# name: bridge-chain",
      "# Two end hubs and a middle hub with their own leaves.",
      ...points.map(([x,y],i) => `# xy ${i} ${x} ${y}`),
      ...edges.map(edge => edge.join(" ")),
    ].join("\n");
    el("nFixed").value = "5";
    el("kFixed").value = "1";
  }
  el("runMode").value = chain ? "fixed" : name === "search" ? "search-min-n" : "place";
  el("placeCode").value = shared ? "examples/matrices/steane-7-1-3.pcm" :
    name === "auto" ? AUTO_PCM : DEFAULT_PLACE_CODE;
  el("css").checked = !chain;
  el("distinct").checked = !shared && !chain && !(gridPlacement && reuse);
  el("distanceMode").value = chain ? "cegar-classic" : "cegar-distqldpc";
  el("timeout").value = "90";
  el("fpa").value = jointBridge || shared || flagDemo ? "1" : "0";
  el("autoKMin").value = "1";
  el("autoDMin").value = "3";
  applyBridgeForm({useBridge: chain || jointBridge, bridgeLimit: "2"});
  syncCustomGraphUi();
  syncTaskParams();
  if (compare) {
    const layout = await runLive();
    if (!layout || state.live.layout !== layout || state.run) return;
    if (name === "ler" || joint) {
      syndromeView.selectProtocol("basic-syndrome-extraction");
      el("memoryPanel").open = true;
      el("memoryScheduling").value = joint ? "joint" : "fixed";
      el("memoryScheduling").dispatchEvent(new Event("change"));
      if (el("memoryAllocate").checked !== resources) el("memoryAllocate").click();
      if (el("memoryRelocate").checked !== relocate) el("memoryRelocate").click();
      resetNoiseControls("memory");
      el("memoryShots").value = "10000";
      el("memoryRun").click();
    } else {
      syndromeView.selectProtocol("boris-ft");
    }
    el("syndromeCircuit").scrollIntoView({block: "start"});
    return;
  }
  clearLiveLog();
  if (!await loadGraph(id)) return;
  const message = flagDemo ? "10 sites · φ = 1. Press Run, then Run LER. Try φ = 0 or 2 and rerun." :
    chain ? "8 sites · n = 5, k = 1. Press Run, then try a limit of 1." :
    shared ? "Steane · 11 sites · shared flags. Press Run." : "Example ready. Press Run.";
  updateRunStatus(message);
  liveLog(message);
}

async function boot() {
  ensureCustomElDefault();
  const demo = new URLSearchParams(location.search).get("example");
  const example = ["bridge-933", "bridge-search", "bridge-flags", "shared", "auto", "search", "boris", "ler", "joint", "joint-bridge", "resources", "placement"].includes(demo);
  const saved = example ? null : restoreLiveSession();
  if (saved?.form) applyRestoredForm(saved.form);
  ensureCustomElDefault();
  if (saved?.live) Object.assign(state.live, saved.live);
  if (typeof saved?.jobId === "number" && saved.jobId) {
    state.jobId = saved.jobId;
    state.jobCursor = saved.jobCursor || 0;
  }

  syncRunControls();
  syncTaskParams();
  await loadPresets(example);
  if (example) {
    const url = new URL(location.href);
    // Old links to the plain grid select that graph for a fresh placement.
    const plain = url.searchParams.get("graph") === "grid-5x5" ||
      url.searchParams.get("case") === "grid-5x5-place-surface-9-1-3";
    const reuse = demo === "placement" && url.searchParams.get("reuse") === "1";
    for (const key of ["example", "case", "graph", "reuse"]) url.searchParams.delete(key);
    history.replaceState(null, "", url);
    syncRunControls();
    updateRunBadge();
    await prepareExample(demo, plain, reuse);
    return;
  }

  if (saved?.live?.presetId) {
    const sel = el("presetSelect");
    if ([...sel.options].some((o) => o.value === saved.live.presetId)) {
      sel.value = saved.live.presetId;
      syncCustomGraphUi();
    }
  }

  if (saved?.live && (saved.live.logHtml || saved.live.graph)) {
    applyLiveToDom();
  }

  updateRunBadge();

  if (state.jobId && state.backend === "http") {
    const run = startRun({
      distinct_ancilla: el("distinct").checked,
      bridge_qubits: el("useBridge").checked ? Number(el("bridgeLimit").value) : 0,
    }, false, state.jobId);
    setModeHint("Resuming Live search after reload…");
    try {
      await pollJob(run, state.jobId, state.jobCursor);
    } catch (error) {
      if (!run.signal.aborted) updateRunStatus(error.message || String(error), true);
    } finally {
      finishRun(run);
    }
  } else {
    state.jobId = null;
    state.jobCursor = 0;
    syncRunControls();
    updateRunBadge();
    if (saved?.browserPending || saved?.jobId === "wasm") {
      const message = "Reload ended the previous browser search. Press Run to start again.";
      updateRunStatus(message);
      liveLog(message);
    } else if (state.live.layout && state.live.edited) {
      updateRunStatus("Settings changed. Run to update the placement.");
    }
  }
  setModeHint(liveHintForBackend());
}

boot().catch(reportError);

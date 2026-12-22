/* EasyQECC demo UI — Live (local server) + Static (saved cases). */
import { createSyndromeView } from "./syndrome-view.js?v=20261222-ler2";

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
const ASSET_V = "20261222-bridge1";
const DEFAULT_PRESET_ID = "iqm-aphrodite-54";
const DEFAULT_PLACE_CODE = "examples/matrices/surface-9-1-3.pcm";
const AUTO_PCM = "qecchallenge:auto";
const BORIS_CASE = "grid-5x5-diag-place-surface-9-1-3";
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
  mode: "live", // live | static
  /** "http" = local `easyqecc serve`; "wasm" = in-browser CaDiCaL. */
  backend: null,
  worker: null,
  workerReady: null,
  graphParseId: 0,
  /** Bumped to ignore stale worker message listeners (Cancel / re-Run). */
  wasmRunId: 0,
  cancelWasmRun: null,
  bridgeRunning: false,
  bridgeMessage: "",
  fitBridge: true,
  /** Cached .el text for WASM Live (keyed by preset id). */
  graphEl: {},
  presets: [],
  cases: [],
  /** Currently displayed graph/layout (Live or Static). */
  graph: null,
  layout: null,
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
  /**
   * Live session buffer — only Live runs / poll events write here.
   * Static browsing must never mutate this, so switching back restores correctly.
   */
  live: {
    graph: null,
    layout: null,
    stageHead: "Select a chip to begin",
    logHtml: "",
    pcmText: "",
    pcmHint: "Qubits & stabilizers indexed 1…n / 1…m",
    pcmHidden: true,
    presetId: null,
  },
  /** Form values while browsing Static (restored when returning to Live). */
  liveFormSnapshot: null,
  staticCaseId: null,
  staticRequest: null,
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
      jobId: state.jobId,
      jobCursor: state.jobCursor,
      mode: state.mode,
      live: {
        graph: state.live.graph,
        layout: state.live.layout,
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
        saveCase: el("saveCase")?.checked,
        customEl: el("customEl")?.value,
        ...(state.mode === "static" && state.liveFormSnapshot ? state.liveFormSnapshot : {}),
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
  if (form.saveCase != null) el("saveCase").checked = !!form.saveCase;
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

/** Push a progress line into the Live buffer; mirror to DOM only in Live mode. */
function liveLog(msg, cls = "info") {
  const line = document.createElement("div");
  line.className = cls;
  line.textContent = msg;
  const wrap = document.createElement("div");
  wrap.innerHTML = state.live.logHtml;
  wrap.appendChild(line);
  state.live.logHtml = wrap.innerHTML;
  if (state.mode === "live") {
    el("log").appendChild(line.cloneNode(true));
    el("log").scrollTop = el("log").scrollHeight;
  }
  saveLiveSession();
}

function clearLiveLog() {
  state.live.logHtml = "";
  if (state.mode === "live") el("log").textContent = "";
  saveLiveSession();
}

function setLiveGraph(graph, stageHead) {
  state.live.graph = graph;
  state.live.layout = null;
  if (!state.bridgeRunning) state.bridgeMessage = "";
  syncBridgeProgress();
  state.live.stageHead = stageHead;
  state.live.presetId = el("presetSelect")?.value || state.live.presetId;
  Object.assign(state.live, pcmFieldsFromLayout(null));
  if (state.mode === "live") applyLiveToDom();
  saveLiveSession();
}

function setLiveLayout(layout) {
  state.live.layout = layout;
  Object.assign(state.live, pcmFieldsFromLayout(layout));
  if (state.mode === "live") {
    state.layout = layout;
    renderPcmDom(layout);
    draw();
  }
  saveLiveSession();
}

function applyLiveToDom() {
  state.graph = state.live.graph;
  state.layout = state.live.layout;
  el("stageHead").textContent = state.live.stageHead;
  el("log").innerHTML = state.live.logHtml;
  el("pcm").textContent = state.live.pcmText;
  el("pcmHint").textContent = state.live.pcmHint;
  el("pcmWrap").classList.toggle("hidden", state.live.pcmHidden);
  el("log").scrollTop = el("log").scrollHeight;
  syncEditGraphBtn();
  draw();
}

function syncEditGraphBtn() {
  const btn = el("editGraphBtn");
  if (!btn) return;
  const show = state.mode === "live" && !!state.live.graph;
  btn.hidden = !show;
  btn.disabled = !show || state.bridgeRunning;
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
  return lines.join("\n") + "\n";
}

async function editCurrentGraphAsCustom(opts = {}) {
  const { silent = false, focusEditor = true } = opts;
  if (state.mode !== "live") return;
  const g = state.live.graph || state.graph;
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
  return state.mode === "live" && !!state.live.graph && !state.jobId && !state.bridgeRunning &&
    !(state.fitBridge && state.layout?.bridge_of_stab);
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

/** DOM-only log (Static case view). Never touches state.live. */
function viewLog(msg, cls = "info") {
  const box = el("log");
  const line = document.createElement("div");
  line.className = cls;
  line.textContent = msg;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}

function log(msg, cls = "info") {
  // Default: Live-session log (used by Live controls / poll).
  liveLog(msg, cls);
}

function clearLog() {
  clearLiveLog();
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

function renderPcmDom(layout) {
  const f = pcmFieldsFromLayout(layout);
  el("pcmHint").textContent = f.pcmHint;
  el("pcm").textContent = f.pcmText;
  el("pcmWrap").classList.toggle("hidden", f.pcmHidden);
}

function renderPcm(layout) {
  // Live helper: update Live buffer + DOM when in Live mode.
  Object.assign(state.live, pcmFieldsFromLayout(layout));
  state.live.layout = layout;
  if (state.mode === "live") renderPcmDom(layout);
}

async function fetchJson(url, opts) {
  let r;
  try {
    r = await fetch(url, opts);
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    if (/failed to fetch|networkerror|load failed/i.test(msg)) {
      throw new Error("Lost connection to the demo server. Is `easyqecc serve` still running?");
    }
    throw e;
  }
    if (!r.ok) {
    let detail = r.statusText || `HTTP ${r.status}`;
    let body = null;
    try {
      body = await r.json();
      detail = body.error || body.message || detail;
    } catch (_) {}
    const err = new Error(detail);
    err.status = r.status;
    err.body = body;
    throw err;
  }
  return r.json();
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

function snapshotLiveForm() {
  return {
    ...bridgeForm(),
    presetId: el("presetSelect").value,
    runMode: el("runMode").value,
    kMin: el("kMin").value,
    nFixed: el("nFixed").value,
    kFixed: el("kFixed").value,
    placeCode: el("placeCode").value,
    autoKMin: el("autoKMin").value,
    autoDMin: el("autoDMin").value,
    distanceMode: el("distanceMode").value,
    css: el("css").checked,
    distinct: el("distinct").checked,
    saveCase: el("saveCase").checked,
    fpa: el("fpa").value,
    timeout: el("timeout").value,
    customEl: el("customEl").value,
  };
}

function applyFormSnapshot(s) {
  if (!s) return;
  applyBridgeForm(s);
  if (s.presetId && [...el("presetSelect").options].some((o) => o.value === s.presetId)) {
    el("presetSelect").value = s.presetId;
  }
  el("runMode").value = s.runMode || "place";
  el("kMin").value = s.kMin ?? "1";
  el("nFixed").value = s.nFixed ?? "7";
  el("kFixed").value = s.kFixed ?? "1";
  {
    const placeCode = s.placeCode || DEFAULT_PLACE_CODE;
    if (placeCode && [...el("placeCode").options].some((o) => o.value === placeCode)) {
      el("placeCode").value = placeCode;
    }
  }
  el("autoKMin").value = s.autoKMin ?? "1";
  el("autoDMin").value = s.autoDMin ?? "1";
  if (s.distanceMode && [...el("distanceMode").options].some((o) => o.value === s.distanceMode)) {
    el("distanceMode").value = s.distanceMode;
  }
  el("css").checked = !!s.css;
  el("distinct").checked = s.distinct !== false;
  el("saveCase").checked = !!s.saveCase;
  el("fpa").value = s.fpa ?? "0";
  el("timeout").value = s.timeout ?? "90";
  el("customEl").value = preferCustomEl(s.customEl);
  syncTaskParams();
  syncCustomGraphUi();
}

/** Static: same Live form, but only the saved-case select is interactive. */
function setStaticChrome(on) {
  const body = el("controlsBody");
  body.classList.toggle("is-static", on);
  el("selectLabel").textContent = on ? "Saved case" : "Chip / graph";
  el("presetSelect").classList.toggle("hidden", on);
  el("caseSelect").classList.toggle("hidden", !on);
  el("staticCaseHint").classList.toggle("hidden", !on);
  el("liveActions").classList.toggle("hidden", on);
  el("customGraphWrap").classList.add("hidden");
  if (on) el("saveCaseLabel").classList.add("hidden");
  else syncSaveCaseUi();
  syncEditGraphBtn();

  const lockIds = [
    "runMode",
    "kMin",
    "nFixed",
    "kFixed",
    "placeCode",
    "useBridge", "bridgeLimit", "autoNMax", "autoWeightMax", "bridgeExample",
    "autoKMin",
    "autoDMin",
    "distanceMode",
    "css",
    "distinct",
    "saveCase",
    "fpa",
    "timeout",
    "runBtn",
    "cancelBtn",
    "previewCustomBtn",
    "customEl",
  ];
  for (const id of lockIds) {
    const node = el(id);
    if (!node) continue;
    // Leaving Static must not re-enable Run while a Live job is still running
    // (or stuck); that was making Run clickable again after Static ↔ Live.
    if (!on && id === "runBtn" && state.jobId) {
      node.disabled = true;
      continue;
    }
    node.disabled = on;
  }
  el("caseSelect").disabled = false;
  if (!on) syncCustomGraphUi();
  syncBridgeRunning();
}

function caseOptionLabel(c) {
  const st = c.status || "found";
  if (st === "found") return c.id;
  if (st === "timeout") return `${c.id}  ·  not found within limit`;
  // Proven absence (unsat / impossible params) — same demo wording.
  return `${c.id}  ·  no compatible layout`;
}

/** Prefer current Live chip + a successful run when opening Static. */
function pickDefaultStaticCaseId() {
  if (state.staticCaseId && state.cases.some((c) => c.id === state.staticCaseId)) {
    return state.staticCaseId;
  }
  const chip =
    state.liveFormSnapshot?.presetId ||
    state.live?.presetId ||
    el("presetSelect")?.value ||
    "";
  const forChip = chip ? state.cases.filter((c) => c.graph === chip) : [];
  const pool = forChip.length ? forChip : state.cases;
  const found = pool.find((c) => (c.status || "found") === "found");
  if (found) return found.id;
  return pool[0]?.id || "";
}

function fillCaseSelect() {
  const sel = el("caseSelect");
  const prev = pickDefaultStaticCaseId() || sel.value;
  sel.innerHTML = "";
  if (!state.cases.length) {
    const o = document.createElement("option");
    o.value = "";
    o.textContent = "No saved cases yet";
    sel.appendChild(o);
    return;
  }
  for (const c of state.cases) {
    const o = document.createElement("option");
    o.value = c.id;
    o.textContent = caseOptionLabel(c);
    o.dataset.status = c.status || "found";
    sel.appendChild(o);
  }
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
  else sel.selectedIndex = 0;
}

function applyCaseParamsToForm(doc) {
  applyBridgeForm({});
  const p = doc.params || {};
  const id = doc.id || "";
  if (id.includes("place") || p.matrix || p.mode === "place") {
    el("runMode").value = "place";
    const matrix =
      p.matrix ||
      (id.includes("five-qubit")
        ? "examples/matrices/five-qubit.pcm"
        : id.includes("css-18-1-3")
          ? "examples/matrices/css-18-1-3.pcm"
          : id.includes("css-15-7-3")
            ? "examples/matrices/css-15-7-3.pcm"
            : id.includes("css-13-1-3")
              ? "examples/matrices/css-13-1-3.pcm"
              : id.includes("color")
                ? "examples/matrices/color-triangular-7-1-3.pcm"
                : id.includes("steane")
                  ? "examples/matrices/steane-7-1-3.pcm"
                  : id.includes("shor")
                    ? "examples/matrices/shor-9-1-3.pcm"
                    : id.includes("surface")
                      ? "examples/matrices/surface-9-1-3.pcm"
                      : null);
    if (matrix && [...el("placeCode").options].some((o) => o.value === matrix)) {
      el("placeCode").value = matrix;
    }
  } else if (p.mode === "search-min-n" || p.search_order === "min-n") {
    const k = Number(p.k_min) || 1;
    el("runMode").value = k === 2 ? "search-min-n-k2" : "search-min-n";
  } else if (p.k_min != null && p.n == null) {
    el("runMode").value = "search";
    el("kMin").value = String(p.k_min);
  } else if (p.n != null) {
    el("runMode").value = "fixed";
    el("nFixed").value = String(p.n);
    const k = p.k != null ? p.k : p.m != null ? p.n - p.m : 1;
    el("kFixed").value = String(k);
  } else if (p.k_min != null) {
    el("runMode").value = "search";
    el("kMin").value = String(p.k_min);
  }
  el("css").checked = !!p.css;
  if ("distinct_ancilla" in p) el("distinct").checked = !!p.distinct_ancilla;
  el("fpa").value = String(p.flags_per_ancilla ?? 0);
  if (p.timeout != null) el("timeout").value = String(p.timeout);
  const dm = normalizeDistanceMode(p.distance_mode || p.distanceMode);
  if (dm) el("distanceMode").value = dm;
  syncTaskParams();
}

function normalizeDistanceMode(raw) {
  if (!raw) return null;
  const s = String(raw).toLowerCase();
  if (s === "cegar-distqldpc" || s === "distqldpc" || s === "default") return "cegar-distqldpc";
  if (s === "cegar" || s === "lazy") return "cegar";
  if (s === "exact" || s === "eager") return "exact";
  if (s === "strict" || s === "detect-all" || s === "detect_all" || s === "detectall") return "strict";
  return null;
}

function setMode(mode, example = null) {
  if (mode === state.mode) return;

  state.mode = mode;
  el("modeLive").classList.toggle("active", mode === "live");
  el("modeStatic").classList.toggle("active", mode === "static");

  if (mode === "static") {
    state.liveFormSnapshot = snapshotLiveForm();
    setStaticChrome(true);
    clearStaticView("Loading saved cases…");
    setModeHint(
      state.jobId
        ? "Browsing saved cases — Live search keeps running in the background."
        : "Browse saved runs; settings mirror the case and stay read-only."
    );
    refreshCatalog().then(async () => {
      if (state.mode !== "static") return;
      fillCaseSelect();
      const select = el("caseSelect");
      const requested = example && new URLSearchParams(location.search).get("case");
      const id = requested && [...select.options].some(o => o.value === requested)
        ? requested : example ? BORIS_CASE : select.value;
      if (id) await loadCase(id, example);
      else {
        el("log").textContent = "";
        viewLog("No saved cases yet. Run Live with “Save result” checked.", "info");
        state.graph = null;
        state.layout = null;
        renderPcmDom(null);
        draw();
      }
    });
  } else {
    state.staticRequest?.abort();
    state.staticRequest = null;
    setStaticChrome(false);
    applyFormSnapshot(state.liveFormSnapshot);
    state.liveFormSnapshot = null;
    applyLiveToDom();
    setModeHint(
      state.jobId
        ? "Live search still running — progress continues below."
        : liveHintForBackend()
    );
    syncSaveCaseUi();
  }
  updateRunBadge();
  saveLiveSession();
}

function syncBridgeProgress() {
  const result = state.live.layout?.bridge_of_stab;
  const message = state.bridgeMessage || (result ? "Bridge placement available." : "");
  el("bridgeRunInfo").hidden = !message || state.mode !== "live" ||
    el("runMode").value !== "place" || !el("useBridge").checked;
  el("bridgeRunStatus").textContent = message;
  el("bridgeJump").hidden = !result;
}

function syncBridgeRunning() {
  // The submitted chip and form must stay paired with the returned layout.
  // Allow cancelling and browsing Static while the worker is running.
  const locked = state.mode === "static" || state.bridgeRunning;
  for (const id of ["presetSelect", "runMode", "placeCode", "useBridge", "bridgeLimit", "autoNMax",
    "autoWeightMax", "bridgeExample", "css", "distinct", "fpa", "timeout", "autoKMin",
    "autoDMin", "previewCustomBtn", "customEl"]) el(id).disabled = locked;
  if (state.bridgeRunning) el("runBtn").disabled = true;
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
  const bridge = mode === "place" && el("useBridge").checked;
  el("bridgeParams").classList.toggle("hidden", !bridge);
  el("autoBridgeLimits").classList.toggle("hidden", !bridge || !autoPcm);
  el("directFlagHint").classList.toggle("hidden", bridge);
  el("bridgeFlagHint").classList.toggle("hidden", !bridge);
  el("timeoutLabel").textContent = bridge ? "Time limit (seconds per search)" : "Time limit (seconds per size)";
  syncBridgeProgress();
  syncSaveCaseUi();
  el("distanceParams").classList.toggle("hidden", mode === "place");
}

function fillPresetSelect() {
  const sel = el("presetSelect");
  const prev = sel.value;
  sel.innerHTML = "";
  const groups = { vendor: "Vendor (superconducting)", local: "Local lattices" };
  for (const g of ["vendor", "local"]) {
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
  if (state.backend === "http") {
    return "Runs synthesis on this machine via the local demo server (native CaDiCaL).";
  }
  return "Runs synthesis in the browser (CaDiCaL WASM). Large chips may be slow — use Static for saved runs.";
}

function syncSaveCaseUi() {
  const label = el("saveCaseLabel");
  if (!label) return;
  // Pages / WASM has no write API.
  const browserPlace = el("runMode").value === "place" &&
    (el("useBridge").checked || [AUTO_PCM, "9-3-3"].includes(el("placeCode").value));
  const hide = state.backend === "wasm" || state.mode === "static" || browserPlace;
  label.classList.toggle("hidden", hide);
  if (state.backend === "wasm") el("saveCase").checked = false;
}

/** Probe local `serve` quickly; fall back to static/WASM on Pages. */
async function probeHttpPresets() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 900);
  try {
    const r = await fetch("/api/presets", { signal: ctrl.signal });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch presets + cases; never auto-loads a graph (avoids clobbering Live). */
async function refreshCatalog() {
  const pages = location.hostname.endsWith(".github.io");
  const data = pages ? null : await probeHttpPresets().catch(() => null);
  if (data) {
    state.presets = data.presets || [];
    state.cases = data.cases || [];
    state.backend = "http";
  } else {
    state.backend = "wasm";
    try {
      // Cache-bust so Pages CDN does not keep a stale preset catalog.
      const data = await fetchJson(`presets.json?v=${ASSET_V}`);
      state.presets = data.presets || [];
    } catch (e) {
      liveLog("Could not load presets.", "bad");
      return;
    }
    try {
      const idx = await fetchJson(`cases/index.json?v=${ASSET_V}`).catch(() => ({ cases: [] }));
      state.cases = idx.cases || [];
    } catch (_) {
      state.cases = [];
    }
  }
  fillPresetSelect();
  if (state.mode === "static") fillCaseSelect();
  syncSaveCaseUi();
  if (state.mode === "live") setModeHint(liveHintForBackend());
}

async function loadPresets(skipDefault = false) {
  await refreshCatalog();
  const hasSession =
    state.live.graph || state.live.logHtml || state.jobId || state.live.layout;
  if (!skipDefault && state.mode === "live" && state.presets.length && !hasSession) {
    const preferred =
      state.presets.find((p) => p.id === DEFAULT_PRESET_ID) || state.presets[0];
    el("presetSelect").value = preferred.id;
    await loadGraph(preferred.id);
  }
}

function syncCustomGraphUi() {
  const custom = el("presetSelect").value === "custom";
  el("customGraphWrap").classList.toggle("hidden", !custom);
  if (custom) ensureCustomElDefault();
}

function ensureWorker() {
  if (state.worker) return state.worker;
  state.worker = new Worker(
    new URL(`worker.js?v=${ASSET_V}`, window.location.href),
    { type: "module" }
  );
  return state.worker;
}

function workerReady() {
  if (state.workerReady) return state.workerReady;
  const w = ensureWorker();
  state.workerReady = new Promise((resolve, reject) => {
    const onMsg = (ev) => {
      if (ev.data && ev.data.type === "ready") {
        w.removeEventListener("message", onMsg);
        resolve();
      } else if (ev.data && ev.data.type === "error") {
        w.removeEventListener("message", onMsg);
        reject(new Error(ev.data.message || "worker init failed"));
      }
    };
    w.addEventListener("message", onMsg);
    w.postMessage({ type: "init" });
  });
  return state.workerReady;
}

function workerParseGraph(id, elText) {
  const w = ensureWorker();
  const requestId = ++state.graphParseId;
  return workerReady().then(
    () =>
      new Promise((resolve, reject) => {
        const onMsg = (ev) => {
          const msg = ev.data || {};
          if (msg.requestId !== requestId) return;
          if (msg.type === "graph") {
            w.removeEventListener("message", onMsg);
            resolve(msg.graph);
          } else if (msg.type === "error") {
            w.removeEventListener("message", onMsg);
            reject(new Error(msg.message || "parse failed"));
          }
        };
        w.addEventListener("message", onMsg);
        w.postMessage({ type: "parseGraph", requestId, id, el: elText });
      })
  );
}

async function previewCustomGraph() {
  const text = el("customEl").value;
  if (!text.trim()) {
    liveLog("Paste an edge list first.", "bad");
    return;
  }
  try {
    let g;
    if (state.backend === "http") {
      g = await fetchJson("/api/graphs/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ el: text }),
      });
    } else {
      g = await workerParseGraph("custom", text);
    }
    if (el("presetSelect").value !== "custom" || el("customEl").value !== text) return;
    state.graphEl.custom = text;
    g.el = text;
    const hadCoords = !!(g.coords && g.coords.length === g.n_vertices);
    g.coords = resolveGraphCoords(g, text);
    const inferred = !hadCoords && !!inferRectGridCoords({ ...g, coords: null });
    const head =
      `${g.name || "custom"}  ·  ${g.n_vertices} qubits  ·  ${g.edges.length} couplers`;
    setLiveGraph(g, head);
    liveLog(`Loaded custom graph: ${g.n_vertices} qubits, ${g.edges.length} couplers.`, "ok");
    if (!hadCoords && inferred) {
      liveLog("No # xy layout in the edge list — drew as a rectangular grid.", "info");
    } else if (!hadCoords && !coordsFromElText(text, g.vertices)) {
      liveLog("No # xy layout in the edge list — drew on a circle. Add `# xy id x y` lines for a fixed layout.", "info");
    }
  } catch (e) {
    liveLog(String(e.message || e), "bad");
  }
}

async function loadGraph(id) {
  if (id === "custom") {
    syncCustomGraphUi();
    if (el("customEl").value.trim()) {
      await previewCustomGraph();
    } else {
      setLiveGraph(null, "Paste a custom edge list and Preview");
    }
    return;
  }
  syncCustomGraphUi();
  let g;
  try {
    if (state.backend === "http") {
      g = await fetchJson(`/api/graphs/${id}`);
    } else {
      throw new Error("use static");
    }
  } catch (_) {
    g = await fetchJson(`graphs/${id}.json?v=${ASSET_V}`);
  }
  if (g.el) state.graphEl[id] = g.el;
  else if (!state.graphEl[id]) {
    try {
      state.graphEl[id] = await fetch(`graphs/${id}.el?v=${ASSET_V}`).then((r) => {
        if (!r.ok) throw new Error(r.statusText);
        return r.text();
      });
    } catch (_) {
      /* place/search may still work if UI injects el another way */
    }
  }
  setLiveGraph(
    g,
    `${g.name || id}  ·  ${g.n_vertices} qubits  ·  ${g.edges.length} couplers`
  );
}

// Invalidate the old circuit immediately, including any running memory
// workers, before awaiting the case or hardware graph over the network.
function clearStaticView(message) {
  state.layout = state.graph = null;
  el("stageHead").textContent = message;
  renderPcmDom(null);
  draw();
}

async function loadCase(id, example = null) {
  if (!id || state.mode !== "static") return;
  state.staticRequest?.abort();
  state.staticRequest = new AbortController();
  const { signal } = state.staticRequest;
  state.staticCaseId = id;
  const isCurrent = () => !signal.aborted && state.mode === "static" && state.staticCaseId === id;
  async function readPart(folder, name) {
    if (state.backend === "http") {
      try {
        return await fetchJson(`/api/${folder}/${name}`, { signal });
      } catch (error) {
        if (!isCurrent()) throw error;
      }
    }
    return fetchJson(`${folder}/${name}.json?v=${ASSET_V}`, { signal });
  }
  if (el("caseSelect").value !== id) el("caseSelect").value = id;
  clearStaticView("Loading saved case…");
  // Static view only — never write into state.live.
  el("log").textContent = "";
  let doc;
  try {
    doc = await readPart("cases", id);
  } catch (error) {
    if (isCurrent()) {
      el("stageHead").textContent = "Saved case unavailable";
      viewLog(`Could not load saved case ${id} (${error.message}).`, "bad");
    }
    return;
  }
  if (!isCurrent()) return;
  applyCaseParamsToForm(doc);
  const st = doc.status || (doc.layout ? "found" : "none");
  const fallback =
    st === "found"
      ? "Layout found"
      : st === "timeout"
        ? "Not found within the resource limit"
        : "No compatible layout exists for these parameters";
  viewLog(doc.message || fallback, st === "found" ? "ok" : "bad");
  if (doc.params) {
    const bits = [];
    if (doc.params.n != null) bits.push(`n=${doc.params.n}`);
    if (doc.params.m != null) bits.push(`m=${doc.params.m}`);
    if (doc.params.k_min != null) bits.push(`k_min=${doc.params.k_min}`);
    if (doc.params.css) bits.push("css");
    if (doc.params.distinct_ancilla) bits.push("distinct-ancilla");
    if (doc.params.flags_per_ancilla) bits.push(`flags/ancilla=${doc.params.flags_per_ancilla}`);
    if (doc.params.timeout) bits.push(`timeout=${doc.params.timeout}s`);
    if (bits.length) viewLog(bits.join("  "), "info");
  }
  // Do not dump raw solver logs (they leak SAT jargon). Message above is enough.
  if (doc.graph) {
    try {
      const g = await readPart("graphs", doc.graph);
      if (!isCurrent()) return;
      state.graph = g;
      const tag = st === "found" ? "case" : st;
      el("stageHead").textContent =
        `${g.name || doc.graph}  ·  ${g.n_vertices} qubits  ·  ${g.edges.length} couplers  ·  ${tag} ${id}`;
    } catch (e) {
      if (!isCurrent()) return;
      state.graph = null;
      const tag = st === "found" ? "case" : st;
      el("stageHead").textContent =
        `${doc.graph}  ·  chip graph unavailable  ·  ${tag} ${id}`;
      const why = e && e.message ? e.message : String(e);
      viewLog(`Could not load chip graph “${doc.graph}” (${why}).`, "bad");
    }
  }
  state.layout = doc.layout || null;
  renderPcmDom(state.layout);
  draw();
  if (example === "ler" && state.graph && state.layout) {
    syndromeView.selectProtocol("basic-syndrome-extraction");
    el("memoryPanel").open = true;
    el("memoryP").value = "0.001";
    el("memoryShots").value = "10000";
    el("memoryRun").click();
    el("syndromeCircuit").scrollIntoView({ block: "start" });
  } else if (example === "boris") {
    syndromeView.selectProtocol("boris-ft");
    el("syndromeCircuit").scrollIntoView({ block: "start" });
  }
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
    state.layout ? "L" + (state.layout.active_couplers ?? []).join("/") : "0",
    state.fitBridge,
    syndromeView.activeProfile()?.wires.join(",") ?? "",
    window.devicePixelRatio || 1,
    Math.round(window.innerWidth),
    Math.round(window.innerHeight),
  ].join("|");
}

const syndromeView = createSyndromeView(() => draw(),
  g => graphToElText(g, g.el || state.graphEl[g.id]));

function draw() {
  syndromeView.update(state.layout, state.graph);
  const layout = syndromeView.activeLayout();
  const canvas = el("graphCanvas");
  const ctx = canvas.getContext("2d");
  const g = state.graph;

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
      showLabels: !large && (!state.layout || g.n_vertices <= 40),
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
  const current = layout?.bridge_of_stab || layout !== state.layout ? syndromeView.activeLinks() : null;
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
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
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
    if (showLabels || (state.layout && role.kind !== "unused") || isHover) {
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

async function runLiveWasm(body) {
  const w = ensureWorker();
  await workerReady();
  // Invalidate any prior listeners left behind by Cancel / a stuck solve.
  state.wasmRunId += 1;
  const runId = state.wasmRunId;
  state.jobId = "wasm";
  state.jobCursor = 0;
  updateRunBadge();
  saveLiveSession();
  await new Promise((resolve, reject) => {
    const finish = (error, discardWorker = false) => {
      w.removeEventListener("message", onMsg);
      w.removeEventListener("error", onError);
      state.cancelWasmRun = null;
      if (discardWorker) {
        w.terminate();
        state.worker = null;
        state.workerReady = null;
      }
      if (error) reject(error);
      else resolve();
    };
    const onMsg = (ev) => {
      const msg = ev.data || {};
      if (runId !== state.wasmRunId || msg.requestId != null) return;
      if (msg.type === "event" && msg.event) {
        handleEvent(msg.event);
        if (msg.event.code === "browser-solver-failure") finish(null, true);
        return;
      }
      if (msg.type === "solveDone") {
        finish();
        return;
      }
      if (msg.type === "error") {
        finish(new Error(msg.message || "wasm solve failed"));
      }
    };
    const onError = (event) => {
      finish(new Error(event.message || "The browser solver worker stopped."), true);
    };
    state.cancelWasmRun = () => {
      state.wasmRunId += 1;
      finish(null, true);
    };
    w.addEventListener("message", onMsg);
    w.addEventListener("error", onError);
    w.postMessage({ type: "solve", request: body });
  });
}

async function runLive() {
  if (state.mode !== "live") setMode("live");
  const mode = el("runMode").value;
  const matrix = mode === "place" ? el("placeCode").value || DEFAULT_PLACE_CODE : null;
  const autoPcm = matrix === AUTO_PCM;
  const bridge = mode === "place" && el("useBridge").checked;
  if (autoPcm && (!el("autoKMin").reportValidity() || !el("autoDMin").reportValidity())) return;
  if (bridge && (!el("fpa").reportValidity() || (autoPcm && !el("autoNMax").reportValidity()))) return;
  clearLiveLog();
  state.live.layout = null;
  Object.assign(state.live, pcmFieldsFromLayout(null));
  state.layout = null;
  renderPcmDom(null);
  draw();
  const graphId = el("presetSelect").value;
  const body = {
    graph: graphId,
    mode,
    distance_mode: el("distanceMode").value || "cegar-distqldpc",
    css: el("css").checked,
    distinct_ancilla: el("distinct").checked,
    flags_per_ancilla: Math.max(0, Math.floor(Number(el("fpa").value) || 0)),
    timeout_secs: Number(el("timeout").value) || 90,
    save_case: state.backend === "http" && !autoPcm && !bridge && matrix !== "9-3-3" && el("saveCase").checked,
  };
  if (graphId === "custom") {
    const text = el("customEl").value;
    if (!text.trim()) {
      log("Paste a custom edge list first.", "bad");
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

  el("runBtn").disabled = true;
  state.bridgeRunning = bridge;
  state.bridgeMessage = bridge ? "Preparing bridge placement…" : "";
  if (bridge) {
    state.fitBridge = true;
    syncBridgeRunning();
  }
  log("Starting…", "info");
  try {
    if (graphId === "custom") {
      await previewCustomGraph();
    } else {
      await loadGraph(graphId);
    }
    if (state.backend !== "http" || autoPcm || bridge || matrix === "9-3-3") {
      if (!body.el) {
        body.el = state.graphEl[graphId];
        if (!body.el) {
          throw new Error(
            `Missing edge list for ${graphId}. Rebuild demo graphs (scripts/export_demo_graphs.sh).`
          );
        }
      }
      const nq = state.graph && state.graph.n_vertices;
      if (
        nq &&
        nq >= 50 &&
        (body.mode === "search" || body.mode === "search-min-n")
      ) {
        liveLog(
          `Warning: ${nq}-qubit search in-browser can be slow; Static cases may be faster.`,
          "info"
        );
      }
      await runLiveWasm(body);
    } else {
      const { job_id } = await fetchJson("/api/solve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      state.jobId = job_id;
      state.jobCursor = 0;
      updateRunBadge();
      saveLiveSession();
      await pollJob(job_id, 0);
    }
  } catch (e) {
    liveLog(String(e.message || e), "bad");
    if (state.bridgeRunning) state.bridgeMessage = String(e.message || e);
  } finally {
    el("runBtn").disabled = false;
    if (state.bridgeRunning) {
      state.bridgeRunning = false;
      syncBridgeRunning();
    }
    state.jobId = null;
    state.jobCursor = 0;
    updateRunBadge();
    saveLiveSession();
    if (state.mode === "live") {
      setModeHint(liveHintForBackend());
    } else {
      setModeHint("Browse saved runs; settings mirror the case and stay read-only.");
      refreshCatalog().then(() => fillCaseSelect());
    }
  }
}

async function pollJob(jobId, startCursor = 0) {
  let cursor = startCursor;
  let gaps = 0;
  state.jobCursor = cursor;
  saveLiveSession();
  for (;;) {
    let data;
    try {
      data = await fetchJson(`/api/jobs/${jobId}/events?cursor=${cursor}`);
      gaps = 0;
    } catch (e) {
      // Transient disconnects during long search: retry a few times instead of dumping
      // the raw browser "Failed to fetch" into Progress.
      if (e.status === 404 && e.body && e.body.done) {
        for (const ev of e.body.events || []) handleEvent(ev);
        if (!(e.body.events || []).length) {
          liveLog(e.message || "Search interrupted.", "bad");
        }
        state.jobId = null;
        state.jobCursor = 0;
        updateRunBadge();
        saveLiveSession();
        return;
      }
      gaps += 1;
      if (gaps > 8) {
        liveLog(e.message || "Lost connection to the demo server.", "bad");
        saveLiveSession();
        return;
      }
      await sleep(Math.min(1000 * gaps, 4000));
      continue;
    }
    // Replay: skip events already shown (cursor advanced), but on fresh resume
    // startCursor may be mid-stream — only append new ones from this response.
    for (const ev of data.events || []) {
      handleEvent(ev);
    }
    cursor = data.cursor;
    state.jobCursor = cursor;
    saveLiveSession();
    if (data.done || state._cancelSeen) {
      state._cancelSeen = false;
      break;
    }
    // Another cancel cleared jobId — stop polling this job.
    if (state.jobId !== jobId) break;
  }
  state.jobId = null;
  state.jobCursor = 0;
  updateRunBadge();
  saveLiveSession();
}

function handleEvent(ev) {
  // Always update the Live buffer; DOM mirrors only when mode === "live".
  if (state.bridgeRunning) {
    if (ev.type === "done" || ev.type === "error" || ev.type === "incumbent" || !state.live.layout) {
      state.bridgeMessage = ev.message || "";
    }
    syncBridgeProgress();
  }
  if (ev.type === "status" || ev.type === "attempt") {
    liveLog(ev.message || JSON.stringify(ev), ev.status === "found" ? "ok" : "info");
  } else if (ev.type === "incumbent") {
    liveLog(ev.message, "info");
    setLiveLayout(ev.layout);
    syncBridgeProgress();
  } else if (ev.type === "done") {
    const cls = ev.status === "found" ? "ok" : "bad";
    liveLog(ev.message || "Done", cls);
    if (ev.layout) {
      setLiveLayout(ev.layout);
      if (ev.layout.bridge_of_stab) {
        const blocks = ev.layout.bridge_of_stab;
        const total = new Set(blocks.flatMap(r => r.members)).size;
        const profiled = ev.layout.bridge_profile;
        const extras = blocks.filter(r => r.members.length > 1).length;
        liveLog(`Bridge placement · ${total} physical ancillas · ${extras}/${blocks.length} PCM checks use bridges.`, "ok");
        if (profiled) liveLog("Verified [[9,3,3]] schedule · 7 checks · 51 layers. Open Adaptive bridge decoder for live readouts.", "ok");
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
      const fpa = Math.max(0, Math.floor(Number(el("fpa").value) || 0));
      if (fpa > 0) {
        liveLog(
          `Hint: φ=${fpa} requires an exclusive idle neighbor per stabilizer. Try Flags per ancilla = 0, or a denser graph (e.g. grid with diagonals).`,
          "info"
        );
      }
    }
    if (ev.status === "found" && el("saveCase").checked && !ev.params?.auto_pcm && !ev.layout?.bridge_of_stab && state.jobId !== "wasm") {
      liveLog("Saved into Static cases (if server write succeeded).", "ok");
      refreshCatalog().then(() => {
        if (state.mode === "static") fillCaseSelect();
      });
    }
    if (state.mode !== "live") {
      setModeHint("Live search finished — switch back to Live to see the result.");
    }
  } else if (ev.type === "cancelled") {
    liveLog(ev.message || "Cancelled", "bad");
    state._cancelSeen = true;
  } else if (ev.type === "error") {
    liveLog(ev.message || "Error", "bad");
  }
}

async function cancelJob() {
  const id = state.jobId;
  liveLog("Cancelling…", "info");
  if (id === "wasm" && state.cancelWasmRun) {
    if (state.bridgeRunning) state.bridgeMessage = state.live.layout ?
      "Search cancelled. Showing a feasible placement. Optimality is unknown." : "Bridge search cancelled.";
    state.cancelWasmRun();
  } else if (state.backend === "wasm" || id === "wasm") {
    try {
      // Drop stale worker listeners so Progress lines are not duplicated.
      state.wasmRunId += 1;
      ensureWorker().postMessage({ type: "cancel" });
    } catch (e) {
      liveLog(String(e.message || e), "bad");
    }
  } else {
    try {
      // id may be null after reload; job 0 still clears a stuck server busy latch.
      await fetchJson(`/api/jobs/${id || 0}/cancel`, { method: "POST" });
    } catch (e) {
      liveLog(String(e.message || e), "bad");
    }
  }
  // Unblock Run immediately; poll loop exits when the server marks the job done.
  state.jobId = null;
  state.jobCursor = 0;
  state._cancelSeen = true;
  updateRunBadge();
  saveLiveSession();
  el("runBtn").disabled = false;
}

el("modeLive").addEventListener("click", () => setMode("live"));
el("modeStatic").addEventListener("click", () => setMode("static"));
for (const example of ["boris", "ler"]) {
  el(example + "Example").addEventListener("click", event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (state.mode === "static") loadCase(BORIS_CASE, example);
    else setMode("static", example);
  });
}
el("runMode").addEventListener("change", syncTaskParams);
el("bridgeJump").addEventListener("click", () => el("syndromeCircuit").scrollIntoView({ block: "start" }));
el("bridgeFocus").addEventListener("click", () => {
  state.fitBridge = !state.fitBridge;
  state.hoverHit = null;
  draw();
});
for (const id of ["useBridge", "bridgeLimit", "autoNMax", "autoWeightMax", "css", "distinct", "fpa"]) {
  el(id).addEventListener("change", () => { syncTaskParams(); saveLiveSession(); });
}
async function bridgeExample() {
  if (state.jobId || state.mode !== "live") return;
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
  await loadGraph("trihex-36");
  liveLog("[[9,3,3]] example ready · Auto PCM · k ≥ 3, d ≥ 3, n ≤ 9, weight ≤ 5. Press Run.");
  saveLiveSession();
}
el("bridgeExample").addEventListener("click", () => bridgeExample().catch(e => liveLog(e.message, "bad")));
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
  if (state.mode !== "live") return;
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
el("caseSelect").addEventListener("change", () => {
  if (state.mode !== "static") return;
  loadCase(el("caseSelect").value);
});
el("previewCustomBtn").addEventListener("click", previewCustomGraph);
el("runBtn").addEventListener("click", runLive);
el("cancelBtn").addEventListener("click", cancelJob);
el("cancelBadgeBtn").addEventListener("click", cancelJob);
window.addEventListener("resize", draw);

async function boot() {
  ensureCustomElDefault();
  const example = new URLSearchParams(location.search).get("example") === "bridge-933";
  const saved = example ? null : restoreLiveSession();
  if (saved?.form) applyRestoredForm(saved.form);
  ensureCustomElDefault();
  if (saved?.live) {
    Object.assign(state.live, saved.live);
    if (saved.live.graph || saved.live.logHtml) {
      // Avoid treating restored session as empty on catalog load.
      state.live.graph = saved.live.graph;
      state.live.layout = saved.live.layout;
    }
  }
  if (saved?.jobId) {
    state.jobId = saved.jobId;
    state.jobCursor = saved.jobCursor || 0;
  }

  state.mode = "live";
  el("modeLive").classList.add("active");
  el("modeStatic").classList.remove("active");
  setStaticChrome(false);
  syncTaskParams();
  await loadPresets(example);
  if (example) {
    await bridgeExample();
    const url = new URL(location.href);
    url.searchParams.delete("example");
    history.replaceState(null, "", url);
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
    if (saved.live.logHtml) {
      // Already restored via applyLiveToDom; mark resume quietly.
    }
  }

  updateRunBadge();

  if (state.jobId && state.jobId !== "wasm" && state.backend === "http") {
    el("runBtn").disabled = true;
    setModeHint("Resuming Live search after reload…");
    liveLog("(reloaded — resuming progress)", "info");
    try {
      await pollJob(state.jobId, state.jobCursor);
    } finally {
      el("runBtn").disabled = false;
      if (state.mode === "live") {
        setModeHint(liveHintForBackend());
      }
    }
  } else if (state.jobId === "wasm") {
    // In-browser jobs cannot resume across reload.
    state.jobId = null;
    state.jobCursor = 0;
    updateRunBadge();
  }
  if (state.mode === "live") setModeHint(liveHintForBackend());
  const demo = new URLSearchParams(location.search).get("example");
  if (demo === "boris" || demo === "ler") setMode("static", demo);
}

boot();

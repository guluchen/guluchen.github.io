// Resource budgets are local to this memory experiment. The main placement,
// including the reservations used by the inspector, stays untouched.
const el = id => document.getElementById(id);
const fields = [
  ["max_bridges", "memoryMaxBridges"], ["max_flags", "memoryMaxFlags"],
  ["max_bridge_sites", "memoryBridgeSites"], ["max_flag_sites", "memoryFlagSites"],
  ["max_qubits", "memoryMaxQubits"], ["limit", "memoryAllocationLimit"],
];

export function allocationControls({ layout, graph, signal }) {
  const toggle = el("memoryAllocate");
  const mode = el("memoryScheduling");
  const limits = el("allocationLimits");
  const hint = el("allocationHint");
  const size = graph.vertices.length;
  toggle.checked = false;
  toggle.disabled = !!layout.bridge_profile;
  el("memoryMaxBridges").value = String(Math.max(0, ...(layout.bridge_of_stab || []).map(r => r.edges.length)));
  el("memoryMaxFlags").value = Math.max(0, ...layout.flags_of_stab.map(fs => fs.length));
  for (const name of ["memoryBridgeSites", "memoryFlagSites", "memoryMaxQubits"]) {
    const input = el(name);
    input.max = size;
    input.value = "";
  }
  el("memoryMaxQubits").placeholder = String(size);
  el("memoryAllocationLimit").value = 4;
  el("allocationPolicy").textContent = (layout.distinct_ancilla === false ?
    "Checks can share sites after readout and reset. A shared site counts once." :
    "Each flag needs its own site. The original ancilla reuse policy still applies.") +
    " Data and syndrome roots stay fixed. More candidates take longer.";
  function sync() {
    if (mode.value === "fixed" || toggle.disabled) toggle.checked = false;
    limits.hidden = !toggle.checked;
    for (const [, id] of fields) el(id).disabled = !toggle.checked;
    hint.textContent = toggle.disabled ? "Adaptive bridge profiles keep the original primary circuit." :
      toggle.checked ? "Set upper limits for each protocol. The search can use fewer sites, including zero extra flags." :
      mode.value === "fixed" ? "Enabling this switches to Joint scheduling." : "Use the placed routes and the protocol’s usual flag rules.";
  }
  toggle.addEventListener("change", () => {
    if (toggle.checked && mode.value === "fixed") mode.value = "joint";
    mode.dispatchEvent(new Event("change"));
  }, { signal });
  sync();
  return {
    sync,
    read() {
      if (!toggle.checked || toggle.disabled || mode.value === "fixed") return undefined;
      const values = {};
      for (const [key, id] of fields) {
        const input = el(id);
        const label = input.closest("label").firstChild.textContent.trim();
        const n = Number(input.value);
        if (!input.checkValidity() || !Number.isSafeInteger(n)) {
          input.focus();
          throw new Error(label + " needs a whole number from " + input.min + " to " + input.max + ".");
        }
        if (input.value !== "") values[key] = n;
      }
      return values;
    },
  };
}

function node(tag, text, cls) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (cls) element.className = cls;
  return element;
}

function svgNode(tag, attrs) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

// Draw one check at a time. Physical indices in the witness are translated
// to the device's labels here, including nonconsecutive user-supplied IDs.
function routeDiagram(layout, i, vertices) {
  const root = layout.ancilla_of_stab[i];
  const route = layout.bridge_of_stab?.[i];
  const data = layout.data_of_qubit.filter(v => layout.h_x[i][v] || layout.h_z[i][v]);
  const members = route?.members || [root];
  const flags = layout.flags_of_stab[i];
  const labels = new Map();
  const points = new Map();
  const cols = Math.max(1, members.length);
  const span = 320;
  const midpoint = (j, n) => (j + 0.5) * span / n;
  const rows = Math.ceil(flags.length / 6);
  const top = rows * 47;
  const height = top + 78 + 47 * Math.ceil(data.length / 6);
  const svg = svgNode("svg", { viewBox: "0 0 " + span + " " + height, role: "img",
    "aria-label": "Physical resource connections for check S" + (i+1) });
  function point(v, role, x, y) {
    points.set(v, [x,y]);
    labels.set(v, role);
  }
  function grid(list, role, y) {
    list.forEach((v, j) => point(v, role, midpoint(j%6, Math.min(6, list.length - 6*Math.floor(j/6))), y+Math.floor(j/6)*47));
  }
  grid(flags, "flag", 22);
  members.forEach((v, j) => point(v, j === 0 ? "root" : "bridge", midpoint(j, cols), top+35));
  grid(data, "data", top+98);
  function line(a, b, role) {
    const [x1,y1] = points.get(a), [x2,y2] = points.get(b);
    const bent = y1 === y2 && Math.abs(x2-x1) > 150;
    const d = "M"+x1+","+y1 + (bent ? " Q"+((x1+x2)/2)+","+(y1-55)+" " : " L") + x2+","+y2;
    svg.append(svgNode("path", { d, class:role }));
  }
  for (const v of flags) line(root, v, "flag");
  for (const [a,b] of route?.edges || []) line(a,b,"bridge");
  data.forEach((v,j) => line(route?.controls[j] ?? root, v, "data"));
  for (const [v,[x,y]] of points) {
    const group = svgNode("g", { class:labels.get(v), transform:"translate("+x+","+y+")" });
    const id = String(vertices[v] ?? v);
    const title = svgNode("title", {});
    title.textContent = labels.get(v) + " · hardware " + id;
    const text = svgNode("text", { x:0, y:4, "text-anchor":"middle", "font-size": Math.min(13, 52/id.length) });
    text.textContent = id;
    group.append(title, svgNode("rect", { x:-22, y:-14, width:44, height:28, rx:labels.get(v)==="data"?14:5 }), text);
    svg.append(group);
  }
  return svg;
}

const labels = {
  placed: "Reserved first", compact: "Compact", parallel: "Spread flags",
  "no-extra-flags": "No flags", rerouted: "Rerouted", "rerouted-bare": "Route, no flags",
  shared: "Reuse", "single-flag": "One flag", selective: "Selective",
};

export function showAllocation(groups, names, vertices, download) {
  const details = el("allocationDetails");
  const view = el("allocationView");
  const cases = groups.map(g => g[0]).filter(c => c.report.allocation);
  const reports = cases.map(c => c.report);
  view.replaceChildren();
  details.hidden = reports.length === 0;
  if (details.hidden) {
    details.open = false;
    return;
  }
  const controls = node("div", null, "allocation-selectors");
  const protocol = node("select");
  protocol.id = "allocationProtocol";
  protocol.setAttribute("aria-label", "Allocated protocol");
  for (const r of reports) protocol.add(new Option(names[r.protocol.id], r.protocol.id));
  const check = node("select");
  check.id = "allocationCheck";
  check.setAttribute("aria-label", "Allocated check");
  controls.append(protocol, check);
  const info = node("p");
  const plot = node("div", null, "allocation-diagram");
  const legend = node("div", null, "allocation-legend");
  for (const [key, name] of [["root","Readout"],["bridge","Bridge"],["flag","Flag"],["data","Data"]]) {
    legend.append(node("span", name, key));
  }
  const connections = node("p");
  const table = node("table");
  table.setAttribute("aria-label", "Compared physical allocations");
  table.id = "allocationCandidates";
  const explain = node("p");
  const save = node("button", "Download selected placement", "cancel");
  save.type = "button";
  save.id = "allocationExport";
  view.append(controls, info, plot, legend, connections, table, explain, save);
  const current = () => reports[protocol.selectedIndex];

  function draw() {
    const { layout } = current().allocation;
    const i = check.selectedIndex;
    const root = layout.ancilla_of_stab[i];
    const route = layout.bridge_of_stab?.[i];
    const use = new Set(layout.flags_of_stab[i]);
    const shared = layout.flags_of_stab.flatMap((row,j) =>
      j !== i && row.some(v => use.has(v)) ? ["S"+(j+1)] : []);
    plot.replaceChildren(routeDiagram(layout, i, vertices));
    const support = layout.data_of_qubit.filter(v => layout.h_x[i][v] || layout.h_z[i][v]);
    const links = support.map((v,j) => {
      const gate = layout.h_x[i][v] ? layout.h_z[i][v] ? "Y" : "X" : "Z";
      return vertices[route?.controls[j] ?? root] + "–" + vertices[v] + " (" + gate + ")";
    });
    connections.textContent = "Data links · " + links.join(", ") + "." +
      (shared.length ? " Shares a flag with " + shared.join(", ") + "." : "");
  }
  function refresh() {
    const r = current();
    const { layout, candidates, chosen } = r.allocation;
    check.replaceChildren(...layout.ancilla_of_stab.map((v,i) =>
      new Option("S"+(i+1)+" · "+vertices[v], String(i))));
    const first = layout.ancilla_of_stab.findIndex((_,i) =>
      layout.flags_of_stab[i].length || layout.bridge_of_stab?.[i].edges.length);
    check.selectedIndex = Math.max(0,first);
    info.textContent = candidates[chosen].qubits + " qubits used · " + r.allocation.placed_qubits +
      " reserved in the original placement. The diagram shows hardware IDs for this experiment only.";
    table.replaceChildren();
    const head = table.createTHead().insertRow();
    for (const text of ["Candidate","Qubits","B / F","1 fault","Pair score"]) head.append(node("th",text));
    const body = table.createTBody();
    candidates.forEach((c, i) => {
      const row = body.insertRow();
      const selected = i === chosen;
      if (selected) row.classList.add("allocation-winner");
      const label = node("th", (selected ? "✓ " : "") + (labels[c.source] || c.source));
      label.scope = "row";
      const { X, Z } = c.score;
      const worst = Math.max(X.pair_mass, Z.pair_mass);
      const pair = worst ? worst.toPrecision(3) : "0";
      const cut = X.pair_truncated || Z.pair_truncated;
      const faults = X.single_failures + Z.single_failures;
      const safety = c.single_fault_ok ? "Pass" : String(faults) + " failed";
      row.append(label, node("td",c.qubits), node("td",c.bridge_sites+" / "+c.flag_sites),
        node("td",safety + (c.interval_verified === false ? "†" : "")),
        node("td",pair + (cut ? "*" : "")));
    });
    const clipped = candidates.some(c => c.score.X.pair_truncated || c.score.Z.pair_truncated);
    const unverified = candidates.some(c => c.interval_verified === false);
    explain.textContent = "B / F counts physical bridge and flag sites. Single-fault safety comes first. " +
      "Pair score is the larger X or Z fault-pair weight. Lower is better. Only the selected row is sampled for LER." +
      (clipped ? " * Partial pair sum. Complete sums take priority." : "") +
      (unverified ? " † Boris interval verification failed." : "");
    draw();
  }
  save.addEventListener("click", () => {
    const r = current();
    const { layout, active_couplers } = r.allocation;
    const params = { bridge_qubits: Math.max(0, ...(layout.bridge_of_stab || []).map(t => t.edges.length)),
      distinct_ancilla: layout.distinct_ancilla };
    const phi = new Set(layout.flags_of_stab.map(row => row.length));
    if (phi.size === 1) params.flags_per_ancilla = layout.flags_of_stab[0].length;
    // Native case files use active_couplers for the optional edges only.
    // The allocation report retains every required link for auditing.
    const key = (a,b) => a < b ? a+":"+b : b+":"+a;
    const graph = cases[protocol.selectedIndex].request.graph;
    const fixed = new Set(graph.edges.map(([a,b]) => key(a,b)));
    const extra = active_couplers.filter(([a,b]) => !fixed.has(key(vertices[a],vertices[b])));
    const data = { status:"found", vertex_ids:vertices, params,
      layout:{ ...layout, k:r.k, rank:layout.n-r.k, active_couplers:extra } };
    download("easyqecc-"+r.protocol.id+"-placement.json", JSON.stringify(data,null,2)+"\n", "application/json");
  });
  protocol.addEventListener("change",refresh);
  check.addEventListener("change",draw);
  refresh();
}

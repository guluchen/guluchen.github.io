// The drawing, move list and route diagram share the device's vertex order.
// Only the displayed IDs are hardware labels.
export function node(tag, text, cls) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (cls) element.className = cls;
  return element;
}

export function svgNode(tag, attrs) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

function graphMap(graph, coords, layout, activeMove, original) {
  const ids = graph.vertices;
  const byId = new Map(ids.map((id,v) => [id,v]));
  const roles = ids.map(() => []);
  const links = new Map();
  const key = (u,v) => u < v ? u + ":" + v : v + ":" + u;
  const add = (u,v,role) => links.set(key(u,v), [u,v,role]);
  for (const [a,b] of graph.edges) add(byId.get(a), byId.get(b), "idle");
  layout.data_of_qubit.forEach((v,q) => roles[v].push(["data", "q" + (q+1)]));
  layout.ancilla_of_stab.forEach((root, i) => {
    const row = "S" + (i+1);
    roles[root].unshift(["root", row]);
    const route = layout.bridge_of_stab?.[i];
    for (const [u,v] of route?.edges || []) {
      roles[v].push(["bridge", "Bridge " + row]);
      add(u,v,"bridge");
    }
    for (const v of layout.flags_of_stab[i]) {
      roles[v].push(["flag", "Flag " + row]);
      add(root,v,"flag");
    }
    const terms = layout.data_of_qubit.filter(v => layout.h_x[i][v] || layout.h_z[i][v]);
    terms.forEach((v,j) => add(route?.controls[j] ?? root, v, "data"));
  });
  const values = axis => coords.map(p => p[axis]);
  const left = Math.min(...values(0)), top = Math.min(...values(1));
  const dx = Math.max(...values(0)) - left, dy = Math.max(...values(1)) - top;
  let shortest = Infinity;
  for (const [a,b] of links.values()) {
    const d = Math.hypot(coords[a][0]-coords[b][0], coords[a][1]-coords[b][1]);
    if (d > 0) shortest = Math.min(d, shortest);
  }
  // Keep long and dense devices scrollable, within a bounded canvas.
  const span = Math.max(dx, dy) || 1;
  const scale = Math.min(2800/span, 48 / Math.min(shortest, span));
  const width = Math.max(190, dx*scale+54), height = dy*scale+54;
  const points = coords.map(([x,y]) => [(width-dx*scale)/2+(x-left)*scale, 27+(y-top)*scale]);
  const svg = svgNode("svg", { viewBox:"0 0 "+width+" "+height, role:"img",
    "aria-label":(original ? "Original" : "Selected") + " physical qubits and connections" });
  svg.style.minWidth = Math.ceil(width * .74) + "px";
  svg.style.maxWidth = Math.max(310, Math.min(1.3 * width, 620)) + "px";
  function line(u,v,cls) {
    const [x1,y1] = points[u], [x2,y2] = points[v];
    svg.append(svgNode("line", { x1, y1, x2, y2, class:cls }));
  }
  for (const [u,v,role] of links.values()) if (role === "idle") line(u,v,role);
  for (const [u,v,role] of links.values()) if (role !== "idle") line(u,v,role);
  if (activeMove) {
    const u = byId.get(activeMove.from), v = byId.get(activeMove.to);
    line(u,v,"transfer");
    for (const site of [u,v]) {
      const [cx,cy] = points[site];
      svg.append(svgNode("circle", { cx, cy, r:20, class:site===u ? "origin" : "target" }));
    }
  }
  points.forEach(([x,y],v) => {
    const role = roles[v][0]?.[0] || "idle";
    const label = roles[v].map(([,s]) => s).join(", ") || "Unused";
    const group = svgNode("g", { class:role, transform:"translate("+x+","+y+")" });
    const title = svgNode("title", {});
    title.textContent = label + " · " + ids[v];
    const rect = svgNode("rect", { x:-15, y:-14, width:30, height:28, rx:role==="data"?14:5 });
    const text = svgNode("text", { "text-anchor":"middle", y:5, "font-size":Math.min(15, 43/String(ids[v]).length) });
    text.textContent = ids[v];
    group.append(title, rect, text);
    svg.append(group);
  });
  return svg;
}

function positionScores(a) {
  const p = a.placement;
  const table = node("table");
  table.id = "positionScores";
  table.setAttribute("aria-label", "Best allocation per placement");
  const row = table.createTHead().insertRow();
  for (const h of ["Placement", "Data moved", "Roots moved", "Qubits", "Rated"]) row.append(node("th",h));
  const body = table.createTBody();
  for (const [i,entry] of p.positions.entries()) {
    const win = i === p.selected;
    const tr = body.insertRow();
    if (win) tr.className = "allocation-winner";
    const label = node("th", (win ? "✓ " : "") + "P"+i + (i === 0 ? " Input" : ""));
    label.scope = "row";
    tr.append(label, node("td",entry.moved_data), node("td",entry.moved_ancillas),
      node("td",entry.best === null ? "—" : a.candidates[entry.best].qubits), node("td",entry.rated));
  }
  return table;
}

// Selecting the input changes the inspection view only. The score,
// downloaded layout and memory runs always refer to the winner.
export function placementComparison(host, experiment, coords, inspect) {
  const a = experiment.report.allocation;
  const p = a.placement;
  host.replaceChildren();
  host.hidden = !p;
  if (!p) return;
  const { layout:seed, graph } = experiment.request;
  const tabs = node("div", null, "position-tabs");
  const original = node("button", "Original sites");
  const selected = node("button", "Selected · P" + p.selected);
  original.type = selected.type = "button";
  original.id = "placementOriginal";
  selected.id = "placementSelected";
  tabs.append(original,selected);
  const caption = node("p");
  caption.id = "placementCaption";
  const pane = node("div", null, "placement-map");
  const legend = node("div", null, "allocation-legend");
  for (const [key, name] of [["data","Data"],["root","Syndrome"],["bridge","Bridge"],["flag","Flag"]]) {
    legend.append(node("span", name, key));
  }
  const hasMap = coords?.length === graph.vertices.length && coords.every(
    pt => pt?.length === 2 && pt.every(Number.isFinite));
  pane.hidden = !hasMap;
  legend.hidden = !hasMap;
  const moving = p.data_moves.length + p.ancilla_moves.length;
  const changes = node("details");
  changes.id = "placementMoves";
  const count = p.data_moves.length + " data · " + p.ancilla_moves.length + " syndrome moves";
  const hint = node("p", moving ? "Select a move to mark the old site with a dashed ring and the new site with a solid ring." :
    "Data and syndrome sites stayed in place. Resource choices can still change.");
  changes.append(node("summary",count));
  const moves = node("div", null, "placement-moves");
  let activeMove, input = false;
  function draw() {
    if (hasMap) pane.replaceChildren(graphMap(graph,coords,input ? seed : a.layout,activeMove,input));
  }
  for (const [prefix, list] of [["q",p.data_moves],["S",p.ancilla_moves]]) {
    for (const m of list) {
      const b = node("button", prefix + (m.index+1) + " · " + m.from + " → " + m.to);
      b.type = "button";
      b.setAttribute("aria-pressed","false");
      b.addEventListener("click", () => {
        activeMove = activeMove === m ? null : m;
        for (const item of moves.children) item.setAttribute("aria-pressed", String(item === b && !!activeMove));
        draw();
      });
      moves.append(b);
    }
  }
  if (moving && hasMap) changes.append(hint);
  changes.append(moves);
  const note = node("p", "P0 optimizes resources at the original data and syndrome sites. Qubits shows the best allocation in each row." +
    (p.positions.length === 1 ? " The search found no alternative positions." : "") +
    (p.positions.some(v => v.best === null) ? " A dash means no allocation qualified at those sites." : "") +
    (p.cutoff ? " A placement search limit was reached." : " Search is bounded."));
  if (p.positions[0].best === null) {
    const cause = a.rejected.find(r => r.position === 0)?.reason;
    if (cause) note.append(node("span", " P0 · " + cause));
  }
  host.append(tabs,caption,pane,legend,moving ? changes : hint,positionScores(a),note);
  function choose(originalView) {
    input = originalView;
    original.setAttribute("aria-pressed",String(input));
    selected.setAttribute("aria-pressed",String(!input));
    caption.textContent = input ? "Input reservations · " + a.placed_qubits + " physical qubits" :
      "Selected circuit · " + a.candidates[a.chosen].qubits + " physical qubits";
    draw();
    inspect(input ? seed : a.layout);
  }
  original.addEventListener("click", () => choose(true));
  selected.addEventListener("click", () => choose(false));
  choose(false);
}

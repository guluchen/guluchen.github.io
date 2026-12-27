export const $ = id => document.getElementById(id);
export const all = selector => Array.from(document.querySelectorAll(selector));
export function el(tag, cls, ...content) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...content);
  return node;
}
export function svg(tag, attrs, label) {
  const node = document.createElementNS("http://www.w3.org/2000/svg",tag);
  for (const [name,value] of Object.entries(attrs)) node.setAttribute(name,value);
  if (label != null) node.textContent = label;
  return node;
}

const paths = {
  right:"M4 12h16m-7-7 7 7-7 7",left:"M20 12H4m7-7-7 7 7 7",arrow:"M6 18 18 6M7 6h11v11",
  play:"M6 4v16l13-8Z",stop:"M5 5h14v14H5Z",close:"M6 6l12 12M6 18 18 6",
  help:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14m0 3h.01",
  download:"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5", upload:"M12 15V3M7 8l5-5 5 5M4 15v5h16v-5",
  edit:"m14 6 4 4m-15 11 5-1L21 7l-4-4L4 16Z", plus:"M4 12h16M12 4v16",minus:"M4 12h16",
  fit:"M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",hash:"M5 8h16M3 16h16M10 3 6 21M18 3l-4 18",
  more:"M5 12h.1m6.9 0h.1m6.9 0h.1",check:"m4 12 5 5L20 6",lock:"M6 10h12v11H6ZM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
  book:"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14",
  tools:"M3 4h18v16H3ZM3 9h18M9 9v11",circuit:"M2 6h20M2 18h20M7 6v12m10-12v12M4 3h6v6H4Zm10 12h6v6h-6Z",
  chart:"M3 19h18M6 14v-3m6 3V4m6 10V8",reset:"M4 4v6h6m-6 0a8.5 8.5 0 1 1 2 8",
  tune:"M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m8 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  chip:"M6 6h12v12H6ZM9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3",
};
export function icon(key) {
  const node = svg("svg",{width:18,height:18,viewBox:"0 0 24 24","aria-hidden":"true",fill:"none",
    stroke:"currentColor","stroke-width":key === "more" ? 3.6 : 1.8,"stroke-linecap":"round","stroke-linejoin":"round"});
  node.append(svg("path",{d:paths[key],fill:["play","stop"].includes(key) ? "currentColor" : "none"}));
  return node;
}
export function icons() {
  for (const s of all("[data-icon]")) s.replaceWith(icon(s.dataset.icon));
}

export function routeIcon(kind) {
  const node = svg("svg",{width:30,height:24,viewBox:"0 0 34 26","aria-hidden":"true"});
  const arch = {
    direct:[[[17,13],[17,3],[3,13],[31,13],[17,23]],[[0,1],[0,2],[0,3],[0,4]],1],
    bridge:[[[11,13],[23,13],[3,4],[3,22],[31,4],[31,22]],[[0,1],[0,2],[0,3],[1,4],[1,5]],2],
    tangled:[[[5,13],[29,13],[17,3],[17,23]],[[0,2],[2,1],[0,3],[3,1]],2],
    mixed:[[[4,13],[17,13],[30,13],[10,3],[10,23],[30,3],[30,23]],[[0,3],[3,1],[0,4],[4,1],[1,2],[2,5],[2,6]],3],
  };
  const [nodes,edges,aux] = arch[kind];
  for (const [a,b] of edges) node.append(svg("line",{x1:nodes[a][0],y1:nodes[a][1],x2:nodes[b][0],y2:nodes[b][1],
    stroke:"currentColor","stroke-width":1.7}));
  nodes.forEach(([cx,cy],i) => node.append(svg("circle",{cx,cy,r:i<aux ? 3.1 : 2.3,
    fill:i<aux ? "currentColor" : "var(--surface)",stroke:"currentColor","stroke-width":1.5})));
  return node;
}

export function button(label, cls, action) {
  const node=el("button",cls,label);
  node.type="button";
  node.addEventListener("click",action);
  return node;
}
export function metric(name,value) {
  return el("div","metric",el("span","",name),el("strong","",String(value)));
}
export function pill(text,cls="") { return el("span","pill "+cls,text); }

export function show(id, visible) { $(id).hidden = !visible; }
export function enableGroup(id, enabled) {
  show(id,enabled);
  for (const c of $(id).querySelectorAll("input,textarea,select,button")) c.disabled = !enabled;
}
export function download(name,source,mime = "text/plain") {
  const blob = new Blob([source],{type:mime});
  const link = el("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export function saveJSON(name,data) { download(name, JSON.stringify(data,null,2)+"\n","application/json"); }

export function basename(name) {
  return name.replace(/[^a-zA-Z0-9_-]/g,"-").slice(0,96) || "custom";
}
export function rate(value) {
  // One failure in 100 million shots is 0.000001%. Keep rare events visible.
  // Wilson endpoints can differ from zero by floating-point roundoff.
  if (value > Number.EPSILON && value < 1e-5) return Number((100*value).toPrecision(3)) + "%";
  const digits = value > 0.99999 ? 8 : 4;
  return (100*value).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:digits})+"%";
}
export function number(value) { return value.toLocaleString("en-US"); }
export function note(content) { return el("p","hint",content); }
export function options(id,entries,value) {
  $(id).replaceChildren(...entries.map(([key,label,disabled]) => {
    const opt = new Option(label,key);
    opt.disabled = !!disabled;
    return opt;
  }));
  if (entries.some(([key,,d]) => key === value && !d)) $(id).value = value;
}

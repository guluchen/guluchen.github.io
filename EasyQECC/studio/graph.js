import { $, el, svg, pill, show } from "./ui.js";
import { edgeKey } from "../hardware.js?v=20261223-placement1";
import { routeEdges } from "./pcm.js";

// Preserve supplied coordinates. Infer one of the rectangular example
// grids only when the topology is a bundled example with a matching size.
function coordinates(hw) {
  const { graph, N } = hw;
  if (graph.coords?.length === N && graph.coords.every(p => p?.length === 2 && p.every(Number.isFinite))) {
    return graph.coords;
  }
  const grid = /^(grid|tri|moore)-(\d+)x(\d+)/.exec(graph.id);
  if (grid && Number(grid[2])*Number(grid[3]) === N) {
    const w = Number(grid[3]);
    return hw.vertices.map(i => [i%w + (grid[1] === "tri" ? Math.floor(i/w)*0.5 : 0), Math.floor(i/w)]);
  }
  if (graph.id.startsWith("path-")) return hw.vertices.map(i => [i,0]);
  return hw.vertices.map(i => [Math.sin(2*i*Math.PI/N),-Math.cos(2*i*Math.PI/N)]);
}

export function coordsFor(hw,width,height) {
  const xy = coordinates(hw);
  const x = xy.map(p => p[0]), y = xy.map(p => p[1]);
  const minX = Math.min(...x), minY = Math.min(...y);
  const dx = Math.max(...x)-minX, dy = Math.max(...y)-minY;
  const pad = Math.min(49,width*0.107,height*0.11);
  const scale = Math.min((width-pad*2)/(dx||1), (height-pad*2)/(dy||1));
  const points = xy.map(([x,y]) => [width/2+(x-minX-dx/2)*scale,height/2+(y-minY-dy/2)*scale]);
  let nearest = Math.min(width, height);
  for (let i = 1; i < points.length; i++) for (let j = 0; j < i; j++) {
    const d = Math.hypot(points[i][0]-points[j][0],points[i][1]-points[j][1]);
    if (d && d < nearest) nearest = d;
  }
  const fill=hw.azure?.kind==="all-to-all" ? 0.39 : 0.25;
  return { points, radius:Math.max(2.6,Math.min(21,nearest*fill,width/20)) };
}

const roles = {data:"Data", root:"Syndrome", bridge:"Bridge", shared:"Syndrome / bridge", tangled:"Tangled", flag:"Flag", idle:"Idle", site:"Qubit"};
const describe = (type, text) => el("span","legend-item",el("i","dot "+type),text);

export function network(inspect) {
  const board=$("board"), graph=$("network");
  let zoom = 1, pan = [0,0], showLabels = true, view, drag;
  let width = 0, height = 0;
  const layer = svg("g",{});
  graph.append(layer);
  function position() {
    const lim = (x,v) => Math.min(v,Math.max(-v,x));
    pan = [lim(pan[0],width*(zoom-1)/2),lim(pan[1],height*(zoom-1)/2)];
    layer.setAttribute("transform","translate("+(width*(1-zoom)/2+pan[0])+" "+(height*(1-zoom)/2+pan[1])+") scale("+zoom+")");
    board.classList.toggle("zoomed", zoom>1);
    $("out").disabled = zoom === 1;
    $("in").disabled = zoom >= 6;
  }
  function reset() { zoom=1; pan=[0,0]; position(); }
  function magnify(f) {
    const next = Math.max(1,Math.min(6,zoom*f));
    pan = pan.map(x => x*next/zoom);
    zoom=next;
    draw();
  }
  $("in").onclick=() => magnify(1.4);
  $("out").onclick=() => magnify(1/1.4);
  $("fit").onclick=() => { reset(); draw(); };
  $("labels").onclick=() => {
    showLabels=!showLabels;
    $("labels").setAttribute("aria-pressed",showLabels);
    draw();
  };
  graph.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    drag={id:e.pointerId, x:e.clientX, y:e.clientY, start:pan, moved:false, node:e.target.closest("[data-site]")};
    if (zoom > 1) graph.setPointerCapture(e.pointerId);
  });
  graph.addEventListener("pointermove",e => {
    if (drag?.id !== e.pointerId) return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
    if (Math.abs(dx)+Math.abs(dy) > 5) drag.moved=true;
    if (drag.moved && zoom>1) {
      pan=[drag.start[0]+dx,drag.start[1]+dy];
      position();
    }
  });
  graph.addEventListener("pointerup",e => {
    const old=drag; drag=null;
    if (old?.id === e.pointerId && !old.moved) inspect(old.node ? Number(old.node.dataset.site) : null);
  });
  graph.addEventListener("pointercancel",()=>{ drag=null; });
  function draw() {
    if (!view || !board.clientWidth) return;
    const {hw,p,check,site,graphName,flags} = view;
    const allPairs=hw.azure?.kind==="all-to-all";
    width=graph.clientWidth; height=graph.clientHeight;
    graph.setAttribute("viewBox","0 0 "+width+" "+height);
    const {points, radius:r} = coordsFor(hw,width,height);
    const role=hw.vertices.map(() => p ? "idle" : "site"), rows=hw.vertices.map(() => []);
    const all=new Set(), focused=new Set(), marked=new Set();
    if (p) {
      p.data.forEach(v => role[v]="data");
      const roots=new Set(p.routes.map(r=>r.sites[0]));
      const bridges=new Set();
      for (const [i,rt] of p.routes.entries()) {
        const route = flags ? { ...rt, flags:flags[i] } : rt;
        const root = route.sites[0];
        role[root]="root";
        for (const v of route.sites.slice(1)) {
          if (route.kind==="bridge") bridges.add(v);
          if (role[v] !== "root" || check === i) role[v]=route.kind;
        }
        route.flags.forEach(v => role[v]="flag");
        for (const [u,v] of routeEdges(route)) {
          all.add(edgeKey(u,v));
          for (const a of [u,v]) if (!rows[a].includes(i)) rows[a].push(i);
          if (i === check) {
            marked.add(u); marked.add(v);
            focused.add(edgeKey(u,v));
          }
        }
      }
      // An ancilla can measure one row and act as a bridge on another.
      for (const v of bridges) if (roots.has(v)) role[v]="shared";
      if (check != null) {
        const rt = p.routes[check];
        for (const v of rt.sites.slice(1)) role[v]=rt.kind;
        role[rt.sites[0]]="root";
        for (const v of (flags ? flags[check] : rt.flags)) role[v]="flag";
      }
    }
    if (site != null) {
      marked.add(site);
      for (const v of hw.adj[site]) { marked.add(v); focused.add(edgeKey(site,v)); }
    }
    const background = svg("g",{}), foreground = svg("g",{}), nodes=svg("g",{});
    for (const [u,v] of hw.edges) {
      const key=edgeKey(u,v);
      const active=marked.size ? focused.has(key) : all.has(key);
      const which=active ? "on" : p || marked.size ? "idle" : "";
      const [x1,y1]=points[u], [x2,y2]=points[v];
      const attrs={x1,y1,x2,y2,class:"link "+which,"stroke-width":Math.max(1,Math.min(active ? 3.4 : 2.5,r*0.19))};
      // Keep every available pair inspectable without letting a dense
      // background obscure a selected qubit or an actual check route.
      if(allPairs && !active) {
        attrs.opacity=p || marked.size ? 0.025 : 0.14;
        attrs["stroke-width"]=0.9;
      }
      if (!hw.hard.has(key)) attrs["stroke-dasharray"]="4 4";
      (active ? foreground : background).append(svg("line",attrs));
    }
    const labelled=showLabels && r*zoom>=8;
    hw.vertices.forEach(i => {
      const [x,y]=points[i], key=role[i];
      const active=(!marked.size || marked.has(i));
      const g=svg("g",{transform:"translate("+x+","+y+")","data-site":i,
        class:"node "+key+(active ? "" : " faded")});
      const label=roles[key]+" · "+hw.ids[i]+(rows[i].length ? " · "+rows[i].map(v => "S"+(v+1)).join(", ") : "");
      g.append(svg("title",{},label));
      if (site===i || marked.has(i) && site==null || (!p && !marked.size && r>12)) {
        g.append(svg("circle",{r:r+3.4,class:"halo"}));
      }
      g.append(svg("circle",{r,class:"disc","stroke-width":Math.min(2,r/5)}));
      if (key==="shared") {
        const a=r-Math.min(1,r/10);
        g.append(svg("path",{d:`M0 ${-a} A${a} ${a} 0 0 1 0 ${a}Z`,fill:"var(--bridge)","pointer-events":"none"}));
      }
      if (labelled) g.append(svg("text",{x:0,y:r*.225,"text-anchor":"middle","font-size":String(hw.ids[i]).length>2 ? r*.58 : r*.69},hw.ids[i]));
      nodes.append(g);
    });
    layer.replaceChildren(background,foreground,nodes);
    position();
    $("graphTitle").textContent = p ? "Qubit placement" : "Connectivity graph";
    $("graphLabel").textContent=graphName+" · "+hw.N+" qubits · "+hw.edges.length+
      (allPairs?" gate pairs":hw.azure?" design links":" couplers");
    graph.setAttribute("aria-label", $("graphLabel").textContent);
    const legend = $("legend");
    legend.replaceChildren();
    if (p) for (const key of ["data","root","bridge","shared","tangled","flag","idle"]) {
      if (role.includes(key)) legend.append(describe(key,roles[key]));
    }
    else {
      const degree=el("span","degree","Up to "+hw.degree+" direct "+(hw.degree===1?"neighbour":"neighbours")+" per qubit");
      degree.title="Maximum number of adjacent qubits in the graph. Code distance d is a separate property of the PCM.";
      if(allPairs) degree.textContent="All-to-all · "+hw.degree+" partners per qubit";
      legend.append(describe("site","Qubit"),describe("line",allPairs?"Gate pair":"Coupler"),degree);
    }
    if (hw.groups.length) legend.append(describe("optional","Optional"));
    show("graphTag",check != null || site != null);
    $("graphTag").textContent = check != null ? "S"+(check+1)+" · "+p.routes[check].kind :
      site != null ? "Qubit "+hw.ids[site] : "";
    show("siteInfo",site != null);
    if (site != null) {
      const title=el("b","",roles[role[site]]+" "+hw.ids[site]);
      const details=el("span","meta","Neighbours "+(hw.adj[site].map(v => hw.ids[v]).join(", ") || "—"));
      $("siteInfo").replaceChildren(title,details,...rows[site].map(i => pill("S"+(i+1))));
    }
  }
  new ResizeObserver(draw).observe(board);
  return state => {
    if (view?.hw !== state.hw) reset();
    view=state;
    draw();
  };
}

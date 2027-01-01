// The contract between synthesis and extraction. All wire numbers here are
// dense vertex indices. Original, possibly sparse, IDs appear only in views.
import { hardware, edgeKey } from "../hardware.js?v=20261223-placement1";
import { pauliWord, rank } from "./readout.js";

export const methods = ["direct", "bridge", "tangled", "mixed"];
export const title = str => str.charAt(0).toUpperCase() + str.slice(1);
export const kinds = p => [...new Set(p.routes.map(r => r.kind))];
// A method permits a set of routes. Keep it even when SAT used only a
// subset. For legacy placements or inconsistent metadata use the least
// permissive method that can reproduce every actual contact.
export function pcmMethod(p, requested) {
  const types=kinds(p).filter(k=>k!=="direct");
  if (methods.includes(requested) && (requested==="mixed" || types.every(k=>k===requested))) {
    return requested;
  }
  return types.length>1 ? "mixed" : types[0] ?? "direct";
}
export const codeLabel = p => "[[" + [p.n, p.k, p.d ?? "?"].join(", ") + "]]";
export const routeEdges = r => [...r.tree, ...r.controls.map(([a,b]) => [a,b]),
  ...r.flags.map(v => [r.sites[0],v])];
export const routeSites = r => [...r.sites, ...r.flags];

// A site counts once per check, independent of its role and the number of
// contacts or measurement rounds. assertPlacement rejects duplicates in a row.
export function sharingUsage(p) {
  const loads=new Map();
  for (const v of p.routes.flatMap(routeSites)) loads.set(v,(loads.get(v) ?? 0)+1);
  const values=[...loads.values()];
  return {peak:Math.max(0,...values), shared:values.filter(n=>n>1).length};
}

export function graphInfo(graph, el) {
  const hw = hardware(graph, el);
  const optional = [...new Set(hw.groups.flat())];
  const edges = [...hw.hard, ...optional].map(s => s.split(":").map(Number));
  return { ...hw, edges, graph, el, degree:Math.max(0,...hw.adj.map(a => a.length)) };
}

export function pointFromLayout(layout, distance = null) {
  const { data_of_qubit:data, n, k, m } = layout;
  const pcm = [], routes = [];
  for (let i = 0; i < m; i++) {
    const root = layout.ancilla_of_stab[i];
    const bridge = layout.bridge_of_stab?.[i], controls = [];
    const row = data.map(v => {
      const a = "IXZY"[Number(layout.h_x[i][v]) + 2*Number(layout.h_z[i][v])];
      if (a !== "I") controls.push([bridge ? bridge.controls[controls.length] : root, v, a]);
      return a;
    }).join("");
    pcm.push(row);
    routes.push({ kind:bridge?.edges.length ? "bridge" : "direct", sites:bridge?.members ?? [root],
      tree:bridge?.edges ?? [], controls, flags:layout.flags_of_stab?.[i] ?? [], corners:[] });
  }
  const d = layout.catalog_distance ?? distance;
  const t = d == null ? null : Math.floor((d-1)/2);
  return { data, n, k, rank:n-k, d, t, score:t == null ? null : k*t*t/n, css:layout.css,
    total_sites:n+new Set(routes.flatMap(routeSites)).size, pcm, routes,
    distance_check:layout.catalog_distance ? "catalog" : d ? "bundled" : "unknown" };
}

export function layoutFromPoint(p, hw) {
  if (kinds(p).includes("tangled")) return null;
  const { n, k, data, routes, pcm } = p;
  const dataIndex = new Map(data.map((v, i) => [v, i]));
  const part = axis => pcm.map(row => hw.vertices.map(v =>
    Number(dataIndex.has(v) && axis.includes(row[dataIndex.get(v)]))));
  const active = new Set(routes.flatMap(routeEdges).map(([u,v]) => edgeKey(u,v)));
  const layout = { n, k, m:pcm.length, rank:n-k, css:p.css, stabilizers:pcm, catalog_distance:p.d,
    h_x:part("XY"), h_z:part("ZY"), data:hw.vertices.map(v => Number(dataIndex.has(v))),
    data_of_qubit:data, ancilla_of_stab:routes.map(r => r.sites[0]), flags_of_stab:routes.map(r => r.flags),
    active_couplers:[...active].filter(e => !hw.hard.has(e)).map(e => e.split(":").map(Number)) };
  // assertPlacement already enforced the per-site limit and disjoint roles.
  // A saved point loses the legacy flag policy. Boris treats an omitted
  // value as exclusive, so restore sharing only for flags actually reused.
  const flags=layout.flags_of_stab.flat();
  if (new Set(flags).size < flags.length) layout.distinct_ancilla=false;
  if (kinds(p).includes("bridge")) {
    layout.bridge_of_stab = routes.map(r => ({ members:r.sites, edges:r.tree,
      controls:[...r.controls].sort((a,b) => dataIndex.get(a[1])-dataIndex.get(b[1])).map(c => c[0]) }));
  }
  return layout;
}

export function assertPlacement(p, hw, request) {
  const { data, routes, pcm, n, k } = p;
  const valid = v => Number.isInteger(v) && v >= 0 && v < hw.N;
  if (!Number.isInteger(n) || n <= 0 || n !== data.length || !data.every(valid) ||
      new Set(data).size !== n || !routes.length || routes.length !== pcm.length ||
      pcm.some(row => row.length !== n || /[^IXYZ]/.test(row) || /^I+$/.test(row)) ||
      rank(pcm.map(pauliWord)) !== n-k) throw Error("Invalid PCM size, rank or data placement.");
  for (const r of routes) {
    if (!r || !["direct","bridge","tangled"].includes(r.kind) ||
        !["sites","tree","flags","corners","controls"].every(key=>Array.isArray(r[key])) ||
        !r.sites.length || r.sites.length+r.flags.length>hw.N || r.tree.length>=hw.N ||
        r.controls.length>2*n || r.corners.length>2 ||
        r.tree.some(e=>!Array.isArray(e) || e.length!==2) ||
        r.controls.some(e=>!Array.isArray(e) || e.length!==3 || typeof e[2]!=="string")) {
      throw Error("Each check needs a valid set of sites, edges and Pauli contacts.");
    }
  }
  const space=request?.synth?.engine==="space";
  const limit=space ? 0 : request?.max_shared_ancilla ?? (request?.distinct_ancilla ? 0 : null);
  if (space) {
    if (request.css && (!p.css || pcm.some(s=>!/^([IX]+|[IZ]+)$/.test(s)))) {
      throw Error("CSS checks only requires every SPACE row to use a single Pauli type, X or Z.");
    }
    const flags=request.flags_per_ancilla ?? 0;
    if (!Number.isInteger(flags) || flags<0 || flags>255 || (request.max_shared_ancilla ?? 0)!==0 ||
        routes.some(r => r.flags.length!==flags || r.sites.length>2)) {
      throw Error("SPACE requires dedicated ancillas and the requested flag count on every check.");
    }
  }
  if (request?.place_method && (pcmMethod(p,request.place_method)!==request.place_method ||
      routes.some(r => r.tree.length > (request.bridge_qubits ?? 0) || r.flags.length !== (request.flags_per_ancilla ?? 0)))) {
    throw Error("Placement does not match the selected geometry, bridge budget or flag count.");
  }
  if (request?.mode==="place" && request.matrix==="custom" && typeof request.matrix_text==="string") {
    const rows=request.matrix_text.split("\n").map(line=>line.split("#")[0].trim().toUpperCase().replace(/[_.]/g,"I")).filter(Boolean);
    if (rows.length!==pcm.length || rows.some((row,i)=>row!==pcm[i])) {
      throw Error("The placement changed the supplied Pauli matrix or its column order.");
    }
  }
  if (limit!=null && (!Number.isInteger(limit) || limit<0 || limit>255 || sharingUsage(p).peak>limit+1)) {
    throw Error("Placement exceeds the requested ancilla sharing limit.");
  }
  const active = new Set(), helpers = new Set(routes.flatMap(r => r.sites));
  for (const [i, r] of routes.entries()) {
    const fail = () => { throw Error("Invalid placement or parity for check S" + (i+1) + "."); };
    for (let j = 0; j < i; j++) {
      let anti = 0;
      for (let q = 0; q < n; q++) {
        const a = pcm[i][q], b = pcm[j][q];
        if (a !== "I" && b !== "I" && a !== b) anti ^= 1;
      }
      if (anti) fail();
    }
    const aux = routeSites(r);
    if (new Set(aux).size !== aux.length || aux.some(v => !valid(v) || data.includes(v)) ||
        r.flags.some(v => helpers.has(v))) fail();
    const product = Array(n).fill(0);
    const hits = Array(n).fill(0);
    for (const [a, v, axis] of r.controls) {
      const q = data.indexOf(v);
      if (!r.sites.includes(a) || q < 0 || !/^[XYZ]$/.test(axis)) fail();
      product[q] ^= "IXZY".indexOf(axis);
      hits[q]++;
    }
    if (product.map(v => "IXZY"[v]).join("") !== pcm[i]) fail();
    if (r.kind === "tangled") {
      if (r.sites.length !== 2 || r.corners.length !== 2 || new Set(r.corners).size !== 2 ||
          r.tree.length || r.corners.some(q => !r.sites.every(s => r.controls.some(([a,v]) => v===q && s===a)))) fail();
      // Tangling requires opposite contact order *and* the correct sign
      // at each shared corner. A support-only check would miss both.
      for (const [j, v] of r.corners.entries()) {
        const [a,b] = r.controls.filter(e => e[1] === v);
        const pair = { X:"YZ", Y:"ZX", Z:"XY" }[pcm[i][data.indexOf(v)]];
        if (!b || a[0] !== r.sites[j] || b[0] !== r.sites[1-j] || a[2]+b[2] !== pair) fail();
      }
    } else {
      const used = new Set([r.sites[0]]);
      for (const [a,b] of r.tree) {
        if (!used.has(a) || used.has(b)) fail();
        used.add(b);
      }
      if (r.kind !== (r.tree.length ? "bridge" : "direct") || r.corners.length ||
          used.size !== r.sites.length || r.sites.some(v => !used.has(v))) fail();
    }
    if (hits.some((h,q) => h !== (r.corners.includes(data[q]) ? 2 : Number(pcm[i][q] !== "I")))) fail();
    for (const [u,v] of routeEdges(r)) {
      if (!hw.adj[u]?.includes(v)) fail();
      active.add(edgeKey(u,v));
    }
  }
  if (hw.groups.some(g => g.filter(e => active.has(e)).length > 1)) {
    throw Error("Placement uses mutually exclusive couplers.");
  }
}

export function candidates(event, hw, knownDistance, request) {
  if (event.type === "error") throw Error(event.message);
  const list = event.synth?.witnesses ?? (event.layout ? [pointFromLayout(event.layout, knownDistance)] : []);
  if (event.placement) {
    const {n,k,d:catalog}=event.placement;
    const d=catalog ?? knownDistance ?? null;
    const t=d==null ? null : Math.floor((d-1)/2);
    list.push({...event.placement,d,t,score:t==null ? null : k*t*t/n,
      distance_check:catalog ? "catalog" : d ? "bundled" : "unknown"});
  }
  if(request?.synth?.engine==="space") {
    const p=list[0];
    if(event.synth?.engine!=="space" || event.synth.method!==request.synth.method ||
       event.synth.d_min!==request.synth.d_min || list.length>1 ||
       (event.synth.flags_per_ancilla ?? 0)!==(request.flags_per_ancilla ?? 0) ||
       (event.synth.css_only ?? false)!==(request.css ?? false) ||
       (p && (event.synth.counts?.stop!=="found" || p.k<1 || !Number.isInteger(p.d) ||
         p.d<request.synth.d_min || pcmMethod(p,request.synth.method)!==request.synth.method))) {
      throw Error("The solver returned a result inconsistent with the SPACE request.");
    }
  }
  return list.map(p => {
    assertPlacement(p, hw, request);
    return { p, layout:event.layout ?? layoutFromPoint(p, hw), pcmMethod:pcmMethod(p,event.synth?.method ?? request?.place_method) };
  }).sort((a,b) => b.p.score-a.p.score || a.p.total_sites-b.p.total_sites);
}

export function noResult(event) {
  const stop = event.synth?.counts.stop ?? event.status;
  if (event.synth?.engine==="space") {
    const f=event.synth.flags_per_ancilla ?? 0;
    const target="d ≥ "+event.synth.d_min+(event.synth.css_only?" under the CSS constraint":"")+
      (f?" with "+f+" dedicated flag"+(f===1?"":"s")+" per check":"");
    if(stop==="exhausted") return "SPACE completed the search. No code meets "+target+
      " on this graph with "+title(event.synth.method)+" and dedicated ancillas. Try a lower distance, a different geometry or SAT with sharing.";
    if(stop==="resource_limit") return "SPACE reached its resource limit. Feasibility is unknown. Try a sparser graph or Direct.";
    if(stop==="timeout") return "SPACE reached the time limit. Feasibility for "+target+" is unknown. Try a longer time limit.";
  }
  const reason = {
    exhausted:"The search exhausted the current constraints without a usable placement. Try allowing helpers or sharing ancillas.",
    model_limit:"The model budget ended before finding a solution. Increase the model limit or relax a constraint.",
    timeout:"Time limit reached. Feasibility is still unknown. Increase the limit or try a smaller instance.",
    interrupted:"Search interrupted. Feasibility is still unknown. You can retry.",
    distance_work_limit:"The exact code-distance check reached its work limit. Try a smaller code.",
  };
  return event.message || reason[stop] || "No placement returned for these settings. Try a different graph or constraints.";
}

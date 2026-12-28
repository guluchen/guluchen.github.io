// A Tangled check can cover a union of neighborhoods through two shared
// data. Direct-center, planar Tanner and single-center overlap tests cannot
// be applied to this catalogue. These are necessary conditions only.
import { hardware } from "../hardware.js?v=20261223-placement1";

export function routeLimits(graph, request) {
  const {N, adj} = hardware(graph,request.el);
  const flags = request.flags_per_ancilla || 0;
  const extra = request.place_method==="mixed" ? request.bridge_qubits : 0;
  const degree = Math.max(0,...adj.map(row=>row.length));
  const limits = [0,Math.max(0,degree-flags),0,0];
  const near = adj.map(row=>new Set(row));
  for(let a=0; a<N; a++) for(let b=a+1; b<N; b++) {
    const edge = Number(near[a].has(b));
    const left = adj[a].length-edge, right = adj[b].length-edge;
    if(Math.max(left,right)<flags) continue;
    let common = 0;
    for(const v of adj[a]) if(near[b].has(v)) common++;
    if((extra && edge) || (common>=2 && Math.max(left,right)>=flags+2)) {
      limits[2] = Math.max(limits[2],left+right-common-flags);
    }
  }
  // Three connected sites spend at least four degree slots on their tree.
  if(extra>=2) limits[3]=Math.max(0,3*degree-4-flags);
  return limits;
}

export function rankedRoutes(indexes, graph, request, limits) {
  const flags = request.flags_per_ancilla || 0;
  const capacity = 1+(request.max_shared_ancilla ?? (request.distinct_ancilla ? 0 : Infinity));
  const all = new Map();
  for(const index of indexes) for(const code of index) {
    if(code.k<(request.auto_k_min??1) || code.d<(request.auto_d_min??1) ||
       code.n>(request.auto_n_max??graph.n_vertices) || code.weight>(request.auto_weight_max??6) ||
       (request.css && code.type!=="CSS")) continue;
    const free = graph.n_vertices-code.n-Math.max(flags,Math.ceil(code.m*flags/capacity));
    const helpers = limits.findIndex(limit=>limit>=code.weight);
    if(helpers<1 || helpers>free) continue;
    // Every check consumes at least one helper. Count another for each
    // check too heavy for a single center, and a third if needed.
    const pairs = code.checksAtLeast[limits[1]] ?? 0;
    const triples = code.checksAtLeast[Math.max(limits[1],limits[2])] ?? 0;
    if(code.m+pairs+triples>free*capacity) continue;
    all.set(code.id,code);
  }
  return [...all.values()].sort((a,b)=>b.k*b.d**2*a.n-a.k*a.d**2*b.n || (a.id<b.id?-1:a.id>b.id?1:0));
}

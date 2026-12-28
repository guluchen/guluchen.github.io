// A Tangled check can cover a union of neighborhoods through two shared
// data. Direct-center, planar Tanner and single-center overlap tests cannot
// be applied to this catalogue. These are necessary conditions only.
import { hardware } from "../hardware.js?v=20261223-placement1";

// Entry i bounds one row using i helper sites. The union includes optional
// couplers. SAT must still choose a compatible activation for the whole PCM.
export function routeLimits(graph, request, stopAt = Infinity) {
  const {N, adj} = hardware(graph,request.el);
  const flags = request.flags_per_ancilla || 0;
  const method = request.place_method;
  const extra = method==="bridge" || method==="mixed" ? request.bridge_qubits : 0;
  const tangled = method==="tangled" || method==="mixed";
  const degree = Math.max(0,...adj.map(row=>row.length));
  const limits = [0,Math.max(0,degree-flags),0,0];
  if ((!extra && !tangled) || limits[1]>=stopAt || !limits[1]) return limits;
  const near = adj.map(row=>new Set(row));
  for(let a=0; a<N; a++) for(let b=a+1; b<N; b++) {
    const edge = Number(near[a].has(b));
    const left = adj[a].length-edge, right = adj[b].length-edge;
    if(Math.max(left,right)<flags) continue;
    let common = 0;
    for(const v of adj[a]) if(near[b].has(v)) common++;
    if((extra && edge) || (tangled && common>=2 && Math.max(left,right)>=flags+2)) {
      limits[2] = Math.max(limits[2],left+right-common-flags);
    }
  }
  if(extra>=2 && limits[2]<stopAt) {
    // Every connected triple has a centre with two neighbours. Remove all
    // internal contacts and count each external data position just once.
    const upper = Math.min(N-3,3*degree-4)-flags;
    const outer = new Set();
    for(let a=0; a<N; a++) for(let j=1; j<adj[a].length; j++) for(let i=0; i<j; i++) {
      const b=adj[a][i], c=adj[a][j], ends=1+Number(near[b].has(c));
      const left=adj[a].length-2, mid=adj[b].length-ends, right=adj[c].length-ends;
      if(Math.max(left,mid,right)<flags || left+mid+right-flags<=limits[3]) continue;
      outer.clear();
      for(const u of [a,b,c]) for(const v of adj[u]) if(v!==a && v!==b && v!==c) outer.add(v);
      limits[3]=Math.max(limits[3],outer.size-flags);
      if(limits[3]>=Math.min(upper,stopAt)) return limits;
    }
  }
  return limits;
}

export function rankedRoutes(indexes, graph, request, limits) {
  const flags = request.flags_per_ancilla || 0;
  const capacity = 1+(request.max_shared_ancilla ?? (request.distinct_ancilla ? 0 : Infinity));
  const degree = Math.max(0,...(graph.placement_degrees ?? [Infinity]));
  const all = new Map();
  for(const index of indexes) for(const code of index) {
    if(code.k<(request.auto_k_min??1) || code.d<(request.auto_d_min??1) ||
       code.n>(request.auto_n_max??graph.n_vertices) || code.weight>(request.auto_weight_max??Infinity) ||
       code.maxColumn>degree*capacity ||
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

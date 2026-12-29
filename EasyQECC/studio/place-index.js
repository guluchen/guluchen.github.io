// A Tangled check can cover a union of neighborhoods through two shared
// data. Direct-center, planar Tanner and single-center overlap tests cannot
// be applied to this catalogue. These are necessary conditions only.
import { hardware } from "../hardware.js?v=20261223-placement1";

// Necessary for a fixed placement, even with unlimited reuse between checks.
// A connected component of h helpers spends at least 2(h-1) contacts on its
// internal edges. It can touch at most 2+(degree-2)h different data qubits.
// Merge components that touch two common data: subtracting those two keeps
// the bound additive. Thus a Tangled pair, and then any checks linked by
// two shared data, lie in one merged component. Give it ALL non-data sites
// and count every optional coupler, so flags and routing cannot make us
// reject a valid placement. Single shared data do not justify a merge.
export function capacityProblem(text, {N, degree}) {
  if (degree < 2 || !Number.isSafeInteger(degree) || !Number.isSafeInteger(N)) return null;
  const rows=text.split("\n").map(s=>s.split("#")[0].trim().toUpperCase().replace(/[_.]/g,"I")).filter(Boolean);
  const n=rows[0]?.length;
  const free=N-n, limit=2+(degree-2)*free;
  if (!n || free<1 || n<=limit || n>256 || rows.length>256 ||
      rows.some(s=>s.length!==n || !/^[IXYZ]+$/.test(s) || !/[XYZ]/.test(s))) return null;
  const remaining=new Set(rows.map(s=>BigInt("0b"+s.replace(/I/g,"0").replace(/[XYZ]/g,"1"))));
  while (remaining.size) {
    const first=remaining.values().next().value;
    remaining.delete(first);
    const queue=[first];
    let data=0n;
    while (queue.length) {
      const row=queue.pop();
      data|=row;
      for (const next of remaining) {
        const shared=row & next;
        if (shared & (shared-1n)) {
          queue.push(next);
          remaining.delete(next);
        }
      }
    }
    const count=data.toString(2).replace(/0/g,"").length;
    if (count>limit) {
      const need=degree>2 ? " At least "+Math.ceil((count-2)/(degree-2))+" helper sites are needed." : "";
      return "No placement fits. These checks cover "+count+" data qubits. On this degree-"+degree+
        " graph, the "+free+" remaining sites can reach at most "+limit+" of them, even with reuse."+need;
    }
  }
  return null;
}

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

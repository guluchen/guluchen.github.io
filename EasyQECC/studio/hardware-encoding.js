// Compile the signed reference Clifford before the first syndrome round.
// All site numbers are dense Studio indices. Keep the data permutation fixed.
import { edgeKey } from "../hardware.js?v=20261223-placement1";
import { routeEdges } from "./pcm.js";
import { idealPreparation } from "./encoding.js";
import { nativeGate } from "./noise.js?v=device1";

// Retain the optional couplers selected for this placement and schedule.
// An optional edge cannot be freely switched between preparation and readout.
export function routingGraph(p,plan) {
  const hw=plan.hw;
  if(!hw?.hard || !hw.adj || !hw.groups) throw Error("Hardware encoding requires a verified connectivity graph.");
  const sites=new Set(p.data), used=new Set();
  const add=(u,v)=>{
    if(!hw.adj[u]?.includes(v)) throw Error("A required coupler is absent from the hardware graph.");
    used.add(edgeKey(u,v));
  };
  for(const r of p.routes) for(const [u,v] of routeEdges(r)) add(u,v);
  // Freeze routing at placement time. Extraction may add (or release)
  // flags later. Its actual footprint is still counted in the result.
  const initialEdges=new Set(used);
  const preferred=new Set([...p.data,...p.routes.flatMap(r=>[...r.sites,...r.flags])]);
  for(const round of plan.rounds) for(const layer of round) for(const g of layer) {
    sites.add(g.q);
    if(g.target!=null) {sites.add(g.target);add(g.q,g.target);}
  }
  if(hw.groups.some(group=>group.filter(k=>used.has(k)).length>1))
    throw Error("The placement and schedule require mutually exclusive couplers.");
  const adj=hw.adj.map((row,q)=>row.filter(t=>hw.hard.has(edgeKey(q,t)) || initialEdges.has(edgeKey(q,t))).sort((a,b)=>a-b));
  if(p.data.some(q=>!adj[q]) || new Set(p.data).size!==p.n) throw Error("Invalid encoder data sites.");
  return {adj,sites:plan.rounds.length?sites:preferred,preferred};
}

// A shortest-path tree rooted at the target. A data transit site which
// isn't a control needs two extra CXs (one if its parent is the target).
// Break ties by preferring sites already used in extraction, then by ID.
export function parityTree({adj,preferred},data,controls,root) {
  const n=adj.length, dist=Array(n).fill(Infinity), parent=Array(n);
  const done=new Set(), children=Array.from({length:n},()=>[]);
  const dirty=q=>data.has(q) && !controls.has(q);
  dist[root]=0;
  let left=controls.size;
  while(left) {
    let v;
    for(let i=0;i<n;i++) if(!done.has(i) && dist[i]<(v==null?Infinity:dist[v])) v=i;
    if(v==null) throw Error("The encoder needs a connection between disconnected data sites.");
    done.add(v);
    if(controls.has(v)) left--;
    for(const q of adj[v]) {
      if(done.has(q)) continue;
      const cost=(v===root?1:2)*(dirty(q)?2:1);
      const d=dist[v]+cost*(n+1)+Number(!preferred.has(q));
      if(d<dist[q]) {dist[q]=d;parent[q]=v;}
    }
  }
  // Retain only paths to controls. Common path segments are traversed once.
  const added=new Set([root]);
  for(let q of controls) while(!added.has(q)) {
    added.add(q);children[parent[q]].push(q);q=parent[q];
  }
  const forward=[];
  function gather(q) {
    // For an unselected data bit, XOR its old value into its parent
    // before accumulating its children. Its own contribution cancels.
    if(dirty(q)) forward.push([q,parent[q]]);
    for(const child of children[q]) gather(child);
    forward.push([q,parent[q]]);
  }
  for(const q of children[root]) gather(q);
  const pairs=forward.concat(forward.filter(([,t])=>t!==root).reverse());
  // Symbolically replay every CX on arbitrary data and clean workspace.
  // An exact reversible linear map on basis states also fixes superpositions.
  const initial=q=>data.has(q)?1n<<BigInt(q):0n;
  const bits=new Map([...added].map(q=>[q,initial(q)]));
  for(const [u,v] of pairs) bits.set(v,bits.get(v)^bits.get(u));
  let target=initial(root);
  for(const q of controls) target^=initial(q);
  for(const [q,x] of bits) if(x!==(q===root?target:initial(q)))
    throw Error("Routed parity failed to restore an intermediate site.");
  return pairs;
}

export function hardwarePreparation(p,plan,axes,noise) {
  const graph=routingGraph(p,plan), data=new Set(p.data);
  const native=nativeGate(noise) ?? (plan.id==="geher"?"CZ":"CX");
  const gates=idealPreparation(p,axes);
  const ready=graph.adj.map(()=>0), pendingH=new Set(), layers=[], helpers=new Set();
  let logicalCX=0, physicalPairs=0;
  // ASAP scheduling preserves each wire's order. Defer H's to cancel
  // consecutive basis changes on the same wire before charging noise.
  function place(op,q,target) {
    const i=target==null?ready[q]:Math.max(ready[q],ready[target]);
    (layers[i]??=[]).push(target==null?{op,q}:{op,q,target});
    ready[q]=i+1;
    if(target!=null) ready[target]=i+1;
  }
  function toggle(q) { if(!pendingH.delete(q)) pendingH.add(q); }
  function flush(q) { if(pendingH.delete(q)) place("H",q); }
  function pair(q,t) {
    if(!graph.adj[q].includes(t)) throw Error("Encoder used a missing coupler.");
    for(const v of [q,t]) if(!data.has(v)) helpers.add(v);
    if(native==="CZ") toggle(t);
    flush(q);flush(t);
    place(native,q,t);
    if(native==="CZ") toggle(t);
    physicalPairs++;
  }
  for(let i=0;i<gates.length;) {
    const [op,a,b]=gates[i++], q=p.data[a];
    if(op==="H") {toggle(q);continue;}
    if(op!=="CX") {flush(q);place(op,q);continue;}
    const controls=new Set([q]);
    while(gates[i]?.[0]==="CX" && gates[i][2]===b) {
      const c=p.data[gates[i++][1]];
      if(!controls.delete(c)) controls.add(c);
    }
    logicalCX+=controls.size;
    if(controls.size) for(const [u,v] of parityTree(graph,data,controls,p.data[b])) pair(u,v);
  }
  for(const q of pendingH) flush(q);
  const borrowed=[...helpers].sort((a,b)=>a-b);
  const release=Array.from({length:layers.length+1},()=>[]);
  for(const q of borrowed) release[ready[q]].push(q);
  // All encoder sites are reset together. Every helper is returned to |0>
  // ideally, discarded after its last use, then reset anew if used in a check.
  layers.unshift([...p.data,...borrowed].map(q=>({op:"R",q})));
  const added=borrowed.filter(q=>!graph.sites.has(q));
  return {layers,release,stats:{native,logical_cx:logicalCX,physical_pairs:physicalPairs,
    helpers:borrowed,additional_sites:added,total_sites:graph.sites.size+added.length}};
}

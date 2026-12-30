// Verify the *known* +1 logical observables, before the first memory
// round. Each ancilla readout is deterministic in the noiseless circuit.
// This is not a verifier for an arbitrary unknown input.
import { bit, indices, parity, readout } from "./readout.js?v=verify1";
import { inputConflicts } from "./input-checks.js";
import { parityTree, routingGraph } from "./hardware-encoding.js?v=device1";
import { noiseLayers } from "./noise.js?v=device1";

export const verificationCount=mode=>mode==="verified"?2:mode==="verified-once"?1:0;
export const routedInput=mode=>mode==="hardware" || verificationCount(mode)>0;

// Only multiply by +1 checks that agree with the chosen physical axes on
// every nonidentity position. This preserves the sign without phase guesses.
// Limit the candidates for large codes. The original word is always present.
function representatives(p,axes,logical,iLogical) {
  // Track the combination of check and logical signs for each word.
  const candidates=new Map([[logical,bit(p.pcm.length+iLogical)]]);
  for(const [j,row] of p.pcm.entries()) {
    let mask=0n;
    for(let i=0;i<p.n;i++) {
      if(row[i]==="I") continue;
      if(row[i]!==axes[i]) {mask=0n;break;}
      mask|=bit(i);
    }
    if(!mask) continue;
    for(const [x,relation] of [...candidates]) {
      if(!candidates.has(x^mask)) candidates.set(x^mask,relation^bit(j));
      if(candidates.size>=256) return [...candidates];
    }
  }
  return [...candidates];
}

// A rooted tree of non-data sites. Record the closest reachable ancilla
// for each data site. No data may serve as a transit vertex in this tree.
function treeAt(root,graph,data) {
  const order=[root], parent=new Map([[root,null]]), owner=new Map();
  for(const a of order) for(const q of graph.adj[a]) {
    if(data.has(q)) { if(!owner.has(q)) owner.set(q,a); }
    else if(!parent.has(q)) {parent.set(q,a);order.push(q);}
  }
  return {root,order,parent,owner};
}

function route(tree,columns,p,axes) {
  const {root,order,parent,owner}=tree;
  const need=new Set([root]), touches=[];
  for(const i of columns) {
    const target=p.data[i];
    let q=owner.get(target);
    if(q==null) return null;
    touches.push({op:"C"+axes[i],q,target});
    while(!need.has(q)) {need.add(q);q=parent.get(q);}
  }
  const sites=order.filter(q=>need.has(q));
  const branches=sites.slice(1).map(target=>({op:"CX",q:parent.get(target),target}));
  // Fan out |+>, interact with each data qubit exactly once, undo the
  // fanout, then check X on the root and Z on every remaining helper.
  return {root,sites,kind:"cat",pairs:2*branches.length+touches.length,
    ops:[{op:"H",q:root},...branches,...touches,...branches.slice().reverse(),{op:"H",q:root}]};
}

// If no all-ancilla tree covers the word, accumulate its parity coherently
// through data and uncompute. The reversible map is checked in parityTree.
// This route can spread faults, so use circuit distance to judge the result.
function routedParity(graph,data,p,axes,columns) {
  const controls=new Set(columns.map(i=>p.data[i]));
  const rotate=columns.filter(i=>axes[i]!=="Z").map(i=>({op:axes[i]==="X"?"H":"H_YZ",q:p.data[i]}));
  // The nearest free site can be several edges away. A disconnected
  // helper on another chip component cannot be used as the accumulator.
  const reachable=new Set([controls.values().next().value]);
  for(const q of reachable) for(const t of graph.adj[q]) reachable.add(t);
  if([...controls].some(q=>!reachable.has(q))) return null;
  const roots=[...reachable].filter(q=>!data.has(q));
  let best;
  for(const q of roots) {
    const pairs=parityTree(graph,data,controls,q);
    if(best && best.pairs<=pairs.length) continue;
    const sites=[...new Set([q,...pairs.flat().filter(t=>!data.has(t))])];
    best={root:q,sites,kind:"parity",pairs:pairs.length,
      ops:[...rotate,...pairs.map(([a,b])=>({op:"CX",q:a,target:b})),...rotate]};
  }
  return best;
}

function layersFor(r,native) {
  const gates=[], ready=new Map();
  // Lower each controlled Pauli to the same native gates used in memory.
  // A fresh layer is needed only if wires overlap or at reset/readout.
  for(const op of r.ops) for(const layer of noiseLayers([[op]],{model:native==="CZ"?"si1000":"sd6"})) {
    for(const g of layer) {
      const time=Math.max(ready.get(g.q)??0,ready.get(g.target)??0);
      (gates[time]??=[]).push(g);
      ready.set(g.q,time+1);
      if(g.target!=null)ready.set(g.target,time+1);
    }
  }
  return [r.sites.map(q=>({op:"R",q})),...gates,r.sites.map(q=>({op:"M",q}))];
}

function chooseChecks(list,passes,conflicts) {
  const cost=(a,b)=>a.pairs-b.pairs||a.sites.length-b.sites.length;
  list.sort(cost);
  const first=list[0];
  if(passes===1) return {pair:[first]};
  const overlap=r=>indices(first.mask&r.mask).length;
  const second=list.slice().sort((a,b)=>overlap(a)-overlap(b)||cost(a,b))[0];
  let pair=[first,second];
  const budget=first.pairs+second.pairs;
  const missed=r=>conflicts.reduce((v,e,i)=>parity(e&r.relation)?v:v|bit(i),0n);
  const unseen=list.map(missed);
  const count=v=>{
    let n=0;
    while(v) {v&=v-1n;n++;}
    return n;
  };
  const before=count(unseen[0]&unseen[list.indexOf(second)]);
  let after=before;
  // A representative can be as cheap and as local as another while
  // missing an encoder error. Prefer fewer conflicts at no extra 2Q cost.
  for(let a=0;a<list.length && after;a++) for(let b=a;b<list.length && after;b++) {
    if(list[a].pairs+list[b].pairs>budget) break;
    const n=count(unseen[a]&unseen[b]);
    if(n<after) {pair=[list[a],list[b]];after=n;}
  }
  return {pair,screen:{candidates:list.length,conflicts:conflicts.length,before,after}};
}

export function logicalVerification(p,plan,axes,native,passes,layers) {
  if(![1,2].includes(passes)) throw Error("Choose one or two verification passes.");
  const graph=routingGraph(p,plan),data=new Set(p.data);
  const trees=graph.adj.map((_,q)=>!data.has(q)&&treeAt(q,graph,data)).filter(Boolean);
  const words=readout(p,axes).logicals;
  const conflicts=passes===2?inputConflicts(p,axes,words,layers):null;
  const choices=words.map((word,i)=>{
    const list=[];
    const masks=representatives(p,axes,word,i);
    for(const [mask,relation] of masks) {
      const columns=indices(mask);
      let best;
      for(const tree of trees) {
        const r=route(tree,columns,p,axes);
        if(r && (!best || best.pairs>r.pairs)) best=r;
      }
      if(best) list.push({...best,mask,relation});
    }
    if(!list.length) {
      // Bounded backup. Match the original word even when it is not local.
      const columns=indices(word);
      const r=routedParity(graph,data,p,axes,columns);
      if(!r) throw Error("No verification ancilla is reachable from a logical observable.");
      list.push({...r,mask:word,relation:bit(p.pcm.length+i)});
    }
    return chooseChecks(list,passes,conflicts?.[i]);
  });
  const result=[];
  for(let pass=1;pass<=passes;pass++) for(const [i,{pair}] of choices.entries()) {
    const r=pair[pass-1];
    result.push({pass,logical:i,word:[...axes].map((a,j)=>r.mask&bit(j)?a:"I").join(""),
      root:r.root,sites:r.sites,kind:r.kind,pairs:r.pairs,layers:layersFor(r,native)});
  }
  return {checks:result,screen:conflicts?choices.map(c=>c.screen):null};
}

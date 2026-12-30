// Group reset and measurement gates without changing the circuit on any wire.
// Every entangling layer remains intact. Edges also preserve all classical
// dependencies, round boundaries, and adaptive stop points.
import { noiseLayers, physicalRates } from "./noise.js?v=device1";

const basis=physicalRates("si1000",.001); // only the gate set and ratios matter
const io=g=>g.op[0]==="R" || g.op[0]==="M";
const frame=g=>g.op.startsWith("IF_");
const wires=g=>g.target==null ? [g.q] : [g.q,g.target];

// A live wire waits if no pulse occupies it. A resonator channel also hits
// wires running gates, once per reset/readout layer. Count after conversion
// to native CZ, including all physical basis changes and excluding frames.
export function exposure(layers,n) {
  let live=n, depth=0, batches=0, idle=0, extra=0;
  for(const layer of noiseLayers(layers,basis)) {
    let resets=0,reads=0,other=0;
    for(const g of layer) {
      if(frame(g)) continue;
      if(g.op[0]==="R") resets++;
      else if(g.op[0]==="M") reads++;
      else other+=g.target==null?1:2;
    }
    if(!resets && !reads && !other) continue;
    depth++;
    idle+=live-reads-other;
    if(resets || reads) { batches++; extra+=live-reads; }
    live+=resets-reads;
  }
  if(live!==n || idle<0 || extra<0) throw Error("Unbalanced helper lifetime.");
  return {layers:depth,measurement_reset_layers:batches,idle_locations:idle,
    resonator_idle_locations:extra,weighted_idle:idle+20*extra};
}

// One node per operation, except for the ordered backbone. First try
// holding every non-I/O layer together. The second version also allows
// independent single-qubit pulses to slide into slack on their own wire.
function dependencies(layers,p,slide) {
  const nodes=[], last=new Map(), measurements=new Map();
  let previous;
  function node(isIO) {
    const v={io:isIO,gates:[],pred:[],succ:[]};
    nodes.push(v);
    return v;
  }
  function edge(u,v) {
    if(!u) return;
    if(u===v) throw Error("Conflicting operations on the same wire.");
    u.succ.push(v);
    v.pred.push(u);
  }
  for(const layer of layers) {
    const occupied=new Set(), collected=[];
    let bundle;
    for(const g of layer) {
      const fixed=!io(g) && (!slide || g.target!=null || frame(g));
      if(fixed && !bundle) {
        bundle=node(false);
        edge(previous,bundle);
        previous=bundle;
      }
      const v=fixed?bundle:node(io(g));
      v.gates.push(g);
      for(const q of wires(g)) {
        if(occupied.has(q)) throw Error("Conflicting operations on the same wire.");
        occupied.add(q);
        edge(last.get(q),v);
        last.set(q,v);
      }
      if(g.op[0]==="M") collected.push([[g.row,g.pass,g.q].join(),v]);
      if(frame(g)) {
        const route=p.routes[g.row];
        if(route?.kind!=="tangled") throw Error("Frame update has no Tangled check.");
        for(const pass of [0,1]) for(const q of route.sites) {
          const parent=measurements.get([g.row,pass,q].join());
          if(!parent) throw Error("A Tangled frame must follow both readings.");
          edge(parent,v);
        }
      }
    }
    // Frame updates can only consume results from earlier layers.
    for(const [id,v] of collected) {
      if(measurements.has(id)) throw Error("Duplicate readout in a check pass.");
      measurements.set(id,v);
    }
  }
  return nodes;
}

// A longest-path label counts only resets and measurements. Equal-label
// I/O nodes are incomparable and can execute together. The intervening
// operations retain their dependency order. Try both forward and backward
// labels since the times at which a helper is live affect the idle cost.
function grouped(nodes,backward) {
  const groups=[{pulses:[],io:[]}];
  const sequence=backward ? [...nodes].reverse() : nodes;
  for(const v of sequence) {
    let label=0;
    for(const u of backward?v.succ:v.pred) label=Math.max(label,u.label);
    v.label=label+Number(v.io);
    const bin=groups[v.label]??={pulses:[],io:[]};
    bin[v.io?"io":"pulses"].push(v);
  }
  const ordered=[];
  for(const bin of groups) {
    if(bin.io.length) ordered.push(bin.io);
    for(const v of bin.pulses) ordered.push([v]);
  }
  return backward ? ordered.reverse() : ordered;
}

function pack(groups,late) {
  const slots=[];
  let batch=-1;
  for(const group of late?[...groups].reverse():groups) {
    const isIO=group[0].io;
    let t=isIO?batch+1:0;
    for(const v of group) for(const u of late?v.succ:v.pred) t=Math.max(t,u.t+1);
    if(isIO) batch=t;
    const slot=slots[t]??=[];
    for(const v of group) {
      v.t=t;
      for(const g of v.gates) slot.push(g);
    }
  }
  return late ? slots.reverse() : slots;
}

// A separate invariant check uses the original gate objects, so row, pass,
// direction and control/target cannot drift. Compare complete wire traces.
export function assertSameCircuit(before,after,p) {
  const queues=new Map();
  const interactions=layers=>layers.map(l=>l.filter(g=>g.target!=null)).filter(l=>l.length);
  const a=interactions(before),b=interactions(after);
  if(a.length!==b.length || a.some((l,i)=>l.length!==b[i].length || l.some((g,j)=>b[i][j]!==g)))
    throw Error("An interaction layer changed during alignment.");
  for(let i=before.length-1;i>=0;i--) for(const g of before[i]) for(const q of wires(g)) {
    if(!queues.has(q)) queues.set(q,[]);
    queues.get(q).push(g);
  }
  const read=new Set();
  for(const layer of after) {
    const used=new Set();
    for(const g of layer) {
      for(const q of wires(g)) {
        if(used.has(q) || queues.get(q)?.pop()!==g) throw Error("Gate order changed on wire "+q+".");
        used.add(q);
      }
      if(frame(g)) for(const pass of [0,1]) for(const q of p.routes[g.row].sites) {
        if(!read.has([g.row,pass,q].join())) throw Error("A Tangled frame must follow both readings.");
      }
    }
    for(const g of layer) if(g.op[0]==="M") read.add([g.row,g.pass,g.q].join());
  }
  for(const q of queues.values()) if(q.length) throw Error("A gate is missing after alignment.");
}

function alignBlock(layers,p) {
  const before=exposure(layers,p.n);
  let selected=layers, best=before;
  if(before.measurement_reset_layers>2) for(const slide of [false,true]) {
    const graph=dependencies(layers,p,slide);
    for(const reverse of [false,true]) {
      const phases=grouped(graph,reverse);
      for(const late of [false,true]) {
        const option=pack(phases,late);
        const value=exposure(option,p.n);
        if(value.measurement_reset_layers>before.measurement_reset_layers ||
           value.resonator_idle_locations>before.resonator_idle_locations ||
           value.weighted_idle>=best.weighted_idle) continue;
        best=value;
        selected=option;
      }
    }
  }
  assertSameCircuit(layers,selected,p);
  return selected;
}

function alignRound(layers,p,separate) {
  if(!separate) return alignBlock(layers,p);
  // A serial or adaptive check must finish before the next check starts.
  const parts=[];
  for(const layer of layers) {
    const row=layer[0].row;
    if(!layer.every(g=>g.row===row)) throw Error("A serial block mixes checks.");
    if(parts.at(-1)?.[0][0].row!==row) parts.push([]);
    parts.at(-1).push(layer);
  }
  return parts.flatMap(block=>alignBlock(block,p));
}

export function alignPlan(p,plan) {
  const adaptive=plan.id==="flag-bridge";
  const source=adaptive?[plan.rounds[0]]:plan.rounds;
  const scope=adaptive?"full_sweep":"extraction";
  const before=exposure(source.flat(),p.n);
  // Replaying the same exported circuit must retain its original comparison.
  const prev=plan.alignment;
  if(prev?.mode==="reset-measure" && prev.scope===scope && prev.before &&
     Object.keys(before).every(k=>prev.after?.[k]===before[k])) {
    for(const layers of source) assertSameCircuit(layers,layers,p);
    return plan;
  }
  const memo=new Map();
  const aligned=source.map(layers=>{
    if(!memo.has(layers)) memo.set(layers,alignRound(layers,p,adaptive || plan.strategy==="serial"));
    return memo.get(layers);
  });
  const after=exposure(aligned.flat(),p.n);
  const changed=after.weighted_idle<before.weighted_idle;
  return {...plan,rounds:changed ? (adaptive ? [aligned[0],aligned[0]] : aligned) : plan.rounds,
    alignment:{mode:"reset-measure",scope,
      changed,before,after:changed?after:before}};
}

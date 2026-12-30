// One event stream feeds both the downloadable Stim text and the sampler.
// Measurement indices are absolute until Stim serialization. See also
// scripts/frontier_memory.py for the reference CX and CZ constructions.
import { idealPreparation, projectionFrame } from "./encoding.js";
import { hardwarePreparation, routingGraph } from "./hardware-encoding.js?v=device1";
import { logicalVerification, routedInput, verificationCount } from "./verification.js?v=device1";
import { reverseClifford } from "./input-checks.js";
import { noiselessInput } from "./input-state.js?v=device1";
import { indices, readout } from "./readout.js?v=verify1";
import { fixedCustom, nativeGate, noiseLayers, timingStats, waits } from "./noise.js?v=device1";
import { checkDevice, gateRate, readoutRate } from "./device-noise.js?v=device1";

const change = { X:"Z_ERROR", Y:"X_ERROR", Z:"X_ERROR" };
export function memory(p, plan, axes, noise, preparation="product", {inputOnly=false,captureProjection=false,readoutOnly=false}={}) {
  checkDevice(noise,plan.hw);
  if (!["product","ideal","projected"].includes(preparation) && !routedInput(preparation)) throw Error("Unknown state preparation.");
  const { products, logicals } = readout(p, axes);
  const cz = plan.id === "geher";
  // An independently compiled prefix carries its own Custom gate basis.
  // Preserve the original convention when replaying a legacy schedule.
  const entryCZ=plan.inputBoundary==null?cz:plan.inputBoundary==="geher";
  let zBoundary = entryCZ || nativeGate(noise)!=null;
  // Custom retains the planned Gehér channels whether idle is timed or fixed.
  // The native hardware presets specify their own channels.
  const useCustom = noise.model==null || noise.model==="custom";
  let paperCZ = entryCZ && useCustom;
  const timing = timingStats(noise);
  const ops = [], lines = [], locations = {}, detectors = [], obs = [];
  const live = new Set(p.data);
  let count = 0, previous = null, ticks = 0;
  const record = ids => ids.map(i => {
    if (!(i >= 0 && i < count)) throw Error("Missing or future measurement in extraction plan.");
    return "rec[" + (i-count) + "]";
  }).join(" ");
  function tick() { lines.push("TICK"); ticks++; }
  function fault(op, key, q, t, rate=noise[key]) {
    locations[key] = (locations[key] ?? 0) + 1;
    if (!Number.isFinite(rate) || rate < 0 || rate > 0.5) throw Error("Noise probabilities must be between 0 and 0.5.");
    if (!rate) return;
    ops.push({op,q,t,rate,channel:key,tick:ticks});
    lines.push(op+"("+rate+") "+q+(t == null ? "" : " "+t));
  }
  function reset(q, axis) {
    ops.push({op:"R",q,axis});
    lines.push((axis === "Z" ? "R " : "R"+axis+" ") + q);
    fault(paperCZ ? "DEPOLARIZE1" : change[axis], "reset", q);
  }
  function measure(q, axis) {
    const index = count++;
    if (paperCZ) {
      locations.measurement = (locations.measurement ?? 0)+1;
      lines.push("M("+noise.measurement+") "+q);
    } else {
      fault(change[axis], "measurement", q, undefined, readoutRate(noise,q));
      lines.push((axis === "Z" ? "M " : "M"+axis+" ") + q);
    }
    ops.push({op:"M",q,index,axis,tick:ticks,flip:paperCZ ? noise.measurement : 0});
    // The paper also depolarizes a wire after measurement. The release
    // makes that channel unobservable, but it is included in the export.
    if (paperCZ) fault("DEPOLARIZE1","single_qubit",q);
    return index;
  }
  function gate(op,q,t,layer) {
    ops.push({op,q,t});
    lines.push(op+" "+q+(t == null ? "" : " "+t));
    const rate=gateRate(noise,op,q,t,layer,timing);
    if (t == null) fault("DEPOLARIZE1","single_qubit",q,undefined,rate);
    else fault("DEPOLARIZE2","two_qubit",q,t,rate);
  }
  function detector(ids, kind) {
    lines.push("DETECTOR "+record(ids));
    detectors.push({ids,kind});
  }
  function finishLayer(layer,order=live) {
    for (const {q,key,rate,op="DEPOLARIZE1"} of waits(layer,order,noise,timing)) fault(op,key,q,undefined,rate);
  }
  function rotate() {
    if (!zBoundary || /^Z+$/.test(axes)) return;
    const layer=[];
    p.data.forEach((q,j) => {
      if (axes[j]==="Z") return;
      const op=axes[j]==="X" ? "H" : "H_YZ";
      layer.push({op,q});
    });
    for(const {op,q} of layer) gate(op,q,undefined,layer);
    finishLayer(layer,p.data);
    tick();
  }
  // Adaptive and fixed schedules share all terminal rotations, waits,
  // single-shot readout faults, compatible check products and observables.
  function readData() {
    rotate();
    const data = p.data.map((q,i) => measure(q,zBoundary ? "Z" : axes[i]));
    live.clear();
    finishLayer(p.data.map(q=>({op:"M",q})));
    const final = x => indices(x).map(j => data[j]);
    for (const [mask, support] of products) {
      detector(indices(mask).flatMap(i => previous[i]).concat(final(support)),"final");
    }
    logicals.forEach((x,j) => {
      const ids = final(x);
      obs.push(ids);
      lines.push("OBSERVABLE_INCLUDE("+j+") "+record(ids));
    });
  }
  if(readoutOnly) {
    // The no-trigger path has already checked each syndrome separately.
    // These local record offsets remain correct after concatenation.
    previous=p.pcm.map(()=>[]);
    paperCZ=cz && useCustom;
    zBoundary=cz || nativeGate(noise)!=null;
    readData();
    return {ops,lines,locations,detectors,obs,count,ticks,axes,timing};
  }
  let extraPairs=0, extraReads=0, encoding;
  if(routedInput(preparation)) {
    const {layers,release,stats}=hardwarePreparation(p,{...plan,id:entryCZ?"geher":"routed"},axes,noise);
    for(const [i,layer] of layers.entries()) {
      for(const {op,q,target} of layer) {
        if(op==="R") {live.add(q);reset(q,"Z");}
        else gate(op,q,target,layer);
      }
      for(const q of release[i]) live.delete(q);
      finishLayer(layer);
      tick();
    }
    extraPairs=stats.physical_pairs;
    if((locations.two_qubit??0)!==extraPairs || live.size!==p.n || !p.data.every(q=>live.has(q)))
      throw Error("Hardware encoder changed the scheduled data boundary.");
    const passes=verificationCount(preparation);
    if(passes) {
      const {checks,screen}=logicalVerification(p,plan,axes,stats.native,passes,layers);
      const helpers=new Set(stats.helpers);
      const start=timing.layers, first=lines.length;
      const records=[];
      for(const {layers:batch,...record} of checks) {
        const firstDetector=detectors.length;
        for(const layer of batch) {
          for(const {op,q,target} of layer) {
            if(op==="R") {
              if(live.has(q)) throw Error("Verification reset touches live data.");
              helpers.add(q);live.add(q);reset(q,"Z");
            } else if(op==="M") {
              detector([measure(q,"Z")],"verification");
              live.delete(q);
            } else gate(op,q,target,layer);
          }
          finishLayer(layer);
          tick();
        }
        extraPairs+=record.pairs;
        records.push({...record,first_detector:firstDetector,detectors:detectors.length-firstDetector,layers:batch.length});
      }
      const {sites}=routingGraph(p,plan);
      stats.helpers=[...helpers].sort((a,b)=>a-b);
      stats.additional_sites=stats.helpers.filter(q=>!sites.has(q));
      stats.total_sites=sites.size+stats.additional_sites.length;
      stats.verification={passes,checks:records,first_layer:start,first_line:first+1,detectors:detectors.length,
        two_qubit:extraPairs-stats.physical_pairs,accept:"all_zero",...(screen?{screen}:{})};
      stats.physical_pairs=extraPairs;
      extraReads=count;
      if(live.size!==p.n || count!==detectors.length || locations.two_qubit!==extraPairs)
        throw Error("Invalid verification boundary.");
    }
    encoding={...stats,locations:{...locations},timing:{...timing},prefix_lines:lines.length};
  } else if(preparation==="ideal") {
    // Trusted encoded input. Serialize an ideal inverse tableau for Stim
    // without scheduling these nonlocal gates or charging physical time.
    for(const q of p.data) { lines.push("R "+q); ops.push({op:"R",q}); }
    for(const [op,i,j] of idealPreparation(p,axes)) {
      const q=p.data[i], t=j==null?undefined:p.data[j];
      lines.push(op+" "+q+(t==null?"":" "+t));
      ops.push({op,q,t});
    }
    lines.push("TICK");
  } else {
    p.data.forEach((q,j) => reset(q,zBoundary ? "Z" : axes[j]));
    finishLayer(p.data.map(q=>({op:"R",q})));
    tick();
    rotate();
  }
  const projected=preparation==="projected";
  function checkInput() {
    const noiseless=noiselessInput(p,axes,logicals,ops);
    const row=noiseless.checks.findIndex(v=>v!==1);
    const logical=noiseless.logicals.findIndex(v=>v!==1);
    // Local initialization may deliberately leave some checks random.
    // Every standalone encoder must prepare the requested positive signs.
    if(row>=0 && preparation!=="product")
      throw Error("Noiseless preparation failed. S"+(row+1)+" ("+p.pcm[row]+") is not fixed at +1.");
    if(logical>=0)
      throw Error("Noiseless preparation failed. Logical observable "+(logical+1)+" is not fixed at +1.");
    return {ops,lines,locations,detectors,obs,count,ticks,axes,timing,encoding,noiseless};
  }
  if(!projected) {
    if(inputOnly) return checkInput();
    if(preparation!=="product") checkInput();
  }
  if(projected && (!plan.rounds?.[0]?.length || !plan.probes?.axes || plan.id==="flag-bridge"))
    throw Error("Noisy projection needs a fixed first extraction round.");
  // Capture the actual prefix from the same stream as the memory experiment.
  // The viewer must distinguish virtual controls from physical gates, even
  // when a Tangled frame update occurs between two physical ticks.
  const projection=projected && (inputOnly || captureProjection) ? {product_layers:timing.layers,frames:[]} : null;
  paperCZ=cz && useCustom;
  zBoundary=cz || nativeGate(noise)!=null;
  // The extra noisy projection repeats the first scheduled round. Every
  // measurement is retained, including readouts used for the virtual frame.
  for (let round=projected?-1:0;round<plan.rounds.length;round++) {
    const layers=plan.rounds[Math.max(0,round)];
    const readings = p.routes.map(() => [new Map(), new Map()]);
    for (const layer of noiseLayers(layers,noise)) {
      let physical=false;
      const first = count;
      for (const {op, q, target, row, pass} of layer) {
        if (op.startsWith("IF_")) {
          const root = p.routes[row].sites[0];
          const ids = readings[row].map(m => m.get(root));
          if (!ids.every(i => i < first)) throw Error("Frame update precedes its two readouts.");
          const axis = op.at(-1);
          if(round<0 && projection) projection.frames.push({line:lines.length+1,size:ids.length+1,axis,q,row,whenEqual:true});
          lines.push(axis+" "+q);
          for (const i of ids) lines.push("C"+axis+" "+record([i])+" "+q);
          ops.push({op:"FRAME",axis,ids,q,whenEqual:true});
          continue;
        }
        physical=true;
        if (op.startsWith("R")) {
          reset(q, op[1] || "Z");
          live.add(q);
        } else if (op.startsWith("M")) {
          const m = readings[row][pass];
          if (m.has(q)) throw Error("Repeated readout on the same check and pass.");
          m.set(q,measure(q,op[1] || "Z"));
          live.delete(q);
        } else {
          gate(op,q,target,layer);
        }
      }
      // Legacy fixed-rate CX exports counted a frame-only layer as an idle tick.
      if (!physical && (cz || !fixedCustom(noise))) continue;
      finishLayer(layer);
      tick();
    }
    const now = [], last = [];
    p.routes.forEach((r,i) => {
      const pair = r.kind === "tangled", roots = pair ? r.sites : [r.sites[0]];
      const passes = pair || cz ? 2 : 1;
      const read = readings[i];
      for (let j = 0; j < passes; j++) {
        if (!roots.every(q => read[j].has(q))) throw Error("Missing syndrome readout for S"+(i+1)+".");
      }
      now.push(roots.map(v => read[0].get(v)));
      if (passes === 2) {
        last[i] = roots.map(v => read[1].get(v));
        detector(now[i].concat(last[i]), pair ? "pass_difference" : "temporal");
      }
      for (let j = 0; j < passes; j++) {
        // The acquisition order can differ within a parallel layer. Use
        // route order for detector IDs, as in the CLI. Boris may have
        // replaced a reserved interval flag, so retain its actual readouts.
        const sites = new Set([...r.sites, ...r.flags, ...read[j].keys()]);
        for (const q of sites) if (!roots.includes(q) && read[j].has(q)) {
          detector([read[j].get(q)],r.sites.includes(q) ? "bridge" : "flag");
        }
      }
    });
    if (previous) now.forEach((v,i) => detector(previous[i].concat(v),"temporal"));
    else if(round===0 && preparation!=="product") now.forEach(v=>detector(v,"initial"));
    else for (const [mask] of products) detector(indices(mask).flatMap(i => now[i]),"initial");
    previous = cz ? last : now;
    if(round<0) {
      extraPairs=locations.two_qubit;
      extraReads=count;
      for(const {row,corrections} of projectionFrame(p,plan.probes.axes)) {
        const ids=previous[row];
        for(const [axis,col] of corrections) {
          const q=p.data[col];
          if(projection) projection.frames.push({line:lines.length+1,size:ids.length,axis,q,row});
          for (const i of ids) lines.push("C"+axis+" "+record([i])+" "+q);
          ops.push({op:"FRAME",axis,ids,q});
        }
      }
      previous=null;
      if(projection) {
        const data=new Set(p.data);
        const helpers=[...new Set(ops.filter(g=>g.op==="R" && !data.has(g.q)).map(g=>g.q))].sort((a,b)=>a-b);
        const gates=new Set(ops.filter(g=>["CX","CY","CZ"].includes(g.op)).map(g=>g.op));
        encoding={native:gates.size===1?[...gates][0]:"2Q",physical_pairs:extraPairs??0,
          helpers,total_sites:p.n+helpers.length,additional_sites:[],locations:{...locations},timing:{...timing},
          prefix_lines:lines.length,projection:{...projection,readouts:count,detectors:detectors.length}};
        // No TICK after the frame. The record-controlled Paulis take no
        // extra hardware time and must not add idle faults at the boundary.
      }
      if(inputOnly) return checkInput();
      checkInput();
    }
  }
  readData();
  if (locations.two_qubit !== plan.stats.pairs+extraPairs || count !== plan.stats.reads+p.n+extraReads) {
    throw Error("Analysis does not match the chosen circuit.");
  }
  return { ops, lines, locations, detectors, obs, count, ticks, axes, timing, ...(encoding?{encoding}:{}) };
}

export function stimText(experiment) {
  return experiment.lines.join("\n")+"\n";
}

// Exact prefix of the physical experiment, before the first extraction.
export function encodingStim(file) {
  if(!file.encoding) throw Error("Build a hardware encoder or noisy projection circuit first.");
  return file.stim.split("\n",file.encoding.prefix_lines).join("\n")+"\n";
}

// Backpropagate output sensitivities through Clifford operations. Bits are
// detector parities followed by all k logical observables. Independent
// columns combine by odd parity, including undetected observable flips.
export function errorModel({ops,detectors,obs,count,encoding}) {
  const rec = Array(count).fill(0n), x = [], z = [], errors = new Map();
  const outputs = detectors.map(d => d.ids).concat(obs);
  outputs.forEach((ids,i) => {
    const value = 1n << BigInt(i);
    for (const j of ids) rec[j] ^= value;
  });
  function add(mask,p) {
    if (!mask || !p) return;
    const old = errors.get(mask) ?? 0;
    errors.set(mask, old + p - 2*p*old);
  }
  propagateFaults(ops,rec,x,z,(_,choices,rate)=>{
    // Factor a uniform channel into independent toggles only for the
    // fixed-circuit sampler. Distance needs mutually exclusive Paulis.
    if(choices.length===1) return add(choices[0],rate);
    const m=choices.length+1;
    const prob=-Math.expm1((2/m)*Math.log1p(-rate*m/(m-1)))/2;
    for(const effect of choices) add(effect,prob);
  });
  const shift = BigInt(detectors.length), mask = (1n << shift)-1n;
  const columns = [...errors].map(([bits,p]) => ({bits,p,syndrome:bits & mask, logical:bits >> shift}));
  const n=encoding?.verification?.detectors??0;
  if(n && !detectors.every((d,i)=>(d.kind==="verification")===(i<n))) throw Error("Misplaced verification detectors.");
  return { columns, shift, mask, ...(n?{postselect:(1n<<BigInt(n))-1n}:{}) };
}

// Reverse propagation takes output signs as the initial sensitivities.
// Preserve every physical location, including faults invisible at the
// requested boundary, so witnesses can be mapped to the exported Stim.
export function propagateFaults(ops,rec,x,z,emit) {
  for (let i = ops.length-1; i >= 0; i--) {
    const {op,axis,index,rate,flip,q,t,ids} = ops[i];
    x[q] ??= 0n; z[q] ??= 0n;
    if (t != null) { x[t] ??= 0n; z[t] ??= 0n; }
    switch (op) {
      case "R": x[q] = 0n; z[q] = 0n; break;
      case "M":
        x[q] = axis === "X" ? 0n : rec[index];
        z[q] = axis === "Z" ? 0n : rec[index];
        if(flip) emit(ops[i],[rec[index]],flip);
        break;
      case "FRAME":
        for (const j of ids) rec[j] ^= axis === "X" ? x[q] : axis === "Z" ? z[q] : x[q]^z[q];
        break;
      case "X_ERROR": emit(ops[i],[x[q]],rate); break;
      case "Y_ERROR": emit(ops[i],[x[q]^z[q]],rate); break;
      case "Z_ERROR": emit(ops[i],[z[q]],rate); break;
      case "DEPOLARIZE1":
      case "DEPOLARIZE2": {
        const a = [0n,x[q],z[q],x[q]^z[q]];
        const b = t == null ? [0n] : [0n,x[t],z[t],x[t]^z[t]];
        emit(ops[i],a.flatMap(u=>b.map(v=>u^v)).slice(1),rate);
        break;
      }
      default: reverseClifford(op,q,t,x,z);
    }
  }
}

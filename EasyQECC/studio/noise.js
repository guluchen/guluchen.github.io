import { defaults } from "../memory-noise.js?v=20261223-placement1";
import { deviceNames, deviceRates, idleEvents, isDevice } from "./device-noise.js?v=device1";

// Gate sets and noise channels follow Tables 1 and 2 of Gidney et al.
// https://arxiv.org/pdf/2108.10457#page=4
// Custom timing follows the single-time-constant estimate in Surf-Stitch §5.1.
export const labels = Object.freeze({
  sd6:"SD6", si1000:"SI1000", custom:"Custom", noiseless:"Noiseless",...deviceNames,
});
export const durations = Object.freeze({single_qubit:20, two_qubit:40, reset:500, measurement:500});
export const coherenceUs = 100;
export const pLimits=Object.freeze({sd6:0.5,si1000:0.1});
export const gateNames = ["H","S","S_DAG","H_YZ","X","CX","CY","CZ"];

function probability(x,name,ceiling=0.5) {
  if (!Number.isFinite(x) || x<0 || x>ceiling)
    throw Error("Enter a "+name+" probability between 0 and "+ceiling+".");
  return x;
}

export function idleProbability(ns,us) {
  if (!Number.isFinite(us) || us<=0) throw Error("Coherence time must be positive, in µs.");
  if (!Number.isFinite(ns) || ns<0) throw Error("Use nonnegative gate durations in ns.");
  // expm1 preserves accuracy when the wait is much shorter than T.
  const p = -Math.expm1(-(ns/1000)/us);
  if (p>0.5) throw Error("Idle error exceeds 50%. Check the ns and µs units, or increase coherence time.");
  return p;
}

function checkTime(t) {
  const duration = {}, rates = {}, overrides = {};
  for (const key of Object.keys(durations)) {
    duration[key]=t.durations_ns?.[key];
    rates[key]=idleProbability(duration[key],t.coherence_us);
  }
  for (const [gate,ns] of Object.entries(t.overrides_ns ?? {})) {
    if (!gateNames.includes(gate)) throw Error("Unexpected gate duration for "+gate+".");
    overrides[gate]=ns;
    rates[gate]=idleProbability(ns,t.coherence_us);
  }
  return {coherence_us:t.coherence_us,durations_ns:duration,overrides_ns:overrides,
    idle_for_full_wait:rates};
}

function perOperation(input) {
  return {
    single_qubit:probability(input.single_qubit,"1Q gate"),
    two_qubit:probability(input.two_qubit,"2Q gate"),
    reset:probability(input.reset,"reset"),
    measurement:probability(input.measurement,"measurement"),
  };
}

// A timed model deliberately has no scalar idle probability. Its per-location
// probabilities depend on the layer's other operations and on each wire's use.
export function physicalRates(model,p,custom={}) {
  if (isDevice(model)) {
    if(p!=null) throw Error("Device models use location-specific rates. Remove the global p value.");
    return deviceRates(model,custom);
  }
  if (model==="custom") {
    const idle=custom.timing ? {timing:checkTime(custom.timing)} : {idle:probability(custom.idle,"fixed idle")};
    return {model,...perOperation(custom),...idle};
  }
  if (model==="noiseless") return {model,single_qubit:0,two_qubit:0,reset:0,measurement:0,idle:0};
  if (model==="sd6") {
    probability(p,"SD6",pLimits.sd6);
    return {model,p,single_qubit:p,two_qubit:p,reset:p,measurement:p,idle:p};
  }
  if (model==="si1000") {
    probability(p,"SI1000",pLimits.si1000);
    return {model,p,single_qubit:p/10,two_qubit:p,reset:2*p,measurement:5*p,idle:p/10,resonator_idle:2*p};
  }
  throw Error("Unknown noise model.");
}

export function defaultCustom() {
  return physicalRates("custom",null,{...defaults,timing:{coherence_us:coherenceUs,durations_ns:durations}});
}

export function validateRates(input) {
  if (!input || typeof input!=="object") throw Error("Select a noise model.");
  if (input.model!=null) return physicalRates(input.model,input.p,input);
  // Keep older reports with five explicit rates replayable, including their
  // original gate basis and ordering of sampled faults.
  if (input.timing || input.resonator_idle!=null) throw Error("Missing noise model name.");
  return {...perOperation(input),idle:probability(input.idle,"idle")};
}

// Keep the original frame-tick and paper-CZ conventions for old exports.
export function fixedCustom(noise) {
  return noise.model==null || (noise.model==="custom" && !noise.timing);
}

export function nativeGate(noise) {
  return noise.model==="sd6" ? "CX" : noise.model==="si1000" || isDevice(noise.model) ? "CZ" : null;
}

// Only expand gates on their original wires. Keep all the measurement
// records of an input layer together and in the same order. A basis change
// is itself a noisy 1Q Clifford and costs a time step for the other wires.
export function* noiseLayers(layers,noise) {
  const native=nativeGate(noise);
  if (!native) { yield* layers; return; }
  for (const layer of layers) {
    const before=[], main=[], after=[];
    for (const g of layer) {
      const {op,q,target}=g;
      if (op.startsWith("IF_")) { main.push(g); continue; }
      if (op[0]==="R" || op[0]==="M") {
        const axis=op[1] || "Z";
        if (axis!=="Z") (op[0]==="R"?after:before).push({...g,op:axis==="X"?"H":"H_YZ"});
        main.push({...g,op:op[0]});
      } else if (target!=null && op!==native) {
        if (!["CX","CY","CZ"].includes(op)) throw Error("Unsupported interaction "+op);
        // CY = S CX S† = H_YZ CZ H_YZ (rightmost gate applied first).
        const [pre,post]=op!=="CY"?["H","H"]:native==="CX"?["S_DAG","S"]:["H_YZ","H_YZ"];
        before.push({op:pre,q:target,row:g.row,pass:g.pass});
        main.push({...g,op:native});
        after.push({op:post,q:target,row:g.row,pass:g.pass});
      } else main.push(g);
    }
    if (before.length) yield before;
    yield main;
    if (after.length) yield after;
  }
}

export function timingStats(noise) {
  return {
    layers:0, measurement_reset_layers:0, idle_locations:0, resonator_idle_locations:0,
    ...(noise.timing?.partial ? {known_ns:0,unknown_layers:0,idle_qubit_ns:0} :
       noise.timing ? {elapsed_ns:0, idle_qubit_ns:0} : {}),
    ...(noise.device ? {imputed_gates:0}:{}),
  };
}

function duration(timing,g) {
  const key=g.op[0]==="R" ? "reset" : g.op[0]==="M" ? "measurement" :
    g.target==null ? "single_qubit" : "two_qubit";
  return timing.overrides_ns[g.op] ?? timing.durations_ns[key];
}

// Call after executing the layer. Released qubits need no noise, and a newly
// reset qubit can wait for a longer concurrent operation. All gates start
// together. A layer ends when its longest gate has finished.
export function waits(layer,live,noise,stats) {
  const occupied=new Map(), measuredOrReset=new Set(), events=[];
  const t=noise.timing;
  let length=0, unknown=false;
  for (const g of layer) {
    if (g.op.startsWith("IF_")) continue; // virtual Pauli frame
    const ns=t ? duration(t,g) : 0;
    if (ns==null) unknown=true;
    else length=Math.max(length,ns);
    if (g.op[0]==="M" || g.op[0]==="R") measuredOrReset.add(g.q);
    occupied.set(g.q,ns);
    if (g.target!=null) occupied.set(g.target,ns);
  }
  if (!occupied.size && !fixedCustom(noise)) return events;
  stats.layers++;
  if (t?.partial) {
    stats.known_ns+=length;
    if (unknown) stats.unknown_layers++;
  } else if (t) stats.elapsed_ns+=length;
  if (measuredOrReset.size) stats.measurement_reset_layers++;
  // Boundary rotations retain the data order of existing Stim exports.
  const order=Array.isArray(live)?live:[...live].sort((a,b)=>a-b);
  for (const q of order) {
    // A wire with an unknown gate duration cannot be charged for the
    // remainder of this layer. Untouched wires still wait for known gates.
    if(occupied.get(q)===null) continue;
    const ns=length-(occupied.get(q) ?? 0);
    if (t ? ns>0 : !occupied.has(q)) {
      if (t) stats.idle_qubit_ns+=ns;
      stats.idle_locations++;
      if(noise.device) events.push(...idleEvents(noise.device.sites[q],q,ns));
      else events.push({q,key:"idle",rate:t ? idleProbability(ns,t.coherence_us) : noise.idle});
    }
    // This channel stacks with ordinary idle and even applies to a wire
    // doing a gate. Multiple parallel readouts still incur it just once.
    if (noise.model==="si1000" && measuredOrReset.size && !measuredOrReset.has(q)) {
      stats.resonator_idle_locations++;
      events.push({q,key:"resonator_idle",rate:noise.resonator_idle});
    }
  }
  return events;
}

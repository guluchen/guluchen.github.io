// One event stream feeds both the downloadable Stim text and the sampler.
// Measurement indices are absolute until Stim serialization. See also
// scripts/frontier_memory.py for the reference CX and CZ constructions.
import { indices, readout } from "./readout.js";

const change = { X:"Z_ERROR", Y:"X_ERROR", Z:"X_ERROR" };
export function memory(p, plan, axes, noise) {
  const { products, logicals } = readout(p, axes);
  const cz = plan.id === "geher";
  const ops = [], lines = [], locations = {}, detectors = [], obs = [];
  const live = new Set(p.data);
  let count = 0, previous = null, ticks = 0;
  const record = ids => ids.map(i => {
    if (!(i >= 0 && i < count)) throw Error("Missing or future measurement in extraction plan.");
    return "rec[" + (i-count) + "]";
  }).join(" ");
  function tick() { lines.push("TICK"); ticks++; }
  function fault(op, key, q, t) {
    locations[key] = (locations[key] ?? 0) + 1;
    const rate = noise[key];
    if (!Number.isFinite(rate) || rate < 0 || rate > 0.5) throw Error("Noise probabilities must be between 0 and 0.5.");
    if (!rate) return;
    ops.push({op,q,t,rate});
    lines.push(op+"("+rate+") "+q+(t == null ? "" : " "+t));
  }
  function reset(q, axis) {
    ops.push({op:"R",q});
    lines.push((axis === "Z" ? "R " : "R"+axis+" ") + q);
    fault(cz ? "DEPOLARIZE1" : change[axis], "reset", q);
  }
  function measure(q, axis) {
    const index = count++;
    if (cz) {
      locations.measurement = (locations.measurement ?? 0)+1;
      lines.push("M("+noise.measurement+") "+q);
    } else {
      fault(change[axis], "measurement", q);
      lines.push((axis === "Z" ? "M " : "M"+axis+" ") + q);
    }
    ops.push({op:"M",q,index,axis,flip:cz ? noise.measurement : 0});
    // The paper also depolarizes a wire after measurement. The release
    // makes that channel unobservable, but it is included in the export.
    if (cz) fault("DEPOLARIZE1","single_qubit",q);
    return index;
  }
  function gate(op,q,t) {
    ops.push({op,q,t});
    lines.push(op+" "+q+(t == null ? "" : " "+t));
    if (t == null) fault("DEPOLARIZE1","single_qubit",q);
    else fault("DEPOLARIZE2","two_qubit",q,t);
  }
  function detector(ids, kind) {
    lines.push("DETECTOR "+record(ids));
    detectors.push({ids,kind});
  }
  function rotate() {
    if (!cz || /^Z+$/.test(axes)) return;
    const wait = [];
    p.data.forEach((q,j) => {
      if (axes[j] === "Z") wait.push(q);
      else gate(axes[j] === "X" ? "H" : "H_YZ",q);
    });
    for (const q of wait) fault("DEPOLARIZE1","idle",q);
    tick();
  }
  p.data.forEach((q,j) => reset(q,cz ? "Z" : axes[j]));
  tick();
  rotate();
  for (const layers of plan.rounds) {
    const readings = p.routes.map(() => [new Map(), new Map()]);
    for (const layer of layers) {
      const active = new Set();
      const first = count;
      for (const {op, q, target, row, pass} of layer) {
        if (op.startsWith("IF_")) {
          const root = p.routes[row].sites[0];
          const ids = readings[row].map(m => m.get(root));
          if (!ids.every(i => i < first)) throw Error("Frame update precedes its two readouts.");
          const axis = op.at(-1);
          lines.push(axis+" "+q);
          for (const i of ids) lines.push("C"+axis+" "+record([i])+" "+q);
          ops.push({op:"FRAME",axis,ids,q});
          continue;
        }
        active.add(q);
        if (op.startsWith("R")) {
          reset(q, op[1] || "Z");
          live.add(q);
        } else if (op.startsWith("M")) {
          const m = readings[row][pass];
          if (m.has(q)) throw Error("Repeated readout on the same check and pass.");
          m.set(q,measure(q,op[1] || "Z"));
          live.delete(q);
        } else {
          gate(op,q,target);
          if (target != null) active.add(target);
        }
      }
      if (cz && !active.size) continue;
      if (noise.idle) {
        for (const q of [...live].sort((a,b) => a-b)) if (!active.has(q)) fault("DEPOLARIZE1","idle",q);
      } else {
        let n = live.size;
        for (const q of active) if (live.has(q)) n--;
        locations.idle = (locations.idle ?? 0) + n;
      }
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
    else for (const [mask] of products) detector(indices(mask).flatMap(i => now[i]),"initial");
    previous = cz ? last : now;
  }
  rotate();
  const data = p.data.map((q,i) => measure(q,cz ? "Z" : axes[i]));
  const final = x => indices(x).map(j => data[j]);
  for (const [mask, support] of products) {
    detector(indices(mask).flatMap(i => previous[i]).concat(final(support)),"final");
  }
  logicals.forEach((x,j) => {
    const ids = final(x);
    obs.push(ids);
    lines.push("OBSERVABLE_INCLUDE("+j+") "+record(ids));
  });
  if (locations.two_qubit !== plan.stats.pairs || count !== plan.stats.reads+p.n) {
    throw Error("Analysis does not match the chosen circuit.");
  }
  return { ops, lines, locations, detectors, obs, count, ticks, axes };
}

export function stimText(experiment) {
  return experiment.lines.join("\n")+"\n";
}

// Backpropagate output sensitivities through Clifford operations. Bits are
// detector parities followed by all k logical observables. Independent
// columns combine by odd parity, including undetected observable flips.
export function errorModel({ops,detectors,obs,count}) {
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
  for (let i = ops.length-1; i >= 0; i--) {
    const {op,axis,index,rate,flip,q,t,ids} = ops[i];
    x[q] ??= 0n; z[q] ??= 0n;
    if (t != null) { x[t] ??= 0n; z[t] ??= 0n; }
    switch (op) {
      case "R": x[q] = 0n; z[q] = 0n; break;
      case "M":
        x[q] = axis === "X" ? 0n : rec[index];
        z[q] = axis === "Z" ? 0n : rec[index];
        add(rec[index],flip);
        break;
      case "FRAME":
        for (const j of ids) rec[j] ^= axis === "X" ? x[q] : axis === "Z" ? z[q] : x[q]^z[q];
        break;
      case "H": [x[q],z[q]] = [z[q],x[q]]; break;
      case "S": case "S_DAG": x[q] ^= z[q]; break;
      case "H_YZ": z[q] ^= x[q]; break;
      case "CX": x[q] ^= x[t]; z[t] ^= z[q]; break;
      case "CZ": x[q] ^= z[t]; x[t] ^= z[q]; break;
      case "CY": x[q] ^= x[t]^z[t]; x[t] ^= z[q]; z[t] ^= z[q]; break;
      case "X_ERROR": add(x[q],rate); break;
      case "Z_ERROR": add(z[q],rate); break;
      case "DEPOLARIZE1":
      case "DEPOLARIZE2": {
        // Exact factorization of a uniform Pauli channel with m outcomes
        // into m−1 independent toggles. log1p avoids loss for small p.
        const m = t == null ? 4 : 16;
        const prob = -Math.expm1((2/m)*Math.log1p(-rate*m/(m-1)))/2;
        const a = [0n,x[q],z[q],x[q]^z[q]];
        const b = t == null ? [0n] : [0n,x[t],z[t],x[t]^z[t]];
        for (const u of a) for (const v of b) add(u^v,prob);
        break;
      }
      default: throw Error("Unsupported operation "+op);
    }
  }
  const shift = BigInt(detectors.length), mask = (1n << shift)-1n;
  const columns = [...errors].map(([bits,p]) => ({bits,p,syndrome:bits & mask, logical:bits >> shift}));
  return { columns, shift, mask };
}

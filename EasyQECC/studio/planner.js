import { alignPlan } from "./align.js?v=align1";
import { extractionCircuit } from "../basic-circuit.js?v=20261223-placement1";
import { borisGraph, borisUnavailable, request } from "../boris-protocol.js?v=20261223-placement1";
import { defaults } from "../memory-noise.js?v=20261223-placement1";
import { kinds, pcmMethod, title } from "./pcm.js?v=mixed1";
import { flagEligibility, flagOrder } from "./flag-bridge.js?v=timing1";
import { edgeKey } from "../hardware.js?v=20261223-placement1";

export const papers = {
  tree: { title:"QECC-Synth · A Layout Synthesizer for Quantum Error Correction Codes on Sparse Hardware Architectures",
    author:"Yin et al.", url:"https://arxiv.org/abs/2308.06428" },
  tangled: { title:"Tangling schedules eases hardware connectivity requirements for quantum error correction",
    author:"Gehér, Crawford & Campbell", url:"https://arxiv.org/abs/2307.10147" },
  bridge: { title:"Fault-tolerant quantum error correction on near-term quantum processors using flag and bridge qubits",
    author:"Lao & Almudever", url:"https://arxiv.org/abs/1909.07628" },
  bp: { title:"Decoding Across the Quantum LDPC Code Landscape", author:"Roffe et al.",
    url:"https://arxiv.org/abs/2005.07016" },
};

export function protocols({p, layout, pcmMethod:requested}) {
  const types = kinds(p);
  const tangled = types.includes("tangled");
  const tree = types.some(k => k !== "tangled");
  const method = pcmMethod(p,requested);
  const label = title(method);
  // The strategy follows step 1. Only the fixed contacts decide which
  // gates, ancilla measurements and frame updates are actually needed.
  const checkGroups = cz => types.map(kind => ({
    kind, rows:p.routes.flatMap((r,i) => r.kind === kind ? [i] : []),
    passes:cz || kind === "tangled" ? 2 : 1,
  }));
  const list = [];
  const scheduled = [["joint", "Joint multi-round"], ["repeat", "Repeat best round"]];
  const routed = [["parallel", "Parallel checks"], ["serial", "One check at a time"]];
  const reserve = layout?.bridge_profile ? " Uses fixed trees for the PCM. Adaptive 933 probes are available in Classic." : "";
  if (!tangled && layout) list.push({
    id:"basic", name:label+" · Basic extraction", options:[...scheduled, ["serial","One check at a time"]],
    checkGroups:checkGroups(false),
    description:"Basic syndrome extraction over three rounds. Read all assigned syndrome, bridge and flag sites." + reserve,
    sources:types.includes("bridge") ? ["tree"] : [],
  });
  if (p.routes.length) list.push({
    id:"routed", name:label+" extraction · CX", options:routed,
    checkGroups:checkGroups(false),
    description:"Repeat the assigned checks for three rounds." +
      (types.includes("bridge") ? " Use QECC-Synth trees for Bridge checks." : "") +
      (tangled ? " Track the Pauli frame on Tangled checks." : ""),
    sources:[...(tree ? ["tree"] : []), ...(tangled ? ["tangled"] : [])],
  });
  if (tangled) list.push({
    id:"geher", name:label+" extraction · CZ", options:routed,
    checkGroups:checkGroups(true),
    description:"Use the Gehér gate set for one CZ schedule. Read every check twice.",
    sources:["tangled", ...(tree ? ["tree"] : [])],
  });
  if (!tangled && layout) list.push({
    id:"boris", name:"Boris FT", options:scheduled, sources:[], disabled:borisUnavailable(layout, "joint"),
    description:"Three rounds with interval flags. Keep data and syndrome sites fixed. A limited flag budget may yield a best d-extend fallback.",
  });
  if (!tangled && p.routes.some(r=>r.kind==="bridge" || r.flags.length)) list.push({
    id:"flag-bridge", name:"Flag-Bridge · adaptive", options:[["adaptive","Conditional second round"]],
    sources:["bridge"], disabled:flagEligibility(p),
    description:"Read one check at a time. The first nonzero syndrome or flag triggers a full second sweep. Decode with the Appendix A lookup table.",
  });
  // Direct keeps its joint Basic schedule. All three other methods start
  // with the per-check CX compiler, including all-Direct witnesses.
  const preferred = method === "direct" ? "basic" : "routed";
  const first = list.findIndex(q => q.id === preferred);
  if (first > 0) list.unshift(list.splice(first,1)[0]);
  return list;
}

function sequential(layers, count, order) {
  const groups = Array.from({length:count}, () => []);
  for (const layer of layers) {
    const rows = new Map();
    for (const g of layer) {
      if (!rows.has(g.row)) rows.set(g.row, []);
      rows.get(g.row).push(g);
    }
    for (const [i, gates] of rows) groups[i].push(gates);
  }
  return order ? order.flatMap(i => groups[i]) : groups.flat();
}

// Compile the same two readings as scripts/frontier_geher.py. Each basis
// change remains on the target of its controlled Pauli. No edge moves.
function czSchedule(p, layers) {
  const data = new Set(p.data), axes = new Map(), yRead = new Set(), out = [];
  p.routes.forEach((r, i) => r.controls.forEach(([a,b,s]) => axes.set([i,a,b].join(), s)));
  const repeats = layers.map(layer => layer.filter(g => p.routes[g.row].kind !== "tangled")
    .map(g => ({ ...g, pass:1 }))).filter(l => l.length);
  for (const layer of [...layers, ...repeats]) {
    const before = [], main = [];
    for (const g of layer) {
      const { row, op, q, target } = g;
      if (data.has(q) && ["S","S_DAG","H"].includes(op)) continue;
      if (op === "CX") {
        const axis = data.has(target) ? axes.get([row,q,target].join()) : "X";
        if (!axis) throw Error("No controlled Pauli for this edge.");
        if (axis !== "Z") before.push({ row, pass:g.pass, q:target, op:axis === "X" ? "H" : "H_YZ" });
        main.push({ ...g, op:"CZ" });
      } else if (op === "S_DAG") {
        yRead.add(q);
      } else if (op === "H" && yRead.delete(q)) {
        main.push({ ...g, op:"H_YZ" });
      } else main.push(g);
    }
    if (before.length) out.push(before);
    if (main.length) out.push(main);
    if (before.length) out.push(before);
  }
  if (yRead.size) throw Error("Missing Y readout rotation.");
  return out;
}

function physicalLayers(p, circuit, rowMap) {
  if (circuit.data.length !== p.n || circuit.data.some((v,i) => v !== p.data[i]) ||
      circuit.checks.length !== p.pcm.length || new Set(rowMap).size !== p.pcm.length) {
    throw Error("The schedule changed the input placement.");
  }
  for (const [i,c] of circuit.checks.entries()) {
    const row = rowMap[i];
    const terms = Array(p.n).fill("I");
    for (const a of c.support) {
      if (a.vertex !== p.data[a.q]) throw Error("A data site moved during planning.");
      terms[a.q] = a.pauli;
    }
    if (c.ancilla !== p.routes[row].sites[0] || terms.join("") !== p.pcm[row]) {
      throw Error("The schedule changed a syndrome site or PCM row.");
    }
  }
  const layers = [];
  circuit.gates.forEach(({tick, check, kind, op, qubits}, i) => {
    const gate = { row:rowMap[check], pass:0, q:qubits[0],
      op:kind === "prepare" ? "R"+op : kind === "measure" ? "M"+op : kind === "control" ? "C"+op : op };
    if (qubits.length > 1) gate.target = qubits[1];
    (layers[(tick ?? i+1)-1] ??= []).push(gate);
  });
  return layers;
}

async function rustSchedule(candidate, hw, id, strategy, signal, runRequest) {
  const {p, layout} = candidate;
  const rows = p.pcm.map((_,i) => i);
  // An adaptive profile can also be represented by its fixed check trees.
  // The protocol description explicitly identifies this choice.
  const { bridge_profile, ...fixed } = layout;
  const basic = id === "basic";
  const circuit = basic && extractionCircuit(fixed);
  if (strategy === "serial") {
    const round = physicalLayers(p, circuit, rows);
    return { rounds:[round, round, round] };
  }
  const input = basic ? { protocol:"basic-syndrome-extraction", circuit } :
    { layout, graph:borisGraph(hw.graph, hw.el) };
  // No shots here. The planner has fixed reference costs. Step 4 only
  // reweights the resulting operations and never calls the scheduler.
  const report = await runRequest({ ...input, memory:{
    basis:"X", rounds:3, noise:defaults, scheduling:strategy, idle:true,
  } }, signal);
  if (!basic && !report.mapping?.ok) throw Error(report.mapping?.reason || "Boris could not place its interval flags.");
  const mapping = basic ? rows : [...report.sectors.X.check_rows, ...report.sectors.Z.check_rows];
  const schedule = report.scheduling;
  if (schedule?.rounds?.length !== 3) throw Error("The scheduler did not return all three rounds.");
  return {
    rounds:schedule.rounds.map(c => physicalLayers(p,c,mapping)),
    audit:{ selected:schedule.selected, ids:schedule.chosen.ids, fallback:report.fallback,
      flagSites:report.mapping?.flags_of_stab, referenceNoise:defaults },
  };
}

export function verifyPlan(hw, p, plan) {
  const live = new Set(p.data), used = new Set(p.data), edges = new Set();
  let gates = 0, ticks = 0, pairs = 0, reads = 0, frames = 0;
  for (const round of plan.rounds) {
    for (const layer of round) {
      const busy = new Set();
      for (const { op, q, target } of layer) {
        if (op.startsWith("IF_")) { frames++; continue; }
        if (op.startsWith("R")) {
          if (live.has(q)) throw Error("Reset on an occupied site.");
          live.add(q);
        }
        for (const u of target == null ? [q] : [q,target]) {
          if (!hw.adj[u] || !live.has(u) || busy.has(u)) throw Error("Inactive or conflicting wire in extraction plan.");
          busy.add(u);
          used.add(u);
        }
        if (target != null) {
          if (!hw.adj[q].includes(target)) throw Error("The plan requires a missing coupler.");
          edges.add(edgeKey(q,target));
          pairs++;
        }
        if (op.startsWith("M")) { reads++; live.delete(q); }
        gates++;
      }
      if (busy.size || plan.id !== "geher") ticks++;
    }
    if (live.size !== p.n || p.data.some(q => !live.has(q))) throw Error("An extraction round left live helpers.");
  }
  if (hw.groups.some(group => group.filter(e => edges.has(e)).length > 1)) {
    throw Error("The circuit activates mutually exclusive edges.");
  }
  return { gates, pairs, ticks, reads, frames, sites:used.size };
}

// Validate the unchanged input first. Recompute all schedule-dependent
// counts and do not carry the previous gate depth into a new export.
export function finalizePlan(hw,p,source,align=false) {
  const stats=verifyPlan(hw,p,source);
  if(source.id==="flag-bridge" && JSON.stringify(source.rounds[0])!==JSON.stringify(source.rounds[1]))
    throw Error("Flag-Bridge requires matching sweeps.");
  if(!align) return {...source,stats};
  return verifyAlignment(hw,p,stats,alignPlan(p,source));
}

export function verifyAlignment(hw,p,stats,next) {
  const plan={...next,stats:verifyPlan(hw,p,next)};
  for(const key of ["gates","pairs","reads","frames","sites"]) {
    if(plan.stats[key]!==stats[key]) throw Error("Alignment changed "+key+".");
  }
  return plan;
}

export async function makePlan(candidate, hw, id, strategy, signal, {align=false,runRequest=request}={}) {
  const protocol = protocols(candidate).find(q => q.id === id);
  if (!protocol || protocol.disabled || !protocol.options.some(([s]) => s === strategy)) {
    throw Error(protocol?.disabled || "Choose an available extraction method.");
  }
  const { p } = candidate;
  let details;
  if (id === "basic" || id === "boris") details = await rustSchedule(candidate, hw, id, strategy, signal, runRequest);
  else if (id === "flag-bridge") {
    const order=flagOrder(p);
    const round=sequential(p.layers,p.pcm.length,order);
    details={ rounds:[round,round], order, condition:"Stop at first nonzero readout and run the full second sweep. Otherwise exit." };
  }
  else {
    const round = strategy === "serial" ? sequential(p.layers,p.pcm.length) : p.layers;
    details = { rounds:id === "geher" ? [czSchedule(p,round)] : [round,round,round] };
  }
  signal?.throwIfAborted();
  const plan = { id, strategy, pcmMethod:pcmMethod(p,candidate.pcmMethod),
    name:protocol.name, sources:protocol.sources, ...details };
  if (protocol.checkGroups) plan.checkGroups = protocol.checkGroups;
  return finalizePlan(hw,p,plan,align);
}

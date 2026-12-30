// Pinned device models. Resolve saved settings against the bundled tables.
// Hardware and Stim wires are dense indices. Braket IDs remain in site.id.
import { snapshots } from "./device-data.js?v=device1";

const mqt="https://mqt.readthedocs.io/projects/core/v4.1.0/qdmi/sc_device.html";
const rigetti="Rigetti Cepheus-1-108Q Spec Sheet, April 2026, p. 1";
const braket="Amazon Braket Calibration";
const garnet="garnet-20261230", emerald="emerald-20261230";
const april="cepheus-202604", december="cepheus-20261230";
const cepheus=snapshots[december];
const aggregate={
  graph:cepheus.graph,
  sites:cepheus.sites.map(({id})=>({id,t1_us:25,t2_us:10,isolated:0.00195,simultaneous:0.006,readout:0.045})),
  cz:Object.fromEntries(Object.keys(cepheus.cz).map(k=>[k,0.01125])),
};
const tables={...snapshots,[april]:aggregate};
export const deviceNames=Object.freeze({
  [garnet]:"IQM Garnet · Braket Dec 2026",
  [emerald]:"IQM Emerald · Braket Dec 2026",
  [december]:"Cepheus · Braket Dec 2026",
  [april]:"Cepheus · Apr 2026 medians",
});
export const isDevice=id=>Object.hasOwn(deviceNames,id);
export const deviceModels=id=>Object.keys(deviceNames).filter(m=>tables[m].graph===id);
const key=(a,b)=>a<b?a+"-"+b:b+"-"+a;
const attribution={
  [garnet]:{
    timing:"PRX 20 ns and CZ 40 ns are literature approximations from Table 1. IQM reports a typical 20–40 ns CZ range on p. 5. Both times are device-wide estimates for Garnet.",
    links:[["PRX and CZ · Table 1","https://arxiv.org/html/2601.20871v3#S3.T1"],
      ["IQM · typical CZ range, p. 5","https://arxiv.org/pdf/2408.12433#page=5"]],
    geometry:"20 qubits and 30 CZ pairs. Graph vertex i corresponds to Braket qubit i + 1.",
  },
  [emerald]:{
    timing:"IQM supplied no operation durations. The optional 100 ns is an effective 2Q time fitted to a Dicke-state depth scan (five depths, 21–99 native 2Q gates) with fixed gate fidelities. Applying it to QEC waits is an extrapolation. It is neither a pulse measurement nor a December calibration. The alternative 68 ns fit with 2.4× gate error is excluded.",
    links:[["Effective 2Q time · §IV.4","https://arxiv.org/html/2608.30176v1#S4.SS4"],
      ["MQT · topology and operation sites",mqt],
      ["MQT · historical CZ data","https://github.com/munich-quantum-toolkit/core/blob/v4.1.0/json/sc/iqm-emerald.json"]],
    geometry:"54 qubits. MQT on 2026-08-02 lists 90 static edges. Its dynamic architecture supplies operation sites. The 81 CZ fidelity entries alone do not define availability. This graph uses the 87 CZ pairs in the December Braket snapshot. No CZ entries for 24–32, 49–50 or 50–54. Graph vertex i corresponds to Braket qubit i + 1.",
  },
  [december]:{
    timing:"Cross-date approximation. Only 1Q 40 ns and CZ 60 ns come from the April 2026 medians. All calibration data come from December.",
    links:[],reference:rigetti,
    geometry:"107 active qubits and 193 CZ pairs. The graph shows Braket IDs 0–107 excluding 8. Stim wire 8 maps to ID 9 and subsequent wires also skip ID 8.",
  },
  [april]:{
    timing:"April medians apply uniformly. 1Q 40 ns, CZ 60 ns, T₁ 25 µs and T₂ 10 µs. Median errors are 0.13% isolated 1Q, 0.4% simultaneous 1Q, 0.9% CZ and 4.5% readout.",
    links:[],reference:rigetti,
    geometry:"The 108-qubit design medians are applied to the selected 107-site Braket graph. Wire IDs skip Braket 8. The model contains no December error rates.",
  },
};
const approx="Independent Pauli approximation. Treat RB fidelities as average gate fidelities. Total nonidentity probabilities are 1.5 × (1 − F₁) and 1.25 × (1 − F_CZ). Apply one 1Q channel per physical 1Q Clifford and treat S and S† as virtual Z phases. Ignore correlations, leakage and drift.";
const idle="Apply a Pauli twirl from T₁ and T₂ only on live wires during known waits, including the unused tail of shorter operations. Active gate errors already include their decoherence. Clip negative pure dephasing to zero. Omit the pure dephasing term for missing T₂.";
const missing="Reset errors, reset time and readout time start at zero as temporary assumptions. They are not vendor values. Readout flips still apply.";
const readIQM="Use simultaneous 1Q RB and simultaneous interleaved CZ RB. For IQM, average P(1|0) and P(0|1) into one symmetric readout flip. The directional difference is retained separately. No extra READOUT or two-qubit Clifford channel.";
const readRigetti="Use isolated 1Q RB for a lone pulse and simultaneous RB for parallel pulses, including concurrent CZ. Use interleaved CZ RB and the complement of READOUT fidelity.";
const rigettiLimits="A 50 kHz repetition rate and announcements about reset support do not determine reset or readout parameters.";
function notes(model,table) {
  const result=[];
  const ids=pred=>table.sites.filter(pred).map(s=>s.id).join(", ");
  const t2=ids(q=>q.t2_us==null);
  const clip=ids(q=>q.t2_us>2*q.t1_us);
  if(t2) result.push("T₂ reported as zero at Braket "+t2+". T₁ only.");
  if(clip) result.push("T₂ exceeds 2T₁ at Braket "+clip+". Pure dephasing clipped to zero.");
  if(model===december) {
    const weak=ids(q=>q.simultaneous===null || q.isolated===null);
    const pairs=Object.keys(table.cz).filter(k=>table.cz[k]===null)
      .map(k=>k.split("-").map(i=>table.sites[i].id).join("–"));
    result.push("F = 0.5 with standard error 1 is unreliable. Braket 1Q sites "+weak+". CZ pairs "+pairs.join(", ")+".");
  }
  return result;
}
const details=Object.fromEntries(Object.entries(tables).map(([id,t])=>[id, {
  name:deviceNames[id],kind:id===april?"aggregate":"snapshot",
  source:id===april?rigetti:braket,as_of:t.utc??"April 2026",
  ...(t.utc?{timestamp_source:"Braket update time provided with the export. This is a historical snapshot."}:{}),
  ...attribution[id],conversion:id===april?approx.replace("RB fidelities as average gate fidelities",
    "median gate error rates as average infidelities (1 − F)"):approx,
  readout:id===april?"Use isolated 1Q for a lone pulse, simultaneous 1Q for parallel pulses, and a symmetric readout flip.":
    id===december?readRigetti:readIQM,
  idle,missing:missing+(t.graph===cepheus.graph?" "+rigettiLimits:""),
  exceptions:notes(id,t),
}]));

function parameter(settings,name,max=Number.MAX_SAFE_INTEGER) {
  const value=settings[name]===undefined?0:settings[name];
  if(!Number.isFinite(value) || value<0 || value>max) throw Error("Invalid device assumption for "+name+".");
  return value;
}
export function deviceRates(model,config={}) {
  if(!isDevice(model)) throw Error("Unknown device model.");
  const data=tables[model], options=config.assumptions??{};
  const reset=parameter(options,"reset_error",0.5);
  const measurement=parameter(options,"readout_ns"),reset_ns=parameter(options,"reset_ns");
  if(options.effective_100ns!==undefined && (typeof options.effective_100ns!=="boolean" ||
    options.effective_100ns && model!==emerald)) throw Error("The optional 100 ns estimate is specific to Emerald.");
  const effective=options.effective_100ns===true;
  if(options.median_fill!==undefined && (typeof options.median_fill!=="boolean" ||
    options.median_fill && model!==december)) throw Error("Median replacement applies only to December Cepheus.");
  const fill=options.median_fill===true;
  const assumptions={reset_error:reset,reset_ns,readout_ns:measurement,
    ...(model===emerald?{effective_100ns:effective}:{}),
    ...(model===december?{median_fill:fill}:{})};
  const single_qubit=model===garnet?20:model===emerald?null:40;
  const two_qubit=model===garnet?40:model===emerald?(effective?100:null):60;
  const timing={durations_ns:{single_qubit,two_qubit,reset:reset_ns,measurement},
    overrides_ns:{S:0,S_DAG:0},partial:model===emerald};
  const metadata=details[model];
  return {model,reset,assumptions,timing,device:{
    ...metadata,graph:data.graph,version:1,
    mapping:"Site arrays and CZ keys index dense Stim wires. The id field gives each Braket label.",
    ...(model===december?{invalid_data:fill?
      "Replace unreliable entries with valid same-snapshot medians by gate class.":
      "Block a simulation if a required gate has no reliable value."}:{}),
    ...data,
  }};
}

// Require the same physical placement and handle sparse Braket IDs explicitly.
export function checkDevice(noise,hw) {
  if(!isDevice(noise.model)) return;
  const {graph,sites,cz}=tables[noise.model];
  if(hw?.graph?.id!==graph || hw.ids?.length!==sites.length ||
     sites.some(({id},i)=>id!==hw.ids[i]+(graph===cepheus.graph?0:1)) ||
     hw.groups?.length || hw.hard?.size!==Object.keys(cz).length ||
     Object.keys(cz).some(pair=>!hw.hard.has(pair.replace("-",":"))))
    throw Error("The device noise model requires the matching preset and its original wire and coupler mapping.");
}
export const readoutRate=(noise,q)=>noise.device?noise.device.sites[q].readout:noise.measurement;
const physicalPulse=g=>!g.op.startsWith("IF_") && !/^(R|M|S$|S_DAG$)/.test(g.op);
export function gateRate(noise,op,q,t,layer,stats) {
  const data=noise.device;
  if(!data) return t==null?noise.single_qubit:noise.two_qubit;
  if(op==="S" || op==="S_DAG") return 0;
  const site=data.sites[q];
  if(!site) throw Error("Missing device wire "+q+".");
  let value, kind, at;
  if(t!=null) {
    if(op!=="CZ") throw Error("Device noise requires native CZ gates.");
    value=data.cz[key(q,t)];
    kind="cz"; at="CZ "+site.id+"–"+data.sites[t].id;
  } else {
    const parallel=layer.some(g=>g.q!==q && physicalPulse(g));
    kind=site.isolated===undefined || parallel?"simultaneous":"isolated";
    value=site[kind]; at="1Q "+site.id;
  }
  if(value===null && noise.assumptions.median_fill) {
    stats.imputed_gates++;
    value=data.median[kind];
  }
  if(!Number.isFinite(value)) throw Error("No reliable calibration for Braket "+at+
    ". Choose a different placement or enable same-snapshot medians in Encoding or Analysis.");
  return value;
}

// Independent X, Y, Z toggles implement the Pauli-twirled idle channel.
// The combined exclusive probabilities are (1-b)/4 for each of X,Y and
// (1-2a+b)/4 for Z, b=exp(-t/T1), a=exp(-t/T2_eff). This decomposition
// keeps exactly the same independent mechanisms in Stim and both samplers.
export function idleEvents(site,q,ns) {
  const us=ns/1000, inv=0.5/site.t1_us;
  const phase=site.t2_us==null?0:Math.max(0,1/site.t2_us-inv);
  const xy=-Math.expm1(-us*inv)/2, z=-Math.expm1(-us*phase)/2;
  return [{q,key:"idle",op:"X_ERROR",rate:xy},{q,key:"idle",op:"Y_ERROR",rate:xy},
    ...(z?[{q,key:"idle",op:"Z_ERROR",rate:z}]:[])];
}

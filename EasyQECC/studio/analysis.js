import { validateRates } from "./noise.js?v=device1";
import { checkDevice } from "./device-noise.js?v=device1";
export { physicalRates, validateRates } from "./noise.js?v=device1";
import { score } from "./decode.js?v=wide1";
import { errorModel, memory, stimText } from "./memory.js?v=device1";
export { encodingStim } from "./memory.js?v=device1";
import { adaptiveIO, checkAdaptiveInput, DATA_EXIT, IDEAL_EXIT } from "./adaptive-io.js?v=device1";
import { runFlagCycle } from "./flag-bridge.js?v=device1";
import { bit, chooseReadout, readout } from "./readout.js?v=verify1";

// Only the verifier's readouts matter for acceptance. For a parity w,
// E[(-1)^(w.s)] is the product of (1-2p) over toggles with w.v = 1.
// Average over all w to obtain Pr[s = 0]. A Walsh transform of the log
// factors keeps the work bounded even for many correlated fault columns.
export function acceptanceProbability({columns,postselect=0n}) {
  if (!postselect || !columns.length) return 1;
  const width=postselect.toString(2).length;
  if(postselect!==bit(width)-1n) throw Error("Expected a prefix of verification detectors.");
  if(width>18) return null;  // Use the shot estimate instead of an unbounded allocation.
  const factors=new Float64Array(1<<width);
  let total=0;
  for(const {syndrome,p} of columns) {
    const v=Number(syndrome&postselect);
    if(!v) continue;
    const log=p>=.5 ? -750 : Math.log1p(-2*p);
    factors[v]+=log;
    total+=log;
  }
  for(let step=1;step<factors.length;step*=2) {
    for(let j=0;j<factors.length;j+=step*2) for(let i=j;i<j+step;i++) {
      const a=factors[i],b=factors[i+step];
      factors[i]=a+b;
      factors[i+step]=a-b;
    }
  }
  let sum=1;
  for(let i=1;i<factors.length;i++) sum+=Math.exp(Math.min(0,(total-factors[i])/2));
  return sum/factors.length;
}

// A failed attempt consumes the complete preparation, including all passes.
// The memory is run only on acceptance. No controller delay is assumed.
export function preparationCost(encoding,rate) {
  if(!encoding || !(rate>0)) return null;
  const {timing,physical_pairs}=encoding;
  return {attempts_per_accept:1/rate, layers_per_accept:timing.layers/rate,
    two_qubit_per_accept:physical_pairs/rate,
    ...(timing.elapsed_ns!=null?{ns_per_accept:timing.elapsed_ns/rate}:{})};
}

// Diagnostic on a copy of the prefix only. The commuting +1 state
// generators completely specify the target. Ideal parity probes on a
// virtual wire expose their signs to the error model, never to the real
// verifier, the exported circuit, the scheduler or the memory decoder.
function inputState(exp,p,logicals,ancilla,acceptance) {
  const nVerify=exp.detectors.length, nChecks=p.pcm.length;
  const width=nVerify+nChecks+logicals.length;
  if(width>18 || !(acceptance>0)) return null;
  const ops=exp.ops.slice(),detectors=exp.detectors.slice();
  let count=exp.count;
  for(const word of [...p.pcm,...logicals]) {
    ops.push({op:"R",q:ancilla},{op:"H",q:ancilla});
    for(let i=0;i<p.n;i++) if(word[i]!=="I")
      ops.push({op:"C"+word[i],q:ancilla,t:p.data[i]});
    ops.push({op:"M",q:ancilla,axis:"X",index:count,flip:0});
    detectors.push({kind:"diagnostic",ids:[count++]});
  }
  const {columns}=errorModel({...exp,ops,detectors,count});
  const allZero=n=>acceptanceProbability({columns,postselect:bit(n)-1n});
  // Conditional probabilities before any recovery, rounded only for
  // portable JSON. Avoid small negative values from roundoff at the edges.
  const probability=x=>Number(Math.min(1,Math.max(0,x)).toFixed(12));
  const inside=allZero(nVerify+nChecks)/acceptance;
  const target=allZero(width)/acceptance;
  return {target:probability(target), nonzero_syndrome:probability(1-inside),
    wrong_in_codespace:probability(inside-target)};
}

// A bare placement can defer projection. Once the first round is available,
// use it verbatim, including the selected ordering, flags and Pauli frame.
export async function prepareInputs(p,hw,noise,preparation,plan={}) {
  const {id="routed",rounds=[],inputBoundary}=plan;
  const boundary=inputBoundary??(id==="geher"?"geher":"routed");
  if(!["geher","routed"].includes(boundary)) throw Error("Unknown input gate set.");
  const rates=validateRates(noise), probes=chooseReadout(p);
  checkDevice(rates,hw);
  const noiseless=[];
  const encoders=await Promise.all(probes.axes.map(async (axes,i)=>{
    const logicals=readout(p,axes).logicals.map(m=>[...axes].map((a,j)=>m&bit(j)?a:"I").join(""));
    const entry={axis:i?"B":"A",axes,logicals};
    if(preparation==="projected" && !rounds.length) return {...entry,deferred:true};
    const exp=memory(p,{hw,id,rounds,probes,inputBoundary:boundary},axes,rates,preparation,{inputOnly:true});
    noiseless[i]={axis:entry.axis,...exp.noiseless};
    const stim=stimText(exp), encoding=exp.encoding;
    // Projection retains every shot. Its detector parities are not
    // verification bits and must never condition an acceptance estimate.
    if(encoding?.projection) return {...entry,stim,stim_sha256:await fingerprint(stim),
      locations:exp.locations,timing:exp.timing,encoding};
    const a=encoding?.verification ? acceptanceProbability(errorModel(exp)) : 1;
    return {...entry,stim,stim_sha256:await fingerprint(stim),locations:exp.locations,timing:exp.timing,
      ...(encoding?{encoding,acceptance:a,cost:preparationCost(encoding,a),
        input_state:inputState(exp,p,logicals,hw.ids.length,a)}:{})};
  }));
  const projectionSchedule=preparation==="projected" && rounds.length?
    {protocol:id,strategy:plan.strategy,align:plan.alignment?.mode==="reset-measure"}:null;
  return {preparation,noise:rates,probes,encoders,inputBoundary:boundary,noiseless,
    ...(projectionSchedule?{projectionSchedule}:{})};
}

export function runMemory(p, plan, setting, progress) {
  const { decoder, shots, seed, preparation="product" } = setting;
  const noise = validateRates(setting.noise);
  checkDevice(noise,plan.hw);
  if (plan.id === "flag-bridge") {
    // Legacy exports had no exit field and used a single, ideal Bell score.
    const exit=plan.exit??IDEAL_EXIT;
    checkAdaptiveInput(!plan.exit && preparation==="product"?"ideal":preparation,exit);
    if(exit===IDEAL_EXIT) {
      const cycle=runFlagCycle(p,plan,{shots,seed,noise},progress);
      return {noise,decoder:"flag",shots,seed,runs:[cycle],adaptive:true};
    }
    const runs=(plan.probes??chooseReadout(p)).axes.map((axes,i)=>{
      const io=adaptiveIO(p,plan,noise,preparation,axes);
      return runFlagCycle(p,plan,{shots,seed:(seed+i)>>>0,noise,io},(_,done)=>progress?.(i,done));
    });
    return {noise,decoder:"flag",shots,seed,runs,adaptive:true,preparation,boundary:DATA_EXIT,
      terminal_decoder:"minimum_data_flips",timing_basis:"per_attempt"};

  }
  const runs = plan.probes.axes.map((axes,i) => {
    const experiment = memory(p,plan,axes,noise,preparation);
    const model = errorModel(experiment);
    const run = score(model, { decoder, shots, seed:(seed+i) >>> 0 }, done => progress?.(i,done));
    return { ...run, axes, locations:experiment.locations, ticks:experiment.ticks,
      ...(experiment.encoding?{encoding:experiment.encoding}:{}),
      ...(noise.model ? {timing:experiment.timing} : {}) };
  });
  return { noise, decoder, shots, seed, runs, ...(preparation==="product"?{}:{preparation}) };
}

export async function fingerprint(text) {
  if (!globalThis.crypto?.subtle) throw Error("Use HTTPS or localhost for circuit fingerprints.");
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2,"0")).join("");
}

export async function circuitFiles(p, plan, noise, preparation="product") {
  if(plan.id==="flag-bridge") throw Error("Adaptive Flag-Bridge needs a branching circuit.");
  const rates = validateRates(noise);
  return Promise.all(plan.probes.axes.map(async (axes,i) => {
    const experiment = memory(p,plan,axes,rates,preparation,{captureProjection:true});
    const stim = stimText(experiment);
    return { axis:i ? "B" : "A", axes, stim, stim_sha256:await fingerprint(stim),
      detectors:experiment.detectors.length, observables:experiment.obs.length,
      ...(experiment.encoding?{encoding:experiment.encoding}:{}),
      ...(preparation==="product"?{}:{preparation}),
      ...(rates.model ? {timing:experiment.timing} : {}) };
  }));
}

export function hasFaults(stim) {
  return /^(?:DEPOLARIZE[12]|[XYZ]_ERROR|M)\((?!0\))/m.test(stim);
}

// For imported results match the complete circuit including
// preparation, frame controls, noise, detectors and final observables.
export function acceptDistance(record, files) {
  const file = files.find(f => f.stim_sha256 === record?.stim_sha256);
  if (!file || record.axis != null && record.axis !== file.axis ||
      record.axes != null && record.axes !== file.axes ||
      record.detectors != null && record.detectors !== file.detectors ||
      record.observables != null && record.observables !== file.observables) {
    throw Error("This result does not match either current Stim file. Check the circuit, noise and basis.");
  }
  if (!record.error && record.distance==null && record.status==="bounded" &&
      Number.isSafeInteger(record.lower_bound) && record.lower_bound>=1 &&
      (record.upper_bound==null || Number.isSafeInteger(record.upper_bound) && record.upper_bound>=record.lower_bound)) {
    return {axis:file.axis,stim_sha256:file.stim_sha256,status:"bounded",timed_out:!!record.timed_out,
      lower_bound:record.lower_bound,upper_bound:record.upper_bound??null,tool:"Imported bounds"};
  }
  if (record.error || record.timed_out || record.status != null && !["exact","lower_bound","upper_bound"].includes(record.status)
      || !Number.isSafeInteger(record.distance) || record.distance < 1) {
    throw Error("Supply a completed distance result or an explicit positive bound.");
  }
  return { axis:file.axis, stim_sha256:file.stim_sha256, status:record.status || "reported",
    distance:record.distance, tool:typeof record.tool === "string" ? record.tool.slice(0,140) : "Imported result" };
}

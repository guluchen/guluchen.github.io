import { workerTask } from "../worker-task.js?v=space1";

// Only form fields vary. Neither the PCM nor its layout is supplied.
const gridInputs = {
  direct: {n:9, css:true},
  bridge: {n:6, maxSharedAncilla:4},
  tangled: {n:5, maxSharedAncilla:3},
  mixed: {n:7, maxSharedAncilla:5, extra:4, weight:4},
};
export function searchDefaults(method, grid) {
  const values={n:9,css:false,maxSharedAncilla:0,extra:1,weight:"",time:30,
    kMin:1,dMin:3,flags:0,models:1000,solutions:1,fixedSize:false};
  if(grid) Object.assign(values,gridInputs[method]);
  return {...values,m:values.n-values.kMin};
}

// The demo supplies only ordinary inputs. SAT still selects every row and site.
export const bridgeExample={
  graph:"grid-5x5",n:5,k_min:1,css:false,max_shared_ancilla:3,
  bridge_qubits:1,flags_per_ancilla:0,timeout_secs:10,mode:"synth",
  synth:{method:"bridge",d_min:3,solutions:1,models:1000,max_weight:null},
};

export function sizeRange(hw, req) {
  const k=req.k_min, flags=req.flags_per_ancilla;
  const capacity=1+(req.max_shared_ancilla ?? (req.distinct_ancilla===false ? 255 : 0));
  // Every occupied site needs an edge. Include optional edges in this upper
  // bound even if some of them cannot be activated together.
  const degrees=hw.adj.map(row=>row.length).filter(Boolean).sort((a,b)=>b-a);
  const eligible=degrees.filter(d=>d>flags).length;
  const contacts=[0];
  for (const degree of degrees) contacts.push(contacts.at(-1)+degree);
  let max=0;
  // A larger hardware graph does not expand the synthesis PCM format.
  for (let n=k+1;n<degrees.length && n<=255;n++) {
    const rows=n-k, roots=Math.ceil(rows/capacity);
    // A row needs distinct flags, but different rows can share subsets.
    const flagSites=Math.max(flags,Math.ceil(rows*flags/capacity));
    const helpers=degrees.length-n-flagSites;
    // All data need a control edge. Allow every remaining site to help,
    // including optional bridges or the second readout of a tangled check.
    if (roots>eligible || helpers<roots || contacts[helpers]<n) break;
    max=n;
  }
  // Quantum Singleton bound, including degenerate stabilizer codes.
  const lower=k+2*(req.synth.d_min-1);
  return {min:req.n,first:Math.max(req.n,lower),max,lower};
}

export function rangeProblem(range) {
  const {min,lower,max}=range;
  if (!max) return "No room for the requested data, ancillas and flags. Try fewer flags, allow sharing or select a larger graph.";
  if (min>max) return "Minimum n = "+min+" exceeds the hardware upper bound of "+max+". Lower the minimum or change the hardware settings.";
  if (lower>max) return "These k and d minima require n ≥ "+lower+", but the hardware allows at most "+max+".";
  return "";
}

const limits=new Set(["timeout","model_limit","distance_work_limit","interrupted"]);
export const attemptLabels={
  searching:"Searching…", found:"Found", exhausted:"No fit", timeout:"Time limit",
  model_limit:"Model limit", distance_work_limit:"Distance limit", interrupted:"Interrupted",
  cancelled:"Cancelled", error:"Error",
};

export function solverAttempt(solveURL,{sweepMode,signal,update}) {
  return async current=>{
    let started=false;
    try {
      return await workerTask(solveURL,{type:"solve",request:current},{signal,
        label:current.synth?.engine==="space" ? "SPACE search" : "SAT solver",budget:1000*current.timeout_secs,onEvent:e=>{
          if(e.type==="synth-start") started=true;
          if(e.type!=="done" && e.message) update(e.message);
        }});
    } catch(e) {
      // The independent browser watchdog can fire while WASM is encoding.
      // Do not retry a failed download at every remaining size.
      if(sweepMode && started && e.name==="TimeoutError" && !signal.aborted) {
        return {synth:{counts:{stop:"timeout"},witnesses:[]}};
      }
      throw e;
    }
  };
}

// Each attempt owns a fresh solver and a separate time budget. All
// constraints except the number of data qubits and checks stay the same.
export async function searchSizes(req,hw,{attempt,signal,progress}) {
  const range=sizeRange(hw,req), problem=rangeProblem(range);
  if (problem) throw Error(problem);
  const start=performance.now();
  const sweep={...range,attempts:[],unresolved:0,elapsed_ms:0};
  for (let n=range.first;n<=range.max;n++) {
    signal.throwIfAborted();
    const request={...req,n,m:n-req.k_min};
    const row={n,m:request.m,status:"searching"};
    sweep.attempts.push(row);
    progress(sweep);
    const since=performance.now();
    let result;
    try {
      result=await attempt(request);
      signal.throwIfAborted();
      const sample=result?.synth;
      if (!Array.isArray(sample?.witnesses)) throw Error(result?.message || "Missing synthesis result.");
      const hits=sample.witnesses;
      row.stop=sample.counts?.stop;
      row.models=sample.stats?.trials ?? null;
      if (hits.length) {
        if (hits.some(p=>p.n!==n || p.pcm.length!==request.m || p.k<req.k_min || p.d<req.synth.d_min)) {
          throw Error("The solver returned a placement outside the requested size or code limits.");
        }
        row.status="found";
        return {request,result,sweep};
      }
      if (row.stop!=="exhausted" && !limits.has(row.stop)) {
        throw Error(result.message || "Unexpected stop while searching at n = "+n+".");
      }
      row.status=row.stop;
      if (limits.has(row.stop)) sweep.unresolved++;
    } catch(e) {
      row.status=signal.aborted ? "cancelled" : "error";
      throw e;
    } finally {
      const now=performance.now();
      row.elapsed_ms=Math.round(now-since);
      sweep.elapsed_ms=Math.round(now-start);
      progress(sweep);
    }
  }
  return {sweep};
}

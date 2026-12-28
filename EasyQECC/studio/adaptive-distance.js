// The adaptive protocol has two different questions. A silent logical fault
// always takes the all-zero path, whereas a failing LUT can visit either sweep.
import { bellBoundary } from "./encoding.js?v=adaptive1";
import { buildFlagDecoder, flagOrder, idealExit } from "./flag-bridge.js?v=adaptive1";
import { fingerprint } from "./analysis.js?v=adaptive1";
import { bit, parity } from "./readout.js";
import { validateRates } from "./noise.js?v=timing1";
import { circuitDistance } from "./distance.js?v=cc1984b74";

const axes="IXZY";
const word=(x,n)=>Array.from({length:n},(_,j)=>axes[Number((x>>BigInt(2*j))&3n)]).join("");
// The sampler enumerates the second qubit fastest. DistQLDPC2 puts
// the first qubit in the low two bits. Match by Pauli name, never ordinal.
function alternative(count,j) {
  return count===15 ? axes[(j+1)>>2]+axes[(j+1)&3] : axes[j+1];
}

function checkSweeps(p,plan) {
  if(plan.id!=="flag-bridge" || plan.rounds?.length!==2 ||
      JSON.stringify(plan.rounds[0])!==JSON.stringify(plan.rounds[1]))
    throw Error("Adaptive distance requires two matching Flag-Bridge sweeps.");
  const order=flagOrder(p), rows=[];
  const read=p.routes.map(route=>new Set(route.sites.concat(route.flags)));
  const reset=read.map(s=>new Set(s));
  for(const layer of plan.rounds[0]) {
    const row=layer[0]?.row;
    if(!Number.isInteger(row) || !read[row] || !layer.every(g=>g.row===row))
      throw Error("An adaptive stop point cannot mix check rows.");
    if(row!==rows.at(-1)) rows.push(row);
    for(const {op,q,target} of layer) {
      if(!["R","M","H","S","S_DAG","CX","CZ"].includes(op) ||
          (op==="CX" || op==="CZ")!==(target!=null))
        throw Error("Invalid gate in an adaptive row.");
      if(op==="R" && !reset[row].delete(q) || op==="M" && !read[row].delete(q))
        throw Error("Unexpected or repeated adaptive reset or readout.");
    }
  }
  if([...read,...reset].some(s=>s.size)) throw Error("Missing adaptive reset or readout.");
  if(rows.join()!==order.join() || plan.order && plan.order.join()!==order.join())
    throw Error("The plan disagrees with the adaptive check order.");
}

// The k reference wires and the entire decoding boundary are ideal. No
// artificial channels on data, helpers, or unused hardware are introduced.
async function silentProbe(p,c,hw) {
  const {prepare,decode,pivots,free}=bellBoundary(p);
  const firstRef=Math.max(hw?.ids?.length??0,1+Math.max(...p.data,...p.routes.flatMap(r=>r.sites.concat(r.flags))));
  const refs=free.map((_,i)=>firstRef+i), wires=p.data.concat(refs);
  const lines=[], locations=new Map(), sweepLines=[], siteLines=[];
  const emit=(op,...args)=>lines.push([op,...args].join(" "));
  const ideal=([op,...qs])=>emit(op,...qs.map(j=>wires[j]));
  wires.forEach(q=>emit("R",q));
  prepare.forEach(ideal);
  emit("TICK");
  let readings=0;
  for(const row of c.order) {
    const start=lines.length+1;
    siteLines[row]=[];
    let tick=0;
    for(const [site,[channel,effects,rate,g]] of c.groups[row].entries()) {
      if(g.tick!==tick) {emit("TICK");tick=g.tick;}
      const wires=g.target==null?[g.q]:[g.q,g.target];
      if(g.op!=="I" && g.op!=="M") emit(g.op,...wires);
      if(rate>0) {
        const name=effects.length===1?"X_ERROR":effects.length===3?"DEPOLARIZE1":"DEPOLARIZE2";
        emit(name+"("+rate+")",...wires);
        locations.set(lines.length,{row,site,channel,wires});
        siteLines[row][site]=lines.length;
      }
      if(g.op==="M") {
        emit("M",g.q);
        emit("DETECTOR","rec[-1]");
        readings++;
      }
    }
    emit("TICK");
    sweepLines.push({row,first_line:start,last_line:lines.length});
  }
  decode.forEach(ideal);
  wires.forEach(q=>emit("M",q));
  const rec=j=>"rec["+(j-wires.length)+"]";
  pivots.forEach(q=>emit("DETECTOR",rec(q)));
  free.forEach((q,i)=>{
    emit("OBSERVABLE_INCLUDE("+(2*i)+")",rec(q));
    emit("OBSERVABLE_INCLUDE("+(2*i+1)+")",rec(p.n+i));
  });
  const stim=lines.join("\n")+"\n";
  const file={axis:"Bell",stim,stim_sha256:await fingerprint(stim),
    detectors:readings+pivots.length,observables:2*p.k};
  return {file,locations,refs,readings,sweepLines,siteLines};
}

export async function adaptiveExperiment(p,plan,input,hw) {
  checkSweeps(p,plan);
  const noise=validateRates(input);
  const {code:c,table,audit}=buildFlagDecoder(p,plan,noise);
  const probe=await silentProbe(p,c,hw);
  const meta={protocol:"flag-bridge",input:"ideal_encoded",exit:"ideal_recovery",
    trigger:"first_nonzero_syndrome_or_flag",decoder:"first_flags_second_syndrome_lut",
    order:c.order,first_readouts:probe.readings,exit_checks:p.pcm.length,
    reference_wires:probe.refs,locations_per_sweep:probe.locations.size,
    sweep_template:probe.sweepLines,audit};
  const exp={p,c,noise,table,exit:idealExit(c),...probe,meta};
  if(replayAdaptive(exp,[]).logical_failure) throw Error("Invalid fault-free cycle.");
  return exp;
}

// Replay only physically visited groups. Fault positions are zero-based
// within each PCM row. Sweeps are numbered 1 and 2 for display.
export function replayAdaptive(exp,faults) {
  const {c,p,table,exit}=exp;
  const effects=c.groups.map(()=>[0n,0n]), used=new Set(), details=[];
  for(const {sweep,row,site,pauli} of faults) {
    const loc=c.groups[row]?.[site];
    if(!Number.isInteger(row) || !Number.isInteger(site) || !loc || loc[2]<=0 ||
        ![1,2].includes(sweep) || used.has([sweep,row,site].join()))
      throw Error("Invalid or repeated adaptive fault location.");
    const [channel,choices,,g]=loc;
    const j=choices.findIndex((_,k)=>alternative(choices.length,k)===pauli);
    if(j<0) throw Error("Unsupported fault at this adaptive location.");
    used.add([sweep,row,site].join());
    effects[row][sweep-1]^=choices[j];
    details.push({sweep,row,site,layer:g.tick+1,template_line:exp.siteLines[row][site],channel,gate:g.op,
      qubits:g.target==null?[g.q]:[g.q,g.target],pauli});
  }
  let data=0n,address=0n,trigger=null;
  const trace=[];
  function group(row,sweep) {
    const f=effects[row][sweep-1];
    const mark=(f>>c.shift)^BigInt(parity(data&c.checks[row]));
    data^=f&c.mask;
    const width=p.routes[row].sites.length+p.routes[row].flags.length-1;
    trace.push({sweep,row,syndrome:Number(mark&1n),
      flags:width?(mark>>1n).toString(2).padStart(width,"0"):""});
    return mark;
  }
  for(const i of c.order) {
    const mark=group(i,1);
    if(mark) {
      trigger=i;
      address=c.flagKey(i,mark>>1n);
      break;
    }
  }
  if(trigger!==null) {
    for(const i of c.order) if(group(i,2)&1n) address|=bit(i);
  }
  if(details.some(d=>!trace.some(g=>g.row===d.row && g.sweep===d.sweep)))
    throw Error("Fault on an unreachable adaptive branch.");
  const correction=trigger===null?0n:table.get(address)??0n;
  const residual=data^correction;
  const syndrome=c.syndrome(residual), recovery=exit[syndrome];
  const logical=residual^recovery;
  if(c.syndrome(logical)!==0) throw Error("Invalid ideal recovery.");
  return {faults:details,trace,trigger_row:trigger,
    lookup:trigger===null?"not_used":table.has(address)?"hit":"miss",
    lookup_key:trigger===null?null:address.toString(),data_error:word(data,p.n),
    correction:word(correction,p.n),exit_syndrome:syndrome,ideal_recovery:word(recovery,p.n),
    residual:word(logical,p.n),logical_failure:c.reduce(logical)!==0n};
}

export async function silentDistance(exp,options) {
  const result=await circuitDistance(exp.file,options);
  result.method="adaptive_no_trigger_bell";
  if(result.input_faults!==exp.meta.audit.cases) throw Error("Adaptive noise and CC fault counts disagree.");
  if(result.upper_bound!=null) {
    const faults=result.locations.map(loc=>{
      const site=exp.locations.get(loc.solver_line);
      if(!site || site.wires.join()!==loc.qubits.join()) throw Error("Unmapped adaptive CC fault.");
      return {sweep:1,row:site.row,site:site.site,pauli:loc.pauli};
    });
    const w=replayAdaptive(exp,faults);
    if(w.trigger_row!==null || w.exit_syndrome!==0 || !w.logical_failure || faults.length!==result.upper_bound)
      throw Error("The CC witness failed adaptive replay.");
    result.witness=w;
  }
  return result;
}

// Search the *actual* branching decoder in order of physical fault weight.
// At each stop point two paths with the same Pauli modulo stabilizers and
// the same decoder record have identical continuations. Keep the cheaper
// representative. All locations in the continuation are fresh, including
// those reusing a physical site on the next sweep.
export function decoderFailure(exp,silent,{limitMs=600000,progress}={}) {
  if(!Number.isFinite(limitMs) || limitMs<0 || limitMs>600000)
    throw Error("Invalid decoder search time budget.");
  const start=performance.now(), {c,table,exit}=exp;
  const stop=Symbol(), resource=Symbol();
  let last=start, operations=0, lower=1, upper=null, witness=null;
  const info=()=>({lower_bound:lower,upper_bound:upper,transitions:operations});
  function result(status,extra={}) {
    return {kind:"decoder_failure",method:"adaptive_lut",status,...info(),
      ...(witness?{witness}:{}),elapsed_ms:performance.now()-start,...extra};
  }
  function checkTime() {
    const now=performance.now();
    if(now-start>=limitMs) throw stop;
    if(now-last>300) { progress?.(info()); last=now; }
  }
  function check() { if((++operations&1023)===0) checkTime(); }
  function remember(faults) {
    const w=replayAdaptive(exp,faults);
    if(!w.logical_failure || faults.length<lower) throw Error("Inconsistent decoder witness.");
    witness=w; upper=w.faults.length;
  }
  // A verified silent logical fault also defeats this decoder. It provides
  // an upper bound even when CC has not yet certified the circuit distance.
  if(silent?.witness) remember(silent.witness.faults);
  const zero=()=>new Map([[0n,[]]]);
  let retained=0;
  function keep(map,bits,path) {
    const old=map.get(bits);
    if(old && old.length<=path.length) return;
    // Limit retained states on small devices. Never declare a proof when
    // the frontier is truncated by time or memory.
    if(!old && ++retained>200000) throw resource;
    map.set(bits,path);
  }
  try {
    for(;;) {
      checkTime();
      if(upper===lower) return result("exact",{weight:lower});
      progress?.(info());
      let cut=false;
      retained=0;
      // Fold one location at a time. Its Pauli alternatives are mutually
      // exclusive. A two-qubit fault costs one even when both Paulis act.
      const patterns=c.groups.map((group,row)=>{
        const possible=zero();
        for(const [site,[,choices,rate]] of group.entries()) {
          if(!rate) continue;
          check();
          const before=[...possible];
          for(const [bits,path] of before) {
            if(path.length===lower) {cut=true;continue;}
            for(const [j,f] of choices.entries()) {
              check();
              const effect=c.reduce(f&c.mask)|(f&~c.mask);
              if(!effect) continue;
              const next=bits^effect;
              if(possible.get(next)?.length<=path.length+1) continue;
              keep(possible,next,[...path,{row,site,pauli:alternative(choices.length,j)}]);
            }
          }
        }
        return [...possible].sort((a,b)=>a[1].length-b[1].length);
      });
      // Keep no-trigger and triggered paths separate even when a syndrome
      // without a flag has the same (zero) flag key as no trigger.
      let first=zero(),second=new Map();
      function advance(input,row,sweep) {
        const next=new Map();
        for(const [state,path] of input) {
          const data=state&c.mask, key=state>>c.shift;
          const incoming=BigInt(parity(data&c.checks[row]));
          for(const [effect,extra] of patterns[row]) {
            check();
            const cost=path.length+extra.length;
            if(cost>lower) {cut=true;break;}
            const mark=incoming^(effect>>c.shift);
            let address=key, dest=next;
            if(sweep===1 && mark) {
              address=c.flagKey(row,mark>>1n);
              dest=second;
            } else if(sweep===2 && (mark&1n)) address|=bit(row);
            const pending=(data^(effect&c.mask))|(address<<c.shift);
            if(dest.get(pending)?.length<=cost) continue;
            keep(dest,pending,extra.length?[...path,...extra.map(f=>({...f,sweep}))]:path);
          }
        }
        retained-=input.size;
        return next;
      }
      for(const row of c.order) first=advance(first,row,1);
      for(const row of c.order) second=advance(second,row,2);
      for(const paths of [second,first]) {
        for(const [state,path] of paths) {
          check();
          const correction=paths===first?0n:table.get(state>>c.shift)??0n;
          const residual=(state&c.mask)^correction;
          if(c.reduce(residual^exit[c.syndrome(residual)])) {
            remember(path);
            checkTime();
            return result("exact",{weight:upper});
          }
        }
      }
      checkTime();
      if(!cut) {
        if(upper!=null) throw Error("Decoder search lost its known witness.");
        return result("no_logical_fault");
      }
      lower++;
    }
  } catch(e) {
    if(e===stop) return result("bounded",{timed_out:true});
    if(e===resource) return result("bounded",{resource_limited:true});
    throw e;
  }
}

export async function adaptiveDistances(exp,options={}) {
  const {meta,noise,file}=exp;
  const out={adaptive:meta,noise,preparation:"ideal",circuits:[]};
  if(!meta.locations_per_sweep) {
    out.skipped="No positive noise locations. Neither adaptive metric was evaluated.";
    return out;
  }
  const progress=metric=>data=>options.progress?.({...data,metric});
  const circuit=await silentDistance(exp,{...options,progress:progress("circuit")});
  out.circuits.push(circuit);
  progress("circuit")(circuit);
  out.decoder_failure=decoderFailure(exp,circuit,{...options,progress:progress("decoder_failure")});
  out.decoder_failure.stim_sha256=file.stim_sha256;
  return out;
}

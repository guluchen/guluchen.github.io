import {pLimits, physicalRates} from "./noise.js?v=device1";
import {errorInterval, intervalText, scientific, shiftDecade} from "./probability.js?v=curve1";

// Compare the end-of-protocol result to one physical gate. Use each
// memory's own interval, including its accepted-shot denominator. Never
// promote a zero count, missing data or a failed audit to a passing result.
export function compareGate(runs,rate) {
  if(!(rate>0) || !runs.length ||
     runs.some(r=>r.rate==null || !r.interval || (r.scored??r.postselection?.accepted??r.shots)===0 ||
       r.audit?.passed===false || r.single_fault_audit_passed===false)) return null;
  if(runs.every(r=>r.interval[1]<rate)) return "below";
  if(runs.some(r=>r.interval[0]>=rate)) return "above";
  return "uncertain";
}

export function gateLabel(model) {
  return "1Q gate"+(model==="si1000"?" (p/10)":model==="sd6"?" (p)":"");
}

export function gateSummary(runs,noise) {
  const rate=noise.single_qubit;
  if(!(rate>0)) return "";
  const comparison=compareGate(runs,rate);
  const label=gateLabel(noise.model)+" = "+scientific(rate,8);
  if(!comparison) return label+" · Comparison unavailable";
  const message={
    below:runs.length===2?"Both 95% intervals are below the gate rate":"95% interval below the gate rate",
    above:runs.length===2 && runs.every(r=>r.interval[0]>=rate)?"Both 95% intervals are at or above the gate rate":
      runs.length===2?"One 95% interval is at or above the gate rate":"95% interval at or above the gate rate",
    uncertain:"Inconclusive at this shot count"
  };
  return label+" · "+message[comparison];
}

export function intervalLabel(run) {
  return "95% CI  "+intervalText(run)+(run.rate===0 && run.interval?" (upper limit)":"");
}

// Three points use whole decades. Denser grids also sample 3 times each
// decade. Slide the window at model limits without changing the chosen p.
export function sweepValues({model,p},count) {
  if(!Object.hasOwn(pLimits,model)) throw Error("A p sweep requires SD6 or SI1000.");
  if(!Number.isFinite(p) || p<=0 || p>pLimits[model]) throw Error("Choose a positive p within the model limits.");
  if(count==="near") {
    // Constant steps of 1% of the selected p. Retain the original number
    // exactly so it always reuses the anchor's report and cache entry.
    const grid=[p];
    for(let i=1;i<=4;i++) {
      const v=Number((p*(100+i)/100).toPrecision(15));
      if(v>pLimits[model]) break;
      grid.push(v);
    }
    for(let i=1;grid.length<9;i++) grid.unshift(Number((p*(100-i)/100).toPrecision(15)));
    if(grid.some((v,i)=>!(v>0) || (i && v<=grid[i-1]))) {
      throw Error("Choose a larger p for distinct 1% steps.");
    }
    return grid;
  }
  if(![3,5,9].includes(count)) throw Error("Choose 3, 5 or 9 points.");
  const values=new Set([p]);
  for(let i=-count;i<=count;i++) {
    const base=shiftDecade(p,i);
    for(const value of count===3?[base]:[base,Number((3*base).toPrecision(15))]) {
      if(value>0 && value<=pLimits[model]) values.add(value);
    }
  }
  const sorted=[...values].sort((a,b)=>a-b);
  const start=Math.max(0,Math.min(sorted.length-count,sorted.indexOf(p)-Math.floor(count/2)));
  return sorted.slice(start,start+count);
}

export function atProbability(settings,p) {
  return {...settings,noise:physicalRates(settings.noise.model,p)};
}

// Callers keep history local to one placement and extraction plan. A
// different preparation, decoder, shot budget or seed starts another curve.
export function matchingEstimates(history,settings) {
  const rows=new Map();
  if(!settings || !Object.hasOwn(pLimits,settings.noise.model)) return rows;
  for(const row of history) {
    const r=row.report;
    if(r.noise.model!==settings.noise.model || r.decoder!==settings.decoder ||
        r.shots!==settings.shots || r.seed!==settings.seed ||
        (!r.adaptive || r.boundary==="final_data_readout") && (r.preparation??"product")!==settings.preparation) continue;
    if(r.noise.p>0 && !rows.has(r.noise.p)) rows.set(r.noise.p,row);
  }
  return rows;
}

// Each row is one complete protocol at the given p. A retry after rejection
// is a new attempt. For a verified input only accepted trials enter LER.
export function curveData(rows,memories,plan) {
  if(!rows.size) return null;
  const first=rows.values().next().value.report;
  const adaptive=!!first.adaptive, legacy=adaptive && first.boundary!=="final_data_readout";
  const points=[...rows].sort(([a],[b])=>a-b).map(([p,{report}])=>({
    p,runs:report.runs.map((r,i)=>({
      name:legacy?"Adaptive Flag-Bridge":memories[i].name,
      series:legacy?"adaptive":memories[i].pauli,
      seed:r.seed,failures:r.failures,scored:r.postselection?.accepted??r.shots,
      ...(adaptive?{triggered:r.triggered,single_fault_audit_passed:r.audit?.passed}:{}),
      rate:r.rate,interval:errorInterval(r),
    })),
  }));
  return {schema:"EasyQECC-ler-curve-v1",model:first.noise.model,decoder:first.decoder,
    protocol:plan?.id,scoring:"end_of_protocol",boundary:legacy?"ideal_recovery":"final_data_readout",
    preparation:legacy?"ideal":first.preparation??"product",adaptive,
    shots:first.shots,seed:first.seed,points};
}

export function curveCSV(curve) {
  const {model,decoder,preparation,shots,seed,points}=curve;
  const rows=["protocol,scoring,boundary,model,preparation,decoder,base_seed,series_seed,p,series,attempts,scored,failures,ler,ci95_low,ci95_high,triggered_trials,single_fault_audit_passed"];
  for(const {p,runs} of points) for(const run of runs) {
    rows.push([curve.protocol,curve.scoring,curve.boundary,model,preparation,decoder,seed,run.seed,p,run.series,shots,run.scored,
      run.failures,run.rate,run.interval?.[0],run.interval?.[1],run.triggered,run.single_fault_audit_passed].join(","));
  }
  return rows.join("\r\n")+"\r\n";
}

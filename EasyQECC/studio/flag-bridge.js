// Port of scripts/frontier_flag_bridge.py, Lao & Almudever, Appendix A.
// Neither the residual data error nor the second flag string is given to
// the physical decoder. The original ideal score remains a separate option.
import { bit, high, parity, pauliWord } from "./readout.js";
import { acceptance, checkShots, random, wilson } from "./decode.js?v=wide1";
import { noiseLayers, timingStats, waits } from "./noise.js?v=device1";
import { gateRate, readoutRate } from "./device-noise.js?v=device1";

export function flagEligibility(p) {
  const m = p.pcm.length;
  if (p.d !== 3) return "Requires a distance-three code.";
  if (p.routes.some(r => r.kind === "tangled")) return "Requires only tree or direct measurements.";
  if (!p.routes.some(r => r.kind === "bridge" || r.flags.length)) return "Requires a measured bridge or flag.";
  if (m > 16 || m !== p.rank) return "The adaptive lookup tables support up to 16 independent checks.";
  const helpers = Math.max(...p.routes.map(r => r.sites.length+r.flags.length));
  if (2*p.n+helpers > 64 || (m+1).toString(2).length+helpers-1+m > 63) return "Observation exceeds the packed lookup table.";
  return null;
}

export function flagOrder(p) {
  const order=p.pcm.map((_,i)=>i);
  if (p.css) order.sort((i,j)=>Number(p.pcm[i].includes("X"))-Number(p.pcm[j].includes("X")));
  return order;
}

function single(x,z) { return [x,z,x^z]; }

// Reverse propagate one measured group. Each effect is the residual Pauli
// on data followed by a root flip and the bridge/flag flips in route order.
function sites(p,row,source,noise,stats) {
  const layers=[...noiseLayers(source,noise)];
  const route=p.routes[row], out=route.sites.concat(route.flags);
  const x=[],z=[],live=new Set(p.data),sites=[];
  p.data.forEach((q,j) => { x[q]=bit(2*j); z[q]=bit(2*j+1); });
  const waiting=layers.map(layer=>{
    for(const {op,q} of layer) {
      if(op==="R") live.add(q);
      if(op==="M") live.delete(q);
    }
    return waits(layer,live,noise,stats);
  });
  for(let i=layers.length-1;i>=0;i--) {
    // The forward order is the exact sampler order. Keep location metadata
    // next to its Pauli response so the distance probe uses the same channels.
    for(const {q,key,rate,op} of waiting[i]) {
      const pauli=op?.[0];
      const effects=pauli ? [pauli==="X"?x[q]:pauli==="Y"?x[q]^z[q]:z[q]] : single(x[q],z[q]);
      sites.push([key,effects,rate,{tick:i,op:"I",q,...(pauli?{pauli}:{})}]);
    }
    for(const g of [...layers[i]].reverse()) {
      const {op,q,target:t}=g;
      const loc={tick:i,op,q,target:t};
      if(op==="M") {
        const index=out.indexOf(q);
        if(index<0) throw Error("Unexpected flag readout.");
        x[q]=bit(2*p.n+index); z[q]=0n;
        sites.push(["measurement",[x[q]],readoutRate(noise,q),loc]);
      } else if(op==="R") {
        sites.push(["reset",[x[q]],noise.reset,loc]);
        x[q]=z[q]=0n;
      } else if(op==="CX" || op==="CZ") {
        const a=[0n,...single(x[q],z[q])], b=[0n,...single(x[t],z[t])];
        sites.push(["two_qubit",a.flatMap(u=>b.map(v=>u^v)).slice(1),gateRate(noise,op,q,t,layers[i],stats),loc]);
        if(op==="CX") { x[q]^=x[t]; z[t]^=z[q]; }
        else { x[q]^=z[t]; x[t]^=z[q]; }
      } else {
        sites.push(["single_qubit",single(x[q],z[q]),gateRate(noise,op,q,t,layers[i],stats),loc]);
        if(op==="H") [x[q],z[q]]=[z[q],x[q]];
        else if(op==="S" || op==="S_DAG") x[q]^=z[q];
        else throw Error("Unknown adaptive gate.");
      }
    }
  }
  p.data.forEach((v,q)=>{
    const a=p.pcm[row][q], s=bit(2*p.n);
    if (x[v] !== (bit(2*q) | ("ZY".includes(a) ? s : 0n)) ||
        z[v] !== (bit(2*q+1) | ("XY".includes(a) ? s : 0n))) throw Error("Inconsistent Pauli transfer on a flag group.");
  });
  return sites.reverse();
}

function adaptiveModel(p,layers,noise) {
  const why=flagEligibility(p);
  if(why) throw Error(why);
  const m=p.pcm.length;
  const stable=[], singles=[], checks=[];
  function reduce(x) {
    for(let j=stable.length-1;j>=0;j--) if(stable[j] && (x&bit(j))) x^=stable[j];
    return x;
  }
  for(const row of p.pcm) {
    const value=reduce(pauliWord(row));
    if(!value) throw Error("Dependent flag-bridge checks.");
    stable[high(value)]=value;
    checks.push(pauliWord(row.replace(/[XZ]/g,c=>c==="X"?"Z":"X")));
  }
  for(let q=0;q<p.n;q++) singles.push(...single(bit(2*q),bit(2*q+1)));
  const syndrome=data=>checks.reduce((s,h,i)=>s|(parity(h&data)<<i),0);
  const order=flagOrder(p);
  const width=BigInt(Math.max(...p.routes.map(r=>r.sites.length+r.flags.length-1)));
  const flagKey=(i,f)=>f ? (BigInt(i+1)<<width | f)<<BigInt(m) : 0n;
  const groups=p.pcm.map(()=>[]);
  for(const layer of layers) groups[layer[0].row].push(layer);
  const timing=groups.map(()=>timingStats(noise));
  return {m,order,reduce,syndrome,flagKey,checks,singles,timing,mask:bit(2*p.n)-1n,shift:BigInt(2*p.n),
    groups:groups.map((l,i)=>sites(p,i,l,noise,timing[i]))};
}

function lookup(c, noise) {
  const mass=new Map(), singles=new Set([0n,...c.singles.map(c.reduce)]);
  function add(i,flags,error,weight) {
    const key=c.flagKey(i,flags)|BigInt(c.syndrome(error));
    const cls=c.reduce(error);
    if(!mass.has(key)) mass.set(key,new Map());
    const hist=mass.get(key);
    if(!hist.has(cls)) hist.set(cls,{cls,error,w:0});
    hist.get(cls).w+=weight;
    return {key,cls};
  }
  add(0,0n,0n,0);
  for(const e of c.singles) add(0,0n,e,0);
  const cases=[], table=new Map();
  let later=(1<<c.m)-1;
  for(const i of c.order) {
    later^=1<<i;
    for(const [k,effects,p=noise[k]] of c.groups[i]) {
      if(!p) continue;
      for(const f of effects) {
        const error=f&c.mask, mark=f>>c.shift;
        const {key,cls}=add(i,mark>>1n,error,p/(1-p)/effects.length);
        cases.push({key,cls,triggered:!!(mark || (c.syndrome(error)&later))});
      }
    }
  }
  let ambiguous=0, missed=0, wrong=0;
  for(const [key,hist] of mass) {
    if(hist.size>1) ambiguous++;
    let best;
    for(const v of hist.values()) if (!best || v.w>best.w || v.w===best.w && v.cls<best.cls) best=v;
    table.set(key,best.error);
  }
  for(const {key,cls,triggered} of cases) {
    if(!triggered && !singles.has(cls)) missed++;
    if(triggered && c.reduce(table.get(key))!==cls) wrong++;
  }
  const input=c.singles.filter(e=>c.reduce(e^table.get(BigInt(c.syndrome(e))))!==0n).length;
  return { table, audit:{cases:cases.length,ambiguous,missed,wrong,input,
    passed:!!cases.length && !ambiguous && !missed && !wrong && !input} };
}

export function buildFlagDecoder(p,plan,noise) {
  const code=adaptiveModel(p,plan.rounds[0],noise);
  return { code, ...lookup(code,noise) };
}

// Breadth-first minimum-weight exit for scoring only.
export function idealExit(c) {
  const table=Array(1<<c.m), queue=[0], moves=c.singles.map(e=>[c.syndrome(e),e]);
  table[0]=0n;
  for(let j=0;j<queue.length && queue.length<table.length;j++) {
    const s=queue[j];
    for(const [d,e] of moves) if(table[s^d]===undefined) {
      table[s^d]=table[s]^e; queue.push(s^d);
    }
  }
  if(queue.length!==table.length) throw Error("Unreachable syndrome in exit table.");
  return table;
}

export function runFlagCycle(p,plan,{shots,seed,noise,io},progress) {
  checkShots(shots);
  if(plan.exit==="final_data_readout" && !io) throw Error("Missing input and data readout.");
  const { code:c, table, audit }=buildFlagDecoder(p,plan,noise);
  const exit=io?null:idealExit(c), rng=random(seed);
  let accepted=0;
  let failures=0, triggered=0, misses=0, flags=0, visits=0;
  const use=Array(c.m).fill(0);
  function sample(sites,count) {
    const mask=Array(count).fill(0n);
    for(const [name,effects,rate=noise[name]] of sites) {
      if(!rate) continue;
      const log=Math.log1p(-rate);
      for(let j=-1; ; ) {
        j+=1+Math.floor(Math.log1p(-rng())/log);
        if(j>=count) break;
        mask[j]^=effects.length===1 ? effects[0] : effects[Math.floor(rng()*effects.length)];
      }
    }
    return mask;
  }
  function sampleGroup(i,count) {
    use[i]+=count;
    return sample(c.groups[i],count);
  }
  for(let first=0;first<shots;first+=4096) {
    const attempts=Math.min(4096,shots-first);
    // Test the whole recorded verifier string. Correlated preparation
    // faults survive on accepted shots, including cancellation of flags.
    const data=io?sample(io.entry,attempts).filter(e=>!(e>>c.shift)):Array(attempts).fill(0n);
    const size=data.length, address=Array(size).fill(0n);
    accepted+=size;
    const again=[];
    let active=Array.from({length:size},(_,j)=>j);
    for(const i of c.order) {
      visits+=active.length;
      const faults=sampleGroup(i,active.length), rest=[];
      active.forEach((j,t)=>{
        const result=(faults[t]>>c.shift)^BigInt(parity(data[j]&c.checks[i]));
        data[j]^=faults[t]&c.mask;
        if(!result) rest.push(j);
        else {
          if(result>>1n) flags++;
          address[j]=c.flagKey(i,result>>1n);
          again.push(j);
        }
      });
      active=rest;
    }
    triggered+=again.length; visits+=c.m*again.length;
    for(const i of c.order) {
      const faults=sampleGroup(i,again.length);
      again.forEach((j,t)=>{
        const value=(faults[t]>>c.shift)^BigInt(parity(data[j]&c.checks[i]));
        if(value&1n) address[j]|=bit(i);
        data[j]^=faults[t]&c.mask;
      });
    }
    for(const j of again) {
      const correction=table.get(address[j]);
      if(correction==null) misses++;
      data[j]^=correction ?? 0n;
    }
    if(io) {
      const flips=sample(io.final,size);
      for(let j=0;j<size;j++) {
        const residual=data[j]^flips[j];
        if(residual && io.terminal.failure(residual)) failures++;
      }
    } else for(const e of data) if(e && c.reduce(e^exit[c.syndrome(e)])) failures++;
    progress?.(0,first+attempts);
  }
  // The realized cycle duration includes only visited groups, including
  // conditional second sweeps. No clean-up gates are charged to the ideal exit.
  const timing=timingStats(noise);
  for (const k of Object.keys(timing)) timing[k]=c.timing.reduce((s,g,i)=>s+g[k]*use[i],0)/shots;
  if(io) for(const k of Object.keys(timing))
    timing[k]+=io.input.timing[k]+io.output.timing[k]*accepted/shots;
  return {audit,triggered,misses,flags,groups:accepted?visits/accepted:null,shots,seed,failures,
    rate:accepted?failures/accepted:null,interval:wilson(failures,accepted),...(noise.model ? {timing} : {}),
    ...(io?{axes:io.axes,terminal_checks:io.terminal.checks,extraction_attempts:accepted,
      ...(io.input.encoding?{encoding:io.input.encoding}:{}),
      ...(io.input.count?{postselection:acceptance(shots,accepted)}:{})}:{})};
}

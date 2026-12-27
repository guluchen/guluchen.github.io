import {bit,indices,parity} from "./readout.js?v=verify1";

// Names are for the two logical memory experiments. The wire bases, raw
// Stim observable indices, verifier checks, seeds and exported A/B files
// keep their original conventions. This transform only labels the readouts.
export function pairMemories(encoders) {
  const memories=encoders.map(({axis,axes,logicals})=>({
    axis,axes,raw:logicals,
    observables:logicals.map((word,i)=>({word,terms:[i]})),
  }));
  const k=memories[0].raw.length;
  if(!k || k!==memories[1].raw.length) throw Error("Missing logical readouts.");
  // Respect pure X/Z representatives when present. Otherwise the placement
  // supplies no preferred frame, so choose the first logical basis as X.
  const reverse=memories[0].raw.every(w=>/^[IZ]+$/.test(w)) ||
    memories[1].raw.every(w=>/^[IX]+$/.test(w));
  const [x,z]=reverse?[memories[1],memories[0]]:memories;
  x.pauli="X"; x.name="X memory";
  z.pauli="Z"; z.name="Z memory";

  // Each row stores which X_i anticommute with one raw Z measurement.
  // Reduce to the identity while tracking the corresponding XORs of the
  // raw readout bits. Within each product basis, factors on a shared wire
  // are identical and cancel with a positive sign.
  const support=w=>[...w].reduce((v,p,j)=>p==="I"?v:v|bit(j),0n);
  const different=[...x.axes].reduce((v,p,j)=>p===z.axes[j]?v:v|bit(j),0n);
  const xs=x.raw.map(support), zs=z.raw.map(support);
  const rows=zs.map((v,j)=>({
    hits:xs.reduce((m,u,i)=>parity(u & v & different)?m|bit(i):m,0n),
    sources:bit(j),
  }));
  for(let i=0;i<k;i++) {
    const mask=bit(i), pivot=rows.findIndex((r,j)=>j>=i && (r.hits & mask));
    if(pivot<0) throw Error("The logical readouts are not complementary.");
    [rows[i],rows[pivot]]=[rows[pivot],rows[i]];
    for(const row of rows) if(row!==rows[i] && (row.hits & mask)) {
      row.hits^=rows[i].hits;
      row.sources^=rows[i].sources;
    }
  }
  z.observables=rows.map(row=>{
    const terms=indices(row.sources);
    const v=terms.reduce((u,j)=>u^zs[j],0n);
    return {terms,word:[...z.axes].map((p,j)=>v & bit(j)?p:"I").join("")};
  });
  return memories;
}

export function flippedLogicals(memory,rawFlips) {
  const flipped=new Set(rawFlips);
  return memory.observables.flatMap(({terms},i)=>
    terms.reduce((odd,j)=>odd!==flipped.has(j),false)?[i+1]:[]);
}

export function targetState({pauli,observables}) {
  const n=observables.length;
  const value=pauli==="X"?"+":"0";
  return n<=4?"|"+value.repeat(n)+"⟩L":"|"+value+"⟩L on all "+n+" logical qubits";
}

// Conjugate a set of output Pauli signs back through one Clifford.
// x[q] and z[q] are bit vectors flipped by X_q and Z_q, respectively.
// Fixed Pauli signs affect the reference state but not fault propagation.
export function reverseClifford(op,q,t,x,z) {
  switch(op) {
    case "X": break;
    case "H": [x[q],z[q]]=[z[q],x[q]]; break;
    case "S": case "S_DAG": x[q]^=z[q]; break;
    case "H_YZ": z[q]^=x[q]; break;
    case "CX": x[q]^=x[t]; z[t]^=z[q]; break;
    case "CZ": x[q]^=z[t]; x[t]^=z[q]; break;
    case "CY": x[q]^=x[t]^z[t]; x[t]^=z[q]; z[t]^=z[q]; break;
    default: throw Error("Unsupported operation "+op);
  }
}

// Look for a single encoder fault and a single data error at the boundary
// with identical check signs but different logical values. The signs here
// are virtual probes for choosing verification words. They never enter
// Stim, the acceptance decision or the decoder's measurement record.
export function inputConflicts(p,axes,logicals,layers) {
  const x=[],z=[];
  const m=p.pcm.length, syndrome=(1n<<BigInt(m))-1n;
  const bits=logicals.map((_,i)=>1n<<BigInt(m+i));
  const early=bits.map(()=>new Set()), late=bits.map(()=>new Set([0n]));
  for(const [i,q] of p.data.entries()) {
    x[q]=z[q]=0n;
    function include(a,bit) {
      if(a==="Z" || a==="Y") x[q]|=bit;
      if(a==="X" || a==="Y") z[q]|=bit;
    }
    p.pcm.forEach((r,j)=>include(r[i],1n<<BigInt(j)));
    logicals.forEach((w,j)=>{if(w&(1n<<BigInt(i)))include(axes[i],bits[j]);});
    for(const [j,b] of bits.entries()) for(const e of [x[q],z[q],x[q]^z[q]])
      late[j].add(e&(b|syndrome));
  }
  function fault(v) {
    if(!v) return;
    for(const [i,b] of bits.entries()) {
      const e=v&(syndrome|b);
      if(late[i].has(e^b)) early[i].add(e);
    }
  }
  // Include every nonidentity Pauli at a gate output. An idle fault has
  // the same response as one immediately after the last operation there.
  // Check structure is thus independent of the chosen error probabilities.
  for(let i=layers.length-1;i>=0;i--) for(const {op,q,target:t} of layers[i]){
    x[q]??=0n;z[q]??=0n;
    if(t!=null) {x[t]??=0n;z[t]??=0n;}
    if(op==="R") {fault(x[q]);x[q]=z[q]=0n;continue;}
    const a=[0n,x[q],z[q],x[q]^z[q]];
    const b=t==null?[0n]:[0n,x[t],z[t],x[t]^z[t]];
    for(const u of a) for(const v of b) fault(u^v);
    reverseClifford(op,q,t,x,z);
  }
  return early.map(s=>[...s]);
}

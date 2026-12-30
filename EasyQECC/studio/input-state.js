import { bit } from "./readout.js";
import { reverseClifford } from "./input-checks.js";

// Propagate signed output Paulis back through the noiseless preparation.
// Each BigInt bit tracks one observable. A random measurement branch is
// summed over, including its contributions to later Pauli frame updates.
// This tests the actual gates, independently of the fault probabilities.
export function noiselessInput({pcm,data},axes,logicals,ops) {
  const x=[], z=[], records=new Map();
  let minus=0n, random=0n;
  for(const [i,q] of data.entries()) {
    x[q]=z[q]=0n;
    function include(axis,b) {
      if(axis==="X" || axis==="Y") x[q]|=b;
      if(axis==="Z" || axis==="Y") z[q]|=b;
    }
    pcm.forEach((word,j)=>include(word[i],bit(j)));
    logicals.forEach((mask,j)=>{if(mask&bit(i)) include(axes[i],bit(pcm.length+j));});
  }
  function gate(op,q,t) {
    // U† P U. Controlled Y and Z are target-basis changes around CX.
    switch(op) {
      case "CZ": gate("H",t); gate("CX",q,t); gate("H",t); return;
      case "CY": gate("S",t); gate("CX",q,t); gate("S_DAG",t); return;
      case "CX": minus^=x[q]&z[t]&~(z[q]^x[t]); break;
      case "X": minus^=z[q]; break;
      case "H": case "S_DAG": minus^=x[q]&z[q]; break;
      case "S": case "H_YZ": minus^=x[q]&~z[q]; break;
      default: throw Error("Unsupported input gate "+op);
    }
    // reverseClifford takes sensitivities to X and Z faults, in that order.
    reverseClifford(op,q,t,z,x);
  }
  for(let i=ops.length-1;i>=0;i--) {
    const {op,q,t,axis="Z",index,ids,whenEqual}=ops[i];
    x[q]??=0n; z[q]??=0n;
    if(t!=null) {x[t]??=0n; z[t]??=0n;}
    const anti=axis==="X"?z[q]:axis==="Z"?x[q]:x[q]^z[q];
    switch(op) {
      case "X_ERROR": case "Y_ERROR": case "Z_ERROR": case "DEPOLARIZE1": case "DEPOLARIZE2": break;
      case "FRAME":
        if(whenEqual) minus^=anti;
        for(const id of ids) records.set(id,(records.get(id)??0n)^anti);
        break;
      case "M": {
        // An anticommuting Pauli averages to zero. A commuting one
        // acquires the measured Pauli for each pending outcome sign.
        random|=anti;
        const mask=records.get(index)??0n;
        if(axis!=="Z") x[q]^=mask;
        if(axis!=="X") z[q]^=mask;
        records.delete(index);
        break;
      }
      case "R":
        random|=anti;
        x[q]=z[q]=0n;
        break;
      default: gate(op,q,t);
    }
  }
  if(records.size || x.some(Boolean) || z.some(Boolean))
    throw Error("Input check depends on an unprepared wire or a missing measurement.");
  const value=j=>random&bit(j)?0:minus&bit(j)?-1:1;
  return {checks:pcm.map((_,j)=>value(j)),logicals:logicals.map((_,j)=>value(pcm.length+j))};
}

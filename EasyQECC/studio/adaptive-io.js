// Endpoints for the adaptive experiment. The only information shared with
// the decoder is the first flag pattern, the repeat syndrome (when present)
// and the compatible parities available in the final physical readout.
import { memory, propagateFaults } from "./memory.js?v=device1";
import { bit, indices, parity, readout } from "./readout.js";
import { routedInput } from "./verification.js?v=device1";

export const DATA_EXIT="final_data_readout", IDEAL_EXIT="ideal_recovery";

export function checkAdaptiveInput(preparation,exit=DATA_EXIT) {
  if(exit===IDEAL_EXIT) {
    if(preparation!=="ideal") throw Error("The legacy ideal recovery comparison requires ideal encoded input.");
  } else if(exit!==DATA_EXIT) throw Error("Unknown Flag-Bridge readout.");
  else if(!routedInput(preparation) && preparation!=="ideal")
    throw Error("Flag-Bridge requires a prepared logical state. Select hardware, verified or ideal encoding.");
}

// Use the same Clifford stream and correlated two-qubit fault locations
// as memory.js. Upper bits are the *recorded* verification parities.
// Lower bits are data X/Z errors. At readout a flipped bit is represented
// by a single Pauli anticommuting with the local measurement axis.
function boundarySites(p,exp,entry) {
  const x=[],z=[],sites=[];
  if(entry) p.data.forEach((q,j)=>{ x[q]=bit(2*j); z[q]=bit(2*j+1); });
  const rec=Array.from({length:exp.count},(_,j)=>
    entry?bit(2*p.n+j):bit(2*j+Number(exp.axes[j]==="X")));
  propagateFaults(exp.ops,rec,x,z,(g,choices,rate)=>{
    if(!rate) return;
    const {op,q,t:target,tick,channel}=g;
    sites.push([channel??"measurement",choices,rate,{op,q,target,tick,
      pauli:op==="Z_ERROR"?"Z":op==="Y_ERROR"?"Y":"X"}]);
  });
  return sites.reverse();
}

// Minimum number of flipped data measurements consistent with the terminal
// checks after the adaptive LUT update. An equal-weight tie is resolved in
// data-column order. No unmeasurable stabilizer or logical sign is used.
function terminalDecoder(p,axes) {
  const {products,logicals}=readout(p,axes);
  const sensitivities=Array.from(axes,(a,i)=>
    (a==="X"?0n:bit(2*i))|(a==="Z"?0n:bit(2*i+1)));
  const mask=word=>indices(word).reduce((v,j)=>v|sensitivities[j],0n);
  const checks=products.map(([,support])=>mask(support));
  const obs=logicals.map(mask);
  const syndrome=e=>checks.reduce((s,h,i)=>s|(parity(h&e)<<i),0);
  const moves=Array.from(axes,(a,i)=>bit(2*i+Number(a==="X")));
  const edges=moves.map(v=>[syndrome(v),v]);
  const corrections=Array(1<<checks.length), queue=[0];
  corrections[0]=0n;
  for(let j=0;j<queue.length && queue.length<corrections.length;j++) {
    const s=queue[j];
    for(const [d,v] of edges) if(corrections[s^d]===undefined) {
      corrections[s^d]=corrections[s]^v;
      queue.push(s^d);
    }
  }
  if(queue.length!==corrections.length) throw Error("Dependent terminal checks.");
  const failed=e=>obs.some(h=>parity(e&h));
  const failure=e=>failed(e^corrections[syndrome(e)]);
  const bits=e=>sensitivities.map(m=>parity(e&m)).join("");
  return {syndrome,corrections,failure,bits,checks:checks.length};
}

export function adaptiveIO(p,plan,noise,preparation,axes) {
  checkAdaptiveInput(preparation,DATA_EXIT);
  const input=memory(p,plan,axes,noise,preparation,{inputOnly:true});
  const output=memory(p,plan,axes,noise,preparation,{readoutOnly:true});
  if(input.count!==input.detectors.length ||
      input.detectors.some((d,i)=>d.kind!=="verification" || d.ids.length!==1 || d.ids[0]!==i))
    throw Error("Unexpected Flag-Bridge input record.");
  return {axes,preparation,input,output,entry:boundarySites(p,input,true),
    final:boundarySites(p,output,false),terminal:terminalDecoder(p,axes)};
}

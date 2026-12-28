// One cancellable worker runs the selected Rust backend and Z3.
// Every streamed solve has its own compiler and live Z3 expressions.
"use strict";
const asset=file=>new URL(file+self.location.search,self.location.href).href;
importScripts(asset("./solver.js"));
const ready = createQuantumSMT({
  locateFile: asset
});
ready.then(() => postMessage({type:"ready"})).catch(() => postMessage({type:"load-error"}));
const translator=()=>import('./unfold.js?v=ord1');

async function verify(engine,{stream,backend,sigma,id,ordering}){
  const {readProgram,applicationHeads}=await translator();
  const plan=readProgram(stream.program,stream.n);
  const {pre,post,basis,padding,applications:count,choices,selective,gate}=plan;
  const call=(method,...args)=>{
    const address=engine.ccall('qsmt_'+method,'number',args.map(()=>'string'),args);
    if(!address&&method==='push')return null;
    if(!address)throw Error('Missing solver response.');
    try{return JSON.parse(engine.UTF8ToString(address));}
    finally{engine._qsmt_free(address);}
  };
  const matrix=backend==='matrix';
  ordering=ordering==='fixed'?'fixed':'static';
  // A bounded lookahead for the shared graph. Only pair incidences are
  // hints. The unchanged stream below checks and executes every gate.
  let lookahead;
  if(!matrix&&ordering==='static'&&(basis?.total??padding?.total??0)<=16384&&count>1){
    lookahead='';
    let scanned=0;
    try{
      for(const head of applicationHeads(plan)){
        if(head.includes(','))lookahead+=head+'\n';
        if(++scanned===65536||lookahead.length>=131072)break;
      }
    }catch{lookahead=undefined;} // Report program errors on the normal path.
  }
  const begin=call('begin',JSON.stringify({pre,post,basis,padding,count,choices,selective,matrix,lookahead,ordering}),sigma);
  if(begin.status!=='READY')return begin;
  // A shared graph can grow sharply even after a cheap prefix. A short
  // batch then keeps the progress indicator and watchdog responsive.
  const maxBatchHeads=!matrix&&!basis&&!padding?32:Infinity;
  let batch='',batchHeads=0,last=0,batchSize=4096;
  try{
    const heads=choices?applicationHeads(plan):null;
    let left=count;
    for(let i=count+3*choices-1;i>=0;i--){
      let op;
      try{op=heads?heads.next().value:gate(i);}
      catch(error){return {status:'ERROR',field:'program',message:error.message};}
      if(op.length>1)left--;
      batch+=op+'\n';
      batchHeads++;
      if(batch.length<batchSize&&batchHeads<maxBatchHeads&&i>0)continue;
      const before=performance.now();
      const error=call('push',batch);
      if(error){
        if(error.completed!=null)error.declared=count;
        return error;
      }
      batch='';batchHeads=0;
      const now=performance.now();
      // Adapt progress granularity to costly gates without changing
      // the number or order of applications delivered to Rust.
      if(now-before>500)batchSize=Math.max(256,batchSize/2);
      else if(now-before<80)batchSize=Math.min(65536,batchSize*2);
      if(now-last>=150||i===0){
        last=now;
        postMessage({type:'progress',id,done:count-left,total:count,choices});
      }
    }
    return call('end');
  }finally{engine._qsmt_abort();}
}

onmessage = async ({data}) => {
  const {source,sigma,id,backend} = data;
  let engine;
  try { engine = await ready; } catch { return; }
  for (const [field,text] of Object.entries({source,sigma})) {
    const name=field==='source'?'C':'Σ';
    if (typeof text!=='string'||text.includes('\x00')) {
      postMessage({type:"done",id,result:{status:"ERROR",field,message:name+" must be text without null characters."},ms:0});
      return;
    }
    if (new TextEncoder().encode(text).byteLength > 16384) {
      postMessage({type:"done",id,result:{status:"LIMIT",field,message:name+" exceeds the 16 KiB input limit."},ms:0});
      return;
    }
  }
  postMessage({type:"started", id});
  const start = performance.now();
  try {
    if(data.stream&&(backend==='swta'||backend==='matrix')){
      const result=await verify(engine,data);
      postMessage({type:"done",id,result,ms:performance.now()-start});
      return;
    }
    const entry={swta:data.ordering==='fixed'?'qsmt_solve_fixed':'qsmt_solve',matrix:'qsmt_matrix',syntax:'qsmt_syntax',construction:'qsmt_construction'}[backend];
    if(!entry)throw Error("Unknown request.");
    const ptr=engine.ccall(entry,"number",["string","string"],[source,sigma]);
    if (!ptr) throw new Error("Missing result");
    let result;
    try { result = JSON.parse(engine.UTF8ToString(ptr)); }
    finally { engine._qsmt_free(ptr); }
    postMessage({type:"done",id,result,ms:performance.now()-start});
  } catch (error) {
    const detail=String(error?.message||error||"WebAssembly trap").slice(0,240);
    postMessage({type:"worker-error",id,detail});
  }
};

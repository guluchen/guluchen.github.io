// One cancellable worker runs the selected Rust backend and Z3.
// Every streamed solve has its own compiler and live Z3 expressions.
"use strict";
const asset=file=>new URL(file+self.location.search,self.location.href).href;
importScripts(asset("./solver.js"));
const ready = createQuantumSMT({
  locateFile: asset
});
ready.then(() => postMessage({type:"ready"})).catch(() => postMessage({type:"load-error"}));
const translator=()=>import('./unfold.js?v=tfim1');

async function verify(engine,{stream,backend,sigma,id}){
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
  if(backend!=='local'&&(pre===null||post===null)&&!basis&&!padding){
    return {status:'LIMIT',message:'This backend cannot expand an assertion with more than 4,096 indexed factors in this form. For a zero-input echo interval, use Local WFA.'};
  }
  const spec=backend==='local'
    ? {local:true,assertions:plan.rawAssertions,n:stream.n,count,choices,selective}
    : {pre,post,basis,padding,count,choices,selective,matrix};
  const begin=call('begin',JSON.stringify(spec),sigma);
  if(begin.status!=='READY')return begin;
  let batch='',last=0,batchSize=4096;
  try{
    const heads=choices?applicationHeads(plan):null;
    let left=count;
    for(let i=count+3*choices-1;i>=0;i--){
      let op;
      try{op=heads?heads.next().value:gate(i);}
      catch(error){return {status:'ERROR',field:'program',message:error.message};}
      if(op.length>1)left--;
      batch+=op+'\n';
      if(batch.length<batchSize&&i>0)continue;
      const before=performance.now();
      const error=call('push',batch);
      if(error)return error;
      batch='';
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
    if(backend==='local')globalThis.qsmtPathProgress=(done,total)=>postMessage({type:'progress',phase:'separator',id,done,total});
    return call('end');
  }finally{delete globalThis.qsmtPathProgress;engine._qsmt_abort();}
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
    if(data.stream&&(backend==='swta'||backend==='matrix'||backend==='local')){
      const result=await verify(engine,data);
      postMessage({type:"done",id,result,ms:performance.now()-start});
      return;
    }
    const entry={accuracy:'qsmt_accuracy',swta:'qsmt_solve',matrix:'qsmt_matrix',syntax:'qsmt_syntax',construction:'qsmt_construction'}[backend];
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

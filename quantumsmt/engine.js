// There is at most one outstanding call. A stopped worker cannot update
// either backend's result after an edit, a size change or a new request.
let worker,ready=false,seq=0,pending=null;
const budget = {matrix:10000,swta:20000,syntax:20000,construction:15000};
function drop(){
  worker?.terminate();
  worker=null;
  ready=false;
}
function finish(result,ms=null){
  if(!pending)return;
  const {resolve,timer,backend}=pending;
  clearTimeout(timer);
  pending=null;
  result.backend=backend;
  resolve({result,ms:['SAT','UNSAT'].includes(result.status)?ms:null});
}
export function cancel(){
  if(!pending)return;
  drop();
  finish({status:'CANCELLED'});
}
function timeout(){
  const {backend,incremental}=pending;
  drop();
  finish({status:'TIMEOUT',message:incremental?'SWTA / WFA reported no progress for 30 seconds. No conclusion was reached.':'The '+(backend==='matrix'?'Explicit':'WebAssembly')+
    ' computation stopped at the '+(budget[backend]/1000)+' second limit. No conclusion was reached.'});
}
function interrupted(detail){
  if(!pending){drop();return;}
  const call=pending;
  clearTimeout(call.timer);
  drop();
  if(call.start!=null)call.elapsed+=performance.now()-call.start;
  if(!call.incremental&&call.elapsed>=budget[call.backend])return timeout();
  if(!call.retry){
    call.retry=true;
    submit();
  }else{
    finish({status:'UNKNOWN',interrupted:true,message:'The WebAssembly worker could not finish after restarting. '+detail});
  }
}
function startWorker(){
  const instance=new Worker('./worker.js?v=ord1');
  worker=instance;
  instance.onerror=event=>{
    if(instance!==worker)return;
    event.preventDefault();
    interrupted(event.message||'The browser stopped the solver.');
  };
  instance.onmessage=({data:d})=>{
    if(instance!==worker)return;
    if(d.type==='ready'){ready=true;return;}
    if(d.type==='load-error')return interrupted('The browser could not load the WebAssembly module.');
    const call=pending;
    if(!call||d.id!==call.id)return;
    if(d.type==='worker-error')return interrupted(d.detail||'The runtime stopped.');
    if(d.type==='started'){
      clearTimeout(call.timer);
      call.start=performance.now();
      call.timer=setTimeout(timeout,call.incremental?30000:Math.max(0,budget[call.backend]-call.elapsed));
      call.notify(call.retry?'Restarting':'Solving');
    }
    if(d.type==='progress'){
      if(call.incremental){
        clearTimeout(call.timer);
        call.timer=setTimeout(timeout,30000);
      }
      call.notify('Solving',d);
      return;
    }
    if(d.type==='done'){
      if(!call.incremental&&d.ms+call.elapsed>budget[call.backend])return timeout();
      if(!call.retry&&d.result.status==='UNKNOWN'&&/^Z3 could not (evaluate|decide)/.test(d.result.message||'')){
        return interrupted(d.result.message);
      }
      finish(d.result,d.ms+call.elapsed);
    }
  };
}
function submit(){
  const call=pending;
  call.start=null;
  call.id=++seq;
  call.notify(call.retry?'Restarting':ready?'Solving':'Loading');
  try{
    if(!worker)startWorker();
    call.timer=setTimeout(()=>interrupted('The solver did not start in time.'),90000);
    worker.postMessage({id:call.id,backend:call.backend,source:call.source,sigma:call.sigma,
      ...(call.stream?{stream:call.stream}:{}),
      ...(call.backend==='swta'&&call.ordering==='fixed'?{ordering:'fixed'}:{})});
  }catch(e){interrupted(String(e.message||e));}
}
export function request(backend,source,sigma,notify=()=>{},stream=null,ordering='static'){
  cancel();
  return new Promise(resolve=>{
    pending={backend,source,sigma,stream,ordering,incremental:backend==='swta'&&!!stream,notify,resolve,elapsed:0,retry:false};
    submit();
  });
}
export function loaded(){return ready;}

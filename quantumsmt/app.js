import {expansionHTML} from './predicate-view.js?v=qpf1';
import {loopGuide,loopSourceLinks} from './loop-docs.js?v=qpf1';
import {gateOverview,gateTrace,gateMatrices,loopNote,loopTrace} from './loop-view.js?v=qpf1';
import {mountWalkthrough} from './construction.js?v=qpf1';
import {definition,bodyHTML,showSource,procedureHelp} from './definitions.js?v=qpf1';
import {samples,variation} from './cases.js?v=qpf1';
import {esc,icon,overview,trace,matrices,syntax,credits} from './render.js?v=qpf1';

import {programOverview,programTrace,programMatrices} from "./program.js?v=qpf1";
import {lengthOf,resize,sizes,matrixLimit as storageLimit,timeoutView,sweepHTML,capacity,scaleOverview,scaleTrace,scaleMatrices} from './scale.js?v=qpf1';

const $=id=>document.getElementById(id);
const source=$('source'), select=$('examples'), panel=$('panel'), dialog=$('dialog');
let selected=0, tab='result', key='T', stage='idle', elapsed=null;
let last=null, tested='', worker=null, engineReady=false, seq=0, timer, toastTimer;
let retrying=false;
const drafts=new Map();
const tabs=Array.from(document.querySelectorAll('[data-tab]'));
const file=()=>samples[selected];
const title=(element,text)=>{element.title=text;element.setAttribute('aria-label',text);};
const busy=()=>stage==='loading'||stage==='solving';
const mac=/Mac|iPhone|iPad/.test(navigator.platform);
$('shortcut').textContent=mac?'⌘ ↵':'Ctrl ↵';
let backend=new URLSearchParams(location.search).get('mode')==='matrix'?'matrix':'swta';
let blockIndex=0,lastMethod='',memoryKey='',scores=new Map(),benchmark=null;
let paperIndex=0;
const methodButtons=document.querySelectorAll('[data-engine]');
const currentLength=()=>lengthOf(source.value);
const hasProcedures=()=>/\bdef\s+[A-Za-z_]\w*\s*\(/.test(source.value.replace(/#.*/g,''));
const hasLoops=()=>hasProcedures()||/\bcircuit\s*\{/.test(source.value.replace(/#.*/g,''));
const circuit=hasLoops;
const unique=()=>/\bsqrtN\b/.test(source.value.replace(/#.*/g,''))||
  (tested===source.value&&!!last?.program?.loop?.costs&&last.program.loop.maxN<=20);
let sweepOpen=false;
const matrixLimit=()=>tested===source.value?(last?.program?.loop?.maxN??last?.maxN??storageLimit(source.value)):storageLimit(source.value);
const sweepSizes=()=>sizes(currentLength(),circuit(),unique(),matrixLimit(),source.value);
const core=src=>resize(src,'N');
function resetTimes(){
  // Only vary n inside a sweep. Never carry timings to a different formula.
  const id=core(source.value);
  if(id!==memoryKey){memoryKey=id;scores.clear();}
}
function backendUI(){
  const n=currentLength();
  resetTimes();
  for(const btn of methodButtons){
    const m=btn.dataset.engine;
    const chosen=backend===m;
    const result=scores.get(m+n);
    btn.setAttribute('aria-pressed',String(chosen));
    btn.title=m==='swta'?'Synchronized weighted tree automata and a weight automaton':'Explicit matrices or circuit state vector. Each solve has a 10 second limit.';
    btn.querySelector('span').textContent=result?result.status+(result.ms!=null?' · '+Math.max(1,Math.round(result.ms))+' ms':''):
      (n>matrixLimit()&&m==='matrix'?(matrixLimit()+'q memory cap'):chosen?'Selected':'Click to run');
  }
  const show=!!n && n<=1e9&&n>=(hasLoops()?1:2);
  const procs=hasProcedures(), loops=hasLoops()&&!procs;
  const below=$('proc-comparison'), table=$('sweep');
  if(procs&&table.parentElement!==below)below.append(table);
  if(!procs&&table.parentElement===below)$('toggle-sweep').after(table);
  below.hidden=!procs||!show;
  $('compare-jump').hidden=!procs||!show;
  document.querySelector('.workbench').classList.toggle('procedure-mode',procs);
  $('toggle-sweep').hidden=!show||!loops;
  $('toggle-sweep').setAttribute('aria-expanded',String(sweepOpen));
  $('toggle-sweep').querySelector('span').textContent=sweepOpen?'Hide comparison':'Compare sizes';
  $('sweep').hidden=!show||(loops&&!sweepOpen);
  document.querySelector('.workbench').classList.toggle('loop-mode',loops);
  document.querySelector('.workbench').classList.toggle('collective',show);
  if(show)$('sweep').innerHTML=sweepHTML(n,scores,benchmark,!busy()&&stage==='done'&&last?.status!=='ERROR',sweepSizes(),circuit(),matrixLimit(),busy()?backend+n:null);
  $('scale-link').querySelector('span').textContent=file().scale?'QPF examples':'1M qubits';
}
const deadline=m=>m==='matrix'?10000:20000;
let usedMs=0, startedAt=null;
function cancelBench(){
  if(!benchmark)return;
  clearTimeout(benchmark.watch);
  benchmark=null;
}
function skipBench(status){
  if(!benchmark)return;
  const {queue,job}=benchmark;
  scores.set(job,{status,ms:null});
  dispose();
  engineState();
  if(queue.length){
    benchmark={queue};
    nextBench();
  }else backendUI();
}
function nextBench(){
  if(!benchmark)return;
  clearTimeout(benchmark.watch);
  const job=benchmark.queue.shift();
  if(!job){
    // WebAssembly memory does not shrink after a large allocation.
    // Release a peak-size comparison worker while keeping its results.
    if(benchmark.atCapacity){dispose();engineState();}
    else cancelBench();
    backendUI();return;
  }
  const [m,n]=job;
  benchmark.job=m+n;
  benchmark.method=m;
  if(m==='matrix'&&n===matrixLimit())benchmark.atCapacity=true;
  benchmark.id='sweep-'+(++seq);
  if(!worker)initWorker();
  benchmark.watch=setTimeout(()=>skipBench('UNKNOWN'),90000);
  worker.postMessage({id:benchmark.id,backend:m,source:resize(source.value,n)});
  backendUI();
}
function measureAll(manual=false){
  if(!currentLength()||busy()||benchmark)return;
  const queue=[];
  const prepare=(m,n)=>{
    if(manual||!scores.has(m+n))queue.push([m,n]);
  };
  const counts=sweepSizes(), max=matrixLimit();
  for(const n of counts)prepare('swta',n);
  // The table and the queue share the same memory bound. Run one
  // matrix job at a time, with the largest eligible vector last.
  for(const n of counts)if(n<=max)prepare('matrix',n);
  benchmark={queue};
  nextBench();
}
function handleBench(d){
  if(!benchmark||d.id!==benchmark.id)return false;
  if(d.type==='started'){
    clearTimeout(benchmark.watch);
    benchmark.watch=setTimeout(()=>skipBench('TIMEOUT'),deadline(benchmark.method));
  }else if(d.type==='done'){
    const status=d.ms>deadline(benchmark.method)?'TIMEOUT':d.result.status;
    scores.set(benchmark.job,{status,ms:['SAT','UNSAT'].includes(status)?d.ms:null});
    nextBench();
  }else if(d.type==='worker-error'){
    skipBench('UNKNOWN');
    toast('A comparison could not finish. Select its cell to retry.');
  }
  return true;
}
function timedOut(){
  dispose();
  stage='done';lastMethod=backend;elapsed=null;
  last={status:'TIMEOUT'};
  scores.set(backend+currentLength(),{status:'TIMEOUT',ms:null});
  render();
}
function setMethod(method){
  backend=method;
  const url=new URL(location.href);
  if(method==='matrix')url.searchParams.set('mode','matrix');
  else url.searchParams.delete('mode');
  history.replaceState(null,'',url);
}
function choose(method,n){
  if(busy())stop();
  if(benchmark)dispose();
  if(n){
    source.value=resize(source.value,n);
    source.dispatchEvent(new Event('input'));
  }
  setMethod(method);
  explicitRun();
}
function matrixView(big=false){
  if(last.program?.generic)return gateMatrices(last,key,big);
  if(last.program)return programMatrices(last,key,big);
  return last.collective?scaleMatrices(last,blockIndex,key,big):matrices(last,key,big);
}
function outputView(){
  if(last.status==='TIMEOUT')return timeoutView(backend==='matrix',currentLength());
  if(last.status==='LIMIT')return capacity(last.n,last.programLimit,last.maxN,source.value);
  if(tab==='matrices')return matrixView();
  if(last.program?.generic)return tab==='trace'?gateTrace(last):gateOverview(last);
  if(last.program)return tab==='trace'?loopTrace(last)+programTrace(last):programOverview(last)+loopNote(last);
  if(last.collective)return tab==='trace'?scaleTrace(last,blockIndex):scaleOverview(last);
  return tab==='trace'?trace(last):overview(last);
}

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent=message;
  $('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,2600);
}
function labels() {
  const labels={prev:'Previous example',next:'Next example',restore:'Restore this example',copy:'Copy formula',save:'Download .qpf',share:'Copy link including the formula',close:'Close'};
  for(const [id,text] of Object.entries(labels)) title($(id),text);
  select.replaceChildren();
  let group;
  samples.forEach((s,i)=>{
    if(!i||!!samples[i-1].loop!==!!s.loop||!!samples[i-1].parent!==!!s.parent||!!samples[i-1].ref!==!!s.ref||!!samples[i-1].scale!==!!s.scale||!!samples[i-1].circuit!==!!s.circuit){
      group=document.createElement('optgroup');
      group.label=s.loop?'Subroutine basics':s.parent?'Editable gate circuits':s.circuit?'Quantum algorithms':s.scale?'Automata at scale':s.ref?'From Mingsheng Ying’s paper':'Additional exercises';
      select.append(group);
    }
    group.append(new Option((s.ref?s.ref+' · ':'')+s.name,s.id));
  });
  describe();
  render();
}
const gateOrigin=new Map();
// These links move the caret in a single textarea. They never regenerate
// the program or replace an edited definition.
function proceduresInSource(){
  const clean=source.value.replace(/#[^\n]*/g,comment=>' '.repeat(comment.length));
  return [...clean.matchAll(/\bdef\s+([a-zA-Z_]\w*)\s*\(/g)].map(m=>({
    name:m[1],offset:m.index,line:clean.slice(0,m.index).split('\n').length
  }));
}
function syncOutline(){
  const nav=$('outline'),labels=proceduresInSource();
  nav.hidden=!labels.length;
  if(!labels.length){nav.replaceChildren();return}
  const items=[{name:'Main',offset:0,line:1},...labels];
  const key=items.map(x=>x.name+'@'+x.line).join('/');
  if(nav.dataset.layout!==key||!nav.children.length){
    nav.dataset.layout=key;
    nav.innerHTML='<span class="jump-label">Go to</span>'+items.map(({name,line})=>
      `<button type="button" data-line="${line}" aria-label="Go to ${esc(name)}, line ${line}" title="Line ${line}">${esc(name)}</button>`).join('');
  }
  markSection();
}
function markSection(){
  const nav=$('outline');
  if(nav.hidden)return;
  const n=source.value.slice(0,source.selectionStart).split('\n').length;
  let selected=null;
  for(const b of nav.querySelectorAll('button')){
    b.removeAttribute('aria-current');
    if(+b.dataset.line<=n)selected=b;
  }
  if(selected)selected.setAttribute('aria-current','location');
}
function jumpToLine(line){
  if(dialog.open)dialog.close();
  const lines=source.value.split('\n');
  if(line<1||line>lines.length)return;
  const pos=lines.slice(0,line-1).reduce((s,l)=>s+l.length+1,0);
  const target=$('highlight').children[line-1];
  source.focus({preventScroll:true});
  source.setSelectionRange(pos,pos);
  const top=Math.max(0,(target?.offsetTop||0)-12);
  source.scrollTop=top;scrollEditor();markSection();
  $('highlight').querySelectorAll('.jump-to').forEach(el=>el.classList.remove('jump-to'));
  target?.classList.add('jump-to');
  const area=source.getBoundingClientRect();
  if(area.top<60||area.top>innerHeight-100)source.closest('.editor').scrollIntoView({block:'start'});
}
for(const event of ['click','keyup','select','focus'])source.addEventListener(event,markSection);

function currentDef(){
  const def=definition(file(),samples);
  if(def?.small && gateOrigin.has(def.gate.id))def.parent=gateOrigin.get(def.gate.id);
  return def;
}
function describe() {
  const def=currentDef();
  const loop=hasLoops(),procs=hasProcedures();
  syncOutline();
  $('definitions').hidden=!def?.small&&!loop;
  $('open-gates').hidden=!def||def.small===procs||loop&&!procs;
  if(procs){
    $('show-body').querySelector('span').textContent='How it runs';
    if(def){
      $('open-gates').querySelector('span').textContent=def.gate.n+'q exercise';
      title($('open-gates'),'Open the separate '+def.gate.n+'-qubit QPF exercise');
    }
  }else if(loop){
    $('show-body').querySelector('span').textContent='Loop guide & Rust';
  }else if(def){
    title($('open-gates'),'Return to the scalable example');
    $('show-body').querySelector('span').textContent='Gate definitions & Rust';
    $('open-gates').querySelector('span').textContent='Scalable version';
  }
  const s=file(), edited=source.value!==s.code;
  select.value=s.id;
  $('dirty').hidden=!edited;
  $('dirty').textContent='Modified';
  $('question').textContent=edited&&core(source.value)!==core(s.code)?'Run either backend on the edited formula.':s.question;
  $('tip').innerHTML=edited?
    esc('Edits stay in this tab when you switch examples.')+
      ' <button class="textbtn" data-action="reset">'+'Restore original'+icon('reset')+'</button>':
    '<strong>Try it</strong> '+esc(s.try)+' <code>'+esc(s.edit)+'</code> '+esc(s.effect)+
      ' <button class="textbtn" data-action="apply">'+'Apply &amp; run'+icon('right')+'</button>';
}
function highlight(errorLine) {
  const lines=source.value.split('\n');
  const procedures=new Set(proceduresInSource().map(x=>x.name));
  $('highlight').innerHTML=lines.map((line,i)=>{
    const parts=line.match(/#[^\n]*|[a-zA-Z_]\w*|\d+(?:[.\/]\d+)?|<=|>=|==|&&|\|\||[^]/gu)||[];
    const html=parts.map(tok=>{
      let cls='';
      if(tok.startsWith('#'))cls='comment';
      else if(/^(def|assume|let|check|qubits|for|to|downto|step|circuit|return)$/.test(tok))cls='kw';
      else if(procedures.has(tok))cls='procedure';
      else if(/^(H|CNOT|CZ|SWAP|X|Y|Z|S|T|M0|M1|Init0|I|EvenZ|EvenX|ModZ|RingZ|Fidelity|Success|All|OddSites|Input|SplitParity|Unique|Parity|Constant|MCZ|CP|Ry|Rz|CRy|AllOnes|Zero|Word|Nonzero|Energy|LowZero|Bit|Even|sqrtN)$/.test(tok))cls='op';
      else if(/^[0-9]/.test(tok))cls='num';
      else if(/^[=<>*&|@+!^(){};,\u2212⊗⪯≤≥-]/.test(tok))cls='sym';
      return cls?'<span class="'+cls+'">'+esc(tok)+'</span>':esc(tok);
    }).join('');
    return '<span class="line'+(errorLine===i+1?' bad':'')+'">'+(html||'&#8203;')+'</span>';
  }).join('');
  measureLines();
}
function measureLines(){
  const pre=$('highlight');
  const style=getComputedStyle(source);
  pre.style.paddingRight=(parseFloat(style.paddingRight)+source.offsetWidth-source.clientWidth)+'px';
  pre.style.paddingBottom=(parseFloat(style.paddingBottom)+source.offsetHeight-source.clientHeight)+'px';
  const lh=parseFloat(style.lineHeight);
  const spans=Array.from(pre.children);
  let total=0;
  $('gutter').textContent=spans.map((line,i)=>{
    const rows=Math.max(1,Math.round(line.getBoundingClientRect().height/lh));
    total+=rows;
    return String(i+1)+'\n'.repeat(rows-1);
  }).join('\n');
  const area=source.closest('.edit-area');
  area.style.setProperty('--code-height',Math.ceil(lh*total+44)+'px');
  scrollEditor();
}
function scrollEditor(){
  $('highlight').scrollLeft=source.scrollLeft;
  $('highlight').scrollTop=source.scrollTop;
  $('gutter').scrollTop=source.scrollTop;
}
source.addEventListener('scroll',scrollEditor);
// A width change affects line wrapping. Updating height from within
// the observer itself would feed the same resize cycle on WebKit.
let measuredWidth=-1,measureFrame=0;
new ResizeObserver(()=>{
  if(source.clientWidth===measuredWidth)return;
  measuredWidth=source.clientWidth;
  cancelAnimationFrame(measureFrame);
  measureFrame=requestAnimationFrame(measureLines);
}).observe(source);
document.fonts.ready.then(measureLines);
function populate(noRun=false){
  source.value=drafts.get(file().id)??file().code;
  source.setSelectionRange(0,0);
  source.scrollTop=source.scrollLeft=0;
  last=null;tested='';elapsed=null;tab='result';key='T';stage='idle';
  describe();highlight();
  if(!noRun) run(); else render();
}
function change(i,writeURL=true,noRun=false){
  if(dialog.classList.contains('construction')){stopBuild();dialog.close();}
  if(busy()) stop();
  if(benchmark)dispose();
  if(!file().scale&&!file().parent)paperIndex=selected;
  selected=(i+samples.length)%samples.length;
  sweepOpen=false;
  if(writeURL) history.replaceState(null,'','#'+file().id);
  populate(noRun);
}
function sampleIndex(id){
  // Keep links to the former separate loop examples, including shared edits.
  const direct=samples.findIndex(s=>s.id===id);
  if(direct>=0)return direct;
  if(id?.startsWith('loop-'))return Math.max(0,samples.findIndex(s=>s.proc&&s.id===id.slice(5)));
  return 0;
}
function readURL(){
  const hash=location.hash.slice(1);
  if(hash.startsWith('q=')){
    const args=new URLSearchParams(hash);
    const index=sampleIndex(args.get('e'));
    const q=args.get('q');
    if(q.length<=16384){
      drafts.set(samples[index].id,q);
      change(index,false,true);
      return;
    }
  }
  change(sampleIndex(hash||'grover'),false);
}
function engineState(){
  const mode=busy()?stage==='loading'?'Loading WebAssembly…':'Solving locally…':engineReady?'WebAssembly ready':'Local WebAssembly';
  $('engine').className=engineReady?'ready':'';
  $('engine').querySelector('span').textContent=mode;
  $('run').innerHTML=busy()?icon('stop')+'Stop':icon('play')+'Run solver';
  $('run').classList.toggle('stop',busy());
  $('shortcut').hidden=busy();
  title($('run'),busy()?'Stop computation':'Run solver');
}
function dispose(){
  cancelBench();
  if(worker)worker.terminate();
  worker=null;engineReady=false;seq++;clearTimeout(timer);
}
function fail(msg) {
  dispose();
  stage='done';tested=source.value;
  lastMethod=backend;last={status:'UNKNOWN',message:msg,interrupted:true};
  render();
}
function recover(reason){
  if(benchmark){skipBench('UNKNOWN');return;}
  if(startedAt!==null)usedMs+=performance.now()-startedAt;
  if(usedMs>=deadline(backend))return timedOut();
  if(!busy() || source.value!==tested)return;
  if(retrying){
    fail('The calculation stopped again in a fresh worker. '+reason);
    return;
  }
  dispose();
  stage='idle';
  run(true);
}
// Inspect the last solved input in the existing worker. Use a separate
// message ID and timer so teaching data never changes a measured solve.
let building=null;
const queryView=new URLSearchParams(location.search);
let startBuild=queryView.get('view')==='build';

function finishBuild(result){
  if(!building)return;
  const {timer:wait,owner,initial}=building;
  clearTimeout(wait);
  building=null;
  if(owner!==last||!dialog.open||!dialog.classList.contains('construction'))return;
  const body=$('dialog-body');
  body.innerHTML='<div class="ac-root"></div>';
  if(result.status==='BUILT'){
    owner.walkthrough=result;
    mountWalkthrough(body.firstElementChild,owner,tested,initial);
  }else{
    body.firstElementChild.innerHTML='<div class="ac-message">'+esc(result.message||'The construction is unavailable for this input.')+'</div>';
  }
}
function stopBuild(){
  if(!building)return;
  clearTimeout(building.timer);
  building=null;
  dispose();
  engineState();
}
function buildError(){
  finishBuild({message:'The walkthrough could not finish. Try a smaller expression. The solver result is unchanged.'});
  dispose();
  engineState();
}
function showBuild(initial=''){
  if(!last?.automata||stage!=='done'||source.value!==tested||building)return;
  $('dialog-title').textContent='Build the SWTA & WFA';
  dialog.classList.add('wide','construction');
  $('dialog-body').innerHTML='<div class="ac-message" role="status">Building the automata from this QPF…</div>';
  if(!dialog.open)dialog.showModal();
  building={owner:last,initial,id:'construction-'+seq};
  if(last.walkthrough)return finishBuild(last.walkthrough);
  try{
    if(!worker)initWorker();
    building.timer=setTimeout(buildError,15000);
    worker.postMessage({id:building.id,source:tested,backend:'construction'});
  }catch{buildError();}
}
dialog.addEventListener('close',()=>{
  stopBuild();
  if(dialog.classList.contains('construction')){
    dialog.classList.remove('construction');
    $('dialog-body').replaceChildren();
  }
});

function initWorker(){
  const instance=new Worker('./worker.js?v=qpf1');
  worker=instance;
  const connectionError=()=>recover(engineReady?'The browser stopped the worker.':'WebAssembly could not load. Check your connection or browser support.');
  instance.onerror=()=>{ if(instance===worker) building?buildError():connectionError(); };
  instance.onmessage=({data:d})=>{
    if(instance!==worker)return;
    if(d.type==='ready'){engineReady=true;return;}
    if(d.type==='load-error'){building?buildError():connectionError();return;}
    if(building&&d.id===building.id){
      if(d.type==='done')finishBuild(d.result);
      if(d.type==='worker-error')buildError();
      return;
    }
    if(handleBench(d))return;
    if(d.id!==seq)return;
    if(d.type==='worker-error'){
      recover(d.detail||'The WebAssembly runtime stopped.');
    }else if(d.type==='started'){
      clearTimeout(timer);
      startedAt=performance.now();
      timer=setTimeout(timedOut,Math.max(0,deadline(backend)-usedMs));
      stage='solving';render();
    }else if(d.type==='done'){
      clearTimeout(timer);
      if(d.ms+usedMs>deadline(backend))return timedOut();
      if(!retrying && d.result.status==='UNKNOWN' && /^Z3 could not (evaluate|decide)/.test(d.result.message||'')){
        recover(d.result.message);
        return;
      }
      stage='done';last=d.result;elapsed=d.ms+usedMs;lastMethod=backend;
      blockIndex=last.selected??0;
      if(['SAT','UNSAT'].includes(last.status))scores.set(backend+currentLength(),{status:last.status,ms:elapsed});
      if(last.status==='LIMIT')elapsed=null;
      const match=last.message?.match(/^(\d+):(\d+):/);
      highlight(match?Number(match[1]):undefined);
      render();
      if(startBuild){
        startBuild=false;
        if(last.automata)showBuild(queryView.get('step'));
      }
      if(file().scale && (!hasLoops()||hasProcedures()&&!file().loop) && ['SAT','UNSAT'].includes(last.status) &&
          (core(tested)===core(file().code)||core(tested)===core(variation(file())))){
        measureAll();
      }
    }
  };
}
function stop(){
  dispose();last=null;elapsed=null;stage='stopped';render();
}
function run(retry=false){
  if (busy())return;
  if(benchmark)dispose();
  retrying=retry;startedAt=null;if(!retry)usedMs=0;
  tested=source.value;tab='result';key='T';last=null;elapsed=null;
  stage=engineReady?'solving':'loading';highlight();render();
  panel.scrollTop=0;
  try{
    if(!worker)initWorker();
    timer=setTimeout(()=>fail('The engine took too long to load. Try again.'),90000);
    worker.postMessage({id:++seq,source:tested,backend});
  }catch{fail('This browser could not start the WebAssembly worker.');}
}
function explicitRun(){
  run();
  if(matchMedia('(max-width:910px)').matches){
    document.querySelector('.output').scrollIntoView({block:'start'});
  }
}
function render(){
  engineState();
  backendUI();
  const usable=!!(last?.trials||last?.collective) && tested===source.value && backend===lastMethod;
  if(!usable)tab='result';
  for(const b of tabs){
    const active=b.dataset.tab===tab;
    b.disabled=!usable&&b.dataset.tab!=='result';
    b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;
  }
  panel.setAttribute('aria-labelledby','tab-'+tab);
  panel.setAttribute('aria-busy',String(busy()));
  $('runtime').textContent=elapsed==null||tested!==source.value?'':elapsed>=1000?(elapsed/1000).toFixed(2)+' s':Math.max(1,Math.round(elapsed))+' ms';
  if(busy()){
    const msg=retrying?'Retrying in a fresh worker':stage==='loading'?'Loading solver':'Solving the formula';
    $('summary').textContent=msg;
    panel.innerHTML='<div class="waiting"><i class="spinner"></i><h3>'+msg+'</h3><p>'+(stage==='solving'&&backend==='matrix'?'Matrix runs locally for up to 10 seconds.':'Rust and Z3 run locally in WebAssembly.')+'</p></div>';
  }else if(stage!=='done'||tested!==source.value){
    const title=stage==='stopped'?'Computation stopped':'Ready to solve';
    $('summary').textContent=title;
    panel.innerHTML='<div class="waiting">'+icon('code')+'<h3>'+title+'</h3><p>'+'Run the solver to check your current formula.'+'</p></div>';
  }else{
    panel.innerHTML=outputView();
    $('summary').textContent=last.status+' '+(panel.querySelector('h3')?.textContent||'');
  }
}
function view(name){
  tab=name;render();panel.scrollTop=0;
  $('tab-'+name).focus({preventScroll:true});
}
function goToExample(id){
  const i=samples.findIndex(s=>s.id===id);
  if(i>=0){
    if(file().circuit&&samples[i].parent)gateOrigin.set(id,file().id);
    if(dialog.open)dialog.close();
    change(i);
  }
}
$('open-gates').onclick=()=>{const d=currentDef();if(d)goToExample(d.small?d.parent:d.gate.id);};
$('toggle-sweep').onclick=()=>{
  sweepOpen=!sweepOpen;
  if(!sweepOpen&&benchmark){dispose();engineState();}
  backendUI();measureLines();
};
$('compare-jump').onclick=()=>{
  $('sweep').scrollIntoView({block:'center'});
  $('sweep').querySelector('button[data-action="measure"]')?.focus({preventScroll:true});
};
$('show-body').onclick=()=>{
  if(hasLoops()){
    const local=hasProcedures();
    $('dialog-title').textContent=local?'Subroutines & WebAssembly':'Loop guide & Rust';
    dialog.classList.add('wide');
    $('dialog-body').innerHTML='<div class="docs definition">'+(local?procedureHelp(tested===source.value?last:null):'')+loopGuide+loopSourceLinks+'</div>';
    dialog.showModal();
    $('dialog-body').scrollTop=0;
    const target=$('rust-body');
    if(local&&target)showSource(target,tested===source.value?last:null);
    return;
  }
  const def=currentDef();if(!def)return;
  $('dialog-title').textContent=def.name+' · circuit & source';
  dialog.classList.add('wide');
  $('dialog-body').innerHTML=bodyHTML(def);
  dialog.showModal();
  $('dialog-body').scrollTop=0;
  showSource($('rust-body'));
};
function show(which) {
  $('dialog-title').textContent=which==='syntax'?'QPF syntax':which==='about'?'Method & credits':'Matrix inspector';
  dialog.classList.toggle('wide',which==='matrix');
  $('dialog-body').innerHTML=which==='syntax'?syntax():which==='about'?credits():matrixView(true);
  if(!dialog.open)dialog.showModal();
  $('dialog-body').scrollTop=0;
}
async function copy(text){
  try {await navigator.clipboard.writeText(text);return true;}catch{
    const box=document.createElement('textarea');
    box.value=text;box.className='sr';document.body.append(box);box.select();
    let ok=false;try{ok=document.execCommand('copy');}catch{}box.remove();
    if(!ok)toast('Clipboard unavailable. Select and copy the text manually.');
    return ok;
  }
}
source.addEventListener('input',()=>{
  if(busy()||benchmark)dispose();
  if(source.value===file().code)drafts.delete(file().id);else drafts.set(file().id,source.value);
  if(location.hash.startsWith('#q='))history.replaceState(null,'','#'+file().id);
  stage=last&&tested===source.value&&lastMethod===backend?'done':'idle';
  highlight();describe();render();
});
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing&&!dialog.open){
    e.preventDefault();if(!busy()) explicitRun();
  }
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.action==='show-expansion'||b.dataset.action==='copy-expansion'){
    const code=tested===source.value&&last?.program?.loop?.qpf?.inline;
    if(!code)return;
    if(b.dataset.action==='copy-expansion'){
      copy(code).then(ok=>{if(ok){b.textContent='Copied';setTimeout(()=>{b.innerHTML=icon('copy')+'Copy expanded QPF';},1800)}});
      return;
    }
    $('dialog-title').textContent='Expanded QPF';
    dialog.classList.add('wide');
    $('dialog-body').innerHTML=expansionHTML(code,file().id);
    if(!dialog.open)dialog.showModal();
    $('dialog-body').scrollTop=0;
    return;
  }
  if(b.dataset.switch){goToExample(b.dataset.switch);return;}
  if(b.dataset.engine){choose(b.dataset.engine);return;}
  if(b.dataset.size){choose(b.dataset.method||backend,Number(b.dataset.size));return;}
  if(b.dataset.line){jumpToLine(+b.dataset.line);return;}
  if(b.dataset.action==='construction'){showBuild();return;}
  if(b.hasAttribute('data-ac-trace')){dialog.close();view('trace');return;}
  if(b.dataset.action==='switch-swta'){choose('swta');return;}
  if(b.dataset.action==='measure'){
    if(benchmark){dispose();render();}
    else measureAll(true);
    return;
  }
  if(b.dataset.block!==undefined){
    blockIndex=Number(b.dataset.block);
    if(dialog.open)show('matrix');else render();
    (dialog.open?dialog:panel).querySelector('[data-block="'+blockIndex+'"]')?.focus({preventScroll:true});
    return;
  }
  if(b.dataset.tab||b.dataset.view)view(b.dataset.tab||b.dataset.view);
  if(b.dataset.matrix){
    key=b.dataset.matrix;
    if(dialog.open)show('matrix');else render();
    (dialog.open?dialog:panel).querySelector('[data-matrix="'+key+'"]')?.focus({preventScroll:true});
  }
  if(b.dataset.error){
    const [line,column]=b.dataset.error.split(',').map(Number);
    const lines=source.value.split('\n');
    const start=lines.slice(0,line-1).reduce((s,l)=>s+l.length+1,0)+Array.from(lines[line-1]||'').slice(0,column-1).join('').length;
    source.focus();source.setSelectionRange(start,start+1);
    source.scrollTop=Math.max(0,($('highlight').children[line-1]?.offsetTop||0)-2*parseFloat(getComputedStyle(source).lineHeight));
  }
  if(b.dataset.action==='syntax')show('syntax');
  if(b.dataset.action==='retry'){dispose();explicitRun();}
  if(b.dataset.action==='apply'&&source.value===file().code){
    source.value=variation(file());
    source.dispatchEvent(new Event('input'));
    explicitRun();
  }
  if(b.dataset.action==='reset')$('restore').click();
  if(b.id==='expand')show('matrix');
});
for(const [i,b] of tabs.entries()) b.onkeydown=e=>{
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
  const target=tabs[(i+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length];
  if(!target.disabled){e.preventDefault();view(target.dataset.tab);}
};
$('scale-link').onclick=()=>{
  const next=file().scale?paperIndex:samples.findIndex(s=>s.id==='grover');
  if(!file().scale)setMethod('swta');
  change(next);
};
$('syntax').onclick=()=>show('syntax');
$('about').onclick=()=>show('about');
$('close').onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}};
select.onchange=()=>change(select.selectedIndex);
$('prev').onclick=()=>change(selected-1);
$('next').onclick=()=>change(selected+1);
$('run').onclick=()=>busy()?stop():explicitRun();
$('restore').onclick=()=>{drafts.delete(file().id);change(selected);};
$('copy').onclick=async()=>{if(await copy(source.value))toast('Formula copied');};
$('share').onclick=async()=>{
  const url=new URL(location.href);
  url.hash=source.value===file().code?file().id:new URLSearchParams({q:source.value,e:file().id}).toString();
  if (source.value.length>16384){toast('Too long for sharing. Download the QPF file instead.');return;}
  if(await copy(url.href))toast('Link copied with the current formula');
};
$('save').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([source.value],{type:'text/plain;charset=utf-8'}));
  link.download=file().id+'.qpf';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2000);
};
window.addEventListener('hashchange',readURL);
labels();readURL();
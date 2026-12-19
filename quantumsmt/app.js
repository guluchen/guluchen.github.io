import {samples,variation} from './cases.js?v=scale2';
import {esc,icon,overview,trace,matrices,syntax,credits} from './render.js?v=scale2';

import {programOverview,programTrace,programMatrices} from "./program.js?v=scale2";
import {lengthOf,resize,sizes,sweepHTML,capacity,scaleOverview,scaleTrace,scaleMatrices} from './scale.js?v=scale2';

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
const circuit=()=>/\b(Grover|DeutschJozsa|BernsteinVazirani)\s*\(/.test(source.value.replace(/#.*/g,''));
const unique=()=>circuit()&&/\bUnique\b/.test(source.value.replace(/#.*/g,''));
const matrixLimit=()=>circuit()?16:4;
const sweepSizes=()=>sizes(currentLength(),circuit(),unique());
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
    btn.title=m==='swta'?'Synchronized weighted tree automata and a weight automaton':'Explicit J, G, D and T with dense column vectors';
    btn.querySelector('span').textContent=result?result.status+(result.ms!=null?' · '+Math.max(1,Math.round(result.ms))+' ms':''):
      (n>matrixLimit()&&m==='matrix'?(circuit()?'16-qubit limit':'32-column limit'):chosen?'Selected':'Click to run');
  }
  const show=!!n && n<=1e9&&n>=2;
  $('sweep').hidden=!show;
  document.querySelector('.workbench').classList.toggle('collective',show);
  if(show)$('sweep').innerHTML=sweepHTML(n,scores,benchmark?.job,!busy()&&stage==='done'&&last?.status!=='ERROR',sweepSizes(),circuit());
  $('scale-link').querySelector('span').textContent=file().scale?'QPF examples':'1M qubits';
}
function cancelBench(){
  if(!benchmark)return;
  clearTimeout(benchmark.watch);
  benchmark=null;
}
function nextBench(){
  if(!benchmark)return;
  clearTimeout(benchmark.watch);
  const job=benchmark.queue.shift();
  if(!job){cancelBench();backendUI();return;}
  const [m,n]=job;
  benchmark.job=m+n;
  benchmark.id='sweep-'+(++seq);
  benchmark.watch=setTimeout(()=>{dispose();backendUI();engineState();toast('Comparison stopped at the 20 second limit.');},20000);
  worker.postMessage({id:benchmark.id,backend:m,source:resize(source.value,n)});
  backendUI();
}
function measureAll(manual=false){
  if(!currentLength()||busy()||benchmark||!engineReady)return;
  const queue=[];
  const prepare=(m,n)=>{
    if(manual||!scores.has(m+n))queue.push([m,n]);
  };
  for(const n of sweepSizes())prepare('swta',n);
  for(const n of sweepSizes())if(n<=matrixLimit())prepare('matrix',n);
  benchmark={queue};
  nextBench();
}
function handleBench(d){
  if(!benchmark||d.id!==benchmark.id)return false;
  if(d.type==='done'){
    const {status}=d.result;
    scores.set(benchmark.job,{status,ms:d.ms});
    nextBench();
  }else if(d.type==='worker-error'){
    dispose();backendUI();engineState();
    toast('Comparison stopped. Run a single size to inspect it.');
  }
  return true;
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
  if(last.program)return programMatrices(last,key,big);
  return last.collective?scaleMatrices(last,blockIndex,key,big):matrices(last,key,big);
}
function outputView(){
  if(last.status==='LIMIT')return capacity(last.n,last.programLimit);
  if(tab==='matrices')return matrixView();
  if(last.program)return tab==='trace'?programTrace(last):programOverview(last);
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
    if(!i||!!samples[i-1].ref!==!!s.ref||!!samples[i-1].scale!==!!s.scale||!!samples[i-1].circuit!==!!s.circuit){
      group=document.createElement('optgroup');
      group.label=s.circuit?'Quantum algorithms':s.scale?'Automata at scale':s.ref?'From Mingsheng Ying’s paper':'Additional exercises';
      select.append(group);
    }
    group.append(new Option((s.ref?s.ref+' · ':'')+s.name,s.id));
  });
  describe();
  render();
}
function describe() {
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
  $('highlight').innerHTML=lines.map((line,i)=>{
    const parts=line.match(/#[^\n]*|[a-zA-Z_]\w*|\d+(?:[.\/]\d+)?|<=|>=|==|&&|\|\||[^]/gu)||[];
    const html=parts.map(tok=>{
      let cls='';
      if(tok.startsWith('#'))cls='comment';
      else if(/^(assume|let|check|qubits)$/.test(tok))cls='kw';
      else if(/^(H|CNOT|CZ|SWAP|X|Y|Z|S|T|M0|M1|I|EvenZ|EvenX|ModZ|RingZ|Grover|DeutschJozsa|BernsteinVazirani|Input|SplitParity|Unique|Parity|Constant)$/.test(tok))cls='op';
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
  pre.style.paddingRight=(18+source.offsetWidth-source.clientWidth)+'px';
  pre.style.paddingBottom=(24+source.offsetHeight-source.clientHeight)+'px';
  const lh=parseFloat(getComputedStyle(source).lineHeight);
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
new ResizeObserver(measureLines).observe(source);
document.fonts.ready.then(measureLines);
function populate(noRun=false){
  source.value=drafts.get(file().id)??file().code;
  source.scrollTop=source.scrollLeft=0;
  last=null;tested='';elapsed=null;tab='result';key='T';stage='idle';
  describe();highlight();
  if(!noRun) run(); else render();
}
function change(i,writeURL=true,noRun=false){
  if(busy()) stop();
  if(benchmark)dispose();
  if(!file().scale)paperIndex=selected;
  selected=(i+samples.length)%samples.length;
  if(writeURL) history.replaceState(null,'','#'+file().id);
  populate(noRun);
}
function readURL(){
  const hash=location.hash.slice(1);
  if(hash.startsWith('q=')){
    const args=new URLSearchParams(hash);
    const index=Math.max(0,samples.findIndex(s=>s.id===args.get('e')));
    const q=args.get('q');
    if(q.length<=16384){
      drafts.set(samples[index].id,q);
      change(index,false,true);
      return;
    }
  }
  change(Math.max(0,samples.findIndex(s=>s.id===(hash||'grover'))),false);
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
  if(!busy() || source.value!==tested)return;
  if(retrying){
    fail('The calculation stopped again in a fresh worker. '+reason);
    return;
  }
  dispose();
  stage='idle';
  run(true);
}
function initWorker(){
  const instance=new Worker('./worker.js?v=scale2');
  worker=instance;
  const connectionError=()=>recover(engineReady?'The browser stopped the worker.':'WebAssembly could not load. Check your connection or browser support.');
  instance.onerror=()=>{ if(instance===worker) connectionError(); };
  instance.onmessage=({data:d})=>{
    if(instance!==worker)return;
    if(d.type==='ready'){engineReady=true;return;}
    if(d.type==='load-error'){connectionError();return;}
    if(handleBench(d))return;
    if(d.id!==seq)return;
    if(d.type==='worker-error'){
      recover(d.detail||'The WebAssembly runtime stopped.');
    }else if(d.type==='started'){
      clearTimeout(timer);
      timer=setTimeout(()=>fail('Demo limit: 20 seconds per solve. Try fewer terms.'),20000);
      stage='solving';render();
    }else if(d.type==='done'){
      clearTimeout(timer);
      if(!retrying && d.result.status==='UNKNOWN' && /^Z3 could not (evaluate|decide)/.test(d.result.message||'')){
        recover(d.result.message);
        return;
      }
      stage='done';last=d.result;elapsed=d.ms;lastMethod=backend;
      blockIndex=last.selected??0;
      if(['SAT','UNSAT'].includes(last.status))scores.set(backend+currentLength(),{status:last.status,ms:elapsed});
      if(last.status==='LIMIT')elapsed=null;
      const match=last.message?.match(/^(\d+):(\d+):/);
      highlight(match?Number(match[1]):undefined);
      render();
      if(file().scale && core(tested)===core(file().code) && (last.status==='SAT'||last.status==='UNSAT')){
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
  retrying=retry;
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
    panel.innerHTML='<div class="waiting"><i class="spinner"></i><h3>'+msg+'</h3><p>'+'Rust and Z3 run locally in WebAssembly.'+'</p></div>';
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
  if(b.dataset.engine){choose(b.dataset.engine);return;}
  if(b.dataset.size){choose(b.dataset.method||backend,Number(b.dataset.size));return;}
  if(b.dataset.action==='switch-swta'){choose('swta');return;}
  if(b.dataset.action==='measure'){
    if(benchmark){dispose();render();}
    else if(!engineReady){run();}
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

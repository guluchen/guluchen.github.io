import {quench} from './ising.js?v=tfim1';
import {isingResult,accuracyForm,accuracyOutput,figureLabel} from './ising-view.js?v=tfim1';
import {compile,verificationPlan,csvChunks,isTriple} from './unfold.js?v=tfim1';
import {mountAnf} from './anf-view.js?v=tfim1';
import {showQpf,coreText} from './section3.js?v=tfim1';
import {mountWalkthrough} from './construction.js?v=tfim1';
import {samples,example as makeExample,variation} from './cases.js?v=tfim1';
import {esc,icon,overview,trace,matrices,syntax,credits} from './render.js?v=tfim1';
import {request,cancel,loaded} from './engine.js?v=tfim1';

const $=id=>document.getElementById(id);
const source=$('source'),sigma=$('sigma'),select=$('examples'),nField=$('n');
const tabs=[...document.querySelectorAll('[data-tab]')];
const panel=$('panel'),dialog=$('dialog'),dialogBody=$('dialog-body');
const drafts=new Map(),lastSize=new Map(),times=new Map();
let openAfterRun=null,exportJob=null,closeAnf;
const firstAlgorithm=samples.findIndex(s=>!s.ref);
const formatTime=ms=>ms>=1000?(ms/1000).toFixed(2)+' s':Math.max(1,Math.round(ms))+' ms';
let current,selected,backend='swta',stage='',tab='result',key='T';
let last=null,lastMs=null,toastTimer,revision=0,benchmark=null,inspecting=false;
const defaultTitle=document.title;
const stepsField=$('tfim-steps');
let stepCount=3;
const ising=()=>current?.id==='tfim';
const validSteps=k=>Number.isSafeInteger(k)&&k>=1;
const example=(s,n)=>s.id==='tfim'?{...s,...quench(n,stepCount),n}:makeExample(s,n);
const draftKey=(id,n,steps)=>id+'-'+n+(id==='tfim'?'-'+steps:'');
const currentKey=()=>draftKey(current.id,current.n||0,current.steps);
const clean=()=>source.value===current.code&&sigma.value===current.sigma;
const validSize=(s,n)=>Number.isSafeInteger(n)&&n>=(s.min??1)&&(s.id!=='tfim'||Number.isSafeInteger(n*n+1));
const usesN=()=>!!current.generate||isTriple(source.value)&&(/\bfor\b|\[[^\]\n]*\bn\b/.test(source.value));
const sizePending=()=>usesN()&&(nField.valueAsNumber!==(current.n??2)||ising()&&stepsField.valueAsNumber!==current.steps);
const validVerdict=t=>t&&['SAT','UNSAT'].includes(t.status);
const snapshot=()=>({code:source.value,sigma:sigma.value,n:current.n??2});

// Programs are expanded by the same translator for every backend.
// Local WFA additionally validates the two compact interval assertions.
async function evaluate(method,pair,notify){
  let plan;
  if(method==='local')return request('local','',pair.sigma,notify,{program:pair.code,n:pair.n});
  const solving=method==='swta'||method==='matrix';
  try{plan=(solving?verificationPlan:compile)(pair.code,pair.n);}
  catch(e){
    return {result:{backend:method,field:'program',status:'ERROR',message:e.message},ms:null};
  }
  const stream={program:pair.code,n:pair.n};
  let reply;
  if(plan.stream&&solving)reply=await request(method,'',pair.sigma,notify,stream);
  else if(plan.source==null){
    reply={ms:null,result:{backend:method,status:'LIMIT',triple:!plan.direct,preview:true,
      message:'The full formula exceeds the on-screen preview.'}};
  }else {
    reply=await request(method,plan.source,pair.sigma,notify);
    if(solving&&!plan.direct&&reply.result.status==='LIMIT'&&
       /depth|nested|input limit|QPF|layers|parser/.test(reply.result.message||'')){
      // Deeply nested assertions can make even a short gate chain too
      // deep to read in a single pass. Read A, B and the gates separately.
      reply=await request(method,'',pair.sigma,notify,stream);
    }
  }
  if(method==='syntax'&&reply.result.status==='LIMIT'&&(!plan.direct||plan.stream)){
    reply.result.message='Verification starts at B and applies each gate in reverse order.';
    const operands=plan.padding?[plan.padding.a.core,plan.padding.b.core]:[plan.pre,plan.post];
    if(!plan.basis&&operands.every(side=>side!=null)){
      const parts=[];
      for(const assertion of operands){
        const {result}=await request('syntax',assertion,'');
        if(result.status!=='PARSED')return {plan,result,ms:null};
        parts.push(result);
      }
      plan.anfParts=parts;
      const [a,b]=parts.map(coreText);
      if(plan.padding){
        const {a:left,b:right,total}=plan.padding;
        plan.assertions={a:{...left,core:a||parts[0]},b:{...right,core:b||parts[1]},qv:parts[1].qv,total};
      }else plan.assertions={a:a||parts[0],b:b||parts[1],qv:parts[1].qv,total:a&&b?2+plan.applications:Infinity};
    }
    if(!plan.basis&&!plan.assertions)reply.result.message='This assertion needs a register representation that the current translator cannot expand.';
  }
  if(method==='syntax'&&reply.result.field==='sigma'&&reply.result.status==='ERROR'){
    const parsed=await request('syntax',plan.source,'');
    parsed.result.sigma=pair.sigma;
    parsed.result.sigmaError=reply.result.message;
    return {...parsed,plan};
  }
  const result=reply.result;
  if(result.gates?.tape)result.gates.input=stream;
  if(!plan.direct){
    result.triple=true;
    if(result.status==='ERROR'&&result.field!=='sigma'&&result.field!=='program'){
      result.message='In the generated QPF · '+result.message;
      result.field='generated';
    }
  }
  return {...reply,plan};
}

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent=message;
  $('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,3000);
}

function labels(){
  for(const b of document.querySelectorAll('button[aria-label]'))b.title=b.getAttribute('aria-label');
  let group;
  samples.forEach(s=>{
    const label=s.ref?'Adapted from Mingsheng Ying’s paper':'Quantum algorithms';
    if(group?.label!==label){
      group=document.createElement('optgroup');
      group.label=label;
      select.append(group);
    }
    group.append(new Option((s.ref?s.ref+' · ':'')+s.name,s.id));
  });
  $('shortcut').textContent=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ ↵':'Ctrl ↵';
  $('share').hidden=location.protocol==='file:';
}

function describe(){
  const original=clean();
  const triple=isTriple(source.value);
  $('editor-label').textContent=triple?'Hoare triple':'QPF C';
  $('roles').hidden=!triple;
  $('register').hidden=!usesN();
  $('dirty').hidden=original;
  $('dirty').textContent='Modified';
  $('comparison').hidden=ising()||!current.generate||!original;
  for(const el of [$('local-engine'),$('steps-label'),stepsField,$('ising-bar')])el.hidden=!ising();
  $('side-label').textContent=ising()?'Side':'Size';
  $('run-size').textContent=ising()?'Load & run':'Load size';
  document.body.classList.toggle('is-ising',ising());
  if(ising()){
    const n=current.n,k=current.steps;
    $('ising-time').textContent=original?n+' × '+n+' · '+(n*n).toLocaleString('en-US')+' spins · Jt = '+(k===1?'π/8':k===2?'π/4':k===4?'π/2':k+'π/8'):n+' × '+n+' · Edited program';
    $('ising-model').innerHTML=original?'Open grid · <i>h</i><sub>x</sub>/<i>J</i> = 2 · <i>h</i><sub>z</sub> = 0 · <i>J</i>Δ<i>t</i> = π/8':'Time accuracy uses the original model.';
    $('ising-figure').textContent=figureLabel(n);
  }
  $('scale-link').querySelector('span').textContent=current.ref?'Algorithms':'Paper examples';
  $('question').textContent=original?current.question+(current.note?' '+current.note:''):triple?'Select QPF for the verification condition or ANF for its additive form.':'Run either backend on the edited QPF and constraint.';
  $('tip').innerHTML=original?'<strong>Try it</strong> '+esc(current.tip)+
    ' <button class="textbtn" data-action="apply">Apply &amp; run'+icon('right')+'</button>':
    'Both inputs are kept in this tab for each example and size. <button class="textbtn" data-action="reset">Restore original'+icon('reset')+'</button>';
  $('copy-sigma').disabled=$('save-sigma').disabled=!sigma.value.trim();
  if(usesN()){
    const stepsOK=!ising()||validSteps(stepsField.valueAsNumber);
    const valid=validSize(current,nField.valueAsNumber)&&stepsOK;
    stepsField.setAttribute('aria-invalid',String(!stepsOK));
    nField.style.setProperty('--size-width',Math.max(8,nField.value.length)+'ch');
    nField.setAttribute('aria-invalid',String(!valid));
    $('run-size').disabled=!valid;
    $('size-hint').textContent=!stepsOK?'Choose a positive whole number of steps.':!valid?'Enter a whole number ≥ '+current.min+' that the browser can represent exactly.':
      sizePending()?'Showing n = '+current.n+(ising()?', steps = '+current.steps:'')+'. Load to change.':ising()?'Side length n ≥ 2. More steps give a later final time.':'n ≥ '+current.min+' · '+(original?'Editable program':'Draft for n = '+current.n);
  }
}

function highlight(errorLine) {
  // A large pasted QPF needs one plain editor, not millions of spans.
  const plain=source.value.length>65536;
  source.closest('.edit-area').classList.toggle('plain',plain);
  if(plain){
    $('highlight').replaceChildren();
    $('gutter').textContent='';
    return;
  }
  const lines=source.value.split('\n');
  $('highlight').innerHTML=lines.map((line,i)=>{
    const parts=line.match(/[\p{L}_][\p{L}\p{N}_]*|\d+(?:[.\/]\d+)?|<=|>=|==|&&|\|\||[^]/gu)||[];
    const html=parts.map(tok=>{
      let cls='';
      if(/^(H|CNOT|CZ|SWAP|X|Y|Z|S|T|M_[01]+|M[₀₁]+|R_[xyz]|I_.*)$/.test(tok))cls='op';
      else if(/^(?:pre|post|for|to|if|then|else|fi|skip)$/.test(tok))cls='keyword';
      else if(/^[0-9]/.test(tok))cls='num';
      else if(/^[+^(){}*,−⊗·▷¬-]/.test(tok))cls='sym';
      return cls?'<span class="'+cls+'">'+esc(tok)+'</span>':esc(tok);
    }).join('');
    return '<span class="line'+(errorLine===i+1?' bad':'')+'">'+(html||'&#8203;')+'</span>';
  }).join('');
  measureLines();
}
function measureLines(){
  if(source.closest('.edit-area').classList.contains('plain'))return;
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

function shareURL(withText){
  const url=new URL(location.href);
  url.search='';url.hash='';
  if(usesN())url.searchParams.set('n',current.n);
  // Keep the original worker identifier and accept existing shared links.
  if(backend==='matrix')url.searchParams.set('backend','explicit');
  if(ising()){
    url.searchParams.set('steps',current.steps);
    if(backend!=='matrix')url.searchParams.set('backend',backend);
  }
  url.hash=withText?new URLSearchParams({q:source.value,s:sigma.value,e:current.id}).toString():current.id;
  return url;
}
function syncURL(){
  if(location.protocol!=='file:'&&location.href!==shareURL(false).href)
    history.replaceState(null,'',shareURL(false));
}
function readURL(){
  const url=new URL(location.href);
  const hash=url.hash.slice(1);
  const input=hash.startsWith('q=')?new URLSearchParams(hash):null;
  const id=input?input.get('e'):(hash||'bell');
  const i=samples.findIndex(s=>s.id===id);
  const index=i===-1?samples.findIndex(s=>s.id==='bell'):i;
  const s=samples[index];
  const raw=url.searchParams.get('n');
  const n=raw===null?s.n:Number(raw);
  const stepParam=Number(url.searchParams.get('steps')??3);
  const badSteps=s.id==='tfim'&&!validSteps(stepParam);
  if(s.id==='tfim')stepCount=badSteps?3:stepParam;
  const invalid=badSteps||raw!==null&&!validSize(s,n);
  const size=invalid?s.n:n;
  const method=['explicit','matrix'].includes(url.searchParams.get('backend'))?'matrix':
    s.id==='tfim'&&url.searchParams.get('backend')!=='swta'?'local':'swta';
  const shared=input?{code:input.get('q'),sigma:input.get('s')??''}:null;
  const viewTime=url.searchParams.get('view')==='time'&&!invalid&&!input&&s.id==='tfim';
  const viewAnf=url.searchParams.get('view')==='anf'&&!invalid&&(i>=0||!!input);
  const viewQpf=['qpf','desugar'].includes(url.searchParams.get('view'))&&!invalid&&!input&&i>=0;
  change(index,{size,method,shared,auto:!input&&!invalid&&i>=0&&!viewQpf&&!viewAnf&&!viewTime,write:false});
  if(viewTime)openTime(url.searchParams.get('slices')==='64'?64:16);
  else if(ising()&&url.searchParams.get('view')==='paper')showPaper(true);
  else if(viewAnf)inspect('anf');
  else if(viewQpf)inspect('syntax');
  if(stage&&url.searchParams.get('view')==='build')openAfterRun={token:revision,step:url.searchParams.get('step')||''};
  if(invalid){
    if(raw!==null)nField.value=raw;
    if(badSteps)stepsField.value=url.searchParams.get('steps');
    describe();
    render();
    toast('Choose a supported size. No formula was run.');
  }else if(i===-1)toast('Unknown example. No formula was run.');
}

function abandon(){
  revision++;openAfterRun=null;
  cancel();
  exportJob?.terminate();exportJob=null;
  stage='';benchmark=null;inspecting=false;
}
function clearReport(){
  last=null;lastMs=null;tab='result';key='T';
  panel.scrollTop=0;
  source.removeAttribute('aria-invalid');
  sigma.removeAttribute('aria-invalid');
  highlight();
}
function rememberDraft(){
  if(clean())drafts.delete(currentKey());
  else drafts.set(currentKey(),snapshot());
}
function change(index,{size,method,shared,auto=true,write=true}={}){
  abandon();
  if(dialog.open){closeAnf?.();closeAnf=null;dialog.close();dialog.classList.remove('anf-inspect','s3-inspect','construction');}
  const previous=current?.id;
  selected=(index+samples.length)%samples.length;
  const s=samples[selected];
  const chosen=size??lastSize.get(s.id)??s.n??2;
  current=s.generate?example(s,chosen):{...s,n:chosen,min:1};
  select.value=current.id;
  backend=method??(ising()&&previous!==current.id?'local':backend);
  if(!ising()&&backend==='local')backend='swta';
  stepsField.value=stepCount;
  lastSize.set(current.id,current.n);
  nField.min=current.min;nField.value=current.n;
  if(previous!==current.id){
    $('comparison').open=false;
    showPaper(false);
    document.title=ising()?'2D Ising quench · QuantumSMT solver':defaultTitle;
  }
  const fill=shared??drafts.get(currentKey())??current;
  source.value=fill.code;sigma.value=fill.sigma;
  if(shared)rememberDraft();
  source.scrollTop=0;sigma.scrollTop=0;
  clearReport();describe();
  if(write)syncURL();
  if(auto)run();else render();
}
function edited(){
  abandon();rememberDraft();clearReport();describe();syncURL();render();
}
source.addEventListener('input',edited);
sigma.addEventListener('input',edited);
nField.addEventListener('input',()=>{describe();render();});
function loadSize(){
  if(!validSize(current,nField.valueAsNumber)){nField.focus();return;}
  if(ising()){
    if(!validSteps(stepsField.valueAsNumber)){stepsField.focus();return;}
    stepCount=stepsField.valueAsNumber;
  }
  const size=nField.valueAsNumber;
  const keep=!clean()&&(!current.generate||example(samples[selected],size).code===current.code);
  change(selected,{size,shared:keep&&!drafts.has(draftKey(current.id,size,stepCount))?snapshot():undefined});
}
nField.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();loadSize();}};
$('run-size').onclick=loadSize;
stepsField.onkeydown=nField.onkeydown;
stepsField.oninput=()=>{describe();render();};

// A timing is usable only for the exact input pair and backend measured.
function timeKey(s,method){return JSON.stringify([s.id??current.id,s.n??2,s.code,s.sigma,method]);}
function record(s,method,reply){
  const {result,ms}=reply;
  if(result.status!=='CANCELLED'){
    times.set(timeKey(s,method),{status:result.status,ms});
    if(times.size>160)times.delete(times.keys().next().value);
  }
}
function controls(){
  const busy=!!stage;
  const used=busy||benchmark||inspecting;
  $('engine').className=loaded()?'ready':'';
  $('engine').querySelector('span').textContent=stage?stage+'…':benchmark?'Comparing sizes…':loaded()?'WebAssembly ready':'Local WebAssembly';
  $('run').innerHTML=busy||benchmark?icon('stop')+'Stop':icon('play')+'Run solver';
  $('run').classList.toggle('stop',!!(busy||benchmark));
  $('run').disabled=!!(sizePending()&&!used);
  $('shortcut').hidden=!!used;
  $('run').title=busy||benchmark?'Stop computation':'Run solver';
  $('anf').disabled=$('desugar').disabled=!!used||!!sizePending();
  $('accuracy').disabled=!!used||!!sizePending();
  for(const b of document.querySelectorAll('#backend button')){
    const m=b.dataset.engine, active=m===backend;
    b.setAttribute('aria-pressed',String(active));
    const row=times.get(timeKey(snapshot(),m));
    b.querySelector('span').textContent=active&&stage?stage+'…':row?
      row.status+(row.ms===null?'':' · '+formatTime(row.ms)):'Click to run';
    b.disabled=!!sizePending();
  }
}
function comparison(){
  if($('comparison').hidden)return;
  const sizes=[...new Set([...current.sizes,current.n])].sort((a,b)=>a-b);
  const rows=sizes.map(n=>{
    const sample=example(samples[selected],n);
    const a=times.get(timeKey(sample,'swta')), b=times.get(timeKey(sample,'matrix'));
    const cell=(method,t)=>{
      const running=benchmark?.n===n&&benchmark.method===method;
      const label=running?'Running':t?(t.ms===null?t.status:formatTime(t.ms)):'Run';
      return '<button data-size="'+n+'" data-method="'+method+'" aria-label="Run '+(method==='matrix'?'Explicit':'SWTA / WFA')+' for n = '+n+'"'+
        (benchmark||stage?' disabled':'')+'>'+esc(label)+'</button>';
    };
    const disagreement=validVerdict(a)&&validVerdict(b)&&a.status!==b.status;
    const answer=disagreement?'Conflict':validVerdict(a)?a.status:validVerdict(b)?b.status:'—';
    const disabled=benchmark||stage?' disabled':'';
    return '<div class="sweep-row'+(n===current.n?' selected':'')+'"><button data-size="'+n+'"'+disabled+'>'+n+'</button>'+
      '<span>2<sup>'+sample.qubits+'</sup></span>'+cell('matrix',b)+cell('swta',a)+
      '<span class="'+(disagreement?'conflict':'sw-'+answer)+'">'+answer+'</span></div>';
  });
  $('sweep').innerHTML='<div class="sweep-head"><small>Original formulas at each n. Select a size to view it. '+(drafts.size?'Saved edits stay separate.':'')+'</small>'+
    '<button data-action="measure"'+(stage?' disabled':'')+'>'+(benchmark?'Stop':'Run all')+icon(benchmark?'stop':'play')+'</button></div>'+
    '<div class="sweep-cols"><span>n</span><span>Basis size</span><span>Explicit</span><span>SWTA</span><span>Result</span></div>'+rows.join('');
}
async function compare(){
  if(benchmark){abandon();render();return;}
  if(stage||!current.generate||!clean())return;
  const token=++revision;
  const sizes=[...new Set([...current.sizes,current.n])].sort((a,b)=>a-b);
  for(const n of sizes){
    const sample=example(samples[selected],n);
    for(const method of ['swta','matrix']){
      benchmark={n,method};controls();comparison();
      const reply=await evaluate(method,sample);
      if(revision!==token)return;
      record(sample,method,reply);
      if(n===current.n&&method===backend){last=reply.result;lastMs=reply.ms;render();}
    }
  }
  benchmark=null;
  render();
}
function stop(){
  const single=!!stage;
  abandon();
  if(single)clearReport();
  render(single?'Computation stopped':'');
}
async function run(method=backend){
  if(sizePending()||dialog.open)return;
  abandon();clearReport();
  backend=method;
  const pair=snapshot(),token=revision;
  times.delete(timeKey(pair,method));
  const reply=await evaluate(method,pair,(progress,counts)=>{
    if(token!==revision)return;
    if(!counts||stage!==progress){stage=progress;render();}
    if(counts){
      const {done,total}=counts;
      const unit=counts.choices?'applications':'gates';
      const box=panel.querySelector('.waiting p');
      if(box&&method==='local'){
        box.textContent=counts.phase==='separator'?'Exact separator passes · '+done+' / '+total:done===total?'All operations read. Contracting the light cone and checking the interval…':'Reading the circuit · '+done.toLocaleString('en-US')+' / '+total.toLocaleString('en-US');
        return;
      }
      if(box)box.textContent=done===total?'All '+total.toLocaleString('en-US')+' '+unit+' complete. Checking for a positive direction…':
        done.toLocaleString('en-US')+' of '+total.toLocaleString('en-US')+' '+unit+' processed, working backward from B ('+Math.floor(done*100/total)+'%).';
    }
  });
  if(token!==revision)return;
  stage='';
  last=reply.result;lastMs=reply.ms;
  record(pair,method,reply);
  if(last.status==='ERROR'){
    const where=last.field==='sigma'?sigma:source;
    where.setAttribute('aria-invalid','true');
    const match=last.message?.match(/^(\d+):/);
    if(match&&where===source)highlight(Number(match[1]));
  }
  render();
  if(openAfterRun?.token===token&&last.automata&&last.gates?.execution!=='qpf-stream'){
    const step=openAfterRun.step;openAfterRun=null;
    inspect('construction',step);
  }
}
function explicitRun(method=backend){
  if(sizePending()){nField.focus();return;}
  run(method);
  if(matchMedia('(max-width:910px)').matches)document.querySelector('.output').scrollIntoView({block:'start'});
}
function render(idle=''){
  controls();comparison();
  const local=backend==='local';
  const details=local?!!last?.circuit:!!last?.trials;
  $('tab-matrices').textContent=local?'Automata':'Matrices';
  if(!details)tab='result';
  for(const b of tabs){
    const active=b.dataset.tab===tab;
    b.disabled=!details&&b.dataset.tab!=='result';
    b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;
  }
  panel.setAttribute('aria-labelledby','tab-'+tab);
  panel.setAttribute('aria-busy',String(!!stage));
  $('runtime').textContent=lastMs==null?'':formatTime(lastMs);
  if(stage){
    const title=stage==='Loading'?'Loading WebAssembly':stage==='Restarting'?'Restarting solver':'Solving the formula';
    $('summary').textContent=title;
    panel.innerHTML='<div class="waiting"><i class="spinner"></i><h3>'+title+'</h3><p>Rust and Z3 run locally in your browser.</p></div>';
  }else if(!last){
    const title=idle||'Ready to solve';
    $('summary').textContent=title;
    panel.innerHTML='<div class="waiting">'+icon('code')+'<h3>'+title+'</h3><p>'+(isTriple(source.value)?'Select QPF to inspect C = A − wp(P)(B), or run the solver directly.':'Run the solver on C with the constraint Σ.')+'</p></div>';
  }else{
    panel.innerHTML=local?isingResult(last,tab,clean()?current.steps:null):tab==='matrices'?matrices(last,key):tab==='trace'?trace(last):overview(last);
    $('summary').textContent=last.status+' '+(panel.querySelector('h3')?.textContent||'');
  }
}
function view(name){
  tab=name;render();panel.scrollTop=0;
  $('tab-'+name).focus({preventScroll:true});
}

function show(which) {
  $('dialog-title').textContent=which==='syntax'?'Program & QPF syntax':which==='about'?'Method & credits':'Matrix inspector';
  dialog.classList.toggle('wide',which==='matrix');
  dialogBody.innerHTML=which==='syntax'?syntax():which==='about'?credits():matrices(last,key,true);
  if(!dialog.open)dialog.showModal();
  dialogBody.scrollTop=0;
}
async function inspect(mode,initial=''){
  if(stage||benchmark||inspecting||dialog.open||sizePending())return;
  const anf=mode==='anf',syntaxView=mode==='syntax'||anf;
  if(!syntaxView&&(!last?.automata||last.gates?.execution==='qpf-stream'))return;
  const owner=last;
  $('dialog-title').textContent=anf?'Additive Normal Form (ANF) · §4.3':syntaxView?'Quantum Predicate Formula (QPF) · §3':'Build the SWTA & WFA';
  dialog.classList.add('wide',anf?'anf-inspect':syntaxView?'s3-inspect':'construction');
  dialogBody.innerHTML='<p role="status">'+(syntaxView?'Checking the formation rules…':'Building the automata from this QPF…')+'</p>';
  dialog.showModal();
  const token=++revision;
  inspecting=true;controls();
  const pair=snapshot();
  const {result,plan}=!syntaxView&&owner.buildCache?owner.buildCache:
    await evaluate(anf?'syntax':mode,anf?{...pair,sigma:''}:pair);
  if(token!==revision||!dialog.open)return;
  inspecting=false;controls();
  if(anf){
    closeAnf=mountAnf(dialogBody,result,plan,{
      ...pair,copy,download:(file,tag,gzip)=>download(current.id+(current.generate?'-'+pair.n:'')+'-anf'+tag+'.qpf'+(gzip?'.gz':''),file),
      run:()=>{dialog.close();explicitRun();}
    });
    return;
  }
  if(syntaxView)return showQpf(dialogBody,result,plan,{
    copy,download:(text,gzip)=>download(current.id+(text instanceof Blob?'-'+current.n:'')+'.qpf'+(gzip?'.gz':''),text),
    run:()=>{dialog.close();explicitRun();}
  });
  dialogBody.innerHTML='<div class="ac-root"></div>';
  if(result.status==='BUILT'){
    owner.buildCache={result,plan};
    mountWalkthrough(dialogBody.firstElementChild,{...owner,walkthrough:result},plan.source,initial);
  }else{
    dialogBody.firstElementChild.textContent=result.message||'The construction is unavailable for this input.';
  }
}
dialog.addEventListener('close',()=>{
  // A hash change can reopen the same dialog before its queued close
  // event fires. Only discard the view that has actually been closed.
  if(dialog.open)return;
  if(inspecting){abandon();controls();}
  closeAnf?.();closeAnf=null;
  dialog.classList.remove('wide','construction','s3-inspect','anf-inspect');
  dialogBody.replaceChildren();
});
async function copy(text){
  try {await navigator.clipboard.writeText(text);return true;}catch{
    const box=document.createElement('textarea');
    box.value=text;box.className='sr';(dialog.open?dialog:document.body).append(box);box.select();
    let ok=false;try{ok=document.execCommand('copy');}catch{}box.remove();
    if(!ok)toast('Clipboard unavailable. Select and copy the text manually.');
    return ok;
  }
}

function download(filename,content){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(content instanceof Blob?content:new Blob([content],{type:'text/plain;charset=utf-8'}));
  link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2500);
}
function sizesCSV(button){
  const g=last?.gates;
  if(!g||g.tape?.complete===false)return;
  const name=current.id+'-gate-sizes.csv';
  if(!g.tape||g.tape.count<=10000){
    return download(name,new Blob(Array.from(csvChunks(g),chunk=>chunk.text),{type:'text/csv'}));
  }
  if(exportJob){
    exportJob.terminate();exportJob=null;
    button.textContent='Download gate sizes';
    return;
  }
  const gzip=g.tape.count>500000&&!!globalThis.CompressionStream;
  const job=exportJob=new Worker('./qpf-export.js?v=tfim1',{type:'module'});
  button.textContent='Cancel export';
  function stop(){
    job.terminate();exportJob=null;
    button.textContent='Download gate sizes';
  }
  job.onmessage=({data})=>{
    if(job!==exportJob)return;
    if(data.file||data.error){
      stop();
      if(data.error)toast(data.error);
      else download(name+(gzip?'.gz':''),data.file);
    }else button.textContent='Cancel export · '+data.percent+'%';
  };
  job.onerror=()=>{if(job===exportJob){stop();toast('Unable to export gate sizes.');}};
  job.postMessage({gates:g,gzip});
}
function locate(line,column){
  const input=last?.field==='sigma'?sigma:source;
  const lines=input.value.split('\n');
  const start=lines.slice(0,line-1).reduce((s,l)=>s+l.length+1,0)+Array.from(lines[line-1]||'').slice(0,column-1).join('').length;
  input.focus();input.setSelectionRange(start,start+1);
  if(input===source)input.scrollTop=Math.max(0,($('highlight').children[line-1]?.offsetTop||0)-2*parseFloat(getComputedStyle(source).lineHeight));
}
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing&&!dialog.open){
    e.preventDefault();if(!stage&&!benchmark)explicitRun();
  }
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.dataset.jump){
    try{
      const plan=compile(source.value,current.n);
      const off=plan.locations[b.dataset.jump];
      source.focus();
      source.setSelectionRange(off,off);
      const line=source.value.slice(0,off).split('\n').length;
      source.scrollTop=Math.max(0,($('highlight').children[line-1]?.offsetTop||0)-parseFloat(getComputedStyle(source).lineHeight));
    }catch(e){toast(e.message);}
    return;
  }
  if(b.dataset.action==='desugar'){inspect('syntax');return;}
  if(b.dataset.insert){
    const field=b.closest('.sigma-box')?sigma:source;
    field.focus();field.setRangeText(b.dataset.insert,field.selectionStart,field.selectionEnd,'end');
    edited();return;
  }
  if(b.dataset.ising==='save'&&last?.circuit){
    saveJson('quench-'+current.n,{input:snapshot(),elapsed_ms:lastMs,output:last});
    return;
  }
  if(b.dataset.engine){syncMethod(b.dataset.engine);return;}
  if(b.dataset.size){
    change(selected,{size:Number(b.dataset.size),method:b.dataset.method||backend});
    if(!clean())toast('Your saved edits for this size are active.');
    return;
  }
  if(b.dataset.action==='construction'){inspect('construction');return;}
  if(b.hasAttribute('data-ac-trace')){dialog.close();view('trace');return;}
  if(b.dataset.action==='measure'){compare();return;}
  if(b.dataset.tab||b.dataset.view)view(b.dataset.tab||b.dataset.view);
  if(b.dataset.matrix){
    key=b.dataset.matrix;
    if(dialog.open)show('matrix');else render();
    (dialog.open?dialog:panel).querySelector('[data-matrix="'+key+'"]')?.focus({preventScroll:true});
  }
  if(b.dataset.error)locate(...b.dataset.error.split(',').map(Number));
  if(b.dataset.action==='syntax')show('syntax');
  if(b.dataset.action==='retry')explicitRun();
  if(b.dataset.action==='csv')sizesCSV(b);
  if(b.dataset.action==='apply'&&clean()){
    const edit=variation(current);
    source.value=edit.code;sigma.value=edit.sigma;
    edited();explicitRun();
  }
  if(b.dataset.action==='reset')$('restore').click();
  if(b.id==='expand')show('matrix');
});
function saveJson(name,data){
  download(name+'.json',JSON.stringify(data,null,2)+'\n');
}
function showPaper(open){
  $('ising-paper').hidden=!open;
  $('paper-toggle').setAttribute('aria-expanded',String(open));
}
$('paper-toggle').onclick=()=>showPaper($('ising-paper').hidden);
$('accuracy').onclick=()=>openTime();
function openTime(initialSlices=16){
  if(stage||benchmark||inspecting||dialog.open||sizePending())return;
  inspecting=true;
  controls();
  $('dialog-title').textContent='Time accuracy · 2D Ising quench';
  dialog.classList.add('wide');
  dialogBody.innerHTML=accuracyForm(current.n,clean()?current.steps:0);
  $('acc-slices').value=String(initialSlices);
  dialog.showModal();dialogBody.scrollTop=0;
  const form=$('acc-form'),result=$('acc-result'),button=$('acc-run');
  const read=()=>({n:$('acc-n').valueAsNumber,units:$('acc-time').value,slices:$('acc-slices').valueAsNumber});
  const clear=()=>{revision++;cancel();button.textContent='Check error';result.innerHTML='';};
  form.oninput=clear;
  form.onsubmit=async e=>{
    e.preventDefault();
    if(button.textContent==='Stop'){clear();return;}
    const spec=read();
    if(![spec.n,spec.slices].every(Number.isSafeInteger)||spec.n<2||spec.slices<1)return;
    const token=++revision;
    button.textContent='Stop';
    result.textContent='Enclosing the continuous and split evolutions…';
    const reply=await request('accuracy',JSON.stringify(spec),'');
    if(!dialog.open||token!==revision)return;
    button.textContent='Check error';
    result.innerHTML=accuracyOutput(reply.result);
    const save=$('acc-save');
    if(save)save.onclick=()=>saveJson('accuracy-'+spec.n+'-t'+spec.units+'-'+spec.slices,
      {input:spec,convention:'Z = +1 on zero input. For the all-down display, negate and exchange both endpoints of magnetization intervals.',output:reply.result});
  };
  const match=$('acc-match');
  if(match)match.onclick=()=>{
    clear();
    $('acc-n').value=current.n;
    $('acc-time').value=String(current.steps);
    $('acc-slices').value=current.steps;
    form.requestSubmit();
  };
  for(const b of dialogBody.querySelectorAll('[data-slices]')){
    b.onclick=()=>{clear();$('acc-slices').value=b.dataset.slices;form.requestSubmit();};
  }
  form.requestSubmit();
}
function syncMethod(method){
  if(sizePending())return;
  backend=method;
  if(!location.hash.startsWith('#q='))syncURL();
  explicitRun(method);
}
for(const [i,b] of tabs.entries()) b.onkeydown=e=>{
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
  const target=tabs[(i+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length];
  if(!target.disabled){e.preventDefault();view(target.dataset.tab);}
};
$('scale-link').onclick=()=>change(current.ref?firstAlgorithm:0,{method:'swta'});
$('syntax').onclick=()=>show('syntax');
$('about').onclick=()=>show('about');
$('desugar').onclick=()=>inspect('syntax');
$('anf').onclick=()=>inspect('anf');
$('close').onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}};
select.onchange=()=>change(select.selectedIndex);
$('prev').onclick=()=>change(selected-1);
$('next').onclick=()=>change(selected+1);
$('run').onclick=()=>stage||benchmark?stop():explicitRun();
$('restore').onclick=()=>{drafts.delete(currentKey());change(selected);};
$('copy').onclick=async()=>{if(await copy(source.value))toast(isTriple(source.value)?'Hoare triple copied':'QPF C copied');};
$('copy-sigma').onclick=async()=>{if(await copy(sigma.value))toast('Constraint Σ copied');};
$('share').onclick=async()=>{
  const url=shareURL(true);
  if(url.href.length>65536){toast('This link would be too long. Download both inputs separately.');return;}
  if(await copy(url.href))toast('Link copied with both inputs');
};
$('save').onclick=()=>download(current.id+(isTriple(source.value)?'.txt':'.qpf'),source.value);
$('save-sigma').onclick=()=>download(current.id+'.sigma',sigma.value);
window.addEventListener('hashchange',readURL);
labels();readURL();

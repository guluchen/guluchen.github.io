import {samples,variation} from './cases.js';
import {L,setLanguage,esc,icon,overview,trace,matrices,syntax,credits} from './render.js';

const $=id=>document.getElementById(id);
const source=$('source'), select=$('examples'), panel=$('panel'), dialog=$('dialog');
const browserZh=navigator.language?.toLowerCase().startsWith('zh');
let pref;
try { pref=localStorage.getItem('quantumsmt.lang'); } catch {}
let zh=(new URLSearchParams(location.search).get('lang')||pref||(browserZh?'zh':'en'))==='zh';
let selected=0, tab='result', key='T', stage='idle', elapsed=null;
let last=null, tested='', worker=null, engineReady=false, seq=0, timer, toastTimer;
const drafts=new Map();
const t=pair=>pair[zh?1:0];
const tabs=Array.from(document.querySelectorAll('[data-tab]'));
const file=()=>samples[selected];
const title=(element,text)=>{element.title=text;element.setAttribute('aria-label',text);};
const busy=()=>stage==='loading'||stage==='solving';
const mac=/Mac|iPhone|iPad/.test(navigator.platform);
$('shortcut').textContent=mac?'⌘ ↵':'Ctrl ↵';
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent=message;
  $('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,2600);
}
function labels() {
  setLanguage(zh);
  document.documentElement.lang=zh?'zh-Hant':'en';
  document.querySelectorAll('[data-en]').forEach(e=>e.textContent=zh?e.dataset.zh:e.dataset.en);
  $('language').querySelector('span').textContent=L('繁中','EN');
  $('language').lang=L('zh-Hant','en');
  const labels={prev:L('Previous example','上一個範例'),next:L('Next example','下一個範例'),restore:L('Restore this example','還原這個範例'),copy:L('Copy formula','複製公式'),save:L('Download .qpf','下載 .qpf'),share:L('Copy link including the formula','複製包含公式的分享連結'),close:L('Close','關閉')};
  for(const [id,text] of Object.entries(labels)) title($(id),text);
  select.replaceChildren();
  let group;
  samples.forEach((s,i)=>{
    if(!i||!!samples[i-1].ref!==!!s.ref){
      group=document.createElement('optgroup');
      group.label=s.ref?L('From Mingsheng Ying’s paper','應明生教授的論文範例'):L('Additional exercises','延伸練習');
      select.append(group);
    }
    group.append(new Option((s.ref?s.ref+' · ':'')+t(s.name),s.id));
  });
  describe();
  render();
}
function describe() {
  const s=file(), edited=source.value!==s.code;
  select.value=s.id;
  $('dirty').hidden=!edited;
  $('dirty').textContent=L('Modified','已修改');
  $('question').textContent=edited?L('Custom formula based on the selected example.','已修改範例，將求解編輯器內的公式。'):t(s.question);
  $('tip').innerHTML=edited?
    esc(L('Edits stay in this tab when you switch examples.','在此分頁切換範例會保留你的修改。'))+
      ' <button class="textbtn" data-action="reset">'+L('Restore original','還原原式')+icon('reset')+'</button>':
    '<strong>'+L('Try it','試一試')+'</strong> '+esc(t(s.try))+' <code>'+esc(s.edit)+'</code> '+esc(t(s.effect))+
      ' <button class="textbtn" data-action="apply">'+L('Apply &amp; run','套用並求解')+icon('right')+'</button>';
}
function highlight(errorLine) {
  const lines=source.value.split('\n');
  $('highlight').innerHTML=lines.map((line,i)=>{
    const parts=line.match(/#[^\n]*|[a-zA-Z_]\w*|\d+(?:[.\/]\d+)?|<=|>=|==|&&|\|\||[^]/gu)||[];
    const html=parts.map(tok=>{
      let cls='';
      if(tok.startsWith('#'))cls='comment';
      else if(/^(assume|let|check)$/.test(tok))cls='kw';
      else if(/^(H|CNOT|CZ|SWAP|X|Y|Z|S|T|M0|M1|I)$/.test(tok))cls='op';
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
  change(Math.max(0,samples.findIndex(s=>s.id===hash)),false);
}
function engineState(){
  const mode=busy()?stage==='loading'?L('Loading WebAssembly…','載入 WebAssembly…'):L('Solving locally…','本機求解中…'):engineReady?L('WebAssembly ready','WebAssembly 就緒'):L('Local WebAssembly','本機 WebAssembly');
  $('engine').className=engineReady?'ready':'';
  $('engine').querySelector('span').textContent=mode;
  $('run').innerHTML=busy()?icon('stop')+L('Stop','停止'):icon('play')+L('Run solver','執行求解');
  $('run').classList.toggle('stop',busy());
  $('shortcut').hidden=busy();
  title($('run'),busy()?L('Stop computation','取消求解'):L('Run solver','執行求解'));
}
function dispose(){
  if(worker)worker.terminate();
  worker=null;engineReady=false;seq++;clearTimeout(timer);
}
function fail(msg) {
  dispose();
  stage='done';tested=source.value;
  last={status:'UNKNOWN',message:msg};
  render();
}
function initWorker(){
  const instance=new Worker('./worker.js');
  worker=instance;
  const connectionError=()=>fail(L('WebAssembly could not load. Check the connection or browser support, then run again.','WebAssembly 無法載入。請檢查連線與瀏覽器支援，再重新求解。'));
  instance.onerror=()=>{ if(instance===worker) connectionError(); };
  instance.onmessage=({data:d})=>{
    if(instance!==worker)return;
    if(d.type==='ready'){engineReady=true;return;}
    if(d.type==='load-error'){connectionError();return;}
    if(d.id!==seq)return;
    if(d.type==='worker-error'){
      fail(L('The WebAssembly calculation stopped before returning a verdict. Try a smaller formula.','WebAssembly 未完成求解，請嘗試較小的公式。'));
    }else if(d.type==='started'){
      clearTimeout(timer);
      timer=setTimeout(()=>fail(L('Demo limit: 20 seconds per solve. Try fewer terms.','已達示範版的 20 秒上限，請減少項數。')),20000);
      stage='solving';render();
    }else if(d.type==='done'){
      clearTimeout(timer);
      stage='done';last=d.result;elapsed=d.ms;
      const match=last.message?.match(/^(\d+):(\d+):/);
      highlight(match?Number(match[1]):undefined);
      render();
    }
  };
}
function stop(){
  dispose();last=null;elapsed=null;stage='stopped';render();
}
function run(){
  if (busy())return;
  tested=source.value;tab='result';key='T';last=null;elapsed=null;
  stage=engineReady?'solving':'loading';highlight();render();
  panel.scrollTop=0;
  try{
    if(!worker)initWorker();
    timer=setTimeout(()=>fail(L('The engine took too long to load. Try again.','載入時間過長，請重新執行。')),90000);
    worker.postMessage({id:++seq,source:tested});
  }catch{fail(L('This browser could not start the WebAssembly worker.','此瀏覽器無法啟動 WebAssembly 背景執行緒。'));}
}
function explicitRun(){
  run();
  if(matchMedia('(max-width:910px)').matches){
    document.querySelector('.output').scrollIntoView({block:'start'});
  }
}
function render(){
  engineState();
  const usable=!!last?.trials && tested===source.value;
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
    const msg=stage==='loading'?L('Loading solver','正在載入求解器'):L('Solving the formula','正在求解公式');
    $('summary').textContent=msg;
    panel.innerHTML='<div class="waiting"><i class="spinner"></i><h3>'+msg+'</h3><p>'+L('Rust and Z3 run locally in WebAssembly.','Rust 和 Z3 都在本機 WebAssembly 執行。')+'</p></div>';
  }else if(stage!=='done'||tested!==source.value){
    const title=stage==='stopped'?L('Computation stopped','求解已停止'):L('Ready to solve','準備求解');
    $('summary').textContent=title;
    panel.innerHTML='<div class="waiting">'+icon('code')+'<h3>'+title+'</h3><p>'+L('Run the solver to check your current formula.','按「執行求解」檢查編輯器內的公式。')+'</p></div>';
  }else{
    panel.innerHTML=tab==='result'?overview(last):tab==='trace'?trace(last):matrices(last,key);
    $('summary').textContent=last.status+' '+(panel.querySelector('h3')?.textContent||'');
  }
}
function view(name){
  tab=name;render();panel.scrollTop=0;
  $('tab-'+name).focus({preventScroll:true});
}
function show(which) {
  $('dialog-title').textContent=which==='syntax'?L('QPF syntax','QPF 語法'):which==='about'?L('Method & credits','方法與出處'):L('Matrix inspector','矩陣檢視');
  dialog.classList.toggle('wide',which==='matrix');
  $('dialog-body').innerHTML=which==='syntax'?syntax():which==='about'?credits():matrices(last,key,true);
  if(!dialog.open)dialog.showModal();
  $('dialog-body').scrollTop=0;
}
async function copy(text){
  try {await navigator.clipboard.writeText(text);return true;}catch{
    const box=document.createElement('textarea');
    box.value=text;box.className='sr';document.body.append(box);box.select();
    let ok=false;try{ok=document.execCommand('copy');}catch{}box.remove();
    if(!ok)toast(L('Clipboard unavailable. Select and copy the text manually.','無法存取剪貼簿，請手動選取並複製。'));
    return ok;
  }
}
source.addEventListener('input',()=>{
  if(busy())dispose();
  if(source.value===file().code)drafts.delete(file().id);else drafts.set(file().id,source.value);
  if(location.hash.startsWith('#q='))history.replaceState(null,'','#'+file().id);
  stage=last&&tested===source.value?'done':'idle';
  highlight();describe();render();
});
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing&&!dialog.open){
    e.preventDefault();if(!busy()) explicitRun();
  }
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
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
$('syntax').onclick=()=>show('syntax');
$('about').onclick=()=>show('about');
$('close').onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}};
$('language').onclick=()=>{
  zh=!zh;
  try{localStorage.setItem('quantumsmt.lang',zh?'zh':'en');}catch{}
  const url=new URL(location.href);
  url.searchParams.set('lang',zh?'zh':'en');history.replaceState(null,'',url);
  labels();
};
select.onchange=()=>change(select.selectedIndex);
$('prev').onclick=()=>change(selected-1);
$('next').onclick=()=>change(selected+1);
$('run').onclick=()=>busy()?stop():explicitRun();
$('restore').onclick=()=>{drafts.delete(file().id);change(selected);};
$('copy').onclick=async()=>{if(await copy(source.value))toast(L('Formula copied','已複製公式'));};
$('share').onclick=async()=>{
  const url=new URL(location.href);
  url.hash=source.value===file().code?file().id:new URLSearchParams({q:source.value,e:file().id}).toString();
  if (source.value.length>16384){toast(L('Too long for sharing. Download the QPF file instead.','內容超出分享上限，請下載 QPF 檔。'));return;}
  if(await copy(url.href))toast(L('Link copied with the current formula','已複製包含目前公式的連結'));
};
$('save').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([source.value],{type:'text/plain;charset=utf-8'}));
  link.download=file().id+'.qpf';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2000);
};
window.addEventListener('hashchange',readURL);
labels();readURL();

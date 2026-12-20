import {esc,icon} from './render.js?v=gt1';
import {observation,covers,actionName,sizeProfile,pathChange} from './gate-data.js?v=gt1';

const fmt=new Intl.NumberFormat('en-US').format;
const PAGE=12;
const positive=t=>/^\d+$/.test(t)&&Number.isSafeInteger(+t)?+t:0;
const actionButton=(id,text)=>'<button type="button" class="secondary" data-nav="'+id+'">'+text+'</button>';
const fact=(label,value)=>'<div><span>'+label+'</span><strong>'+value+'</strong></div>';

function intro(h,t,n){
  const transfers=t.transfers?' and '+fmt(t.transfers)+' transfers':'';
  return `<div class="gs-top"><div class="gs-stats">
    ${fact('Qubits',fmt(n))}${fact('Gate actions',fmt(t.applied))}${fact('Peak total rules',fmt(h.peak))}${fact('Final rules',fmt(h.final))}
    </div><p>${fmt(t.applied)} gate actions${transfers} in backward order. Each step acts on one vector vᵢ in J.</p></div>
    <div class="gs-controls">
      <form id="gs-jump" novalidate>
        <label for="gs-step">Step</label>
        <input type="text" pattern="[0-9]*" inputmode="numeric" enterkeyhint="go" id="gs-step" autocomplete="off">
        <span>of ${fmt(h.count)}</span><button type="submit" class="gs-primary">Go</button>
      </form>
      <div class="gs-links">${actionButton('first','First')}${actionButton('peak','Peak')}${actionButton('last','Last')}${actionButton('export',icon('download')+'CSV')}</div>
    </div>
    <p id="gs-alert" role="status" hidden></p>
    <div class="gs-current">
      <div class="gs-stepper">
        <button class="secondary" data-nav="back-one" aria-label="Previous step">${icon('left')}</button>
        <span>Each path stores one rule per qubit</span>
        <button class="secondary" data-nav="next-one" aria-label="Next step">${icon('right')}</button>
      </div>
      <div id="gs-focus" aria-live="polite"></div>
    <details id="gs-rule-help">
      <summary>What counts as one rule?</summary>
      <p>Each vector is stored as a sum of product states. We call each stored product state a path. Each path stores a pair of weights (w₀, w₁) for every qubit. The pair tells us how much amplitude goes to the 0 and 1 branches. Both branches continue to the same next level.</p>
      <p>For example, (|000⟩ + |111⟩)/√2 uses two paths. Here are all six stored rule positions.</p>
      <table class="gs-example" aria-label="Six binary rule positions in a three-qubit vector">
        <thead><tr><th>Path</th><th>Qubit 1</th><th>Qubit 2</th><th>Qubit 3</th></tr></thead>
        <tbody><tr><th>|000⟩</th><td>(1, 0)</td><td>(1, 0)</td><td>(1, 0)</td></tr>
        <tr><th>|111⟩</th><td>(0, 1)</td><td>(0, 1)</td><td>(0, 1)</td></tr></tbody>
      </table>
      <p>2 paths × 3 qubits = <strong>6 rules</strong>. The same pair can occur in many positions. Each position stores a one-byte rule ID. The coefficient 1/√2 is kept separately for each path.</p>
      <p>Applying X to qubit 2 swaps the weights in just the middle column. The two paths now represent |010⟩ and |101⟩. Two positions changed and <strong>all six are still stored</strong>.</p>
      <p>A product path can describe many bit strings. For example, |+⟩⊗|+⟩⊗|+⟩ uses one path with three (1/√2, 1/√2) rules, covering all eight bit strings.</p>
    </details>
    </div>
    <div class="gs-toolbar">
      <div id="gs-scope" role="group" aria-label="Size shown in the table">
        <button data-scope="all" aria-pressed="true">All vectors so far</button>
        <button data-scope="active" aria-pressed="false">This vector</button>
      </div>
      <div class="gs-links" id="gs-changes">
        <button class="secondary" data-nav="back-change" aria-label="Previous path count change">${icon('left')}</button>
        <span>${fmt(h.changes)} path change${h.changes===1?'':'s'}</span>
        <button class="secondary" data-nav="next-change" aria-label="Next path count change">${icon('right')}</button>
      </div>
    </div>
    <div id="gs-chart"></div>
    <div class="gs-table">
      <table aria-label="SWTA after each action">
        <thead><tr><th>Step</th><th>Action</th><th class="gs-paths">Paths</th><th class="gs-states">States</th><th>Binary rules</th><th class="gs-edges">Nonzero edges</th></tr></thead>
        <tbody id="gs-rows"></tbody>
      </table>
    </div>
    <div class="gs-foot">${actionButton('prev',icon('left')+'Previous')}<span id="gs-page"></span>${actionButton('next','Next'+icon('right'))}</div>
    <details id="gs-explain"><summary>How to read these counts</summary>
      ${copySummary(h,n)}
      <p><strong>Why can a large circuit run quickly?</strong> H, X and other local Clifford gates update one position per path in the current vector. This preserves distinct paths, so reduction needs no full comparison. Gates that split paths and transfers can require copying and comparing whole paths. MCZ can inspect all n qubits. A small number of paths keeps many steps cheap. No amplitude array of length 2ⁿ is built.</p>
      <p><strong>Binary rules</strong> counts all stored rule positions after reduction. <strong>States</strong> counts one state per stored position plus one implicit shared terminal. Each rule has one or two <strong>nonzero edges</strong>, depending on its pair of weights. These are counts for the stored paths before any global minimization. Scalar root weights, the weight automaton, memory overhead and the G, D and T matrices are excluded.</p>
      <p><strong>All vectors so far</strong> includes the vector updated in that row and all previously completed vectors. A vector can be built without applying a gate. If this happens after the last step, the final count differs from the last row. The Peak button finds the first step with the highest total across all vectors.</p>
      <p>Each action starts with the current vector, applies the indicated operation, then merges identical paths and drops zeros. A transfer can discard paths inside the kernel. A path change compares the first and last counts. MCZ counts as one multi-qubit gate.</p>
      <p>The displayed solve time includes recording each action. Table rendering and CSV export happen later. Runs of records with constant or linearly changing fields are stored together only after checking each record. ${h.captured===h.count?'This solve retained all '+fmt(h.count)+' observations in '+fmt(h.runs)+' runs.':'This irregular program uses windows. Additional windows replay the same gate sequence without changing the verdict or the solve time.'}</p>
      <p><a href="./loop-history.rs.txt?v=gt1" target="_blank" rel="noopener">Recording code</a> · <a href="./loop-columns.rs.txt?v=gt1" target="_blank" rel="noopener">SWTA kernel</a> · <a href="./loop-stream.rs.txt?v=gt1" target="_blank" rel="noopener">Reverse traversal</a></p>
    </details>`;
}

// Ordinary gate kernels only add one path by cloning an existing path.
// MCZ can allocate a fresh all-ones path, and transfers can remove paths.
// Use the path count before reduction, so a later merge cannot hide a copy.
function cost(r,n){
  if(r.code===12)return 'Transfer on one qubit per path. No path copies. Surviving paths are compared for reduction.';
  if(r.code===9)return 'MCZ may inspect all '+fmt(n)+' qubits per path. '+(r.raw>r.before?'It allocated a new all-ones path.':'No new path was allocated.');
  const copies=r.raw-r.before;
  if(copies)return 'This gate copied '+fmt(copies)+' full path'+(copies>1?'s':'')+
    ' ('+fmt(copies*n)+' rule bytes) before reduction.';
  if(!r.before)return 'This vector has no paths to update.';
  const k=(r.j?2:1)*r.before;
  return 'This gate addresses '+(r.j?'up to ':'')+fmt(k)+' rule position'+(k===1?'':'s')+
    ' across '+fmt(r.before)+' path'+(r.before===1?'':'s')+'. No path copies.';
}
function copySummary(h,n){
  if(h.captured!==h.count)return '';
  let splits=0,copies=0;
  for(const lane of h.lanes)for(const run of lane){
    const [,steps,code,,,paths]=run;
    if(code===9||code===12||paths[1]<=paths[0])continue;
    splits+=steps;
    copies+=(paths[1]-paths[0])*steps;
  }
  return `<p><strong>Full path copies</strong> in this run occurred at ${fmt(splits)} of ${fmt(h.count)} steps. They copied ${fmt(copies)} path${copies===1?'':'s'} × ${fmt(n)} rule bytes = ${fmt(copies*n)} bytes. This counts the new paths created by splitting, before any merges. It excludes initialization, comparisons, MCZ scans and the final inner products.</p>`;
}

function selected(r,n){
  const op=r.ordinal?'Gate '+fmt(r.ordinal):'Transfer';
  const prev=r.live-r.slots;
  const multiplication=k=>fmt(k)+' path'+(k===1?'':'s')+' × '+fmt(n)+' qubit'+(n===1?'':'s');
  const v='v<sub>'+r.column+'</sub>';
  const tally=(title,explanation,value)=>`<div><span>${title}</span><small>${explanation}</small><strong>${fmt(value)}</strong></div>`;
  return `<div class="gs-row-title"><span>Step ${fmt(r.step)}${r.step===r.ordinal?'':' · '+op} · Vector ${v}</span><strong>${esc(actionName(r))}</strong></div>
    <div class="gs-change"><span>Paths in ${v} before ${r.ordinal?'gate':'transfer'} → after ${r.ordinal?'gate':'transfer'} → after reduction</span>
      <strong>${[r.before,r.raw,r.after].join(' → ')}</strong></div>
    <div class="gs-tally">
      ${tally('Rules in this vector',multiplication(r.after),r.slots)}
      ${tally('Rules in earlier vectors',prev?multiplication(prev/n):'None stored yet',prev)}
      ${tally('Total rules stored',fmt(r.slots)+' + '+fmt(prev),r.live)}
    </div>
    <div class="gs-note">All vectors so far · ${fmt(r.live+1)} states · ${fmt(r.liveEdges)} nonzero edges</div>
    <div class="gs-work">${esc(cost(r,n))}</div>`;
}
function plot(h,live,step){
  const bins=sizeProfile(h,live,128);
  const max=Math.max(1,...bins), w=bins.length;
  const pos=(step-h.first+0.5)/h.captured*w;
  const path=bins.map((v,i)=>'M'+i+' 40v-'+Math.max(0,39*v/max).toFixed(2)+'h1V40z').join('');
  const graph=`<svg viewBox="0 0 ${w} 42" preserveAspectRatio="none" aria-hidden="true">
     <path d="${path}" stroke="none" fill="#a7dece"/>
     <path d="M${pos} 0V42" stroke="#9e4510" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
  return `<div class="gs-chart-note"><span>${live?'Total':'Vector'} rules · ${h.captured>w?'maximum per interval':'each step'}</span><span>Peak ${fmt(Math.max(...bins))}</span></div>
    <div class="gs-timeline">${graph}<input id="gs-position" type="range" step="1" min="${h.first}" max="${h.first+h.captured-1}" value="${step}" aria-label="Select execution step"></div>`;
}

function rowHTML(r,n,live,focus){
  const slots=live?r.live:r.slots;
  const paths=r.before===r.after?String(r.after):r.before+' → '+r.after;
  return `<tr data-step="${r.step}" ${focus?'aria-current="step"':''}>
    <td><button type="button" aria-label="Inspect step ${fmt(r.step)}">${fmt(r.step)}</button></td>
    <td><span class="gs-v">v<sub>${r.column}</sub></span><code>${esc(actionName(r))}</code>
      <small>${fmt(slots/n)} paths · ${fmt(slots+1)} states</small></td>
    <td class="gs-paths">${live?fmt(slots/n):paths}</td>
    <td class="gs-states">${fmt(slots+1)}</td>
    <td>${fmt(slots)}</td>
    <td class="gs-edges">${fmt(live?r.liveEdges:r.edges)}</td></tr>`;
}

function exportHTML(h){
  const zip=typeof CompressionStream==='function';
  const limit=zip?h.count:Math.min(h.count,1000000);
  return `<details id="gs-save"><summary>${icon('download')}Export CSV</summary>
    <p>One row per step, including the gate index, column, sites, path counts and sizes for the current vector (active) and all vectors so far (live). Transfers have a blank gate index. MCZ lists the first and last sites.</p>
    <form id="gs-range" novalidate>
      <label>From <input id="gs-from" inputmode="numeric" value="1"></label>
      <label>Through <input id="gs-to" inputmode="numeric" value="${limit}"></label>
      <label ${zip?'':'hidden'}><input type="checkbox" id="gs-compress" ${zip&&limit>100000?'checked':''}> Gzip</label>
      <button type="submit" class="gs-primary" id="gs-download">Download</button>
      <button type="button" class="secondary" id="gs-cancel" hidden>Cancel</button>
    </form>
    <p class="gs-export-note" aria-live="polite"><span id="gs-progress"></span> <a id="gs-file" hidden>Save file</a></p>
  </details>`;
}

// A second worker is needed only if a very irregular input could not fit
// into the bounded log sent with the solve. Never reuse the benchmark worker.
function replay(source,first,total,signal){
  return new Promise((resolve,reject)=>{
    const w=new Worker('./worker.js?v=gt1');
    const done=(error,value)=>{
      clearTimeout(timer);
      signal.removeEventListener('abort',stop);
      w.terminate();
      if(error)reject(Error(error));else resolve(value);
    };
    const stop=()=>done('Cancelled');
    const timer=setTimeout(()=>done('Could not load the requested window. Try again.'),90000);
    signal.addEventListener('abort',stop,{once:true});
    w.onmessage=({data})=>{
      if(data.type==='ready'||data.type==='started')return;
      const h=data.result;
      if(data.type==='done'&&h?.count===total&&h.first===first&&covers(h,first))done(null,h);
      else done(h?.message||'The requested trace window was unavailable.');
    };
    w.onerror=()=>done('Unable to start the replay worker.');
    w.postMessage({id:'gate-window',backend:'gate-window',source,first});
  });
}


function setupExport(el,h,n,source,signal){
  const $=s=>el.querySelector(s);
  const form=$('#gs-range'), file=$('#gs-file'), progress=$('#gs-progress');
  const cancel=$('#gs-cancel');
  let job=null;
  function cleanup(){
    if(file.hasAttribute('href')){
      URL.revokeObjectURL(file.href);
      file.removeAttribute('href');
      file.hidden=true;
    }
  }
  function stop(message){
    job?.controller.abort();
    job?.worker.terminate();
    job=null;
    cancel.hidden=true;
    for(const f of form.elements)f.disabled=false;
    progress.textContent=message;
  }
  signal.addEventListener('abort',()=>{stop('');cleanup();},{once:true});
  cancel.onclick=()=>stop('Export cancelled.');
  form.onsubmit=e=>{
    e.preventDefault();
    if(job)return;
    cleanup();
    const first=positive($('#gs-from').value.trim()),last=positive($('#gs-to').value.trim());
    const gzip=$('#gs-compress').checked;
    if(!first||first>last||last>h.count)return stop('Choose an ordered range between 1 and '+fmt(h.count)+'.');
    const total=last-first+1;
    if(!gzip&&total>1000000)return stop('Choose up to 1,000,000 rows per plain CSV'+(typeof CompressionStream==='function'?' or enable Gzip.':'.'));
    let w;
    try{w=new Worker('./gate-export.js?v=gt1',{type:'module'});}
    catch{return stop('This browser could not start the export worker.');}
    const controller=new AbortController();
    job={controller,worker:w};
    progress.textContent='Preparing '+fmt(total)+' rows…';
    for(const f of form.elements)f.disabled=f!==cancel;
    cancel.hidden=false;
    w.onerror=()=>{if(w===job?.worker)stop('Cannot export this range. Try a smaller range.');};
    w.onmessage=async({data})=>{
      if(w!==job?.worker)return;
      if(data.need){
        try{
          const next=await replay(source,data.need,h.count,controller.signal);
          if(w===job?.worker)w.postMessage({window:next});
        }catch(error){if(w===job?.worker)stop(error.message);}
      }else if(data.rows){
        progress.textContent=fmt(data.rows)+' of '+fmt(total)+' rows prepared…';
      }else if(data.blob){
        stop(fmt(total)+' rows · '+fmt(data.blob.size)+' bytes.');
        file.href=URL.createObjectURL(data.blob);
        file.download='swta-'+n+'q-steps-'+first+'-'+last+'.csv'+(gzip?'.gz':'');
        file.hidden=false;
        file.click();
      }else stop(data.error||'Unable to export this range.');
    };
    w.postMessage({history:h,n,first,last,gzip});
  };
}


export function mountGateSizes(container,result,source,initial){
  const t=result.program.loop,h=t.history,n=result.n;
  const root=document.createElement('div');
  root.className='gs-root';
  root.innerHTML=intro(h,t,n)+exportHTML(h);
  container.replaceChildren(root);
  const $=s=>root.querySelector(s);
  const nav=key=>$('[data-nav="'+key+'"]');
  const lifetime=new AbortController();
  let replaying=null, windowLog=h, live=true, focus=0, start=0;
  let previous=null, next=null;
  const alert=msg=>{
    $('#gs-alert').textContent=msg;
    $('#gs-alert').hidden=!msg;
  };
  const fit=number=>Math.min(h.count,Math.max(1,number));
  async function display(step,page){
    replaying?.abort();
    replaying=null;
    step=fit(step);
    const left=Math.max(1,Math.min(h.count-PAGE+1,page??step-2));
    const right=Math.min(left+PAGE-1,h.count);
    alert('');
    const enough=log=>covers(log,left)&&covers(log,right);
    if(!enough(windowLog)){
      if(enough(h))windowLog=h;
      else{
        alert('Loading steps '+fmt(left)+'–'+fmt(right)+' in a separate worker…');
        const request=replaying=new AbortController();
        try{
          const extra=await replay(source,Math.max(1,left-1000),h.count,request.signal);
          if(request.signal.aborted)return;
          if(!enough(extra))throw Error('These steps could not be reconstructed.');
          windowLog=extra;
          alert('');
        }catch(e){if(!request.signal.aborted)alert(e.message);return;}
        finally{if(replaying===request)replaying=null;}
      }
    }
    focus=step;
    start=left;
    $('#gs-step').value=String(step);
    $('#gs-focus').innerHTML=selected(observation(windowLog,step),n);
    const rows=[];
    for(let i=start;i<=right;i++)rows.push(rowHTML(observation(windowLog,i),n,live,i===step));
    $('#gs-rows').innerHTML=rows.join('');
    $('#gs-chart').innerHTML=plot(windowLog,live,focus);
    $('#gs-position').onchange=e=>display(+e.target.value);
    $('#gs-page').textContent=fmt(start)+'–'+fmt(right);
    nav('peak').title='First step with the highest total across all vectors';
    nav('prev').disabled=start===1;
    nav('back-one').disabled=focus===1;
    nav('next-one').disabled=focus===h.count;
    nav('next').disabled=right===h.count;
    previous=pathChange(windowLog,step,-1);
    next=pathChange(windowLog,step,1);
    nav('back-change').disabled=previous===null;
    nav('next-change').disabled=next===null;
    const last=windowLog.first+windowLog.captured-1;
    $('#gs-changes span').textContent=windowLog.captured===h.count?
      fmt(h.changes)+' path change'+(h.changes===1?'':'s'):'Changes in window';
    if(windowLog.captured!==h.count){
      $('.gs-chart-note span').textContent=(live?'Total':'Vector')+' · steps '+fmt(windowLog.first)+'–'+fmt(last);
    }
    for(const b of root.querySelectorAll('[data-scope]'))b.setAttribute('aria-pressed',String((b.dataset.scope==='all')===live));
  }
  $('#gs-jump').onsubmit=e=>{
    e.preventDefault();
    const step=positive($('#gs-step').value.trim().replaceAll(',',''));
    if(!step||step>h.count)return alert('Enter a step from 1 through '+fmt(h.count)+'.');
    display(step);
  };
  root.onclick=e=>{
    const b=e.target.closest('button'),row=e.target.closest('tr[data-step]');
    if(row){
      display(+row.dataset.step,start);
      if($('#gs-focus').getBoundingClientRect().top<container.getBoundingClientRect().top){
        $('.gs-current').scrollIntoView({block:'start'});
      }
      return;
    }
    if(!b||b.disabled)return;
    if(b.dataset.scope){live=b.dataset.scope==='all';display(focus,start);return;}
    switch(b.dataset.nav){
      case 'back-one':display(focus-1);break;
      case 'next-one':display(focus+1);break;
      case 'first':display(1);break;
      case 'last':display(h.count);break;
      case 'peak':display(h.peakStep||1);break;
      case 'back-change':if(previous!==null)display(previous);break;
      case 'next-change':if(next!==null)display(next);break;
      case 'prev':display(Math.max(1,start-PAGE),start-PAGE);break;
      case 'next':display(start+PAGE,start+PAGE);break;
      case 'export':$('#gs-save').open=true;$('#gs-save').scrollIntoView({block:'end'});break;
    }
  };
  setupExport(root,h,n,source,lifetime.signal);
  display(positive(initial)||1);
  return ()=>{lifetime.abort();replaying?.abort();root.remove();};
}

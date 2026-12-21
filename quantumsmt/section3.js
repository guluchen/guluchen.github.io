// A read-only view of the checked Rust syntax DAG. Input IDs remain
// zero-based so they agree with the native syntax command.
import {coreChunks} from './unfold.js?v=ds1';
import {esc,icon} from './render.js?v=ds1';

const set=items=>items.length?'{'+items.join(', ')+'}':'∅';
const rules=['','Atom','Scalar multiplication','Tensor','Addition','Transfer','Gate','Measurement'];
function notation(n){
  const refs=n.inputs.map(i=>'#'+i);
  switch(n.rule){
    case 1:return n.bit+'_'+n.qubit;
    case 2:return n.coefficient+' · '+refs[0];
    case 3:return refs.join(' ⊗ ');
    case 4:return refs.join(' + ');
    case 5:return '['+n.to+' ▷ '+n.from+']_'+n.qubit+'('+refs[0]+')';
    case 6:case 7:{
      const suffix=n.rule===7?'_'+n.outcome:n.arguments.length?'('+n.arguments.join(', ')+')':'';
      return n.symbol+suffix+'['+n.qubits.join(',')+']('+refs[0]+')';
    }
  }
}
function node(n){
  return '<li data-rule="'+n.rule+'"><span>#'+n.id+'</span><div><strong>('+n.rule+') '+rules[n.rule]+
    '</strong><code>'+esc(notation(n))+'</code></div><small>qv = '+esc(set(n.qv))+' · cv = '+esc(set(n.cv))+'</small></li>';
}
// The browser may omit a long printable string while retaining its checked
// DAG. Print from the seven rules themselves, preserving every operand.
export function coreText(info){
  if(info.core)return info.core;
  const out=[];
  let length=0;
  function put(s){
    if((length+=s.length)>262144)throw new RangeError();
    out.push(s);
  }
  function visit(id){
    const n=info.nodes[id];
    if(n.rule===1)return put(notation(n));
    if(n.rule===2)put('('+n.coefficient+' · ');
    else if(n.rule===3||n.rule===4)put('(');
    else put(notation(n).split('(#')[0]+'(');
    visit(n.inputs[0]);
    if(n.inputs.length===2){
      put(n.rule===3?' ⊗ ':' + ');
      visit(n.inputs[1]);
    }
    put(')');
  }
  try{visit(info.root);return out.join('');}
  catch(e){if(e instanceof RangeError)return null;throw e;}
}

function tripleView(plan){
  const row=(id,name,value)=>'<div><b>'+name+'</b><pre id="s3-'+id+'">'+esc(value)+'</pre></div>';
  const {pre,post,expanded,wp,steps}=plan;
  const branches=parts=>'<div class="s3-outcomes">'+parts.map(({m,program,term})=>
    '<div><b>Outcome '+m+'</b><pre>'+esc(program.trim())+'</pre><pre>'+esc(term)+'</pre></div>').join('')+'</div>';
  const trace=steps.length===1&&steps[0].outcomes?branches(steps[0].outcomes):
    steps.length===plan.count&&steps.length>1?
    '<details id="s3-backward"'+(steps.length<=3?' open':'')+'><summary>Work backward from B · '+steps.length+' steps</summary>'+
    '<ol>'+steps.map(step=>'<li><code>'+esc(step.line)+'</code>'+(step.outcomes?branches(step.outcomes):'')+'<pre>'+esc(step.wp)+'</pre></li>').join('')+'</ol></details>':'';
  return '<div class="s3-leading"><h3>1 · Hoare triple &nbsp; {A} P {B}</h3><button id="s3-jump" class="textbtn">Jump to §3 formula ↓</button></div><div class="s3-triple">'+
    row('a','A · Pre',pre)+row('p','P · Program',expanded)+row('b','B · Post',post)+'</div>'+
    '<h3>2 · Weakest precondition &nbsp; wp(P)(B)</h3>'+
    '<p>'+(!plan.count?'The program is skip, so the precondition required by B is B itself.':
      expanded.includes('if ')?'Each measurement branch transforms the same continuation. Add the two outcome predicates with their probability weights intact.':
      expanded.includes(':=')?'Initialization copies the 0 block of the following predicate to both input blocks. Each transfer is a §3 rule (5) expression.':
      'Start at B and apply the gates in reverse order. The first gate in P becomes the outermost operation in wp.')+'</p>'+
    trace+'<pre class="qpf-block" id="s3-wp">'+esc(wp)+'</pre>'+
    '<h3>3 · Verification condition &nbsp; A ⊑ wp(P)(B)</h3>'+
    '<p>Search for a counterexample with <strong>C = A − wp(P)(B)</strong>. SAT refutes the triple. UNSAT proves it under Σ.</p>'+
    '<pre class="qpf-block" id="s3-query">'+esc(plan.source)+'</pre>';
}

function preview(root,plan,message,options){
  root.innerHTML='<h3>Program expansion</h3><p>'+esc(message)+'</p>'+
    '<aside id="s3-count"><strong>'+plan.count.toLocaleString('en-US')+' top-level operations</strong>'+
    '<p>Each conditional counts once. This is a structural count before gate decomposition. No solver verdict is implied.</p></aside>'+
    (plan.count?'<div class="s3-lookup"><label for="s3-index">Operation</label><input id="s3-index" type="number" min="1" max="'+plan.count+'" value="1" inputmode="numeric"><code id="s3-op"></code></div>':'')+
    (plan.source?'<details><summary>Generated input · outside the parser budget</summary><pre class="qpf-block">'+esc(plan.source)+'</pre></details>':'');
  const input=root.querySelector('#s3-index');
  if(input){
    input.oninput=()=>{
      const output=root.querySelector('#s3-op');
      try{
        const op=plan.gate(input.valueAsNumber-1);
        output.textContent=typeof op==='string'?op:op.reset?op.reset+' := |0⟩':'if M['+op.qubit+'] … fi';
      }catch(e){output.textContent=e.message;}
    };
    input.oninput();
  }
  if(!plan.basis)return;
  const box=document.createElement('section');
  root.append(box);
  if(plan.basis.total<=5000){
    try{
      const core=Array.from(coreChunks(plan),part=>part.text).join('');
      box.innerHTML='<div class="s3-header"><h3>Single §3 formula C</h3>'+
        '<div class="s3-buttons"><button id="s3-copy" class="textbtn">Copy QPF</button><button id="s3-save" class="textbtn">Download</button></div></div>'+
        '<p>Expanded from indexed basis projectors and unitary gates. This text is too large for the WebAssembly parser.</p>'+
        '<pre id="s3-core">'+esc(core)+'</pre>';
      box.querySelector('#s3-save').onclick=()=>options.download(core);
      const button=box.querySelector('#s3-copy');
      button.onclick=async()=>{button.textContent=await options.copy(core)?'Copied':'Select text to copy';};
    }catch(e){box.textContent=e.message;}
    return;
  }
  box.innerHTML='<h3>Export the complete §3 formula</h3>'+
    '<p>Generate C = A − wp(P)(B) in chunks and save it as a gzip file. Every operation is unfolded. Σ stays separate. Large exports can take several minutes.</p>'+
    '<button type="button" class="secondary" id="s3-export">Prepare .qpf.gz</button> <span role="status" id="s3-progress"></span>';
  const button=box.querySelector('#s3-export');
  const status=box.querySelector('#s3-progress');
  if(!globalThis.CompressionStream){
    button.disabled=true;
    status.textContent='This browser does not support gzip export.';
    return;
  }
  let worker=null,file=null;
  function stop(){
    worker?.terminate();
    worker=null;
    button.textContent='Prepare .qpf.gz';
  }
  function fail(message){stop();status.textContent=message;}
  root.closest('dialog').addEventListener('close',()=>{stop();file=null;},{once:true});
  button.onclick=()=>{
    if(file)return options.download(file,true);
    if(worker){stop();status.textContent='Export cancelled.';return;}
    try{
      worker=new Worker('./qpf-export.js?v=ds1',{type:'module'});
      button.textContent='Cancel export';
      status.textContent='Preparing…';
      worker.onmessage=({data,target})=>{
        if(target!==worker)return;
        if(data.error)return fail(data.error);
        if(data.file){
          stop();file=data.file;
          button.textContent='Download .qpf.gz';
          status.textContent=file.size.toLocaleString('en-US')+' bytes compressed · '+data.bytes.toLocaleString('en-US')+' bytes of QPF';
        }else status.textContent=data.percent+'%';
      };
      worker.onerror=e=>{if(e.target===worker)fail('Unable to export the formula in this browser.');};
      worker.postMessage({program:plan.program,n:plan.n});
    }catch(e){fail(e.message);}
  };
}

export function showQpf(body,info,plan,options){
  const {copy,download,run}=options;
  body.scrollTop=0;
  body.innerHTML='<div class="docs s3-view"></div>';
  const root=body.firstElementChild;
  if(info.status!=='PARSED'){
    if(info.status==='LIMIT'&&plan&&!plan.direct)return preview(root,plan,info.message,options);
    root.innerHTML='<h3>Formula unavailable</h3><p>'+esc(info.message||'The syntax check could not finish.')+'</p>';
    return;
  }
  const constraint='<aside><strong>Classical constraint Σ</strong><pre>'+esc(info.sigma.trim()||'⊤')+
    '</pre><p>'+(info.sigmaError?esc(info.sigmaError):'Variables in Σ = '+esc(set(info.sigmaVariables))+'. Only variables in C count toward cv(C).')+'</p></aside>';
  const core=coreText(info);
  root.innerHTML=(plan.direct?'':tripleView(plan))+
    '<div class="s3-header"><h3 id="s3-mode">Single §3 formula C</h3>'+
    (core?'<div class="s3-buttons"><button id="s3-copy" class="textbtn">'+icon('copy')+'Copy QPF</button>'+
      '<button id="s3-save" class="textbtn">'+icon('download')+'Download</button></div>':'')+'</div>'+
    '<p>Only the seven formation rules remain. Subtraction, identity and complement are expanded. Σ stays separate.</p>'+
    (core?'<pre id="s3-core">'+esc(core)+'</pre>':'<p>The text exceeds the display limit. See the shared subformulas below.</p>')+
    (!info.core&&core?'<p>The expanded text may exceed the browser input limit. The solver reads the compact equivalent above.</p>':'')+
    '<p id="s3-sets"><strong>qv</strong> = '+esc(set(info.qv))+' · <strong>cv</strong> = '+esc(set(info.cv))+
    ' · '+(info.closed?'Closed QPF':'Open QPF')+'</p>'+
    '<p>qv lists the qubits. cv lists classical variables in C, including gate parameters.</p>'+
    (info.unsupported?'<aside>'+esc(info.unsupported)+'</aside>':'')+constraint+
    '<button id="s3-run" type="button">'+icon('play')+'Run solver</button>'+
    '<details open><summary>Formation rules · '+info.nodes.length+(info.nodes.length===1?' node':' nodes')+'</summary>'+
    '<p>Each row uses one clause of <a href="https://arxiv.org/html/2612.00595v1#S3.SS1" target="_blank" rel="noopener">Ying’s Definition 3.1</a>. Each # refers to an earlier row. The root is #'+info.root+'.</p>'+
    '<ol id="s3-rules"></ol></details>';
  const jump=root.querySelector('#s3-jump');
  if(jump)jump.onclick=()=>{
    const heading=root.querySelector('#s3-mode');
    heading.tabIndex=-1;
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'start'});
  };
  const button=root.querySelector('#s3-copy');
  if(button){
    button.onclick=async()=>{button.textContent=await copy(core)?'Copied':'Select text to copy';};
    root.querySelector('#s3-save').onclick=()=>download(core);
  }
  root.querySelector('#s3-run').onclick=run;
  // Bound DOM size for long chains of shared subformulas.
  const rows=root.querySelector('#s3-rules');
  let start=0;
  function more(){
    root.querySelector('#s3-more')?.remove();
    const slice=info.nodes.slice(start,start+100);
    rows.insertAdjacentHTML('beforeend',slice.map(node).join(''));
    start+=slice.length;
    if(start<info.nodes.length){
      const next=document.createElement('button');
      next.id='s3-more';
      next.className='textbtn';
      next.textContent='Show more rows ('+start+' of '+info.nodes.length+')';
      next.onclick=more;
      rows.after(next);
    }
  }
  more();
}

// A separate, on-demand teaching view. Only an explicit export can walk
// an entire large family. Run always uses the unmodified editor input.
import {esc,icon} from './render.js?v=tfim1';

const pageSize=8n;
const startWorker=()=>new Worker('./anf-worker.js?v=tfim1',{type:'module'});
const countHTML=s=>esc(s).replace(/\^([0-9]+)/g,'<sup>$1</sup>');
const paper='https://arxiv.org/html/2612.00595v1';
const reference=(id,label)=>'<a href="'+paper+'#'+id+'" target="_blank" rel="noopener">'+label+'</a>';

export function mountAnf(body,result,plan,options){
  const root=document.createElement('div');
  root.className='anf-view docs';
  body.replaceChildren(root);
  let viewer,writer,page,table=false;
  function close(){
    viewer?.terminate();writer?.terminate();
    viewer=writer=null;
  }
  function error(message){
    close();
    root.innerHTML='<h3>Cannot show the additive form</h3><p role="alert">'+esc(message)+'</p>';
  }
  const compact=result.status==='PARSED';
  if(!compact&&!(result.status==='LIMIT'&&(plan?.basis||plan?.anfParts))){
    error(result.message||'Check the input formula.');return close;
  }
  const input=compact?{syntax:{nodes:result.nodes,root:result.root}}:
    {program:options.code,n:options.n,parts:plan.anfParts};
  const get=name=>root.querySelector('#anf-'+name);
  root.innerHTML=
    '<div class="anf-intro"><div class="anf-math"><i>C</i> = <span class="anf-coeff">λ<sub>1</sub></span> <i>N</i><sub>1</sub> + ⋯ + <span class="anf-coeff">λ<sub>m</sub></span> <i>N</i><sub>m</sub></div>'+
    '<div id="anf-count" role="status">Computing the term count…</div></div>'+
    '<p class="anf-explain">Each term has a <b class="anf-coeff">coefficient λ<sub>i</sub></b> and a <b>nomial N<sub>i</sub></b>. Predicate sums and scalar multiples stay outside each nomial.</p>'+
    '<div id="anf-ready" hidden>'+
    '<div class="anf-head"><div class="anf-switch" role="group" aria-label="Form display">'+
    '<button type="button" id="anf-sum" aria-pressed="true">Sum</button><button type="button" id="anf-terms" aria-pressed="false">Terms</button></div>'+
    '<span id="anf-range" aria-live="polite"></span></div>'+
    '<pre id="anf-core" tabindex="0" aria-label="Additive form"></pre>'+
    '<div id="anf-table" hidden></div>'+
    '<p id="anf-cut" hidden>Long terms show a prefix only. Download to include every operation.</p>'+
    '<div id="anf-nav" hidden><div class="anf-buttons">'+
    '<button id="anf-first" type="button" class="secondary">First</button>'+
    '<button id="anf-prev" type="button" class="secondary" aria-label="Previous terms">'+icon('left')+'</button>'+
    '<button id="anf-next" type="button" class="secondary" aria-label="Next terms">'+icon('right')+'</button>'+
    '<button id="anf-last" type="button" class="secondary">Last</button></div>'+
    '<form id="anf-goto"><label for="anf-index">Start at term</label> <input type="text" inputmode="numeric" id="anf-index" autocomplete="off" required> '+
    '<button type="submit" class="secondary">Go</button></form></div>'+
    '<div class="anf-actions anf-buttons"><button class="secondary" type="button" id="anf-copy">'+icon('copy')+'<span>Copy ANF</span></button>'+
    '<button class="secondary" type="button" id="anf-save">'+icon('download')+'<span>Download .qpf</span></button>'+
    '<button class="secondary" type="button" id="anf-all" hidden>'+icon('download')+'Full ANF</button>'+
    '<button type="button" class="textbtn" id="anf-cancel" hidden>Cancel export</button>'+
    '<button class="textbtn" id="anf-run" type="button">'+icon('play')+'Run solver</button></div>'+
    '<p id="anf-progress" role="status"></p>'+
    '<p class="anf-note">Σ stays separate. Run solver uses the original input. SWTA / WFA keeps the terms symbolic.</p>'+
    '<details class="anf-about"><summary>How the QPF becomes this sum</summary>'+
    (plan.direct?'':'<p>The Hoare triple gives the formula <i>C</i> = <i>A</i> − wp(<i>P</i>)(<i>B</i>). The verification condition is violated if some state has positive expectation for <i>C</i>.</p>')+
    (plan.source&&plan.source.length<=4096?'<pre class="anf-source">'+esc(plan.source)+'</pre>':'')+
    '<p>Expand abbreviations such as I<sub>q</sub> = 0<sub>q</sub> + 1<sub>q</sub>. Move scalars into coefficients, concatenate sums and take all ordered pairs for a tensor product. Keep repeated nomials and zero coefficients.</p>'+
    '<p>Distribute each gate, transfer or measurement outcome over the sum. If a term lacks a target qubit, extend that term with both basis projectors on the missing qubit first. Other missing qubits can stay absent.</p>'+
    '<p>For example, H[q](0<sub>q</sub> + p · 1<sub>q</sub>) gives H[q](0<sub>q</sub>) + p · H[q](1<sub>q</sub>). The gate stays in the syntax.</p>'+
    '<p><strong>What happens during solving?</strong> Factor reads a nomial N and constructs a vector v whose outer product vv<sup>†</sup> represents N on its qubits. For the two nomials above, H<sup>†</sup>|0⟩ = |+⟩ and H<sup>†</sup>|1⟩ = |−⟩. The weights 1 and p remain separate. If a nomial omits qubits, it can contribute several columns to J.</p>'+
    '<p>Mingsheng Ying · '+reference('S4.SS3','Definition 4.2')+' · '+reference('A2.SS2','Normalise and Extend')+' · '+reference('S6.SS1.SSS1','Factor')+'</p></details></div>';
  function mode(asTable){
    table=asTable;
    get('sum').setAttribute('aria-pressed',String(!table));
    get('terms').setAttribute('aria-pressed',String(table));
    get('core').hidden=table;
    get('table').hidden=!table;
  }
  get('sum').onclick=()=>mode(false);
  get('terms').onclick=()=>mode(true);
  get('run').onclick=options.run;
  const status=msg=>{get('progress').textContent=msg;};
  function show(data){
    page=data;
    const {rows,count,start,end,label}=page;
    const clipped=rows.some(r=>r.truncated);
    const partial=start!==0n||end!==count;
    get('count').setAttribute('aria-label',label.replace(/\^/g,' to the power ')+(count===1n?' term':' terms'));
    get('count').innerHTML=countHTML(label)+(count===1n?' term':' terms');
    get('range').innerHTML=partial?(rows.length===1?'Term '+countHTML(rows[0].index):'Terms '+countHTML(rows[0].index)+' – '+countHTML(rows.at(-1).index)):clipped?'Term previews':'Complete sum';
    get('core').innerHTML=rows.map(r=>'(<span class="anf-coeff">'+esc(r.weight)+'</span> · '+esc(r.nomial)+')').join(' +\n');
    get('table').innerHTML='<table><thead><tr><th>i</th><th>Coefficient λ<sub>i</sub></th><th>Nomial N<sub>i</sub></th></tr></thead><tbody>'+
      rows.map(r=>'<tr><td>'+countHTML(r.index)+'</td><td class="anf-coeff">'+esc(r.weight)+'</td><td>'+esc(r.nomial)+'</td></tr>').join('')+
      '</tbody></table>';
    get('core').scrollTop=get('table').scrollTop=0;
    get('cut').hidden=!clipped;
    get('nav').hidden=count<=pageSize;
    get('prev').disabled=get('first').disabled=!start;
    get('next').disabled=get('last').disabled=end===count;
    get('index').value=start<10n**18n?String(start+1n):'';
    get('copy').hidden=clipped;
    get('copy').querySelector('span').textContent=partial?'Copy page':'Copy ANF';
    get('save').querySelector('span').textContent=partial?'Download page':'Download .qpf';
    get('all').hidden=!partial;
    get('ready').hidden=false;
    if(!writer)status('');
  }
  function go(start){
    if(start<0n||start>=page.count){status('Choose a valid term number.');return;}
    viewer.postMessage({start});
  }
  get('first').onclick=()=>go(0n);
  get('prev').onclick=()=>go(page.start>pageSize?page.start-pageSize:0n);
  get('next').onclick=()=>go(page.end);
  get('last').onclick=()=>go(((page.count-1n)/pageSize)*pageSize);
  get('goto').onsubmit=e=>{
    e.preventDefault();
    const value=get('index').value.trim().replace(/,/g,'');
    if(!/^\d+$/.test(value)){status('Enter a positive term number.');return;}
    go(BigInt(value)-1n);
  };
  get('copy').onclick=async()=>{
    if(await options.copy(get('core').textContent))status('Copied as a §3 formula.');
  };
  function stop(msg=''){
    writer?.terminate();writer=null;
    get('save').disabled=get('all').disabled=false;
    get('cancel').hidden=true;
    status(msg);
  }
  get('cancel').onclick=()=>stop('Export cancelled.');
  function save(full){
    const {start,end,count,label,rows}=page;
    const partial=!full&&(start>0n||end<count);
    const first=partial?start:0n,limit=partial?end:count;
    const tag=partial?'-terms-'+(first<10n**18n?String(first+1n):'selected'):'';
    if(!rows.some(r=>r.truncated)&&start===first&&end===limit){
      options.download(get('core').textContent,tag,false);
      return;
    }
    const gzip=typeof CompressionStream==='function'&&(limit-first>1000n||rows.some(r=>r.truncated));
    if(full&&count>100000n&&!confirm('A complete export writes '+label+' terms. This may exceed the time or memory available to this browser. Continue?'))return;
    get('save').disabled=get('all').disabled=true;
    get('cancel').hidden=false;
    status('Preparing '+(gzip?'a compressed .qpf.gz file…':'the .qpf file…'));
    try{
      writer=startWorker();
      writer.onerror=()=>stop('Export interrupted. Try a smaller range.');
      writer.onmessage=({data})=>{
        if(data.error)return stop(data.error);
        if(data.file){
          options.download(data.file,tag,gzip);
          return stop('Prepared '+(gzip?'a gzip-compressed .qpf file.':'the .qpf file.'));
        }
        status('Exporting… '+(data.written/1048576).toFixed(1)+' MiB written before compression.');
      };
      writer.postMessage({input,export:true,first,end:limit,gzip});
    }catch(e){stop(e.message);}
  }
  get('save').onclick=()=>save(false);
  get('all').onclick=()=>save(true);
  try{
    viewer=startWorker();
    viewer.onerror=()=>error('The ANF viewer could not start. Reload the page and try again.');
    viewer.onmessage=({data})=>data.error?error(data.error):show(data.page);
    viewer.postMessage({input});
  }catch(e){error(e.message);}
  return close;
}

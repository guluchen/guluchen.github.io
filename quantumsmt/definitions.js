import {esc,icon} from './render.js?v=gt1';

export function procedureHelp(result){
  const title=result?.program?.loop?.rule;
  const qpf=result?.program?.loop?.qpf;
  const calls=result?.program?.loop?.calls||[];
  const links=calls.map(c=>'<button class="jump-call" data-line="'+c.definition+'"><code>'+esc(c.name+'('+c.args.map(esc).join(', ')+')')+'</code><span>Line '+c.definition+'</span></button>').join('');
  return '<h3>One editable program</h3><p>Every subroutine must have a <code>def</code> in this program. Renaming a procedure and its calls preserves the computation. Removing a used definition raises an error.</p>'+
    '<p>The browser sends the editor text to a local WebAssembly worker. The worker substitutes each call at its use site. Each backend consumes the resulting gates, loops, and explicit predicates.</p>'+
    (qpf?'<h4>Gate macros and predicates</h4><p><code>F(k)(post)</code> applies the resolved gates to a predicate. If F contains <code>A; B;</code>, the expression expands to <code>A(B(post))</code>. The precondition and postcondition belong to the calling formula. The gate definition has no return value.</p>'+(qpf.inline?'<button class="secondary" data-action="show-expansion">View expanded QPF</button>':''):'')+
    (links?'<h4>Calls in the last solve</h4><div class="call-list">'+links+'</div>':'')+
    (title?'<h4>'+esc(title)+'</h4><p>'+esc(result.program.loop.reason)+'</p>':'')+
    '<h4>Rust compiled into WebAssembly</h4><p id="rust-file"></p><div id="rust-body" aria-live="polite">Loading source…</div>';
}

// Display excerpts *after* a solve, based on evidence returned by the
// worker. This module never contributes data to a query.
export async function showSource(target,result){
  const matrix=result?.backend==='matrix';
  const file=matrix?'loop-dense':'loop-columns';
  const list=matrix?['adjoint','transfer','dot']:['adjoint','reduce','reduce_columns'];
  const fileNode=target.parentElement.querySelector('#rust-file');
  if(fileNode)fileNode.innerHTML='<a href="./'+file+'.rs.txt?v=gt1" target="_blank" rel="noopener">'+file+'.rs '+icon('external')+'</a>';
  return excerpt(file+'.rs.txt',list,target);
}
async function excerpt(file,list,target){
  try{
    const res=await fetch('./'+file+'?v=gt1');
    if(!res.ok)throw new Error();
    const lines=(await res.text()).split('\n');
    const entries=[];
    for(const fn of list){
      const a=lines.findIndex(line=>line.includes('fn '+fn+'('));
      if(a<0)continue;
      const end=lines[a].match(/^\s*/)[0]+'}';
      const b=lines.indexOf(end,a+1);
      if(b<0)continue;
      entries.push('<details'+(!entries.length?' open':'')+'><summary>fn '+esc(fn)+' · lines '+(a+1)+'–'+(b+1)+'</summary><pre>'+esc(lines.slice(a,b+1).join('\n'))+'</pre></details>');
    }
    if(!entries.length)throw new Error();
    target.innerHTML=entries.join('');
  }catch{target.textContent='Source unavailable in this tab. Open the Rust file above.';}
}

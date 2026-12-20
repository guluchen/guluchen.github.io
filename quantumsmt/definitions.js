import {esc,icon} from './render.js?v=qpf1';

// Only presentation metadata for the optional, separate small-QPF exercise.
// Never infer a function from the source or attach a definition at run time.
export function definition(file,samples){
  const parent=file.parent||(['search','loss','unique','unique-find'].includes(file.id)?'grover':file.id);
  const gate=samples.find(x=>x.parent===parent);
  return gate?{name:gate.name,gate,parent,small:!!file.parent}:null;
}
const snippets={
  grover:'At two qubits, the two parity bits are the input bits themselves. The marked word is 11. The test checks the same precondition and postcondition as the million-qubit example.',
  dj:'Three qubits with one Z gate per bit for the parity oracle. The event excludes 000.',
  bv:'Three qubits and the string 101. Change either the Z gates or the target projector.',
  qft:'Two qubits with s = t = 1. Controlled-S is built from T, its inverse and CNOT. The final SWAP is explicit.',
  vqe:'Two sites at the single ansatz point a = b = 1/√2. The QPF defines the signed Hamiltonian in terms of projectors. Its bound is −1.',
  hhl:'The data register is reduced to its two parity classes. Two work qubits implement the successful reciprocal filter. The check measures leakage out of the ideal solution direction. The success probability is checked separately.',
  postselect:'The parity register and two work qubits implement the successful reciprocal filter, with denominators 1 and 2. The circuit tests the probability of success.',
  ising:'Two sites and one XX bond at time π/4. The circuit uses H, CNOT and S to implement the evolution up to global phase.'
};
export function bodyHTML({gate,parent}){
  return '<div class="docs definition"><h3>'+esc(gate.name)+'</h3><p>'+snippets[gate.parent]+'</p>'+
    '<button class="secondary" data-switch="'+parent+'">Open the scalable example'+icon('right')+'</button>'+
    '<h3>How this exercise runs</h3><p>A call U[q](P) represents U†PU. To check a circuit, start at the output predicate and apply gates in reverse order. When present, M0 on each input restricts the check to the all-zero branch.</p>'+
    '<h4>Elementary gates in the WebAssembly solver</h4><p><a href="./gates.rs.txt?v=qpf1" target="_blank" rel="noopener">src/qpf/normalize.rs'+icon('external')+'</a></p><div id="rust-body" aria-live="polite">Loading source…</div></div>';
}
export function procedureHelp(result){
  const title=result?.program?.loop?.rule;
  const qpf=result?.program?.loop?.qpf;
  const calls=result?.program?.loop?.calls||[];
  const links=calls.map(c=>'<button class="jump-call" data-line="'+c.definition+'"><code>'+esc(c.name+'('+c.args.map(esc).join(', ')+')')+'</code><span>Line '+c.definition+'</span></button>').join('');
  return '<h3>One editable program</h3><p>Every subroutine must have a <code>def</code> in this program. Renaming a procedure and its calls preserves the computation. Removing a used definition raises an error.</p>'+
    '<p>The browser sends the editor text to a local WebAssembly worker. It resolves the calls to gates, loops and a readout. The solver uses only those instructions to choose a reduction. It has no built-in algorithm names.</p>'+
    (qpf?'<h4>Gate macros and predicates</h4><p><code>F(k)(post)</code> applies the resolved gates to a predicate. If F contains <code>A; B;</code>, the expression expands to <code>A(B(post))</code>. The precondition and postcondition belong to the calling formula. The gate definition has no return value.</p>'+(qpf.inline?'<button class="secondary" data-action="show-expansion">View expanded QPF</button>':''):'')+
    (links?'<h4>Calls in the last solve</h4><div class="call-list">'+links+'</div>':'')+
    (title?'<h4>'+esc(title)+'</h4><p>'+esc(result.program.loop.reason)+'</p>':'')+
    '<h4>Rust compiled into WebAssembly</h4><p id="rust-file"></p><div id="rust-body" aria-live="polite">Loading source…</div>';
}

// Display excerpts *after* a solve, based on evidence returned by the
// worker. This module never contributes data to a query.
export async function showSource(target,result){
  if(result===undefined)return excerpt('gates.rs.txt',['adjoint_entries','local_action'],target);
  const p=result?.program,d=p?.details,rule=p?.loop?.rule;
  const [file,list]=!p?['loop-syntax',['invoke','read','block']]:
    p.unique?['loop-reflection',['reduce','phase','solve']]:
    d.reflections?['loop-reflection',['phase','reduce','solve']]:
    d.runs||rule==='Explicit product amplitudes'?['loop-product',[d.runs?'run':'explicit','schedule','silent_diagonal']]:
    d.next?['loop-walk',['columns','run','advance','apply']]:
    rule==='Explicit pair transitions'?['loop-packed',['execute','apply']]:
    p.name==='Energy'?['loop-readout',['energy','contract']]:
    p.name==='Postselection'?['loop-readout',['postselect','apply']]:
    ['loop-expand',['execute','action','build']];
  const fileNode=target.parentElement.querySelector('#rust-file');
  if(fileNode)fileNode.innerHTML='<a href="./'+file+'.rs.txt?v=qpf1" target="_blank" rel="noopener">'+file+'.rs'+icon('external')+'</a>';
  return excerpt(file+'.rs.txt',list,target);
}
async function excerpt(file,list,target){
  try{
    const res=await fetch('./'+file+'?v=qpf1');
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
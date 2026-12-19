import {expandLoops} from './loop-cases.js?v=loops1';
import {esc,icon} from './render.js?v=loops1';

// These are readable circuit specifications. The Rust excerpts below
// are taken from the files compiled into this version of the module.
const pattern=/\b(Grover|BernsteinVazirani|DeutschJozsa|VQE|QFT|Ising|HHL)\s*\(([^()]*)\)/;
const names={Grover:'grover',BernsteinVazirani:'bv',DeutschJozsa:'dj',VQE:'vqe',QFT:'qft',Ising:'ising',HHL:'hhl'};
export function definition(source,file,samples){
  const text=source.replace(/#.*/g,'');
  const m=text.match(pattern);
  const name=m?.[1];
  const args=(m?.[2]||'').split(',').map(x=>x.trim());
  let key=names[name];
  if(name==='HHL'&&args[2]==='Success')key='postselect';
  if(!key&&!file.parent)return null;
  const gate=samples.find(x=>x.parent===(key||file.parent));
  if(!gate)return null;
  const parent=['search','loss','unique','unique-find'].includes(file.id)&&key==='grover'?file.id:key||file.parent;
  const n=text.match(/\bqubits\s+(\d+)/)?.[1];
  return {expanded:expandLoops(source),name:name||pattern.exec(samples.find(x=>x.id===parent).code)[1],args,n,gate,parent,small:!key};
}
const snippets={
  grover:'Two qubits, one iteration and a CZ marking 11. Both SplitParity and Unique mark just 11 at this size. The test asks for probability one.',
  dj:'Three qubits with one Z gate per bit for the parity oracle. The event excludes 000.',
  bv:'Three qubits and the string 101. Change either the Z gates or the target projector.',
  qft:'Two qubits with s = t = 1. Controlled-S is built from T, its inverse and CNOT. The final SWAP is explicit.',
  vqe:'Two sites at the single ansatz point a = b = 1/√2. The QPF defines the signed Hamiltonian in terms of projectors. Its bound is −1.',
  hhl:'The data register is reduced to its two parity classes. Two work qubits implement the successful reciprocal filter. The check measures leakage out of the ideal solution direction. The success probability is checked separately.',
  postselect:'The parity register and two work qubits implement the successful reciprocal filter, with denominators 1 and 2. The circuit tests the probability of success.',
  ising:'Two sites and one XX bond at time π/4. The circuit uses H, CNOT and S to implement the evolution up to global phase.'
};
const oracles={
  Constant:'    # The constant zero oracle applies no gate.',
  Parity:'    for j = 1..n\n        Z(q[j])',
  Unique:'    MCZ(q[1..n])',
  SplitParity:'    for j = 3..n\n        CNOT(q[j], q[1 if j odd else 2])\n    CZ(q[1], q[2])\n    for j = n..3 descending\n        CNOT(q[j], q[1 if j odd else 2])'
};
const multi='MCZ changes the sign of the all-ones word. With two controls or more, compute the AND of the controls into clean work bits with Toffoli gates, apply CZ to the last work bit and target, then undo the Toffoli gates. With one control use CZ directly.';
const parityFilter='On the success branch the data amplitudes are multiplied by 1/u or 1/v. In the small gate example, H on two work bits, a controlled CZ and H again give ⟨++|CZ|++⟩ = 1/2 in the odd class and 1 in the even class. Projecting the two bits onto 00 implements exactly that filter.';
function specification(key,args){
  const [a,b,c]=args;
  let circuit,explain,algorithm,functions,study=false;
  if(key==='grover'||key==='dj'||key==='bv'){
    const phase=key==='bv'?'    for j = 1..n\n        if secret[(j−1) mod length(secret)] = 1\n            Z(q[j])':Object.hasOwn(oracles,a)?oracles[a]:'    # Select a valid oracle';
    const init='for j = 1..n\n    H(q[j])\n';
    if(key==='grover'){
      circuit=init+'repeat '+b+(b==='1'?' time':' times')+'\n    # Phase oracle\n'+phase+'\n    # Diffusion, up to a global sign\n    for j = 1..n\n        H(q[j])\n        X(q[j])\n    MCZ(q[1..n])\n    for j = 1..n\n        X(q[j])\n        H(q[j])\nmeasure q in Z\naccept if '+a+'(q) = 1';
      explain=(a==='SplitParity'?'The CNOTs compute the two parities in the first two qubits. CZ flips the joint odd case. Reversing the CNOTs restores every bit. ':'')+multi;
      algorithm='The SWTA contracts the fraction in each oracle class and updates the shared amplitudes each round. Matrix stores all amplitudes, flips each marked sign and reflects each entry about the mean. These two implementations use the equivalent diffusion identity 2μ − a.';
    }else{
      circuit=init+'# Phase oracle\n'+phase.replace(/^    /gm,'')+'\nfor j = 1..n\n    H(q[j])\nmeasure q in Z\n'+(key==='bv'?'accept if q = repeat('+b+', n bits)':'accept if q ≠ 0ⁿ');
      explain=key==='bv'?'A Z on each selected position applies the phase (−1) raised to the binary inner product of the input and the secret. Index the repeated secret from zero.':'The probability of a nonzero measurement is one minus the squared all-zero amplitude. Only promised oracles support the balanced-versus-constant interpretation.'+(a==='Unique'?' '+multi:'');
      algorithm='SWTA counts the plus and minus contributions to the queried amplitude. Matrix applies two full Hadamard transforms and the diagonal phase oracle.';
    }
    functions=['swta','matrix','big_matrix','marked_bit','hadamards','new','masses','solve'];
  }else{
    study=true;
    if(key==='qft'){
      circuit='s = '+a+', t = '+b+'\nfor j = 1..(n−s)\n    H(q[j])\nfor j = 1..n\n    H(q[j])\n    for k = j+1..n\n        CP(π / 2^(k−j), q[k], q[j])\nfor j = 1..floor(n/2)\n    SWAP(q[j], q[n+1−j])\naccept if q[t+1..n] = 0…0';
      explain='CP(θ) has diagonal (1, 1, 1, exp(iθ)). The first loop prepares the uniform superposition on multiples of 2ˢ. Index 1 is the most significant bit.';
      algorithm='For this input, after each H the target is zero or all remaining controls are zero. SWTA checks that rule on two repeated segments. Matrix checks the full amplitude support at every stage. Both skip only the rotations proven inactive.';
      functions=['qft','hadamard','run'];
    }else if(key==='vqe'){
      circuit='a = '+a+', b = '+b+'\nθ = 2 atan2(b, a)\nfor j = 1..n\n    Ry(θ, q[j])\n# Separate preparations for the two bases\nZ run: measure all q in Z\nX run: H on all q, then measure in Z\nE = −sum_j(⟨Z[j] Z[j mod n + 1]⟩ + ⟨X[j]⟩)/n';
      explain='Ry prepares the real state a|0⟩ + b|1⟩. Every site has the same parameters. The observables use periodic boundary conditions. The solver computes exact expectations and checks the proposed bound for every allowed a and b.';
      algorithm='SWTA contracts I, Z and X on a single repeated rule. Matrix stores one monomial per bit string. It counts unequal neighbors with a cyclic XOR and groups single-bit flips by their change in Hamming weight. Both pass the exact polynomial and normalization constraint to Z3. This verifies a variational bound without running an optimization loop.';
      functions=['vqe','run'];
    }else if(key==='ising'){
      circuit='t = '+a+' · π/4\nfor j = 1..n−1\n    H(q[j]), H(q[j+1])\n    CNOT(q[j], q[j+1])\n    Rz(2t, q[j+1])\n    CNOT(q[j], q[j+1])\n    H(q[j]), H(q[j+1])\nmeasure q in Z\naccept if parity of '+b+' is even';
      explain='Rz(2t) = diag(exp(−it), exp(it)). Conjugating by CNOT yields the ZZ rotation, then H on both sites converts ZZ to XX. All bonds commute, so this product implements exact evolution on the open chain.';
      algorithm='SWTA stores the flip on the previous bond. The measured bit is the XOR of the adjacent bond flips. Matrix applies each two-site rotation to every pair of basis amplitudes with exact real and imaginary parts.';
      functions=['ising','run'];
    }else{
      circuit='u = '+a+', v = '+b+'\nfor j = 1..n\n    H(q[j])\n# A has eigenvalues 1 (even) and 2 (odd)\ncompute XOR(q[1..n]) into clean bit r with CNOTs\n# Two phase bits h (high) and l (low)\nH(h), H(l)\nZ(h), CZ(h, r)         # controlled U²\nS(l), CP(π/2, l, r)    # controlled U\nSWAP(h, l), H(l), CP(−π/2, l, h), H(h)\nif hl = 01: Ry(2 asin(1/u), flag)\nif hl = 10: Ry(2 asin(1/v), flag)\nundo phase estimation and parity computation\npostselect flag = 1\nreport '+c;
      explain='U = exp(2πi A/4). The exact inverse Fourier transform labels even and odd strings by 01 and 10. The controlled rotations start with flag zero. '+parityFilter;
      algorithm='Rust evaluates the four-term inverse Fourier sum exactly for both eigenvalues. SWTA contracts the parity classes. Matrix assigns each basis word its own label. Both evaluate the success norm and its normalized overlap with the ideal solution. Only the successful branch is needed.';
      functions=['hhl','phase_label','run'];
    }
  }
  if(key==='grover'&&a==='Unique'){
    algorithm='The SWTA has two states. For a symbolic round count or a large register, Rust counts accepting words by powering the transition matrix, then bounds the two-dimensional Grover rotation over integer intervals. Z3 checks the residual gap and real assumptions. For small fixed counts SWTA can also iterate the two rational amplitudes. Matrix explicitly reflects the state vector at every round through the upper bound.';
  }
  return {circuit,explain,algorithm,functions,study};
}
const fileFor=study=>study?'studies.rs.txt':'program.rs.txt';
const sourceLinks=study=>'<a href="./'+fileFor(study)+'?v=loops1" target="_blank" rel="noopener">'+(study?'src/qpf/program/studies.rs':'src/qpf/program.rs')+icon('external')+'</a>';
export function bodyHTML(def,backend){
  const {name,n,gate,small}=def;
  const key=gate.parent;
  const args=def.args;
  const spec=specification(key,args);
  const unique=key==='grover'&&args[0]==='Unique';
  const smallText='<p>'+snippets[key]+'</p><button class="secondary" data-switch="'+(small?def.parent:gate.id)+'">'+(small?'Open the scalable example':'Edit the '+gate.n+'-qubit QPF')+icon('right')+'</button>';
  const caption='This demo uses a specialized Rust implementation for each named circuit. The forward gate sequence below specifies its behavior. The QPF editor reads predicates backward through these gates.';
  return '<div class="docs definition">'+(small?
    '<h3>'+esc(gate.name)+'</h3>'+smallText+'<h3>How the gate editor runs</h3><p>A call U[q](P) represents U†PU. To check a circuit, start at its output predicate and apply gates in reverse order. M0 on each input restricts the check to the all-zero preparation.</p><p>The following Rust table is used by both SWTA and Matrix for the elementary gates.</p>':
    '<h3>'+esc(name+'('+args.join(', ')+')')+'</h3><p>'+caption+'</p>'+
    (def.expanded?'<button class="secondary" data-action="edit-loops">Edit loops in the QPF editor'+icon('right')+'</button>':'')+
    '<h4>Forward circuit · '+(n?Number(n).toLocaleString('en-US'):'n')+' qubits</h4><p>This is gate pseudocode. All qubits start in |0⟩. Indices start at 1. Ranges include both ends.</p><pre>'+esc(spec.circuit)+'</pre>'+
    '<p>'+esc(spec.explain)+'</p><h4>Editable gate example</h4>'+smallText+
    '<h4>What the solver executes</h4><p>'+esc(spec.algorithm)+'</p>')+
    '<h4>Compiled Rust source</h4><p>'+(small?'<a href="./gates.rs.txt?v=loops1" target="_blank" rel="noopener">src/qpf/normalize.rs'+icon('external')+'</a>':sourceLinks(spec.study))+
    (unique&&!small?' · <a href="./unique.rs.txt?v=loops1" target="_blank" rel="noopener">src/qpf/program/unique.rs'+icon('external')+'</a>':'')+
    (spec.study&&!small?' · '+sourceLinks(false):'')+'</p><div id="rust-body" aria-live="polite">Loading source…</div></div>';
}
export async function showSource(def,backend,target){
  const spec=specification(def.gate.parent,def.args);
  const symbolic=def.name==='Grover'&&def.args[0]==='Unique'&&!def.small&&backend!=='matrix'&&
    (!/^\d+$/.test(def.args[1])||+def.n>20||+def.args[1]>128);
  const files=symbolic?['unique.rs.txt']:def.small?['gates.rs.txt']:[fileFor(spec.study)];
  const list=symbolic?['unique_transfer','verify','probability','sine','test','split','bound','solve']:def.small?['adjoint_entries','local_action']:spec.functions.slice();
  if(!spec.study&&!def.small&&backend==='matrix'){
    const first=def.name==='Grover'&&def.args[0]==='Unique'?'big_matrix':'matrix';
    list.unshift(...list.splice(list.indexOf(first),1));
  }
  try{
    const res=await fetch('./'+files[0]+'?v=loops1');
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

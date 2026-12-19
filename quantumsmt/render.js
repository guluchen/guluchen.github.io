import {loopGuide} from './loop-docs.js?v=loops1';
// No expression is evaluated in JavaScript. These routines typeset the
// exact data returned by the Rust solver and round chart labels only.
export const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const icon=name=>'<svg aria-hidden="true"><use href="#i-'+name+'"/></svg>';
const mono=x=>'<code>'+esc(x)+'</code>';
const gcd=(a,b)=>b?gcd(b,a%b):a;
const abs=x=>x<0n?-x:x;
const rational=x=>/^-?\d+(?:\/\d+)?$/.test(x);
const bits=(i,n)=>i.toString(2).padStart(n,'0');
const ket=(i,n)=>'|'+bits(i,n)+'⟩';
// Translate Z3's integer quadratic root objects without floating point.
// Other algebraic numbers keep their exact root-object representation.
function pretty(value){
  const x=String(value);
  if(!x.startsWith('(root-obj') || x.length>500)return x;
  const normalized=x.replace(/\s+/g,' ').replace(/\(- (\d+)\)/g,'-$1')
    .replace(/\(\^ x (\d+)\)/g,'x^$1').replace(/\(\* (-?\d+) (x(?:\^\d+)?)\)/g,'$1$2');
  const parts=/^\(root-obj \(\+ (\d*)x\^(\d+)(?: (-?\d*)x)? (-?\d+)\) ([12])\)$/.exec(normalized);
  if(!parts)return x;
  const a=BigInt(parts[1]||'1'),b=parts[3]===undefined?0n:BigInt(parts[3]||'1'),c=BigInt(parts[4]);
  if(!a)return x;
  if(parts[2]!=='2'){
    if(!b && a===1n && c<0n && (parts[2]==='3'||parts[2]==='4')){
      return (parts[2]==='3'?'∛':parts[5]==='1'?'-∜':'∜')+String(-c);
    }
    return x;
  }
  let delta=b*b-4n*a*c;
  if(delta<=0n)return x;
  let coef=1n;
  for(let n=2n;n*n<=delta && n<=1000n;n++){
    while(delta%(n*n)===0n){coef*=n;delta/=n*n;}
  }
  const common=gcd(gcd(abs(b),coef),2n*a);
  const d=2n*a/common, u=-b/common, v=coef/common;
  const rad=(v===1n?'':String(v))+'√'+String(delta);
  const sign=parts[5]==='1'?'-':'+';
  const top=u===0n?(sign==='-'?'-':'')+rad:String(u)+' '+sign+' '+rad;
  return d===1n?top:(u?'('+top+')':top)+'/'+String(d);
}
function compact(x){
  const v=pretty(x);
  return v.includes('root-obj')||v.includes('(/ ')?
     '<span class="exact">'+esc(v)+'</span>':esc(v).replace(/-/g,'−');
}
function fraction(top,bottom) {
  return '<span class="frac"><span>'+top+'</span><span class="sr">/</span><span>'+bottom+'</span></span>';
}
function num(x) {
  x=pretty(x);
  if(!/\/\d+$/.test(x))return compact(x);
  const [a,b]=x.replace(/^-/,'').split('/');
  return (x[0]==='-'?'−':'')+fraction(compact(a.replace(/^\((.*)\)$/,'$1')),compact(b));
}
function radical(x) {
  return '√<span class="root">'+num(x)+'</span>';
}
function complex([r,i]) {
  if (i==='0') return compact(r);
  i=pretty(i);
  if(i.includes(' ')&&!i.startsWith('('))i='('+i+')';
  const imag = i.replace(/^-/,'');
  const sign=i[0]==='-'?'−':(r==='0'?'':'+');
  return (r==='0'?'':compact(r))+sign+(imag==='1'?'':compact(imag))+'<i>i</i>';
}
function vector(amps,n,labels=null) {
  if (!amps.length) return '0';
  return amps.map(([k,[a,b]],index)=>{
    let mag,sign;
    if(a!=='0' && b!=='0') {
      sign=index?' + ':'';
      mag='('+complex([a,b])+')';
    } else {
      let raw=pretty(b==='0'?a:b);
      if(raw.includes(' ')&&!raw.startsWith('('))raw='('+raw+')';
      sign=raw.startsWith('-')?(index?' − ':'−'):(index?' + ':'');
      const v=raw.replace(/^-/,'');
      mag=(v==='1'?'':compact(v))+(b==='0'?'':'<i>i</i>');
    }
    return sign+mag+(labels?labels[k]:ket(k,n));
  }).join('');
}
// Remove one common positive rational factor from a normalized state.
// This operation never changes phases or the actual basis probabilities.
function canonical(w) {
  const input=w.amplitudes;
  if(w.support>input.length||!input.every(a=>a[1].every(rational))) return [input,w.norm2];
  const raw=input.map(([i,z])=>[i,z.map(v=>{
    const [a,b='1']=v.split('/'); return [BigInt(a),BigInt(b)];
  })]);
  let den=1n;
  for(const [,z] of raw) for(const [,d] of z) den=den/gcd(den,d)*d;
  const ints=raw.map(([k,z])=>[k,z.map(([a,d])=>a*(den/d))]);
  let common=0n;
  for (const [,z] of ints) for(const a of z) common=gcd(common,abs(a));
  if(!common) return [input,w.norm2];
  let norm=0n;
  const out=ints.map(([k,z])=>[k,z.map(a=>{
    const value=a/common; norm+=value*value; return String(value);
  })]);
  return [out,String(norm)];
}
const assignments=values=>values.map(([name,v])=>'<span class="param"><i>'+esc(name)+'</i> = '+num(v)+'</span>').join('');
const statusBadge=(text,cls)=>'<span class="badge '+cls+'">'+esc(text)+'</span>';
const infoLink=(which,text)=>'<button class="textbtn" data-view="'+which+'">'+text+icon('right')+'</button>';
const trail=(r)=>'<div class="result-summary"><span>'+r.qubits.length+' '+(r.qubits.length===1?'qubit':'qubits')+'</span><span>'+'Columns'+' '+r.columns+'</span>'+infoLink('trace','View trace')+'</div>';

function distribution(w,n) {
  const probs=w.amplitudes.map(([k,,p,value])=>{
    let label=compact(p);
    if (value!==null) {
      label=value<0.0005 && p!=='0'?'&lt;0.1%':value>0.9995&&p!=='1'?'&gt;99.9%':Number((value*100).toFixed(1))+'%';
    }
    return '<div class="prob" aria-label="'+esc(ket(k,n)+' '+p)+'"><span>'+ket(k,n)+'</span><span class="track"><span style="width:'+Math.max(0,Math.min(100,(value||0)*100))+'%"></span></span><span>'+label+'</span></div>';
  });
  const extra=probs.length>5?'<details><summary>'+(w.support>probs.length?'Preview the first '+probs.length+' nonzero probabilities':'Show all nonzero probabilities')+'</summary>'+probs.slice(5).join('')+'</details>':'';
  return '<div class="distribution"><div class="label">Basis probabilities</div>'+probs.slice(0,5).join('')+extra+'</div>';
}
const constructionLink=r=>r.automata&&!r.collective&&!r.program?
  '<button class="ac-open" data-action="construction">'+icon('scale')+'<span>Build SWTA &amp; WFA step by step</span>'+icon('right')+'</button>':'';

export function overview(r) {
  const order=r.kind==='order';
  if(r.status==='ERROR'||r.status==='UNKNOWN'){
    const err=r.status==='ERROR';
    const pos=/^(\d+):(\d+):/.exec(r.message||'');
    return '<div class="notice">'+statusBadge(r.status,err?'warn':'neutral')+'<h3>'+(
      err?'Check the formula':r.interrupted?'Execution interrupted':'No conclusion')+'</h3><pre class="error-msg">'+esc(r.message||'The solver returned no reason.')+'</pre>'+
      (!err?'<button class="secondary" data-action="retry">Restart &amp; run</button>':'')+
      (pos?'<button class="secondary" data-error="'+pos[1]+','+pos[2]+'">'+'Go to line '+pos[1]+''+'</button> ':'')+
      '<button class="secondary" data-action="syntax">'+'Syntax guide'+'</button></div>';
  }
  const n=r.qubits.length, empty=!r.trials.length;
  const head=(cls,title)=>'<div class="verdict">'+statusBadge(r.status,cls)+'<h3>'+title+'</h3></div>';
  if (r.status==='UNSAT'){
    const title=empty?'Inconsistent assumptions':order?'The inequality holds':'No positive direction';
    const note=empty?'Z3 found no admissible parameter assignment. No quantum test was needed.':
      order?'No allowed assignment and state make the left side larger than the right side.':
      'Every allowed state and parameter assignment gives a nonpositive expectation.';
    const sign=order?'A − B':'C';
    return head(empty?'neutral':'good',title)+'<p class="note">'+note+'</p>'+constructionLink(r)+
      (empty?'':'<div class="mathbox"><div class="equation">⟨ψ|'+sign+'|ψ⟩ ≤ 0</div><div class="caption">'+'For every normalized state under the assumptions'+'</div></div>')+
      '<div class="checks"><div>'+'Classical candidates tested'+'<b>'+r.trials.length+'</b></div><div>'+'Regions excluded'+'<b>'+r.blocked+'</b></div><div>'+'Remaining classical search'+'<b>UNSAT</b></div></div>'+trail(r);
  }
  const w=r.witness,[amps,norm]=canonical(w);
  const state=vector(amps,n);
  const formula=norm==='1'?state:fraction(state,radical(norm));
  const cropped=w.support>amps.length;
  const short=amps.length>6 || state.length>220;
  const gap=order?'A − B':'C';
  return head(order?'warn':'good',order?'Counterexample found':'Satisfying state found')+
    '<p class="note">'+(order?'The left-hand expectation exceeds the right-hand one.':'This state has strictly positive expectation for the input predicate.')+'</p>'+
    constructionLink(r)+(w.values.length?'<div class="assignment"><span class="label">Parameters</span>'+assignments(w.values)+'</div>':'')+
    '<div class="mathbox"><div class="mathscroll"><div class="equation" id="ket" aria-label="'+esc('Normalized witness')+'">|ψ⟩ = '+(short?'<span class="large-state">'+(w.support||amps.length)+' '+'nonzero amplitudes'+'</span>':formula)+'</div></div>'+
    '<div class="caption">'+'Qubit order'+' &nbsp;'+esc(r.qubits.join(', '))+'</div></div>'+
    '<div class="fact"><span class="label">'+(order?'Expectation gap':'Expectation')+'</span><span class="math" id="gap">⟨ψ|'+gap+'|ψ⟩ = '+num(w.gap)+' &gt; 0</span></div>'+
    (short?'<details><summary>'+(cropped?'First '+amps.length+' nonzero amplitudes':'Exact state')+'</summary><div class="longvec">'+state+(cropped?' + …':'')+'</div><p>÷ '+radical(norm)+'</p></details>':'')+
    distribution(w,n)+trail(r);
}
function stepText([type,i,a,b]) {
  if(type==='pivot')return 'Eliminate coordinate '+i+' with pivot '+compact(a)+' &lt; 0';
  if(type==='positive')return 'Positive diagonal at coordinate '+i+' gives '+compact(a)+' &gt; 0';
  if(type==='pair')return 'Zero diagonal and nonzero entry ('+i+', '+a+') = '+complex(b);
  return 'The remaining form is zero.';
}
export function machineTable(rows){
  return '<table class="machines"><thead><tr><th>Representation</th><th>States</th><th>Transitions</th></tr></thead><tbody>'+
    rows.map(([name,[s,t]])=>'<tr><th scope="row">'+name+'</th><td>'+s+'</td><td>'+t+'</td></tr>').join('')+
    '</tbody></table>';
}
function treeTrace(a){
  if(!a)return '';
  return '<section class="tree-trace"><h4>SWTA and weighted automata</h4>'+
    '<p class="note">A root color selects a column. The tree gives its amplitudes. The weight automaton reads the same color to supply the diagonal of D.</p>'+
    machineTable([['Column SWTA',a.swta],['J · two tapes',a.J],['Weights W',a.W],['G · product',a.G_raw],['G · shared suffixes',a.G]])+
    '<p class="caption">Counts include the start and leaf. Each SWTA transition gives both children. J and G count nonzero edges. W includes all symbolic weight slots.</p>'+
    '<p class="note">Matching the same basis bits in J† and J gives G. The sum over the middle color in GDG uses '+a.gdg_products+' products. The solver checks the resulting finite T with Z3.</p></section>';
}
export function trace(r){
  const d=2**r.qubits.length;
  const opening='<div class="trace-head"><h3>Search for a positive direction</h3>'+infoLink('matrices','Matrices')+'</div>'+
    '<p class="note">'+'The columns of J come from the weighted rank-one terms. Identical columns share one weight equal to their sum.'+'</p>'+
    '<div class="counts"><div><b>'+r.terms+'</b>'+'Terms'+'</div><div><b>'+r.expanded+'</b>'+'Expanded'+'</div><div><b>'+r.columns+'</b>'+'Columns of J'+'</div></div>'+
    '<p class="trace-rule">'+(r.kind==='order'?'C = A − B &nbsp;·&nbsp; ':'')+'J ∈ ℂ<sup>'+d+' × '+r.columns+'</sup> &nbsp;·&nbsp; T = GDG</p>';
  return opening+constructionLink(r)+treeTrace(r.automata)+trialsHTML(r);
}
export function trialsHTML(r){
  const runs=r.trials.map((t,k)=>{
    const seen=t.values.length?assignments(t.values):'No free parameters';
    return '<div class="trial"><div class="trace-head"><span class="t-num">'+(k+1)+'</span><div class="param-list">'+seen+'</div>'+statusBadge(t.found?'Positive':'Excluded',t.found?'good':'neutral')+'</div>'+
      '<ol>'+t.steps.map(s=>'<li>'+stepText(s)+'</li>').join('')+'</ol>'+
      '<details><summary>'+'Trace condition Γ'+' · '+t.tests+' '+'tests'+'</summary><pre>'+esc(t.gamma)+'</pre></details></div>';
  }).join('');
  const finish=r.status==='UNSAT'?'Z3 returned UNSAT for the remaining constraints.':
    'Lifting c gives the state |ψ⟩ = Jc / ‖Jc‖. The solver verified its positive expectation in the original sum.';
  const c=r.direction?'<div class="direction">'+r.direction.map(([i,z])=>'c<sub>'+(i+1)+'</sub> = '+complex(z)).join(' &nbsp; ')+'</div>':'';
  return runs+c+'<p class="trace-end">'+finish+'</p>'+
    '<p class="caption">'+'Pivots use a positively scaled Schur complement. A failed test rules out all assignments satisfying Γ.'+'</p>';
}

function arrayHTML(rows,name) {
  return '<div class="matrix-scroll" tabindex="0" role="region" aria-label="'+name+'"><table class="array"><tbody>'+rows.map(row=>
    '<tr>'+row.map(text=>'<td'+(text==='0'?' class="zero"':'')+'>'+text+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

export function matrices(r,key='T',big=false) {
  if (!r.matrices) return '<p class="note">No admissible valuation. There is no evaluated matrix.</p>';
  const m=r.matrices, k=r.columns, d=r.program?1:2**r.qubits.length, n=r.qubits.length;
  const names={
    C:['C = JDJ†',d,d,'The Hermitian operator in the displayed basis.'],
    J:['J = [v₁ ⋯ vₖ]',d,k,'Each column is a possibly unnormalized vector. A weight multiplies its outer product.'],
    D:['D = diag(λ₁, …, λₖ)',k,k,'Signed weights, including normalization factors moved out of the vectors.'],
    G:['G = J†J',k,k,'Gram matrix of the columns. Each entry is an inner product. Ying denotes it by M.'],
    T:['T = GDG = J†CJ',k,k,'A positive direction of T gives a physical witness via J. No inverse of G is needed.']
  };
  if (!m.C) delete names.C;
  if (!names[key]) key='T';
  const [title,rows,cols,note]=names[key];
  const picks='<div class="matrix-row"><div class="matrix-nav">'+Object.keys(names).map(s=>'<button data-matrix="'+s+'" aria-pressed="'+(key===s)+'">'+s+'</button>').join('')+'</div>'+
    (big?'':'<button id="expand" class="secondary" aria-label="Enlarge matrix">'+icon('expand')+'</button>')+'</div>';
  const top='<div class="matrix-title"><span class="math">'+title+'</span><span>'+rows+' × '+cols+'</span></div>';
  const values=m.values.length?'<div class="sample">'+(r.status==='UNSAT'?'Last excluded assignment':'Witness assignment')+' '+assignments(m.values)+'</div>':'';
  const limit=key!=='C' && k>m.G.length;
  const caption=key==='J'&&d>8?'<p class="caption">Up to 12 columns and the first 256 nonzero entries of each are displayed.</p>':limit?'<p class="caption">Preview of the first 12 columns and at most 12 rows.</p>':'';
  let content;
  if(key==='J' && d>8){
    content='<div class="cols">'+m.J.map((v,i)=>'<div><i>v</i><sub>'+(i+1)+'</sub> = '+vector(v,n)+(v.length===256&&d>256?' …':'')+'</div>').join('')+'</div>';
  } else {
    let grid;
    if(key==='J'){
      grid=Array.from({length:d},(_,i)=>[r.program?'|0<sup>n</sup>⟩':r.words?['u','v'][i]:ket(i,n),...m.J.map(col=>complex(col.find(([j])=>i===j)?.[1]||['0','0']))]);
    }else if(key==='D'){
      grid=m.G.map((row,i)=>row.map((_,j)=>i===j?compact(m.D[i]):'0'));
    }else grid=m[key].map(row=>row.map(complex));
    content=arrayHTML(grid,key);
  }
  return picks+top+'<p class="note">'+note+'</p>'+constructionLink(r)+values+content+caption+
    (r.program?'<p class="caption">All entries refer to the prepared input. The circuit state can have exponentially many nonzero amplitudes.</p>':r.words?'<p class="caption">Physical basis (u, v). Column order (u, v, u + v). These are the entries of one block.</p>':
    '<p class="caption">Computational basis, qubits ordered '+esc(r.qubits.join(', '))+'.</p>');
}
export {vector,compact,complex,canonical,statusBadge,infoLink,assignments,num,radical,fraction};
export function syntax(){
  const items=[
    ['check A <= B;','Search for a state with a strictly positive expectation of A − B. SAT refutes the inequality. UNSAT verifies it under the assumptions.'],
    ['check C;','Search directly for a state with ⟨ψ|C|ψ⟩ > 0. Here SAT means such a state exists.'],
    ['assume x >= 0 && x^2 <= 1;','Real parameters are implicit. Combine polynomial comparisons with &&, || and !. Decimal 0.3 and fraction 3/10 are both exact.'],
    ['let P = 0[q] @ 1[r];','Define a predicate before using it. Finish statements with a semicolon. # starts a comment.'],
    ['0[q]   1[q]   I[q,r]','The projectors |0⟩⟨0| and |1⟩⟨1| on q, and the identity on q and r.'],
    ['A @ B    A + B    A - B    !A','Tensor product requires disjoint qubits. Addition fills in missing identities. !A abbreviates I − A. The operators ⊗ and ⪯ are also accepted.'],
    ['1/2 * A    x * A    {x*(1-x)} * A','Use braces around compound polynomial weights.'],
    ['H[q](CNOT[q,r](P))','Pull the predicate P backward through CNOT and then H. Gates are H, X, Y, Z, S, T, CNOT, CZ and SWAP.'],
    ['M0[q](P) + M1[q](P)','The computational-basis measurement branches carry their probability weights. [1>0][q](P) moves diagonal block 0 to block 1.']
  ];
  return '<div class="docs"><p>This text notation implements a subset of the quantum predicate formulas in <a href="https://arxiv.org/html/2612.00595v1#S3.SS1" target="_blank" rel="noopener">Ying’s Definition 3.1</a>. Enter assumptions and definitions followed by one check.</p>'+
  items.map(([code,detail])=>'<section>'+mono(code)+'<p>'+detail+'</p></section>').join('')+
  '<h3>Automata and explicit matrices</h3><p>Choose SWTA or Matrix to run the same input. SWTA uses shared binary rules for amplitudes and a separate automaton for column weights. Matrix constructs explicit column vectors, G and T for predicate inequalities. For named circuits it explicitly evaluates each computational basis coordinate using an amplitude, monomial or phase label.</p>'+
  '<h3>Build the automata</h3><p>Run a gate-level example with SWTA, then select <strong>Build SWTA &amp; WFA step by step</strong> in Result or Solver trace. For a named circuit use <strong>Edit gates</strong> first. The walkthrough uses the last solved input, including your edits.</p>'+
  '<p><strong>All steps</strong> compares the sizes of all subexpressions. <strong>Build by layer</strong> creates the root states and follows the qubit order. A single SWTA rule gives both child states and branch weights. The weighted finite automaton (WFA) reads the same color word and gives the coefficient of the entire outer product.</p>'+
  '<p><strong>Follow paths</strong> lets you choose a color and basis bits. Each color selects one column of J and one diagonal weight in D. <strong>G &amp; T</strong> shows the inner product of two columns and the sum over middle colors. The walkthrough is computed separately from the timed solve. Its display budget allows up to 12 qubits, 64 expanded terms and 256 subexpressions, subject to the total number of entries and rules.</p>'+
  '<p>Compare sizes reruns the formula with only the register length changed. Select a timing to open that run. Each time is a single WebAssembly computation on this device, including the solver and result conversion. Loading the module is excluded. Cold runs can take longer. Compact presets measure supported sizes automatically. In the loop editor, open Compare sizes and choose Run all. Queued means waiting for the worker. Timing means the solve is in progress. A dash means no measurement was made. Memory indicates a skipped allocation. Timeout means the time limit was reached. A row can show a verdict from one backend while the other is pending or unavailable. Use Run all to repeat the measurements or compare a custom formula.</p>'+
  loopGuide+
  '<h3>Named circuit examples</h3><p>The following shortcuts extend the input language for this demo. Declare the register length first. Input is P₀, the all-zero projector. For an event P the expression P₀U†PU P₀ equals its probability times Input. Conditional fidelity and variational energy instead multiply Input by the named score. Each query can use one circuit and checks the specified preparation.</p>'+
  '<section>'+mono('qubits 1000000;\ncheck 3/4 * Input <= Grover(SplitParity, 1);')+'<p>Apply H to all qubits. Repeat the phase oracle and the reflection about the uniform state. SplitParity, Constant and Parity accept 0 to 128 iterations. The event is finding a marked string. SplitParity marks a string when both odd and even positions have odd parity. Unique marks only the all-ones word and supports large registers in SWTA mode.</p></section>'+
  '<section>'+mono('qubits 1000000;\nassume k >= 3/4 * sqrtN && k <= 4/5 * sqrtN;\nlet hit = Grover(Unique, k);\ncheck 99/100 * Input <= hit;')+'<p>Here N = 2<sup>n</sup> and sqrtN = √N. The round count k is a nonnegative integer. Use linear bounds on k joined by &amp;&amp;. Keep other real assumptions separate. UNSAT proves the bound for all admissible integers. To find a round count above 99.99%, use <code>check hit &lt;= 0.9999 * Input;</code>. SAT gives a strict counterexample.</p><p>The symbolic version is a demo extension. The SWTA verifies one accepting word, then the solver encloses the two-dimensional rotation with directed integer rounding. Unresolved checks return UNKNOWN. Matrix follows the explicit vector through a finite upper bound within its memory and time budget.</p></section>'+
  '<section>'+mono('check Input <= DeutschJozsa(Parity);')+'<p>The event is a nonzero readout, interpreted as balanced under the promise. Parity and Constant are promised cases. Other choices still give a probability, with no promise guarantee.</p></section>'+
  '<section>'+mono('check Input <= BernsteinVazirani(101, 101);')+'<p>The first bit pattern is the secret and the second is the requested output. Repeat each to length n and truncate the final copy if necessary. Use equal pattern lengths of 1 to 16 bits.</p></section>'+
  '<section>'+mono('check Input <= QFT(3, 3);')+'<p>QFT(s, t) starts with a uniform sum of multiples of 2<sup>s</sup>. After the natural-order Fourier transform the lowest n − t bits must be zero. Both widths lie between 0 and min(n, 64). Controlled phases are skipped only after verifying that they have no effect on this input.</p></section>'+
  '<section>'+mono('assume a^2 + b^2 == 1;\ncheck -5/4 * Input <= VQE(a, b);')+'<p>VQE(a, b) evaluates the energy per site of an identical real product state in the periodic Hamiltonian −∑(ZⱼZⱼ₊₁ + Xⱼ). Normalization is implicit. This verifies a bound for the ansatz. There is no optimizer loop.</p></section>'+
  '<section>'+mono('check Input <= HHL(1, 2, Fidelity);')+'<p>HHL(u, v, metric) uses a uniform right-hand side and a diagonal matrix with eigenvalues 1 and 2 for even and odd parity. The success amplitudes are 1/u and 1/v, with both denominators from 1 through 64. Choose Success for the probability or Fidelity for the normalized overlap squared after success.</p></section>'+
  '<section>'+mono('check Input <= Ising(1, All);')+'<p>Ising(k, sites) evolves the all-zero state under the open XX chain for kπ/4, with 0 ≤ k ≤ 10⁹. Test even Z parity on All or OddSites. Site numbers begin at one.</p></section>'+
  '<p>Edit loops expands the selected shortcut in the main editor and keeps its bounds and check. Named version returns to its separate draft. Circuit &amp; Rust opens the forward gates and the implementation compiled into this version. Edit gates opens a separate, small, editable QPF. The gate example describes its own preparation and bound. The two HHL examples use the parity register and a circuit for the successful reciprocal filter.</p>'+
  '<h3>Collective predicates</h3><section>'+mono('qubits 1000001;\nassume p >= 1/3 && p <= 2/3;\ncheck p * EvenZ + {1-p} * EvenX <= 7/8 * I;')+'<p>EvenZ and EvenX project onto the +1 eigenspaces of the products of all Z and all X operators. RingZ forbids adjacent ones, including the last and first bits. ModZ(m,r) tests the number of ones modulo m, with 2 ≤ m ≤ 8 and 0 ≤ r &lt; m. Use at most one kind of Z test per formula. I denotes the full identity.</p></section>'+
  '<h3>Resources and timings</h3><p>Matrix has 10 seconds of computation per query and SWTA has 20 seconds. Memory is checked separately. Named circuits have a 128 MiB explicit array budget. Grover with a unique marked string needs growing integer numerators, so its limit depends on the number of iterations.</p>'+
  '<p>Explicit collective matrices fit through 10 qubits. Gate-level formulas have up to 19 qubits, 1,024 expanded columns and 524,288 amplitude slots, subject to all three bounds. The specialized SWTA families accept 2 through 1,000,000,000 qubits except where specified.</p>'+
  '<p>The text limit is 16 KiB, with 48 candidate valuations per block. LIMIT signals that an allocation would exceed the budget. TIMEOUT means the worker reached the time limit. UNKNOWN indicates an inconclusive run. None of these outcomes establishes a property.</p></div>';

}

export function credits(){
  return '<div class="docs"><h3>Theory and algorithm</h3><p><strong>Prof. Mingsheng Ying</strong><br>Centre for Quantum Software and Information, University of Technology Sydney</p><p><a href="https://arxiv.org/html/2612.00595v1" target="_blank" rel="noopener"><em>Quantum Program Verification Needs a New SAT/SMT Solver</em></a>. 2026. <a href="https://arxiv.org/abs/2612.00595" target="_blank" rel="noopener">arXiv:2612.00595v1</a>.</p><p>Credit for the quantum predicate language, satisfiability definitions, additive normal form, QSMT algorithm and numbered paper examples belongs to Prof. Ying. Please cite his paper when using these results.</p><h3>'+'How the computation works'+'</h3>'+
    '<ol><li>'+'For an order check, form C = A − B. A bare predicate is already C.'+'</li>'+
    '<li>'+'Normalize C into weighted outer products. J holds their column vectors and D holds their signed weights, so C = JDJ†.'+'</li>'+
    '<li>'+'Compute G = J†J and T = GDG. G is called M in the paper. Z3 proposes real parameters consistent with the assumptions.'+'</li>'+
    '<li>'+'TracePos seeks c with c†Tc > 0. If it succeeds, normalize Jc. Otherwise exclude the arithmetic region Γ and ask Z3 again.'+'</li></ol>'+
    '<p><a href="https://arxiv.org/html/2612.00595v1#S6.SS2" target="_blank" rel="noopener">'+'Read §6.2, equations (23)–(26) and Figures 5–6'+'</a></p>'+
    '<h3>'+'About this implementation'+'</h3>'+
    '<p>'+'This independent demonstration uses Rust and Z3 4.16.0 compiled to WebAssembly. It implements the §6.2 approach for a bounded set of gates, polynomial weights and real constraints. The editor notation, additional exercises and interface are specific to this demo.'+'</p>'+
    '<h3>SWTA-based algorithms</h3><p><strong><a href="https://guluchen.github.io/" target="_blank" rel="noopener">Prof. Yu-Fang Chen</a></strong><br>Institute of Information Science, Academia Sinica</p><p>Synchronized weighted tree automata (SWTA) were introduced by Parosh Aziz Abdulla, Yu-Fang Chen, Michal Hečko, Lukáš Holík, Ondřej Lengál, Jyun-Ao Lin and Ramanathan S. Thinniyam in <a href="https://arxiv.org/abs/2511.19897" target="_blank" rel="noopener">Parameterized Verification of Quantum Circuits</a>. This demo combines a restricted SWTA representation with the Gram reduction from Prof. Ying’s QSMT algorithm. The combination is an independent experiment.</p>'+
    '<p>For collective predicates the automata check whether complementary bit strings form independent blocks. For the named algorithms, a circuit-specific contraction computes the requested score before the prepared-input inequality is passed to the solver. These shortcuts and examples belong to this demo.</p>'+
    '<h3>Algorithm references</h3><p><a href="https://arxiv.org/abs/quant-ph/9605043" target="_blank" rel="noopener">Grover’s search</a> · <a href="https://arxiv.org/abs/quant-ph/9708016" target="_blank" rel="noopener">Deutsch–Jozsa and Bernstein–Vazirani</a> · <a href="https://quantum.cloud.ibm.com/docs/en/api/qiskit/qiskit.circuit.library.QFTGate" target="_blank" rel="noopener">QFT</a> · <a href="https://arxiv.org/abs/1304.3061" target="_blank" rel="noopener">VQE</a> · <a href="https://arxiv.org/abs/0811.3171" target="_blank" rel="noopener">HHL</a> · <a href="https://arxiv.org/abs/quant-ph/0508139" target="_blank" rel="noopener">Hamiltonian simulation</a></p><p>The four structured studies use restricted inputs or Hamiltonians for which exact evaluation is possible. The circuit specifications and experiments are original to this demo.</p><h3>Rust source for the circuit examples</h3><p><a href="./program.rs.txt?v=scale3" target="_blank" rel="noopener">Oracle circuits</a> · <a href="./studies.rs.txt?v=scale3" target="_blank" rel="noopener">QFT, VQE, HHL and Ising</a> · <a href="./gates.rs.txt?v=scale3" target="_blank" rel="noopener">Gate definitions</a></p>'+
    '<p>All computation runs in a local worker. Share links contain your formula after the # sign. Anyone who receives the link can read it.</p>'+
    '<p><a href="./notices.txt" target="_blank" rel="noopener">'+'Runtime licenses'+'</a> · <a href="./rust-notices.html" target="_blank" rel="noopener">'+'Rust notices'+'</a></p></div>';
}

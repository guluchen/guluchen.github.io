import {loopGuide} from './loop-docs.js?v=n1';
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
const trail=(r)=>'<div class="result-summary"><span>'+(r.n??r.qubits.length).toLocaleString('en-US')+' '+((r.n??r.qubits.length)===1?'qubit':'qubits')+'</span><span>'+'Columns'+' '+r.columns+'</span>'+infoLink('trace','View trace')+'</div>';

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
const constructionLink=r=>r.automata&&!r.program?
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
  const w=r.witness;
  if(w.encoded){
    const direction=r.direction.map(([i,z])=>'c<sub>'+(i+1)+'</sub> = '+complex(z)).join(' &nbsp; ');
    const symbol=order?'A − B':'C';
    return head(order?'warn':'good',order?'Counterexample found':'Satisfying state found')+
      '<p class="note">The witness is a combination of columns of J. The formula below specifies it without listing all 2<sup>'+r.n.toLocaleString('en-US')+'</sup> amplitudes.</p>'+
      (w.values.length?'<div class="assignment"><span class="label">Parameters</span>'+assignments(w.values)+'</div>':'')+
      '<div class="mathbox"><div class="equation" id="ket">|ψ⟩ = '+(w.norm2==='1'?'Jc':fraction('Jc',radical(w.norm2)))+'</div>'+
      '<div class="direction">'+direction+'</div><div class="caption">Other coefficients are zero. &nbsp; c†Gc = '+num(w.norm2)+'</div></div>'+
      '<div class="fact"><span class="label">'+(order?'Expectation gap':'Expectation')+'</span><span class="math" id="gap">⟨ψ|'+symbol+'|ψ⟩ = '+num(w.gap)+' &gt; 0</span></div>'+trail(r);
  }
  const [amps,norm]=canonical(w);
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
  if(type==='pair')return 'All diagonal entries are zero. With h = R<sub>'+i+','+a+'</sub> = '+complex(b)+', choose e<sub>'+i+'</sub> + <span style="text-decoration:overline">h</span> e<sub>'+a+'</sub>. Its quadratic form is 2|h|² &gt; 0.';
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
    '<p class="note">'+'Each expanded term gives one column of J and one entry of D. Even identical columns keep separate weights.'+'</p>'+
    '<div class="counts"><div><b>'+r.terms+'</b>'+'Terms'+'</div><div><b>'+r.expanded+'</b>'+'Expanded'+'</div><div><b>'+r.columns+'</b>'+'Columns of J'+'</div></div>'+
    '<p class="trace-rule">'+(r.kind==='order'?'C = A − B &nbsp;·&nbsp; ':'')+'J ∈ ℂ<sup>'+d+' × '+r.columns+'</sup> &nbsp;·&nbsp; T = GDG</p>';
  const g=r.gates;
  const gates=g?'<h4>Factor each term</h4><p class="note">The solver starts with each predicate and applies gates in reverse circuit order. It uses U† on each vector and keeps the outer-product weight.</p>'+
    '<div class="checks"><div>Gate occurrences<b>'+g.applied+'</b></div><div>Gate actions on terms<b>'+g.gateActions+'</b></div><div>Transfer actions on terms<b>'+g.transferActions+'</b></div></div>'+
    (Object.keys(g.byGate).length?'<p class="caption">'+Object.entries(g.byGate).map(([k,v])=>esc(k)+' × '+v).join(' · ')+'</p>':'')+
    (g.reused!==undefined?'<p class="caption">Reused '+g.reused+' equal subtree signatures. A zero branch has weight zero.</p>':''):'';
  return opening+gates+constructionLink(r)+treeTrace(r.automata)+trialsHTML(r);
}
export function trialsHTML(r){
  const runs=r.trials.map((t,k)=>{
    const seen=t.values.length?assignments(t.values):'No free parameters';
    return '<div class="trial"><div class="trace-head"><span class="t-num">'+(k+1)+'</span><div class="param-list">'+seen+'</div>'+statusBadge(t.found?'Positive':'Excluded',t.found?'good':'neutral')+'</div>'+
      '<ol>'+t.steps.map(s=>'<li>'+stepText(s)+'</li>').join('')+'</ol>'+
      '<details><summary>'+'Trace condition Γ'+' · '+t.tests+' '+'tests'+'</summary><pre>'+esc(t.gamma)+'</pre></details></div>';
  }).join('');
  const finish=r.status==='UNSAT'?'Z3 returned UNSAT for the remaining constraints.':
    r.status==='SAT'?'The state |ψ⟩ = Jc / ‖Jc‖ has expectation (c†Tc) / (c†Gc) &gt; 0.':'The search ended without a conclusion.';
  const c=r.direction?'<div class="direction">'+r.direction.map(([i,z])=>'c<sub>'+(i+1)+'</sub> = '+complex(z)).join(' &nbsp; ')+'</div>':'';
  return runs+c+'<p class="trace-end">'+finish+'</p>'+
    '<p class="caption">'+'Each negative pivot gives a Schur complement. Its denominator is positive under the previous tests. When no positive direction exists, Z3 excludes Γ.'+'</p>';
}

function arrayHTML(rows,name) {
  return '<div class="matrix-scroll" tabindex="0" role="region" aria-label="'+name+'"><table class="array"><tbody>'+rows.map(row=>
    '<tr>'+row.map(text=>'<td'+(text==='0'?' class="zero"':'')+'>'+text+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

export function matrices(r,key='T',big=false) {
  if (!r.matrices) return '<p class="note">No admissible valuation. There is no evaluated matrix.</p>';
  const m=r.matrices, k=r.columns, n=r.n??r.qubits.length, d=r.encoded?'2<sup>'+n.toLocaleString('en-US')+'</sup>':2**n;
  const names={
    C:['C = JDJ†',d,d,'The Hermitian operator in the displayed basis.'],
    J:['J = [v₁ ⋯ vₖ]',d,k,'Each column is a possibly unnormalized vector. A weight multiplies its outer product.'],
    D:['D = diag(λ₁, …, λₖ)',k,k,'Each diagonal entry is the signed weight of one outer product. The gate factors stay in the vectors.'],
    G:['G = J†J',k,k,'Gram matrix of the columns. Each entry is an inner product. Ying denotes it by M.'],
    T:['T = GDG = J†CJ',k,k,'A positive direction of T gives a physical witness via J. No inverse of G is needed.']
  };
  if (!m.C) delete names.C;
  if (r.encoded) delete names.J;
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
      grid=Array.from({length:d},(_,i)=>[ket(i,n),...m.J.map(col=>complex(col.find(([j])=>i===j)?.[1]||['0','0']))]);
    }else if(key==='D'){
      grid=m.G.map((row,i)=>row.map((_,j)=>i===j?compact(m.D[i]):'0'));
    }else grid=m[key].map(row=>row.map(complex));
    content=arrayHTML(grid,key);
  }
  return picks+top+'<p class="note">'+note+'</p>'+constructionLink(r)+values+content+caption+
    (r.encoded?'<p class="caption">J has '+d+' rows. See Solver trace for the column representation. The entries of D, G and T are indexed by terms.</p>':
    '<p class="caption">J uses the computational basis in qubit order '+esc(r.qubits.join(', '))+'. D, G and T are indexed by terms.</p>');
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
  '<h3>Automata and explicit matrices</h3><p>Choose SWTA or Matrix to run the same input. SWTA uses shared binary rules for amplitudes and a separate automaton for column weights. Matrix constructs explicit column vectors, G and T for predicate inequalities. Each column has one slot per computational basis coordinate.</p>'+
  '<h3>Build the automata</h3><p>Run a named QPF from the paper or the exercises with SWTA, then select <strong>Build SWTA &amp; WFA step by step</strong> in Result or Solver trace. Indexed algorithms show gate counts and column trees in Solver trace. The walkthrough uses the last solved input, including your edits.</p>'+
  '<p><strong>All steps</strong> compares the sizes of all subexpressions. <strong>Build by layer</strong> creates the root states and follows the qubit order. A single SWTA rule gives both child states and branch weights. The weighted finite automaton (WFA) reads the same color word and gives the coefficient of the entire outer product.</p>'+
  '<p><strong>Follow paths</strong> lets you choose a color and basis bits. Each color selects one column of J and one diagonal weight in D. <strong>G &amp; T</strong> shows the inner product of two columns and the sum over middle colors. The walkthrough is computed separately from the timed solve. Its display budget allows up to 12 qubits, 64 expanded terms and 256 subexpressions, subject to the total number of entries and rules.</p>'+
  loopGuide+
  '<h3>Resources and timings</h3><p>Matrix allows 10 seconds of computation per query and SWTA allows 20 seconds. A fresh query starts with separate Z3 state. The text limit is 16 KiB. Up to 48 candidate valuations are traced.</p>'+
  '<p>Named predicates allow up to 19 qubits, 1,024 expanded columns and 524,288 amplitude slots, subject to all three bounds. Indexed QPF allows up to 2,000,000 qubits, 128 terms, 20,000,000 gate and transfer actions, and 40,000,000 statement visits. The dense register has a budget of 16,777,216 coordinate slots. The SWTA also limits the number of simultaneous product paths and rule slots.</p>'+
  '<p>LIMIT means a resource or representation bound was reached. TIMEOUT means the worker reached its time budget. UNKNOWN indicates an inconclusive run. None establishes a property.</p></div>';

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
    '<p>The implementation follows the fixed-register QSMT procedure in §6.2 for open and closed problems. It uses Figure 2 for Factor and Figure 4 for the positive-direction test. It supports a fragment of the draft. The indexed notation and bounded gate macros are editor syntax. No solver is selected by procedure name.</p>'+
    '<p>Structural sharing is inspired by the bottom-up reduction in <a href="https://github.com/fmlab-iis/AutoQ/blob/136e24a373001cd163e6a5342b0e9ba51b44b363/src/reduce.cc" target="_blank" rel="noopener">AutoQ</a>. The weighted rules and path combination in this demo are an independent implementation.</p>'+
    '<h3>Algorithm references</h3><p><a href="https://arxiv.org/abs/quant-ph/9605043" target="_blank" rel="noopener">Grover’s search</a> · <a href="https://arxiv.org/abs/quant-ph/9708016" target="_blank" rel="noopener">Deutsch–Jozsa and Bernstein–Vazirani</a> · <a href="https://quantum.cloud.ibm.com/docs/en/api/qiskit/qiskit.circuit.library.QFTGate" target="_blank" rel="noopener">QFT</a> · <a href="https://arxiv.org/abs/1304.3061" target="_blank" rel="noopener">VQE</a> · <a href="https://arxiv.org/abs/0811.3171" target="_blank" rel="noopener">HHL</a> · <a href="https://arxiv.org/abs/quant-ph/0508139" target="_blank" rel="noopener">Hamiltonian simulation</a></p><p>The examples cover particular circuits, fixed ansatz parameters and an HHL success filter with n − 1 ancillas. Each check establishes only the property written in the editor.</p>'+
    '<h3>Rust source in this build</h3><p><a href="./qsmt.rs.txt?v=n1" target="_blank" rel="noopener">QSMT</a> · <a href="./loop-stream.rs.txt?v=n1" target="_blank" rel="noopener">Gate traversal</a> · <a href="./loop-columns.rs.txt?v=n1" target="_blank" rel="noopener">SWTA</a> · <a href="./loop-dense.rs.txt?v=n1" target="_blank" rel="noopener">Matrix</a> · <a href="./gates.rs.txt?v=n1" target="_blank" rel="noopener">Named gates</a></p>'+
    '<p>All computation runs in a local worker. Share links contain your formula after the # sign. Anyone who receives the link can read it.</p>'+
    '<p><a href="./notices.txt" target="_blank" rel="noopener">'+'Runtime licenses'+'</a> · <a href="./rust-notices.html" target="_blank" rel="noopener">'+'Rust notices'+'</a></p></div>';
}

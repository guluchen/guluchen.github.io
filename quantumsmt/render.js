import {gateRows} from './unfold.js?v=ord1';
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
const trail=(r)=>'<div class="result-summary"><span>'+(r.n??r.qubits.length).toLocaleString('en-US')+' '+((r.n??r.qubits.length)===1?'qubit':'qubits')+'</span><span>'+'Columns'+' '+colorCount(r.columns)+'</span>'+infoLink('trace','View trace')+'</div>';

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
const constructionLink=r=>r.automata&&r.gates?.execution!=='qpf-stream'&&r.columns<=64&&(r.n??r.qubits.length)<=12?
  '<button class="ac-open" data-action="construction">'+icon('scale')+'<span>Build SWTA &amp; WFA step by step</span>'+icon('right')+'</button>':'';

export function overview(r) {
  if(!['SAT','UNSAT'].includes(r.status)){
    const err=r.status==='ERROR';
    const pos=/^(?:Σ )?(\d+):(\d+):/.exec(r.message||'');
    return '<div class="notice">'+statusBadge(r.status,err?'warn':'neutral')+'<h3>'+(
      err?(r.field==='sigma'?'Check the constraint Σ':r.field==='program'?'Check the Hoare triple':'Check the formula C'):r.status==='LIMIT'?'Resource limit':r.status==='TIMEOUT'?'Time limit reached':r.interrupted?'Execution interrupted':'No conclusion')+'</h3><pre class="error-msg">'+esc(r.message||'The solver returned no reason.')+'</pre>'+
      (r.completed!=null?'<p class="note">Completed '+r.completed.toLocaleString('en-US')+' of '+r.declared.toLocaleString('en-US')+' applications. No verdict was inferred.</p>':'')+
      (r.application?'<p class="note">Stopped at application '+(r.completed+1).toLocaleString('en-US')+' in reverse order · <code>'+esc(r.application)+'</code></p>':'')+
      (r.lastJ?'<p class="note">At the last recorded update, J used '+r.lastJ.nodes.toLocaleString('en-US')+' reachable nodes and '+r.lastJ.arcs.toLocaleString('en-US')+' transitions.</p>':'')+
      orderingNote(r.ordering)+
      (r.triple&&r.status==='LIMIT'?'<button class="secondary" data-action="desugar">View QPF</button>':'')+
      (r.interrupted?'<button class="secondary" data-action="retry">Restart &amp; run</button>':r.backend==='matrix'&&['LIMIT','TIMEOUT'].includes(r.status)?'<button class="secondary" data-engine="swta">Run SWTA / WFA</button>':'')+
      (pos?'<button class="secondary" data-error="'+pos[1]+','+pos[2]+'">'+'Go to line '+pos[1]+''+'</button> ':'')+
      '<button class="secondary" data-action="syntax">'+'Syntax guide'+'</button></div>';
  }
  const n=r.n??r.qubits.length, empty=!r.trials.length;
  const head=(cls,title)=>{
    const label=r.triple&&!empty?(r.status==='SAT'?'Counterexample to the triple':'Hoare triple verified'):title;
    return '<div class="verdict">'+statusBadge(r.status,cls)+'<h3>'+label+'</h3></div>'+
      (r.triple?'<div class="s3-verification"><span>C = A − wp(P)(B)</span><button class="textbtn" data-action="desugar">View QPF'+icon('right')+'</button></div>':'');
  };
  if (r.status==='UNSAT'){
    const title=empty?'Inconsistent constraints in Σ':'No positive direction';
    const note=empty?'Z3 found no admissible parameter assignment. No quantum test was needed.':
      r.triple?'Every allowed input has a nonpositive expectation of C. This proves A ⊑ wp(P)(B) under Σ.':
      'Every allowed assignment and state gives a nonpositive expectation. For C = A − B, this proves A ⊑ B under Σ.';
    const sign='C';
    return head(empty?'neutral':'good',title)+'<p class="note">'+note+'</p>'+constructionLink(r)+
      (empty?'':'<div class="mathbox"><div class="equation">⟨ψ|'+sign+'|ψ⟩ ≤ 0</div><div class="caption">'+'For every unit vector and every assignment satisfying Σ'+'</div></div>')+
      '<div class="checks"><div>'+'Classical candidates tested'+'<b>'+r.trials.length+'</b></div><div>'+'Regions excluded'+'<b>'+r.blocked+'</b></div><div>'+'Remaining classical search'+'<b>UNSAT</b></div></div>'+trail(r);
  }
  const w=r.witness;
  if(w.encoded){
    const direction=r.direction.map(([i,z])=>'c<sub>'+(typeof i==='number'?i+1:colorCount(r.indexWords?.[i]?.ordinal??i))+'</sub> = '+complex(z)).join(' &nbsp; ');
    const symbol='C';
    return head('good','Satisfying state found')+
      '<p class="note">The witness is a combination of columns of J. The formula below specifies it without listing all 2<sup>'+r.n.toLocaleString('en-US')+'</sup> amplitudes.</p>'+
      (w.values.length?'<div class="assignment"><span class="label">Parameters</span>'+assignments(w.values)+'</div>':'')+
      '<div class="mathbox"><div class="equation" id="ket">|ψ⟩ = '+(w.norm2==='1'?'Jc':fraction('Jc',radical(w.norm2)))+'</div>'+
      '<div class="direction">'+direction+'</div><div class="caption">Other coefficients are zero. &nbsp; c†Gc = '+num(w.norm2)+'</div></div>'+
      '<div class="fact"><span class="label">'+'Expectation'+'</span><span class="math" id="gap">⟨ψ|'+symbol+'|ψ⟩ = '+num(w.gap)+' &gt; 0</span></div>'+trail(r);
  }
  const [amps,norm]=canonical(w);
  const state=vector(amps,n);
  const formula=norm==='1'?state:fraction(state,radical(norm));
  const cropped=w.support>amps.length;
  const short=amps.length>6 || state.length>220;
  const gap='C';
  return head('good','Satisfying state found')+
    '<p class="note">'+(r.triple?'This input state violates A ⊑ wp(P)(B) under Σ.':'This state has strictly positive expectation. For C = A − B, it refutes A ⊑ B under Σ.')+'</p>'+
    constructionLink(r)+(w.values.length?'<div class="assignment"><span class="label">Parameters</span>'+assignments(w.values)+'</div>':'')+
    '<div class="mathbox"><div class="mathscroll"><div class="equation" id="ket" aria-label="'+esc('Normalized witness')+'">|ψ⟩ = '+(short?'<span class="large-state">'+(w.support||amps.length)+' '+'nonzero amplitudes'+'</span>':formula)+'</div></div>'+
    '<div class="caption">'+'Qubit order'+' &nbsp;'+esc((r.register||r.qubits).join(', '))+'</div></div>'+
    '<div class="fact"><span class="label">'+'Expectation'+'</span><span class="math" id="gap">⟨ψ|'+gap+'|ψ⟩ = '+num(w.gap)+' &gt; 0</span></div>'+
    (short?'<details><summary>'+(cropped?'First '+amps.length+' nonzero amplitudes':'Exact state')+'</summary><div class="longvec">'+state+(cropped?' + …':'')+'</div><p>÷ '+radical(norm)+'</p></details>':'')+
    distribution(w,n)+trail(r);
}
function stepText([type,i,a,b]) {
  i=colorCount(i);
  if(type==='pair')a=colorCount(a);
  if(type==='pivot')return 'Eliminate coordinate '+i+' with pivot '+compact(a)+' &lt; 0';
  if(type==='positive')return 'Positive diagonal at coordinate '+i+' gives '+compact(a)+' &gt; 0';
  if(type==='pair')return 'All diagonal entries are zero. With h = R<sub>'+i+','+a+'</sub> = '+complex(b)+', choose e<sub>'+i+'</sub> + <span style="text-decoration:overline">h</span> e<sub>'+a+'</sub>. Its quadratic form is 2|h|² &gt; 0.';
  return 'The remaining entries in this block are zero.';
}
export function machineTable(rows){
  return '<table class="machines"><thead><tr><th>Representation</th><th>States</th><th>Transitions</th></tr></thead><tbody>'+
    rows.map(([name,[s,t]])=>'<tr><th scope="row">'+name+'</th><td>'+s+'</td><td>'+t+'</td></tr>').join('')+
    '</tbody></table>';
}
export const colorCount=x=>String(x).split(/(\d+\^\d+)/).map(part=>{
  const m=/^(\d+)\^(\d+)$/.exec(part);
  return m?m[1]+'<sup>'+Number(m[2]).toLocaleString('en-US')+'</sup>':esc(part);
}).join('');
export function treeTrace(a){
  if(!a)return '';
  const row=(name,key)=>'<tr><th scope="row">'+name+'</th><td>'+a[key][0].toLocaleString('en-US')+'</td><td>'+a[key][1].toLocaleString('en-US')+'</td></tr>';
  const block=a.posDir;
  return '<section class="tree-trace"><h4>Symbolic SWTA and WFA</h4>'+
    '<p class="note">The color word i selects a column. The SWTA gives its amplitudes J(x,i) at basis word x. A separate weight automaton reads i to supply D(i,i). Repeated intervals share one stored definition.</p>'+
    '<table class="machines"><thead><tr><th>Automaton</th><th>Shared nodes</th><th>Stored arcs</th></tr></thead><tbody>'+
    row('J · Column SWTA','J')+row('D · weights','D')+row('G = J†J','G')+row('GD','GD')+row('T = GDG','T')+'</tbody></table>'+
    '<p class="caption">Each count covers one reachable graph. Nodes encode local transitions, adjacent intervals or weighted alternatives. Arcs include references to shared intervals. The graphs can share nodes with each other.</p>'+
    '<p class="note">G sums over matching basis bits. GDG sums over matching color bits. Both products reuse pairs of states. The solver read '+a.readsThroughGdg+' individual entries to construct these automata.</p>'+
    (block?'<p class="note">PosDir checks '+block.blocks.toLocaleString('en-US')+' distinct nonzero residual block'+(block.blocks===1?'':'s')+' of T. Blocks with identical entries or a common known positive scale share one check. Schur elimination acts on the remaining coupled bits.</p>':'')+
    '<p class="caption">The Matrices tab samples the completed automata after solving.</p></section>';
}
function orderingNote(ordering){
  if(!ordering)return '';
  const label='<p class="note"><strong>Qubit order</strong> · ';
  if(ordering.policy==='fixed')return label+'Fixed. Storage follows the original logical order.</p>';
  if(ordering.policy==='static'&&!ordering.changes)
    return label+'Static. The solver kept the original order for this input.</p>';
  if(!ordering.changes)return '';
  const names={'morton':'Morton order','morton-aligned':'Morton order with aligned blocks',
    'numeric':'numeric order','matching':'frequent pairs','bandwidth':'Cuthill–McKee order'};
  const events=ordering.events?.filter(e=>e.outcome==='applied')??[];
  const initial=events.find(e=>e.phase==='initial');
  const changes=events.filter(e=>e.phase==='live');
  const count=ordering.changes-(initial?1:0);
  const method=initial?(ordering.policy==='static'?'Static. Storage uses ':'Initial layout uses ')+esc(names[initial.method]??initial.method)+'. ':'';
  const during=count?count+' layout change'+(count===1?'':'s')+' during verification. ':'';
  const details=changes.slice(0,8).map(e=>'After update '+e.step.toLocaleString('en-US')+
    ', J went from '+e.beforeJ[0].toLocaleString('en-US')+' to '+e.candidateJ[0].toLocaleString('en-US')+' nodes.').join(' ');
  return label+method+during+
    'Only the storage positions change. Gate order and displayed basis labels stay the same.</p>'+
    (details?'<p class="caption">'+details+'</p>':'');
}
function gateHistory(g){
  const count=g.tape?.count??g.history?.length;
  if(!count)return '';
  const pair=size=>size.map(k=>k.toLocaleString('en-US')).join(' / ');
  const product=g.tape?.product;
  const history=[];
  for(const step of gateRows(g)){
    history.push(step);
    if(g.tape&&history.length>=100)break;
  }
  const rows=history.map((s,i)=>'<tr><th scope="row">'+(i+1)+' · '+esc(s.operation).replaceAll(',',',<wbr>')+'</th>'+
    '<td>'+pair(s.before)+'</td><td>'+pair(s.J)+'</td><td>'+pair(s.D)+'</td></tr>').join('');
  const truncated=count>history.length;
  const parity=g.tape?.paritySteps;
  const summary=parity?'For the first '+parity.toLocaleString('en-US')+' updates, J shows distinct local basis rules / sites tested for parity. Two states track even and odd parity. The rules choose an orthonormal basis for an equal-weight family. D shows nodes / arcs.'+(parity<count?' Later updates show nodes / arcs for both automata.':''):product?'J shows coherent paths / nonzero branches in the moving product term. The paths contribute amplitudes to the same column. They are combined before computing G. D shows nodes / arcs in the weight automaton.':
    'Each cell shows reachable nodes / stored arcs for the current subformula. Read inside out. A multi-qubit outcome uses one projection per bit.';
  return '<details id="gate-history"><summary>Each operation · '+count.toLocaleString('en-US')+' updates</summary>'+
    '<p class="note">'+summary+' A rotation can require several primitive gates. Unitary gates preserve D.</p>'+
    (truncated?'<p class="caption">Showing the first '+history.length+' updates. Final J'+(product?' before combining paths':'')+' &nbsp; '+pair(g.tape.last)+'.</p>':'')+
    '<div class="updates"><table class="machines"><thead><tr><th>Operation</th><th>J before</th><th>J after</th><th>D</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    (g.tape?.complete===false?'<p class="caption">Only part of the trace fit in memory. Verification processed every gate.</p>':
      '<button class="textbtn" data-action="csv">'+icon('download')+'Download gate sizes'+(truncated?' · all '+count.toLocaleString('en-US')+' rows':'')+'</button>')+'</details>';
}
export function trace(r){
  const n=r.n??r.qubits.length;
  const d=n>24?'2<sup>'+n.toLocaleString('en-US')+'</sup>':2**n;
  const sw=!!r.automata;
  const opening='<div class="trace-head"><h3>Search for a positive direction</h3>'+infoLink('matrices','Matrices')+'</div>'+
    '<p class="note">'+(sw?'Each additive choice has a separate color, including equal vectors with different weights. Independent choices in a tensor product occupy disjoint positions in the color word.':'Explicit stores the columns of J and their weights in D. Each missing qubit doubles a local factor’s column count.')+'</p>'+
    (sw?'<div class="checks"><div>QPF nodes<b>'+r.automata.expressions+'</b></div><div>Columns of J<b>'+colorCount(r.columns)+'</b></div></div>':
    '<div class="counts"><div><b>'+r.terms+'</b>Terms</div><div><b>'+r.expanded+'</b>Expanded</div><div><b>'+r.columns+'</b>Columns of J</div></div>')+
    '<p class="trace-rule">'+'C = JDJ† &nbsp;·&nbsp; '+'J ∈ ℂ<sup>'+d+' × '+colorCount(r.columns)+'</sup> &nbsp;·&nbsp; T = GDG</p>';
  const g=r.gates;
  const gates=g?'<h4>'+(sw?'Apply the adjoint to the family':'Factor each term')+'</h4><p class="note">The solver starts with each predicate and applies gates in reverse circuit order. It uses U† on each vector and keeps the outer-product weight.</p>'+
    (g.execution==='qpf-stream'?'<p class="note"><strong>'+g.logical.toLocaleString('en-US')+(g.choices||g.transfers?' gate and measurement applications':' circuit gates')+'</strong> processed one at a time, starting at B. The counts below include the decomposition of rotations.'+(g.assertions?.applied?' The assertions contain '+g.assertions.applied+' additional primitive gates.':'')+'</p>':'')+
    '<div class="checks"><div>Primitive gates<b>'+g.applied+'</b></div><div>'+(sw?'Gate updates on families':'Gate actions on terms')+'<b>'+g.gateActions+'</b></div><div>'+(sw?'Branch / transfer updates':'Branch / transfer actions')+'<b>'+g.transferActions+'</b></div></div>'+
    (Object.keys(g.byGate).length?'<p class="caption">'+Object.entries(g.byGate).map(([k,v])=>esc(k)+' × '+v).join(' · ')+'</p>':'')+
    (g.collections?'<p class="note">The solver reclaimed unreachable automaton nodes '+g.collections.toLocaleString('en-US')+(g.collections===1?' time.':' times.')+'</p>':'')+
    (g.fixedIdentity?'<p class="note">For a complement, U†(I − B)U = I − U†BU. The table tracks changes to B. The identity stays in the family as a separate set of colors.</p>':'')+
    (g.fixedIdentity?'<p class="note">The identity part of I − P is unchanged by a unitary. The trace follows P. Both parts enter the additive normal form.</p>':'')+
    (g.identityUpdates?'<p class="note">'+g.identityUpdates.toLocaleString('en-US')+' gates acted only on independent identity factors. Each update used U† I U = I.</p>':'')+
    (g.invariantPhases?'<p class="note">For '+g.invariantPhases.toLocaleString('en-US')+' fine rotations the solver proved that R_z leaves the current predicate unchanged. It used no angle approximation.</p>':'')+
    orderingNote(g.ordering)+gateHistory(g):'';
  const condition='<div class="trace-sigma"><b>Σ</b><code>'+esc(r.sigma?.trim()||'⊤')+'</code></div>';
  return opening+condition+gates+constructionLink(r)+treeTrace(r.automata)+trialsHTML(r);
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
  const c=r.direction?'<div class="direction">'+r.direction.map(([i,z])=>'c<sub>'+(typeof i==='number'?i+1:colorCount(r.indexWords?.[i]?.ordinal??i))+'</sub> = '+complex(z)).join(' &nbsp; ')+'</div>':'';
  return runs+c+'<p class="trace-end">'+finish+'</p>'+
    '<p class="caption">'+'Each negative pivot gives a Schur complement. Its denominator is positive under the previous tests. When no positive direction exists, Z3 excludes Γ.'+'</p>';
}

function arrayHTML(rows,name) {
  return '<div class="matrix-scroll" tabindex="0" role="region" aria-label="'+name+'"><table class="array"><tbody>'+rows.map(row=>
    '<tr>'+row.map(text=>'<td'+(text==='0'?' class="zero"':'')+'>'+text+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

export function matrices(r,key='T',big=false) {
  if (r.previewWarning) return '<p class="note">'+esc(r.previewWarning)+'</p>';
  if (!r.matrices) return '<p class="note">No admissible valuation. There is no evaluated matrix.</p>';
  const m=r.matrices, k=r.columns, n=r.n??r.qubits.length, d=r.encoded?'2<sup>'+n.toLocaleString('en-US')+'</sup>':2**n;
  const names={
    C:['C = JDJ†',d,d,'This preview of the full operator is available for up to three qubits. Both backends make the decision using T.'],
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
  const dim=x=>x===d?x:colorCount(x);
  const top='<div class="matrix-title"><span class="math">'+title+'</span><span>'+dim(rows)+' × '+dim(cols)+'</span></div>';
  const values=m.values.length?'<div class="sample">'+(r.status==='UNSAT'?'Last excluded assignment':'Witness assignment')+' '+assignments(m.values)+'</div>':'';
  const limit=key!=='C' && (typeof k!=='number'||k>m.G.length);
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
    '<p class="caption">J uses the computational basis in qubit order '+esc((r.register||r.qubits).join(', '))+'. D, G and T are indexed by terms.</p>');
}
export {vector,compact,complex,canonical,statusBadge,infoLink,assignments,num,radical,fraction};
export function syntax(){
  const items=[
    ['1   0_q   1_q','Computational basis projectors on qubit q. Braces also work, as in 0_{q_1}.'],
    ['2   λ A    (x + y) · 0_q','Multiply a predicate by a real expression. Decimal and rational constants are exact.'],
    ['3   0_q ⊗ 1_r','Tensor factors must act on disjoint qubits.'],
    ['4   0_q + 1_r','Addition uses the union of the two supports. Each operand gains the missing identity factors.'],
    ['5   [1 ▷ 0]_q(A)','Transfer the diagonal block indexed by 0 to block 1. The target q must occur in A.'],
    ['6   H[q](CNOT[q,r](A))','Read the inner operation first. A gate denotes U† A U. List distinct qubits of A in gate order.'],
    ['7   M_0[q](A)    M_01[q,r](A)','One measurement outcome gives M† A M. Its probability weight is retained. The built-in measurement reads one computational basis bit per qubit.']
  ];
  const rows=list=>list.map(([code,detail])=>'<section>'+mono(code)+'<p>'+detail+'</p></section>').join('');
  return '<div class="docs"><h3>Write a Hoare triple &nbsp; {A} P {B}</h3>'+
    '<p>Place a precondition A and a postcondition B around a finite program P. Both assertions are quantum predicate formulas (QPFs). Write the statements in execution order.</p>'+
    '<pre class="guide-code">{ 0_q ⊗ 0_r }\n\nH[q];\nCNOT[q,r];\n\n{ CNOT[q,r](H[q](0_q) ⊗ 0_r) }</pre>'+
    '<p>The <strong>QPF</strong> button displays the <a href="https://arxiv.org/html/2612.00595v1#S3.SS1" target="_blank" rel="noopener">Quantum Predicate Formula defined in §3.1</a>. The editor computes the weakest precondition from B, following P backward. The first gate in P becomes the outermost operation. It then shows the verification condition A ⊑ wp(P)(B) and expands C = A − wp(P)(B) into the seven rules. Run solver performs the same translation automatically.</p>'+
    '<p>The braces and the program are editor notation. For finite programs with all outcomes retained, total and partial correctness coincide. See <a href="https://arxiv.org/html/2612.00595v1#S2" target="_blank" rel="noopener">Ying’s §2, Figure 1 and Eq. (5)</a>. A positive expectation of C is a counterexample to the triple.</p>'+
    '<h3>Program statements</h3>'+
    '<section>'+mono('skip;')+'<p>Leave B unchanged. Use skip to compare two predicates directly.</p></section>'+
    '<section>'+mono('q := |0⟩;')+'<p>Initialize q to zero. The weakest precondition is [0 ▷ 0]_q(B) + [1 ▷ 0]_q(B), as in Figure 1, Ax.In.</p></section>'+
    '<section>'+mono('M_0[q];')+'<p>Keep only outcome 0. This editor shorthand for rule (7) contributes M₀† B M₀, retaining its probability. M_1 keeps outcome 1. Use an if statement to include both outcomes.</p></section>'+
    '<section>'+mono('if M[q] = 0 then\n  skip;\nelse\n  X[r];\nfi;')+'<p>Measure one qubit in the computational basis. The branch outcomes contribute M_0[q](B) + M_1[q](X[r](B)), as in <a href="https://arxiv.org/html/2612.00595v1#S4.SS4" target="_blank" rel="noopener">Example 4.2</a>. The guard may also test for 1.</p></section>'+
    '<section>'+mono('{ 0_{q[1..n]} }\nfor i = 1 to n {\n  X[q[i]];\n}\n{ 1_{q[1..n]} }')+'<p>The editor unfolds static for loops and indexed registers as it computes wp. The size n is fixed before expansion. Use integers, n and enclosing counters in qubit indices. Index arithmetic includes +, −, *, / (floor division), % and parentheses. Write for i = 1 to n step 3 for a stride, or use the nested range for j = i+1 to n. Indices begin at 1. Both endpoints are included and a reversed loop is empty.</p></section>'+
    '<p>Braces around the assertions can also be written as '+mono('pre 0_q; X[q]; post 1_q;')+'. Each target must occur in the following predicate. Use I_q to include a qubit with no constraint. The demo supports a finite fragment of qWhile. General while loops and classical assignments require additional verification rules.</p>'+
    '<h3>One formula C, one optional constraint Σ</h3>'+
    '<p>You can also paste one quantum predicate formula from <a href="https://arxiv.org/html/2612.00595v1#S3.SS1" target="_blank" rel="noopener">Ying’s Definition 3.1</a>. Both backends look for a real assignment satisfying Σ and a unit state with ⟨ψ|C|ψ⟩ &gt; 0. To prove A ⊑ B, enter A − B. SAT gives a counterexample. UNSAT proves the order under Σ.</p>'+
    '<section>'+mono('0_q ⊗ 0_r − H[q](CNOT[q,r](CNOT[q,r](H[q](0_q) ⊗ 0_r)))')+'<p>This QPF verifies Bell preparation. Leave Σ empty.</p></section>'+
    '<h3>Classical constraint Σ</h3><section>'+mono('x ≥ 0 ∧ y ≥ 0 ∧ x + y ≤ 1')+'<p>Enter one Boolean combination of real polynomial comparisons. An empty field means ⊤. Use =, ≠, &lt;, ≤, &gt;, ≥, ∧, ∨, ¬ or their keyboard equivalents. Only variables shared by name connect Σ and C.</p></section>'+
    '<p>Coefficients are polynomials over the rationals. Use e.g. '+mono('(x^2 + 1/2) · 0_q')+'. A finite decimal is exact. The solver can represent algebraic solutions using constraints such as '+mono('x^2 = 2 ∧ x > 0')+'.</p>'+
    '<h3>Seven formation rules</h3><p>A and B below stand for QPFs. Substitute formulas for them. The QPF view shows the applied rules and the qubit and classical variables for each subformula.</p>'+
    rows(items)+
    '<h3>Abbreviations and symbols</h3><p>'+mono('I_q')+' expands to '+mono('0_q + 1_q')+'. Use '+mono('I_{q,r}')+' for two qubits. '+mono('¬A')+' means I − A on the qubits of A. Subtraction uses the coefficient −1. The abbreviation 0 requires a support, as in '+mono('0 + 1_q')+'.</p>'+
    '<p>Built-in gates are H, X, Y, Z, S, T, CNOT, CZ and SWAP. The syntax accepts real parameters in '+mono('R_x(θ)[q](A)')+', R_y and R_z. Exact evaluation supports integer multiples of π/4. A streamed R_z(π/2^k) with k &gt; 2 is also supported when the solver can prove it leaves the current predicate unchanged. A valid formula outside the implemented interpretation yields UNKNOWN.</p>'+
    '<h3>SWTA / WFA and Explicit</h3><p>Both backends follow Ying’s §6.2 reduction. They use factors and weights to compute G = J†J and T = GDG, then check T for a positive direction. Ying writes M for G.</p><p><strong>SWTA / WFA</strong> shares amplitude subtrees and stores weights in a separate automaton. <strong>Explicit</strong> stores each column of J as a vector, each weight as a scalar, and G and T as arrays.</p>'+
    '<p><strong>ANF</strong> shows the purely syntactic <a href="https://arxiv.org/html/2612.00595v1#S4.SS3" target="_blank" rel="noopener">§4.3 additive normal form</a>. Each term consists of a real coefficient and one nomial. Additions and scalar multiplications move outside the nomials. The view keeps zero coefficients, repetitions and symbolic parameters. A term may act on fewer qubits than the whole formula. See <a href="https://arxiv.org/html/2612.00595v1#A2.SS2" target="_blank" rel="noopener">Appendix B, Figure 7</a>.</p>'+
    '<p>The ANF viewer displays terms on demand. Run solver uses the original QPF. SWTA / WFA represents the term and weight families symbolically and computes their factors as it processes the formula.</p>'+
    '<p>Select QPF to inspect the §3 formula. For long circuits, look up a gate by its position or download the complete formula. Run solver processes gates backward from B without constructing a long formula string. Solver trace gives the number of primitive updates and a downloadable history.</p>'+
    '<h3>Build the automata</h3><p>Run a small QPF with SWTA / WFA, then select <strong>Build SWTA &amp; WFA step by step</strong>. This teaching view expands small color words into individual root colors. Its graph counts can differ from the compressed solver trace.</p>'+
  '<p><strong>All steps</strong> compares the sizes of all subexpressions. <strong>Build by layer</strong> creates the root states and follows the qubit order. A single SWTA rule gives both child states and branch weights. The weighted finite automaton (WFA) reads the same color word and gives the coefficient of the entire outer product.</p>'+
  '<p><strong>Follow paths</strong> lets you choose a color and basis bits. Each color selects one column of J and one diagonal weight in D. <strong>G &amp; T</strong> shows the inner product of two columns and the sum over middle colors. The walkthrough is computed separately from the timed solve. Its display budget allows up to 12 qubits, 64 expanded terms and 256 subexpressions, subject to the total number of entries and rules.</p>'+
  '<h3>Verification and display</h3><p>Only the QPF preview is shortened for long circuits. Each gate is applied to the current predicate in reverse program order. Long SWTA / WFA runs continue while the solver reports progress. Stop cancels the computation.</p>'+
  '<p>Memory use depends on the register, the shape of the automata and the exact weights. Pasted predicates, classical constraints and explicit measurement branches are checked separately. A resource limit gives no verdict.</p>'+
  '<p>For n physical qubits and k expanded columns, <strong>Explicit</strong> stores 2<sup>n</sup> × k amplitudes in J and k² entries each in G and T. The demo allows 524,288 amplitudes and 1,024 columns. One column fits at 19 qubits, two at 18. Larger examples can still run with SWTA / WFA.</p><p>Explicit runs for up to 10 seconds. Timings include gate evaluation and result decoding and exclude worker startup and page rendering.</p></div>';
}

export function credits(){
  return '<div class="docs"><h3>Theory and algorithm</h3><p><strong>Prof. Mingsheng Ying</strong><br>Centre for Quantum Software and Information, University of Technology Sydney</p><p><a href="https://arxiv.org/html/2612.00595v1" target="_blank" rel="noopener"><em>Quantum Program Verification Needs a New SAT/SMT Solver</em></a>. 2026. <a href="https://arxiv.org/abs/2612.00595" target="_blank" rel="noopener">arXiv:2612.00595v1</a>.</p><p>Credit for the quantum predicate language, satisfiability definitions, additive normal form, QSMT algorithm and numbered paper examples belongs to Prof. Ying. Please cite his paper when using these results.</p><h3>'+'How the computation works'+'</h3>'+
    '<ol><li>'+'Start with {A} P {B}. Compute C = A − wp(P)(B), or enter C directly. The editor sends this QPF and the separate constraint Σ to Rust.'+'</li>'+
    '<li>'+'Normalize C into weighted outer products. J holds their column vectors and D holds their signed weights, so C = JDJ†.'+'</li>'+
    '<li>'+'Compute G = J†J and T = GDG. G is called M in the paper. Z3 proposes real parameters consistent with the assumptions.'+'</li>'+
    '<li>'+'TracePos seeks c with c†Tc > 0. If it succeeds, normalize Jc. Otherwise exclude the arithmetic region Γ and ask Z3 again.'+'</li></ol>'+
    '<p><a href="https://arxiv.org/html/2612.00595v1#S6.SS2" target="_blank" rel="noopener">'+'Read §6.2, equations (23)–(26) and Figures 5–6'+'</a></p>'+
    '<h3>'+'About this implementation'+'</h3>'+
    '<p>'+'This independent demonstration uses Rust and Z3 4.16.0 compiled to WebAssembly. It implements the §6.2 approach for a bounded set of gates, polynomial weights and real constraints. The circuit examples and interface are specific to this demo.'+'</p>'+
    '<h3>SWTA-based algorithms</h3><p><strong><a href="https://guluchen.github.io/" target="_blank" rel="noopener">Prof. Yu-Fang Chen</a></strong><br>Institute of Information Science, Academia Sinica</p><p>Synchronized weighted tree automata (SWTA) were introduced by Parosh Aziz Abdulla, Yu-Fang Chen, Michal Hečko, Lukáš Holík, Ondřej Lengál, Jyun-Ao Lin and Ramanathan S. Thinniyam in <a href="https://arxiv.org/abs/2511.19897" target="_blank" rel="noopener">Parameterized Verification of Quantum Circuits</a>. This demo combines a restricted SWTA representation with the Gram reduction from Prof. Ying’s QSMT algorithm. The combination is an independent experiment.</p>'+
    '<p>The implementation follows the fixed-register QSMT procedure in §6.2 for open and closed problems. It uses Figure 2 for Factor and Figure 4 for the positive-direction test. It supports a fragment of the draft. SWTA / WFA and Explicit use the same §3 parser. Long chains send the same §3 applications to Rust in batches, with Σ separate.</p>'+
    '<h3>Qubit order</h3><p><strong>Static</strong> chooses storage positions once before verification. The solver looks at which qubits interact and tries to keep them close in the tree. Long circuits use a bounded preview. The original order may be retained. <strong>Fixed</strong> keeps the original order throughout. Both settings preserve the circuit order, assertions and basis labels. Explicit uses its own storage.</p>'+
    '<p><a href="./symbolic-ordering.rs.txt?v=ord1" target="_blank" rel="noopener">Order selection</a> · <a href="./symbolic-permutation.rs.txt?v=ord1" target="_blank" rel="noopener">Permutation</a> · <a href="./chain-reorder.rs.txt?v=ord1" target="_blank" rel="noopener">Stream initialization</a></p>'+
    '<p>Structural sharing draws on <a href="https://github.com/fmlab-iis/AutoQ/blob/136e24a373001cd163e6a5342b0e9ba51b44b363/src/reduce.cc" target="_blank" rel="noopener">AutoQ’s bottom-up reduction</a> and its <a href="https://github.com/guluchen/AutoQ/blob/ccca5bc0ddcb716cae2758acfcfadab055e84094/src/weighted.cc#L436-L446" target="_blank" rel="noopener">weighted subtree normalization</a>. For exact weights, the solver can move a common scale onto the incoming edge. Proportional subtrees with identical successors then share storage. The solver keeps all amplitudes and phases. It does not guarantee a minimum number of states.</p>'+
    '<h3>Algorithm references</h3><p><a href="https://arxiv.org/abs/quant-ph/9605043" target="_blank" rel="noopener">Grover’s search</a> · <a href="https://arxiv.org/abs/quant-ph/9708016" target="_blank" rel="noopener">Deutsch–Jozsa and Bernstein–Vazirani</a> · <a href="https://quantum.cloud.ibm.com/docs/en/api/qiskit/qiskit.circuit.library.QFTGate" target="_blank" rel="noopener">QFT</a> · <a href="https://arxiv.org/abs/1304.3061" target="_blank" rel="noopener">VQE</a> · <a href="https://arxiv.org/abs/0811.3171" target="_blank" rel="noopener">HHL</a> · <a href="https://arxiv.org/abs/quant-ph/0508139" target="_blank" rel="noopener">Hamiltonian simulation</a></p><p>The examples cover particular circuits, fixed ansatz parameters and an HHL success filter with n − 1 ancillas. Each check establishes only the property written in the editor.</p>'+
    '<h3>Rust source in this build</h3><p><a href="./qsmt.rs.txt?v=ord1" target="_blank" rel="noopener">QSMT</a> · <a href="./section3-read.rs.txt?v=ord1" target="_blank" rel="noopener">QPF</a> · <a href="./parser.rs.txt?v=ord1" target="_blank" rel="noopener">Σ</a> · <a href="./symbolic-gates.rs.txt?v=ord1" target="_blank" rel="noopener">Gate traversal</a> · <a href="./stream.rs.txt?v=ord1" target="_blank" rel="noopener">QPF stream</a> · <a href="./chain.rs.txt?v=ord1" target="_blank" rel="noopener">Incremental application</a> · <a href="./chain-product.rs.txt?v=ord1" target="_blank" rel="noopener">Product rules</a> · <a href="./chain-parity.rs.txt?v=ord1" target="_blank" rel="noopener">Parity rules</a> · <a href="./symbolic.rs.txt?v=ord1" target="_blank" rel="noopener">ANF to GDG</a> · <a href="./series.rs.txt?v=ord1" target="_blank" rel="noopener">SWTA and WFA</a> · <a href="./symbolic-decision.rs.txt?v=ord1" target="_blank" rel="noopener">PosDir</a> · <a href="./browser.rs.txt?v=ord1" target="_blank" rel="noopener">Explicit</a> · <a href="./gates.rs.txt?v=ord1" target="_blank" rel="noopener">Gate matrices</a></p>'+
    '<p>The <a href="./unfold.js?v=ord1" target="_blank" rel="noopener">program translator</a> unfolds the program locally. The solver runs in a WebAssembly worker. Share links include the editor text and Σ after the # sign. Anyone who receives the link can read them.</p>'+
    '<p><a href="./notices.txt" target="_blank" rel="noopener">'+'Runtime licenses'+'</a> · <a href="./rust-notices.html" target="_blank" rel="noopener">'+'Rust notices'+'</a></p></div>';
}

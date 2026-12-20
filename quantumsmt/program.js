import {uniqueOverview,uniqueTrace,uniqueMatrices} from './unique.js?v=proc1';
import {esc,num,assignments,infoLink,statusBadge,trialsHTML,matrices,overview,icon} from './render.js?v=proc1';

const fmt=n=>Number(n).toLocaleString('en-US');
const basis=n=>n<=27?fmt(2**n):'2<sup>'+fmt(n)+'</sup>';
const ket=n=>'|0<sup>'+fmt(n)+'</sup>⟩';
const prettyProb=v=>v===1?'100%':v===0?'0%':v*100<0.001?'&lt;0.001%':v*100>99.999?'&gt;99.999%':Number((v*100).toFixed(3))+'%';
const exact=x=>x==null?'—':String(x).length<34?num(x):'<details class="exact-value"><summary>Exact fraction</summary><div>'+esc(x)+'</div></details>';

export function programOverview(r){
  if(r.program.unique)return uniqueOverview(r);
  if(r.status==='UNKNOWN')return overview(r);
  const p=r.program, d=p.details, swta=r.backend==='swta',sat=r.status==='SAT',order=r.kind==='order';
  const title=!r.trials.length?'Inconsistent assumptions':sat?(order?'Counterexample found':'Positive direction found'):(order?'The inequality holds':'No positive direction');

  const sizes=swta?'<div class="scale-math"><span>'+basis(r.n)+'<small>basis amplitudes</small></span>'+icon('right')+
    '<span>'+d.states+'<small>SWTA states</small></span></div>':
    '<p class="note">Matrix mode evaluated all '+basis(r.n)+' basis coordinates explicitly.</p>';
  const note=sat?'<div class="program-gap"><span>Witness <span class="math">'+ket(r.n)+'</span></span><span>'+(order?'Gap':'Expectation')+' <span class="math">'+exact(r.witness.gap)+'</span> &gt; 0</span></div>':'';
  const assignmentsHTML=r.witness?.values?.length?'<div class="assignment"><span class="label">Parameters</span>'+assignments(r.witness.values)+'</div>':'';
  const heading=metricName(p);
  const value=p.name==='Energy'?'−z² − x':prettyProb(p.decimal);
  const body=studySummary(r);
  return '<div class="verdict">'+statusBadge(r.status,!r.trials.length?'neutral':sat&&order?'warn':'good')+'<h3>'+title+'</h3></div>'+
    '<div class="program-result"><div class="prob-heading"><span>'+heading+'</span><strong>'+value+'</strong></div>'+
    body+assignmentsHTML+note+sizes+

    '<div class="result-summary"><span>'+fmt(r.n)+' qubits</span><span>'+(swta?d.rules+(d.rules===1?' binary rule · ':' binary rules · ')+d.edges+' branches':'Dense state vector')+'</span>'+infoLink('trace','View trace')+'</div></div>';
}

export function programMatrices(r,key,big){
  if(r.program.unique)return uniqueMatrices(r);
  const p=r.program;
  return '<div class="scale-mat"><h3>Prepared-input subspace</h3><p class="note">The circuit first computes the '+metricNameFor(r.program)+' on '+fmt(r.n)+' qubits. Restricting the inequality to the prepared input leaves one column, '+ket(r.n)+'. The orthogonal complement has zero expectation.</p>'+
    scoreLine(r)+
    matrices(r,key,big)+'</div>';
}

const metricNameFor=p=>metricName(p).toLowerCase();
function metricName(p){
  if(p.name==='Energy')return 'Energy per site';
  if(p.name==='Postselection')return p.details.metric==='Success'?'Success probability':'Conditional fidelity';

  return 'Even parity probability';
}
function scoreLine(r){
  const p=r.program;
  if(p.name!=='Energy')return '<div class="prob-line">'+metricName(p)+' <b>'+exact(p.prob)+'</b></div>';
  return '<div class="prob-line">Energy per site <b>E = x² − x − 1</b></div>';
}
function studySummary(r){
  const p=r.program,d=p.details;
  if(p.name==='Postselection')return '<div class="study-pair"><span>Success <b>'+num(d.success)+'</b></span><span>Fidelity after success <b>'+(d.fidelity==null?'Undefined':num(d.fidelity))+'</b></span></div>'+
    '<p class="note">The target has amplitude ratio 2 ∶ 1 on even and odd words. Fidelity uses the conditional state after tracing out all work bits.</p>';
  return '<div class="math-line">E = (x − ½)² − 5/4 &nbsp; · &nbsp; x = 2uv</div>'+
    '<p class="note">Here (u, v) is the final single-site column and z = u² − v². Over all normalized real product columns the minimum is −5/4. This query checks the bound under your assumptions.</p>';
}
export function programTrace(r){
  if(r.program.unique)return uniqueTrace(r);
  const p=r.program,d=p.details,swta=r.backend==='swta';
  const head='<div class="trace-head"><h3>'+esc(p.name)+' · '+fmt(r.n)+' qubits</h3>'+infoLink('matrices','Matrices')+'</div>';
  const size=swta?d.states+' recursive states and '+d.edges+' edges encode the data register.':'The explicit array stores '+fmt(d.size)+' basis coordinates.';
  let detail;
  if(p.name==='Energy'){
    detail=`<h4>Apply real rotations</h4>
      <p>The local gates send (1, 0) to the column below. Each Ry(a, b) contributes the normalization a² + b² = 1.</p>
      <pre>u = ${esc(d.a)}\nv = ${esc(d.b)}</pre>
      <h4>Contract local observables</h4><p>With x = 2uv and z = u² − v², each periodic ZZ term has expectation z². Each X term has expectation x. The energy per site is −z² − x.</p>`;
  }else{
    const f=d.filters.flatMap((v,i)=>v==null?[]:[i.toString(2).padStart(2,'0')+' → 1/'+v]).join(' · ');
    detail=`<h4>Execute both parity branches</h4><p>Each branch has eight amplitudes indexed by h, l and r. The table counts nonzero entries after each gate or complete sweep.</p>
      <div class="ur-scroll"><table class="machines"><thead><tr><th>After gate</th><th>Even</th><th>Odd</th></tr></thead>
      <tbody>${d.work.map(([n,a,b])=>'<tr><td>'+fmt(n)+'</td><td>'+a+'</td><td>'+b+'</td></tr>').join('')}</tbody></table></div>
      <h4>Keep the flag = 1 branch</h4><p>${esc(f)}. Unlisted control words have zero success amplitude. The remaining work gates act on the selected columns.</p>
      <p>Let u and v be the even and odd work columns. Success is (‖u‖² + ‖v‖²)/2. Conditional fidelity is ‖2u + v‖² / (5(‖u‖² + ‖v‖²)) when success is nonzero.</p>`;
  }
  return '<div class="scale-trace loop-trace">'+head+'<p>'+size+'</p>'+detail+scoreLine(r)+
    '<h4>Check the bound</h4><p>Z3 checks whether the scalar gap on the prepared input can be positive.</p>'+trialsHTML(r)+infoLink('matrices','See the reduced matrix')+'</div>';
}

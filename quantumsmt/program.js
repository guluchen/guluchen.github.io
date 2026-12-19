import {esc,num,assignments,infoLink,statusBadge,trialsHTML,matrices,overview,icon} from './render.js?v=scale2';

const fmt=n=>Number(n).toLocaleString('en-US');
const basis=n=>n<=16?fmt(2**n):'2<sup>'+fmt(n)+'</sup>';
const ket=n=>'|0<sup>'+fmt(n)+'</sup>⟩';
const prettyProb=v=>v===1?'100%':v===0?'0%':v*100<0.001?'&lt;0.001%':v*100>99.999?'&gt;99.999%':Number((v*100).toFixed(3))+'%';
const exact=x=>x==null?'—':String(x).length<34?num(x):'<details class="exact-value"><summary>Exact fraction</summary><div>'+esc(x)+'</div></details>';

function oracleText(p){
  if(p.secret)return 'The phase oracle uses the hidden pattern <code>'+esc(p.secret)+'</code>. The target readout repeats <code>'+esc(p.expected)+'</code>. Both patterns stop after n bits.';
  if(p.oracle==='Unique')return 'Only the all-ones string is marked. The oracle tests every bit.';
  if(p.oracle==='SplitParity')return 'A string is marked when positions 1, 3, 5, … and positions 2, 4, 6, … each contain an odd number of ones. Exactly one quarter qualify.';
  if(p.oracle==='Parity')return 'The oracle returns 1 for an odd number of ones. Exactly half the inputs pass.';
  return 'The oracle returns 0 for every bit string.';
}

function plot(p){
  const h=p.history;
  if(!h.length)return '';
  if(h.length<=4)return '<div class="grover-bars">'+h.map(({round,prob})=>
    '<div><span>'+(round===0?'Initial':round===1?'1 iteration':round+' iterations')+
    '</span><div><i style="width:'+(100*prob)+'%"></i></div><b>'+prettyProb(prob)+'</b></div>').join('')+'</div>';
  const points=h.map(({round,prob})=>(3+round*394/p.rounds).toFixed(3)+','+(62-58*prob).toFixed(3)).join(' ');
  const peak=h.reduce((a,b)=>a.prob>=b.prob?a:b);
  return '<div class="plot"><svg viewBox="0 0 400 66" role="img" aria-label="Success probability from zero to '+p.rounds+' Grover iterations">'+
    '<path d="M3 4H397 M3 33H397 M3 62H397" stroke="#d7e4de" stroke-width="1" stroke-dasharray="4 4"/>'+
    '<polyline points="'+points+'" fill="none" stroke="#127b62" stroke-width="2.3" stroke-linejoin="round"/>'+
    '<circle cx="397" cy="'+(62-58*p.decimal)+'" r="3" stroke="none" fill="#125849"/></svg>'+
    '<div><span>0 rounds</span><span>Peak so far · '+prettyProb(peak.prob)+' at '+peak.round+'</span><span>'+p.rounds+' rounds</span></div></div>';
}

export function programOverview(r){
  if(r.status==='UNKNOWN')return overview(r);
  const p=r.program, d=p.details, swta=r.backend==='swta',sat=r.status==='SAT',order=r.kind==='order';
  const title=!r.trials.length?'Inconsistent assumptions':sat?(order?'Counterexample found':'Positive direction found'):(order?'The inequality holds':'No positive direction');
  const label=p.name==='Grover'?'Marked outcome':p.secret?'Expected output':'Nonzero result';
  const sizes=swta?'<div class="scale-math"><span>'+basis(r.n)+'<small>basis amplitudes</small></span>'+icon('right')+
    '<span>'+d.states+'<small>SWTA states</small></span></div>':
    '<p class="note">Matrix mode computed all '+basis(r.n)+' amplitudes explicitly.</p>';
  const note=sat?'<div class="program-gap"><span>Witness <span class="math">'+ket(r.n)+'</span></span><span>'+(order?'Gap':'Expectation')+' <span class="math">'+exact(r.witness.gap)+'</span> &gt; 0</span></div>':'';
  const assignmentsHTML=r.witness?.values?.length?'<div class="assignment"><span class="label">Parameters</span>'+assignments(r.witness.values)+'</div>':'';
  return '<div class="verdict">'+statusBadge(r.status,!r.trials.length?'neutral':sat&&order?'warn':'good')+'<h3>'+title+'</h3></div>'+
    '<div class="program-result"><div class="prob-heading"><span>'+label+' probability</span><strong>'+prettyProb(p.decimal)+'</strong></div>'+
    plot(p)+
    '<p class="note">'+oracleText(p)+'</p>'+assignmentsHTML+note+sizes+
    '<div class="result-summary"><span>'+fmt(r.n)+' qubits</span><span>'+(swta?d.rules+' binary rules · '+d.edges+' branches':'Dense state vector')+'</span>'+infoLink('trace','View trace')+'</div></div>';
}

function treeTable(p){
  const d=p.details;
  return '<details class="orbit"><summary>Inspect '+d.states+' recursive states and leaf weights</summary>'+
    '<p>One binary rule per state supplies both next states. The leaf flag is the minus sign of the phase'+(p.secret?' after multiplying by the target character':'')+'. Mass is the exact fraction of prefixes reaching each state at depth n.</p>'+
    '<table class="machines rules"><thead><tr><th>State</th><th>0</th><th>1</th><th>Flag</th><th>Mass</th></tr></thead><tbody>'+
    d.next.map(([x,y],i)=>'<tr><th scope="row">'+i+'</th><td>'+x+'</td><td>'+y+'</td><td>'+Number(d.phase[i])+'</td><td>'+esc(d.mass[i])+'</td></tr>').join('')+
    '</tbody></table></details>';
}
function history(p){
  if(!p.history.length)return '';
  return '<details><summary>Inspect all '+p.history.length+' probabilities</summary><table class="machines"><thead><tr><th>Iteration</th><th>Marked probability</th></tr></thead><tbody>'+
    p.history.map(x=>'<tr><th scope="row">'+x.round+'</th><td>'+prettyProb(x.prob)+'</td></tr>').join('')+'</tbody></table></details>';
}
export function programTrace(r){
  const p=r.program,d=p.details,swta=r.backend==='swta';
  const prefix='<div class="trace-head"><h3>'+p.name+' · '+fmt(r.n)+' qubits</h3>'+infoLink('matrices','Matrices')+'</div>'+
    '<div class="scale-trace"><h4>1 · Prepare a uniform superposition</h4><p>Start at '+ket(r.n)+' and apply H to every qubit. Each basis string has amplitude 1/√(2<sup>n</sup>).</p><p>'+oracleText(p)+'</p>';
  const paths=swta?
    '<h4>2 · Sum matching SWTA paths</h4><p>Start with unit mass in state 0. At each bit, send half the mass to each successor. Equal states share the rest of the computation. This contracts the uniform bra with the amplitude tree.</p>'+
    '<p>The solver applied '+d.steps+' transfer steps.'+(d.skipped?' A repeated mass vector of period '+d.period+' accounts for the remaining '+fmt(d.skipped)+' levels.':'')+'</p>'+treeTable(p):
    '<h4>2 · Evaluate the oracle on every input</h4><p>The reference stores '+fmt(d.size)+' amplitudes, applies the Hadamard transform in pairs and explicitly evaluates each phase sign.</p>';
  let body;
  if(p.name==='Grover'){
    const snapshots=(d.reflections||[]).map(x=>'<details class="reflection"><summary>Round '+x.round+' · phase and reflection</summary><div class="checks">'+
      '<div>Mean after the phase flip<b>'+exact(x.mean)+'</b></div><div>Unmarked amplitude factor<b>'+exact(x.off)+'</b></div>'+
      '<div>Marked amplitude factor<b>'+exact(x.on)+'</b></div><div>Probability<b>'+exact(x.prob)+'</b></div></div></details>').join('');
    body='<h4>3 · Apply '+p.rounds+' Grover '+(p.rounds===1?'iteration':'iterations')+'</h4><p>The marked fraction is '+num(p.mass)+'. Start with amplitude factor 1. Each round flips the marked signs and reflects every factor a about their weighted mean μ.</p>'+
      '<div class="math-line">a ↦ 2μ − a</div><p>Multiply each squared factor by its share of the uniform distribution. Sum over the marked outcomes.</p>'+
      snapshots+history(p);
  }else{
    body='<h4>3 · Apply the final Hadamards</h4><p>'+(p.secret?
      'For readout y, each input x contributes the sign (−1)<sup>f(x) + x·y</sup>. The fraction of negative contributions is ':
      'For the all-zero readout, each input contributes the oracle sign (−1)<sup>f(x)</sup>. The fraction of negative contributions is ')+num(p.mass)+'.</p>'+
      '<div class="math-line">amplitude = 1 − 2 · '+num(p.mass)+' = '+num(d.overlap)+'</div><p>'+
      (p.secret?'Square the amplitude to obtain the probability of the requested output.':'The probability of a nonzero outcome is one minus the squared amplitude. The balanced/constant interpretation requires the Deutsch–Jozsa promise.')+'</p>';
  }
  return prefix+paths+body+'<h4>4 · Check the prepared input</h4><div class="prob-line">Event probability '+exact(p.prob)+'</div>'+
    '<p>Input denotes the projector P₀ onto '+ket(r.n)+'. Each circuit expression denotes P₀U†PU P₀, where P selects the event. This equals the event probability times P₀. The solver checks the resulting scalar weight with the classical constraints.</p></div>'+trialsHTML(r);
}
export function programMatrices(r,key,big){
  const p=r.program;
  return '<div class="scale-mat"><h3>Prepared-input subspace</h3><p class="note">The circuit first computes the event probability on '+fmt(r.n)+' qubits. Restricting the inequality to the prepared input leaves one column, '+ket(r.n)+'. The orthogonal complement has zero expectation.</p>'+
    '<div class="prob-line">Event probability '+exact(p.prob)+'</div>'+
    matrices(r,key,big)+'</div>';
}

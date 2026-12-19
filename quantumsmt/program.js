import {uniqueOverview,uniqueTrace,uniqueMatrices} from './unique.js?v=loops1';
import {esc,num,assignments,infoLink,statusBadge,trialsHTML,matrices,overview,icon} from './render.js?v=loops1';

const fmt=n=>Number(n).toLocaleString('en-US');
const basis=n=>n<=27?fmt(2**n):'2<sup>'+fmt(n)+'</sup>';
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
  if(r.program.unique)return uniqueOverview(r);
  if(r.status==='UNKNOWN')return overview(r);
  const p=r.program, d=p.details, swta=r.backend==='swta',sat=r.status==='SAT',order=r.kind==='order';
  const title=!r.trials.length?'Inconsistent assumptions':sat?(order?'Counterexample found':'Positive direction found'):(order?'The inequality holds':'No positive direction');
  const label=p.name==='Grover'?'Marked outcome':p.secret?'Expected output':'Nonzero result';
  const sizes=swta?'<div class="scale-math"><span>'+basis(r.n)+'<small>basis amplitudes</small></span>'+icon('right')+
    '<span>'+d.states+'<small>SWTA states</small></span></div>':
    '<p class="note">Matrix mode evaluated all '+basis(r.n)+' basis coordinates explicitly.</p>';
  const note=sat?'<div class="program-gap"><span>Witness <span class="math">'+ket(r.n)+'</span></span><span>'+(order?'Gap':'Expectation')+' <span class="math">'+exact(r.witness.gap)+'</span> &gt; 0</span></div>':'';
  const assignmentsHTML=r.witness?.values?.length?'<div class="assignment"><span class="label">Parameters</span>'+assignments(r.witness.values)+'</div>':'';
  const heading=p.study?metricName(p):label+' probability';
  const value=p.name==='VQE'?'−z² − x':prettyProb(p.decimal);
  const body=p.study?studySummary(r):plot(p)+'<p class="note">'+oracleText(p)+'</p>';
  return '<div class="verdict">'+statusBadge(r.status,!r.trials.length?'neutral':sat&&order?'warn':'good')+'<h3>'+title+'</h3></div>'+
    '<div class="program-result"><div class="prob-heading"><span>'+heading+'</span><strong>'+value+'</strong></div>'+
    body+assignmentsHTML+note+sizes+
    (p.name==='Grover'?'<div class="ur-links"><button class="textbtn" data-switch="unique">One marked word · symbolic rounds'+icon('right')+'</button></div>':'')+
    '<div class="result-summary"><span>'+fmt(r.n)+' qubits</span><span>'+(swta?d.rules+(d.rules===1?' binary rule · ':' binary rules · ')+d.edges+' branches':'Dense state vector')+'</span>'+infoLink('trace','View trace')+'</div></div>';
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
  if(r.program.unique)return uniqueTrace(r);
  if(r.program.study)return studyTrace(r);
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
  if(r.program.unique)return uniqueMatrices(r);
  const p=r.program;
  return '<div class="scale-mat"><h3>Prepared-input subspace</h3><p class="note">The circuit first computes the '+metricNameFor(r.program)+' on '+fmt(r.n)+' qubits. Restricting the inequality to the prepared input leaves one column, '+ket(r.n)+'. The orthogonal complement has zero expectation.</p>'+
    (p.study?scoreLine(r):'<div class="prob-line">Event probability '+exact(p.prob)+'</div>')+
    matrices(r,key,big)+'</div>';
}

const metricNameFor=p=>p.study?metricName(p).toLowerCase():'event probability';
function metricName(p){
  if(p.name==='VQE')return 'Energy per site';
  if(p.name==='HHL')return p.details.metric==='Success'?'Success probability':'Conditional fidelity';
  if(p.name==='QFT')return 'Probability in the allowed peaks';
  return 'Even parity probability';
}
function scoreLine(r){
  const p=r.program;
  if(p.name!=='VQE')return '<div class="prob-line">'+metricName(p)+' <b>'+exact(p.prob)+'</b></div>';
  return '<div class="prob-line">Energy per site <b>E = x² − x − 1</b></div>';
}
function studySummary(r){
  const p=r.program,d=p.details;
  if(p.name==='HHL')return '<div class="study-pair"><span>Success <b>'+num(d.success)+'</b></span><span>Fidelity after success <b>'+num(d.fidelity)+'</b></span></div>'+
    '<p class="note">Even strings have eigenvalue 1, odd strings have eigenvalue 2. The success branch has amplitude ratio '+d.v+' ∶ '+d.u+'. The exact solution requires 2 ∶ 1.</p>';
  if(p.name==='QFT')return '<div class="math-line">|+⟩<sup>n−'+d.width+'</sup> |0⟩<sup>'+d.width+'</sup> &nbsp;→&nbsp; |+⟩<sup>'+d.width+'</sup> |0⟩<sup>n−'+d.width+'</sup></div>'+
    '<p class="note">The input is uniform on multiples of 2<sup>'+d.width+'</sup>. The QFT has '+esc(d.peaks)+' equal peaks. The check allows only the first '+d.allowed+' output bits to vary.</p>';
  if(p.name==='Ising')return '<div class="math-line">H = ∑<sub>j=1</sub><sup>n−1</sup> X<sub>j</sub>X<sub>j+1</sub> &nbsp; · &nbsp; t = '+fmt(d.ticks)+'π/4</div>'+
    '<p class="note">Each bond flips two neighboring bits together. The event tests even parity on '+(d.sites==='All'?'all sites.':'odd-numbered sites only, starting at site 1.')+'</p>';
  return '<div class="math-line">E = (x − ½)² − 5/4 &nbsp; · &nbsp; x = 2·'+esc(d.a)+'·'+esc(d.b)+'</div>'+
    '<p class="note">Here z = '+esc(d.a)+'² − '+esc(d.b)+'². The minimum over identical real product states is −5/4 at x = 1/2. The check applies your bound and assumptions to this ansatz for the periodic transverse-field Ising chain.</p>';
}
function studyTrace(r){
  const p=r.program,d=p.details,swta=r.backend==='swta';
  const head='<div class="trace-head"><h3>'+p.name+' · '+fmt(r.n)+' qubits</h3>'+infoLink('matrices','Matrices')+'</div>';
  const step=(i,title,text)=>'<h4>'+i+' · '+title+'</h4><p>'+text+'</p>';
  const eq=x=>'<div class="math-line">'+x+'</div>';
  const size=swta?'The representation uses '+d.states+' recursive '+(d.states===1?'state':'states')+' and '+d.edges+' branches. ':'Matrix explicitly stores '+fmt(d.size)+' entries. ';
  let body;
  if(p.name==='QFT'){
    body=step(1,'Prepare multiples of the period','Apply H on the first n − '+d.width+' qubits. The remaining '+d.width+' low bits are zero.')+
      step(2,'Apply the Fourier gates',size+(swta?'In the initial plus run, H gives zero. In the zero run, every lower control is zero.':'After each Hadamard butterfly, inspect every occupied input to the controlled phase gates. No target and lower control are both one.'))+
      '<p>All controlled phases act as the identity on this input. The final bit reversal moves the '+d.width+' free bits to the front.</p>'+
      step(3,'Count the allowed peaks','The lowest '+fmt(d.zero_bits)+' bits must be zero. Each constrained plus bit contributes a factor of 1/2.')+
      eq('P = 2<sup>−max('+d.width+' − '+d.allowed+', 0)</sup> = '+num(p.prob));
  }else if(p.name==='VQE'){
    body=step(1,'Fix the variational family','The same normalized real amplitudes '+esc(d.a)+' and '+esc(d.b)+' are used on all n sites. The solver enforces their squared norm even if the explicit assumption is removed.')+
      eq('|ψ⟩ = ('+esc(d.a)+'|0⟩ + '+esc(d.b)+'|1⟩)<sup>⊗n</sup>')+
      step(2,'Evaluate the periodic Hamiltonian',size+(swta?'Contract one binary rule with I, X and Z. Translation invariance makes the expected value the same at each site.':'Each explicit coordinate with k ones contributes a monomial of degree n. Sum the ZZ diagonal and X bit flips, then divide out each verified factor of the squared norm.'))+
      eq('H = −∑<sub>j</sub> (Z<sub>j</sub>Z<sub>j+1</sub> + X<sub>j</sub>) / n')+
      step(3,'Reduce the energy to a polynomial','Write x = 2·'+esc(d.a)+'·'+esc(d.b)+' and z = '+esc(d.a)+'² − '+esc(d.b)+'². Adjacent Z measurements factor in a product state. Normalization gives x² + z² = 1.')+
      eq('E = −z² − x = (x − ½)² − 5/4')+'<p>This is a bound check for one ansatz. It makes no claim about the minimum over all entangled states.</p>';
  }else if(p.name==='HHL'){
    body=step(1,'Estimate the eigenvalues','Prepare the uniform right-hand side |+⟩<sup>⊗n</sup>. The diagonal system gives even and odd strings equal total mass. Two phase bits for exp(2πi A/4) give exact labels 01 and 10 after the inverse QFT.')+
      step(2,'Rotate the success flag',size+(swta?'Sum the weights of both parity classes in '+d.steps+' transfer steps.':'Compute and store the phase label for each basis word.')+' The two success amplitudes are 1/'+d.u+' and 1/'+d.v+'. Undo phase estimation.')+
      eq('P(success) = ½ (1/'+d.u+'² + 1/'+d.v+'²) = '+num(d.success))+
      step(3,'Normalize the selected branch','Compare the direction ('+d.v+', '+d.u+') against the ideal direction (2, 1). The conditional fidelity is the squared normalized inner product.')+
      eq('F = (2v + u)² / [5(v² + u²)] = '+num(d.fidelity))+
      '<p>The check uses <b>'+metricName(p).toLowerCase()+'</b>. Here u = '+d.u+' and v = '+d.v+'.</p>';
  }else{
    body=step(1,'Evolve the open XX chain','Every term XⱼXⱼ₊₁ commutes with every other term. Apply the exact product of bond rotations at t = '+fmt(d.ticks)+'π/4 to the all-zero state.')+
      eq('U<sub>j</sub> = cos(t) I − i sin(t) X<sub>j</sub>X<sub>j+1</sub>')+
      step(2,swta?'Track the preceding bond':'Apply each bond rotation',size+(swta?'Write eⱼ for a flip on bond j. Site j then reads eⱼ₋₁ ⊕ eⱼ, with both outside bonds fixed to zero. There is at most one path for each output word.':'For each bond, pair basis words that differ at both endpoints. Update the real and imaginary amplitudes together.'))+
      step(3,'Measure '+(d.sites==='All'?'all sites':'odd-numbered sites'),swta?'The product with the parity test has '+d.product+' states, tracking the incoming flip, site parity and result parity. It uses '+d.steps+' transfer steps.'+(d.period?' The mass vector repeats every '+d.period+' steps.':''):'Sum the squared moduli of all accepted words and divide by the total squared norm.');
  }
  const last=step(4,'Test the original inequality','Input is the projector P₀ onto '+ket(r.n)+'. Multiply this projector by the computed '+metricName(p).toLowerCase()+'. After combining signed weights, G = [1] and T = D. Z3 looks for an allowed assignment with a positive entry in T.');
  return head+'<div class="scale-trace">'+body+scoreLine(r)+last+'</div>'+trialsHTML(r);
}

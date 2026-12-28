import {esc,icon} from './render.js?v=tfim1';
const nr=n=>n.toLocaleString('en-US');
const signed=x=>x.replace(/-/g,'−');
const mean=v=>(v.upper+v.lower)/(2*v.denominator);
const approx=x=>signed(x.toFixed(9));
const exact=v=>v.b==='0'?signed(v.a):signed(v.a)+' '+(v.b.startsWith('-')?'−':'+')+' ('+v.b.replace('-','')+')√2';
const time=u=>typeof u==='string'?u:u===1?'π/8':u===2?'π/4':u===4?'π/2':u+'π/8';
export function figureLabel(n){
  const panel={8:'a2',10:'b2',12:'c2',14:'d2'}[n];
  return 'Fig. 17'+(panel?'('+panel+')':'');
}
const source=n=>'<a href="https://arxiv.org/pdf/2511.19340v1#page=22" target="_blank" rel="noopener">Vovrosh et al., '+figureLabel(n)+'</a>';
// Approximate readings of the *plotted polylines* in column 2. These
// values only annotate the UI. They never participate in a verification.
const fig17={8:['−0.415','−0.079','0.015'],10:['−0.415','−0.080','0.001'],12:['−0.415','−0.080','0.000'],14:['−0.415','−0.080','0.000']};
function comparison(n,units){
  const value=typeof units==='string'?(units==='0.4'&&fig17[n]?'−0.403':undefined):fig17[n]?.[units-1];
  return value===undefined?'No comparison is tabulated here for this size and time.':
    'The 2DTN curve in '+source(n)+' gives about <b>'+value+'</b>. '+(units==='0.4'?'This is a reading from the plot.':'This is an interpolation between plotted points.')+(n===14&&units===3?' This time exceeds the MPS and TTN convergence markers.':'');
}

function lattice(c){
  const n=c.n;
  const row=Math.floor((c.center-1)/n),col=(c.center-1)%n;
  const side=Math.min(n,19);
  const start=x=>Math.min(Math.max(0,x-Math.floor(side/2)),n-side);
  const r=start(row),s=start(col);
  const active=new Set(c.cone);
  const dot=side<=4?0.115:side<=8?0.157:0.185;
  let grid='',dots='';
  for(let i=0;i<side;i++){
    grid+='M0 '+i+'H'+(side-1)+'M'+i+' 0V'+(side-1);
    for(let j=0;j<side;j++){
      const index=(i+r)*n+j+s+1;
      const central=index===c.center;
      const on=active.has(index);
      dots+='<circle cx="'+j+'" cy="'+i+'" r="'+(central?dot*1.58:dot)+'" fill="'+(central?'#b84a1a':on?'#007c64':'#c2d1ce')+'"><title>q_'+index+(central?' · readout':on?' · retained':' · outside')+'</title></circle>';
    }
  }
  return '<svg class="grid-map" role="img" aria-label="Readout at row '+(row+1)+', column '+(col+1)+'. '+c.cone.length+' sites in its backward light cone." viewBox="-.55 -.55 '+(side+.1)+' '+(side+.1)+'"><path stroke="#dce6e4" stroke-width="'+(side<=4?.022:.053)+'" d="'+grid+'"/>'+dots+'</svg>';
}

const cell=(label,val)=>'<div><span>'+label+'</span><b>'+val+'</b></div>';
const table=(rows,head)=>'<table class="ising-table"><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+
  '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
const link=(file,text)=>'<a href="./'+file+'.rs.txt?v=tfim1" target="_blank" rel="noopener">'+text+'</a>';
function trace(r){
  const c=r.circuit,a=r.contraction,g=r.gdg;
  return '<h3>How the center is verified</h3>'+
    '<h4>1. Read the complete triple</h4><p>Checked all '+nr(c.operations)+' operations, including the '+nr(c.sites)+' input filters, the readout and both directions of the circuit. The inverse matches up to reordering within commuting layers.</p>'+
    '<h4>2. Work backward from q<sub>'+c.center+'</sub></h4><p>Every retained ZZ block contributes three gates. A whole commuting ZZ layer can extend the support by only one edge.</p>'+
    table(c.layers.map((layer,i)=>[i+1,layer.before+' → '+layer.after,nr(layer.gates)]),['Layer from readout','Active sites','Gates kept'])+
    '<h4>3. Sum the weighted paths</h4><p>Ket and bra share their unobserved output bits. The readout bit is fixed to zero. Each local factor starts as a deterministic WFA. Its final weight depends on the bits read along a path.</p>'+
    '<p>'+a.pathBits+' binary variables. At most '+a.maxBucketBits+' in a single elimination. '+
    (a.mode==='separator'?'Wide factors use a table of exact weights indexed by the remaining local bits. The peak is '+nr(a.peakWeights)+' live weights. '+a.passes+' modular passes determine the exact result.':'The shared diagrams use '+nr(a.internedStates)+' states in total, including '+nr(a.finalWeights)+' distinct final weights.')+'</p>'+
    '<h4>4. Check both bounds</h4><p>For Π = |0…0⟩⟨0…0| and K = U† P<sub>0</sub> U Π, the pullback K† Π K equals p² Π. The flag z checks the lower and upper bounds in two separate blocks.</p>'+
    '<p class="math-line">C = Π ⊗ diag(L² − p², p² − H²)</p>'+
    '<p>SWTA / WFA builds J and D for this reduced difference. It forms G = J†J and T = GDG, then tests T for a positive direction. A direct algebraic sign check must agree.</p>'+
    '<p>'+g.columns+' factor columns, '+g.statistics.readsThroughGdg+' entry reads through GDG. The general SWTA backend uses a separate full gate-by-gate pullback.</p>'+
    '<p class="code-links">Rust sources · '+link('echo-circuit','Gates')+' · '+link('echo-contract','Elimination')+' · '+link('echo-paths','WFA')+' · '+link('echo-frontier','Wide factors')+' · '+link('echo-mod','GDG')+'</p>';
}
function statistics(r){
  const s=r.gdg.statistics;
  return '<h3>Reduced automata</h3><p>'+(r.circuit.sites+1)+' qubits including the flag z. The '+r.gdg.columns+' formal columns are stored as a symbolic family.</p>'+
    table(['J','D','G','GD','T'].map(k=>[k,nr(s[k][0]),nr(s[k][1])]),['Series','States','Transitions'])+
    '<p>The path automata that compute p are separate from these final automata.</p>'+
    '<h4>Exact probability</h4><p class="math-line">'+esc(exact(r.p))+'</p>'+
    '<h4>Magnetization from |0…0⟩</h4><p class="math-line">'+esc(exact(r.m))+'</p>'+
    '<p>'+r.gdg.decisionReads+' entry reads during search and '+r.gdg.validationReads+' during witness validation.</p>';
}
export function isingResult(r,tab,units){
  const c=r.circuit;
  if(!c)return '<section class="ising-result"><div class="check-badge fail">'+esc(r.status)+'</div><h3>No local verdict</h3><p>'+esc(r.message||'The solver did not finish.')+'</p><p>'+(r.status==='LIMIT'?'Try fewer steps. The number of intermediate weights can grow rapidly with circuit depth.':'Local WFA needs the zero-input echo, an unmodified flag and matching inverse gates. For other programs, try SWTA / WFA.')+'</p></section>';
  if(tab!=='result')return '<section class="ising-result">'+(tab==='trace'?trace(r):statistics(r))+'</section>';
  const good=r.status==='UNSAT';
  const m=mean(r.m);
  const label=s=>{const [u,v=1n]=s.split('/').map(BigInt);return 100n%v===0n?String(Number(u)/Number(v)):esc(s);};
  const query=label(r.lower)+' ≤ p ≤ '+label(r.upper);
  return '<section class="ising-result">'+
    '<div class="ising-verdict"><span class="check-badge '+(good?'pass':'fail')+'">'+r.status+'</span><h3>'+(good?'Interval verified':'Interval refuted')+'</h3></div>'+
    '<p>'+query+' · '+(good?'No positive direction.':'The '+r.violated+' bound fails. The flag z = '+(r.violated==='lower'?'0':'1')+' gives a positive direction.')+'</p>'+
    '<div class="ising-pair">'+cell('Probability p of zero',approx(mean(r.p)))+cell('Magnetization 2p − 1',approx(m))+'</div>'+
    '<div class="map-flex">'+lattice(c)+'<div><h4>'+nr(c.cone.length)+' of '+nr(c.sites)+' spins</h4>'+
    '<p>'+nr(c.retained)+' of '+nr(c.evolution)+' forward gates retained. The readout is q<sub>'+c.center+'</sub>.</p>'+
    '<div class="grid-legend"><span>Readout</span><span>In scope</span></div>'+
    (c.n>19?'<small>19 × 19 window</small>':'')+'</div></div>'+
    (units?'<div class="paper-sign"><b>Paper convention · Jt = '+time(units)+'</b><p>With all spins down initially, the circuit gives <b>'+approx(-m)+'</b>. '+comparison(c.n,units)+'</p></div>':'')+
    '<p class="muted-note">This interval checks the discrete circuit. Use Time accuracy to compare a split circuit with continuous evolution.</p>'+
    '<div class="ising-actions"><button data-tab="trace" class="textbtn">Solver trace '+icon('right')+'</button><button data-ising="save" class="textbtn">Save result '+icon('download')+'</button></div></section>';
}
function endpoints(v,invert=false){
  // The report carries outward-rounded integers in trillionths. Only
  // widen those bounds for display. Reversing Z reverses endpoint order.
  const unit=1_000_000;
  const floor=Math.floor((invert?-v.upper:v.lower)/unit);
  const ceil=Math.ceil((invert?-v.lower:v.upper)/unit);
  return '['+signed((floor/unit).toFixed(6))+', '+signed((ceil/unit).toFixed(6))+']';
}
export function accuracyForm(n,steps){
  const times=['0.0','0.1','0.2','0.3',1,'0.4','0.5','0.6','0.7',2,'0.8','0.9','1.0','1.1',3,'1.2','1.25'];
  const match=steps&&steps<=3?'<button type="button" id="acc-match">Use editor time · '+time(steps)+' in '+steps+(steps===1?' slice':' slices')+'</button>':'';
  return `<section class="accuracy">
    <p class="numeric-note"><strong>Independent numerical simulation</strong> · No SWTA, WFA or GDG</p>
    <p>Compare the center magnetization at <strong>one fixed final time</strong>. More slices give a smaller time step. This calculation uses the uniform Ising model with all spins down. It ignores edits to the gates and assertions.</p>
    <form id="acc-form">
      <label>Grid side <i>n</i><input id="acc-n" type="number" min="2" value="`+n+`" step="1" required inputmode="numeric"></label>
      <label>Final time <i>Jt</i><select id="acc-time">`+times.map(r=>'<option value="'+r+'" '+(r==='0.4'?'selected':'')+'>'+time(r)+'</option>').join('')+`</select></label>
      <label>Strang slices<input id="acc-slices" type="number" min="1" value="16" step="1" required inputmode="numeric"></label>
      <button class="check-time" id="acc-run" type="submit">Check error</button>
    </form>
    <div id="acc-presets"><span>Try slices</span>`+[1,2,3,4,8,12,16,32,64].map(s=>'<button type="button" data-slices="'+s+'">'+s+'</button>').join('')+match+`</div>
    <div id="acc-result" aria-live="polite"></div>
    <details><summary>What does this check prove?</summary>
      <p>The target is the expectation of Z at the central site of an open square, with J = 1 and transverse field 2. For even n the readout is the upper right of the four central sites.</p>
      <p class="math-line">H<sub>demo</sub> = −H<sub>paper</sub> = −∑<sub>⟨i,j⟩</sub> Z<sub>i</sub>Z<sub>j</sub> − 2∑<sub>i</sub> X<sub>i</sub></p>
      <p>The Hamiltonian, initial state and observable are real. Reversing the sign of the Hamiltonian conjugates the amplitudes and leaves the measured probabilities unchanged.</p>
      <p>Continuous evolution uses the exponential of the full Hamiltonian. A circuit with k slices uses δ = t / k and repeats the symmetric product below k times.</p>
      <p class="math-line">S(δ) = exp(iδ∑ X) exp(iδ∑ ZZ) exp(iδ∑ X)</p>
      <p>The reference expands the exponential directly in the Chebyshev basis with explicit remainder and rounding bounds. The circuit uses fixed-point rotations. Both keep sites within two lattice edges of the center and bound the effect of the omitted transverse fields. No result from the paper enters either bound.</p>
      <p>PASS proves the absolute difference is at most 0.01. FAIL proves it is larger. INCONCLUSIVE means the bounds are too wide. Large times can lead to the entire physical interval [−1, 1].</p>
      <p>These are independent numerical enclosures. The exact QPF solver checks a separate gate sequence at step length π/8. Both use the same observable after reversing the initial spin convention.</p>
      <p class="code-links">Rust sources · `+link('accuracy-mod','Bounds')+' · '+link('accuracy-chebyshev','Exponential')+' · '+link('accuracy-split','Rotations')+' · '+link('accuracy-shell','Boundary')+`</p>
    </details>
  </section>`;
}
export function accuracyOutput(r){
  if(r.status!=='BOUNDED')return '<div class="paper-sign">'+esc(r.message||r.status)+'</div>';
  const err=r.abs_error;
  const status=err.at_0_01;
  const ok=status==='PASS';
  const title=ok?'Error at most 0.01':status==='FAIL'?'Error exceeds 0.01':'The bounds cannot decide the tolerance';
  const counts=nr(r.n)+' × '+nr(r.n)+' · Jt = '+time(r.Jt??r.time_units)+' · '+r.slices+(r.slices===1?' slice':' slices');
  const bound=x=>signed((Math.ceil(x/1e4)/1e8).toFixed(8));
  const rows=[['Continuous',endpoints(r,true)],['Circuit',endpoints(r.split,true)],['Absolute error',endpoints(err)]];
  return '<div class="accuracy-report"><div class="ising-verdict"><span class="check-badge '+(ok?'pass':'fail')+'">'+status+'</span><h3>'+title+'</h3></div>'+
    '<p>'+counts+' · '+nr(r.active)+' active spins</p>'+table(rows,['Quantity','Certified interval'])+
    '<p>All-down input · '+comparison(r.n,r.Jt??r.time_units)+'</p>'+
    '<details><summary>Why the interval has this width</summary><p>The browser keeps '+r.active+' spins, up to two edges from the center. The native Rust version can use a third ring for a tighter bound. The exponential uses a degree-'+r.chebyshev_degree+' polynomial in the Chebyshev basis.</p>'+
    table([['Continuous',bound(r.numeric_error_upper),bound(r.boundary_error_upper)],['Circuit',bound(r.split.numeric_error_upper),bound(r.split.boundary_error_upper)]],['Upper bounds','Numerical','Boundary'])+
    '<p>The numerical bound covers evaluation, coefficient and time rounding. The boundary bound covers frozen spins. The two total radii are added when bounding the absolute difference.</p></details>'+
    (r.n===14&&r.Jt==='0.4'&&r.slices===64&&r.active===13?
      '<details id="native-64"><summary>Compare with a saved 25-spin calculation</summary><p>The browser keeps 13 spins. In a separate native Rust run, keeping 25 spins tightened the absolute error bound to 0.000363 at the same time and slice count. Both calculations bound the effect of all other spins on the 14 × 14 grid.</p><p><a href="./ising-14-64.json" target="_blank" rel="noopener">View the saved numerical data</a></p></details>':'')+
    '<button class="textbtn" id="acc-save">Save interval data '+icon('download')+'</button></div>';
}

// Proof data come from Rust. Only the illustrative curve uses doubles.
import {esc,icon,num,statusBadge,assignments,infoLink,fraction} from './render.js?v=qpf1';
import {poly} from './construction.js?v=qpf1';
const fmt=n=>Number(n).toLocaleString('en-US');
const power=n=>'2<sup>'+fmt(n)+'</sup>';
const math=x=>'<span class="math">'+x+'</span>';
const symbol=u=>'<i>'+esc(u.variable||'k')+'</i>';
const scale=n=>n%2===0?power(n/2):power((n-1)/2)+'√2';
const eq=x=>'<div class="math-line">'+x+'</div>';
const heading=(title,body)=>'<h4>'+title+'</h4><p>'+body+'</p>';
const precision=(s,d=6)=>Number(Number(s).toPrecision(d)).toString();
const number=s=>{
  const [a,b='1']=String(s).split('/');
  return Number(a)/Number(b);
};
function index(k){
  if(!k)return '∞';
  if(k.a==='0')return esc(k.b);
  const m=(k.a==='1'?'':num(k.a)+' ')+'√<i>N</i>';
  if(k.floor&&k.b==='1')return '⌈'+m+'⌉';
  const shift=k.b==='0'?'':k.b[0]==='-'?' − '+esc(k.b.slice(1)):' + '+esc(k.b);
  return (k.floor?'⌊'+m+'⌋':m)+shift;
}
function binary(k,n){
  if(k.floor||k.b!=='0'||n%2||k.a==='0')return '';
  const [a,b='1']=k.a.split('/');
  if(!/^\d+$/.test(a)||!/^\d+$/.test(b))return '';
  const p=BigInt(b);
  if((p&(p-1n))!==0n)return '';
  return ' = '+(a==='1'?'':esc(a)+' · ')+power(n/2-p.toString(2).length+1);
}
const same=(a,b)=>b&&a.a===b.a&&a.b===b.b;
function domain(u,d=u.domain){
  const v=symbol(u);
  return d.empty?'No admissible integer':same(d.lo,d.hi)?v+' = '+index(d.lo):
    index(d.lo)+' ≤ '+v+(d.hi?' ≤ '+index(d.hi):'');
}
function pct(p){
  return p.loPct===p.hiPct?p.loPct+'%':'['+p.loPct+'%, '+p.hiPct+'%]';
}
function band(p,v){
  return p.lo===p.hi?'P('+v+') = '+p.lo:p.lo+' ≤ P('+v+') ≤ '+p.hi;
}
export function weight(u,v,p='P('+symbol(u)+')'){
  const a=v?.a??u.a,b=v?.b??u.b;
  const coeff=t=>Array.isArray(t)?'('+poly(t)+')':poly(t);
  if(b==='0')return poly(a);
  if(b==='1'&&typeof a==='string'&&a[0]==='-')return p+' − '+num(a.slice(1));
  if(b==='-1')return (a==='0'?'':poly(a)+' ')+'− '+p;
  if(b==='1')return (a==='0'?'':poly(a)+' + ')+p;
  const factor=coeff(b);
  return (a==='0'?'':poly(a)+(factor[0]==='−'?' − ':' + '))+(a==='0'?factor:factor.replace(/^−/,''))+' · '+p;
}
function threshold(u){
  const a=number(u.a),b=number(u.b);
  if(!Number.isFinite(a)||!Number.isFinite(b)||b===0)return null;
  const v=-a/b;
  return v>=0&&v<=1?v:null;
}
function curve(n,u){
  const {domain:d,witness:w}=u;
  const lo=d.lo.ratio, hi=d.hi?.ratio;
  const until=Math.max(lo,hi||0,w?.round.ratio||0);
  if(until>5||same(d.lo,d.hi)||!Number.isFinite(until))return '';
  const width=355, end=Math.max(1.25,Math.ceil(until*4)/4);
  const x=t=>38+width*t/end, y=p=>96-84*p;
  // r = k / sqrt(N). For large registers use the limiting curve only
  // to draw a guide. Both the domain and certificates are supplied by Rust.
  const q=n>100?0:2**(-n/2);
  const prob=r=>Math.sin(q?(2*r+q)*(Math.asin(q)/q):2*r)**2;
  const path=Array.from({length:261},(_,i)=>{const t=end*i/260;return (i?'L':'M')+x(t).toFixed(2)+' '+y(prob(t)).toFixed(2);}).join(' ');
  const circles=n<=12?Array.from({length:Math.floor(end/q)+1},(_,i)=>
    `<circle cx="${x(i*q)}" cy="${y(prob(i*q))}" r="2.5" fill="#07725c"/>`).join(''):'';
  const target=threshold(u);
  const rule=target===null?'':`<path d="M38 ${y(target)}H393" stroke="#a96024" stroke-width="1.4" stroke-dasharray="4 4"/>`;
  const marker=w?`<circle cx="${x(w.round.ratio)}" cy="${y(prob(w.round.ratio))}" r="4.7" fill="#b45316" stroke="white" stroke-width="1.5"/>`:'';
  const marks=[0,.5,1].map(p=>`<path d="M38 ${y(p)}H393" stroke="#d3e4dd"/><text x="32" y="${y(p)+4}" text-anchor="end">${100*p}%</text>`).join('');
  const ticks=Array.from({length:6},(_,i)=>`<text x="${x(i*end/5)}" y="114" text-anchor="middle">${precision(i*end/5,3)}</text>`).join('');
  return `<figure class="ur-plot">
    <svg viewBox="0 0 414 121" role="img" aria-label="Illustration of Grover success against rounds divided by the square root of N. The shaded band shows the allowed interval.">
      <rect x="${x(lo)}" width="${Math.max(1,x(hi??end)-x(lo))}" y="7" height="90" fill="#c7eedb"/>
      ${marks}${ticks}${rule}
      <path d="${path}" fill="none" stroke="#10755f" stroke-width="2.3"/>${circles}${marker}
    </svg>
    <figcaption><span class="ur-range">Allowed ${symbol(u)}</span>${w?'<span class="ur-point">Witness</span>':target===null?'':'<span class="ur-target">Threshold</span>'}
      <span>${symbol(u)} / √<i>N</i></span></figcaption>
  </figure>`;
}

export function uniqueOverview(r){
  const p=r.program,u=p.unique,d=u.domain,w=u.witness;
  const bad=d.empty||u.emptyParameters, unknown=r.status==='UNKNOWN';
  const title=d.empty?'No admissible integer rounds':u.emptyParameters?'Inconsistent assumptions':
    unknown?'No conclusion':w?(r.kind==='order'?'Counterexample found':'Positive direction found'):
    (r.kind==='order'?'The inequality holds':'No positive direction');
  const head=`<div class="verdict">${statusBadge(r.status,bad||unknown?'neutral':w&&r.kind==='order'?'warn':'good')}<h3>${title}</h3></div>`;
  const caption=`<p class="note ur-meta">One marked word ${math('|'+(p.ones?'1':'0')+'<sup>'+fmt(r.n)+'</sup>⟩')} among ${math('N = '+power(r.n))}. ${math('√N = '+scale(r.n))}.</p>`;
  if(bad)return head+caption+`<p class="note">${d.empty?'No nonnegative integer satisfies the round bounds.':'The real assumptions have no solution.'} The inequality has no counterexample.</p>`+infoLink('trace','View trace');
  const b=w?.probability??u.interval;
  const result=Number(u.b)<0&&w||Number(u.b)>0&&!w?'upper':'lower';
  const hasScope=u.variable&&!same(d.lo,d.hi);
  const exact=b.loPct===b.hiPct;
  const metric=unknown?'Outer probability bounds':w?'Certified success at this round count':hasScope?'Success across all allowed rounds':'Certified success probability';
  const value=unknown?pct(b):exact?b.loPct+'%':result==='upper'?'≤ '+b.hiPct+'%':'≥ '+b.loPct+'%';
  const label=w?symbol(u)+' = '+index(w.round)+binary(w.round,r.n):domain(u);
  const upper=w?u.b==='1':u.b==='-1';
  const target=threshold(u);
  const v=symbol(u);
  let note=w?'The reduced gap is positive for this integer.':'No admissible integer and parameter assignment makes the reduced gap positive.';
  if(target!==null&&['1','-1'].includes(u.b)&&!unknown){
    const op=w?(upper?'&gt;':'&lt;'):(upper?'≥':'≤');
    note=`${math('P('+v+') '+op+' '+precision(100*target,10)+'%')} ${w?'for this integer.':'for '+(hasScope?'every allowed integer.':'the specified round count.')}`;
  }
  return head+caption+`<div class="ur-answer">
    <div>${metric}</div>
    <strong>${value}</strong>
    <div class="ur-expression">${math(label)}</div>
    </div>${w?.values?.length?'<div class="assignment">'+assignments(w.values)+'</div>':''}
    <p class="note ur-note">${unknown?esc(r.message):note}</p>
    ${curve(r.n,u)}
    <div class="ur-stat">${r.backend==='swta'?p.details.states+' SWTA states · '+p.details.rules+' binary rules':fmt(p.details.size)+' explicit amplitudes'}${infoLink('trace','View proof')}</div>
    <div class="ur-links"><button class="textbtn" data-switch="${u.b==='1'?'unique':'unique-find'}">${u.b==='1'?'Verify a whole range':'Find a round count'}${icon('right')}</button></div>`;
}

function audit(u){
  const t=symbol(u);
  const rows=u.intervals.map((b,i)=>`<tr><td>${i+1}</td><td>${math(domain(u,b))}</td><td>${pct(b.probability)}</td><td>${b.possible?'Inspect':'Excluded'}</td></tr>`).join('');
  const probes=u.probes.map(b=>`<tr><td>${math(index(b.round))}</td><td>${pct(b.probability)}</td><td>${b.found?'Witness':'—'}</td></tr>`).join('');
  const table=(heads,content)=>`<div class="ur-scroll"><table class="machines"><thead><tr>${heads.map(s=>'<th>'+s+'</th>').join('')}</tr></thead><tbody>${content}</tbody></table></div>`;
  return (rows?`<details class="orbit" open><summary>Intervals examined · ${u.intervals.length===16?'first ':''}${u.intervals.length}</summary>
    ${table(['#','Integer range','Success bounds','Decision'],rows)}</details>`:'')+
    (probes?`<details class="orbit"${u.witness?' open':''}><summary>Integer tests · ${u.probes.length} shown</summary>
      ${table([t,'Success bounds','Result'],probes)}</details>`:'');
}
export function uniqueTrace(r){
  const {unique:u,details:d}=r.program, v=symbol(u);
  const w=u.witness, dense=r.backend==='matrix';
  const header=`<div class="trace-head"><h3>Unique · ${fmt(r.n)} qubits</h3>${infoLink('matrices','Matrices')}</div>`;
  const setup=(r.program.loop?.qpf?.complement?'<p>The postcondition describes failure. Here P('+v+') denotes success. The test asks whether 1 − P('+v+') always meets the lower bound.</p>':'')+heading('1 · Read the iteration bounds',`${v} is a nonnegative integer. <code>sqrtN</code> denotes ${math('√N = '+scale(r.n))}. Round each endpoint inward, preserving strict comparisons.`)+eq(domain(u));
  if(u.method==='empty')return header+'<div class="scale-trace ur-trace">'+setup+'<p>'+(u.domain.empty?'No integer survives.':'Z3 found no admissible real assignment.')+'</p></div>';
  const tree=heading('2 · Count the marked words',
    'The tree starts in state 0. A '+(r.program.ones?'zero':'one')+' bit enters the rejecting state 1 forever. The all-'+(r.program.ones?'ones':'zeros')+' word is the only accepting path.')+
    `<table class="machines"><thead><tr><th>State</th><th>Read 0</th><th>Read 1</th><th>Accept</th></tr></thead><tbody>${(d.next||[]).map(([l,h],i)=>`<tr><th>${i}</th><td>${l}</td><td>${h}</td><td>${d.phase[i]?'Yes':'No'}</td></tr>`).join('')}</tbody></table>
    <p>The solver counts paths by repeated squaring. Counts above one are grouped as “many”. ${d.products} small matrix products certify a single marked word.</p>`+
    eq('Marked fraction = 1 / N = 2<sup>−'+fmt(r.n)+'</sup>');
  const rotation=heading('3 · Reduce the repeated Grover gates',
    'The oracle changes the sign of the marked amplitude. The reflection about the uniform state preserves the span of the marked word and the uniform sum of unmarked words. Each round rotates by 2θ.')+
    eq('sin θ = 1 / √N<br>P('+v+') = sin²((2'+v+' + 1)θ)')+
    (u.method==='period'?'<p>At two qubits the exact probabilities repeat every three rounds.</p>':
    `<p>Rust bounds the angle with integer arithmetic and ${u.precision} fractional bits. It halves the angle into [0, 1], encloses the sine using its alternating series and restores the probability with ${math('p ↦ 4p(1 − p)')}. Each step includes the peak at ½ when the interval crosses it.</p>
    <p>Only the plot uses floating point. For large registers it draws the limiting curve ${math('sin²(2'+v+' / √N)')}. All verdicts use certified bounds or exact rationals.</p>`);
  const checked=heading('4 · Test the reduced gap with Z3',
    r.program.loop?.qpf?.mode==='reset'?'Initialization makes the weakest precondition a multiple of I. Each input direction has the same scalar gap.':'Both predicates are restricted to the prepared all-zero input. The reduced form is affine in the probability.')+
    eq('T = [ '+weight(u)+' ]')+
    `<p>${dense?'The exact minimum and maximum are attained at integer rounds.':'An interval is excluded if neither probability endpoint can give a positive gap. Remaining intervals can be split into smaller integer ranges.'} A witness must have a strictly positive gap throughout its probability enclosure for a single assignment of the parameters.</p>`+
    (r.n>2?`<details class="orbit"><summary>Why 0 and 1 are strict bounds</summary><p>At n &gt; 2, ${math('x = 2 cos(2θ) = 2 − 4/N')} is rational and nonintegral. If success were 0 or 1, ${math('2 cos((2'+v+' + 1)2θ)')} would be ±2. The cosine recurrence expresses this as a monic integer polynomial in x. Its rational roots must be integers.</p></details>`:'')+
    `<div class="checks"><div>Classical solver checks<b>${u.z3}</b></div><div>Intervals excluded<b>${u.rejected} / ${u.boxes}</b></div></div>`+
    audit(u)+(w?eq(v+' = '+index(w.round)+binary(w.round,r.n)+'<br>'+band(w.probability,v))+
      (w.values.length?'<div class="assignment">'+assignments(w.values)+'</div>':''):'');
  const denseSteps=heading('2 · Prepare the explicit state',
    'Matrix stores all '+fmt(d.size)+' amplitudes. The all-'+(r.program.ones?'ones':'zeros')+' address is the only marked entry.')+
    heading('3 · Test the admissible integer rounds',
    'Apply the sign flip and inversion about the mean through the upper bound. Track the exact smallest and largest probabilities in the range.');
  return header+'<div class="scale-trace ur-trace">'+setup+(dense?denseSteps:tree+rotation)+eq(band(u.interval,v))+checked+
    '<div class="ur-stat">'+statusBadge(r.status,r.status==='SAT'?'warn':'good')+infoLink('result','Back to result')+'</div></div>';
}
const matrix=items=>'<span class="ur-matrix" style="--cols:'+items[0].length+'">'+items.flat().map(item=>'<span>'+item+'</span>').join('')+'</span>';
export function uniqueMatrices(r){
  const {unique:u,details:d}=r.program, v=symbol(u);
  const reset=r.program.loop?.qpf?.mode==='reset';
  const tr=r.backend==='swta'?heading('Oracle transfer','Rows are source states. Columns are destination states. Each entry counts outgoing bit choices.')+
    eq('M = '+matrix(d.transfer)+' &nbsp; M<sup>n</sup> = '+matrix(d.power.map(row=>row.map(i=>i===2?'≥2':i))))+
    '<p>The powered entries display counts capped at 2. From state 0, the accepting state 0 has exactly one path of length n.</p>':'';
  return '<div class="scale-trace ur-trace"><h3>From the oracle to one scalar</h3>'+tr+
    heading('Grover iteration','Use the ordered basis consisting of the marked word and the uniform unmarked state. The initial coordinates are (sin θ, cos θ).')+
    eq('U = '+matrix([['cos 2θ','sin 2θ'],['−sin 2θ','cos 2θ']]))+
    eq('U<sup>'+v+'</sup> = '+matrix([['cos 2'+v+'θ','sin 2'+v+'θ'],['−sin 2'+v+'θ','cos 2'+v+'θ']]))+
    (reset?heading('Weakest precondition after initialization','The reset maps the pulled-back postcondition to a scalar times I. The solver checks one representative block. All input directions have the same gap.')+
      eq('G = [ 1 ] &nbsp; · &nbsp; '+power(r.n)+' identical blocks'):
      heading('Prepared-input check','The scalar event probability multiplies the all-zero projector. With one normalized input column the Gram matrix is the identity.')+
      eq('J = [ |0<sup>'+fmt(r.n)+'</sup>⟩ ] &nbsp; G = [ 1 ]'))+
    eq('D = T = [ '+weight(u)+' ]')+
    (u.interval?eq(band(u.witness?.probability||u.interval,v)):'')+
    (u.witness?'<p>At '+math(v+' = '+index(u.witness.round))+', the gap '+math(weight(u,u.witness))+' is strictly positive.</p>':'')+
    '<div class="ur-stat">'+(reset?'One representative block':'One column after restriction')+infoLink('trace','View proof')+'</div></div>';
}
import {esc,num,statusBadge,infoLink,assignments,matrices,icon} from './render.js?v=loops1';
import {poly} from './construction.js?v=loops1';

const fmt=x=>Number(x).toLocaleString('en-US');
const exactCount=s=>esc(s).replace(/\b\d+\b/g,n=>BigInt(n).toLocaleString('en-US'));
const ket=['|0⟩','|1⟩','|+⟩','|−⟩','|+i⟩','|−i⟩'];
const power=k=>'2<sup>−'+fmt(k)+'</sup>';
const math=x=>'<span class="math">'+x+'</span>';
const row=(a,b)=>'<div class="loop-kv"><span>'+a+'</span><strong>'+b+'</strong></div>';
const table=(head,rows)=>`<div class="ur-scroll"><table class="machines"><thead><tr>${head.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${rows.map(a=>'<tr>'+a.map(b=>'<td>'+b+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
const section=(title,body)=>'<h4>'+title+'</h4>'+body;
const stateName=i=>math(ket[i]);
function metric(p){
  const v=p.loop.event;
  const names={Zero:'Probability of all zeros',AllOnes:'Probability of all ones',Nonzero:'Probability of a nonzero outcome',
    'Even(All)':'Even parity probability','Even(OddSites)':'Even parity on odd sites',SplitParity:'Joint odd parity probability'};
  return names[v]||'Probability of '+esc(v);
}
function exact(p){
  if(p.power>8)return (p.complement?'1 − ':'')+power(p.power);
  if(p.parts&&p.parts[1]!=='0'){
    const [a,b]=p.parts;
    const negative=b.startsWith('-'),v=negative?b.slice(1):b;
    return (a==='0'?'':num(a)+(negative?' − ':' + '))+(a==='0'&&negative?'−':'')+(v==='1'?'':num(v)+' · ')+'√2';
  }
  return num(p.prob);
}
function entered(p){
  const t=p.loop;
  return `<div class="loop-summary"><span>${esc(t.rule)}</span><b>${exactCount(t.count)} gate applications</b></div>`;
}
export function loopNote(r){
  return r.program.loop?entered(r.program):'';
}
export function loopTrace(r){
  const t=r.program.loop;
  if(!t)return '';
  const counts=row('Loops in source',fmt(t.loops))+row('Gate statements',fmt(t.gates))+
    row('Gate applications',exactCount(t.count))+row('Readout','<code>'+esc(t.event)+'</code>');
  const reduced=t.applied!=null&&t.count!==String(t.applied)?
    (t.poweredBlocks?'<p>Rust used repeated squaring for '+fmt(t.poweredBlocks)+' local block'+(t.poweredBlocks===1?'':'s')+'. The executor applied '+fmt(t.applied)+' local matrix action'+(t.applied===1?'':'s')+'.</p>':
    '<p>After removing complete periods of individual repeated gates, '+fmt(t.applied)+' gates remain.</p>'):'';
  return `<div class="loop-trace"><h3>${esc(t.rule)}</h3>${counts}
   <p>${esc(t.reason)}</p>${reduced}<details><summary>How to read these counts</summary>
    <p>Each gate inside a loop counts once per iteration. MCZ, CP and controlled rotations count as single operations. These counts describe the circuit. The solver may evaluate a repeated block in one step.</p>
    <p>The Rust compiler checks the loop bounds, indices, ordered gates and readout of this input before selecting a reduction.</p>
   </details></div>`;
}
export function gateOverview(r){
  const p=r.program,d=p.details,sat=r.status==='SAT',order=r.kind==='order',unknown=r.status==='UNKNOWN';
  const title=unknown?'No certificate':sat?(order?'Counterexample found':'Positive direction found'):
    (!r.trials.length&&!p.widePower?'Inconsistent assumptions':order?'The inequality holds':'No positive direction');
  const exactValue=math(exact(p));
  const rounded=p.decimal==null?null:Number((p.decimal*100).toPrecision(7));
  const value=p.power>8||rounded==null||rounded<0||rounded>100||(p.prob!=='0'&&rounded===0)||(p.prob!=='1'&&rounded===100)?
    exactValue:rounded+'%';
  const statement=unknown?esc(r.message):!r.trials.length&&!p.widePower?'No assignment satisfies the stated constraints.':sat?(order?'The left side exceeds the right side on the prepared input.':'The expectation on the prepared input is positive.'):
    (order?'No allowed assignment violates this bound.':'No positive expectation is possible.');
  const sizes=r.backend==='matrix'?fmt(d.size)+' explicit amplitudes':d.runs?fmt(d.segments)+' rule '+(d.segments===1?'range':'ranges'):
    d.next?fmt(d.states)+' carry states · '+fmt(d.edges)+' transitions':fmt(d.states)+' states · '+fmt(d.rules)+' binary rules';
  const note=d.next?`<p class="note">The solver evaluated ${fmt(d.steps)} pair steps and skipped ${fmt(d.skipped)} after matching the full recurrence.</p>`:'';
  return `<div class="verdict">${statusBadge(r.status,unknown?'neutral':sat&&order?'warn':'good')}<h3>${title}</h3></div>
    <div class="program-result loop-result"><div class="prob-heading"><span>${metric(p)}</span><strong>${value}</strong></div>
    ${entered(p)}${note}<p class="note">${statement}</p>
    ${r.witness?.values?.length?'<div class="assignment">'+assignments(r.witness.values)+'</div>':''}
    <div class="result-summary"><span>${fmt(r.n)} ${r.n===1?'qubit':'qubits'}</span><span>${sizes}</span>${infoLink('trace','See steps')}</div></div>`;
}
function productTrace(d){
  const runs=d.runs.map(a=>[a.first===a.last?fmt(a.first):fmt(a.first)+' – '+fmt(a.last),a.cycle.map(stateName).join(' ')]);
  return section('One rule per level',`<p>Both weighted branches point to the same next state. The weights are the two amplitudes of the local state in the table. Repeat the pattern to the end of each range.</p>
   ${table(['Qubits','Local states'],runs)}${d.segments>runs.length?'<p>First '+runs.length+' ranges shown.</p>':''}
   <p>${fmt(d.states)} state per level · ${fmt(d.rules)} different weight pairs · ${fmt(d.powers)} powered blocks.</p>
   <p>${d.factors.flatMap((count,i)=>count?[stateName(i)+' × '+fmt(count)]:[]).join(' &nbsp; ')}</p>`);
}
function walkTrace(d,n){
  const next=d.next.map(([q,b,v,w])=>['q'+q,b,'q'+v,math(esc(w))]);
  return section('Build the carry transitions',`<p>The first qubit starts with amplitudes ${math('('+d.initial.map(esc).join(', ')+')')}. Each step pairs the carry with ${math('|0⟩')}, emits one output bit and leaves a new carry.</p>${table(['From','Bit','To','Weight'],next)}
  <p>At the last position, emit the carry itself. In this table, h = 1/√2.</p>`)+
  section('Contract with the readout',`<p>For each emitted bit, pair transitions from the state and its conjugate. The product has ${fmt(d.pairEdges)} weighted transitions before the readout filter. It tracks ${fmt(d.slots)} coefficients including the readout state.</p>
   ${row('Two-site blocks',fmt(n-1))}${row('Evaluated',fmt(d.steps))}${row('Skipped',fmt(d.skipped))}
   ${d.period?row('Exact cycle length',fmt(d.period)):''}`);
}
export function gateTrace(r){
  const p=r.program,d=p.details,t=p.loop;
  const details=r.backend==='matrix'?section('Explicit state vector',`<p>Apply the gates to all ${fmt(d.size)} amplitudes. Sum the squared magnitudes of words satisfying <code>${esc(t.event)}</code>.</p>`):
    d.runs?productTrace(d):d.next?walkTrace(d,r.n):
    section('Share equal subtrees',`<p>Counts include the unit leaf. Every other state emits a binary rule. A zero-weight branch contributes no edge.</p>${table(['Gate','States','Edges'],d.history.map(([i,n,e])=>[i===0?'Start':i+' · '+esc(t.names?.[i-1]||'Final'),fmt(n),fmt(e)]))}
     <p>Contract the tree with the readout using ${fmt(d.pairs)} distinct subtree and readout-state pairs.</p>`);
  return loopTrace(r)+`<div class="scale-trace loop-trace">${details}
   ${section('Check the prepared input',row('Event probability',math(exact(p))))}
   <p>Multiply the event probability by the input projector. A strictly positive value of the resulting scalar gap gives SAT.</p>
   ${p.widePower?'<p>The power of two is kept symbolically. Rust encloses its positive tail by 2<sup>−512</sup> and asks Z3 to certify the sign across that interval. An inconclusive interval gives UNKNOWN.</p>':''}
   ${infoLink('matrices','See the reduced matrix')}</div>`;
}
export function gateMatrices(r,key,big){
  const p=r.program;
  const lines=p.widePower?`<div class="math-line">J = |0<sup>${fmt(r.n)}</sup>⟩ &nbsp; G = [1]</div>
     <div class="math-line">T = D = [ (${poly(p.a)}) + (${poly(p.b)}) P ]</div>
     <div class="math-line">P = ${exact(p)}</div>
     <p class="note">The exact power of two is displayed symbolically. The sign certificate uses an enclosure.</p>`:matrices(r,key,big);
  return `<div class="scale-mat"><h3>Prepared-input subspace</h3>
    <p class="note">The input is fixed to the all-zero word. After the circuit is evaluated, the order check is a scalar comparison on this single column.</p>
    <div class="prob-line">${metric(p)} <b>${math(exact(p))}</b></div>${lines}</div>`;
}

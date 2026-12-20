// The worker supplies the fully resolved syntax and the projector data.
// Render the actual proof even when every procedure has been renamed.
import {esc,icon,num} from './render.js?v=qpf1';
import {poly} from './construction.js?v=qpf1';
import {weight} from './unique.js?v=qpf1';
const fmt=n=>Number(n).toLocaleString('en-US');
const math=x=>'<span class="math">'+x+'</span>';
const pow=n=>n===0?'1':n<=9?fmt(2**n):'2<sup>'+fmt(n)+'</sup>';
const eq=x=>'<div class="qpf-equation">'+x+'</div>';
const ket='|0<sup>n</sup>⟩';

export function expandButton(t){
  return t?.qpf?.inline?'<button type="button" class="textbtn macro-open" data-action="show-expansion">'+icon('code')+'View expanded QPF'+icon('right')+'</button>':'';
}
export function expansionHTML(code,id){
  const url=new URL(location.href);
  url.hash=new URLSearchParams({q:code,e:id}).toString();
  return `<div class="docs definition qpf-preview">
    <p>These are the gates produced by the WebAssembly parser. Each parameter has been substituted. Fresh loop indices keep nested variables separate. Loops keep their bounds.</p>
    <p><code>circuit { A; B; }(Q)</code> means <code>A(B(Q))</code>. The gate sequence runs A first. Its weakest precondition is computed from Q in reverse gate order.</p>
    <div class="qpf-actions"><button class="secondary" type="button" data-action="copy-expansion">${icon('copy')}Copy expanded QPF</button>
    <a href="${esc(url.href)}" target="_blank" rel="noopener">Open in a new editor ${icon('external')}</a></div>
    <pre id="qpf-expanded">${esc(code)}</pre>
    <p>The new tab keeps your original program intact. Select Run solver there to verify this expanded version.</p>
  </div>`;
}
export function roundNote(t){
  if(!t.qpf||t.iterations==null)return '';
  const k=t.iterations,once=k==='1';
  if(!/^\d+$/.test(k))return '<div class="round-note">Preparation runs once. Each of the '+esc(k)+' rounds applies the oracle, then diffusion.</div>';
  return `<div class="round-note">Preparation runs once. ${k==='0'?'The loop is skipped.':(once?'One round applies':esc(/^\d+$/.test(k)?fmt(k):k)+' rounds each apply')+' the oracle, then diffusion.'}</div>`;
}

export function prePost(r){
  const t=r.program.loop,q=t.qpf;
  if(!q)return '';
  const identity=r.program.order?.case==='identity';
  const pre=identity?'I':'P₀';
  const gap=q.a==='1'&&q.b==='-1'?pre+' − R':q.a==='-1'&&q.b==='1'?'R − '+pre:'('+poly(q.a)+') '+pre+' + ('+poly(q.b)+') R';
  const labels=`<div class="qpf-proof"><h4>Precondition and postcondition</h4>
    <p>${q.mode==='unitary'?(identity?'The reference predicate is the identity I.':'The zero-word projector is '+math('P₀ = |z⟩⟨z|')+' with '+math('z = '+ket)+'.'):'The input is '+(q.mode==='reset'?'arbitrary. Initialization prepares '+math(ket)+' before the first gate.':'restricted to '+math(ket)+' by the zero measurement branch.')}</p>
    <p>Start with the basis test <code>${esc(q.target)}</code>. It accepts ${math(pow(q.free))} basis ${q.free?'words':'word'}.</p>
    ${q.suffix?`<p>Pull the test back through the last CNOT sweep. Each control contributes to one XOR. The projector Q requires <strong>${esc(q.test)}</strong>.</p>`:''}
    ${q.complement?'<p>The postcondition is the complement I − Q. A positive gap refutes the lower bound on failure and witnesses a higher success probability.</p>':''}
    <p>Write U for the circuit and R for the pullback of Q. The solver computes the overlap s on the zero word.</p>
    ${eq('R = U†QU &nbsp; · &nbsp; s = ⟨0<sup>n</sup>|R|0<sup>n</sup>⟩')}
    ${q.mode==='unitary'?
      '<p>For a unitary circuit the weakest precondition is U† post U. The order must hold on every input vector.</p>'+eq('C = '+gap):
      q.mode==='reset'?
        '<p>For one site, initialization sums both transfer terms. On every site together this gives sI for the test Q.</p>'+
        eq('Init0<sub>i</sub>(A) = [0 ▷ 0]<sub>i</sub>(A) + [1 ▷ 0]<sub>i</sub>(A)')+
        eq('C = ('+weight(q,null,'s')+') I'):
        '<p>The full zero branch gives P₀ R P₀ = s P₀.</p>'+eq('C = ('+weight(q,null,'s')+') P₀')}
    <p>${r.kind==='order'?'C is the left side minus the right side. A positive direction refutes the order.':'The query asks whether C has a positive direction.'}</p>
  </div>`;
  const show=q.inline?expandButton(t):`<details class="qpf-gates"><summary>Resolved gates</summary><pre>${esc(q.expanded||'# No gates')}${q.suffix?'\n# Output test\n'+esc(q.suffix):''}</pre></details>`;
  return show+labels;
}

export function orderProof(r){
  const o=r.program.order;
  if(!o)return '';
  const dims=math(pow(o.rankPower)),basis=o.basis.map(esc).join(', ');
  const sub=o.case==='identity'?'The range of R has one common eigenvalue for C. The kernel, when present, has another. One representative per nonempty subspace suffices.':o.case==='contained'?
    'The overlap is 1, so Rz = z. The input projector and R agree along z. Combine their weights on that direction.':
    o.case==='orthogonal'?'The overlap is zero, so z is perpendicular to the range of R.':
    'Resolve z along the range and kernel of R. Take u along Rz and v along (I − R)z. Then '+math('z = √s u + √(1 − s) v')+'.';
  return `<div class="qpf-order"><h4>Check the full operator</h4>
    <p>R = U†QU has rank ${dims}. ${o.case==='identity'?'':'Write z = '+math(ket)+'. '}${sub}</p>
    ${o.case==='contained'&&r.program.loop.qpf.a==='1'&&r.program.loop.qpf.b==='-1'?eq('Cz = 0'+(o.basis.includes('r')?' &nbsp; · &nbsp; Cr = −r':'')):''}
    ${o.basis.includes('r')?'<p>All remaining directions in the range of R perpendicular to z have the same weight. One unit vector r represents that whole subspace.</p>':''}
    <p>The displayed basis is (${basis}). Every omitted direction contributes zero or a repeated eigenvalue. A positive direction in the reduced matrix is a counterexample in the original space.</p>
    ${r.witness?.amplitudes?.length?'<p>One counterexample has coordinates proportional to '+math(r.witness.amplitudes.map(([i,z])=>'('+esc(z[0])+') '+esc(o.basis[i])).join(' + '))+' in this basis. Its normalized gap is '+math(num(r.witness.gap))+'.</p>':''}
  </div>`;
}

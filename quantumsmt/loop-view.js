import {esc,icon,overview,matrices,infoLink,trialsHTML,num} from './render.js?v=gt1';
import {expandButton} from './predicate-view.js?v=gt1';
const fmt=n=>n.toLocaleString('en-US');
const row=(k,v)=>`<div class="loop-kv"><span>${k}</span><strong>${v}</strong></div>`;
const table=(head,rows)=>`<div class="ur-scroll" tabindex="0"><table class="machines"><thead><tr>${head.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead><tbody>${rows.map(c=>'<tr>'+c.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
const words=n=>n<=24?fmt(2**n):'2<sup>'+fmt(n)+'</sup>';
const states=['0','1','+','−','+i','−i'];
function tree(t){
  return `<span class="tree-path">${esc(t.root)} · ${t.runs.map(([s,n])=>
    '|'+states[s]+'⟩'+(n>1?'<sup>⊗'+fmt(n)+'</sup>':'')).join(' ')}${t.truncated?' …':''}</span>`;
}

function sizesButton(t){
  if(!t.history?.count)return '';
  return '<button type="button" class="gs-open" data-action="gate-sizes">'+icon('scale')+
    '<span>SWTA size after each gate<small>'+fmt(t.history.count)+' steps · View or export CSV</small></span>'+icon('right')+'</button>';
}
export function gateOverview(r){
  const {loop:t,details:d}=r.program;
  const slot=r.backend==='swta'?'tree rule slots':'explicit amplitude slots';
  return overview(r)+`
    <section class="loop-summary" aria-label="Gate execution">
      <span>Backward through ${fmt(t.logical)} gates</span>
      <b>${fmt(t.applied)} gate actions${t.transfers?' · '+fmt(t.transfers)+' transfers':''}</b>
      <span>${esc(t.rule)}</span><b>${fmt(d.cells)} ${slot}</b>
    </section>`+sizesButton(t)+expandButton(t);
}
export function gateTrace(r){
  const {loop:t,details:d}=r.program;
  const sw=r.backend==='swta', count=t.applied+t.transfers;
  const calls=t.calls.map(c=>`<button class="jump-call" data-line="${c.definition}" aria-label="Go to ${esc(c.name)} on line ${c.definition}"><code>${esc(c.name)}(${esc(c.args.join(', '))})</code> · line ${c.definition}</button>`);
  const samples=t.samples.map(([n,i,name,b,a])=>[fmt(n),'v<sub>'+i+'</sub>',esc(name),fmt(b)+' → '+fmt(a)]);
  const columns=d.columns.map((c,i)=>['v<sub>'+(i+1)+'</sub>',fmt(sw?c.paths:c.cells),
    r.matrices?num(r.matrices.D[i]):'—']);
  const preview=sw?d.columns.map((c,i)=>`<div class="column-tree"><b>v<sub>${i+1}</sub></b>${c.paths?c.preview.map(tree).join(' + '):'0'}${c.paths>c.preview.length?' + …':''}</div>`).join(''):'';
  return `<section class="loop-trace">
    <div class="trace-head"><h3>${fmt(r.n)} qubits · ${sw?'SWTA':'Matrix'}</h3>${infoLink('matrices','Matrices')}</div>
    <h4>1. Expand the gate definitions</h4>
    <p>A procedure supplies gates. Its operand is the postcondition. A sequence U₁ then U₂ sends Q to U₁†U₂†QU₂U₁.</p>
    ${expandButton(t)}
    ${calls.length?'<details><summary>Calls in the source · '+calls.length+'</summary><div class="loop-sources">'+calls.join('')+'</div></details>':''}
    ${t.unused.length?'<p>Unused definitions · '+esc(t.unused.join(', '))+'</p>':''}
    <h4>2. Put the predicate in additive normal form</h4>
    <p>${r.kind==='order'?'Subtract the right predicate from the left. ':''}Expand sums, tensor products and missing identities. Each of the ${r.columns} terms supplies one vector vᵢ and one signed weight λᵢ.</p>
    <div class="trace-rule">C = ∑ λᵢ |vᵢ⟩⟨vᵢ| = JDJ†</div>
    <h4>3. Apply each adjoint gate in reverse order</h4>
    <p>Start with the basis vector of each term. Replace v by U†v at a gate. A gate acting on several terms is executed once for each affected term. Transfers act on the selected branches.</p>
    ${row('Gates after expanding loops',fmt(t.logical))}
    ${row('Gate actions across all terms',fmt(t.applied))}
    ${row('Transfer actions',fmt(t.transfers))}
    <p>${Object.entries(t.byGate).map(([g,n])=>esc(g)+' × '+fmt(n)).join(' · ')}</p>
    ${sizesButton(t)}
    ${samples.length?'<p>Preview of '+fmt(samples.length)+' of '+fmt(count)+' actions in execution order.</p>'+
      table(['Step','Term','Action',sw?'Paths':'Coordinates'],samples):''}
    ${sw?`<p>After each action, compare affected rules. Share equal structure, add amplitudes of identical paths in the same vector and remove zero contributions. Different terms stay in separate columns.</p>
      ${row('Reduction passes',fmt(t.reductions))}
      ${row('Peak paths in a column after reduction',fmt(t.peak))}
      ${row('Equal paths combined',fmt(d.merged))}
      ${row('Zero contributions removed',fmt(d.zero))}`:''}
    <h4>4. Store the columns and weights</h4>
    <p>J has ${words(r.n)} rows and ${r.columns} columns. ${sw?'Each path records one pair of branch weights per qubit. The weight automaton reads the term index and supplies λᵢ.':'Matrix stores an explicit amplitude index for every coordinate of every column.'}</p>
    ${row(sw?'Rule slots for all final paths':'Final amplitude slots',fmt(d.cells))}
    ${table(['Column',sw?'Paths':'Coordinates','Weight in D'],columns)}
    ${r.columns>columns.length?'<p>First '+columns.length+' columns shown.</p>':''}
    ${sw?'<details><summary>Inspect the column trees</summary><p>Read each row as a sum of product vectors. The root weight multiplies the whole path. Here h = 1/√2. Repeated identical rules are grouped for display.</p>'+preview+'</details>':''}
    <h4>5. Form G and T</h4>
    <p>Gᵢⱼ = ⟨vᵢ|vⱼ⟩. ${sw?'Each inner product sums over every pair of paths, including interference terms.':'Each inner product sums over the computational basis.'} G is M in the draft.</p>
    <div class="trace-rule">Tᵢⱼ = ∑ₖ Gᵢₖ λₖ Gₖⱼ</div>
    <p>The solver accumulates ${fmt(d.products)} products in the ${r.columns} × ${r.columns} matrix T. A positive value of c†Tc gives a nonzero Jc.</p>
    <h4>6. Search for a positive direction</h4>
    <p>Z3 supplies an assignment satisfying the remaining assumptions. TracePos tests T at that assignment. A failed search excludes the region described by its sign tests.</p>
    ${trialsHTML(r)}
  </section>`;
}
export function gateMatrices(r,key,big){
  return matrices(r,key,big);
}

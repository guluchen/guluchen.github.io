// All coefficients, branch weights, color assignments and Gram entries
// come from Rust. These functions only select paths and typeset the data.
import {esc, icon, num, compact, complex, fraction, vector, assignments, machineTable} from './render.js?v=loops1';

const word=(x,n)=>x.toString(2).padStart(n,'0');
const ket=(x,n)=>'|'+word(x,n)+'⟩';
const zero=z=>z[0]==='0' && z[1]==='0';
const sub=(name,i)=>name+'<sub>'+i+'</sub>';
const idx=(name,i,j)=>sub(name,(i+1)+', '+(j+1));
const v=c=>sub('<i>v</i>',c+1);
const color=c=>sub('κ',c+1);
const count=(n,s)=>n+' '+s+(n===1?'':'s');
const math=x=>'<span class="ac-math">'+x+'</span>';
const code=x=>'<code>'+esc(x)+'</code>';
const plural=(n,s,p)=>n+' '+(n===1?s:p);
const neg=s=>s[0]==='−';
const wrap=s=>'('+s+')';
const kernel=(a,b)=>'|'+a+'⟩⟨'+b+'|';
const val=(z,paren=false)=>{
  if(z[1]==='0'&&!/ /.test(z[0]))return num(z[0]);
  if(z[0]==='0'&&z[1]!=='0'&&!/ /.test(z[1])){
    return (z[1]==='1'?'':z[1]==='-1'?'−':num(z[1]))+'<i>i</i>';
  }
  const t=complex(z);
  return paren?wrap(t):t;
};

export function poly(a,context=0){
  if(!Array.isArray(a)){
    if(/^[a-zA-Z_]/.test(a))return '<i>'+esc(a)+'</i>';
    return /^-?\d+(?:\/\d+)?$/.test(a)?num(a):compact(a);
  }
  const [op,...xs]=a;
  const p=op==='+'||op==='-'?1:op==='*'||op==='/'?2:3;
  let s;
  if(op==='+'){
    // Lead with a variable when Z3 emits a negative constant first.
    if(xs.length===2&&typeof xs[0]==='string'&&xs[0].startsWith('-')&&!neg(poly(xs[1])))xs.reverse();
    s=xs.map((x,i)=>{
      const t=poly(x,p);
      return !i?t:neg(t)?' − '+t.slice(1):' + '+t;
    }).join('');
  }else if(op==='-')s=xs.length===1?'−'+poly(xs[0],2):xs.map(x=>poly(x,p+1)).join(' − ');
  else if(op==='*'){
    const sign=xs[0]==='-1'?'−':'';
    s=sign+xs.slice(sign?1:0).map((x,i)=>{
      const t=poly(x,p);
      return i&&neg(t)?wrap(t):t;
    }).join(' · ');
  }else if(op==='/')s=fraction(poly(xs[0]),poly(xs[1]));
  else if(op==='^')s=poly(xs[0],4)+'<sup>'+poly(xs[1])+'</sup>';
  else s=esc(op)+'('+xs.map(x=>poly(x)).join(', ')+')';
  return p<context?wrap(s):s;
}
function symbolic([a,b]){
  if(b==='0')return poly(a);
  const t=poly(b,2);
  return (a==='0'?'':poly(a)+(neg(t)?' − ':' + '))+
    (a==='0'?t:t.replace(/^−/,''))+'<i>i</i>';
}

function tabulate(labels,rows,cls=''){
  return `<div class="ac-table ${cls}"><table><thead><tr>${labels.map(l=>'<th scope="col">'+l+'</th>').join('')}</tr></thead>
    <tbody>${rows.map(([active,...row])=>`<tr${active?' class="is-current"':''}>${row.map(x=>'<td>'+x+'</td>').join('')}</tr>`).join('')}</tbody></table></div>`;
}

const go=(step,label,col)=>`<button class="ac-link" data-ac-step="${step}"${col==null?'':' data-ac-col="'+col+'"'}>${label}</button>`;
const pick=(c,active=false)=>`<button class="ac-color" data-ac-pick="${c}" aria-label="Color ${c+1}" aria-pressed="${active}">${color(c)}</button>`;
const brief=(amps,n,limit=6)=>vector(amps.slice(0,limit),n)+(amps.length>limit?' + …':'');
const summary=(label,body,id,open=false)=>`<details data-ac-details="${id}"${open?' open':''}><summary>${label}</summary>${body}</details>`;

// The unnormalized vector v and the coefficient of |v⟩⟨v| stay separate.
function column(f,c){
  const a=f.vectors[c];
  const ketHTML=brief(a,f.qubits.length,8);
  return `<div class="ac-column"><span class="ac-vector">${v(c)} = ${ketHTML}</span>
    <span class="ac-scalar">W(${color(c)}) = ${poly(f.wfa[0][c])}</span></div>`+
    (a.length>8?summary('All '+a.length+' nonzero amplitudes',math(vector(a,f.qubits.length)),'amps'):'');
}


function label(f,last,order){
  if(last&&order)return 'Difference A − B';
  const title={basis:'Basis '+f.label,identity:'Identity '+f.label,apply:f.label,
    scale:f.factor==='-1'?'Negate weights':'Scale weights',add:'Add terms',tensor:'Tensor product',complement:'Complement'}[f.op];
  return (f.names.length?f.names.join(' = ')+' · ':'')+title;
}
function formula(data,i){
  const f=data.frames[i];
  const [a,b]=f.inputs.map(j=>go(j,'Step '+(j+1)+(data.frames[j].names.length?' · '+esc(data.frames[j].names[0]):'')));
  let body;
  switch(f.op){
    case 'add':body=a+' + '+b;break;
    case 'tensor':body=a+' ⊗ '+b;break;
    case 'complement':body='I − '+a;break;
    case 'scale':body=poly(f.factor,2)+' × '+a;break;
    case 'apply':body=code(f.label)+'('+a+')';break;
    default:body=code(f.label)+' = '+(f.op==='basis'?kernel(f.bit,f.bit):'∑<sub>x</sub> '+kernel('x','x'));
  }
  const prefix=f.names.map(s=>code(s)+' = ').join('')+(i===data.frames.length-1&&data.order?'C = A − B = ':'');
  return '<div class="ac-formula">'+prefix+body+'</div>';
}
function describe(f){
  switch(f.op){
    case 'basis':return 'Start with one color. The tree gives branch '+f.bit+' amplitude 1 and the other branch 0. Set the outer-product weight to 1.';
    case 'identity':return 'Create one color for each '+f.qubits.length+'-bit basis word. Each tree selects one word with amplitude 1. All outer products have weight 1.';
    case 'scale':return 'Keep every tree branch. Multiply each outer-product weight by '+math(poly(f.factor))+'.';
    case 'complement':return 'Start with an identity on this register. Append the input columns with their weights negated.';
    case 'tensor':return 'Pair each left term with each right term. Interleave their trees in qubit order '+code(f.qubits.join(', '))+'. Multiply their two outer-product weights.';
    case 'add':return 'Take the terms from both operands. Give identical vectors one color and add their signed weights.';
    case 'apply':
      if(f.gate==='H')return 'Replace the two branches '+math('(a, b)')+' by '+math('(a + b, a − b)')+'. The factor '+math(fraction('1','√2'))+' occurs on both sides of the outer product, so divide its weight by 2.';
      if(f.gate==='CNOT')return 'Swap the 0 and 1 branches of '+code(f.targets[1])+' when '+code(f.targets[0])+' is 1. Keep the outer-product weight.';
      if(f.gate==='Z')return 'Negate amplitudes with '+code(f.targets[0])+' = 1. The weight stays fixed. A probability factor enters through a separate scaling step.';
      if(/^M[01]$/.test(f.gate))return 'Keep the '+f.gate[1]+' branch of '+code(f.targets[0])+' and set the other amplitudes to zero. Leave the weight unchanged.';
      if(f.gate.startsWith('['))return 'Move the selected input amplitudes to the indicated output branch. All other branches vanish. Keep the weight.';
      return 'Apply the adjoint of '+code(f.label)+' to each column. The local action below gives the new branch amplitudes. Keep the weight.';
  }
}
function gateMap(f){
  if(!f.entries)return '';
  const n=f.targets.length;
  const actions=Array.from({length:1<<n},(_,b)=>{
    const amps=f.entries.filter(e=>e[1]===b).map(([a,_,z])=>[a,z]);
    return math(ket(b,n)+' ↦ '+vector(amps,n));
  });
  return summary('Local action on '+esc(f.targets.join(', ')),`<div class="ac-actions">${actions.join('')}</div>
    <p>Each map acts on the column. ${f.divisor!==1?'The normalization is already accounted for in the weight.':'Qubits outside this gate keep their values.'}</p>`,'action');
}
function originLink(data,[i,row],showInput){
  const f=data.frames[i], [, ,c,w]=f.origins[row];
  return go(i,'Step '+(i+1)+' · '+color(c),c)+(showInput?' '+math(brief(f.vectors[c],f.qubits.length,4))+' · weight '+math(poly(w,0)):'');
}

function origins(data,f,c){
  const selected=f.origins.filter(o=>o[2]===c);
  const source=selected[0][4];
  const padding=f.missing.some(m=>m.length);
  const merged=f.origins.length>f.vectors.length;
  const row=([term,mask,k,w,refs])=>{
    const missing=f.missing[term];
    const left=refs.length?refs.map(link=>originLink(data,link,false)).join(' ⊗ '):f.op==='basis'?code(f.label):'Identity '+(term+1);
    return [k===c,'#'+(term+1),left,...(padding?[missing.length?code(missing.join(',')+' = '+word(mask,missing.length)):'—']:[]),
      math(poly(w)),pick(k,k===c)];
  };
  let text='';
  if(source.length&&selected.length===1){
    text=`<div class="ac-inputs"><span>${source.length===1?'Input':'Inputs'}</span>
      ${source.map(link=>originLink(data,link,true)).join(' ⊗ ')}</div>`;
  }
  if(selected.length>1){
    const sum=selected.map(o=>poly(o[3])).map((x,j)=>j&&neg(x)?' − '+x.slice(1):(j?' + ':'')+x).join('');
    text=`<p class="ac-merged">${selected.length} terms give the same vector. ${math('W('+color(c)+') = '+sum+' = '+poly(f.wfa[0][c]))}</p>`;
  }
  const explanation=(padding?'<p>For each missing qubit, expand '+math('I = '+kernel(0,0)+' + '+kernel(1,1))+'. Each entry below fixes the added bits.</p>':'')+
    (merged?'<p>Rows with the same output color contribute to one weight. A zero sum keeps its color slot.</p>':'')+
    '<p>Colors are local to each step. The input links follow the corresponding vector. Weights here are contributions before merging.</p>';
  const table=tabulate(['Term','From',...(padding?['Added bits']:[]),'Weight','Output'],f.origins.map(row),'ac-sources');
  const info=count(f.terms,'term')+' → '+f.origins.length+' expanded → '+count(f.vectors.length,'color');
  return {text,details:summary(info,explanation+table,'origins',padding||selected.length>1)};
}


// Local state indices are disjoint between layers. The last layer has
// one terminal. A zero edge targets slot zero by convention.
function path(f,c,x){
  const n=f.rules.length, states=[0], trace=[], offsets=[0];
  let killed=false;
  for(let d=0;d<n;d++){
    offsets.push(offsets[d]+f.rules[d].length);
    const bit=(x>>(n-d-1))&1;
    const edges=f.rules[d][states[d]][d?0:c];
    const [to,z]=edges[bit];
    trace.push({bit,edges,z,from:states[d],dead:killed});
    if(zero(z))killed=true;
    states.push(to);
  }
  const amplitude=f.vectors[c].find(([i])=>i===x)?.[1]??['0','0'];
  return {trace,offsets,states,amplitude};
}
const state=(i,m='s')=>sub(m,i);
function bitsPicker(f,x){
  const n=f.qubits.length, w=word(x,n);
  return `<div class="ac-word"><span>Basis bits</span>${f.qubits.map((q,d)=>
    `<button data-ac-bit="${d}" aria-label="Toggle ${esc(q)}, currently ${w[d]}"><span>${esc(q)}</span> ${w[d]}</button>`).join('')}
    ${math(ket(x,n))}</div>`;
}
const node=(name,level,x,cls)=>`<span class="ac-node ${cls}" style="--x:${x}%;--d:${level}">${name}</span>`;

// Expand the first two levels to show both children of every rule.
// Repeated labels are the same state. This is the run on one color.
function smallTree(f,c,x,p){
  const n=f.rules.length;
  const pos=(d,k)=>100*(k+0.5)/(2**d);
  let items='', lines='', current=[{s:0,dead:false}];
  for(let d=0;d<=n;d++){
    const next=[];
    current.forEach(({s,dead},k)=>{
      const on=(x>>(n-d))===k;
      const a=pos(d,k);
      const cls=(on?'chosen ':'')+(dead?'dead ':'')+(d===n?'end':'');
      items+=node(state(p.offsets[d]+s),d,a,cls);
      if(d===n)return;
      f.rules[d][s][d?0:c].forEach(([to,z],b)=>{
        const q=k*2+b, dest=pos(d+1,q);
        const chosen=(x>>(n-d-1))===q;
        const killed=dead||zero(z);
        next.push({s:to,dead:killed});
        const edge=(chosen?'chosen ':'')+(killed?'dead':'');
        lines+=`<path d="M ${a} ${d*100} C ${a} ${d*100+28}, ${dest} ${d*100+19}, ${dest} ${d*100+50} V ${(d+1)*100}" class="${edge}"/>`;
        const index=q<<(n-d-1);
        items+=`<button class="ac-edge ${edge}" style="--x:${dest}%;--d:${d+.5}" data-ac-prefix="${index}" data-ac-depth="${d+1}"
          aria-label="Choose prefix ${word(q,d+1)}"><b>${b}</b><span>× ${val(z)}</span></button>`;
      });
    });
    current=next;
  }
  return `<div class="ac-tree" style="--depth:${n}">
    <svg aria-hidden="true" viewBox="0 0 100 ${n*100}" preserveAspectRatio="none">${lines}</svg>${items}</div>`;
}
function forkPath(f,c,p){
  return `<div class="ac-forks">${p.trace.map(({edges,from,bit,dead},d)=>
    `<div class="ac-fork"><div>${code(f.qubits[d])} ${state(p.offsets[d]+from)}</div>
      <svg viewBox="0 0 36 60" aria-hidden="true"><path d="M1 30 H9 L32 7 H35 M9 30 L32 53 H35"/></svg>
      <div>${edges.map(([to,z],b)=>`<button class="${bit===b?'chosen ':''}${dead||zero(z)?'dead':''}" data-ac-branch="${d}" data-ac-value="${b}">
        <b>${b}</b> <span>× ${val(z)}</span> → ${math(state(p.offsets[d+1]+to))}</button>`).join('')}</div></div>`).join('')}</div>`;
}
function weightPath(f,c){
  return `<div class="ac-chain">${f.wfa.map((layer,d)=>
    `<div class="ac-segment"><span class="ac-node chosen">${state(d,'w')}</span><span class="ac-tail" aria-hidden="true"></span>
      <div><span>${d===0?color(c):'∗'}</span> <span>× ${poly(layer[d?0:c])}</span></div></div>`).join('')}
    <span class="ac-node chosen end">${state(f.wfa.length,'w')}</span></div>`;
}

function allRules(f,c,p){
  const tree=[], chain=[];
  const branch=(d,[s,z])=>math(val(z)+' → '+state(p.offsets[d+1]+s));
  f.rules.forEach((level,d)=>level.forEach((row,s)=>row.forEach(([left,right],k)=>{
    const active=p.states[d]===s && (d>0||k===c);
    tree.push([active,code(f.qubits[d]),math(state(p.offsets[d]+s)),d?'∗':pick(k,c===k),branch(d,left),branch(d,right)]);
  })));
  f.wfa.forEach((layer,d)=>layer.forEach((w,k)=>{
    chain.push([d>0||k===c,math(state(d,'w')),d?'∗':pick(k,c===k),math(poly(w)),math(state(d+1,'w'))]);
  }));
  return summary('All SWTA rules and WFA transitions',`<h4>SWTA · ${count(tree.length,'binary rule')}</h4>
    <p>Each row gives both children as weight → state. A weight of 0 kills that branch regardless of the target. ${math(state(f.swta[0]-1))} has leaf value 1.</p>
    ${tabulate(['Qubit','State','Color','0 child','1 child'],tree,'ac-rules')}
    <h4>WFA · ${count(chain.length,'transition')}</h4>
    <p>Start at ${math(state(0,'w'))}. End at ${math(state(f.W[0]-1,'w'))} with final weight 1. ${f.qubits.length>1?'The symbol ∗ is the only choice after the root. The solver only stores the first weights because every suffix edge has weight 1.':''}</p>
    ${tabulate(['From','Read','Weight','To'],chain,'ac-weights')}`,'rules');
}

function machines(f,c,x){
  const p=path(f,c,x), n=f.rules.length;
  const factors=p.trace.map(({z})=>neg(val(z))?wrap(val(z)):val(z,true));
  const w=f.wfa[0][c];
  const small=n<=2&&f.rules.every(level=>level.every(row=>row.every(rule=>rule.every(([,z])=>z[1]==='0'&&/^-?\d$/.test(z[0])))));
  const wfact=n===1?'':n===2?' × 1':' × 1<sup>'+(n-1)+'</sup>';
  return `<div class="ac-machines ${small?'':'long'}">
      <section class="ac-swta">
        <div class="ac-cardhead"><h4>SWTA</h4><span>${f.swta[0]} states · ${count(f.swta[1],'binary rule')}</span></div>
        <p>${small?'Read '+f.qubits.map(code).join(' then ')+'. Boxed digits are bits. Multiply the highlighted edge weights. Repeated labels share a state.':'One binary rule per visited state. Select a branch to change the path.'}</p>
        ${small?smallTree(f,c,x,p):forkPath(f,c,p)}
        <div class="ac-product">${math('⟨'+word(x,n)+'|'+v(c)+'⟩ = '+factors.join(' × ')+(n>1?' = '+val(p.amplitude):''))}</div>
      </section>
      <section class="ac-wfa">
        <div class="ac-cardhead"><h4>WFA</h4><span>${f.W[0]} states · ${count(f.W[1],'transition')}</span></div>
        <p>Read the color ${color(c)} once.${n>1?' Each remaining ∗ contributes 1.':' The path ends here.'} The basis bits do not enter.</p>
        ${weightPath(f,c)}
        <div class="ac-product">${math('W('+color(c)+') = '+poly(w,n>1?2:0)+wfact+(n>1&&w!=='1'?' = '+poly(w):''))}</div>
      </section>
    </div>${allRules(f,c,p)}`;
}


// The replay follows Forest::levels: create both starts, then emit one
// binary rule per (state, color) and one weight edge per color symbol.
function layerReplay(f,c,x,t){
  const n=f.rules.length, p=path(f,c,x), d=t-1;
  const tree=f.rules.slice(0,t).flat(1).reduce((count,row)=>count+row.length,0);
  const chain=f.wfa.slice(0,t).reduce((count,row)=>count+row.length,0);
  const size=t===n?f.swta[0]:p.offsets[t]+f.rules[t].length;
  const title=t===0?'Create the start states':'Read '+code(f.qubits[d])+' · layer '+t+' of '+n;
  const first=t===1, last=t===n;
  const rowCount=t?f.rules[d].reduce((n,row)=>n+row.length,0):0;
  const list=(from,count)=>count<=5?Array.from({length:count},(_,i)=>state(from+i)).join(', '):state(from)+' … '+state(from+count-1);
  const born=last?1:f.rules[t].length;
  const options=['Start',...f.qubits.map((q,i)=>(i+1)+'. '+q)].map((q,i)=>
    `<option value="${i}"${i===t?' selected':''}>${esc(q)}</option>`).join('');
  const nav=`<div class="ac-layer-nav">
    <button class="secondary" data-ac-layer="${t-1}" aria-label="Previous layer"${t?'':' disabled'}>${icon('left')}</button>
    <span class="select"><select aria-label="Construction layer" data-ac-level>${options}</select>${icon('down')}</span>
    <button class="secondary" data-ac-layer="${t+1}" aria-label="Next layer"${last?' disabled':''}>Next layer ${icon('right')}</button>
  </div>`;
  let howS='Start at '+math(state(0))+'. One binary rule will choose both children for a given color.';
  let howW='Start at '+math(state(0,'w'))+'. The word will contain one color symbol for each tree level.';
  if(t){
    howS=(first?'Use one rule per root color. ':'Use one ∗ rule per current state. ')+
      (last?'End at the unit leaf '+math(state(p.offsets[t]))+'.':
      'Create '+math(list(p.offsets[t],born))+'. Equal remaining subtrees share a state. A zero edge needs no new subtree.');
    howW=(first?'Read the signed weight of each root color. ':'Read the only suffix symbol ∗ with weight 1. ')+
      'All edges at this layer go to '+math(state(t,'w'))+'.'+(last?' Its final weight is 1.':'');
  }
  const badge=(a,b,l)=>`<div class="ac-total">${count(a,'state')} · ${count(b,l)}</div>`;
  let tables='';
  if(t){
    const choices=[];
    f.rules[d].forEach((row,s)=>row.forEach(([left,right],k)=>{
      const target=([j,z])=>math(val(z)+' → '+state(p.offsets[t]+j));
      choices.push([p.states[d]===s&&(!first||k===c),math(state(p.offsets[d]+s)),first?pick(k,k===c):'∗',target(left),target(right)]);
    }));
    const weights=f.wfa[d].map((w,k)=>[!first||k===c,math(state(d,'w')),first?pick(k,k===c):'∗',math(poly(w)), math(state(t,'w'))]);
    tables=`<h4>SWTA · add ${count(rowCount,'binary rule')}</h4>
      <p>Both children belong to one rule. The entries show the branch weight followed by its destination.</p>
      ${tabulate(['From','Color','0 child','1 child'],choices,'ac-layer-s')}
      <h4>WFA · add ${count(weights.length,'transition')}</h4>
      ${tabulate(['From','Read','Weight','To'],weights,'ac-layer-w ac-weights')}`;
  }
  return `<section class="ac-layers">${nav}<h4>${title}</h4>
    <div class="ac-machines">
      <section class="ac-swta"><div class="ac-cardhead"><h4>SWTA</h4>${badge(size,tree,'binary rule')}</div><p>${howS}</p></section>
      <section class="ac-wfa"><div class="ac-cardhead"><h4>WFA</h4>${badge(t+1,chain,'transition')}</div><p>${howW}</p></section>
    </div>
    ${tables}${last?'<p>Both automata are complete. Choose <strong>Follow paths</strong> to test a color and basis word.</p>':''}
    </section>`;
}


function columns(f,c){
  const rows=f.vectors.map((a,k)=>[k===c,pick(k,k===c),
    math(v(k)+' = '+brief(a,f.qubits.length,6)),math(poly(f.wfa[0][k]))]);
  return summary(rows.length===1?'Column and signed weight':'All '+rows.length+' columns and signed weights',
    tabulate(['Color','Column of J','Weight in D'],rows,'ac-columns')+
    '<p>Select a color to inspect its full vector and the two automata.</p>','table');
}
function buildFrame(data,i,c,x,layer){
  const f=data.frames[i], last=i===data.frames.length-1;
  const n=f.qubits.length;
  const from=origins(data,f,c);
  const explain=last?'<strong>C = JDJ†.</strong> ':i===0?'<strong>One color per distinct vector.</strong> ':'';
  const pads=f.missing.some(m=>m.length);
  const what='The synchronized weighted tree automaton (SWTA) gives '+math(v(c))+
    '. The weighted finite automaton (WFA) gives the coefficient of '+'<span class="ac-nowrap">'+math(kernel(v(c),v(c)))+'</span>'+'.';
  return `<div class="ac-intro">
      ${formula(data,i)}
      <p>${describe(f)}${pads?' Expand the identity on missing qubits to view this step.':''}</p>
      ${gateMap(f)}${from.text}
    </div>
    <div class="ac-selectors">
      <div class="ac-picks"><span>Root color</span>${f.vectors.map((_,k)=>pick(k,c===k)).join('')}</div>
      ${bitsPicker(f,x)}
    </div>
    ${column(f,c)}
    ${i===0||last?`<p class="ac-guide">${explain}${what}</p>`:''}
    <div class="ac-mode" role="group" aria-label="Automata view">
      <button data-ac-mode="paths" aria-pressed="${layer===null}">${icon('scale')}Follow paths</button>
      <button data-ac-mode="layers" aria-pressed="${layer!==null}">Build by layer</button>
    </div>
    ${layer===null?machines(f,c,x):layerReplay(f,c,x,layer)}
    ${from.details}
    ${columns(f,c)}
    <div class="ac-aside">${math('J['+word(x,n)+', '+(c+1)+'] = ⟨'+word(x,n)+'|'+v(c)+'⟩')}
      <span>${math(idx('D',c,c)+' = W('+color(c)+')')}</span>
    </div>`;
}

function pairPick(name,k,count){
  const options=Array.from({length:count},(_,l)=>
    `<option value="${l}"${l===k?' selected':''}>κ${l+1}</option>`).join('');
  return `<label>${name}<span class="select"><select data-ac-pair="${name}" aria-label="Column ${name}">${options}</select>${icon('down')}</span></label>`;
}
function gram(data,i,j){
  const f=data.frames.at(-1), n=f.qubits.length, k=data.frames.length-1;
  const right=new Map(f.vectors[j]);
  const terms=f.vectors[i].filter(([x])=>right.has(x));
  const value=val(data.gram[i][j]);
  const inputs=[i,...(j===i?[]:[j])].map(k1=>
    go(k,math(v(k1)+' = '+brief(f.vectors[k1],n,6)),k1)).join(' &nbsp; ');
  const entries=terms.map(([x,a])=>[false,math(ket(x,n)),math(val(a)),math(val(right.get(x)))]);
  const row=(a,b)=>{
    const t=z=>neg(val(z))?wrap(val(z)):val(z,true);
    return (a[1]==='0'?t(a):'<span class="ac-conjugate">'+t(a)+'</span>')+' · '+t(b);
  };
  const formula=terms.length<=6?terms.map(([x,a])=>row(a,right.get(x))).join(' + '):'';
  return `<h4>1. Match the same basis word in two columns</h4>
    <p>${math('G = J†J')}. Read two SWTA paths with identical bits. Conjugate the first amplitude, multiply by the second, then sum over all bit strings.</p>
    <div class="ac-factors">${inputs}</div>
    ${entries.length?summary(plural(entries.length,'shared nonzero word','shared nonzero words'),
      tabulate(['Basis word',math('⟨x|'+v(i)+'⟩'),math('⟨x|'+v(j)+'⟩')],entries),'shared',entries.length<=6):
      '<p>The columns have disjoint support. Every product is zero.</p>'}
    <div class="ac-result">${math(idx('G',i,j)+' = ⟨'+v(i)+'|'+v(j)+'⟩ = '+(formula?formula+' = ':'')+value)}</div>`;
}
function contraction(data,r,i,j){
  const f=data.frames.at(-1), m=r.matrices, n=f.vectors.length;
  const gs=data.gram, t=m?.T?.[i]?.[j], symbolicT=data.form?.[i]?.[j];
  const params=m?.values.length;
  const at=params?(r.status==='SAT'?'Witness assignment':'Last excluded assignment'):'';
  const products=[];
  const rows=f.vectors.map((_,k)=>{
    const w=f.wfa[0][k], a=gs[i][k], b=gs[k][j];
    const live=!zero(a)&&!zero(b)&&w!=='0';
    if(live&&t&&m.D[k]!=='0'){
      const factor=z=>neg(val(z))?wrap(val(z)):val(z,true);
      products.push([factor(a),factor([m.D[k],'0']),factor(b)].join(' · '));
    }
    return [live,go(data.frames.length-1,math(color(k)),k),math(val(a)),math(poly(w)),
      ...(params?[math(num(m.D[k]))]:[]),math(val(b))];
  });
  const result=idx('T',i,j);
  const expanded=products.length>0&&products.length<=6?products.join(' + ')+' = ':'';
  const out=t?`<div class="ac-result">${math(result+' = '+expanded+val(t))}</div>`:'';
  let testing='';
  const first=r.trials.at(-1)?.steps?.[0];
  if(t&&i===j&&first?.[0]==='positive'&&first[1]===i+1&&r.witness){
    testing=`<p>This diagonal entry is positive. Choose coefficient vector ${math(sub('e',i+1))}. The physical vector is ${math('J'+sub('e',i+1)+' = '+v(i))}.
      Its normalized expectation is ${math(fraction(result,idx('G',i,i))+' = '+num(r.witness.gap)+' &gt; 0')}.</p>`;
  }else if(t){
    testing='<p>The solver checks the whole Hermitian form for a positive direction. Follow the solver trace to see the decisions.</p>';
  }
  return `<h4>2. Sum over the middle color</h4>
    <p>${math('T = GDG')}. Multiply the two Gram entries by the WFA weight in each row. Sum these products. Shaded rows can contribute before parameter substitution.</p>
    <div class="ac-factors">${math(result+' = ∑<sub>k</sub> '+sub('G',(i+1)+', k')+' W(κ<sub>k</sub>) '+sub('G','k, '+(j+1)))}</div>
    ${params?`<p>The WFA keeps the variables symbolic. Z3 chooses values that satisfy the assumptions.</p><div class="ac-params">${at} ${assignments(m.values)}</div>`:''}
    ${tabulate(['k',math(sub('G',(i+1)+', k')),math('W(κ<sub>k</sub>)'),...(params?['At sample']:[]),math(sub('G','k, '+(j+1)))],rows,'ac-t')}
    ${symbolicT&&params?`<div class="ac-factors">Before substitution &nbsp; ${math(result+' = '+symbolic(symbolicT))}</div>`:''}
    ${t?out:!m?'<p>The assumptions have no solution. There is no evaluated T.</p>':'<p>The evaluated matrix preview contains only the first '+m.T.length+' rows and columns.</p>'}
    ${testing}`;
}
function endFrame(data,r,i,j){
  const f=data.frames.at(-1), n=f.vectors.length;
  return `<div class="ac-final">
    <p>${math('C = ∑<sub>k</sub> W(κ<sub>k</sub>) '+kernel('<i>v</i><sub>k</sub>','<i>v</i><sub>k</sub>')+' = JDJ†')}. Read the tree as ${math('J[x, k]')} and put each WFA output on the diagonal of ${math('D')}.</p>
    ${columns(f,i)}
    <div class="ac-pair">${pairPick('i',i,n)}${pairPick('j',j,n)}
      <span>${n} × ${n} matrices</span></div>
    ${gram(data,i,j)}
    ${contraction(data,r,i,j)}
    ${summary('Automaton sizes for J and G',machineTable([['Column SWTA',f.swta],['Weights W',f.W],['J · bit and color',data.J],['G · product',data.G_raw],['G · shared suffixes',data.G]])+
      '<p>J and G count nonzero transitions. Matching bits used '+data.gram_products+' edge products. Summing over colors used '+r.automata.gdg_products+' products. The gate solver stores the resulting finite T as a matrix.</p>','sizes')}
    <div class="ac-return"><button class="secondary" data-ac-trace>Continue to solver trace ${icon('right')}</button></div>
    </div>`;
}


// Counts describe the automata of the subexpression at that step.
// Independent operands each start on their own register.
function stepsTable(data,position){
  const size=([s,t])=>'<span class="ac-nowrap">'+s+' / '+t+'</span>';
  const frames=data.frames;
  const rows=frames.map((f,i)=>{
    const title=label(f,i===frames.length-1,data.order);
    const operands=f.inputs.length?'<small>Uses '+f.inputs.map(k=>k+1).join(', ')+'</small>':'';
    return [position===i,go(i,(i+1)+'. '+esc(title))+operands,f.vectors.length,size(f.swta),size(f.W)];
  });
  return `<section class="ac-index">
    <h4>Automaton sizes at every step</h4>
    <p>Choose an operation to open it. Each row is one subexpression. The counts include the root and terminal.</p>
    <div class="ac-key"><span>SWTA &nbsp; states / binary rules</span><span>WFA &nbsp; states / transitions</span></div>
    ${tabulate(['Operation','Colors','SWTA','WFA'],rows,'ac-overview')}
    <p>Each SWTA rule contains both children. One root color selects one column and one WFA weight. The remaining symbols are fixed.</p>
    <div class="ac-return">${go(frames.length,'From J and D to G and T'+icon('right'))}</div>
  </section>`;
}


export function mountWalkthrough(root,r,src,initial=''){
  const data=r.walkthrough, frames=data.frames, total=frames.length;
  let pos=initial==='gdg'?total:['pair','layers'].includes(initial)?total-1:0;
  let c=0, x=0, gi=0, gj=0, layer=initial==='layers'?0:null, indexOpen=false;
  const names=frames.map((f,k)=>label(f,k===total-1,data.order)).concat('From J and D to G and T');
  root.innerHTML=`<nav class="ac-steps" aria-label="Construction steps">
    <div class="ac-jump"><span role="status" id="ac-position"></span>
      <button data-ac-index aria-pressed="false">All steps</button> ${go(total-1,'Final pair')} ${go(total,'G &amp; T')}</div>
    <div class="ac-toolbar">
      <button data-ac-prev aria-label="Previous step">${icon('left')}<span>Back</span></button>
      <div class="select"><select aria-label="Construction step" id="ac-step">
        ${names.map((name,k)=>`<option value="${k}">${k+1}. ${esc(name)}</option>`).join('')}
      </select>${icon('down')}</div>
      <button data-ac-next aria-label="Next step"><span>Next</span>${icon('right')}</button>
    </div><div class="ac-meter"></div></nav>
    <div class="ac-content" tabindex="0" role="region" aria-label="Construction details"></div>`;
  const section=root.querySelector('.ac-content');
  const select=root.querySelector('#ac-step');
  const next=root.querySelector('[data-ac-next]'), prev=root.querySelector('[data-ac-prev]');
  function render(reset=false){
    const focus=document.activeElement;
    const within=section.contains(focus);
    const attr=focus?.dataset;
    const sel=attr?.acMode?'[data-ac-mode="'+attr.acMode+'"]':
      attr?.acLayer?'[aria-label="'+focus.getAttribute('aria-label')+'"]':
      attr?.acLevel!=null?'[data-ac-level]':attr?.acPair?'[data-ac-pair="'+attr.acPair+'"]':
      attr?.acBit?'[data-ac-bit="'+attr.acBit+'"]':
      attr?.acPick?'[data-ac-pick="'+attr.acPick+'"]':
      attr?.acPrefix?'[data-ac-prefix="'+attr.acPrefix+'"][data-ac-depth="'+attr.acDepth+'"]':
      attr?.acBranch?'[data-ac-branch="'+attr.acBranch+'"][data-ac-value="'+attr.acValue+'"]':'';
    const open=new Set(Array.from(section.querySelectorAll('details[open]'),el=>el.dataset.acDetails));
    const top=section.scrollTop;
    select.value=String(pos);
    next.disabled=pos===total;
    prev.disabled=pos===0;
    root.querySelector('#ac-position').textContent='Step '+(pos+1)+' of '+(total+1);
    root.querySelector('.ac-meter').style.width=100*(pos+1)/(total+1)+'%';
    root.querySelector('[data-ac-index]').setAttribute('aria-pressed',String(indexOpen));
    root.querySelectorAll('.ac-jump [data-ac-step]').forEach(el=>el.setAttribute('aria-current',String(!indexOpen&&+el.dataset.acStep===pos)));
    section.innerHTML=(indexOpen?stepsTable(data,pos):pos===total?endFrame(data,r,gi,gj):buildFrame(data,pos,c,x,layer))+
      summary('QPF source and reading order',`<pre>${esc(src)}</pre>
        <p>Start at the checked expression. Visit its operands first, from left to right. A shared definition has one step. For A ≤ B the compiler negates B and adds it to A.</p>
        <p>Each step shows that subexpression on its own register. The compiler can defer identity expansion on missing qubits until a gate or the final query needs them. State labels restart at each step.</p>`,'source')+
      (!indexOpen&&pos<total?`<div class="ac-return">${go(pos+1,'Next · '+esc(names[pos+1])+icon('right'))}</div>`:'');
    if(!reset){
      section.querySelectorAll('details').forEach(el=>el.open=open.has(el.dataset.acDetails));
      if(sel)section.querySelector(sel)?.focus({preventScroll:true});
    }else if((focus===next&&next.disabled)||(focus===prev&&prev.disabled)||within){
      select.focus({preventScroll:true});
    }
    section.scrollTop=reset?0:top;
  }
  function start(step,col=0){
    if(step<0||step>total)return;
    indexOpen=false;
    if(step===total&&pos!==total){gi=pos===total-1?c:0;gj=gi;}
    if(layer!==null)layer=0;
    pos=step;
    if(pos<total){
      c=col;
      x=frames[pos].vectors[c][0]?.[0]??0;
    }
    render(true);
  }
  root.onchange=e=>{
    if(e.target===select){start(+select.value);return;}
    if(e.target.hasAttribute('data-ac-level'))layer=+e.target.value;
    else if(e.target.dataset.acPair==='i')gi=+e.target.value;
    else if(e.target.dataset.acPair==='j')gj=+e.target.value;
    else return;
    render();
  };
  root.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    const a=b.dataset;
    if(a.acIndex!=null){indexOpen=!indexOpen;render(true);return;}
    if(a.acStep!=null)return start(+a.acStep,+(a.acCol||0));
    if(b===prev||b===next)return start(pos+(b===next?1:-1));
    if(a.acMode){layer=a.acMode==='paths'?null:(layer??0);render();return;}
    if(a.acLayer!=null){layer=+a.acLayer;render();return;}
    if(a.acPick!=null){
      if(pos===total)return start(total-1,+a.acPick);
      c=+a.acPick;
      x=frames[pos].vectors[c][0]?.[0]??0;
    }else if(pos===total)return;
    else if(a.acBit!=null)x^=1<<(frames[pos].rules.length-1-a.acBit);
    else if(a.acPrefix!=null)x=+a.acPrefix|(x&((1<<(frames[pos].rules.length-a.acDepth))-1));
    else if(a.acBranch!=null){
      const bit=1<<(frames[pos].rules.length-1-a.acBranch);
      x=+a.acValue?x|bit:x&~bit;
    }else return;
    render();
  };
  start(pos);
  if(initial==='all'){indexOpen=true;render(true);}
}

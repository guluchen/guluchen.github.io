// No expression is evaluated in JavaScript. These routines typeset the
// exact data returned by the Rust solver and round chart labels only.
let zh=false;
export function setLanguage(value) { zh=value; }
export const L=(en,cn)=>zh ? cn : en;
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
function vector(amps,n) {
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
    return sign+mag+ket(k,n);
  }).join('');
}
// Remove one common positive rational factor from a normalized state.
// This operation never changes phases or the actual basis probabilities.
function canonical(w) {
  const input=w.amplitudes;
  if(!input.every(a=>a[1].every(rational))) return [input,w.norm2];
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
const trail=(r)=>'<div class="result-summary"><span>'+r.qubits.length+' '+L(r.qubits.length===1?'qubit':'qubits','個 qubit')+'</span><span>'+L('Columns','欄數')+' '+r.columns+'</span>'+infoLink('trace',L('View trace','查看步驟'))+'</div>';

function distribution(w,n) {
  const probs=w.amplitudes.map(([k,,p,value])=>{
    let label=compact(p);
    if (value!==null) {
      label=value<0.0005 && p!=='0'?'&lt;0.1%':value>0.9995&&p!=='1'?'&gt;99.9%':Number((value*100).toFixed(1))+'%';
    }
    return '<div class="prob" aria-label="'+esc(ket(k,n)+' '+p)+'"><span>'+ket(k,n)+'</span><span class="track"><span style="width:'+Math.max(0,Math.min(100,(value||0)*100))+'%"></span></span><span>'+label+'</span></div>';
  });
  const extra=probs.length>5?'<details><summary>'+L('Show all nonzero probabilities','所有非零機率')+'</summary>'+probs.slice(5).join('')+'</details>':'';
  return '<div class="distribution"><div class="label">'+L('Basis probabilities','計算基底的量測機率')+'</div>'+probs.slice(0,5).join('')+extra+'</div>';
}
export function overview(r) {
  const order=r.kind==='order';
  if(r.status==='ERROR'||r.status==='UNKNOWN'){
    const err=r.status==='ERROR';
    const pos=/^(\d+):(\d+):/.exec(r.message||'');
    return '<div class="notice">'+statusBadge(r.status,err?'warn':'neutral')+'<h3>'+(
      err?L('Check the formula','請檢查公式'):L('No conclusion','尚無法判定'))+'</h3><pre class="error-msg">'+esc(r.message||'')+'</pre>'+
      (pos?'<button class="secondary" data-error="'+pos[1]+','+pos[2]+'">'+L('Go to line ','前往第 ')+pos[1]+L('',' 行')+'</button> ':'')+
      '<button class="secondary" data-action="syntax">'+L('Syntax guide','語法說明')+'</button></div>';
  }
  const n=r.qubits.length, empty=!r.trials.length;
  const head=(cls,title)=>'<div class="verdict">'+statusBadge(r.status,cls)+'<h3>'+title+'</h3></div>';
  if (r.status==='UNSAT'){
    const title=empty?L('Inconsistent assumptions','古典條件矛盾'):order?L('The inequality holds','不等式成立'):L('No positive direction','沒有正方向');
    const note=empty?L('Z3 found no admissible parameter assignment. No quantum test was needed.','Z3 找不到滿足假設的參數，因此沒有執行量子檢查。'):
      order?L('No allowed assignment and state make the left side larger than the right side.','在給定限制下，找不到任何參數與量子態使左側期望值大於右側。'):
      L('Every allowed state and parameter assignment gives a nonpositive expectation.','所有允許的參數和量子態都只能得到非正的期望值。');
    const sign=order?'A − B':'C';
    return head(empty?'neutral':'good',title)+'<p class="note">'+note+'</p>'+
      (empty?'':'<div class="mathbox"><div class="equation">⟨ψ|'+sign+'|ψ⟩ ≤ 0</div><div class="caption">'+L('For every normalized state under the assumptions','對滿足假設的所有歸一化量子態成立')+'</div></div>')+
      '<div class="checks"><div>'+L('Classical candidates tested','已檢查的古典候選值')+'<b>'+r.trials.length+'</b></div><div>'+L('Regions excluded','已排除的參數區域')+'<b>'+r.blocked+'</b></div><div>'+L('Remaining classical search','剩餘的古典查詢')+'<b>UNSAT</b></div></div>'+trail(r);
  }
  const w=r.witness,[amps,norm]=canonical(w);
  const state=vector(amps,n);
  const formula=norm==='1'?state:fraction(state,radical(norm));
  const short=amps.length>6 || state.length>220;
  const gap=order?'A − B':'C';
  return head(order?'warn':'good',order?L('Counterexample found','找到反例'):L('Satisfying state found','找到滿足條件的量子態'))+
    '<p class="note">'+(order?L('The left-hand expectation exceeds the right-hand one.','在這組解中，左側的期望值大於右側。'):L('This state has strictly positive expectation for the input predicate.','這個量子態使輸入謂詞的期望值嚴格大於零。'))+'</p>'+
    (w.values.length?'<div class="assignment"><span class="label">'+L('Parameters','參數')+'</span>'+assignments(w.values)+'</div>':'')+
    '<div class="mathbox"><div class="mathscroll"><div class="equation" id="ket" aria-label="'+esc(L('Normalized witness','歸一化見證態'))+'">|ψ⟩ = '+(short?'<span class="large-state">'+amps.length+' '+L('nonzero amplitudes','個非零振幅')+'</span>':formula)+'</div></div>'+
    '<div class="caption">'+L('Qubit order','量子位元順序')+' &nbsp;'+esc(r.qubits.join(', '))+'</div></div>'+
    '<div class="fact"><span class="label">'+(order?L('Expectation gap','期望值差'):L('Expectation','期望值'))+'</span><span class="math" id="gap">⟨ψ|'+gap+'|ψ⟩ = '+num(w.gap)+' &gt; 0</span></div>'+
    (short?'<details><summary>'+L('Exact state','精確量子態')+'</summary><div class="longvec">'+state+'</div><p>÷ '+radical(norm)+'</p></details>':'')+
    distribution(w,n)+trail(r);
}
function stepText([type,i,a,b]) {
  if(type==='pivot')return L('Eliminate coordinate ','消去座標 ')+i+L(' with pivot ','，主元為 ')+compact(a)+' &lt; 0';
  if(type==='positive')return L('Positive diagonal at coordinate ','座標 ')+i+L(' gives ',' 的對角值為 ')+compact(a)+' &gt; 0';
  if(type==='pair')return L('Zero diagonal and nonzero entry ','對角線為零，非對角元素 ')+'('+i+', '+a+') = '+complex(b);
  return L('The remaining form is zero.','剩下的二次型為零。');
}
export function trace(r){
  const d=2**r.qubits.length;
  const opening='<div class="trace-head"><h3>'+L('Search for a positive direction','尋找正方向')+'</h3>'+infoLink('matrices',L('Matrices','矩陣'))+'</div>'+
    '<p class="note">'+L('The columns of J come from the weighted rank-one terms. Identical columns share one weight equal to their sum.','J 的各欄來自帶權重的秩一項。完全相同的欄會合併，對應權重相加。')+'</p>'+
    '<div class="counts"><div><b>'+r.terms+'</b>'+L('Terms','正規化項數')+'</div><div><b>'+r.expanded+'</b>'+L('Expanded','補齊後欄數')+'</div><div><b>'+r.columns+'</b>'+L('Columns of J','J 的欄數')+'</div></div>'+
    '<p class="trace-rule">'+(r.kind==='order'?'C = A − B &nbsp;·&nbsp; ':'')+'J ∈ ℂ<sup>'+d+' × '+r.columns+'</sup> &nbsp;·&nbsp; T = GDG</p>';
  const runs=r.trials.map((t,k)=>{
    const seen=t.values.length?assignments(t.values):L('No free parameters','無自由參數');
    return '<div class="trial"><div class="trace-head"><span class="t-num">'+(k+1)+'</span><div class="param-list">'+seen+'</div>'+statusBadge(t.found?L('Positive','正方向'):L('Excluded','已排除'),t.found?'good':'neutral')+'</div>'+
      '<ol>'+t.steps.map(s=>'<li>'+stepText(s)+'</li>').join('')+'</ol>'+
      '<details><summary>'+L('Trace condition Γ','路徑條件 Γ')+' · '+t.tests+' '+L('tests','次比較')+'</summary><pre>'+esc(t.gamma)+'</pre></details></div>';
  }).join('');
  const finish=r.status==='UNSAT'?L('Z3 returned UNSAT for the remaining constraints.','Z3 判定剩下的限制為 UNSAT。'):
    L('Lifting c gives the state |ψ⟩ = Jc / ‖Jc‖. The solver verified its positive expectation in the original sum.','將 c 代入 |ψ⟩ = Jc / ‖Jc‖。求解器再用原本的加權和核對期望值確實為正。');
  const c=r.direction?'<div class="direction">'+r.direction.map(([i,z])=>'c<sub>'+(i+1)+'</sub> = '+complex(z)).join(' &nbsp; ')+'</div>':'';
  return opening+runs+c+'<p class="trace-end">'+finish+'</p>'+
    '<p class="caption">'+L('Pivots use a positively scaled Schur complement. A failed test rules out all assignments satisfying Γ.','消去時用正數倍的 Schur 補矩陣。若檢查失敗，就排除所有滿足 Γ 的參數。')+'</p>';
}

function arrayHTML(rows,name) {
  return '<div class="matrix-scroll" tabindex="0" role="region" aria-label="'+name+'"><table class="array"><tbody>'+rows.map(row=>
    '<tr>'+row.map(text=>'<td'+(text==='0'?' class="zero"':'')+'>'+text+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

export function matrices(r,key='T',big=false) {
  if (!r.matrices) return '<p class="note">'+L('No admissible valuation. There is no evaluated matrix.','沒有滿足限制的參數，所以沒有代入數值的矩陣。')+'</p>';
  const m=r.matrices, k=r.columns, d=2**r.qubits.length, n=r.qubits.length;
  const names={
    C:['C = JDJ†',d,d,L('The Hermitian operator in the computational basis, displayed only for small registers.','以計算基底表示的 Hermitian 算子。只在小型暫存器顯示。')],
    J:['J = [v₁ ⋯ vₖ]',d,k,L('Each column is a possibly unnormalized vector. A weight multiplies its outer product.','每欄是可能尚未歸一化的向量。權重乘在該向量的外積上。')],
    D:['D = diag(λ₁, …, λₖ)',k,k,L('Signed weights, including normalization factors moved out of the vectors.','帶正負號的權重，包含從向量移出的歸一化係數。')],
    G:['G = J†J',k,k,L('Gram matrix of the columns. Each entry is an inner product. Ying denotes it by M.','各欄之間的內積組成 Gram 矩陣。應老師在論文中記為 M。')],
    T:['T = GDG = J†CJ',k,k,L('A positive direction of T gives a physical witness via J. No inverse of G is needed.','T 的正方向可透過 J 還原成量子態。不必對 G 求逆。')]
  };
  if (!m.C) delete names.C;
  if (!names[key]) key='T';
  const [title,rows,cols,note]=names[key];
  const picks='<div class="matrix-row"><div class="matrix-nav">'+Object.keys(names).map(s=>'<button data-matrix="'+s+'" aria-pressed="'+(key===s)+'">'+s+'</button>').join('')+'</div>'+
    (big?'':'<button id="expand" class="secondary" aria-label="'+L('Enlarge matrix','放大矩陣')+'">'+icon('expand')+'</button>')+'</div>';
  const top='<div class="matrix-title"><span class="math">'+title+'</span><span>'+rows+' × '+cols+'</span></div>';
  const values=m.values.length?'<div class="sample">'+(r.status==='UNSAT'?L('Last excluded assignment','最後排除的候選值'):L('Witness assignment','反例或見證態的參數'))+' '+assignments(m.values)+'</div>':'';
  const limit=key!=='C' && k>m.G.length;
  const caption=limit?'<p class="caption">'+L('Preview of the first 12 columns and at most 12 rows.','預覽前 12 欄，方陣最多顯示 12 列。')+'</p>':'';
  let content;
  if(key==='J' && d>8){
    content='<div class="cols">'+m.J.map((v,i)=>'<div><i>v</i><sub>'+(i+1)+'</sub> = '+vector(v,n)+'</div>').join('')+'</div>';
  } else {
    let grid;
    if(key==='J'){
      grid=Array.from({length:d},(_,i)=>[ket(i,n),...m.J.map(col=>complex(col.find(([j])=>i===j)?.[1]||['0','0']))]);
    }else if(key==='D'){
      grid=m.G.map((row,i)=>row.map((_,j)=>i===j?compact(m.D[i]):'0'));
    }else grid=m[key].map(row=>row.map(complex));
    content=arrayHTML(grid,key);
  }
  return picks+top+'<p class="note">'+note+'</p>'+values+content+caption+
    '<p class="caption">'+L('Computational basis, qubits ordered ','計算基底的量子位元順序為 ')+esc(r.qubits.join(', '))+'.</p>';
}
export function syntax(){
  const items=[
    ['check A <= B;',L('Search for a state with a strictly positive expectation of A − B. SAT refutes the inequality. UNSAT verifies it under the assumptions.','搜尋使 A − B 期望值嚴格為正的量子態。SAT 代表有反例，UNSAT 表示在假設下不等式成立。')],
    ['check C;',L('Search directly for a state with ⟨ψ|C|ψ⟩ > 0. Here SAT means such a state exists.','直接尋找滿足 ⟨ψ|C|ψ⟩ > 0 的量子態。SAT 代表找到了這樣的量子態。')],
    ['assume x >= 0 && x^2 <= 1;',L('Real parameters are implicit. Combine polynomial comparisons with &&, || and !. Decimal 0.3 and fraction 3/10 are both exact.','參數預設為實數。用 &&、||、! 組合多項式比較。小數 0.3 和分數 3/10 都是精確值。')],
    ['let P = 0[q] @ 1[r];',L('Define a predicate before using it. Finish statements with a semicolon. # starts a comment.','先定義謂詞再使用。語句以分號結束，# 後為註解。')],
    ['0[q]   1[q]   I[q,r]',L('The projectors |0⟩⟨0| and |1⟩⟨1| on q, and the identity on q and r.','分別表示 q 上的投影 |0⟩⟨0|、|1⟩⟨1|，以及 q 和 r 上的單位算子。')],
    ['A @ B    A + B    A - B    !A',L('Tensor product requires disjoint qubits. Addition fills in missing identities. !A abbreviates I − A. The operators ⊗ and ⪯ are also accepted.','張量積的兩邊不能共用 qubit。加法會補齊缺少的單位算子。!A 是 I − A 的縮寫。也可使用 ⊗ 和 ⪯。')],
    ['1/2 * A    x * A    {x*(1-x)} * A',L('Use braces around compound polynomial weights.','複合多項式權重需要大括號。')],
    ['H[q](CNOT[q,r](P))',L('Pull the predicate P backward through CNOT and then H. Gates are H, X, Y, Z, S, T, CNOT, CZ and SWAP.','讓 P 先經 CNOT 再經 H 反向傳播。支援 H、X、Y、Z、S、T、CNOT、CZ 和 SWAP。')],
    ['M0[q](P) + M1[q](P)',L('The computational-basis measurement branches carry their probability weights. [1>0][q](P) moves diagonal block 0 to block 1.','計算基底量測的分支保留機率權重。[1>0][q](P) 將第 0 個對角分塊移到第 1 個。')]
  ];
  return '<div class="docs"><p>'+L('This text notation implements a subset of the quantum predicate formulas in ','此文字語法實作了應明生教授在 ')+
  '<a href="https://arxiv.org/html/2612.00595v1#S3.SS1" target="_blank" rel="noopener">'+L('Ying’s Definition 3.1','定義 3.1')+'</a>'+L('. Enter assumptions and definitions followed by one check.',' 所定義的部分量子謂詞語法。先寫假設與定義，再寫一個查詢。')+'</p>'+
  items.map(([code,detail])=>'<section>'+mono(code)+'<p>'+detail+'</p></section>').join('')+
  '<h3>'+L('Demo limits','示範版限制')+'</h3><p>'+L('Up to 10 qubits, 32 columns before merging, 48 candidate valuations and 20 seconds per solve. Additional syntax and memory limits apply. UNKNOWN is inconclusive.','每次最多 10 個 qubit、合併前 32 欄、48 組候選參數和 20 秒求解時間。另有語法長度和記憶體限制。UNKNOWN 表示無法判定。')+'</p></div>';
}

export function credits(){
  return '<div class="docs"><h3>'+L('Theory and algorithm','理論與演算法')+'</h3>'+
    '<p><strong>'+L('Prof. Mingsheng Ying','應明生教授（Prof. Mingsheng Ying）')+'</strong><br>Centre for Quantum Software and Information, University of Technology Sydney</p>'+
    '<p><a href="https://arxiv.org/html/2612.00595v1" target="_blank" rel="noopener"><em>Quantum Program Verification Needs a New SAT/SMT Solver</em></a>. 2026. <a href="https://arxiv.org/abs/2612.00595" target="_blank" rel="noopener">arXiv:2612.00595v1</a>.</p>'+
    '<p>'+L('Credit for the quantum predicate language, satisfiability definitions, additive normal form, QSMT algorithm and numbered paper examples belongs to Prof. Ying. Please cite his paper when using these results.','量子謂詞語法、可滿足性定義、加法正規形、Quantum SMT 演算法與有論文編號的範例都出自應明生教授的這篇論文。引用這些結果時，請引用應教授的原文。')+'</p>'+
    '<h3>'+L('How the computation works','求解方法')+'</h3>'+
    '<ol><li>'+L('For an order check, form C = A − B. A bare predicate is already C.','對不等式取 C = A − B。直接查詢謂詞時，輸入本身就是 C。')+'</li>'+
    '<li>'+L('Normalize C into weighted outer products. J holds their column vectors and D holds their signed weights, so C = JDJ†.','將 C 正規化成加權外積之和。J 的各欄為向量，D 的對角元素為帶正負號的權重，因此 C = JDJ†。')+'</li>'+
    '<li>'+L('Compute G = J†J and T = GDG. G is called M in the paper. Z3 proposes real parameters consistent with the assumptions.','計算 G = J†J 和 T = GDG。G 在原文中記為 M。Z3 根據假設選出一組實數參數。')+'</li>'+
    '<li>'+L('TracePos seeks c with c†Tc > 0. If it succeeds, normalize Jc. Otherwise exclude the arithmetic region Γ and ask Z3 again.','TracePos 尋找能使 c†Tc > 0 的 c。成功時將 Jc 歸一化。失敗時排除一整區滿足 Γ 的參數，繼續向 Z3 查詢。')+'</li></ol>'+
    '<p><a href="https://arxiv.org/html/2612.00595v1#S6.SS2" target="_blank" rel="noopener">'+L('Read §6.2, equations (23)–(26) and Figures 5–6','閱讀第 6.2 節、式 (23) 至 (26) 及圖 5、6')+'</a></p>'+
    '<h3>'+L('About this implementation','關於這個實作')+'</h3>'+
    '<p>'+L('This independent demonstration uses Rust and Z3 4.16.0 compiled to WebAssembly. It implements the §6.2 approach for a bounded set of gates, polynomial weights and real constraints. The editor notation, additional exercises and interface are specific to this demo.','這是獨立開發的示範版，將 Rust 和 Z3 4.16.0 編譯成 WebAssembly。此版本依第 6.2 節的方法，支援指定的量子閘、多項式權重和實數條件。編輯器輸入格式、延伸練習與網頁介面是此示範版所加。')+'</p>'+
    '<p>'+L('All computation runs in a local worker. Share links contain your formula after the # sign. Anyone who receives the link can read it.','所有運算都在瀏覽器本機的背景執行緒完成。分享連結的 # 之後包含公式，收到連結的人都能讀取。')+'</p>'+
    '<p><a href="./notices.txt" target="_blank" rel="noopener">'+L('Runtime licenses','執行環境授權')+'</a> · <a href="./rust-notices.html" target="_blank" rel="noopener">'+L('Rust notices','Rust 授權')+'</a></p></div>';
}

import {loopHint} from './loop-cases.js?v=loops1';
import {esc,icon,statusBadge,infoLink,canonical,vector,radical,fraction,assignments,num,matrices,overview,trialsHTML,machineTable} from './render.js?v=loops1';

const fmt=x=>Number(x).toLocaleString('en-US');
const power=(b,n)=>b+'<sup>'+fmt(n)+'</sup>';
const two=n=>power('2',n);
const k=n=>'3 · '+two(n-1);
const time=ms=>ms==null?'':ms>=1000?(ms/1000).toFixed(2)+' s':ms<1?'&lt;1 ms':Math.round(ms)+' ms';
const DIRECTION='A positive direction in one block refutes the bound.';
const header=/^((?:\s|#[^\n]*\n)*qubits(?:\s|#[^\n]*\n)+)(\d+)(?=\s*;)/;
export const lengthOf=src=>Number(src.match(header)?.[2])||0;
export const resize=(src,n)=>src.replace(header,(_,a)=>a+n);
// Match the Rust allocation guard. The actual per-solve clock is
// independent of this preflight and runs on the page, outside the worker.
export function matrixLimit(source){
  const hint=loopHint(source);
  if(hint==='')return 16;
  const s=hint||source.replace(/#.*/g,'');
  const unique=s.match(/\bGrover\s*\(\s*Unique\s*,\s*(\d+)\s*\)/);
  if(!unique&&/\bGrover\s*\(\s*Unique\b/.test(s))return 20;
  if(unique){
    for(let n=20;n>=2;n--){
      if(2**n*(64+8*Math.ceil(((n-1)*Number(unique[1])+n+1)/64))<=128*2**20)return n;
    }
  }
  if(/\b(?:HHL|VQE)\s*\(/.test(s))return 27;
  if(/\bQFT\s*\(/.test(s))return 24;
  if(/\bIsing\s*\(/.test(s))return 23;
  return /\b(?:Grover|DeutschJozsa|BernsteinVazirani)\s*\(/.test(s)?25:10;
}
export function sizes(n,circuit,unique,limit,source){
  const hint=loopHint(source);
  if(hint)source=hint;
  if(hint===''){
    const defaults=/\bCNOT\s*\[\w+,\s*\w+\s*\+\s*1/.test(source)&&n>=1e5?[6,10,14,1000000,1000001]:n>64?[4,8,12,100000,1000000]:[2,4,8,10,12];
    return [...new Set([n,...defaults])].slice(0,5).sort((a,b)=>a-b);
  }
  const qft=source.replace(/#.*/g,'').match(/\bQFT\s*\(\s*(\d+)\s*,\s*(\d+)/);
  const min=qft?Math.max(2,+qft[1],+qft[2]):2;
  const variable=/\bGrover\s*\(\s*Unique\s*,\s*[a-zA-Z_]/.test(source.replace(/#.*/g,''));
  const defaults=variable?[6,8,10,14,1000000]:unique?[6,10,14,limit,1000000]:circuit?[12,18,limit,1000000,1000001]:[4,7,limit,1000000,1000001];
  const entries=new Set([n,...defaults.filter(x=>x>=min && x<=1e9)]);
  if(entries.size>5)entries.delete(n===defaults[0]?defaults[1]:defaults[0]);
  for(const x of [8,16,20,100,128,1000,10000,100000]){
    if(entries.size>=5)break;
    if(x>=min&&(!unique||x<=20))entries.add(x);
  }
  return [...entries].sort((a,b)=>a-b);
}
const entries=n=>n<=10?fmt(9*4**(n-1)):'9 · '+power(4,n-1);
export function sweepHTML(n,scores,benchmark,canMeasure,counts,circuit,max,current){
  if(!n)return '';
  const rows=counts.map(x=>{
    const left=scores.get('matrix'+x),right=scores.get('swta'+x);
    const done=a=>a&&['SAT','UNSAT'].includes(a.status);
    // A timing is shown only after this backend has returned a verdict.
    const cell=(method,data)=>{
      const key=method+x, name=method==='matrix'?'Matrix':'SWTA';
      const queued=benchmark?.queue.some(([m,size])=>m===method&&size===x);
      const active=key===benchmark?.job||key===current;
      const state=active?'Timing':queued?'Queued':data?.status;
      const label=active||queued?state:done(data)?time(data.ms):
        ({TIMEOUT:'Timeout',LIMIT:'Memory',UNKNOWN:'Unknown',ERROR:'Error'}[state]||'–');
      const detail=!state?'Not measured':done(data)&&!active&&!queued?
        data.status+' in '+label:label;
      const hint=name+' at '+fmt(x)+' qubits · '+detail+'. Select to solve at this size.';
      return '<button data-size="'+x+'" data-method="'+method+'" data-state="'+(state||'idle')+
        '" title="'+hint+'" aria-label="'+hint+'">'+label+'</button>';
    };
    const verdict=done(left)&&done(right)&&left.status!==right.status?'Check':done(right)?right.status:done(left)?left.status:'–';
    const origin=done(left)&&done(right)?'Matrix and SWTA':done(right)?'SWTA only':done(left)?'Matrix only':'No verdict yet';
    const limit=x>max;
    const amount=circuit?(x<=27?fmt(2**x):two(x)):entries(x);
    return '<div class="sweep-row'+(x===n?' selected':'')+'">'+
      '<button data-size="'+x+'" aria-pressed="'+(x===n)+'" aria-label="Solve for '+fmt(x)+' qubits">'+fmt(x)+'</button>'+
      '<span>'+amount+'</span>'+
      (limit?'<span class="over-limit" title="Exceeds the explicit storage budget. No timed run.">Memory</span>':cell('matrix',left))+
      cell('swta',right)+
      '<span class="sw-'+verdict+'" title="'+origin+'" aria-label="'+verdict+' · '+origin+'">'+verdict+'</span></div>';
  }).join('');
  return '<div class="sweep-head"><strong>Compare sizes <small>Matrix · 10 s max</small></strong><button data-action="measure"'+(canMeasure?'':' disabled')+'>'+(benchmark?'Stop comparison':'Run all')+icon(benchmark?'stop':'play')+'</button></div>'+
    '<div class="sweep-cols"><span>Qubits</span><span>'+(circuit?'Amplitudes':'Dense T entries')+'</span><span>Matrix</span><span>SWTA</span><span>Result</span></div>'+rows;
}
export function capacity(n,circuit,max,source){
  const code=loopHint(source)||source.replace(/#.*/g,'');
  const min=code.match(/\bQFT\s*\(\s*(\d+)\s*,\s*(\d+)/);
  const fits=!min||Math.max(+min[1],+min[2])<=max;
  const unique=/\bDeutschJozsa\s*\(\s*Unique/.test(code)&&n>20;
  const grover=/\bGrover\s*\(\s*Unique/.test(code);
  const statement=loopHint(source)===''&&max===16?'The general gate executor stores exact complex amplitudes and caps the explicit state vector at 16 qubits. Your input has '+fmt(n)+' qubits and would require '+two(n)+' amplitudes.':circuit?'At '+fmt(n)+' qubits the state vector needs '+two(n)+' entries. Explicit storage for this circuit is limited to 128 MiB, allowing up to '+max+' qubits.':
    'For '+fmt(n)+' qubits, J has '+k(n)+' columns. Both G and T need ('+k(n)+')² entries. The explicit matrices fit the storage budget through '+max+' qubits.';
  return '<div class="verdict">'+statusBadge('LIMIT','neutral')+'<h3>Matrix memory limit</h3></div>'+
    '<p class="note">'+statement+'</p>'+
    '<div class="mathbox"><div class="equation">'+(circuit?'|ψ⟩ ∈ ℂ<sup>'+two(n)+'</sup>':'J ∈ ℂ<sup>'+two(n)+' × '+k(n)+'</sup>')+'</div><div class="caption">Stopped before allocation. No timing was recorded.</div></div>'+
    '<p class="note">Each Matrix solve has up to 10 seconds after loading. The largest size may time out on this device.</p>'+
    (unique?'<p class="note">DeutschJozsa(Unique) accepts up to 20 qubits.</p>':'')+
    (grover?'<p class="note">SWTA can check the same all-ones target at this size. Matrix also needs room for the growing integer numerators, so its usable size depends on the round budget.</p>':'')+
    (!fits?'<p class="note">The requested QFT widths exceed this memory budget even at the smallest compatible register length.</p>':'')+
    '<div class="choice">'+(!unique?'<button class="secondary" data-action="switch-swta">Use SWTA · '+fmt(n)+'</button>':'')+
    (fits?'<button class="secondary" data-size="'+(grover?Math.min(14,max):max)+'">Matrix · '+(grover?Math.min(14,max):max)+' qubits</button>':'')+'</div>';
}
export function timeoutView(matrix,n){
  const label=matrix?'Matrix':'SWTA', seconds=matrix?10:20;
  return '<div class="verdict">'+statusBadge('TIMEOUT','neutral')+'<h3>'+label+' reached '+seconds+' seconds</h3></div>'+
    '<p class="note">The worker stopped without a verdict. Try fewer qubits or a simpler formula. Module loading time is excluded.</p>'+
    '<div class="choice">'+(matrix?'<button class="secondary" data-action="switch-swta">Use SWTA</button>':'')+
    (n>2?'<button class="secondary" data-size="'+(n-1)+'">Try '+fmt(n-1)+' qubits</button>':'')+'</div>';
}
function word([head,pattern,count,tail]){
  let bits;
  if(head.length+count*pattern.length+tail.length<=14){
    bits=head+pattern.repeat(count)+tail;
  }else if(pattern && new Set(head+pattern).size===1){
    const first=pattern[0];
    let length=head.length+count*pattern.length;
    while(tail.startsWith(first)){length++;tail=tail.slice(1);}
    bits=power(first,length)+esc(tail);
  }else{
    bits=esc(head)+(count?power('('+esc(pattern)+')',count):'')+esc(tail);
  }
  return '|'+bits+'⟩';
}
const pair=b=>'<div class="pair-math"><span>u = '+word(b.words[0])+'</span><span>v = '+word(b.words[1])+'</span></div>';
const plural=(n,term)=>n+' '+term+(n===1?'':'s');

function premise(r){
  if(r.pattern==='RingZ')return 'RingZ accepts when no neighboring bits are both 1, including the last and first bits.';
  if(r.pattern==='EvenZ')return 'EvenZ accepts an even number of 1s in the computational basis.';
  if(r.pattern){
    const [m,c]=r.pattern.match(/\d+/g);
    return 'The Z test accepts a Hamming weight congruent to '+c+' modulo '+m+'.';
  }
  return 'There is no Z-basis filter in this expression.';
}
export function scaleOverview(r){
  if(r.status==='UNKNOWN')return overview(r);
  const sat=r.status==='SAT',b=r.blocks[r.selected],order=r.kind==='order',empty=!r.models;
  const title=empty?'Inconsistent assumptions':sat?(order?'Counterexample found':'Positive direction found'):(order?'The inequality holds':'No positive direction');
  const a=r.automata;
  const top='<div class="verdict">'+statusBadge(r.status,empty?'neutral':sat&&order?'warn':'good')+'<h3>'+title+'</h3></div>';
  let proof;
  if(sat){
    const w=b.witness, [amps,norm]=canonical(w);
    const psi=vector(amps,1,b.words.map(word));
    proof=(w.values.length?'<div class="assignment"><span class="label">Parameters</span>'+assignments(w.values)+'</div>':'')+
      '<div class="mathbox"><div class="mathscroll"><div class="equation" id="ket">|ψ⟩ = '+(norm==='1'?psi:fraction(psi,radical(norm)))+'</div></div>'+
      '<div class="caption">The witness spans '+fmt(r.n)+' qubits.</div></div>'+
      '<div class="fact"><span class="label">'+(order?'Expectation gap':'Expectation')+'</span><span class="math" id="gap">⟨ψ|'+(order?'A − B':'C')+'|ψ⟩ = '+num(w.gap)+' &gt; 0</span></div>';
  }else{
    proof='<p class="note">'+(empty?'Z3 found no assignment satisfying the assumptions.':
        'Every reachable block has nonpositive expectation for all allowed parameters.')+'</p>'+
      (!empty?'<div class="mathbox"><div class="equation">⟨ψ|'+(order?'A − B':'C')+'|ψ⟩ ≤ 0</div><div class="caption">All normalized states on '+fmt(r.n)+' qubits</div></div>':'');
  }
  return top+proof+
    '<div class="reduction"><h4>What the automata saved</h4>'+
    '<div class="scale-math"><span>'+two(r.n-1)+' <small>pairs of bit strings</small></span>'+icon('right')+'<span>'+r.blocks.length+' <small>distinct '+(r.blocks.length===1?'block':'blocks')+' of size 3 × 3</small></span></div>'+
    '<p class="note">An explicit J would have '+k(r.n)+' columns. The solver groups pairs by their Z-test outcomes and checks one block per group.</p></div>'+
    '<div class="result-summary"><span>SWTA · '+a.swta[0]+' states</span><span>T · '+a.T[0]+' states, '+a.T[1]+' edges</span>'+infoLink('trace','View trace')+'</div>';
}

function blockButtons(r,id){
  return '<div class="block-picker">'+r.blocks.map((b,i)=>'<button data-block="'+i+'" aria-pressed="'+(i===id)+'">Block '+(i+1)+' <span>'+esc(b.status)+'</span></button>').join('')+'</div>';
}
function blockSummary(r,id){
  const b=r.blocks[id];
  return blockButtons(r,id)+pair(b)+'<p class="caption">'+(r.pattern?esc(r.pattern)+' on (u, v) gives ('+b.flags.map(x=>x?1:0).join(', ')+'). ':'')+
    'The columns of J are u, v and u + v.</p>';
}
export function scaleMatrices(r,id,key,big=false){
  return '<section class="scale-mat"><h3>One exact block of '+key+'</h3>'+
    '<p class="note">The full T is '+k(r.n)+' by '+k(r.n)+'. Choose a representative block below.</p>'+
    blockSummary(r,id)+matrices(r.blocks[id],key,big)+'</section>';
}

function orbitHTML(a,n){
  const list=a.orbit.map((v,i)=>'<li><span>S<sub>'+i+'</sub></span> = {' + v.join(', ') + '}</li>').join('');
  const rules=a.next.map(([u,v],i)=>'<tr><th scope="row">'+i+'</th><td>'+u+'</td><td>'+v+'</td></tr>').join('');
  return '<details class="orbit"><summary>Inspect the weight automaton</summary>'+
    '<p class="note">S<sub>i</sub> lists the distinct states reached by every possible prefix of length i. Start at state 0. Follow both edges from each state to get the next set.</p>'+
    '<ul>'+list+'<li>S<sub>'+a.orbit.length+'</sub> = S<sub>'+a.cycle_start+'</sub></li></ul>'+
    '<p class="note">The same transition table now repeats the sequence with period '+a.period+'. The length selects S<sub>'+fmt(n-1)+'</sub> = S<sub>'+a.index+'</sub>. A terminal edge reads the last column color.</p>'+
    '<table class="machines"><thead><tr><th>State</th><th>Bit 0</th><th>Bit 1</th></tr></thead><tbody>'+rules+'</tbody></table></details>';
}
export function scaleTrace(r,id){
  const b=r.blocks[id],a=r.automata;
  const start='<div class="trace-head"><h3>From bit strings to blocks</h3>'+infoLink('matrices','Matrices')+'</div>';
  const explain='<div class="scale-trace"><h4>1 · Group complementary strings</h4>'+
    '<p>'+premise(r)+' EvenX projects onto the +1 eigenspace of the product of all X operators. Flipping every bit exchanges the two strings in a pair.</p>'+
    '<div class="math-line">u = |w0⟩ &nbsp; v = |<span class="overline">w</span>1⟩ &nbsp; J<sub>w</sub> = [u &nbsp; v &nbsp; u + v]</div>'+
    '<p>Each prefix w has '+fmt(r.n-1)+' bits. The bar flips every bit. Three final colors select the three columns. The tree automaton stores the copy and flip rules once.</p>'+
    '<h4>2 · Compute the Gram automaton</h4>'+
    '<p>Match the physical bits of two copies of J and sum their products. After removing paths that cannot reach the leaf, unequal prefixes give zero. Equal prefixes lead to the same weighted state after either bit. This proves that every pair has the same Gram block.</p>'+
    '<div class="math-line">G = J†J &nbsp; · &nbsp; G<sub>w</sub> = J<sub>w</sub>† J<sub>w</sub></div>'+
    '<h4>3 · Follow the weights</h4>'+
    '<p>Write '+(r.kind==='order'?'A − B':'C')+' = aP + b EvenX + cI. Here P is the Z test. Its two acceptance bits are f(u) and f(v). The third weight includes the factor ½ because u + v has squared norm 2.</p>'+
    '<div class="math-line">D<sub>w</sub> = diag(a f(u) + c, a f(v) + c, b/2)</div>'+
    '<p>The reachable sets repeat every '+plural(a.period,'step')+'. At length '+fmt(r.n-1)+', '+plural(a.active.length,'prefix state')+' give '+plural(r.blocks.length,'weight pattern')+'.</p>'+
    orbitHTML(a,r.n)+
    '<h4>4 · Form T = GDG</h4>'+
    '<p>Both Gram automata force the same prefix on the middle index. Only the three terminal colors remain in the sum. The solver used '+a.gdg_products+' nonzero products across '+plural(r.blocks.length,'block type')+'.</p>'+
    machineTable([['Column SWTA',a.swta],['J · two tapes',a.J],['G · before trimming',a.G_raw],['G · trimmed',a.G_trimmed],['G · shared block',a.G],['Weights W',a.W],['T · two tapes',a.T]])+
    '<p class="caption">The register length is an external counter. Counts include the start and leaf. A tree rule has two children. W counts three weight slots per reachable end state. T counts prefix edges and nonzero symbolic final entries per state. Equal tables share storage.</p>'+
    '<h4>5 · Check a positive direction</h4>'+
    '<p>'+(r.kind==='order'?DIRECTION:'A positive direction in one block satisfies the query.')+' UNSAT requires every reachable type to be UNSAT. Z3 checks the same assumptions in each type. Select a block to read its trace.</p></div>';
  return start+explain+'<div class="block-detail">'+blockSummary(r,id)+
    '<p class="note">Reached by '+(b.states.length>1?'states ':'state ')+b.states.join(', ')+'. The solver replayed the representative word to verify it reaches the selected state.</p>'+
    trialsHTML(b)+'</div>';
}

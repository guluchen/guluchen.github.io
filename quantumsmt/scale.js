import {esc,icon,statusBadge} from './render.js?v=gt1';

const fmt=x=>Number(x).toLocaleString('en-US');
const power=(b,n)=>b+'<sup>'+fmt(n)+'</sup>';
const two=n=>power('2',n);
const time=ms=>ms==null?'':ms>=1000?(ms/1000).toFixed(2)+' s':ms<1?'&lt;1 ms':Math.round(ms)+' ms';
// All width controls, including comparisons, address the same literal.
// Keep the field available while its digits are being replaced.
const header=/^((?:\s|#[^\n]*\n)*qubits(?:\s|#[^\n]*\n)+)([-+\d.eE]*)(?=(?:\s|#[^\n]*\n)*;)/;
export function register(src){
  const m=src.match(header);
  return m?{start:m[1].length,end:m[0].length,text:m[2]}:null;
}
export function lengthOf(src){
  const text=register(src)?.text;
  return text&&/^\d+$/.test(text)&&Number.isSafeInteger(+text)?+text:0;
}
export const resize=(src,n)=>src.replace(header,(_,a)=>a+n);
export function sizes(n,compare){
  return [...new Set([...(compare||[]), n])].sort((a,b)=>a-b);
}
export function sweepHTML(n,scores,benchmark,canMeasure,counts,max,current){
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
        ({TIMEOUT:'Timeout',LIMIT:'Limit',UNKNOWN:'Unknown',ERROR:'Error'}[state]||'Run');
      const detail=!state?'Not measured':done(data)&&!active&&!queued?
        data.status+' in '+label:label;
      const hint=name+' at '+fmt(x)+' qubits · '+detail+'. Select to solve at this size.';
      return '<button data-size="'+x+'" data-method="'+method+'" data-state="'+(state||'idle')+
        '" title="'+hint+'" aria-label="'+hint+'">'+label+'</button>';
    };
    const verdict=done(left)&&done(right)&&left.status!==right.status?'Check':done(right)?right.status:done(left)?left.status:'–';
    const origin=done(left)&&done(right)?'Matrix and SWTA':done(right)?'SWTA only':done(left)?'Matrix only':'No verdict yet';
    const limit=x>max;
    const amount=x<=24?fmt(2**x):two(x);
    return '<div class="sweep-row'+(x===n?' selected':'')+'">'+
      '<button data-size="'+x+'" aria-pressed="'+(x===n)+'" aria-label="Solve for '+fmt(x)+' qubits">'+fmt(x)+'</button>'+
      '<span>'+amount+'</span>'+
      (limit?'<span class="over-limit" title="Exceeds the explicit storage budget. No timed run.">Memory</span>':cell('matrix',left))+
      cell('swta',right)+
      '<span class="sw-'+verdict+'" title="'+origin+'" aria-label="'+verdict+' · '+origin+'">'+verdict+'</span></div>';
  }).join('');
  return '<div class="sweep-head"><strong>Compare sizes <small>Measured on this device</small></strong><button data-action="measure"'+(canMeasure?'':' disabled')+'>'+(benchmark?'Stop comparison':'Run all')+icon(benchmark?'stop':'play')+'</button></div>'+
    '<div class="sweep-cols"><span>Qubits</span><span>Amplitudes</span><span>Matrix</span><span>SWTA</span><span>Result</span></div>'+rows;
}
export function capacity(r){
  const memory=r.programLimit;
  const body=memory?
    'This formula has '+fmt(r.terms)+' columns of J. Storing one coordinate per basis word and column would exceed 16,777,216 entries. With this many columns, the Matrix limit is '+fmt(r.maxN)+' qubits.':
    esc(r.message||'The resource limit for this formula was reached.');
  return '<div class="notice">'+statusBadge('LIMIT','neutral')+'<h3>'+(memory?'Matrix storage limit':'Computation limit')+'</h3><p class="note">'+body+'</p>'+
    (memory?'<button class="secondary" data-action="switch-swta">Run with SWTA'+icon('right')+'</button>':'')+'</div>';
}
export function timeoutView(matrix){
  return '<div class="notice">'+statusBadge('TIMEOUT','neutral')+'<h3>Time limit reached</h3><p class="note">'+
    (matrix?'Matrix stopped after 10 seconds.':'SWTA stopped after 20 seconds.')+' The inequality is undecided.</p>'+
    (matrix?'<button class="secondary" data-action="switch-swta">Run with SWTA'+icon('right')+'</button>':'')+'</div>';
}

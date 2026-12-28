import {quench} from "./ising.js?v=tfim1";
// Templates are editor text only. No program name reaches the solver.
const gate = (name, ...qs) => name+'['+qs.join(',')+']';
const h = q => gate('H',q);
const t = q => gate('T',q);
const td = q => gate('R_z(−π/4)',q);
const cx = (a,b) => gate('CNOT',a,b);
const cz = (a,b) => gate('CZ',a,b);
const tensor = factors => factors.join(' ⊗ ');
const word = (qs,one=()=>false) => tensor(qs.map((q,i)=>(one(i)?'1_':'0_')+q));
const zero = qs => word(qs);
function register(n){
  return Array.from({length:n},(_,i)=>'q'+String(i+1).padStart(String(n).length,'0'));
}
// CCZ by the phase polynomial 4abc, with T† up to global phase.
function ccz(a,b,c){
  return [cx(b,c),td(c),cx(a,c),t(c),cx(b,c),td(c),cx(a,c),
          t(b),t(c),cx(a,b),t(a),td(b),cx(a,b)];
}
const ccx = (a,b,c) => [h(c),...ccz(a,b,c),h(c)];
function reflection(qs){
  return qs.length===2?[cz(...qs)]:ccz(...qs);
}
// A controlled phase applies R_z to a clean AND bit, then clears that bit.
// The two Toffoli gates are printed in full in the editor.
function phase(a,b,distance){
  if(distance===1)return [t(a),t(b),cx(a,b),td(b),cx(a,b)];
  return [...ccx(a,b,'work'),t('work'),...ccx(a,b,'work')];
}
function triple(pre,gates,post){
  return '{ '+pre+' }\n\n'+(gates.length?gates.join(';\n')+';':'skip;')+'\n\n{ '+post+' }';
}

// Uncompute all work qubits after applying the phase polynomial.
const reflectionLadder=`for i = 1 to n-3 {
  H[q[n+i]];
  CNOT[q[i],q[n+i]]; R_z(−π/4)[q[n+i]];
  CNOT[q[n+i-1],q[n+i]]; T[q[n+i]];
  CNOT[q[i],q[n+i]]; R_z(−π/4)[q[n+i]];
  CNOT[q[n+i-1],q[n+i]]; T[q[i]]; T[q[n+i]];
  CNOT[q[n+i-1],q[i]]; T[q[n+i-1]]; R_z(−π/4)[q[i]];
  CNOT[q[n+i-1],q[i]];
  H[q[n+i]];
}

CNOT[q[n-2],q[n-1]]; R_z(−π/4)[q[n-1]];
CNOT[q[2*n-3],q[n-1]]; T[q[n-1]];
CNOT[q[n-2],q[n-1]]; R_z(−π/4)[q[n-1]];
CNOT[q[2*n-3],q[n-1]]; T[q[n-2]]; T[q[n-1]];
CNOT[q[2*n-3],q[n-2]]; T[q[2*n-3]]; R_z(−π/4)[q[n-2]];
CNOT[q[2*n-3],q[n-2]];

for i = 1 to n-3 {
  H[q[2*n-2-i]];
  CNOT[q[n-2-i],q[2*n-2-i]]; R_z(−π/4)[q[2*n-2-i]];
  CNOT[q[2*n-3-i],q[2*n-2-i]]; T[q[2*n-2-i]];
  CNOT[q[n-2-i],q[2*n-2-i]]; R_z(−π/4)[q[2*n-2-i]];
  CNOT[q[2*n-3-i],q[2*n-2-i]]; T[q[n-2-i]]; T[q[2*n-2-i]];
  CNOT[q[2*n-3-i],q[n-2-i]]; T[q[2*n-3-i]]; R_z(−π/4)[q[n-2-i]];
  CNOT[q[2*n-3-i],q[n-2-i]];
  H[q[2*n-2-i]];
}`;

const largeGrover=`{ 0_{q[1..2*n-3]} }

for i = 1 to n {
  H[q[i]];
}

for round = 1 to 1 {
  for i = 3 to n {
    CNOT[q[i],q[1+(i-1)%2]];
  }
  CZ[q[1],q[2]];
  for i = 3 to n {
    CNOT[q[i],q[1+(i-1)%2]];
  }

  for i = 1 to n {
    H[q[i]]; X[q[i]];
  }

  ${reflectionLadder.replaceAll('\n','\n  ')}

  for i = 1 to n {
    X[q[i]]; H[q[i]];
  }
}

for i = 3 to n {
  CNOT[q[i],q[1+(i-1)%2]];
}
for i = 3 to n {
  H[q[i]];
}

{ 1_{q[1..2]} ⊗ 0_{q[3..2*n-3]} }`;
const twoQubitGrover=`{ 0_{q[1..n]} }

for i = 1 to n {
  H[q[i]];
}
for round = 1 to 1 {
  CZ[q[1],q[2]];
  for i = 1 to n {
    H[q[i]]; X[q[i]];
  }
  CZ[q[1],q[2]];
  for i = 1 to n {
    X[q[i]]; H[q[i]];
  }
}

{ 1_{q[1..n]} }`;
function grover(n){
  return {code:n===2?twoQubitGrover:largeGrover,
    target:'CZ[q[1],q[2]];',edit:'Z[q[1]];',
    qubits:n+Math.max(0,n-3),
    note:n>3?n.toLocaleString('en-US')+' data qubits and '+(n-3).toLocaleString('en-US')+' work qubit'+(n===4?'':'s')+'.':'',
    tip:'Replace the oracle’s CZ with Z on the first qubit.'};
}
function deutschJozsa(){
  return {code:`{ 0_{q[1..n]} }

for i = 1 to n {
  H[q[i]];
}
for i = 1 to n {
  Z[q[i]];
}
for i = 1 to n {
  H[q[i]];
}

{ ¬(0_{q[1..n]}) }`,target:'¬(0_',edit:'¬(1_',
    tip:'Exclude the all-ones output instead.'};
}
function bernsteinVazirani(n){
  const post='1_{q[1]}'+(n>1?' ⊗ 0_{q[2..n]}':'');
  return {code:`{ 0_{q[1..n]} }

for i = 1 to n {
  H[q[i]];
}
for i = 1 to n step 3 {
  Z[q[i]];
}
for i = 3 to n step 3 {
  Z[q[i]];
}
for i = 1 to n {
  H[q[i]];
}

for i = 3 to n step 3 {
  X[q[i]];
}
for i = 4 to n step 3 {
  X[q[i]];
}

{ ${post} }`,target:'1_{q[1]}',edit:'0_{q[1]}',
    note:'The last two loops decode the expected ones after the first bit.',
    tip:'Flip the first bit of the expected word.'};
}
function fourier(n){
  if(n>3){
    const and=ccx('q[j]','q[i]','q[n+1]').join(';\n    ')+';';
    return {code:`{ 0_{q[1..n+1]} }

for i = 1 to n-1 {
  H[q[i]];
}

for i = 1 to n {
  H[q[i]];
  for j = i+1 to n {
    ${and}
    R_z(π/2^(j-i))[q[n+1]];
    ${and}
  }
}
for i = 1 to n/2 {
  SWAP[q[i],q[n+1-i]];
}

{ I_{q[1]} ⊗ 0_{q[2..n+1]} }`,
      qubits:n+1,note:'One work qubit holds the AND bit for each controlled phase.',
      target:'I_{q[1]}',edit:'0_{q[1]}',tip:'Keep only the zero frequency in the postcondition.'};
  }
  const qs=register(n);
  const q = qs.length===3?[...qs,'work']:qs;
  const gates = qs.slice(0,-1).map(h);
  for(let i=0;i<qs.length;i++){
    gates.push(h(qs[i]));
    for(let j=i+1;j<qs.length;j++)gates.push(...phase(qs[j],qs[i],j-i));
  }
  for(let i=0;i<Math.floor(qs.length/2);i++)gates.push(gate('SWAP',qs[i],qs.at(-1-i)));
  const post=tensor(['I_'+q[0],...q.slice(1).map(v=>'0_'+v)]);
  return {code:triple(zero(q),gates,post),target:post,edit:zero(q),
    tip:'Keep only the zero frequency in the postcondition.'};
}
function ising(){
  return {code:`{ 0_{q[1..n]} }

for i = 1 to n-1 {
  H[q[i]];
  H[q[i+1]];
  CNOT[q[i],q[i+1]];
  R_z(π/2)[q[i+1]];
  CNOT[q[i],q[i+1]];
  H[q[i]];
  H[q[i+1]];
}
for i = 2 to n {
  CNOT[q[i],q[1]];
}

{ 0_{q[1]} ⊗ I_{q[2..n]} }`,target:'0_{q[1]}',edit:'1_{q[1]}',
    tip:'Require odd parity at the output.'};
}
function vqe(n){
  const tail=n>2?' ⊗ I_{q[3..n]}':'',zeros=n>2?' ⊗ 0_{q[3..n]}':'';
  return {code:`{ −1 · (0_{q[1]} ⊗ 0_{q[2]})${zeros} }

for i = 1 to n {
  M_0[q[i]];
}
for i = 1 to n {
  H[q[i]];
}

{ −(
    (0_{q[1]} − 1_{q[1]}) ⊗ (0_{q[2]} − 1_{q[2]})
    + H[q[1]](0_{q[1]} − 1_{q[1]}) ⊗ I_{q[2]}
  )${tail} }`,note:'The M₀ outcomes select the zero input before the ansatz.',
    target:'−1 ·',edit:'−3/4 ·',tip:'Raise the energy lower bound to −3/4.'};
}
function hhl(n){
  const spec={target:'5/8',edit:'1',tip:'Raise the success threshold to 1.',
    note:'The M₀ outcomes select the zero input before the filter.'};
  if(n<=3){
    const q=register(n);
    const gates=[...q.map(v=>gate('M_0',v)),...q.map(h),...reflection(q),...q.slice(1).map(h)];
    return {...spec,code:triple('5/8 · ('+zero(q)+')',gates,'I_'+q[0]+' ⊗ '+zero(q.slice(1)))};
  }
  return {...spec,qubits:2*n-3,note:spec.note+' The reflection uses '+(n-3).toLocaleString('en-US')+' work qubit'+(n===4?'':'s')+'.',
    code:`{ 5/8 · 0_{q[1..2*n-3]} }

for i = 1 to 2*n-3 {
  M_0[q[i]];
}
for i = 1 to n {
  H[q[i]];
}

${reflectionLadder}

for i = 2 to n {
  H[q[i]];
}

{ I_{q[1]} ⊗ 0_{q[2..2*n-3]} }`};
}
function ghz(){
  return {code:`{ 0_{q[1..n]} }

H[q[1]];
for i = 1 to n-1 {
  CNOT[q[i],q[i+1]];
}

for i = 2 to n {
  CNOT[q[1],q[i]];
}
H[q[1]];

{ 0_{q[1..n]} }`,
    target:'CNOT[q[i],q[i+1]];',edit:'CZ[q[i],q[i+1]];',
    tip:'Change the preparation chain from CNOT to CZ.'};
}

export const algorithms = [
  ['grover','Grover',3,2,[2,3,4],grover,
    'Does one round prepare the uniform superposition of words with odd parity in both the odd and even positions?'],
  ['dj','Deutsch–Jozsa',4,1,[2,4,6,12,18],deutschJozsa,
    'Does the parity oracle rule out the all-zero result?'],
  ['bv','Bernstein–Vazirani',6,1,[2,6,12,20],bernsteinVazirani,
    'Does the circuit recover the first n bits of the repeating string 101101…?'],
  ['qft','QFT',3,1,[1,2,3],fourier,
    'Does the Fourier transform of the uniform superposition of even inputs have support only at 0 and 2ⁿ⁻¹?'],
  ['ising','Ising · XX evolution',4,2,[2,3,4,6,9],ising,
    'Do nearest-neighbor XX interactions preserve even parity on the zero input?'],
  ['tfim','2D Ising quench',14,2,[2,3,4,5,7,14,20],quench,
    'Is the probability of measuring zero at the center between 0.53 and 0.54?'],
  ['vqe','VQE · local energy',4,2,[2,4,8,16,32],vqe,
    'For the uniform product ansatz, is the expectation of −Z₁Z₂ − X₁ at least −1?'],
  ['hhl','HHL · success filter',3,2,[2,3,4],hhl,
    'In this HHL-inspired filter, do all n − 1 ancillas read zero with probability at least 5/8?'],
  ['ghz','GHZ preparation',8,2,[2,6,12,18,26],ghz,
    'Does a nearest-neighbor CNOT chain prepare the GHZ state specified by a star of CNOTs?']
].map(([id,name,n,min,sizes,build,question])=>({
  id,name,n,min,sizes,question,
  generate(size){
    if(!Number.isSafeInteger(size)||size<min)throw RangeError('Choose a whole number n ≥ '+min+'.');
    const item=build(size);
    const work=item.code.includes('0_work');
    return {sigma:'',qubits:size+Number(work),...item,note:[item.note,work?'One extra qubit named work starts and ends in |0⟩.':''].filter(Boolean).join(' ')};
  }
}));

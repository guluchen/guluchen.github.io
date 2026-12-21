// Templates are editor text only. No program name reaches the solver.
const gate = (name, ...qs) => name+'['+qs.join(',')+']';
const h = q => gate('H',q);
const x = q => gate('X',q);
const z = q => gate('Z',q);
const t = q => gate('T',q);
const td = q => gate('R_z(−π/4)',q);
const cx = (a,b) => gate('CNOT',a,b);
const cz = (a,b) => gate('CZ',a,b);
const tensor = factors => factors.join(' ⊗ ');
const identity = qs => qs.length===1?'I_'+qs[0]:'I_{'+qs.join(',')+'}';
const word = (qs,one=()=>false) => tensor(qs.map((q,i)=>(one(i)?'1_':'0_')+q));
const zero = qs => word(qs);
const project = (qs,p) => gate('M_'+'0'.repeat(qs.length),...qs)+'(\n  '+p+')';

// For gates U1,...,Uk in forward order print U1(U2(...Uk(P))).
// The QPF evaluator applies the adjoints, innermost first.
function pull(gates,post){
  const lines=[];
  for(let i=0;i<gates.length;i+=4)lines.push(gates.slice(i,i+4).join('(')+'(');
  return lines.join('\n  ')+'\n    '+post+')'.repeat(gates.length);
}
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
  const [a,b,c,d] = qs;
  if(qs.length===2)return [cz(a,b)];
  if(qs.length===3)return ccz(a,b,c);
  if(qs.length!==4)throw RangeError('The reflection uses 2 to 4 qubits.');
  // The explicitly displayed work qubit starts and ends in state 0.
  return [...ccx(a,b,'work'),...ccz('work',c,d),...ccx(a,b,'work')];
}
function phase(a,b,distance){
  if(distance===1)return [t(a),t(b),cx(a,b),td(b),cx(a,b)];
  if(distance!==2)throw RangeError('The Fourier example supports n ≤ 3.');
  return [...ccx(a,b,'work'),t('work'),...ccx(a,b,'work')];
}

function triple(pre,gates,post){
  return '{ '+pre+' }\n\n'+(gates.length?gates.join(';\n')+';':'skip;')+'\n\n{ '+post+' }';
}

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

  for i = 1 to n-3 {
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
  }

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
    tip:'Test for an all-ones outcome instead.'};
}
function bernsteinVazirani(q){
  const marked = i=>i%3!==1;
  const gates = [...q.map(h),...q.filter((_,i)=>marked(i)).map(z),...q.map(h)];
  return {code:triple(zero(q),gates,word(q,marked)),target:'1_'+q[0],edit:'0_'+q[0],
    tip:'Flip the first bit of the expected word.'};
}
function fourier(qs){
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
function ising(q){
  const gates=[];
  for(let i=1;i<q.length;i++){
    const a=q[i-1], b=q[i];
    gates.push(h(a),h(b),cx(a,b),gate('R_z(π/2)',b),cx(a,b),h(a),h(b));
  }
  gates.push(...q.slice(1).map(v=>cx(v,q[0])));
  const post='0_'+q[0]+' ⊗ '+identity(q.slice(1));
  return {code:triple(zero(q),gates,post),target:post,edit:'1'+post.slice(1),
    tip:'Require odd parity at the output.'};
}
function vqe(q){
  const [a,b]=q, zz=v=>'(0_'+v+' − 1_'+v+')';
  const energy='('+zz(a)+' ⊗ '+zz(b)+' + '+h(a)+'('+zz(a)+') ⊗ I_'+b+')';
  const post='−('+energy+(q.length>2?' ⊗ '+identity(q.slice(2)):'')+')';
  return {code:triple('−1 · ('+zero(q)+')',[],project(q,pull(q.map(h),post))),note:'The postcondition includes the input projection and the ansatz in the measured observable.',target:'−1 ·',edit:'−3/4 ·',
    tip:'Raise the energy lower bound to −3/4.'};
}
function hhl(qs){
  const q=qs.length===4?[...qs,'work']:qs;
  const gates=[...qs.map(h),...reflection(qs),...qs.slice(1).map(h)];
  const post='I_'+qs[0]+' ⊗ '+zero(q.slice(1));
  return {code:triple('5/8 · ('+zero(q)+')',[],project(q,pull(gates,post))),note:'The input filter and success circuit are part of the postcondition.',target:'5/8',edit:'1',
    tip:'Raise the success threshold to 1.'};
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
  ['grover','Grover',3,2,1000000,[2,3,4],grover,
    'Does one round prepare the uniform superposition of words with odd parity in both the odd and even positions?'],
  ['dj','Deutsch–Jozsa',4,1,18,[2,4,6,12,18],deutschJozsa,
    'Can the parity oracle produce an all-zero readout from the all-zero input?'],
  ['bv','Bernstein–Vazirani',6,1,20,[2,6,12,20],bernsteinVazirani,
    'Does the circuit recover the first n bits of the repeating string 101101…?'],
  ['qft','QFT',3,1,3,[1,2,3],fourier,
    'Does the Fourier transform of the uniform superposition of even inputs have support only at 0 and 2ⁿ⁻¹?'],
  ['ising','Ising · XX evolution',4,2,9,[2,3,4,6,9],ising,
    'Do nearest-neighbor XX interactions preserve even parity on the zero input?'],
  ['vqe','VQE · local energy',4,2,36,[2,4,8,16,32],vqe,
    'For the uniform product ansatz, is the expectation of −Z₁Z₂ − X₁ at least −1?'],
  ['hhl','HHL · success filter',3,2,4,[2,3,4],hhl,
    'In this HHL-inspired filter, do all n − 1 ancillas read zero with probability at least 5/8?'],
  ['ghz','GHZ preparation',8,2,1000000,[2,6,12,18,26],ghz,
    'Does a nearest-neighbor CNOT chain prepare the GHZ state specified by a star of CNOTs?']
].map(([id,name,n,min,max,sizes,build,question])=>({
  id,name,n,min,max,sizes,question,compactMax:build===grover?4:build===ghz?26:max,
  generate(size){
    if(!Number.isInteger(size)||size<min||size>max)throw RangeError('Choose n from '+min+' to '+max+'.');
    const item=build(build===grover||build===ghz?size:register(size));
    const work=item.code.includes('0_work');
    return {sigma:'',qubits:size+Number(work),...item,note:[item.note,work?'One extra qubit named work starts and ends in |0⟩.':''].filter(Boolean).join(' ')};
  }
}));

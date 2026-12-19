// Editable source for each compact algorithm. The solver receives only
// the resulting QPF. It cannot see which example the user selected.
const hadamards='for i = 1 to n { H[i]; }';
const split=`for i = 3 to n {
  CNOT[i, 1+(i+1)%2];
}
CZ[1,2];
for i = n downto 3 {
  CNOT[i, 1+(i+1)%2];
}`;
const mark={Constant:'# No phase gates',Parity:'for i = 1 to n { Z[i]; }',Unique:'MCZ[1..n];',SplitParity:split};
const indent=s=>s.split('\n').map(x=>x?'  '+x:x).join('\n');
const block=(gates,event)=>'circuit {\n'+indent(gates)+'\n  return '+event+';\n}';
const call=/\b(Grover|DeutschJozsa|BernsteinVazirani|QFT|VQE|HHL|Ising)\s*\(([^()]*)\)/g;
function gates(name,args){
  const [a,b,c]=args;
  const arity=name==='HHL'?3:name==='DeutschJozsa'?1:2;
  if(args.length!==arity||args.some(x=>!x))return null;
  if(name==='Ising'&&!['All','OddSites'].includes(b))return null;
  if(name==='HHL'&&!['Fidelity','Success'].includes(c))return null;
  if(name==='Grover'&&['Unique','SplitParity'].includes(a)){
    return block(`${hadamards}
for 1 to ${b} {
  # Phase oracle
${indent(mark[a])}

  # Diffusion up to global phase
  for i = 1 to n { H[i]; X[i]; }
  MCZ[1..n];
  for i = 1 to n { X[i]; H[i]; }
}`,a==='Unique'?'AllOnes':'SplitParity');
  }
  if(name==='DeutschJozsa'&&Object.hasOwn(mark,a)){
    return block([hadamards,mark[a],hadamards].join('\n'),'Nonzero');
  }
  if(name==='BernsteinVazirani'&&/^[01]{1,16}$/.test(a)&&/^[01]{1,16}$/.test(b)&&a.length===b.length){
    const z=[...a].flatMap((x,j)=>x==='1'?[`for i = ${j+1} to n step ${a.length} { Z[i]; }`]:[]);
    return block([hadamards,...z,hadamards].join('\n'),'Word('+b+')');
  }
  if(name==='QFT'){
    return block(`for i = 1 to n-${a} { H[i]; }
for i = 1 to n {
  H[i];
  for j = i+1 to n {
    CP[j,i](pi/2^(j-i));
  }
}
for i = 1 to n/2 {
  SWAP[i,n+1-i];
}`,'LowZero('+b+')');
  }
  if(name==='VQE'){
    return block(`for i = 1 to n {
  Ry[i](${a}, ${b});
}`,'Energy');
  }
  if(name==='Ising'){
    return block(`for i = 1 to n-1 {
  H[i]; H[i+1];
  CNOT[i,i+1];
  Rz[i+1](${a}*pi/2);
  CNOT[i,i+1];
  H[i]; H[i+1];
}`,'Even('+b+')');
  }
  if(name==='HHL'){
    return block(`${hadamards}
# Parity and phase estimation
for i = 1 to n { CNOT[i,r]; }
H[h]; H[l];
Z[h]; CZ[h,r];
S[l]; CP[l,r](pi/2);
SWAP[h,l]; H[l];
CP[l,h](-pi/2); H[h];

# Controlled flag rotations
CRy[h,l,flag](01,1/${a});
CRy[h,l,flag](10,1/${b});

# Undo phase estimation and parity
H[h]; CP[l,h](pi/2);
H[l]; SWAP[h,l];
CP[l,r](-pi/2); Rz[l](-pi/2);
CZ[h,r]; Z[h];
H[l]; H[h];
for i = n downto 1 { CNOT[i,r]; }`,c);
  }
  return null;
}
export function expandLoops(code){
  // Preserve everything outside the calls, including the current bounds,
  // coefficients and check. Ignore commented-out examples.
  let ok=true,changed=false;
  const src=code.replace(/#[^\n]*|\b(?:Grover|DeutschJozsa|BernsteinVazirani|QFT|VQE|HHL|Ising)\s*\([^()#]*\)/g,token=>{
    if(token.startsWith('#'))return token;
    const m=[...token.matchAll(call)][0];
    if(!m)return token;
    const body=gates(m[1],m[2].split(',').map(x=>x.trim()));
    if(!body){ok=false;return token}
    changed=true;return body;
  });
  return ok&&changed?src:null;
}

const edits={
  grover:['for 1 to 1 {','for 1 to 2 {'],
  search:['for 1 to 25 {','for 1 to 50 {'],
  hhl:['CRy[h,l,flag](10,1/2);','CRy[h,l,flag](10,1/3);'],
  qft:['LowZero(3)','LowZero(2)'],
  ising:['Even(All)','Even(OddSites)'],
  dj:['for i = 1 to n { Z[i]; }','# No phase gates'],
  bv:['Word(101)','Word(100)'],
  loss:['p <= 0.30','p <= 1/4']
};
export function loopExamples(samples){
  const expanded=samples.filter(s=>s.circuit&&!s.loop).map(s=>{
    const [target,edit]=edits[s.id]||[s.target,s.edit];
    return {...s,id:'loop-'+s.id,loop:true,compact:s.id,code:expandLoops(s.code),target,edit};
  });
  return [...basics.map(s=>({...s,loop:true,scale:true,circuit:true})),...expanded];
}
const basics=[
  {
    id:'loop-repeat',name:'Repeat one gate · 100,000 times',
    question:'After flipping the first qubit 100,000 times, is the register certain to be all zero?',
    try:'Change the loop to',target:'for 1 to 100000',edit:'for 1 to 100001',effect:'to see the effect of one extra flip.',
    code:`qubits 2;

let hit = circuit {
  for 1 to 100000 {
    X[1];
  }
  return Zero;
};

check Input <= hit;`
  },
  {
    id:'loop-index',name:'One gate per site · 100,000 qubits',
    question:'Flip each qubit once. Will the measurement always give the all-ones word?',
    try:'Put every qubit in superposition with',target:'X[i];',edit:'H[i];',effect:'and inspect the exact probability of a single word.',
    code:`qubits 100000;

let hit = circuit {
  for i = 1 to n {
    X[i];
  }
  return AllOnes;
};

check Input <= hit;`
  },
  {
    id:'loop-ghz',name:'GHZ · one million qubits',
    question:'Does a chain of 999,999 CNOT gates produce an even number of ones with certainty?',
    try:'Extend the chain with',target:'qubits 1000000;',edit:'qubits 1000001;',effect:'and check the parity again.',
    code:`qubits 1000000;

let hit = circuit {
  H[1];
  for i = 1 to n-1 {
    CNOT[i,i+1];
  }
  return Even(All);
};

check Input <= hit;`
  },
  {
    id:'loop-phase',name:'Entangle and undo · phase test',
    question:'Does the register always return to zero after the CNOTs are undone and two T phases have accumulated?',
    try:'Cancel the phase with',target:'for 1 to 2',edit:'for 1 to 8',effect:'and try the same measurement.',
    code:`qubits 4;

let hit = circuit {
  H[1];
  for i = 1 to n-1 { CNOT[i,i+1]; }
  for 1 to 2 { T[n]; }
  for j = n downto 2 { CNOT[j-1,j]; }
  H[1];
  return Zero;
};

check Input <= hit;`
  }
];
// UI hints only. Rust parses and validates the full circuit before using
// any specialized solver. Measured results report the actual memory cap.
export function loopHint(source){
  const src=source.replace(/#.*/g,'');
  if(!/\bcircuit\s*\{/.test(src))return null;
  const body=src.replace(/\s+/g,'');
  const unique=body.match(/for1to(\w+)\{MCZ\[1\.\.n\];/);
  if(unique&&body.includes('returnAllOnes;'))return 'Grover(Unique,'+unique[1]+')';
  if(body.includes('returnSplitParity;')&&body.includes('MCZ[1..n]'))return 'Grover(SplitParity,1)';
  if(/return(?:Success|Fidelity);/.test(body))return 'HHL(';
  if(body.includes('returnEnergy;'))return 'VQE(';
  if(body.includes('returnEven(')&&body.includes('Rz['))return 'Ising(';
  const qft=body.match(/to(?:n-)(\d+)\{H\[\w+\];\}.*returnLowZero\((\d+)\)/);
  if(qft)return 'QFT('+qft[1]+','+qft[2]+')';
  const sweeps=body.match(/for\w+=1ton\{H\[\w+\];\}/g)||[];
  if(sweeps.length===2&&/return(?:Nonzero|Word\()/.test(body))return 'DeutschJozsa(';
  return '';
}

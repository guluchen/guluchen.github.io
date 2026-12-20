// These strings are the complete, editable QPF programs. The worker sees
// only the editor text. The Rust parser resolves calls and scopes.
const split=`for i = 3 to n {
  CNOT[i, 1+(i+1)%2];
}
CZ[1,2];
for i = n downto 3 {
  CNOT[i, 1+(i+1)%2];
}`;
const indent=s=>s.split('\n').map(x=>x?'  '+x:x).join('\n');
const grover=unique=>`def Grover(rounds) {
  for i = 1 to n { H[i]; }
  for 1 to rounds {
    Oracle();
    Diffuse();
  }
  return ${unique?'AllOnes':'SplitParity'};
}

def Oracle() {
${indent(unique?'MCZ[1..n];':split)}
}

def Diffuse() {
  for i = 1 to n { H[i]; X[i]; }
  MCZ[1..n];
  for i = 1 to n { X[i]; H[i]; }
}`;
const qft=`def QFT(periodBits, peakBits) {
  for i = 1 to n-periodBits { H[i]; }
  for i = 1 to n { FourierStep(i); }
  for i = 1 to n/2 {
    SWAP[i,n+1-i];
  }
  return LowZero(peakBits);
}

def FourierStep(site) {
  H[site];
  for j = site+1 to n {
    CP[j,site](pi/2^(j-site));
  }
}`;
const vqe=`def VQE(alpha, beta) {
  for i = 1 to n {
    Ry[i](alpha, beta);
  }
  return Energy;
}`;
const hhl=`def HHL(u, v, metric) {
  for i = 1 to n { H[i]; }
  EstimatePhase();
  CRy[h,l,flag](01,1/u);
  CRy[h,l,flag](10,1/v);
  UndoPhase();
  return metric;
}

def EstimatePhase() {
  for i = 1 to n { CNOT[i,r]; }
  H[h]; H[l];
  Z[h]; CZ[h,r];
  S[l]; CP[l,r](pi/2);
  SWAP[h,l]; H[l];
  CP[l,h](-pi/2); H[h];
}

def UndoPhase() {
  H[h]; CP[l,h](pi/2);
  H[l]; SWAP[h,l];
  CP[l,r](-pi/2); Rz[l](-pi/2);
  CZ[h,r]; Z[h];
  H[l]; H[h];
  for i = n downto 1 { CNOT[i,r]; }
}`;
const ising=`def Ising(ticks, sites) {
  for i = 1 to n-1 {
    XX(i, i+1, ticks);
  }
  return Even(sites);
}

def XX(left, right, time) {
  H[left]; H[right];
  CNOT[left,right];
  Rz[right](time*pi/2);
  CNOT[left,right];
  H[left]; H[right];
}`;
const hLayer=`def HLayer() {
  for i = 1 to n { H[i]; }
}`;
const dj=`def DeutschJozsa() {
  HLayer();
  Oracle();
  HLayer();
  return Nonzero;
}

def Oracle() {
  for i = 1 to n { Z[i]; }
}

${hLayer}`;
const bv=`def BernsteinVazirani(expected) {
  HLayer();
  Oracle();
  HLayer();
  return Word(expected);
}

def Oracle() {
  # The two Z sweeps encode 101.
  for i = 1 to n step 3 { Z[i]; }
  for i = 3 to n step 3 { Z[i]; }
}

${hLayer}`;

export function program(main,definitions){
  return main.trim()+'\n\n'+definitions.trim();
}
export const procedures={
  grover:grover(false),unique:grover(true),qft,vqe,hhl,ising,dj,bv
};

export const basics=[
  {
    id:'loop-repeat',name:'Repeat one gate · 100,000 times',
    question:'After flipping the first qubit 100,000 times, is the register certain to be all zero?',
    try:'Call the procedure with',target:'Flip(100000)',edit:'Flip(100001)',effect:'to see the effect of one extra flip.',
    code:`qubits 2;
let hit = Flip(100000);
check Input <= hit;

def Flip(count) {
  for 1 to count {
    X[1];
  }
  return Zero;
}`
  },
  {
    id:'loop-index',name:'One gate per site · 100,000 qubits',
    question:'Flip each qubit once. Will the measurement always give the all-ones word?',
    try:'Put every qubit in superposition with',target:'X[site];',edit:'H[site];',effect:'and inspect the exact probability of a single word.',
    code:`qubits 100000;
let hit = Prepare();
check Input <= hit;

def Prepare() {
  for i = 1 to n { Flip(i); }
  return AllOnes;
}

def Flip(site) {
  X[site];
}`
  },
  {
    id:'loop-ghz',name:'GHZ · one million qubits',
    question:'Does a chain of 999,999 CNOT gates produce an even number of ones with certainty?',
    try:'Extend the chain with',target:'qubits 1000000;',edit:'qubits 1000001;',effect:'and check the parity again.',
    code:`qubits 1000000;
let hit = GHZ();
check Input <= hit;

def GHZ() {
  H[1];
  for i = 1 to n-1 {
    Extend(i, i+1);
  }
  return Even(All);
}

def Extend(control, target) {
  CNOT[control,target];
}`
  },
  {
    id:'loop-phase',name:'Entangle and undo · phase test',
    question:'Does the register always return to zero after the CNOTs are undone and two T phases have accumulated?',
    try:'Cancel the phase with',target:'PhaseTest(2)',edit:'PhaseTest(8)',effect:'and try the same measurement.',
    code:`qubits 4;
let hit = PhaseTest(2);
check Input <= hit;

def PhaseTest(count) {
  H[1];
  for i = 1 to n-1 { Pair(i); }
  for 1 to count { T[n]; }
  for i = n-1 downto 1 { Pair(i); }
  H[1];
  return Zero;
}

def Pair(i) {
  CNOT[i,i+1];
}`
  }
].map(s=>({...s,loop:true,scale:true,circuit:true,proc:true}));

// Every definition is editable and every call has an explicit operand.
export const gatePrograms=[
  {
    id: "grover",
    name: "Grover · split parity",
    question: "Does one round put all amplitude on words with odd parity in each group?",
    try: "Run a second iteration with",
    target: "Grover(1)",
    edit: "Grover(2)",
    effect: "and look for a positive direction.",
    compare: [2,3,4,5,6],
    code: `qubits 6;
let pre = 0[1..n];

# Both parities must be odd.
let flags = 1[1] @ 1[2] @ I[3..n];
let post = Parities()(flags);

check pre <= Grover(1)(post);

def Grover(rounds) {
  # Prepare the uniform state once.
  for i = 1 to n { H[i]; }
  # One oracle and one diffusion per round.
  for 1 to rounds {
    Oracle();
    Diffuse();
  }
}

def Oracle() {
  Parities();
  CZ[1,2];
  Parities();
}

def Diffuse() {
  for i = 1 to n { H[i]; X[i]; }
  MCZ[1..n];
  for i = 1 to n { X[i]; H[i]; }
}

def Parities() {
  for i = 3 to n {
    CNOT[i, 1+(i+1)%2];
  }
}`
  },
  {
    id: "search",
    name: "Grover · one marked word",
    question: "After 25 iterations, is the probability of all ones at least 99% from the zero input?",
    try: "Double the iteration count with",
    target: "Grover(25)",
    edit: "Grover(50)",
    effect: "and inspect the new order check.",
    compare: [4,6,8,9,10],
    code: `qubits 10;
let pre = 0.99 * 0[1..n];
let post = 1[1..n];

# M0 restricts the inequality to the zero input.
check pre <= M0[1..n](Grover(25)(post));

def Grover(rounds) {
  # Prepare the uniform state once.
  for i = 1 to n { H[i]; }
  # One oracle and one diffusion per round.
  for 1 to rounds {
    Oracle();
    Diffuse();
  }
}

def Oracle() {
  MCZ[1..n];
}

def Diffuse() {
  for i = 1 to n { H[i]; X[i]; }
  MCZ[1..n];
  for i = 1 to n { X[i]; H[i]; }
}`
  },
  {
    id: "loss",
    name: "Grover · a symbolic loss",
    question: "Is the probability of two odd parities still at least 3/4 under every allowed loss p?",
    try: "Tighten the assumption to",
    target: "p <= 0.30",
    edit: "p <= 1/4",
    effect: "and compare the classical regions.",
    compare: [2,3,4],
    code: `qubits 3;
assume p >= 0 && p <= 0.30;
let pre = 3/4 * I[1..n];
let flags = 1[1] @ 1[2] @ I[3..n];
let post = {1-p} * Parities()(flags);

# Init0 resets each qubit before the gates.
check pre <= Init0[1..n](Grover(1)(post));

def Grover(rounds) {
  # Prepare the uniform state once.
  for i = 1 to n { H[i]; }
  # One oracle and one diffusion per round.
  for 1 to rounds {
    Oracle();
    Diffuse();
  }
}

def Oracle() {
  Parities();
  CZ[1,2];
  Parities();
}

def Diffuse() {
  for i = 1 to n { H[i]; X[i]; }
  MCZ[1..n];
  for i = 1 to n { X[i]; H[i]; }
}

def Parities() {
  for i = 3 to n {
    CNOT[i, 1+(i+1)%2];
  }
}`
  },
  {
    id: "dj",
    name: "Deutsch–Jozsa · parity oracle",
    question: "Can a parity oracle return the all-zero word after the two Hadamard layers? UNSAT rules it out.",
    try: "Remove the oracle by replacing",
    target: "Oracle();",
    edit: "# Oracle();",
    effect: "and test the constant case.",
    compare: [6,12,16,100000,1000000],
    code: `qubits 1000000;
let zero = 0[1..n];
let pre = 0 * zero;
let post = zero;

# A positive direction witnesses a zero outcome.
check M0[1..n](DeutschJozsa()(post)) <= pre;

def DeutschJozsa() {
  HLayer();
  Oracle();
  HLayer();
}

def Oracle() {
  for i = 1 to n { Z[i]; }
}

def HLayer() {
  for i = 1 to n { H[i]; }
}`
  },
  {
    id: "bv",
    name: "Bernstein–Vazirani · repeating 101",
    question: "Does the circuit recover the bit string 101 repeated to the end of the register?",
    try: "Modify the expected word with",
    target: "Target(3)",
    edit: "Target(2)",
    effect: "and check the new postcondition.",
    compare: [6,12,16,100000,1000000],
    code: `qubits 1000000;
let pre = 0[1..n];
let post = Target(3)(0[1..n]);

check pre <= BernsteinVazirani()(post);

def BernsteinVazirani() {
  HLayer();
  Oracle();
  HLayer();
}

def Oracle() {
  for i = 1 to n step 3 { Z[i]; }
  for i = 3 to n step 3 { Z[i]; }
}

def HLayer() {
  for i = 1 to n { H[i]; }
}

def Target(last) {
  for i = 1 to n step 3 { X[i]; }
  for i = last to n step 3 { X[i]; }
}`
  },
  {
    id: "qft",
    name: "QFT · two frequency peaks",
    question: "Does the three-qubit QFT of the uniform sum over even inputs have support only at 0 and 4?",
    try: "Keep only the zero frequency with",
    target: "I[1] @ 0[2..n]",
    edit: "0[1..n]",
    effect: "and inspect the counterexample.",
    compare: [2,3],
    code: `qubits 3;
let pre = 0[1..n];
let post = I[1] @ 0[2..n];

check pre <= Fourier()(post);

def Fourier() {
  for i = 1 to n-1 { H[i]; }
  for i = 1 to n {
    H[i];
    for j = i+1 to n {
      CP[j,i](pi/2^(j-i));
    }
  }
  for i = 1 to n/2 {
    SWAP[i,n+1-i];
  }
}`
  },
  {
    id: "ising",
    name: "Ising · XX chain",
    question: "Does the chain of XX interactions preserve even parity on the zero input?",
    try: "Measure only odd sites with",
    target: "Parity(1)",
    edit: "Parity(2)",
    effect: "and look for a counterexample.",
    compare: [2,3,4,5],
    code: `qubits 4;
let pre = 0[1..n];
let flag = 0[1] @ I[2..n];
let post = Parity(1)(flag);

check pre <= Evolve()(post);

def Evolve() {
  for i = 1 to n-1 { XX(i, i+1); }
}

def XX(left, right) {
  H[left]; H[right];
  CNOT[left,right];
  Rz[right](pi/2);
  CNOT[left,right];
  H[left]; H[right];
}

def Parity(stride) {
  for i = 1+stride to n step stride {
    CNOT[i,1];
  }
}`
  },
  {
    id: "vqe",
    name: "VQE · three-site energy",
    question: "For the fixed |+++⟩ ansatz, is the periodic Ising energy per site at least −1?",
    try: "Change the lower bound to",
    target: "-1 * 0[1..n]",
    edit: "-3/4 * 0[1..n]",
    effect: "and inspect the witness.",
    code: `qubits 3;
let pre = -1 * 0[1..n];
let Z1 = 0[1] - 1[1];
let Z2 = 0[2] - 1[2];
let Z3 = 0[3] - 1[3];
let sumX = H[1](Z1) + H[2](Z2) + H[3](Z3);
let ZZ = (Z1 @ Z2) + (Z2 @ Z3) + (Z3 @ Z1);
let post = -1/3 * (ZZ + sumX);

check pre <= M0[1..n](Ansatz()(post));

def Ansatz() {
  for i = 1 to n { H[i]; }
}`
  },
  {
    id: "hhl",
    name: "HHL · conditional solution",
    question: "In this three-qubit filter, does the successful branch lie along 2|0⟩ + |1⟩?",
    try: "Test the zero state with",
    target: "8/5 * raw",
    edit: "0[1]",
    effect: "and search for leakage.",
    code: `qubits 3;
let pre = 0 * 0[1..n];

# Data bit 1 and two success ancillas.
let raw = 1/2 * H[1](0[1]) + 1/4 * 0[1] - 1/8 * 1[1];
let target = 8/5 * raw;
let post = (I[1] - target) @ 0[2..n];

# No successful output outside target.
check M0[1..n](Filter()(post)) <= pre;

def Filter() {
  # Prepare the data bit and two ancillas.
  for i = 1 to n { H[i]; }
  MCZ[1..n];
  for i = 2 to n { H[i]; }
}`
  },
  {
    id: "postselect",
    name: "HHL · successful outcome",
    question: "Is the successful branch of the explicit three-qubit filter reached with probability at least 5/8?",
    try: "Raise the bound to",
    target: "5/8",
    edit: "3/4",
    effect: "and look for a violation.",
    code: `qubits 3;
let pre = 5/8 * 0[1..n];
let post = I[1] @ 0[2..n];

check pre <= M0[1..n](Filter()(post));

def Filter() {
  # Prepare the data bit and two ancillas.
  for i = 1 to n { H[i]; }
  MCZ[1..n];
  for i = 2 to n { H[i]; }
}`
  },
  {
    id: "loop-repeat",
    name: "Repeat a gate · 100,000 times",
    question: "Do 100,000 bit flips restore the zero input?",
    try: "Run one more flip with",
    target: "Flip(100000)",
    edit: "Flip(100001)",
    effect: "and compare the gate counts.",
    code: `qubits 2;
let pre = 0[1..n];
let post = 0[1..n];

check pre <= Flip(100000)(post);

def Flip(count) {
  for 1 to count { X[1]; }
}`
  },
  {
    id: "loop-index",
    name: "X layer · 100,000 qubits",
    question: "Do the indexed X gates send the zero input to the all-ones word?",
    try: "Replace the bit flip with",
    target: "X[site];",
    edit: "Z[site];",
    effect: "and inspect the new Gram matrix.",
    compare: [6,12,16,100000,1000000],
    code: `qubits 100000;
let pre = 0[1..n];
let post = 1[1..n];

check pre <= Prepare()(post);

def Prepare() {
  for i = 1 to n { Flip(i); }
}

def Flip(site) {
  X[site];
}`
  },
  {
    id: "loop-ghz",
    name: "GHZ · one million qubits",
    question: "Does a nearest-neighbor CNOT chain prepare the GHZ state specified by a star of CNOTs?",
    try: "Remove the last link with",
    target: "to n-1",
    edit: "to n-2",
    effect: "and check the postcondition again.",
    compare: [6,12,16,100000,1000000],
    code: `qubits 1000000;
let pre = 0[1..n];
# The inverse of the star preparation defines the GHZ projector.
let post = UndoStar()(0[1..n]);

check pre <= Chain()(post);

def Chain() {
  H[1];
  for i = 1 to n-1 {
    CNOT[i,i+1];
  }
}

def UndoStar() {
  for i = n downto 2 { CNOT[1,i]; }
  H[1];
}`
  },
  {
    id: "loop-phase",
    name: "Entangle and undo · phase test",
    question: "Does the register always return to zero after two T phases and uncomputation?",
    try: "Apply eight T gates with",
    target: "PhaseTest(2)",
    edit: "PhaseTest(8)",
    effect: "and check the phase cancellation.",
    compare: [2,4,8,12,16],
    code: `qubits 4;
let pre = 0[1..n];
let post = 0[1..n];

check pre <= PhaseTest(2)(post);

def PhaseTest(count) {
  H[1];
  for i = 1 to n-1 { CNOT[i,i+1]; }
  for 1 to count { T[n]; }
  for i = n-1 downto 1 { CNOT[i,i+1]; }
  H[1];
}`
  }
].map(s=>({...s,proc:true,circuit:true,scale:true,loop:s.id.startsWith('loop-')}));

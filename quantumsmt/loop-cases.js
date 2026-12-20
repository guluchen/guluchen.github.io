// A single editable, indexed program per algorithm. The register size
// is the integer in the QPF declaration. Compare sizes reuses this text.
export const gatePrograms = [
  {
    id: "grover",
    name: "Grover",
    question: "Does one Grover round produce an equal superposition of words with odd parity in both the odd and even positions?",
    minimum: 2,
    compare: [2, 6, 12, 1000, 1000000],
    try: "Run a second iteration with",
    target: "Grover(1)",
    edit: "Grover(2)",
    effect: "and look for a positive direction.",
    code: `qubits 6;
let pre = 0[1..n];

# Mark odd parity in each group.
let flags = 1[1..2] @ 0[3..n];
let post = UndoTarget()(flags);

check pre <= Grover(1)(post);

def Grover(rounds) {
  # Prepare once, then repeat the two reflections.
  for i = 1 to n { H[i]; }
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
}

def UndoTarget() {
  # Decode the marked superposition to 110…0.
  Parities();
  for i = 3 to n { H[i]; }
}`
  },
  {
    id: "dj",
    name: "Deutsch–Jozsa",
    question: "Can the parity oracle produce an all-zero readout after the final Hadamard layer?",
    minimum: 1,
    compare: [6, 12, 16, 100000, 1000000],
    try: "Remove the oracle by replacing",
    target: "Oracle();",
    edit: "# Oracle();",
    effect: "and test the constant case.",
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
    name: "Bernstein–Vazirani",
    question: "Does the circuit recover the first n bits of the repeating string 101101…?",
    minimum: 1,
    compare: [6, 12, 16, 100000, 1000000],
    try: "Modify the expected word with",
    target: "Target(3)",
    edit: "Target(2)",
    effect: "and check the new postcondition.",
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
    name: "QFT",
    question: "Does the QFT of the uniform superposition of even inputs have support only at 0 and 2ⁿ⁻¹?",
    minimum: 1,
    hint: "Exact phases for n ≤ 3",
    compare: [1, 2, 3],
    try: "Keep only the zero frequency with",
    target: "I[1] @ 0[2..n]",
    edit: "0[1..n]",
    effect: "and inspect the counterexample.",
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
    name: "Ising · XX evolution",
    question: "Does the chain of XX interactions preserve even parity on the zero input?",
    minimum: 2,
    hint: "Try 2–5 qubits",
    compare: [2, 3, 4, 5],
    try: "Measure only odd sites with",
    target: "Parity(1)",
    edit: "Parity(2)",
    effect: "and look for a counterexample.",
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
    name: "VQE · local energy",
    question: "For the uniform product ansatz, is the expectation of −Z₁Z₂ − X₁ at least −1?",
    minimum: 2,
    hint: "2–5 qubits with this observable",
    compare: [2, 3, 4, 5],
    try: "Change the lower bound to",
    target: "-1 * 0[1..n]",
    edit: "-3/4 * 0[1..n]",
    effect: "and inspect the witness.",
    code: `qubits 3;
let pre = -1 * 0[1..n];

# Each site has the same energy for this ansatz.
let Z1 = 0[1] - 1[1];
let Z2 = 0[2] - 1[2];
let X1 = H[1](Z1);
let energy = (Z1 @ Z2) + (X1 @ I[2]);
let post = -1 * (energy @ I[3..n]);

check pre <= M0[1..n](Ansatz()(post));

def Ansatz() {
  for i = 1 to n { H[i]; }
}`
  },
  {
    id: "hhl",
    name: "HHL · success filter",
    question: "In this HHL filter, do all n − 1 ancillas read zero with probability at least 5/8?",
    minimum: 2,
    hint: "One data qubit and n − 1 ancillas",
    compare: [2, 3, 4, 8, 12],
    try: "Raise the bound to",
    target: "5/8",
    edit: "1",
    effect: "to test whether success is certain.",
    code: `qubits 3;
let pre = 5/8 * 0[1..n];
# Qubit 1 is the data bit. The rest are ancillas.
let post = I[1] @ 0[2..n];

check pre <= M0[1..n](Filter()(post));

def Filter() {
  for i = 1 to n { H[i]; }
  MCZ[1..n];
  for i = 2 to n { H[i]; }
}`
  },
  {
    id: "loop-ghz",
    name: "GHZ preparation",
    question: "Does a nearest-neighbor CNOT chain prepare the GHZ state specified by a star of CNOTs?",
    minimum: 2,
    compare: [6, 12, 16, 100000, 1000000],
    try: "Remove the last link with",
    target: "to n-1",
    edit: "to n-2",
    effect: "and check the postcondition again.",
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
  }
].map(s=>({...s,proc:true,scale:true}));

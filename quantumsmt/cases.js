import {program,procedures,basics} from "./loop-cases.js?v=qpf1";
// The numbered problems are adaptations of Mingsheng Ying, arXiv:2612.00595v1.
const bell = 'let Eplus = CNOT[q,r](H[q](0[q]) @ 0[r]);';
const minus = 'let Eminus = CNOT[q,r](H[q](1[q]) @ 0[r]);';
const parity = 'let D = (0[q] @ 0[r]) + (1[q] @ 1[r]);';

function problem52(assumption) {
  return `assume ${assumption};

${bell}
${minus}
let Ze = (0[q] @ 0[r]) - (1[q] @ 1[r]);
let Xe = Eplus - Eminus;

let A = 1/2 * I[q,r] + 1/4 * (x * Ze + y * Xe);
let B = 3/4 * I[q,r];

check A <= B;`;
}

const collective=(n,projector,biased=false)=>
  'qubits '+n+';\n'+(biased?'assume p >= 1/3 && p <= 2/3;\n':'')+
  '\nlet A = '+(biased?'p * '+projector+' + {1-p}':'1/2 * '+projector+' + 1/2')+
  ' * EvenX;\nlet B = 7/8 * I;\n\ncheck A <= B;';

export const samples = [
  {
    id:'square', ref:'5.2', name:'Two parameters on a square',
    question:'Can any pair of parameters in the unit square violate A ⪯ B?',
    try:'Add', edit:'assume x + y <= 1;', effect:'to restrict the search to a triangle.',
    code:problem52('x >= 0 && y >= 0 && x <= 1 && y <= 1')
  },
  {
    id:'triangle', ref:'5.2', name:'Two parameters on a triangle',
    question:'Does the extra constraint on x + y rule out every counterexample?',
    try:'Change the upper bound to',edit:'x + y <= 3/2',effect:'and solve again.',
    code:problem52('x >= 0 && y >= 0 && x + y <= 1')
  },
  {
    id:'point',ref:'5.2',name:'The witness at (1, 1)',
    question:'Reproduce the entangled witness in Eq. (18) of the paper.',
    try:'Keep x fixed and set',edit:'y == 0',effect:'to test the boundary.',
    code:problem52('x == 1 && y == 1')
  },
  {
    id:'bell',ref:'3.1',name:'Bell state preparation',
    question:'Do H and CNOT prepare the Bell state Φ⁺ from |00⟩?',
    try:'Replace the right side with',edit:'H[q](Eplus)',effect:'to omit the CNOT.',
    code:`${bell}
let input = 0[q] @ 0[r];

# Backward propagation through CNOT, then H
let before = H[q](CNOT[q,r](Eplus));

check input <= before;`
  },
  {
    id:'addition',ref:'3.1',name:'Addition across registers',
    question:'Is the sum of two local projectors always bounded by the identity?',
    try:'Replace + with',edit:'@',effect:'to take a tensor product.',
    code:'check 0[q] + 1[r] <= I[q,r];'
  },
  {
    id:'parity',ref:'4.1',name:'Bell parity',
    question:'Must the two computational-basis outcomes agree for Φ⁺?',
    try:'Reverse the order with',edit:'check D <= Eplus;',effect:'to test the converse.',
    code:`${bell}
${parity}

check Eplus <= D;`
  },
  {
    id:'correction',ref:'4.2',name:'Measurement and correction',
    question:'After measuring q, does a conditional bit flip always reset r to zero?',
    try:'Replace the second branch with',edit:'M1[q](B)',effect:'to skip the correction.',
    code:`${bell}
let B = I[q] @ 0[r];
let branch0 = M0[q](B);
let branch1 = M1[q](X[r](B));

check Eplus <= branch0 + branch1;`
  },
  {
    id:'measurement',ref:'4.3',name:'Losing coherence',
    question:'Does measuring q and forgetting the result preserve the Bell predicate?',
    try:'Reverse the comparison with',edit:'check measured <= Eplus;',effect:'to find a different witness.',
    code:`${bell}
let measured = M0[q](Eplus) + M1[q](Eplus);

check Eplus <= measured;`
  },
  {
    id:'flag',ref:'4.4',name:'A flag and a second Bell pair',
    question:'Does parity hold in both flag branches? Here F is a second Bell projector.',
    try:'Swap D for',edit:'Eplus',effect:'in the final check.',
    code:`${bell}
${minus}
${parity}
let F = CNOT[u,v](H[u](0[u]) @ 0[v]);
let flag = (0[s] @ Eplus) + (1[s] @ Eminus);

check flag @ F <= (I[s] @ D) @ F;`
  },
  {
    id:'signed',ref:'4.5',name:'Signed normalization',
    question:'Can this signed sum be bounded by the projector onto |1⟩?',
    try:'Also check',edit:'check 1[q] <= A;', effect:'to establish equality.',
    code:`let A = H[q](0[q]) + H[q](1[q]) - 0[q];

check A <= 1[q];`
  },
  {
    id:'entangled',ref:'5.1',name:'An entangled witness',
    question:'Can a quantum state have Bell overlap greater than one half?',
    try:'Raise the threshold to',edit:'I[q,r]',effect:'and test strict positivity.',
    code:`${bell}
let C = Eplus - 1/2 * I[q,r];

check C;`
  },
  {
    id:'rectangle',name:'Two parameters on a rectangle',
    question:'Does limiting y to 0.5 keep the entire rectangle inside the unit disk?',
    try:'Tighten the other bound to',edit:'x <= 0.8',effect:'and test the smaller rectangle.',
    code:problem52('x >= 0 && y >= 0 && x <= 1 && y <= 0.5')
  },
  {
    id:'phase',name:'Bell with a phase error',
    question:'A Z error occurs on q after CNOT with probability p. Is the success guarantee at least 3/4?',
    try:'Tighten the error bound to',edit:'p <= 1/4',effect:'and solve again.',
    code:`assume p >= 0 && p <= 3/10;

${bell}
let P00 = 0[q] @ 0[r];
let ok = H[q](CNOT[q,r](Eplus));
let err = H[q](CNOT[q,r](Z[q](Eplus)));

check 3/4 * P00 <= {1-p} * ok + p * err;`
  },
  {
    id:'pivot',name:'A negative pivot',
    question:'All diagonal entries are nonpositive. Can the off-diagonal terms still give a counterexample?',
    try:'Change the second constraint to',edit:'y == 3/4',effect:'and compare the pivots.',
    code:problem52('x == 1/2 && y == 7/8')
  },
  {
    id:'nonorthogonal',name:'Nonorthogonal columns',
    question:'How does the overlap of |0⟩ and |+⟩ enter the Gram matrix?',
    try:'Compare with the orthogonal case using',edit:'let Pplus = 1[q];',effect:'and inspect G.',
    code:`let Pzero = 0[q];
let Pplus = H[q](0[q]);

check Pzero <= Pplus;`
  },
  {
    id:'ten',name:'Ten qubits, two columns',
    question:'Can two columns suffice to test an operator on a space of dimension 1,024?',
    try:'Replace the second predicate with',edit:'0[a] @ tail',effect:'to make the columns identical.',
    code:`let tail = 0[b] @ 0[c] @ 0[d] @ 0[e] @ 0[f]
         @ 0[g] @ 0[h] @ 0[i] @ 0[j];
let A = 0[a] @ tail;
let B = H[a](0[a]) @ tail;

check A <= B;`
  },
  {
    id:'complex',name:'Complex phases',
    question:'Does one S gate give an upper bound for two T gates on the plus-state predicate?',
    try:'Replace the left side with',edit:'T[q](P)',effect:'to see a complex witness.',
    code:`let P = H[q](0[q]);

check T[q](T[q](P)) <= S[q](P);`
  },
  {
    id:"gate-grover",
    parent:"grover",
    n:2,
    name:"Grover · CZ oracle",
    question:"Do the oracle and one diffusion step send |00⟩ to |11⟩ with certainty?",
    try:"Bypass the oracle by replacing its call with",
    edit:"diffusion",
    effect:"and find a counterexample to the order.",
    target:"CZ[a,b](diffusion)",
    code:`# The same Hoare check at n = 2.
let pre = 0[a] @ 0[b];
let post = 1[a] @ 1[b];

# Pull post back through diffusion.
let end = X[a](X[b](H[a](H[b](post))));
let phase = CZ[a,b](end);
let diffusion = H[a](H[b](X[a](X[b](phase))));

# Pull back through the oracle and preparation.
let oracle = CZ[a,b](diffusion);
let before = H[a](H[b](oracle));

check pre <= before;`
  },
  {
    id:"gate-dj",
    parent:"dj",
    n:3,
    name:"Deutsch–Jozsa · parity oracle",
    question:"Does the three-bit parity oracle rule out the all-zero readout?",
    try:"Remove the three Z gates by using",
    edit:"readout",
    effect:"as the oracle output.",
    target:"Z[a](Z[b](Z[c](readout)))",
    code:`let init = 0[a] @ 0[b] @ 0[c];
let nonzero = I[a,b,c] - init;

let readout = H[a](H[b](H[c](nonzero)));
let oracle = Z[a](Z[b](Z[c](readout)));
let before = H[a](H[b](H[c](oracle)));
let hit = M0[a](M0[b](M0[c](before)));

check init <= hit;`
  },
  {
    id:"gate-bv",
    parent:"bv",
    n:3,
    name:"Bernstein–Vazirani · three bits",
    question:"Do the Z gates on the first and third qubits encode the output 101?",
    try:"Omit the last Z gate by using",
    edit:"Z[a](readout)",
    effect:"to change the hidden string.",
    target:"Z[a](Z[c](readout))",
    code:`let init = 0[a] @ 0[b] @ 0[c];
let target = 1[a] @ 0[b] @ 1[c];

let readout = H[a](H[b](H[c](target)));
let oracle = Z[a](Z[c](readout));
let before = H[a](H[b](H[c](oracle)));
let hit = M0[a](M0[b](M0[c](before)));

check init <= hit;`
  },
  {
    id:"gate-qft",
    parent:"qft",
    n:2,
    name:"QFT · controlled phase",
    question:"Does the two-qubit QFT map the uniform sum of inputs 0 and 2 to frequencies 0 and 2?",
    try:"Omit the final swap by using",
    edit:"peaks",
    effect:"and check the low bit again.",
    target:"SWAP[a,b](peaks)",
    code:`# n = 2, period = 2, final order includes SWAP.
let init = 0[a] @ 0[b];
let peaks = I[a] @ 0[b];
let rev = SWAP[a,b](peaks);
let low = H[b](rev);

# Controlled-S via T, T inverse and CNOT.
let xor = CNOT[b,a](low);
let inv = Z[a](S[a](T[a](xor)));
let cs = T[a](T[b](CNOT[b,a](inv)));

let fourier = H[a](cs);
let prepare = H[a](fourier);
let hit = M0[a](M0[b](prepare));
check init <= hit;`
  },
  {
    id:"gate-vqe",
    parent:"vqe",
    n:2,
    name:"VQE · explicit energy observable",
    question:"Is the energy per site of |++⟩ at least −1 for the two-site periodic chain?",
    try:"Change the bound to",
    edit:"-3/4",
    effect:"and inspect the energy gap.",
    target:"-1 * init",
    replacement:"-3/4 * init",
    code:`# A fixed ansatz point a = b = 1/sqrt(2).
let init = 0[a] @ 0[b];
let even = init + (1[a] @ 1[b]);
let ZZ = 2 * even - I[a,b];
let X1 = 2 * H[a](0[a]) - I[a];
let X2 = 2 * H[b](0[b]) - I[b];

let Ham = -1 * ZZ - 1/2 * (X1 + X2);
let prepare = H[a](H[b](Ham));
let energy = M0[a](M0[b](prepare));

check -1 * init <= energy;`
  },
  {
    id:"gate-hhl",
    parent:"hhl",
    n:3,
    name:"HHL · solution direction",
    question:"In the reduced parity register, is every successful output in the direction 2|0⟩ + |1⟩?",
    try:"Change the target by replacing the projector with",
    edit:"0[q]",
    effect:"and search for leakage.",
    target:"8/5 * raw",
    code:`# q labels even (0) and odd (1) data parity.
# a,b are success ancillas, projected onto 00.
let init = 0[q] @ 0[a] @ 0[b];
# raw is the unnormalized solution projector.
let raw = 1/2 * H[q](0[q]) + 1/4 * 0[q] - 1/8 * 1[q];
let target = 8/5 * raw;
let event = (I[q] - target) @ 0[a] @ 0[b];
let read = H[a](H[b](event));

# CCZ via the phase polynomial for 4qab.
# T inverse is Z S T on the same qubit.
let abc = CNOT[q,b](CNOT[a,b](T[b](
          CNOT[a,b](CNOT[q,b](read)))));
let ab = CNOT[a,b](Z[b](S[b](T[b](CNOT[a,b](abc)))));
let qb = CNOT[q,b](Z[b](S[b](T[b](CNOT[q,b](ab)))));
let qa = CNOT[q,a](Z[a](S[a](T[a](CNOT[q,a](qb)))));
let ccz = T[q](T[a](T[b](qa)));

let prepare = H[q](H[a](H[b](ccz)));
let value = M0[q](M0[a](M0[b](prepare)));
check value <= 0 * init;`
  },
  {
    id:"gate-postselect",
    parent:"postselect",
    n:3,
    name:"HHL · success branch",
    question:"Does the three-qubit success filter on the parity register succeed with probability at least 5/8?",
    try:"Ask for a higher probability with",
    edit:"3/4",
    effect:"as the lower bound.",
    target:"5/8",
    code:`# q labels even (0) and odd (1) data parity.
# a,b are success ancillas, projected onto 00.
let init = 0[q] @ 0[a] @ 0[b];
let event = I[q] @ 0[a] @ 0[b];
let read = H[a](H[b](event));

# CCZ via the phase polynomial for 4qab.
# T inverse is Z S T on the same qubit.
let abc = CNOT[q,b](CNOT[a,b](T[b](
          CNOT[a,b](CNOT[q,b](read)))));
let ab = CNOT[a,b](Z[b](S[b](T[b](CNOT[a,b](abc)))));
let qb = CNOT[q,b](Z[b](S[b](T[b](CNOT[q,b](ab)))));
let qa = CNOT[q,a](Z[a](S[a](T[a](CNOT[q,a](qb)))));
let ccz = T[q](T[a](T[b](qa)));

let prepare = H[q](H[a](H[b](ccz)));
let value = M0[q](M0[a](M0[b](prepare)));
check 5/8 * init <= value;`
  },
  {
    id:"gate-ising",
    parent:"ising",
    n:2,
    name:"XX evolution · one bond",
    question:"For time π/4, does the two-qubit XX evolution preserve even parity?",
    try:"Test only the first qubit with",
    edit:"0[a] @ I[b]",
    effect:"to lose the parity guarantee.",
    target:"init + (1[a] @ 1[b])",
    code:`let init = 0[a] @ 0[b];
let even = init + (1[a] @ 1[b]);

# H maps X to Z. S on the XOR implements
# the ZZ phase at pi/4 up to a global phase.
let basis = H[a](H[b](even));
let phase = CNOT[a,b](S[b](CNOT[a,b](basis)));
let evolve = H[a](H[b](phase));
let hit = M0[a](M0[b](evolve));

check init <= hit;`
  },
  {
    id:'grover', scale:true, circuit:true, name:'Grover · split parity, 1M qubits',
    question:'Starting from all zeros, does one Grover iteration guarantee odd parity on both the odd and the even sites?',
    try:'Run one more round with',edit:'Grover(2)',effect:'to see the success probability drop.',
    proc:true,
    code:program(`qubits 1000000;
let pre = 0[1..n];

# Both parities must be odd.
let flags = 1[1] @ 1[2] @ I[3..n];
let post = Parities()(flags);

check pre <= Grover(1)(post);`,procedures.grover)
  },
  {
    id:"unique",
    name:"Grover · one target, symbolic k",
    question:"Does every integer k from 0.75√N to 0.8√N give at least 99% success for one marked word?",
    try:"Widen the range with",
    target:"k >= 3/4 * sqrtN",
    edit:"k >= 7/10 * sqrtN",
    effect:"and find a counterexample.",
    proc:true,
    code:program(`qubits 1000000;
assume k >= 3/4 * sqrtN && k <= 4/5 * sqrtN;
let pre = 99/100 * I[1..n];
let post = 1[1..n];

# Init0 resets each qubit before the gates.
check pre <= Init0[1..n](Grover(k)(post));`,procedures.unique),
    scale:true,
    circuit:true
  },
  {
    id:"unique-find",
    name:"Grover · find a round count",
    question:"Can any integer k up to √N give strictly more than 99.99% success for the all-ones target?",
    try:"Lower the budget to",
    target:"k <= sqrtN",
    edit:"k <= 3/4 * sqrtN",
    effect:"to exclude the first peak.",
    proc:true,
    code:program(`qubits 1000000;
assume 0 <= k && k <= sqrtN;
# A violation means failure is below 0.01%.
let pre = 1/10000 * I[1..n];
let post = !1[1..n];

# Init0 resets each qubit before the gates.
check pre <= Init0[1..n](Grover(k)(post));`,procedures.unique),
    scale:true,
    circuit:true
  },
  {
    id:"qft",
    name:"QFT · frequency peaks",
    question:"After the QFT of a uniform sum of multiples of 8, are all nonzero amplitudes confined to eight frequencies?",
    try:"Allow four frequencies with",
    edit:"QFT(3, 2)",
    effect:"to miss half the probability.",
    target:"QFT(3, 3)",
    scale:true,
    circuit:true,
    proc:true,
    code:program(`qubits 1000000;
let peaks = QFT(3, 3);
check Input <= peaks;`,procedures.qft)
  },
  {
    id:"vqe",
    name:"VQE · energy bound",
    question:"Can any normalized real product state in this ansatz have energy per site below −5/4?",
    try:"Raise the lower bound to",
    edit:"-6/5",
    effect:"to find a state below it.",
    target:"-5/4",
    scale:true,
    circuit:true,
    proc:true,
    code:program(`qubits 1000000;
assume a^2 + b^2 == 1;
let E = VQE(a, b);
check -5/4 * Input <= E;`,procedures.vqe)
  },
  {
    id:"hhl",
    name:"HHL · conditional fidelity",
    question:"After postselection, does the output match the normalized solution of the two-eigenvalue linear system?",
    try:"Change the reciprocal rotation with",
    edit:"HHL(1, 3, Fidelity)",
    effect:"to test a miscalibrated circuit.",
    target:"HHL(1, 2, Fidelity)",
    scale:true,
    circuit:true,
    proc:true,
    code:program(`qubits 1000000;
let solution = HHL(1, 2, Fidelity);
check Input <= solution;`,procedures.hhl)
  },
  {
    id:"postselect",
    name:"HHL · success probability",
    question:"Does the HHL flag indicate success in at least five out of eight runs on average?",
    try:"Increase the success target to",
    edit:"3/4",
    effect:"and compare it with the conditional fidelity.",
    target:"5/8",
    scale:true,
    circuit:true,
    proc:true,
    code:program(`qubits 1000000;
let success = HHL(1, 2, Success);
check 5/8 * Input <= success;`,procedures.hhl)
  },
  {
    id:"ising",
    name:"Hamiltonian simulation · XX chain",
    question:"Does the open XX chain conserve even parity under evolution for time π/4?",
    try:"Measure only odd-numbered sites with",
    edit:"Ising(1, OddSites)",
    effect:"to see the even probability fall to 1/2.",
    target:"Ising(1, All)",
    scale:true,
    circuit:true,
    proc:true,
    code:program(`qubits 1000000;
let even = Ising(1, All);
check Input <= even;`,procedures.ising)
  },
  {
    id:'search', scale:true, circuit:true, name:'Grover · one marked string',
    question:'Among 1,024 strings, only the all-ones string is marked. Are 25 rounds enough for 99% success?',
    try:'Double the iterations with',edit:'Grover(50)',effect:'to go past the peak.',
    proc:true,
    code:program(`qubits 10;
let pre = 0.99 * I[1..n];
let post = 1[1..n];

# Init0 resets each qubit before the gates.
check pre <= Init0[1..n](Grover(25)(post));`,procedures.unique)
  },
  {
    id:'dj', scale:true, circuit:true, name:'Deutsch–Jozsa · parity',
    question:'Does the Deutsch–Jozsa circuit always identify the parity oracle as balanced?',
    try:'Replace the Z sweep in Oracle with',target:'for i = 1 to n { Z[i]; }',edit:'# No phase gates',effect:'and test the constant oracle.',
    proc:true,
    code:program(`qubits 1000000;
let balanced = DeutschJozsa();
check Input <= balanced;`,procedures.dj)
  },
  {
    id:'bv', scale:true, circuit:true, name:'Bernstein–Vazirani · hidden string',
    question:'Does the output equal the hidden bit pattern repeated to the full register length?',
    try:'Change the expected readout with',edit:'BernsteinVazirani(100)',effect:'to check a wrong bit.',
    proc:true,
    code:program(`qubits 1000000;
let hit = BernsteinVazirani(101);
check Input <= hit;`,procedures.bv)
  },
  {
    id:'loss',scale:true,circuit:true,name:'Grover · symbolic loss',
    question:'A detector drops a successful readout with probability p. Can the observed success rate fall below 3/4?',
    try:'Tighten the loss bound to',edit:'p <= 1/4',effect:'and let Z3 check all allowed rates.',
    proc:true,
    code:program(`qubits 1000000;
assume p >= 0 && p <= 0.30;
let pre = 3/4 * I[1..n];
let flags = 1[1] @ 1[2] @ I[3..n];
let post = {1-p} * Parities()(flags);

# Init0 resets each qubit before the gates.
check pre <= Init0[1..n](Grover(1)(post));`,procedures.grover)
  },
  ...basics,
  {
    id:'automata',scale:true,name:'Global parity in Z and X',
    question:'Choose Z or X with equal probability. Is even parity guaranteed to occur at most 7/8 of the time?',
    try:'Add one qubit with',edit:'qubits 1000001;',effect:'and see why the same bound now holds.',
    code:collective(1000000,'EvenZ')
  },
  {
    id:'ring',scale:true,name:'No adjacent ones on a ring',
    question:'Can a state pass both the no-adjacent-ones test on a ring and the X parity test often enough?',
    try:'Close an even ring with',edit:'qubits 1000000;',effect:'to find a pair of alternating strings.',
    code:collective(1000001,'RingZ')
  },
  {
    id:'bias',scale:true,name:'A symbolic measurement bias',
    question:'Z3 chooses the probability p of measuring in Z. Can any allowed bias violate the bound?',
    try:'Widen the range to',edit:'p <= 3/4',effect:'to find a bias and a quantum state together.',
    code:collective(1000001,'EvenZ',true)
  },
  {
    id:'modulo',scale:true,name:'Counting ones modulo three',
    question:'The Z test accepts bit strings whose number of ones is 1 modulo 3. Does the joint bound hold?',
    try:'Change the length to',edit:'qubits 1000001;',effect:'and inspect the new accepting block.',
    code:collective(1000000,'ModZ(3,1)')
  }
];



// These edits change the source, never the answer. The WASM engine is
// called on the new text in exactly the same way as a manual edit.
export function variation(s) {
  if(s.target)return s.code.replace(s.target,s.replacement||s.edit);
  if (s.id === 'square') return s.code.replace(';',';\n'+s.edit);
  const target={
    grover:'Grover(1)', search:'Grover(25)',
    bv:'BernsteinVazirani(101)', loss:'p <= 0.30',
    automata:'qubits 1000000;', ring:'qubits 1000001;', bias:'p <= 2/3', modulo:'qubits 1000000;',
    triangle:'x + y <= 1', point:'y == 1', bell:'<= before', addition:'+', parity:'check Eplus <= D;',
    correction:'M1[q](X[r](B))', measurement:'check Eplus <= measured;', flag:'I[s] @ D',
    signed:'check A <= 1[q];', entangled:'1/2 * I[q,r]', rectangle:'x <= 1', phase:'p <= 3/10', pivot:'y == 7/8',
    nonorthogonal:'let Pplus = H[q](0[q]);', ten:'H[a](0[a]) @ tail', complex:'T[q](T[q](P))'
  };
  const edit=s.id==='bell'?'<= '+s.edit:s.id==='flag'?'I[s] @ '+s.edit:s.edit;
  return s.code.replace(target[s.id],edit);
}
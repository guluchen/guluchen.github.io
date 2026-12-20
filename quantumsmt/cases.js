import {gatePrograms} from "./loop-cases.js?v=n1";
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
  ...gatePrograms,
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
  }
];

// These edits change the source, never the answer. The WASM engine is
// called on the new text in exactly the same way as a manual edit.
export function variation(s) {
  if(s.target)return s.code.replace(s.target,s.replacement||s.edit);
  if (s.id === 'square') return s.code.replace(';',';\n'+s.edit);
  const target={
    triangle:'x + y <= 1', point:'y == 1', bell:'<= before', addition:'+', parity:'check Eplus <= D;',
    correction:'M1[q](X[r](B))', measurement:'check Eplus <= measured;', flag:'I[s] @ D',
    signed:'check A <= 1[q];', entangled:'1/2 * I[q,r]', rectangle:'x <= 1', phase:'p <= 3/10', pivot:'y == 7/8',
    nonorthogonal:'let Pplus = H[q](0[q]);', ten:'H[a](0[a]) @ tail', complex:'T[q](T[q](P))'
  };
  const edit=s.id==='bell'?'<= '+s.edit:s.id==='flag'?'I[s] @ '+s.edit:s.edit;
  return s.code.replace(target[s.id],edit);
}

// Numbered examples adapted from Prof. Mingsheng Ying, arXiv:2612.00595v1.
import {algorithms} from './algorithms.js?v=gb1';
const twoParameters = `{ 1/2 · I_{q,r}
+ 1/4 · (
    x · ((0_q ⊗ 0_r) − (1_q ⊗ 1_r))
  + y · (CNOT[q,r](H[q](0_q) ⊗ 0_r)
         − CNOT[q,r](H[q](1_q) ⊗ 0_r))
  ) }
skip;
{ 3/4 · I_{q,r} }`;
const paper = [
  {
    id:'square', ref:'5.2', name:'Two parameters on a square',
    question:'Can any pair in the unit square give a positive expectation?',
    code:twoParameters, sigma:'x ≥ 0 ∧ y ≥ 0 ∧ x ≤ 1 ∧ y ≤ 1',
    tip:'Restrict Σ to the triangle.', field:'sigma',
    target:"x ≤ 1 ∧ y ≤ 1", edit:"x + y ≤ 1"
  },
  {
    id:'triangle', ref:'5.2', name:'Two parameters on a triangle',
    question:'Does the constraint x + y ≤ 1 rule out all counterexamples?',
    code:twoParameters, sigma:'x ≥ 0 ∧ y ≥ 0 ∧ x + y ≤ 1',
    tip:'Relax the upper bound in Σ.', field:'sigma',
    target:"x + y ≤ 1", edit:"x + y ≤ 3/2"
  },
  {
    id:'point', ref:'5.2', name:'The witness at (1, 1)',
    question:'Can we find a witness for the assignment from Eq. (18)?',
    code:twoParameters, sigma:'x = 1 ∧ y = 1',
    tip:'Move the point in Σ to the boundary at y = 0.', field:'sigma',
    target:"y = 1", edit:"y = 0"
  },
  {
    id:'bell', ref:'3.1', name:'Bell state preparation',
    question:'Do H and CNOT prepare the Bell state Φ⁺ from |00⟩?',
    code:`{ 0_q ⊗ 0_r }

H[q];
CNOT[q,r];

{ CNOT[q,r](H[q](0_q) ⊗ 0_r) }`, sigma:'',
    tip:'Omit the CNOT from the preparation circuit.', field:'code',
    target:"CNOT[q,r];\n", edit:""
  },
  {
    id:'addition', ref:'3.1', name:'Addition across registers',
    question:'Is the sum of two local projectors bounded by the identity?',
    code:`{ 0_q + 1_r }
skip;
{ I_{q,r} }`, sigma:'',
    tip:'Take the tensor product of the local projectors.', field:'code',
    target:"+", edit:"⊗"
  },
  {
    id:'parity', ref:'4.1', name:'Bell parity',
    question:'Must the computational-basis outcomes agree for Φ⁺?',
    code:`{ CNOT[q,r](H[q](0_q) ⊗ 0_r) }
skip;
{ (0_q ⊗ 0_r) + (1_q ⊗ 1_r) }`, sigma:'',
    tip:'Reverse the inequality.', field:'code',
    target:null, edit:"{ (0_q ⊗ 0_r) + (1_q ⊗ 1_r) }\nskip;\n{ CNOT[q,r](H[q](0_q) ⊗ 0_r) }"
  },
  {
    id:'correction', ref:'4.2', name:'Measurement and correction',
    question:'After measuring q, does a conditional bit flip always reset r to zero?',
    code:`{ CNOT[q,r](H[q](0_q) ⊗ 0_r) }

if M[q] = 0 then
  skip;
else
  X[r];
fi;

{ I_q ⊗ 0_r }`, sigma:'',
    tip:'Omit the bit flip in the second branch.', field:'code',
    target:"X[r];", edit:"skip;"
  },
  {
    id:'measurement', ref:'4.3', name:'Losing coherence',
    question:'Does the initial Bell predicate lie below its image after measuring q and forgetting the result?',
    code:`{ CNOT[q,r](H[q](0_q) ⊗ 0_r) }

if M[q] = 0 then
  skip;
else
  skip;
fi;

{ CNOT[q,r](H[q](0_q) ⊗ 0_r) }`, sigma:'',
    tip:'Reverse the comparison to get a different witness.', field:'code',
    target:null, edit:"{ M_0[q](CNOT[q,r](H[q](0_q) ⊗ 0_r))\n + M_1[q](CNOT[q,r](H[q](0_q) ⊗ 0_r)) }\nskip;\n{ CNOT[q,r](H[q](0_q) ⊗ 0_r) }"
  },
  {
    id:'flag', ref:'4.4', name:'A flag and a second Bell pair',
    question:'Does even parity hold in both branches? F is a second Bell projector, with identity on all additional qubits.',
    code:`{ ((0_s ⊗ CNOT[q,r](H[q](0_q) ⊗ 0_r))
 + (1_s ⊗ CNOT[q,r](H[q](1_q) ⊗ 0_r)))
⊗ CNOT[u,v](H[u](0_u) ⊗ 0_v) }
skip;
{ (I_s ⊗ ((0_q ⊗ 0_r) + (1_q ⊗ 1_r)))
  ⊗ CNOT[u,v](H[u](0_u) ⊗ 0_v) }`, sigma:'',
    tip:'Replace even parity by the stricter Φ⁺ predicate.', field:'code',
    target:"((0_q ⊗ 0_r) + (1_q ⊗ 1_r))", edit:"CNOT[q,r](H[q](0_q) ⊗ 0_r)"
  },
  {
    id:'signed', ref:'4.5', name:'Signed normalization',
    question:'Is the signed sum bounded by the projector onto |1⟩?',
    code:`{ H[q](0_q) + H[q](1_q) − 0_q }
skip;
{ 1_q }`, sigma:'',
    tip:'Test the opposite inequality to establish equality.', field:'code',
    target:null, edit:"{ 1_q }\nskip;\n{ H[q](0_q) + H[q](1_q) − 0_q }"
  },
  {
    id:'entangled', ref:'5.1', name:'An entangled witness',
    question:'Can a quantum state have Bell overlap greater than one half?',
    code:`{ CNOT[q,r](H[q](0_q) ⊗ 0_r) }
skip;
{ 1/2 · I_{q,r} }`, sigma:'',
    tip:'Raise the threshold to one.', field:'code',
    target:"1/2 · I_{q,r}", edit:"I_{q,r}"
  }
];
// Example 4.4 permits an arbitrary disjoint predicate F. Add explicit
// identity factors to the second Bell projector to demonstrate sharing.
const flag=paper.find(s=>s.id==='flag');
Object.assign(flag,{
  n:5,min:5,max:192,sizes:[5,8,16,32,128],
  generate(n){
    if(!Number.isInteger(n)||n<this.min||n>this.max)throw RangeError('Choose n from 5 to 192.');
    const names=Array.from({length:n-5},(_,i)=>'w'+(i+6));
    const extra=names.length?' ⊗ I_{'+names.join(',')+'}':'';
    const f='CNOT[u,v](H[u](0_u) ⊗ 0_v)';
    return {code:this.code.replaceAll(f,f+extra),qubits:n};
  }
});
export const samples=[...paper,...algorithms];
export function example(s,n=s.n){
  return s.generate?{...s,...s.generate(n),n}:s;
}
// Edits are applied visibly, then sent through the same two input fields.
export function variation(s){
  const out={code:s.code,sigma:s.sigma,n:s.n};
  const field=s.field||'code';
  out[field]=s.target===null?s.edit:out[field].replace(s.target,s.edit);
  return out;
}

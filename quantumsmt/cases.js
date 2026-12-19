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
    id:'square', ref:'5.2', name:['Two parameters on a square','正方形內的兩個參數'],
    question:['Can any pair of parameters in the unit square violate A ⪯ B?', '在單位正方形內，能找到讓 A ⪯ B 不成立的參數和量子態嗎？'],
    try:['Add','加入'], edit:'assume x + y <= 1;', effect:['to restrict the search to a triangle.','把範圍縮小成三角形。'],
    code:problem52('x >= 0 && y >= 0 && x <= 1 && y <= 1')
  },
  {
    id:'triangle', ref:'5.2', name:['Two parameters on a triangle','三角形內的兩個參數'],
    question:['Does the extra constraint on x + y rule out every counterexample?', '限制 x + y 的上界能排除所有反例嗎？'],
    try:['Change the upper bound to','把上界改成'],edit:'x + y <= 3/2',effect:['and solve again.','再重新求解。'],
    code:problem52('x >= 0 && y >= 0 && x + y <= 1')
  },
  {
    id:'point',ref:'5.2',name:['The witness at (1, 1)','論文在 (1, 1) 的反例'],
    question:['Reproduce the entangled witness in Eq. (18) of the paper.','重現論文式 (18) 的糾纏態反例。'],
    try:['Keep x fixed and set','固定 x，改用'],edit:'y == 0',effect:['to test the boundary.','檢查單位圓的邊界。'],
    code:problem52('x == 1 && y == 1')
  },
  {
    id:'bell',ref:'3.1',name:['Bell state preparation','製備 Bell 態'],
    question:['Do H and CNOT prepare the Bell state Φ⁺ from |00⟩?','從 |00⟩ 出發，依序作用 H 和 CNOT 能得到 Bell 態 Φ⁺ 嗎？'],
    try:['Replace the right side with','將右側改為'],edit:'H[q](Eplus)',effect:['to omit the CNOT.','模擬漏掉 CNOT。'],
    code:`${bell}
let input = 0[q] @ 0[r];

# Backward propagation through CNOT, then H
let before = H[q](CNOT[q,r](Eplus));

check input <= before;`
  },
  {
    id:'addition',ref:'3.1',name:['Addition across registers','不同暫存器上的加法'],
    question:['Is the sum of two local projectors always bounded by the identity?','兩個局部投影相加之後，一定小於等於單位算子嗎？'],
    try:['Replace + with','把 + 改成'],edit:'@',effect:['to take a tensor product.','比較張量積。'],
    code:'check 0[q] + 1[r] <= I[q,r];'
  },
  {
    id:'parity',ref:'4.1',name:['Bell parity','Bell 態與偶同位性'],
    question:['Must the two computational-basis outcomes agree for Φ⁺?','量測 Φ⁺ 的兩個 qubit 時，計算基底的結果是否一定相同？'],
    try:['Reverse the order with','反過來檢查'],edit:'check D <= Eplus;',effect:['to test the converse.','看看同位性是否足以推出 Bell 態。'],
    code:`${bell}
${parity}

check Eplus <= D;`
  },
  {
    id:'correction',ref:'4.2',name:['Measurement and correction','量測與條件修正'],
    question:['After measuring q, does a conditional bit flip always reset r to zero?','對 Bell 態量測 q，結果為 1 時翻轉 r，能保證 r 為零嗎？'],
    try:['Replace the second branch with','將第二分支改為'],edit:'M1[q](B)',effect:['to skip the correction.','略過修正。'],
    code:`${bell}
let B = I[q] @ 0[r];
let branch0 = M0[q](B);
let branch1 = M1[q](X[r](B));

check Eplus <= branch0 + branch1;`
  },
  {
    id:'measurement',ref:'4.3',name:['Losing coherence','量測與相干性'],
    question:['Does measuring q and forgetting the result preserve the Bell predicate?','量測 q 後忽略結果，還能保留原本的 Bell 謂詞嗎？'],
    try:['Reverse the comparison with','反過來檢查'],edit:'check measured <= Eplus;',effect:['to find a different witness.','找另一個反例。'],
    code:`${bell}
let measured = M0[q](Eplus) + M1[q](Eplus);

check Eplus <= measured;`
  },
  {
    id:'flag',ref:'4.4',name:['A flag and a second Bell pair','旗標和第二對 Bell 態'],
    question:['Does parity hold in both flag branches? Here F is a second Bell projector.','兩個旗標分支都滿足偶同位性嗎？此處取第二個 Bell 投影當作共同因子 F。'],
    try:['Swap D for','將 D 換成'],edit:'Eplus',effect:['in the final check.','再檢查最後一行。'],
    code:`${bell}
${minus}
${parity}
let F = CNOT[u,v](H[u](0[u]) @ 0[v]);
let flag = (0[s] @ Eplus) + (1[s] @ Eminus);

check flag @ F <= (I[s] @ D) @ F;`
  },
  {
    id:'signed',ref:'4.5',name:['Signed normalization','帶正負號的正規化'],
    question:['Can this signed sum be bounded by the projector onto |1⟩?','這組帶正負號的和能以 |1⟩ 的投影作為上界嗎？'],
    try:['Also check','再檢查'],edit:'check 1[q] <= A;', effect:['to establish equality.','驗證兩者相等。'],
    code:`let A = H[q](0[q]) + H[q](1[q]) - 0[q];

check A <= 1[q];`
  },
  {
    id:'entangled',ref:'5.1',name:['An entangled witness','必須糾纏的見證態'],
    question:['Can a quantum state have Bell overlap greater than one half?','有沒有量子態讓 Bell 投影的期望值嚴格大於二分之一？'],
    try:['Raise the threshold to','將門檻改為'],edit:'I[q,r]',effect:['and test strict positivity.','再測試是否有正方向。'],
    code:`${bell}
let C = Eplus - 1/2 * I[q,r];

check C;`
  },
  {
    id:'phase',name:['Bell with a phase error','Bell 電路的相位錯誤'],
    question:['A Z error occurs on q after CNOT with probability p. Is the success guarantee at least 3/4?','CNOT 後以機率 p 對 q 作用 Z，還能保證製備成功率至少為 3/4 嗎？'],
    try:['Tighten the error bound to','把錯誤率上界縮至'],edit:'p <= 1/4',effect:['and solve again.','再求解一次。'],
    code:`assume p >= 0 && p <= 3/10;

${bell}
let P00 = 0[q] @ 0[r];
let ok = H[q](CNOT[q,r](Eplus));
let err = H[q](CNOT[q,r](Z[q](Eplus)));

check 3/4 * P00 <= {1-p} * ok + p * err;`
  },
  {
    id:'pivot',name:['A negative pivot','負主元消去'],
    question:['All diagonal entries are nonpositive. Can the off-diagonal terms still give a counterexample?','所有對角項皆非正，非對角項還能產生反例嗎？'],
    try:['Change the second constraint to','把第二個限制改為'],edit:'y == 3/4',effect:['and compare the pivots.','再比較消去步驟。'],
    code:problem52('x == 1/2 && y == 7/8')
  },
  {
    id:'nonorthogonal',name:['Nonorthogonal columns','不正交的兩個向量'],
    question:['How does the overlap of |0⟩ and |+⟩ enter the Gram matrix?','|0⟩ 和 |+⟩ 之間的內積如何出現在 Gram 矩陣？'],
    try:['Compare with the orthogonal case using','改用正交向量'],edit:'let Pplus = 1[q];',effect:['and inspect G.','再觀察 G。'],
    code:`let Pzero = 0[q];
let Pplus = H[q](0[q]);

check Pzero <= Pplus;`
  },
  {
    id:'ten',name:['Ten qubits, two columns','十個 qubit、兩個秩一項'],
    question:['Can two columns suffice to test an operator on a space of dimension 1,024?','能用兩個欄向量檢查 1,024 維空間中的算子嗎？'],
    try:['Replace the second predicate with','將第二個謂詞改為'],edit:'0[a] @ tail',effect:['to make the columns identical.','使兩欄完全相同。'],
    code:`let tail = 0[b] @ 0[c] @ 0[d] @ 0[e] @ 0[f]
         @ 0[g] @ 0[h] @ 0[i] @ 0[j];
let A = 0[a] @ tail;
let B = H[a](0[a]) @ tail;

check A <= B;`
  },
  {
    id:'complex',name:['Complex phases','複數相位'],
    question:['Does one S gate give an upper bound for two T gates on the plus-state predicate?','在正疊加態的投影上，作用一次 S 所得的謂詞能否作為作用兩次 T 的上界？'],
    try:['Replace the left side with','將左側改為'],edit:'T[q](P)',effect:['to see a complex witness.','觀察複數反例。'],
    code:`let P = H[q](0[q]);

check T[q](T[q](P)) <= S[q](P);`
  }
];

// These edits change the source, never the answer. The WASM engine is
// called on the new text in exactly the same way as a manual edit.
export function variation(s) {
  if (s.id === 'square') return s.code.replace(';',';\n'+s.edit);
  const target={
    triangle:'x + y <= 1', point:'y == 1', bell:'<= before', addition:'+', parity:'check Eplus <= D;',
    correction:'M1[q](X[r](B))', measurement:'check Eplus <= measured;', flag:'I[s] @ D',
    signed:'check A <= 1[q];', entangled:'1/2 * I[q,r]', phase:'p <= 3/10', pivot:'y == 7/8',
    nonorthogonal:'let Pplus = H[q](0[q]);', ten:'H[a](0[a]) @ tail', complex:'T[q](T[q](P))'
  };
  const edit=s.id==='bell'?'<= '+s.edit:s.id==='flag'?'I[s] @ '+s.edit:s.edit;
  return s.code.replace(target[s.id],edit);
}

// The generator emits only the ordinary editor language. Each backend
// receives the same expanded sequence, without a model or algorithm name.
export function quench(n,steps=3,lo='53/100',hi='54/100'){
  if(!Number.isSafeInteger(n)||n<2||!Number.isSafeInteger(steps)||steps<1)
    throw Error('Choose a grid side of at least two and a positive step count.');
  const field=(sign,den)=>[
    'for i = 1 to n*n {',
    '  R_x('+sign+'π/'+den+')[q[i]];',
    '}'
  ];
  function bonds(sign){
    const horizontal=[
      'for row = 0 to n-1 {',
      '  for col = 1 to n-1 {',
      '    CNOT[q[row*n+col],q[row*n+col+1]];',
      '    R_z('+sign+'π/4)[q[row*n+col+1]];',
      '    CNOT[q[row*n+col],q[row*n+col+1]];',
      '  }',
      '}'
    ];
    const vertical=[
      'for i = 1 to n*(n-1) {',
      '  CNOT[q[i],q[i+n]];',
      '  R_z('+sign+'π/4)[q[i+n]];',
      '  CNOT[q[i],q[i+n]];',
      '}'
    ];
    return sign?[...horizontal,...vertical]:[...vertical,...horizontal];
  }
  // Adjacent half-field steps combine to one X rotation. The inverse
  // may swap the two diagonal layers. All ZZ blocks mutually commute.
  const evolve=sign=>[
    ...field(sign,4),
    ...(steps>1?['for step = 1 to '+(steps-1)+' {',
      ...[...bonds(sign),...field(sign,2)].map(line=>'  '+line),'}']:[]),
    ...bonds(sign),...field(sign,4)
  ];
  const code=[
    '{ 0_{q[1..n*n]} ⊗ (('+lo+')^2 · 0_z − ('+hi+')^2 · 1_z) }','',
    'for i = 1 to n*n {','  M_0[q[i]];','}','',
    ...evolve('−'),'','M_0[q[(n-1)/2*n+n/2+1]];','',
    ...evolve(''),'', '{ 0_{q[1..n*n]} ⊗ (0_z − 1_z) }'
  ].join('\n');
  return {code,steps,qubits:n*n+1,sigma:'',
    tip:'Raise the lower bound to 0.54. For a large grid after three steps, this should produce a counterexample.',
    target:'('+lo+')^2 · 0_z',edit:'(54/100)^2 · 0_z'};
}

// Plain markup, shared by the syntax reference and the editor help.
export const loopGuide=`<h3>Preconditions and postconditions</h3>
<p>A quantum Hoare triple {P} U {Q} for unitary U asks whether P ⪯ U†QU. The solver searches for a positive direction of P − U†QU. UNSAT verifies the order. SAT gives a counterexample.</p>
<pre>qubits 2;
let pre = 0[1..n];
let post = 1[1..n];
check pre &lt;= Flip()(post);

def Flip() {
  for i = 1 to n { X[i]; }
}</pre>
<p><code>Flip()(post)</code> expands to <code>circuit { for i = 1 to n { X[i]; } }(post)</code>. For these two qubits the same formula is <code>X[1](X[2](post))</code>. The first pair of parentheses supplies macro arguments. The second pair encloses the postcondition. Gate macros contain only gate statements, loops and other gate macros.</p>
<p><code>0[1..n]</code> abbreviates the tensor product of the zero projectors. The same range notation applies to <code>1</code> and <code>I</code>. Both endpoints are included. <code>I[3..n]</code> is an empty identity at n = 2. <code>MCZ[1..n]</code> is the phase gate I − 2 |1<sup>n</sup>⟩⟨1<sup>n</sup>|.</p>
<p>In the main Grover example, <code>Grover(1)</code> prepares the uniform state once and performs one oracle–diffusion pair. <code>Parities()</code> XORs the odd sites into bit 1 and the even sites into bit 2. Its gates commute and are self-inverse. Applying it on both sides of CZ restores the bits while changing the sign of exactly the marked words.</p>
<h4>Probability bounds with initialization</h4>
<p>A zero initialization is an operation in the program. Write <code>Init0[1..n](U()(post))</code> to initialize all sites and then execute U. For one named qubit the QPF rule is <code>Init0[q](A) = [0&gt;0][q](A) + [1&gt;0][q](A)</code>. This is the initialization axiom in <a href="https://arxiv.org/pdf/2612.00595#page=9" target="_blank" rel="noopener">Ying’s paper, p. 9</a>. The range applies this rule once per site.</p>
<p>After initialization, the weakest precondition is sI where s is the success probability on the zero word. Use <code>let pre = 3/4 * I[1..n];</code> to require at least 75%. The single branch <code>M0[1..n](A)</code> instead gives P₀ A P₀ with P₀ = |0<sup>n</sup>⟩⟨0<sup>n</sup>|.</p>
<p>The scalable unitary check supports a multiple of the zero-word projector or the identity against a weighted basis test pulled back through the entered gates. The initialized check supports multiples of I and a success or failure test. Other QPF exercises can use arbitrary small input predicates. Range notation, gate macros and the <code>Init0</code> abbreviation are extensions of this demo.</p>
<h3>Other subroutine examples</h3>
<p>Write a call and its definition in the same QPF. The example below prepares a GHZ state and checks for even parity. Use the row above the editor to jump within the source. Copy, save and share include the definitions.</p>
<pre>qubits 6;
let hit = GHZ();
check Input &lt;= hit;

def GHZ() {
  H[1];
  for i = 1 to n-1 {
    Pair(i, i+1);
  }
  return Even(All);
}

def Pair(a, b) {
  CNOT[a,b];
}</pre>
<p><strong>Prepared-input shorthand.</strong> A call used without an explicit predicate ends with one readout, such as <code>return Even(All);</code>. Its circuit starts at the all-zero state. A check uses one circuit effect and can combine it with <code>Input</code>.</p>
<p><strong>Gate procedures.</strong> A call such as <code>Pair(i, i+1);</code> acts on the current register. It has no return statement and does not reset the state. Parameter names are local. The caller must pass any loop indices that the helper needs.</p>
<p>Put <code>qubits</code> first. Definitions may come before or after the main check. Use integers, bit patterns, symbols or index expressions as arguments. The register length <code>n</code> is implicit. Every subroutine needs a definition in the editor. Even Grover and QFT are ordinary local names. Deleting a used definition raises an error. Recursive calls are unsupported. Use a finite loop for repetition.</p>
<h3>Loops and readouts</h3>
<p>Start with the all-zero register. A <code>circuit</code> executes its gates from top to bottom. Its returned event gives a probability times <code>Input</code>. This forward notation is an extension of the demo.</p>
<pre>qubits 100000;
let hit = circuit {
  for i = 1 to n { X[i]; }
  return AllOnes;
};
check Input &lt;= hit;</pre>
<p><strong>Repeat a block.</strong> <code>for 1 to 100000 { X[1]; }</code> flips the same qubit an even number of times. The final value of qubit 1 is zero.</p>
<pre>qubits 2;
let hit = circuit {
  for 1 to 100000 {
    H[1];
    CNOT[1,2];
  }
  return Zero;
};
check Input &lt;= hit;</pre>
<p>For a repeated block of elementary gates touching at most three sites, the solver can raise its local matrix to an integer power by repeated squaring. This uses exact arithmetic with a 1,024-bit coefficient budget.</p>
<p><strong>Visit each site.</strong> <code>for i = 1 to n { X[i]; }</code> flips every qubit once. Here <code>n</code> is the declared length. Qubit 1 is the most significant bit. Both endpoints are inclusive. A circuit block can also run on one qubit.</p>
<p><strong>Reverse, stride and nest.</strong> Use <code>for j = n downto 2 { CNOT[j-1,j]; }</code> or <code>for j = 1 to n step 2 { Z[j]; }</code>. A step is positive. Empty ranges do nothing. Indices support addition, subtraction, floor division and remainder by positive integer literals. Each nested index has its own scope.</p>
<h4>Gates and readouts</h4>
<p>Use <code>H X Y Z S T</code> on one site, <code>CNOT CZ SWAP</code> on two, and <code>MCZ[1..n]</code> for the all-ones phase. Write <code>Rz[i](3*pi/2)</code> for multiples of π/2. Global phase does not affect the check. Unless a phase is proven inactive on the current support, the exact gate executor accepts <code>CP[i,j](pi/2)</code>, π, π/4 and their negatives.</p>
<p>In the prepared-input shorthand, end with <code>return</code> and one event. <code>Zero</code> and <code>AllOnes</code> match a single word. <code>Nonzero</code> excludes zero. <code>Word(101)</code> repeats the bits up to length n. <code>Bit(2,1)</code> reads site 2. <code>LowZero(3)</code> requires zeros after the first three sites.</p>
<p><code>Even(All)</code> and <code>Even(OddSites)</code> test even parity. <code>SplitParity</code> requires odd parity on both the odd and even sites.</p>
<h4>Symbolic Grover rounds</h4>
<pre>assume k &gt;= 3/4 * sqrtN &amp;&amp; k &lt;= 4/5 * sqrtN;</pre>
<p>In the Unique Grover example, <code>Grover(k)</code> passes an integer count to <code>for 1 to rounds</code>. The solver restricts it using the assumptions. Here <code>sqrtN</code> means 2<sup>n/2</sup>. Editing the body can invalidate the rotation argument. For a different circuit, use a numeric count and remove the k and sqrtN assumptions.</p>
<h4>Specialized scores</h4>
<p><code>Ry[i](a,b)</code> acts by the real rotation with rows (a, −b) and (b, a). Each pair satisfies a² + b² = 1. <code>Energy</code> reports the energy per site for −∑(ZᵢZᵢ₊₁ + Xᵢ) on a periodic chain of at least two sites. In HHL, r, h, l and flag are clean work bits. <code>CRy[h,l,flag](10,1/2)</code> puts amplitude 1/2 on the flag when the phase bits equal 10. <code>Success</code> gives the flag probability and <code>Fidelity</code> gives the conditional overlap with the target whose amplitudes have ratio 2 to 1 on even and odd words.</p>
<h4>What can scale</h4>
<p>Repeated single-site Clifford gates use periodic product rules. A left-to-right sweep on adjacent sites can use a two-state carry and a synchronized readout. For larger circuits, a reduction must follow from the gate actions and the readout. The solver can discard controlled phases on zero support and can check pairs of reflections in a two-dimensional subspace. The trace identifies the selected method.</p>
<p>Other edits can run as individual gates, up to 2,048 after period reduction, 64 qubits with shared trees or 16 with exact matrix amplitudes, subject to time and memory. Symbolic iteration counts and specialized scores require their supported circuit structure. An unsupported edit gives a diagnostic.</p>`;

export const loopSources=['loops','loop-syntax','loop-procedures','loop-predicate','loop-display','order','loop-reflection','loop-parity','loop-packed','loop-readout','loop-product','loop-power','loop-walk','loop-expand','forward','rotation','program','parser'];
export const loopSourceLinks='<h4>Rust implementation</h4><p class="loop-sources">'+loopSources.map(name=>'<a href="./'+name+'.rs.txt?v=qpf1" target="_blank" rel="noopener">'+name+'.rs ↗</a>').join(' ')+'</p>';
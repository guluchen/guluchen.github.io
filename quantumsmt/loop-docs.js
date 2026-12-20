// Documentation only. Gate definitions, assumptions and checks are in the editor.
export const loopGuide = `
<h3>Indexed QPF and subroutines</h3>
<p>The indexed notation expands a finite circuit before applying Ying’s QSMT procedure. Define the precondition and postcondition in the same editor as the gates.</p>
<p>Choose an algorithm, edit <strong>Qubits <i>n</i></strong> and press Enter or select <strong>Run solver</strong>. This updates only the integer after <code>qubits</code>. You can also change that number in the editor. A run checks one concrete register size. The exact QFT example supports up to three qubits because the next rotation needs π/8.</p>
<pre>qubits 2;
let pre = 0[1..n];
let post = 0[1..n] + 1[1..n];
check pre &lt;= Bell()(post);

def Bell() {
  H[1];
  CNOT[1,2];
}</pre>
<p><code>Bell()(post)</code> is the weakest precondition U† post U. The circuit applies H and then CNOT. The solver starts at each term of the postcondition, applies CNOT† and then H†, and checks the resulting inequality. The example verifies even parity for the prepared state. It leaves the relative phase unspecified.</p>
<h4>What the syntax means</h4>
<ul>
<li><code>qubits n;</code> takes a positive integer in place of n. Indices start at 1. Write <code>0[1..n]</code> for the all-zero projector, <code>1[i]</code> for the one projector and <code>I[1..n]</code> for the identity. Use disjoint ranges with <code>@</code>.</li>
<li><code>def Layer(k) { for i = 1 to k { H[i]; } }</code> defines a gate macro. Call it as <code>Layer(n)(post)</code> or write <code>Layer(n);</code> inside another procedure. The macro has no return value. Definitions can follow the check.</li>
<li><code>for 1 to 10 { X[1]; }</code> repeats ten times. <code>for i = n downto 1 { Z[i]; }</code> visits the register in reverse. Bounds are inclusive integers. Real parameters occur in weights and assumptions. The loop count must be concrete.</li>
<li><code>circuit { X[1]; H[1]; }(post)</code> is the expanded form. Each adjoint gate acts on each affected term. A loop is traversed one iteration at a time. No algorithm name selects an implementation.</li>
<li>Use H, X, Y, Z, S, T, CNOT, CZ, SWAP, <code>MCZ[1..n]</code>, <code>Rz[i](pi/2)</code> and <code>CP[i,j](pi/4)</code>. MCZ flips the sign of the all-ones word and counts as one multi-qubit gate. Rz(θ) uses diagonal entries exp(−iθ/2) and exp(iθ/2), with θ an integer multiple of π/2. CP supports signed π, π/2 and π/4 with denominators 1, 2 and 4.</li>
<li><code>M0[i](P)</code> and <code>M1[i](P)</code> project onto the specified branch. <code>Init0[i](P)</code> sums the two transfer terms for resetting qubit i. For projector P₀ on the zero input, <code>M0[1..n](P)</code> gives P₀PP₀. The initial state is never implicit.</li>
</ul>
<h4>How the two backends agree</h4>
<p>Both backends distribute gates over additive terms. Each term keeps a vector vᵢ and a weight λᵢ. A gate changes vᵢ to U†vᵢ. In an indexed circuit the SWTA stores the vector as a coherent sum of product trees. The weight automaton stores one signed coefficient per term. Matrix stores every computational-basis coordinate of each vector.</p>
<p>After each gate or transfer the SWTA canonicalizes affected rules and combines identical paths inside a vector. Local invertible gates can update a rule in place. The reduction preserves amplitudes, including phases. A column of J stays a single column when its path count changes.</p>
<p>Both backends form G = J†J and T = GDG, then use TracePos with Z3. The final matrices are explicit in the number of terms. Many independent terms or many product paths can make a circuit expensive even when it has few qubits.</p>
<h4>SWTA size after each gate</h4>
<p>Open <strong>SWTA size after each gate</strong> from Result or Solver trace. Use Step to select an action, or the path change arrows to find a split or a merge. A transfer is shown separately and has no gate number. The plot shows the maximum number of stored binary rules per interval. The table and CSV give the exact values at each step.</p>
<p>Each vector is stored as a sum of product paths. Each path stores one binary rule per qubit. For example, four paths on a million qubits use four million one-byte rule positions. H on one qubit updates just four positions. A split can copy an entire path. <strong>This vector</strong> counts the vector being updated in each row. <strong>All vectors so far</strong> adds the ones already built.</p>
<p>Each gate is executed before its size is recorded. The Rust worker packs sequences of observations with matching fields and constant increments. The solve time includes recording. Opening the table and exporting CSV are separate. An irregular trace that exceeds one window can be inspected by replaying the same program in a separate worker.</p>
<h4>Checking times</h4>
<p>Open <strong>Compare sizes</strong> to benchmark the same program. Each row changes only the <code>qubits</code> declaration. Select Run all to start the comparison. Each measured time covers one solve and result conversion in a browser worker. Module loading is excluded. Each backend reports its own verdict. Memory marks a skipped dense allocation. A limit or timeout does not establish a verdict.</p>`;

const files=[
 ['parser','QPF parser'],['loop-procedures','Macro expansion'],['loop-syntax','Gates and loops'],
 ['loop-predicate','Additive normal form'],['loop-stream','Reverse traversal'],['loop-history','Gate sizes'],['loop-columns','SWTA rules and reduction'],
 ['loop-dense','Matrix gate operations'],['product','Two-tape product'],['automata','SWTA level'],['loop-solve','J, D and G'],['tree','Weight automaton and GDG'],
 ['qsmt','PosDir, TracePos and Lift'],['simplify','Z3 simplification'],['browser','WebAssembly entry points']
];
export const loopSourceLinks=`<h4>Rust sources in this build</h4><p class="loop-sources">${files.map(([file,label])=>
  '<a href="./'+file+'.rs.txt?v=gt1" target="_blank" rel="noopener">'+label+'</a>').join('')}</p>`;

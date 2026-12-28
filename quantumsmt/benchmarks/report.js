// Native measurements only. The live WebAssembly panel has a separate lifecycle.
export const families = {
  paper: "Paper examples", qaoa: "QAOA mirror", symmetry: "QAOA parity",
  qasm: "QASMBench", addition: "Cuccaro adder", pairs: "Bell pairs",
  feedback: "Measurement & correction", tensor: "Tensor products",
  star: "Quantum Max Cut", clifford: "Clifford algebra", endpoints: "Parameter bounds"
};
export const modes = {
  verify: "SWTA / WFA", demo: "Demo (SWTA)", explicit: "Explicit",
  library: "Library", epsilon: "Minimum ε"
};
const groups = {main: "Main suite", sensitivity: "Encoding changes", boundary: "Near the deadline"};
const phases = {parse: "Parse QPF", init: "Initialize stream", gates: "Apply gates", anf: "Build ANF",
  gdg: "Compute GDG", decision: "Find a positive direction", epsilon: "Minimize ε",
  frontend: "Presentation path", finish: "Finish & preview"};
const paper = {
  "3-1-addition":"3.1 · Addition", "4-1-plus":"4.1 · Plus", "4-1-minus":"4.1 · Minus",
  "4-2-correction":"4.2 · Correction", "4-3-after-before":"4.3 · After vs. before",
  "4-3-before-after":"4.3 · Before vs. after", "4-4-flag":"4.4 · Flag",
  "4-5-upper":"4.5 · Upper bound", "4-5-lower":"4.5 · Lower bound",
  "5-1-half":"5.1 · Half", "5-1-one":"5.1 · One", "5-2-square":"5.2 · Square",
  "5-2-triangle":"5.2 · Triangle", "5-2-rectangle":"5.2 · Rectangle",
  "5-2-pivot":"5.2 · Pivot", "5-2-point":"5.2 · Point", bell:"Bell state preparation"
};
export const esc = x => String(x).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
export const icon = name => '<svg aria-hidden="true"><use href="#'+name+'"/></svg>';
export const fmt = v => v == null ? "—" : typeof v === "number" ? v.toLocaleString("en-US",{maximumFractionDigits:4}) : esc(v);
export const ms = t => t == null ? "—" : t >= 1000 ? +(t/1000).toFixed(2)+" s" :
  t > 0 && t < .001 ? "<0.001 ms" : +t.toFixed(t<1 ? 3 : t<100 ? 2 : 1)+" ms";
export const chip = value => '<span class="badge '+esc(value)+'">'+esc(value)+'</span>';
export const outcome = r => r.status==="MINIMUM" ? "ε = "+esc(r.epsilon) : chip(r.status);
export const title = r => r.family==="paper" ? paper[r.variant] : families[r.family];
const words = (n, noun) => fmt(n)+" "+noun+(n===1?"":"s");
const known = x => x !== undefined && x !== null;
function context(r) {
  const fault = r.variant.includes("fault");
  const low = r.variant.includes("low");
  const name = r.variant;
  if (r.family==="paper") return name==="bell" ?
    "Does a Hadamard followed by a CNOT prepare the Bell state from |00⟩? A counterexample would violate the verification condition." :
    "A regression check adapted from Prof. Mingsheng Ying’s examples. Inspect the input for the predicate C and any real constraints Σ.";
  if (r.family==="qasm") {
    const subject = name.includes("readout") ? "the selected output wires only" :
      name.includes("syndrome") ? "all eight syndrome bits" :
      name.includes("decode") ? "the state after a GHZ decoder" : "the complete output word";
    return "Check "+subject+" for the specified input of "+esc(r.qasm)+". "+
      (fault ? "This variant injects a single fault." : "The expected result follows from an independent calculation.")+
      ' <a href="./QASMBench-LICENSE.txt">License</a>';
  }
  if (r.family==="addition") {
    const order = name.includes("zip") ? "The two operands are interleaved." :
      name.includes("rev") ? "The interleaved wire order is reversed." :
      name.includes("group") ? "Zero-padded names keep the operands grouped." : "";
    const direction = name.startsWith("lower") ? "lower" : "upper";
    return "Check the "+direction+" inequality for addition of two "+r.size+"-bit operands. "+
      (fault ? "An X gate flips the output carry. " : "")+order;
  }
  if (r.family==="qaoa"||r.family==="symmetry") {
    const circuit = "The "+(name.includes("p2")?"two":"one")+"-layer circuit uses "+
      (name.startsWith("cycle")?"a cycle. ":"a cycle with an extra matching. ");
    const target = r.family==="qaoa" ? "Check that the circuit followed by its inverse returns the input to zero." :
      "Check that the circuit preserves the entire positive eigenspace of global X parity.";
    return circuit+target+(fault?" A single Z reverses parity.":"")+
      (name.includes("numeric")?" Padded wire names preserve numeric order.":name.includes("general")?" Wire names are sorted lexicographically.":"");
  }
  if (r.family==="pairs") return "Arrange "+words(r.size,"Bell pair")+" "+(name==="split"?"across the middle cut":"on adjacent wires")+". Each layout represents a unit vector with a positive direction.";
  if (r.family==="feedback") return "Apply measurement and correction independently to "+words(r.size,"Bell pair")+". "+(fault?"The final pair has swapped correction branches.":"The correction should accept the whole input.");
  if (r.family==="tensor") return "Every factor has eigenvalues 1 and 1/6. "+
    (name.includes("rotated")?"The identity uses a rotated basis. ":name.includes("overlap")?"The left side uses overlapping rank-one terms. ":"Both sides are diagonal. ")+
    "Check the bound "+(low?"63/64.":"1.");
  if (r.family==="star") return "Sum the singlet projectors over the edges of a star. Its maximum eigenvalue is n/2. "+
    (low?"The proposed bound is smaller by 1/64.":"The proposed bound is tight.");
  if (r.family==="clifford") return "Check a weighted sum of "+(r.n+1)+" anticommuting Pauli strings. The coefficient vector lies in a ball of radius "+(name==="wide"?"65/64.":"1.");
  return "Check "+words(r.size,"real parameter")+" on orthogonal basis vectors. "+
    (name==="relaxed"?"The last parameter can reach 65/64.":name==="open"?"The domain excludes the endpoints.":"The domain includes the endpoints.");
}
function tabulate(head, rows, css="trial-table") {
  return '<table class="'+css+'"><thead><tr>'+head.map(v=>'<th scope="col">'+v+'</th>').join("")+
    '</tr></thead><tbody>'+rows.map(({cells,active})=>'<tr'+(active?' class="active"':'')+'>'+cells.map(v=>'<td>'+v+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
}
function trials(r) {
  return tabulate(["Trial","Outcome","Wall time","Peak RSS"],r.runs.map(([n,s,t,m])=>({
    cells:[n,chip(s),ms(t/1000),+(m/1024).toFixed(2)+" MiB"]
  })));
}
function diagnostic(r) {
  if (!r) return "";
  const solved = known(r.wall_ms);
  return '<div class="rerun"><b>Separate diagnostic · '+r.timeout_s+' s · '+(r.as_mib/1024)+' GiB</b><p>'+
    words(r.attempts,"trial")+" · "+outcome(r)+(solved?" · "+ms(r.wall_ms)+(r.attempts>1?" median":""):
    known(r.stop_ms)?" · Stopped after "+ms(r.stop_ms):"")+'</p>'+
    (r.message?'<p>'+esc(r.message)+'</p>':"")+'</div>';
}
function counters(r) {
  const pairs = [
    ["columns","Formal columns"],["gramPairs","Gram product pairs"],["gdgPairs","GDG product pairs"],
    ["states","Decision states"],["pivots","Schur pivots"],["blocked","Blocked regions"],
    ["readsThroughGdg","Entry reads through GDG"],["decisionReads","Entry reads in search"],
    ["validationReads","Entry reads in validation"]
  ].filter(([key])=>known(r[key]));
  const nodes = ["J","D","G","GD","T"].filter(k=>known(r[k]));
  const peaks = [["shared","Shared nodes","arcs"],["product","Product paths","local rules"],["parity","Parity labels","tested sites"]]
    .filter(([key])=>known(r[key+"_peak"]));
  if (!nodes.length && !pairs.length && !peaks.length) return "";
  return '<details><summary>Automata and reduction</summary><div class="fold">'+
    (nodes.length ? '<p class="hint">Reachable shared nodes · G = J†J · T = GDG</p><dl class="values">'+
    nodes.map(k=>'<div><dt>'+k+'</dt><dd>'+fmt(r[k])+'</dd></div>').join("")+'</dl>':"")+
    '<ul class="metrics">'+pairs.map(([key,label])=>'<li>'+label+'<b>'+fmt(r[key])+'</b></li>').join("")+'</ul>'+
    (peaks.length ? '<h4>Gate traversal peaks</h4>'+peaks.map(([key,label,other])=>'<p class="help">'+label+
      ' peaked at <b>'+fmt(r[key+"_peak"])+'</b> at step '+fmt(r[key+"_at"])+'. The independent peak for '+other+
      ' was '+fmt(r[key+"_secondary"])+'.</p>').join("")+
      '<p class="help">Step 0 is the initial postcondition. For interrupted runs, counts cover the last reported prefix.</p>':"")+'</div></details>';
}
function stages(r) {
  const found = Object.entries(phases).filter(([k])=>known(r[k+"_ms"]));
  if (!found.length && !known(r.gates) && !known(r.solver_ms)) return "";
  const max = Math.max(.0001,...found.map(([k])=>r[k+"_ms"]));
  const desc = known(r.gates) ? '<p class="help">Reported gate progress · '+fmt(r.gates_done??r.progress_min)+' / '+fmt(r.gates)+
    (r.gates_done==null?' (minimum across trials)':'')+(r.gate_failure?' · Stopped on '+esc(r.gate_failure):"")+'</p>' : "";
  return '<details><summary>Solver stages</summary><div class="fold">'+
    (known(r.solver_ms)?'<p>Median solver time · <b>'+ms(r.solver_ms)+'</b></p>':"")+
    '<ol class="stages">'+found.map(([k,label])=>'<li><span>'+label+'</span><span aria-hidden="true"><i style="width:'+
      (r[k+"_ms"]/max*100)+'%"></i></span><b>'+ms(r[k+"_ms"])+'</b></li>').join("")+'</ol>'+desc+
    '<p class="help">Stage medians exclude startup and shutdown. A missing stage has no complete timing. The sign search includes Z3 calls and witness checks.</p></div></details>';
}

export function report(r, related, extra) {
  const verdict = r.status==="SAT"?"A positive expectation violates the claimed order.":
    r.status==="UNSAT"?"The order holds over the specified domain.":
    r.status==="MINIMUM"?"The least uniform additive error was found.":"";
  const wanted = r.mode==="epsilon"?"ε = "+esc(r.expected_epsilon):r.expected;
  const facts = [words(r.n,"qubit"),known(r.gates)?words(r.gates,"gate"):"QPF",
    known(r.observed)?words(r.observed,"observed wire"):null,
    known(r.source_ops)?words(r.source_ops,"source operation"):null];
  const reason = r.status==="TIMEOUT"?"All three trials reached the 10 s deadline." : r.message;
  const detail = '<div class="lead-case"><p class="case-tag">'+groups[r.group]+'</p>'+
    '<div class="case-title"><h3>'+esc(title(r))+'</h3><button id="copy" class="btn small">'+icon("link")+'Copy link</button></div>'+
    '<code class="case-id">'+esc(r.id)+'</code><p class="description">'+context(r)+'</p>'+
    '<div class="case-stats">'+facts.filter(Boolean).map(f=>'<span>'+f+'</span>').join("")+'</div></div>';
  const live = '<section class="live"><h4>Run in browser</h4><p class="help">Check the order locally with WebAssembly. The 10 s clock starts after loading. Your run stays separate from the recorded results.</p>'+
    '<div class="select-run"><select aria-label="Browser backend" id="backend"><option value="swta">SWTA / WFA</option><option value="explicit"'+
    (r.mode==="explicit"?" selected":"")+'>Explicit</option></select><button class="btn primary" id="replay">'+icon("run")+'Run case</button></div>'+
    '<p id="live-status" role="status"></p><div class="actions"><button class="btn small" id="get-json">'+icon("download")+
    'Input JSON</button><button id="view-source" class="btn small" aria-expanded="false" aria-controls="source">View input</button></div>'+
    '<div id="source" class="source" hidden></div></section>';
  const native = '<section><h4>Native Rust · '+modes[r.mode]+'</h4>'+
    '<dl class="outcome"><div><dt>Outcome</dt><dd>'+outcome(r)+'</dd></div>'+
    '<div><dt>Median wall</dt><dd>'+ms(r.wall_ms)+'</dd></div>'+
    '<div><dt>Peak RSS</dt><dd>'+fmt(r.max_rss_mib)+' MiB</dd></div></dl>'+
    '<p>Expected <b>'+wanted+'</b> · '+r.solved+' / '+r.attempts+' trials solved</p>'+
    (verdict?'<p class="help">'+verdict+'</p>':'<div class="reason">'+esc(reason||r.breakdown)+
      (known(r.stop_ms)?' Median time to the guard was '+ms(r.stop_ms)+'.':'')+
      (phases[r.phase]?' Last stage · '+phases[r.phase]+'.':'')+'</div>')+
    diagnostic(extra)+trials(r)+'</section>';
  const other = related.length>1?'<section><h4>Same input across native modes</h4>'+
    tabulate(["Mode","Median","Outcome"],related.map(x=>({active:r===x,cells:[
      x===r?'<b>'+modes[x.mode]+'</b>':'<button data-mode="'+x.mode+'">'+modes[x.mode]+'</button>',ms(x.wall_ms),outcome(x)]})), "controls-table")+
    '<p class="hint">The demo and Explicit modes include presentation work. Minimum ε solves a separate optimization problem.</p></section>':"";
  return detail+live+native+stages(r)+counters(r)+other+'<a class="inline-back" href="#cases">Back to cases ↑</a>';
}

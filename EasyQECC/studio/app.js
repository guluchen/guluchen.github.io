import { workerTask } from "../worker-task.js?v=20261223-placement1";
import { setupNoiseForm, formNoise, updateNoiseForm, restoreNoise, resetCustom } from "./noise-form.js?v=timing1";
import { kinds, title, codeLabel, methods, candidates, graphInfo, noResult } from "./pcm.js?v=sharing1";
import { makePlan, protocols, verifyAlignment } from "./planner.js?v=align1";
import { acceptDistance } from "./analysis.js?v=timing1";
import { $, all, el, icon, icons, routeIcon, show, enableGroup, download, saveJSON, basename, pill, options, number } from "./ui.js";
import { network } from "./graph.js?v=range1";
import { summary, matrix, references, circuitView, showAnalysis } from "./views.js?v=align1";
import { importPlacement } from "./project.js?v=sharing1";
import { sizeRange, rangeProblem, searchSizes, attemptLabels, bridgeExample, solverAttempt, searchDefaults } from "./size-search.js?v=sharing1";

const site=document.documentElement.dataset, catalogue=site.catalog==="true";
const solveURL=new URL("../"+site.worker+"?v=sharing1",import.meta.url);
const analysisURL=new URL("./analysis-worker.js?v=align1",import.meta.url);
const forms=["","synthesis","extraction","analysis"];
const titles=["","PCM & placement","Syndrome extraction","Analysis"];
const descriptions=["","Design a parity-check matrix for a hardware graph or place an existing code.",
  "Plan the measurement circuit with data and syndrome sites fixed.",
  "Compare decoders and noise models on the same extraction circuit."];
const automatic="qecchallenge:auto";
const builtins=[
  ["surface-9-1-3","Rotated surface [[9,1,3]]",3],["steane-7-1-3","Steane [[7,1,3]]",3],
  ["five-qubit","Five-qubit [[5,1,3]]",3],["shor-9-1-3","Shor [[9,1,3]]",3],
  ["color-7-1-3","Triangular color [[7,1,3]]",3],
  ["css-13-1-3","CSS [[13,1,3]]",3],["css-15-7-3","CSS [[15,7,3]]",3],["css-18-1-3","CSS [[18,1,3]]",3],
];
const info={
  direct:"Each check uses one ancilla next to all its data qubits.",
  bridge:"Allow a connected group of ancillas to reach more data. Direct checks are allowed.",
  tangled:"Allow a pair sharing two data qubits on a four-cycle. Direct checks are allowed.",
  mixed:"Choose Direct, Bridge or Tangled independently for each check.",
};
const $n=id => $(id).valueAsNumber;
const mobile=()=>matchMedia("(max-width: 800px)").matches;
let graphs, hardware, graphName, step=1, busy=null, lastResult, lastRequest, lastSweep;
let list=[], index=0, check=null, siteIndex=null, plan=null, imported=false;
let probes=null, report=null, history=[], distances={}, files=null;
const memoryPlan=()=>({...plan,probes});
const candidate=()=>list[index];
const synthesizing=()=>$("synthesis").elements.task.value==="synth";
const increasing=()=>synthesizing() && !$("fixedSize").checked;
const selectedMethod=()=>$("synthesis").elements.method.value;
const plot=network(focusSite);
const timeline=circuitView();

function notice(text,warning=true) {
  $("notice").textContent=text;
  $("notice").classList.toggle("ok",!warning);
  show("notice",!!text);
}
function error(e) {
  notice(e?.message || String(e));
  $("notice").scrollIntoView({block:"nearest"});
}
function clearAnalysis() {
  probes=null; report=null; history=[]; distances={}; files=null;
}
function clearPlan() { plan=null; clearAnalysis(); }
function clearCode() {
  list=[]; index=0; imported=false; lastResult=lastRequest=lastSweep=null;
  $("sizeHistory").open=false;
  check=siteIndex=null;
  clearPlan();
}
function focusSite(v) {
  siteIndex=siteIndex===v ? null : v;
  check=null; renderGraph();
}
function focusCheck(row) {
  check=row; siteIndex=null; renderGraph();
  if (row!=null) $("board").scrollIntoView({block:"nearest"});
}
function graphLabel() { return graphName || "Custom graph"; }
function renderGraph() {
  const p=candidate()?.p;
  if (hardware && step!==3) {
    plot({p,hw:hardware,graphName:graphLabel(),check,site:siteIndex,
      flags:step===2 && plan?.audit?.flagSites});
    if (p) matrix(p,hardware,check,focusCheck);
  }
}
function protocolsForPoint() {
  const entries=protocols(candidate());
  options("protocol", entries.map(p => [p.id,p.name,p.disabled]),entries[0].id);
  setStrategy();
}
function setStrategy() {
  const entries=protocols(candidate()), current=entries.find(p => p.id===$("protocol").value);
  $("protocolInfo").textContent=current.description;
  $("protocolInfo").title="";
  for (const {kind,rows,passes} of current.checkGroups ?? []) {
    const first=rows[0]+1, last=rows.at(-1)+1;
    const checks=first===last ? "S"+first : last-first+1===rows.length ? "S"+first+"–S"+last :
      rows.length<=5 ? rows.map(i=>"S"+(i+1)).join(", ") : rows.length+" checks";
    const readings=passes===1 ? "1 reading" : passes+" readings";
    $("protocolInfo").append(el("div","",el("strong","",title(kind))," · "+checks+" · "+readings+
      (current.id==="geher" ? "" : " per round")));
  }
  for (const blocked of entries.filter(p=>p.disabled)) {
    $("protocolInfo").append(el("span","reason",blocked.name+" · "+blocked.disabled));
  }
  options("strategy",current.options,current.options[0][0]);
  references(current.sources);
  scheduleHelp();
}
function scheduleHelp() {
  $("strategyInfo").textContent=({
    joint:"Optimize the three rounds together using the default gate costs. Analysis keeps this order fixed.",
    repeat:"Use the same optimized order in each of the three rounds.",
    serial:"Finish one check before starting the next, in PCM order.",
    adaptive:"Score one adaptive cycle using an ideal input and final recovery. This has a different boundary from the three-round memory experiment.",
    parallel:"Compile the selected contacts into layers. Disjoint gates can run together.",
  })[$("strategy").value];
}

function renderControls() {
  const running=!!busy, canContinue=step===1 ? !!candidate() : step===2 && !!plan;
  for(const i of [1,2,3]) $("input"+i).disabled=running || !hardware;
  for(const selector of ["#steps button"]) for(const btn of all(selector)) {
    const s=Number(btn.dataset.step);
    const complete=s===1 ? !!candidate() : s===2 ? !!plan : !!report;
    btn.disabled=running || (s===2 && !candidate()) || (s===3 && !plan);
    if(s===step) btn.setAttribute("aria-current","step"); else btn.removeAttribute("aria-current");
    btn.classList.toggle("complete",complete && s!==step);
    btn.querySelector(".number").replaceChildren(complete && s!==step ? icon("check") : String(s));
  }
  $("save").disabled=running || !candidate();
  $("saveGraph").disabled=!hardware;
  $("load").disabled=running || !graphs;
  $("bridgeDemo").disabled=running || !hardware;
  show("bridgeDemo",step===1 && !imported && synthesizing() && !candidate());
  $("run").setAttribute("form",forms[step]);
  $("run").type=imported && step===1 ? "button" : "submit";
  $("run").disabled=running || !hardware;
  $("run").classList.toggle("secondary-action",!!canContinue);
  $("runLabel").textContent=imported && step===1 ? "New search" : canContinue ? "Run again" : step===1 ?
    (synthesizing() ? "Synthesize PCM" : "Place PCM") : step===2 ? "Plan circuit" : "Estimate LER";
  $("run").querySelector("svg").replaceWith(icon(canContinue ? "reset" : "play"));
  $("nextLabel").textContent=step===1 ? "Extraction" : "Analysis";
  show("run",!running);
  show("next",canContinue && !running);
  show("cancel",running);
  $("main").setAttribute("aria-busy",running);
  for(const id of ["stimA","stimB","saveJob","distanceInput"]) $(id).disabled=running;
  for(const b of all("#history button, #result select")) b.disabled=running;
  if (!running) $("runStatus").textContent="";
}

function render() {
  const c=candidate(), p=c?.p;
  document.title="EasyQECC · "+titles[step];
  $("title").textContent=titles[step];
  $("intro").textContent=descriptions[step];
  $("main").dataset.step=step;
  for(const i of [1,2,3]) show(forms[i],step===i && !(i===1 && imported));
  show("loaded",step===1 && imported);
  if(step===1 && imported) {
    $("loadedName").textContent=graphLabel();
    $("loadedCode").textContent=codeLabel(p)+" · "+p.pcm.length+" checks";
  }
  show("context",step>1);
  if(step>1) $("context").replaceChildren(icon("chip"),el("span","",graphLabel()),pill(codeLabel(p),"accent"));
  show("result",step===1 && p);
  show("sizeHistory",step===1 && lastSweep);
  sizeHint();
  show("graphPanel",step!==3);
  show("matrixPanel",step!==3 && p);
  show("timeline",step===2 && plan);
  show("lerPanel",step===3);
  show("distancePanel",step===3 && plan.id!=="flag-bridge");
  show("history",false);
  $("graphPanel").classList.toggle("compact",!!p);
  if(step===1 && p) summary(list,index,lastResult,selectPoint);
  if(step===2) {
    $("frozen").replaceChildren(icon("lock"),el("div","",el("strong","",title(c.pcmMethod)+" · Placement locked"),
      el("small","",p.n+" data · "+p.pcm.length+" checks · "+p.total_sites+" sites")));
    $("routeSummary").replaceChildren(...kinds(p).map(k => pill(p.routes.filter(r=>r.kind===k).length+" "+title(k))));
    if(plan) timeline(plan,c,hardware);
  }
  if(step===3) showAnalysis(memoryPlan(),report,history,distances,restore);
  else renderGraph();
  renderControls();
}

function go(s) {
  if(busy || s===step || s>1 && !candidate() || s>2 && !plan) return;
  function enter() {
    step=s; notice(""); check=siteIndex=null; render();
    $("title").focus({preventScroll:true}); scrollTo(0,0);
  }
  // A readout limitation must never prevent saving a valid circuit.
  if(s===3 && plan.id!=="flag-bridge" && !probes) {
    return job("Choosing complementary readouts",async signal=>{
      const next=await workerTask(analysisURL,{type:"readout",p:candidate().p},
        {label:"Readout planner",signal,budget:60000});
      signal.throwIfAborted();
      probes=next;
      enter();
    });
  }
  enter();
}
function selectPoint(i) {
  if(busy || index===i) return;
  index=i; check=siteIndex=null; clearPlan(); protocolsForPoint(); render();
}

// Each job owns its workers, budget, progress and abort signal. Replacing a
// solution is transactional: a cancelled rerun leaves the previous one intact.
async function job(label, work, {reveal=false}={}) {
  if (busy) return;
  const token=new AbortController(), start=performance.now();
  busy=token;
  let message=label;
  const paint=() => {
    if (busy===token) $("runStatus").textContent=message+" · "+((performance.now()-start)/1000).toFixed(1)+" s";
  };
  const update=text=>{ message=text; paint(); };
  notice(""); renderControls(); paint();
  const clock=setInterval(paint,300);
  let success=false;
  try {
    await work(token.signal,update);
    token.signal.throwIfAborted();
    success=true;
  } catch(e) {
    if(token.signal.aborted) notice("Cancelled. You can run again.",false);
    else error(e);
  } finally {
    clearInterval(clock);
    if (busy===token) {
      busy=null; render();
      if(success && reveal) {
        if (mobile()) $("output").scrollIntoView({block:"start"});
        else if ($("output").getBoundingClientRect().top<10) scrollTo(0,0);
      }
    }
  }
}
$("cancel").onclick=()=>busy?.abort();

// New choices update untouched fields only. A user can still keep the
// same n, weight limit, or other constraints across several methods.
const editedInputs=new Set();
const gridSynthesis=()=>synthesizing() && hardware?.graph.id==="grid-5x5";
function applyDefaults() {
  const values=searchDefaults(selectedMethod(),gridSynthesis());
  for(const [id,value] of Object.entries(values)) {
    if(editedInputs.has(id)) continue;
    if(typeof value==="boolean") $(id).checked=value;
    else $(id).value=value;
  }
}
$("resetSearch").onclick=()=>{
  if(busy || !gridSynthesis()) return;
  editedInputs.clear();
  clearCode(); notice(""); applyDefaults(); updateForm(); render();
};

// Only an explicit click on this shortcut changes the sharing limit.
$("exampleSharing").onclick=()=>{
  const field=$("maxSharedAncilla");
  field.value=$("exampleSharing").dataset.limit;
  field.dispatchEvent(new Event("input",{bubbles:true}));
  field.focus();
};
function sharingHint(method) {
  const limit=$n("maxSharedAncilla"), valid=$("maxSharedAncilla").validity.valid;
  $("sharingHint").textContent=!valid ? "Enter a whole number from 0 to 255." :
    (limit===0 ? "No sharing. Set 1 to allow two checks per site." :
      "Up to "+(limit+1)+" checks per site. Set 0 to disable sharing.")+
    " Includes bridges, Tangled pairs and flags.";
  const button=$("exampleSharing");
  const demo={bridge:4,tangled:3,mixed:5}[method];
  const offer=gridSynthesis() && demo && limit===0 && !editedInputs.size &&
    $n("n")===searchDefaults(method,true).n;
  show("exampleSharing",!!offer);
  if(offer) {
    button.dataset.limit=demo;
    button.textContent="5 × 5 example · Set max to "+demo;
  }
}

function updateForm() {
  const synth=synthesizing(), method=selectedMethod();
  const auto=!synth && $("matrix").value===automatic;
  enableGroup("newCode",synth); enableGroup("knownCode",!synth);
  enableGroup("paste",!synth && $("matrix").value==="custom");
  $("matrixText").required=!$("paste").hidden;
  enableGroup("minima",synth || auto);
  show("autoInfo",auto); show("searchHint",synth);
  enableGroup("treeField",synth && ["mixed","bridge"].includes(method));
  enableGroup("bridgeField",!synth);
  enableGroup("fixedField",synth);
  enableGroup("localSearch",synth);
  enableGroup("mField",synth && !increasing());
  $("nLabel").textContent=increasing() ? "Min. data" : "Data qubits";
  $("timeLabel").textContent=increasing() ? "Seconds per n" : "Time limit (s)";
  const cap=$("weight").value;
  const details=[];
  if($("css").checked) details.push("CSS checks only");
  sharingHint(method);
  if(cap) details.push("Max. weight "+cap);
  $("methodInfo").textContent=info[method]+(details.length ? " "+details.join(" · ")+".":"");
  show("resetSearch",gridSynthesis() && (editedInputs.size>0 || $("n").valueAsNumber!==searchDefaults(method,true).n));
  show("cssField",synth || auto);
  $("css").disabled=!synth && !auto;
  for (const label of all(".synth-only")) { label.hidden=!synth; label.querySelector("input").disabled=!synth; }
  $("dMin").min=synth ? "2" : "1";
  $("kMin").max=synth ? "254" : "255";
  renderControls();
}

function sizeInputs() {
  return {n:$n("n"),k_min:$n("kMin"),synth:{d_min:$n("dMin")},
    max_shared_ancilla:$n("maxSharedAncilla"), flags_per_ancilla:$n("flags")};
}
function sizeHint() {
  const visible=step===1 && !imported && hardware && increasing() &&
    ["n","kMin","dMin","flags","maxSharedAncilla"].every(id=>Number.isInteger($n(id)) && $(id).validity.valid);
  show("sizeHint",visible);
  if (!visible) return;
  const req=sizeInputs(), range=sizeRange(hardware,req);
  const {first,max}=range, problem=rangeProblem(range);
  $("sizeHint").classList.toggle("warn",!!problem);
  const size=first===max ? first : first+"–"+max;
  const skipped=first>req.n ? "The k and d minima require n ≥ "+first+". " : "";
  $("sizeHint").textContent=problem || skipped+"Try n = "+size+" (m = n − "+req.k_min+"). Stop at first fit.";
}

function showSweep(sweep) {
  lastSweep=sweep;
  show("sizeHistory",true);
  const {attempts,unresolved}=sweep, {n,status}=attempts.at(-1);
  const count=attempts.length;
  const state=status==="found" ? "Found at n = "+n : status==="searching" ? "Trying n = "+n :
    status==="cancelled" || status==="error" ? attemptLabels[status]+" at n = "+n : "Tried through n = "+n;
  $("sizeSummary").textContent=state+" · "+count+(count===1 ? " size" : " sizes")+
    (unresolved ? " · "+unresolved+" unknown" : "");
  $("sizeNote").textContent=unresolved ?
    "A limit or interruption left some sizes unresolved. A smaller placement may still exist." : "";
  show("sizeNote",unresolved>0);
  $("attempts").replaceChildren(...[...attempts].reverse().map(a=>{
    const cls=["exhausted","found","searching"].includes(a.status) ? a.status : "uncertain";
    const duration=a.elapsed_ms==null ? "–" : (a.elapsed_ms/1000).toFixed(2)+" s";
    const values=[a.n,a.m,attemptLabels[a.status],a.models==null ? "–" : number(a.models),duration];
    return el("tr",cls,...values.map(v=>el("td","",String(v))));
  }));
}

function searchRequest() {
  const synth=synthesizing();
  const req={mode:synth?"synth":"place", graph:hardware.graph.id,el:hardware.el,
    css:!$("css").disabled && $("css").checked, max_shared_ancilla:$n("maxSharedAncilla"),
    flags_per_ancilla:$n("flags"),bridge_qubits:synth ? ($("treeField").hidden ? 0 : $n("extra")) : Number($("bridges").value),
    timeout_secs:$n("time")};
  if(synth) {
    Object.assign(req,{n:$n("n"),k_min:$n("kMin"),synth:{method:selectedMethod(),
      d_min:$n("dMin"),solutions:$n("solutions"),
      models:$n("models"),max_weight:$("weight").value ? $n("weight") : null}});
    if(!increasing()) {
      req.m=$n("m");
      if(req.n > hardware.N || req.k_min >= req.n || req.synth.d_min>req.n) {
        throw Error("Use k smaller than n, and d no larger than n. The data qubits must fit on the graph.");
      }
    }
  } else {
    req.matrix=$("matrix").value;
    if(req.matrix==="custom") {
      req.matrix_text=$("matrixText").value.trim();
      if (!req.matrix_text) throw Error("Enter a Pauli matrix.");
    }
    if(req.matrix===automatic) Object.assign(req,{auto_k_min:$n("kMin"),auto_d_min:$n("dMin")});
  }
  return req;
}

function solve() {
  let request;
  try {request=searchRequest();} catch(e){error(e);return;}
  return job(request.mode==="synth" ? "Solving PCM and placement" : "Placing checks",async(signal,update) => {
    const sweepMode=increasing();
    const attempt=solverAttempt(solveURL,{sweepMode,signal,update});
    let result,sweep;
    if(sweepMode) {
      const outcome=await searchSizes(request,hardware,{attempt,signal,progress:track=>{
        showSweep(track);
        const row=track.attempts.at(-1);
        update("n = "+row.n+" of "+track.max+" · m = "+row.m+" · "+request.timeout_secs+" s per size");
      }});
      sweep=outcome.sweep;
      if (!outcome.result) {
        const ending=sweep.unresolved ?
          " Limits or interruptions left "+sweep.unresolved+(sweep.unresolved===1 ? " size" : " sizes")+" unresolved. Try a larger budget." :
          " Larger sizes exceed the available hardware under these settings.";
        const sizes=sweep.first===sweep.max ? sweep.first : sweep.first+"–"+sweep.max;
        throw Error("No placement found for n = "+sizes+"."+ending);
      }
      ({request,result}=outcome);
    } else result=await attempt(request);
    signal.throwIfAborted();
    const d=builtins.find(([id])=>id===request.matrix)?.[2] ?? (request.matrix==="9-3-3" ? 3 : null);
    const hits=candidates(result,hardware,d,request);
    if(!hits.length) throw Error(noResult(result));
    clearCode();
    list=hits; lastRequest=request; lastResult=result;
    if(sweep) { lastResult.sweep=sweep; showSweep(sweep); }
    protocolsForPoint();
    if(result.synth?.timed_out) notice("Time limit reached. Showing the placements completed before it expired.",false);
    else if(request.matrix===automatic && result.message) notice(result.message,false);
  },{reveal:true});
}

async function runBridgeDemo() {
  if(busy || step!==1) return;
  const example=bridgeExample;
  if(hardware?.graph.id!==example.graph) await chooseGraph(example.graph);
  if(hardware?.graph.id!==example.graph || busy) return;
  clearCode();
  const form=$("synthesis");
  form.elements.task.value="synth";
  form.elements.method.value=example.synth.method;
  editedInputs.clear();
  $("fixedSize").checked=false;
  $("m").value=example.n-example.k_min;
  $("css").checked=example.css;
  $("maxSharedAncilla").value=example.max_shared_ancilla;
  const settings={n:example.n,kMin:example.k_min,dMin:example.synth.d_min,
    flags:example.flags_per_ancilla,extra:example.bridge_qubits,time:example.timeout_secs,
    weight:example.synth.max_weight ?? "",models:example.synth.models,solutions:example.synth.solutions};
  for (const [key,value] of Object.entries(settings)) $(key).value=value;
  updateForm(); render();
  return solve();
}
$("bridgeDemo").onclick=runBridgeDemo;
$("exportSearch").onclick=()=>{
  if (busy || !synthesizing() || !$("synthesis").reportValidity()) return;
  try {
    const request=searchRequest();
    const problem=increasing() && rangeProblem(sizeRange(hardware,request));
    if(problem) throw Error(problem);
    saveJSON(fileStem()+"-search.json",{schema:"EasyQECC-search-v1",request});
  } catch(e){ error(e); }
};

function schedule() {
  const id=$("protocol").value, strategy=$("strategy").value;
  const group=$("alignReadout").checked;
  job("Planning extraction",async (signal,update) => {
    let input=candidate();
    if (["routed","geher","flag-bridge"].includes(id)) {
      const request={mode:"plan",graph:hardware.graph.id,el:hardware.el,routes:input.p.routes};
      const out=await workerTask(solveURL,{type:"solve",request},{label:"Route compiler",signal,budget:15000});
      if(!out.layers) throw Error(out.message || "Missing circuit schedule.");
      input={...input,p:{...input.p,layers:out.layers}};
    }
    let next=await makePlan(input,hardware,id,strategy,signal);
    signal.throwIfAborted();
    if(group) {
      update("Grouping resets and measurements");
      const p=candidate().p;
      const grouped=await workerTask(analysisURL,{type:"align",p,plan:next},
        {label:"Reset and measurement scheduling",signal});
      signal.throwIfAborted();
      next=verifyAlignment(hardware,p,next.stats,grouped);
    }
    plan=next;
    clearAnalysis();
    noiseInputs();
  },{reveal:true});
}

function noiseInputs() {
  const adaptive=plan?.id==="flag-bridge";
  for(const opt of $("decoder").options) opt.hidden=opt.disabled=(opt.value==="flag")!==adaptive;
  if(adaptive) $("decoder").value="flag";
  else if($("decoder").value==="flag" || !$("decoder").value) $("decoder").value="bp";
  $("decoder").disabled=adaptive;
  $("shotLabel").textContent=adaptive ? "Cycles" : "Shots / basis";
  updateNoiseForm(plan);
  $("decoderInfo").textContent={
    flag:"The adaptive protocol uses its own lookup table with the first flags and the second syndrome.",
    bp:"Min-sum belief propagation for up to 20 iterations, followed by order-zero decoding if needed.",
    osd:"Order-zero decoding based on prior error probabilities, without belief propagation.",
    lut:"Lookup table weighted by your noise model. Uses up to two detector error events. A miss applies no correction.",
    "lut-bp":"Try the same two-event LUT first. Only patterns missing from the table go to BP + OSD-0.",
  }[$("decoder").value];
}
function settings() {
  const noise=formNoise();
  return {decoder:$("decoder").value,model:noise.model,shots:$n("shots"),seed:$n("seed"),noise};
}
function restore(row) {
  if(busy) return;
  const s=row.settings;
  // A change of decoder or shot count clears the live estimate, but has no
  // effect on either Stim circuit or a matching distance result.
  if(files && JSON.stringify(s.noise)!==JSON.stringify(settings().noise)) {files=null; distances={};}
  $("decoder").value=s.decoder;
  restoreNoise(s.noise);
  $("shots").value=s.shots; $("seed").value=s.seed;
  report=row.report;
  noiseInputs(); notice(""); render();
  $("lerPanel").scrollIntoView({block:"nearest"});
}
function analyze() {
  job("Estimating logical errors",async (signal,update)=>{
    const s=settings();
    const next=await workerTask(analysisURL,{type:"sample",p:candidate().p,plan:memoryPlan(),settings:s},
      {label:"Memory experiment",signal,onEvent:e=>update((plan.id==="flag-bridge" ? "Cycles" : "Basis "+(e.basis?"B":"A"))+" · "+number(e.done)+" / "+number(s.shots))});
    signal.throwIfAborted();
    report=next;
    history=history.filter(row=>JSON.stringify(row.settings)!==JSON.stringify(s));
    history.unshift({settings:s,report});
  },{reveal:true});
}

function project(full) {
  return {schema:"EasyQECC-project-v1",hardware:{id:hardware.graph.id,label:graphName,el:hardware.el,vertices:hardware.ids},
    request:lastRequest,pcmMethod:candidate().pcmMethod,point:candidate().p,search:lastResult?.synth ?
      {stats:lastResult.synth.stats,counts:lastResult.synth.counts,elapsed_ms:lastResult.synth.elapsed_ms,
        sweep:lastResult.sweep} : null,
    ...(full ? {plan,probes,history,distances} : {})};
}
function fileStem() { return "easyqecc-"+basename(hardware.graph.id); }
function saveProject() {
  const data=project(true);
  if (step===3) {
    try { data.analysisNoise=formNoise(); }
    catch(e) { menu(false); error(e); return; }
  }
  saveJSON(fileStem()+"-project.json",data);
  menu(false);
}
function withFiles(action) {
  job("Preparing Stim circuits",async signal=>{
    const noise=settings().noise;
    if(!files) files=await workerTask(analysisURL,{type:"files",p:candidate().p,plan:memoryPlan(),settings:{noise}},
      {label:"Stim export",signal,budget:30000});
    signal.throwIfAborted();
    await action(files,noise,signal);
  });
}
$("stimA").onclick=()=>withFiles(list=>download("A.stim",list[0].stim));
$("stimB").onclick=()=>withFiles(list=>download("B.stim",list[1].stim));
$("saveJob").onclick=()=>withFiles((circuits,noise)=>saveJSON(fileStem()+"-circuits.json",
  {schema:"EasyQECC-circuit-inputs-v1",circuits,noise,vertices:hardware.ids}));
$("distanceInput").onclick=()=>$("distanceFile").click();
$("distanceFile").onchange=()=>{
  const selected=Array.from($("distanceFile").files); $("distanceFile").value="";
  if(!selected.length) return;
  withFiles(async (inputs,_,signal)=>{
    const attached={...distances};
    for (const file of selected) {
      if(file.size>10000000) throw Error("Distance result exceeds 10 MB.");
      const data=JSON.parse(await file.text());
      if(Array.isArray(data) && !data.length) throw Error("This file has no circuit distance results.");
      for(const x of Array.isArray(data) ? data : [data]){
        const result=acceptDistance(x,inputs);
        attached[result.axis]=result;
      }
    }
    signal.throwIfAborted(); distances=attached;
    notice("Matched the external result to the exported circuit.",false);
  });
};
$("save").onclick=saveProject;
$("saveGraph").onclick=()=>download(basename(hardware.graph.id)+".el",hardware.el);
$("savePcm").onclick=()=>download(fileStem()+".pcm",candidate().p.pcm.join("\n")+"\n");
$("savePlacement").onclick=()=>saveJSON(fileStem()+"-placement.json",project(false));
$("savePlan").onclick=()=>saveJSON(fileStem()+"-circuit.json",{...project(false),plan});
$("saveReport").onclick=()=>saveJSON(fileStem()+"-analysis.json",{...project(true),report});
$("run").addEventListener("click",e=>{
  if (!imported || step!==1) return;
  e.preventDefault();
  clearCode(); notice(""); updateForm(); render();
  scrollTo(0,0);
});
$("next").onclick=()=>go(step+1);
for(const btn of all("#steps button")) btn.onclick=()=>go(Number(btn.dataset.step));
for(const [i,fn] of [solve,schedule,analyze].entries()) $(forms[i+1]).onsubmit=e=>{
  e.preventDefault();
  if(!busy && step===i+1) fn();
};

async function parseGraph(id,el,signal) {
  const graph=await workerTask(solveURL,{type:"parseGraph",id,el},{label:"Graph reader",signal,budget:10000});
  if(!graph.vertices.length || graph.vertices.length>256) throw Error("Use a graph with 1–256 qubits.");
  return graphInfo(graph,el);
}
function installGraph(hw,label) {
  hardware=hw; graphName=label;
  const sel=$("graph");
  if(hw.graph.id==="custom") {
    if(!sel.querySelector('option[value="custom"]')) sel.add(new Option("Custom graph","custom"));
    sel.querySelector('option[value="custom"]').textContent=label;
  } else sel.querySelector('option[value="custom"]')?.remove();
  sel.value=hw.graph.id; check=siteIndex=null;
  applyDefaults(); updateForm();
}
function chooseGraph(id) {
  const entry=graphs.find(g=>g.id===id);
  if(!entry) return;
  return job("Loading graph",async signal=>{
    try {
      const hw=await parseGraph(entry.id,entry.el,signal);
      signal.throwIfAborted();
      clearCode();
      installGraph(hw,entry.label);
    } finally {
      $("graph").value=hardware?.graph.id || entry.id;
    }
  });
}
$("graph").onchange=()=>chooseGraph($("graph").value);
$("synthesis").oninput=e=>{
  if(busy || ["graph","matrixFile"].includes(e.target.id)) return;
  const {name,id}=e.target;
  if(name==="method" || name==="task") applyDefaults();
  else if(Object.hasOwn(searchDefaults(selectedMethod(),gridSynthesis()),id)) {
    editedInputs.add(id);
    if(id==="fixedSize" && $("fixedSize").checked) {
      editedInputs.add("n");
      if(!editedInputs.has("m")) $("m").value=Math.max(1,$n("n")-$n("kMin"));
      editedInputs.add("m");
    }
  }
  notice(""); clearCode();
  updateForm(); render();
};
$("extraction").oninput=e=>{
  if (busy) return;
  clearPlan(); notice("");
  if(e.target.id==="protocol") setStrategy(); else scheduleHelp();
  render();
};
function analysisEdited(id) {
  report=null;
  if(!["decoder","shots","seed"].includes(id)) { files=null; distances={}; }
  noiseInputs(); notice(""); render();
}
$("analysis").oninput=e=>{ if(!busy) analysisEdited(e.target.id); };
$("restore").onclick=()=>{
  resetCustom();
  analysisEdited("reset");
};
$("help").onclick=()=>$("guide").showModal();
for(const b of all(".close")) b.onclick=()=>b.closest("dialog").close();
const menu=open=>{ $("menu").hidden=!open; $("more").setAttribute("aria-expanded",open); };
$("more").onclick=()=>menu($("menu").hidden);
document.addEventListener("click",e=>{ if(!e.target.closest("#more, #menu")) menu(false); });
document.addEventListener("keydown",e=>{ if(e.key==="Escape") menu(false); });
$("editGraph").onclick=()=>{
  $("graphText").value=hardware.el; show("graphError",false); $("editor").showModal();
};
$("applyGraph").onclick=async()=>{
  const text=$("graphText").value;
  const controller=new AbortController();
  const dialog=$("editor");
  const stop=()=>controller.abort();
  dialog.addEventListener("close",stop,{once:true});
  $("applyGraph").disabled=true;
  try {
    const result=await parseGraph("custom",text,controller.signal);
    controller.signal.throwIfAborted();
    clearCode(); installGraph(result,"Custom graph"); dialog.close(); notice(""); render();
  } catch(e) {
    if(!controller.signal.aborted) { show("graphError",true); $("graphError").textContent=e.message; }
  } finally {
    $("applyGraph").disabled=false; dialog.removeEventListener("close",stop);
  }
};
function upload(button,id,max,read) {
  $(button).onclick=()=>{menu(false); $(id).click();};
  $(id).onchange=async()=>{
    const file=$(id).files[0]; $(id).value="";
    if(!file) return;
    try {
      if(file.size>max) throw Error("This file exceeds "+number(max)+" bytes.");
      await read(await file.text());
    } catch(e) {
      if($("editor").open) { show("graphError",true); $("graphError").textContent=e.message; }
      else error(e);
    }
  };
}
upload("openGraph","graphFile",256000,text=>{ $("graphText").value=text; });
upload("openMatrix","matrixFile",256000,text=>{
  $("matrixText").value=text;
  $("matrixText").dispatchEvent(new Event("input",{bubbles:true}));
});
upload("load","openProject",16000000,text=>job("Checking placement",async signal=>{
  const data=JSON.parse(text);
  const restored=await importPlacement(data,graphs,parseGraph,signal);
  signal.throwIfAborted();
  clearCode();
  installGraph(restored.hw,restored.label);
  list=restored.list; imported=true;
  step=1; protocolsForPoint();
  let message="Placement loaded and checked.";
  // Restore compatible choices, then rebuild from the validated placement.
  $("alignReadout").checked=data.plan?.alignment?.mode==="reset-measure";
  if ($("alignReadout").checked) {
    const saved=protocols(candidate()).find(o=>o.id===data.plan.id && !o.disabled);
    if(saved?.options.some(([id])=>id===data.plan.strategy)) {
      $("protocol").value=saved.id;
      setStrategy();
      $("strategy").value=data.plan.strategy;
      scheduleHelp();
    }
    message+=" Reset and measurement grouping enabled.";
  }
  // A saved report can prefill probabilities, never a result or a gate list.
  const noise=data.report?.noise ?? data.analysisNoise;
  if (noise) {
    try { restoreNoise(noise); noiseInputs(); message+=" Noise settings restored."; }
    catch { message+=" Invalid noise settings were ignored."; }
  }
  notice(message+" Choose extraction to build a new circuit.",false); scrollTo(0,0);
}));

function graphMenu() {
  const featured=["grid-5x5","ibm-heavyhex-27","google-sycamore-23"];
  const groups=["Featured","Hardware","Grids","Triangular & Trihex","Other graphs"].map(label=>{
    const g=el("optgroup");g.label=label;return g;
  });
  const ordered=featured.map(id=>graphs.find(g=>g.id===id)).concat(graphs.filter(g=>!featured.includes(g.id)));
  for(const {id,label} of ordered) {
    const i=featured.includes(id) ? 0 : /^(ibm|iqm|rigetti|google)-/.test(id) ? 1 :
      id.startsWith("grid") ? 2 : id.startsWith("tri") ? 3 : 4;
    groups[i].append(new Option(label,id));
  }
  $("graph").replaceChildren(...groups);
}
async function init() {
  icons(); setupNoiseForm(); noiseInputs();
  for(const key of methods) {
    const radio=el("input");
    radio.type="radio"; radio.value=key; radio.name="method"; radio.checked=key==="direct";
    $("methods").append(el("label","",radio,el("span","",routeIcon(key),title(key))));
  }
  show("library",catalogue); show("menuLibrary",catalogue);
  options("matrix",[
    ...(catalogue ? [[automatic,"Auto · best placeable PCM"],["9-3-3","QEC Challenge [[9,3,3]]"]] : []),
    ...builtins.map(([id,label])=>[id,label]),["custom","Paste or open a PCM…"],
  ],catalogue ? automatic : builtins[0][0]);
  updateForm();
  const response=await fetch(new URL("./graphs.json?v=studio1",import.meta.url));
  if(!response.ok) throw Error("Could not load the hardware graph collection. Reload to retry.");
  graphs=await response.json();
  graphMenu();
  const params=new URLSearchParams(location.search);
  if(params.get("demo")==="bridge") return runBridgeDemo();
  const method=params.get("method");
  if(methods.includes(method)) $("synthesis").elements.method.value=method;
  const desired=params.get("graph");
  await chooseGraph(graphs.some(g=>g.id===desired) ? desired : "grid-5x5");
}
init().catch(error);

import { workerTask } from "../worker-task.js?v=space1";
import { setupNoiseForm, formNoise, updateNoiseForm, restoreNoise, resetCustom } from "./noise-form.js?v=device1";
import { installDevice } from "./device-form.js?v=device1";
import { isDevice } from "./device-noise.js?v=device1";
import { scientific } from "./probability.js?v=curve1";
import { sweepValues, atProbability, matchingEstimates, curveData, curveCSV } from "./ler-curve.js?v=device1";
import { lerPlot } from "./ler-plot.js?v=device1";
import { kinds, title, codeLabel, methods, candidates, graphInfo, noResult } from "./pcm.js?v=spacecss1";
import { capacityProblem, routeLimits } from "./place-index.js?v=budget1";
import { makePlan, protocols, verifyAlignment } from "./planner.js?v=device1";
import { openReferences } from "./references.js?v=device1";
import { catalogSource, extractionReferences } from "./papers.js?v=device1";
import { solverStim } from "./cc-stim.js";
import { acceptDistance, hasFaults, encodingStim } from "./analysis.js?v=device1";
import { pairMemories } from "./memory-bases.js?v=wires1";
import { DATA_EXIT, IDEAL_EXIT, checkAdaptiveInput } from "./adaptive-io.js?v=device1";
import { adaptiveMemoryQasm, extractionQasm, inputQasm } from "./openqasm.js?v=device1";
import { encoderView, inputSummary } from "./encoder-view.js?v=device1";
import { routedInput, verificationCount } from "./verification.js?v=device1";
import { $, all, el, icon, icons, routeIcon, show, enableGroup, download, saveJSON, basename, pill, options, number } from "./ui.js";
import { network } from "./graph.js?v=spacecss1";
import { summary, matrix, references, circuitView, showAnalysis, codeParameters, showDistances, preparationLabels } from "./views.js?v=spacecss1";
import { importPlacement, savedPreparation } from "./project.js?v=spacecss1";
import { sizeRange, rangeProblem, searchSizes, attemptLabels, solverAttempt, searchDefaults } from "./size-search.js?v=space1";

const site=document.documentElement.dataset, catalogue=site.catalog==="true";
const solveURL=new URL("../"+site.worker+"?v=spacecss1",import.meta.url);
const analysisURL=new URL("./analysis-worker.js?v=device1",import.meta.url);
const forms=["","synthesis","encoding","extraction","analysis"];
const titles=["","PCM & placement","Encoding","Syndrome extraction","Analysis"];
const descriptions=["","Design a parity-check matrix for a hardware graph or place an existing code.",
  "The PCM fixes the code parameters. Choose how to prepare the logical inputs.",
  "Plan the measurement circuit, then check its distance for both readouts.",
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
let graphs, hardware, graphName, step=1, busy=null, lastResult, lastRequest, lastSweep, matrixSource, importedSearch;
let list=[], index=0, check=null, siteIndex=null, plan=null, imported=false;
let probes=null, memories=null, report=null, history=[], distances={}, files=null, silentStim=null;
let prepared=null, inputChosen=false, inputBoundary="routed", projectionDraft=null;
const verified=new WeakMap();
let codeCheck=null;
const preparation=()=>$("preparation").value;
const adaptiveInput=()=>preparation()==="ideal" || routedInput(preparation());
const legacyScore=()=>plan?.id==="flag-bridge" && plan.exit===IDEAL_EXIT;
const memoryPlan=()=>({...plan,probes,preparation:preparation(),
  ...(routedInput(preparation()) || isDevice($("noiseModel").value)?{hw:hardware}:{})});
const candidate=()=>list[index];
const synthesizing=()=>$("synthesis").elements.task.value==="synth";
const usingSpace=()=>synthesizing() && $("engine").value==="space";
const increasing=()=>synthesizing() && !usingSpace() && !$("fixedSize").checked;
const selectedMethod=()=>$("synthesis").elements.method.value;
const plot=network(focusSite);
const timeline=circuitView();
const encoder=encoderView();
const curve=lerPlot();

function notice(text,warning=true) {
  $("notice").textContent=text;
  $("notice").classList.toggle("ok",!warning);
  show("notice",!!text);
}
function error(e) {
  notice(e?.message || String(e));
  $("notice").scrollIntoView({block:"nearest"});
}
function clearDistances() {distances={};files=null;silentStim=null;}
function clearAnalysis() {
  // The two readout bases depend only on the PCM. Extraction needs them
  // before the first visit to Analysis, even after a schedule change.
  report=null; history=[]; clearDistances();
}
function clearPlan() { plan=projectionDraft=null; clearAnalysis(); }
function clearInput() {
  codeCheck?.abort(); codeCheck=null;
  probes=null; memories=null; prepared=projectionDraft=null; inputChosen=false; inputBoundary="routed";
}
function clearCode() {
  list=[]; index=0; imported=false; lastResult=lastRequest=lastSweep=null;
  importedSearch=null;
  matrixSource=undefined;
  clearInput();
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
  if (hardware && (step===1 || step===3)) {
    plot({p,hw:hardware,graphName:graphLabel(),check,site:siteIndex,
      flags:step===3 && plan?.audit?.flagSites});
    if (p) matrix(p,hardware,check,focusCheck);
  }
}
function protocolsForPoint() {
  clearInput();
  $("codeDetails").open=false;
  $("distanceFormat").open=false;
  $("adaptiveFormat").open=false;
  $("adaptiveExit").value=DATA_EXIT;
  $("faultDetails").open=false;
  const entries=protocols(candidate());
  options("protocol", entries.map(p => [p.id,p.name,p.disabled]),entries[0].id);
  setStrategy();
}
// Distance can change eligibility for Boris and adaptive Flag-Bridge. Keep
// the selected schedule and preparation whenever the protocol still fits.
function refreshProtocols() {
  const entries=protocols(candidate());
  for(const opt of $("protocol").options) {
    const spec=entries.find(o=>o.id===opt.value);
    opt.disabled=!!spec.disabled || (opt.value==="flag-bridge" && !adaptiveInput());
  }
  // A saved adaptive plan may finish input preparation before the imported
  // PCM passes CC. Preserve the selection while its eligibility is pending.
  const pending=codeCheck && $("protocol").value==="flag-bridge" && adaptiveInput();
  if($("protocol").selectedOptions[0]?.disabled && !pending) {
    $("protocol").value=entries[0].id;
    clearPlan();
  }
  setStrategy($("strategy").value);
  if(pending) $("protocolInfo").textContent="Checking the code distance before enabling Adaptive Flag-Bridge…";
}
function setStrategy(previous) {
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
  if(!adaptiveInput() && entries.some(p=>p.id==="flag-bridge" && !p.disabled))
    $("protocolInfo").append(el("span","reason","Flag-Bridge needs hardware encoding, with or without verification, or an ideal encoded input."));
  options("strategy",current.options,previous ?? current.options[0][0]);
  references(extractionReferences(current,kinds(candidate().p)));
  scheduleHelp();
}
function scheduleHelp() {
  const adaptive=$("protocol").value==="flag-bridge";
  show("scheduleField",!adaptive);
  show("exitField",adaptive);
  $("adaptiveExit").options[1].disabled=preparation()!=="ideal";
  if(preparation()!=="ideal") $("adaptiveExit").value=DATA_EXIT;
  $("strategyInfo").textContent=({
    joint:"Optimize the three rounds together using the default gate costs. Analysis keeps this order fixed.",
    repeat:"Use the same optimized order in each of the three rounds.",
    serial:"Finish one check before starting the next, in PCM order.",
    adaptive:$("adaptiveExit").value===IDEAL_EXIT?
      "Legacy comparison. Ideal recovery tests all logical Paulis together without a physical readout.":
      "Read data in the X and Z memory experiments, as for QECC-Synth."+
        (preparation()!=="ideal"?" Legacy recovery requires Ideal encoded state in Encoding.":""),
    parallel:"Compile the selected contacts into layers. Disjoint gates can run together.",
  })[$("strategy").value];
}

function renderControls() {
  const running=!!busy, canContinue=step===1 ? !!candidate() : step===2 ? !!prepared : step===3 && !!plan;
  for(const i of [1,2,3,4]) $("input"+i).disabled=running || !hardware;
  for(const selector of ["#steps button"]) for(const btn of all(selector)) {
    const s=Number(btn.dataset.step);
    const complete=s===1 ? !!candidate() : s===2 ? inputChosen : s===3 ? !!plan : !!report;
    btn.disabled=running || (s===2 && !candidate()) || (s>=3 && !inputChosen) || (s===4 && !plan);
    if(s===step) btn.setAttribute("aria-current","step"); else btn.removeAttribute("aria-current");
    btn.classList.toggle("complete",complete && s!==step);
    btn.querySelector(".number").replaceChildren(complete && s!==step ? icon("check") : String(s));
  }
  $("save").disabled=running || !candidate();
  $("saveEncoding").disabled=running || !prepared;
  $("saveGraph").disabled=!hardware;
  $("load").disabled=running || !graphs;
  $("run").setAttribute("form",forms[step]);
  $("run").type=imported && step===1 ? "button" : "submit";
  $("run").disabled=running || !hardware || (step===3 && !!$("protocol").selectedOptions[0]?.disabled);
  $("run").classList.toggle("secondary-action",!!canContinue);
  $("runLabel").textContent=imported && step===1 ? "New search" : canContinue ? "Run again" : step===1 ?
    (synthesizing() ? "Synthesize PCM" : "Place PCM") : step===2 ? "Build input" :
      step===3 ? "Plan circuit" : "Estimate LER";
  $("run").querySelector("svg").replaceWith(icon(canContinue ? "reset" : "play"));
  $("nextLabel").textContent=step===1 ? "Encoding" : step===2 ? "Extraction" : "Analysis";
  show("run",!running && !(step===2 && prepared));
  show("runSweep",step===4 && !running && !$("sweepOptions").hidden);
  show("next",canContinue && !running);
  show("viewInput",step===2 && !!prepared && !prepared.encoders[0].deferred && !running);
  show("cancel",running);
  $("main").setAttribute("aria-busy",running);
  for(const id of ["stimA","stimB","ccA","ccB","saveJob","distanceInput",
       "inspectEncoder","encoderA","encoderB","inputQasm","planQasm","savePlan"]) $(id).disabled=running;
  $("computeDistance").disabled=running || step!==3 || !plan || !canTestDistance();
  $("saveDistances").disabled=running || !(distances.A || distances.B || distances.adaptive);
  $("silentStim").disabled=running || !silentStim;
  for(const key of ["A","B"]) $("silent"+key).disabled=running || !files;
  for(const b of all("#history button, #result select")) b.disabled=running;
  if (!running) $("runStatus").textContent="";
}

function render() {
  const c=candidate(), p=c?.p;
  document.title="EasyQECC · "+titles[step];
  $("title").textContent=titles[step];
  $("intro").textContent=descriptions[step];
  $("main").dataset.step=step;
  for(const i of [1,2,3,4]) show(forms[i],step===i && !(i===1 && imported));
  // One noise editor moves with the workflow. Keep overrides and input
  // validation identical in the preflight estimate and in the simulation.
  const slot=$(step===2?"encodingNoiseSlot":"analysisNoiseSlot");
  if($("noiseSettings").parentNode!==slot) slot.append($("noiseSettings"));
  show("loaded",step===1 && imported);
  if(step===1 && imported) $("loadedName").textContent=graphLabel();
  show("context",step>1);
  show("result",step===1 && p);
  show("sizeHistory",step===1 && lastSweep);
  sizeHint();
  show("graphPanel",step===1 || step===3);
  show("matrixPanel",(step===1 || step===3) && p);
  show("timeline",step===3 && plan);
  show("lerPanel",step===4);
  show("curvePanel",false);
  show("distancePanel",step===3 && plan);
  show("analysisDistance",step===4 && plan);
  show("preparationPanel",step===2);
  if(step===2) inputSummary(prepared,hardware,memories);
  const preview=step===2?prepared?.encoders:files;
  const inputReady=step===2 && !!prepared?.encoders[0].stim;
  const projected=step>=3 && !!plan && preparation()==="projected";
  encoder.render(inputReady || projected || step===4 && routedInput(preparation()),hardware,preview,report,
    {step,method:preparation(),data:p?.data,memories,provisional:!plan,
      pcm:p?.pcm,noiseless:step===2?prepared?.noiseless:null,
      schedule:[(plan??projectionDraft)?.name?.replace(/ · (C[XZ])$/," ($1 schedule)"),$("strategy").selectedOptions[0]?.textContent,
        $("alignReadout").checked?"Grouped resets and measurements":""].filter(Boolean).join(" · ")});
  show("history",false);
  $("graphPanel").classList.toggle("compact",!!p);
  if(p) renderCode();
  if(plan && (step===3 || step===4)) {
    const noise=distanceNoise();
    showDistances({...memoryPlan(),memories},distances,noise,canTestDistance(noise));
  }
  if(step===3) {
    if($("protocol").value==="flag-bridge")
      $("intro").textContent="Plan adaptive extraction. Check for undetected logical errors and failures of the Flag-Bridge decoder.";
    $("extractionMode").textContent=preparationLabels[preparation()];
    $("frozen").replaceChildren(icon("lock"),el("div","",el("strong","",title(c.pcmMethod)+" · Placement locked"),
      el("small","",p.n+" data · "+p.pcm.length+" checks · "+p.total_sites+" sites")));
    $("routeSummary").replaceChildren(...kinds(p).map(k => pill(p.routes.filter(r=>r.kind===k).length+" "+title(k))));
    if(plan) timeline(plan,c,hardware);
  }
  if(step===4) {
    $("analysisMode").textContent=preparationLabels[preparation()];
    showAnalysis({...memoryPlan(),memories},report,history,restore);
    refreshCurve();
  }
  else renderGraph();
  renderControls();
}

function go(s) {
  if(busy || s===step || s>1 && !candidate() || s>2 && !inputChosen || s===4 && !plan) return;
  step=s; notice(""); check=siteIndex=null; noiseInputs();
  if(step===2) ensureCodeDistance();
  render();
  $("title").focus({preventScroll:true}); scrollTo(0,0);
  if(step===2 && !prepared) buildInput(false);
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
        if (reveal==="curve") $("curvePanel").scrollIntoView({block:"start"});
        else if (mobile()) $("output").scrollIntoView({block:"start"});
        else if ($("output").getBoundingClientRect().top<10) scrollTo(0,0);
      }
    }
  }
}
$("cancel").onclick=()=>busy?.abort();

// Keep the whole 5 × 5 preset after the first edit. Explicit edits survive
// graph and task changes, but preset sharing never leaks into Place PCM.
const editedInputs=new Set();
let gridPreset;
const gridSynthesis=()=>synthesizing() && hardware?.graph.id==="grid-5x5";
function applyDefaults() {
  if(usingSpace()) return;
  const grid=gridSynthesis(), defaults=searchDefaults(selectedMethod(),grid);
  if(!editedInputs.size) gridPreset=null;
  const values=grid ? (gridPreset ??= defaults) : defaults;
  for(const [id,value] of Object.entries(values)) {
    if(editedInputs.has(id)) continue;
    if(typeof value==="boolean") $(id).checked=value;
    else $(id).value=value;
  }
}
$("resetSearch").onclick=()=>{
  if(busy || !synthesizing()) return;
  editedInputs.clear();
  clearCode(); notice(""); applyDefaults(); updateForm(); render();
};

function sharingHint() {
  const limit=$n("maxSharedAncilla"), valid=$("maxSharedAncilla").validity.valid;
  $("sharingHint").textContent=!valid ? "Enter a whole number from 0 to 255." :
    (limit===0 ? "No sharing. Set 1 to allow two checks per site." :
      "Up to "+(limit+1)+" checks per site. Set 0 to disable sharing.")+
    " Includes bridges, Tangled pairs and flags.";
}

function autoLimits() {
  return {
    ...($("autoWeightMax").value ? {auto_weight_max:$n("autoWeightMax")} : {}),
    ...($("autoNMax").value ? {auto_n_max:$n("autoNMax")} : {}),
  };
}

function autoHint(method) {
  if(!hardware) return;
  const flags=$n("flags");
  if(!["flags","autoWeightMax","autoNMax"].every(id=>$(id).validity.valid)) {
    $("autoInfo").textContent="Check the flag count and limits in Search options.";
    return;
  }
  const allowed=method==="direct" ? 6 : 32;
  const limits=routeLimits(hardware.graph,{el:hardware.el,place_method:method,
    flags_per_ancilla:flags,bridge_qubits:Number($("bridges").value)},allowed);
  const options=autoLimits();
  const upper=Math.min(allowed,Math.max(...limits),options.auto_n_max ?? Infinity,
    options.auto_weight_max ?? Infinity);
  $("autoInfo").textContent=upper<4 ? "No catalogue match. The selected limits allow weight below 4." :
    "Auto · "+(upper===4 ? "weight 4" : method==="direct" && upper===6 ? "weights 4 and 6" :
      "weight up to "+upper)+" per check · ranked by kd²/n.";
}

function updateForm() {
  const synth=synthesizing(), method=selectedMethod(), space=usingSpace(), sat=synth && !space;
  enableGroup("engineField",synth);
  show("spaceHint",space);
  $("searchLimits").classList.toggle("space",space);
  enableGroup("sharingField",!space);
  enableGroup("advancedFields",!space);
  enableGroup("spaceFlagsField",space);
  enableGroup("spaceCssField",space);
  const auto=!synth && $("matrix").value===automatic;
  enableGroup("knownCode",!synth);
  enableGroup("paste",!synth && $("matrix").value==="custom");
  $("matrixText").required=!$("paste").hidden;
  enableGroup("minima",synth || auto);
  enableGroup("logicalField",sat || auto);
  show("autoInfo",auto); show("searchHint",sat);
  enableGroup("autoWeightField",auto);
  enableGroup("autoDataField",auto);
  if(auto) autoHint(method);
  const bridges=method==="bridge" || method==="mixed";
  enableGroup("treeField",sat && bridges);
  enableGroup("bridgeField",!synth && bridges);
  $("timeFields").classList.toggle("time-only",!synth && !bridges);
  enableGroup("fixedField",sat);
  enableGroup("localSearch",synth);
  enableGroup("mField",sat && !increasing());
  $("nLabel").textContent=increasing() ? "Min. data" : "Data qubits";
  $("timeLabel").textContent=increasing() ? "Seconds per n" : "Time limit (s)";
  const cap=$("weight").value;
  const details=[];
  if((sat || auto) && $("css").checked) details.push("CSS checks only");
  sharingHint();
  if(!space && $n("maxSharedAncilla")>0 && $("maxSharedAncilla").validity.valid)
    details.push("Sharing limit "+$n("maxSharedAncilla"));
  if(sat && cap) details.push("Max. weight "+cap);
  const geometry=space && method==="bridge" ?
    "Allow two adjacent ancillas per check. Direct checks are allowed." : info[method];
  $("methodInfo").textContent=geometry+(details.length ? " "+details.join(" · ")+".":"");
  show("manualSearch",sat && editedInputs.size>0);
  $("resetSearchLabel").textContent=gridSynthesis() ? "Restore "+title(method)+" defaults" : "Restore defaults";
  show("cssField",sat || auto);
  $("css").disabled=!sat && !auto;
  for (const label of all(".synth-only")) { label.hidden=!sat; label.querySelector("input").disabled=!sat; }
  $("dMin").min=synth ? "2" : "1";
  if(space) $("dMin").max="400"; else $("dMin").removeAttribute("max");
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
  if(usingSpace()) {
    const method=selectedMethod();
    return {mode:"synth",graph:hardware.graph.id,el:hardware.el,timeout_secs:$n("time"),
      k_min:1,max_shared_ancilla:0,flags_per_ancilla:$n("spaceFlags"),css:$("spaceCss").checked,
      bridge_qubits:Number(method==="bridge" || method==="mixed"),
      synth:{engine:"space",method,d_min:$n("dMin")}};
  }
  const synth=synthesizing();
  const req={mode:synth?"synth":"place", graph:hardware.graph.id,el:hardware.el,
    css:!$("css").disabled && $("css").checked, max_shared_ancilla:$n("maxSharedAncilla"),
    flags_per_ancilla:$n("flags"),bridge_qubits:!$("treeField").hidden ? $n("extra") :
      !$("bridgeField").hidden ? Number($("bridges").value) : 0,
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
    req.place_method=selectedMethod();
    req.matrix=$("matrix").value;
    if(req.matrix==="custom") {
      req.matrix_text=$("matrixText").value.trim();
      if (!req.matrix_text) throw Error("Enter a Pauli matrix.");
    }
    if(req.matrix===automatic) Object.assign(req,{auto_k_min:$n("kMin"),auto_d_min:$n("dMin"),...autoLimits()});
  }
  return req;
}

function solve() {
  let request;
  try {request=searchRequest();} catch(e){error(e);return;}
  if(request.matrix_text) {
    const problem=capacityProblem(request.matrix_text,hardware);
    if(problem) {error(Error(problem));return;}
  }
  const label=usingSpace() ? "SPACE · searching for d ≥ "+request.synth.d_min :
    request.mode==="synth" ? "Solving PCM and placement" : "Placing checks";
  return job(label,async(signal,update) => {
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
    if(request.matrix===automatic || request.matrix==="9-3-3")
      matrixSource=catalogSource(result.params?.matrix,result.params?.attribution);
    $("preparation").value="hardware";
    if(sweep) { lastResult.sweep=sweep; showSweep(sweep); }
    protocolsForPoint();
    if(result.synth?.timed_out) notice("Time limit reached. Showing the placements completed before it expired.",false);
    else if(request.matrix===automatic && result.message) notice(result.message,false);
  },{reveal:true});
}

$("exportSearch").onclick=()=>{
  if (busy || !synthesizing() || !$("synthesis").reportValidity()) return;
  try {
    const request=searchRequest();
    const problem=increasing() && rangeProblem(sizeRange(hardware,request));
    if(problem) throw Error(problem);
    saveJSON(fileStem()+"-search.json",{schema:"EasyQECC-search-v1",request});
  } catch(e){ error(e); }
};

function buildInput(reveal=true) {
  return job("Preparing inputs",async (signal,update)=>{
    const p=candidate().p, method=preparation(), noise=formNoise();
    let boundary={inputBoundary,rounds:plan?.id==="flag-bridge"?[]:plan?.rounds??[]};
    if(method==="projected") {
      refreshProtocols();
      // A preview uses the same compiler as Extraction without committing
      // a plan or enabling Analysis. Edits to the schedule drop the draft.
      if(!plan && !projectionDraft) {
        update("Previewing the first extraction round");
        try {projectionDraft=await compilePlan(signal,update);}
        catch(e) {
          signal.throwIfAborted();
          // Keep Extraction accessible if the user must choose another order.
          notice("Projection preview unavailable. "+e.message+" Choose a different schedule in Extraction.");
        }
      }
      const source=plan??projectionDraft;
      if(source) boundary={id:source.id,strategy:source.strategy,inputBoundary:source.inputBoundary,
        alignment:source.alignment && {mode:source.alignment.mode},rounds:[source.rounds[0]]};
      update("Preparing the projection circuit");
    }
    const next=await workerTask(analysisURL,{type:"encoding",p,hw:hardware,plan:boundary,
      settings:{noise,preparation:method}},{label:"Input preparation",signal,budget:60000});
    signal.throwIfAborted();
    memories=pairMemories(next.encoders);
    for(const {axis,name} of memories) {
      for(const [prefix,suffix] of [["encoder","encoding.stim"],["stim","stim"],["cc","cc.stim"]]) {
        const control=$(prefix+axis);
        control.replaceChildren(icon("download"),name+" · "+axis+"."+suffix);
      }
    }
    prepared=next; probes=next.probes; inputChosen=true; inputBoundary=next.inputBoundary;
    if(plan && routedInput(method)) plan=withInputBoundary(plan);
    refreshProtocols();
  },{reveal});
}

function withInputBoundary(source) {
  const usual=source.id==="geher"?"geher":"routed";
  return inputBoundary===usual?source:{...source,inputBoundary};
}

async function compilePlan(signal,update) {
  const id=$("protocol").value, strategy=$("strategy").value;
  const group=$("alignReadout").checked;
  if($("protocol").selectedOptions[0]?.disabled) throw Error("Wait for a compatible protocol before planning.");
  if(id==="flag-bridge") checkAdaptiveInput(preparation(),$("adaptiveExit").value);
  let input=candidate();
  if (["routed","geher","flag-bridge"].includes(id)) {
    const request={mode:"plan",graph:hardware.graph.id,el:hardware.el,routes:input.p.routes};
    const out=await workerTask(solveURL,{type:"solve",request},{label:"Route compiler",signal,budget:15000});
    if(!out.layers) throw Error(out.message || "Missing circuit schedule.");
    input={...input,p:{...input.p,layers:out.layers}};
  }
  let next=await makePlan(input,hardware,id,strategy,signal);
  if(id==="flag-bridge") next.exit=$("adaptiveExit").value;
  signal.throwIfAborted();
  if(group) {
    update("Grouping resets and measurements");
    const p=candidate().p;
    const grouped=await workerTask(analysisURL,{type:"align",p,plan:next},
      {label:"Reset and measurement scheduling",signal});
    signal.throwIfAborted();
    next=verifyAlignment(hardware,p,next.stats,grouped);
  }
  return next;
}

function schedule() {
  job("Planning extraction",async (signal,update) => {
    if(!inputChosen) throw Error("Complete Encoding before planning extraction.");
    const reuse=preparation()==="projected" && projectionDraft?.id===$("protocol").value &&
      projectionDraft.strategy===$("strategy").value &&
      (projectionDraft.alignment?.mode==="reset-measure")===$("alignReadout").checked;
    const next=reuse?projectionDraft:await compilePlan(signal,update);
    signal.throwIfAborted();
    projectionDraft=null;
    plan=routedInput(preparation())?withInputBoundary(next):next;
    // Projection depends on round one. Boris can change the flag footprint.
    // The two Bridge protocols reuse the same physical input and verifier.
    if(preparation()==="projected" || plan.id==="boris") prepared=null;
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
  show("verificationRule",verificationCount(preparation())>0);
  $("preparationInfo").textContent={
    product:"Initialize individual qubits only. Some stabilizers can still be random. The first extraction round supplies a syndrome reference.",
    ideal:"Start with all checks and the chosen logical observables at +1. The ideal encoder has no noise, time or connectivity cost.",
    projected:"Prepare each data qubit and repeat the first extraction round once before the experiment. Its noisy readouts set a virtual Pauli frame. Keep every shot.",
    hardware:"Prepare the logical state using this chip’s connections. Encoding resets, gates and idle errors count toward LER and circuit distance.",
    "verified-once":"Prepare the encoded state on this chip and measure each known logical observable once. Include faults during verification.",
    verified:"Check each known logical observable twice after hardware encoding. The second pass favors different data sites. Both passes include noise.",
  }[preparation()];
  $("shotLabel").textContent=legacyScore() ? "Trials" : verificationCount(preparation()) ? "Attempts / basis" : "Shots / basis";
  show("trialHelp",adaptive);
  updateNoiseForm(plan);
  $("decoderInfo").textContent={
    flag:legacyScore()?"Use the first flags and second syndrome for lookup. Score once with ideal recovery.":
      "Use the first flags and repeat syndrome for lookup. Then correct final data bits using the fewest flips consistent with the measured checks.",
    bp:"Min-sum belief propagation for up to 20 iterations, followed by order-zero decoding if needed.",
    osd:"Order-zero decoding based on prior error probabilities, without belief propagation.",
    lut:"Lookup table weighted by your noise model. Uses up to two detector error events. A miss applies no correction.",
    "lut-bp":"Try the same two-event LUT first. Only patterns missing from the table go to BP + OSD-0.",
  }[$("decoder").value];
}
function settings() {
  const noise=formNoise();
  return {decoder:$("decoder").value,model:noise.model,shots:$n("shots"),seed:$n("seed"),noise,preparation:preparation()};
}
function restore(row) {
  if(busy) return;
  const s=row.settings;
  // A change of decoder or shot count clears the live estimate, but has no
  // effect on either Stim circuit or a matching distance result.
  if((files || distances.adaptive) && (JSON.stringify(s.noise)!==JSON.stringify(settings().noise) ||
      (s.preparation??"product")!==preparation())) clearDistances();
  prepared=null;
  $("preparation").value=s.preparation??"product";
  $("decoder").value=s.decoder;
  restoreNoise(s.noise);
  $("shots").value=s.shots; $("seed").value=s.seed;
  report=row.report;
  noiseInputs(); notice(""); render();
  $("lerPanel").scrollIntoView({block:"nearest"});
}
function sweepGrid(noise) {
  const selected=$("sweepCount").value;
  return sweepValues(noise,selected==="near" ? selected : Number(selected));
}
function refreshCurve() {
  const preset=["sd6","si1000"].includes($("noiseModel").value);
  show("sweepOptions",preset);
  show("sweepModels",!preset);
  show("curvePanel",preset);
  if(!preset) return;
  let s,grid;
  try {
    s=settings();
    grid=sweepGrid(s.noise);
  } catch(e) {
    $("sweepRange").textContent=e.message;
  }
  $("runSweep").disabled=!grid;
  const rows=matchingEstimates(history,s);
  if(grid) {
    const near=$("sweepCount").value==="near";
    // Keep the full history for resuming and for the wider view. Distant
    // points would put multiple 1% steps on the same pixel of the plot.
    if(near) for(const p of rows.keys()) if(!grid.includes(p)) rows.delete(p);
    const cached=grid.filter(p=>rows.has(p)).length;
    $("sweepRange").textContent=scientific(grid[0])+" – "+scientific(grid.at(-1))+
      (near?". Showing this grid only. Each step is 1% of the selected p.":".")+
      " Same budget per point."+(cached?" "+cached+" of "+grid.length+" saved.":"");
  }
  curve.render(curveData(rows,memories,plan),s?.noise.p,plan.name);
}
async function sample(s,signal,update) {
  const next=await workerTask(analysisURL,{type:"sample",p:candidate().p,plan:memoryPlan(),settings:s},
    {label:"Memory experiment",signal,onEvent:e=>update((legacyScore() ? "Trials" : memories[e.basis].name)+" · "+number(e.done)+" / "+number(s.shots))});
  signal.throwIfAborted();
  history=history.filter(row=>JSON.stringify(row.settings)!==JSON.stringify(s));
  history.unshift({settings:s,report:next});
  return next;
}
function analyze() {
  job("Estimating logical errors",async (signal,update)=>{
    report=await sample(settings(),signal,update);
  },{reveal:true});
}
function sweep() {
  job("Sweeping p",async (signal,update)=>{
    const s=settings(), anchor=s.noise.p, grid=sweepGrid(s.noise);
    const cached=matchingEstimates(history,s);
    // Score the selected p first and keep its report and distance results
    // in place. A cancelled worker cannot add a partial point to history.
    const ordered=[anchor,...grid.filter(p=>p!==anchor)];
    for(const [i,p] of ordered.entries()) {
      const label=(i+1)+" / "+grid.length+" · p = "+scientific(p);
      update(label);
      const result=cached.get(p)?.report??await sample(atProbability(s,p),signal,text=>update(label+" · "+text));
      if(p===anchor) {
        report=result;
        showAnalysis({...memoryPlan(),memories},report,history,restore);
        renderControls();
      }
      refreshCurve();
    }
  },{reveal:"curve"});
}
$("runSweep").onclick=()=>{
  if(!busy && step===4 && $("analysis").reportValidity()) sweep();
};
$("saveCSV").onclick=()=>download(fileStem()+"-ler.csv",curveCSV(curve.data()),"text/csv;charset=utf-8");
$("saveSVG").onclick=()=>download(fileStem()+"-ler.svg",curve.exportSVG(),"image/svg+xml");

function project(full) {
  const proof=codeRecord(candidate().p);
  return {schema:"EasyQECC-project-v1",hardware:{id:hardware.graph.id,label:graphName,el:hardware.el,vertices:hardware.ids},
    request:lastRequest,catalogSource:matrixSource,pcmMethod:candidate().pcmMethod,point:candidate().p,search:lastResult?.synth ?
      {stats:lastResult.synth.stats,counts:lastResult.synth.counts,elapsed_ms:lastResult.synth.elapsed_ms,
        sweep:lastResult.sweep} : importedSearch ?? null,
    ...(proof && !proof.error?{verifiedCode:proof}:{}),
    ...(full ? {plan,probes,history,distances,analysisPreparation:preparation()} : {}),
    ...(full && !plan && prepared?.projectionSchedule?{projectionSchedule:prepared.projectionSchedule}:{}),
    ...(full && step===4 && !$("curvePanel").hidden?{
      sweepGrid:$("sweepCount").value,...(curve.data()?{curve:curve.data()}:{})}:{})};
}
function fileStem() { return "easyqecc-"+basename(hardware.graph.id); }
function saveProject() {
  const data=project(true);
  if (step===4 && $("seed").checkValidity() && $("shots").checkValidity()) {
    data.sampling={decoder:$("decoder").value,shots:$n("shots"),seed:$n("seed")};
  }
  if (step>1 || inputChosen) {
    try { data.analysisNoise=formNoise(); }
    catch(e) { menu(false); error(e); return; }
  }
  saveJSON(fileStem()+"-project.json",data);
  menu(false);
}
async function getFiles(signal) {
  const noise=formNoise();
  if(!files) {
    const inputs=await workerTask(analysisURL,{type:"files",p:candidate().p,plan:memoryPlan(),
      settings:{noise,preparation:preparation()}},{label:"Stim export",signal,budget:30000});
    signal.throwIfAborted();
    files=inputs;
  }
  return files;
}
function withFiles(action) {
  job("Preparing Stim circuits",async signal=>action(await getFiles(signal),formNoise(),signal));
}
async function ccTask(data,label,signal,update) {
  update(label);
  const budget=data.type==="cc-adaptive"?(legacyScore()?1210000:2420000):610000;
  return workerTask(analysisURL,data,{label,signal,budget,onEvent:b=>{
    const decoder=b.metric==="decoder_failure";
    const memory=memories?.find(m=>m.axis===b.axis);
    if(b.type==="bounds") update((memory?memory.name+" · ":"")+(decoder?"Decoder failure":label)+" · "+b.lower_bound+
      (decoder?" ≤ w":" ≤ d")+(b.upper_bound==null?"":" ≤ "+b.upper_bound));
  }});
}
// A synthesized PCM already includes an exact logical Pauli. The catalogue
// and bundled codes supply their own distances. Never use the requested d_min
// or a distance copied from an imported project as a proof.
function codeRecord(p) {
  const proof=verified.get(p);
  if(proof) return proof;
  if(!p.d || !p.k) return;
  const method=p.distance_check;
  if(method==="exact-pauli") return {kind:"code",method,tool:lastRequest?.synth?.engine==="space" ? "EasyQECC SPACE" : "EasyQECC synthesis",
    status:"exact",distance:p.d,lower_bound:p.d,upper_bound:p.d,pauli:p.logical};
  if(method==="bundled" || method==="catalog") return {kind:"code",method,tool:"PCM library",
    status:"exact",distance:p.d};
}
function renderCode() {
  const p=candidate().p;
  if(step===1) {
    if(imported) $("loadedCode").textContent=codeLabel(p)+" · "+p.pcm.length+" checks";
    summary(list,index,lastResult,selectPoint);
    return;
  }
  $("context").replaceChildren(icon("chip"),el("span","",graphLabel()),pill(codeLabel(p),"accent"));
  if(step===2) codeParameters(p,codeRecord(p));
}

// The background worker follows the PCM across steps. Preparing an input
// and scheduling a fixed circuit can proceed independently of this check.
async function ensureCodeDistance() {
  const {p,layout}=candidate();
  if(!p.k || codeCheck || codeRecord(p)) return;
  const task=codeCheck=new AbortController();
  const previous=p.d;
  p.d=p.t=p.score=null;
  p.distance_check="unknown";
  if(layout) layout.catalog_distance=null;
  try {
    const proof=await ccTask({type:"cc-code",p},"Checking code distance",task.signal,message=>{
      if(step===2 && task===codeCheck) $("codeStatus").textContent=message;
    });
    task.signal.throwIfAborted();
    if(proof.status==="exact") {
      if(previous!=null && previous!==proof.distance) proof.previous=previous;
      p.d=proof.distance; p.t=Math.floor((p.d-1)/2); p.score=p.k*p.t*p.t/p.n;
      p.distance_check="distqldpc2";
      if(layout) layout.catalog_distance=p.d;
    }
    verified.set(p,proof);
  } catch(e) {
    if(task.signal.aborted) return;
    verified.set(p,{kind:"code",status:"unknown",error:e.message || "The check did not finish."});
  } finally {
    if(task===codeCheck) {
      codeCheck=null;
      refreshProtocols();
      renderCode();
      if(step===3) renderControls();
    }
  }
}

function distanceNoise() {
  try {return formNoise();} catch {return null;}
}
function canTestDistance(noise=distanceNoise()) {
  if(!noise) return false;
  if(noise.device) return true;
  return [noise.single_qubit,noise.two_qubit,noise.measurement,noise.reset,noise.idle,
    ...Object.values(noise.timing?.idle_for_full_wait??{})].some(x=>x>0);
}

$("computeDistance").onclick=()=>job("Checking circuit distance",async (signal,update)=>{
  if(plan.id==="flag-bridge") {
    const {result,stim,files:inputs}=await ccTask({type:"cc-adaptive",p:candidate().p,plan,hw:hardware,
      settings:{noise:formNoise(),preparation:preparation()}},"No-trigger path · full CC",signal,update);
    signal.throwIfAborted();
    if(result.skipped) {notice(result.skipped,false);return;}
    distances={adaptive:result};
    silentStim=stim;
    if(!legacyScore()) files=inputs;
    return;
  }
  const inputs=await getFiles(signal);
  if(!inputs.every(f=>hasFaults(f.stim))) {
    notice("Circuit distance needs positive fault rates. Edit the noise model in Encoding.",false);
    return;
  }
  for(const file of inputs) {
    const result=await ccTask({type:"cc-circuit",file},memories.find(m=>m.axis===file.axis).name+" · full CC",signal,update);
    signal.throwIfAborted();
    if(result.stim_sha256!==file.stim_sha256 || result.axis!==file.axis) throw Error("Circuit fingerprint mismatch.");
    distances={...distances,[file.axis]:result};
    if(file.axis==="A") showDistances({...memoryPlan(),memories},distances,formNoise(),true);
  }
});
$("saveDistances").onclick=()=>{
  const p=candidate().p;
  const result=distances.adaptive??{preparation:preparation(),noise:formNoise(),
    circuits:[distances.A,distances.B].filter(Boolean)};
  saveJSON(fileStem()+"-distances.json",{schema:"EasyQECC-distance-v1",n:p.n,k:p.k,pcm:p.pcm,
    code:codeRecord(p),version:result.circuits[0]?.version,...result});
};
$("silentStim").onclick=()=>download("no-trigger.cc.stim",solverStim(silentStim));
$("ccA").onclick=()=>withFiles(list=>download("A.cc.stim",solverStim(list[0].stim)));
$("ccB").onclick=()=>withFiles(list=>download("B.cc.stim",solverStim(list[1].stim)));
$("inspectEncoder").onclick=()=>{
  if(!$("encoderPreview").hidden) encoder.close();
  else withFiles(list=>encoder.open(list,hardware));
};
for(const [i,key] of ["A","B"].entries()) {
  $("silent"+key).onclick=()=>download(key+".no-trigger.cc.stim",solverStim(files[i].stim));
  $("encoder"+key).onclick=()=>step===2 ? download(key+".encoding.stim",prepared.encoders[i].stim) :
    withFiles(list=>download(key+".encoding.stim",encodingStim(list[i])));
}
$("stimA").onclick=()=>withFiles(list=>download("A.stim",list[0].stim));
$("stimB").onclick=()=>withFiles(list=>download("B.stim",list[1].stim));

// Resolve the basis by logical name. A can be Z memory on an imported PCM.
function openQasm(encoding) {
  const dialog=$("qasmDialog");
  const adaptive=!encoding && plan.id==="flag-bridge";
  let version=3;
  const choose=v=>{
    version=v;
    for(const n of [2,3]) $("qasm"+n).setAttribute("aria-pressed",String(v===n));
  };
  $("qasm2").disabled=adaptive;
  for(const n of [2,3]) $("qasm"+n).onclick=()=>choose(n);
  choose(3);
  show("qasmSchedule",!encoding);
  show("qasmPair",!adaptive || !legacyScore());
  if(!encoding) {
    $("qasmScheduleInfo").textContent=adaptive?
      "OpenQASM 3.0 preserves the conditional second sweep. Supply an encoded input and decode the measured flags and syndromes separately.":
      (plan.rounds.length===1?"One round.":"All "+plan.rounds.length+" rounds.")+" Supply the prepared data. The circuit ends before final data readout.";
    $("qasmExtraction").onclick=()=>{
      dialog.close();
      try {
        download(fileStem()+"-"+plan.id+"-extraction.qasm",extractionQasm(candidate().p,hardware,plan,version));
      } catch(e) {error(e);}
    };
  }
  if(!adaptive || !legacyScore()) {
    const local=preparation()==="product";
    $("qasmScope").textContent=encoding?(local?"Local initialization only":"Input preparation only"):"Full memory circuit";
    $("qasmScopeInfo").textContent=local?
      (encoding?"No encoder or stabilizer measurements. The data may still be outside the code space.":
        "Local initialization, extraction and readout. Round 1 establishes the syndrome reference."):encoding?
      (preparation()==="ideal"?"This ideal reference can use nonlocal gates.":"Stops at the prepared input, before extraction."):
      "Includes preparation, extraction and final data readout in the selected basis.";
    for(const [i,m] of memories.entries()) $("qasm"+m.pauli).onclick=()=>{
      dialog.close();
      job("Exporting OpenQASM",async signal=>{
        if(adaptive) {
          const text=adaptiveMemoryQasm(candidate().p,hardware,plan,formNoise(),preparation(),m,version);
          download(fileStem()+"-"+m.pauli+"-memory.qasm",text);
          return;
        }
        let file;
        if(step===2) file=prepared.encoders[i];
        else {
          const scheduled=(await getFiles(signal))[i];
          file=encoding?{...scheduled,stim:encodingStim(scheduled)}:scheduled;
        }
        const text=inputQasm(candidate().p,hardware,file,m,{version,full:!encoding,preparation:preparation()});
        download(fileStem()+"-"+m.pauli+(encoding?(local?"-product":"-encoding"):"-memory")+".qasm",text);
      });
    };
  }
  dialog.showModal();
}
$("planQasm").onclick=()=>openQasm(false);
$("inputQasm").onclick=()=>openQasm(true);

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
      const document=JSON.parse(await file.text());
      const data=document?.schema==="EasyQECC-distance-v1"?document.circuits:document;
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
$("saveEncoding").onclick=()=>saveJSON(fileStem()+"-encoding.json",{...project(false),
  schema:"EasyQECC-encoding-v1",...prepared,analysisPreparation:preparation(),analysisNoise:prepared.noise,
  vertices:hardware.ids,data:candidate().p.data,pcm:candidate().p.pcm});
$("savePlan").onclick=()=>{
  try {
    saveJSON(fileStem()+"-circuit.json",{...project(false),plan,
      analysisPreparation:preparation(),analysisNoise:formNoise()});
  } catch(e) {error(e);}
};
$("saveReport").onclick=()=>saveJSON(fileStem()+"-analysis.json",{...project(true),report});
$("run").addEventListener("click",e=>{
  if (!imported || step!==1) return;
  e.preventDefault();
  clearCode(); notice(""); updateForm(); render();
  scrollTo(0,0);
});
$("viewInput").onclick=()=>{
  $("encodingScroll").focus({preventScroll:true});
  $("encoderPanel").scrollIntoView({block:"start"});
};
$("next").onclick=()=>go(step+1);
$("viewDistance").onclick=()=>{
  go(3);
  $("distancePanel").scrollIntoView({block:"start"});
};
$("editEncoding").onclick=$("changeInput").onclick=()=>go(2);
for(const btn of all("#steps button")) btn.onclick=()=>go(Number(btn.dataset.step));
for(const [i,fn] of [solve,buildInput,schedule,analyze].entries()) $(forms[i+1]).onsubmit=e=>{
  e.preventDefault();
  if(!busy && step===i+1) fn();
};

async function parseGraph(id,el,signal) {
  const graph=await workerTask(solveURL,{type:"parseGraph",id,el},{label:"Graph reader",signal,budget:10000});
  return graphInfo(graph,el);
}
function installGraph(hw,label) {
  // Only trust catalogue metadata for an unchanged preset, including on import.
  hw.azure=graphs.find(g=>g.id===hw.graph.id && g.el===hw.el)?.azure;
  hardware=hw; graphName=label;
  installDevice(hw);
  const summary=$("deviceGraphNotes").querySelector("summary");
  summary.textContent="Topology and calibration";
  if(hw.azure) {
    const {target,kind,retired}=hw.azure;
    const vendor=target.split(".")[0];
    const ions=kind==="all-to-all";
    const source=el("a","","Azure target details");
    source.href="https://learn.microsoft.com/en-us/azure/quantum/provider-"+vendor;
    source.target="_blank";source.rel="noopener noreferrer";
    summary.textContent=retired ? "Retired target · connectivity" :
      ions ? "Azure Quantum · all-to-all" : "Azure Quantum · design topology";
    const text=ions ?
      "Any pair can interact. The ring is a schematic. Edges indicate gate access, with no timing or parallelism guarantee." :
      "Rigetti’s April 2026 topology diagram (p. 3) includes qubit 8. The separate 107-qubit Braket graph omits it.";
    const status=retired ? "IonQ has retired this target. Use it for historical comparisons only." :
      "Check your workspace for access. EasyQECC simulates locally without live calibration.";
    $("deviceGeometry").replaceChildren(el("code","",target)," · "+text+" "+status+" ",source);
    show("deviceGraphNotes",true);
  }
  noiseInputs();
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
  if(name==="method" || name==="task" || name==="engine") applyDefaults();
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
  if(preparation()==="projected" || plan?.id==="boris") prepared=null;
  clearPlan(); notice("");
  if(e.target.id==="protocol") {
    $("adaptiveExit").value=DATA_EXIT;
    setStrategy();
  } else scheduleHelp();
  render();
};
function analysisEdited(id) {
  report=null;
  if(id==="preparation") projectionDraft=null;
  if(!["decoder","shots","seed"].includes(id)) { clearDistances(); prepared=null; }
  if(step===2) {
    inputChosen=false;
    if(plan?.id==="flag-bridge" && (!adaptiveInput() || (legacyScore() && preparation()!=="ideal"))) clearPlan();
  }
  noiseInputs(); notice(""); render();
}
$("encoding").oninput=e=>{ if(!busy) analysisEdited(e.target.id); };
$("analysis").oninput=e=>{
  if(busy) return;
  if(e.target.id==="sweepCount") refreshCurve();
  else analysisEdited(e.target.id);
};
$("restore").onclick=()=>{
  resetCustom();
  analysisEdited("reset");
};
$("help").onclick=()=>$("guide").showModal();
for(const b of all(".close")) b.onclick=()=>b.closest("dialog").close();
const menu=open=>{ $("menu").hidden=!open; $("more").setAttribute("aria-expanded",open); };
$("more").onclick=()=>menu($("menu").hidden);
$("methodCredits").onclick=()=>{
  menu(false);
  $("more").focus({preventScroll:true});
  const active=candidate();
  const protocol=active && protocols(active).find(p=>p.id===$("protocol").value);
  openReferences({step,imported,hasPoint:!!active,method:active?.pcmMethod || selectedMethod() || "direct",
    types:active ? kinds(active.p) : [],routes:active?.p.routes,place:!synthesizing(),source:matrixSource,
    catalog:!imported && !synthesizing() && [automatic,"9-3-3"].includes($("matrix").value),
    preparation:preparation(),protocolName:protocol?.name,
    sources:protocol ? extractionReferences(protocol,kinds(active.p)) : [],
    strategy:$("strategy").value,decoder:$("decoder").value,noise:$("noiseModel").value,
    autoIdle:$("autoIdle").checked});
};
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
function openPlacement(text) {
  return job("Checking placement",async signal=>{
    const data=JSON.parse(text);
    const restored=await importPlacement(data,graphs,parseGraph,signal);
    signal.throwIfAborted();
    clearCode();
    installGraph(restored.hw,restored.label);
    list=restored.list; imported=true;
    // Round-trip the source of a checked, single-placement browser project.
    // This is export metadata only. Do not populate a new solve, attach a
    // different graph's search, or display imported counts as a live run.
    if(data.schema==="EasyQECC-project-v1" && !data.witnesses &&
       ["place","synth"].includes(data.request?.mode) && data.request.el===restored.hw.el) {
      lastRequest=data.request;
      if(lastRequest.mode==="synth" && data.search && typeof data.search==="object") {
        const {stats,counts,elapsed_ms,sweep}=data.search;
        importedSearch={stats,counts,elapsed_ms,sweep};
      }
    }
    matrixSource=catalogSource(data.catalogSource?.id,data.catalogSource?.attribution);
    step=1; protocolsForPoint();
    let message="Placement loaded and checked.";
    // Restore compatible choices, then rebuild from the validated placement.
    const preview=data.analysisPreparation==="projected"?data.projectionSchedule:null;
    const protocolId=data.plan?.id??preview?.protocol, strategy=data.plan?.strategy??preview?.strategy;
    $("alignReadout").checked=data.plan?data.plan.alignment?.mode==="reset-measure":preview?.align===true;
    if (protocolId) {
      const saved=protocols(candidate()).find(o=>o.id===protocolId && (!o.disabled ||
        (protocolId==="flag-bridge" && !candidate().p.d)));
      if(saved?.options.some(([id])=>id===strategy)) {
        $("protocol").value=saved.id;
        setStrategy();
        $("strategy").value=strategy;
        scheduleHelp();
      }
      if($("alignReadout").checked) message+=" Reset and measurement grouping enabled.";
    }
    // Restore validated experiment settings only. Never import past results or a gate list.
    const start=savedPreparation(data)??"hardware";
    $("preparation").value=Object.hasOwn(preparationLabels,start)?start:"product";
    inputBoundary=(data.plan?.inputBoundary??data.inputBoundary??protocolId)==="geher"?"geher":"routed";
    if(protocolId==="flag-bridge" && start==="ideal" && (data.plan.exit??IDEAL_EXIT)===IDEAL_EXIT) {
      $("adaptiveExit").value=IDEAL_EXIT;
      message+=" Legacy ideal recovery restored.";
    }
    scheduleHelp();
    const noise=data.report?.noise ?? data.analysisNoise;
    noiseInputs();
    if (noise) {
      try { restoreNoise(noise); noiseInputs(); message+=" Noise settings restored."; }
      catch { message+=" Invalid noise settings were ignored."; }
    }
    const sampling=data.report??data.sampling;
    if(["3","5","9","near"].includes(data.sweepGrid)) $("sweepCount").value=data.sweepGrid;
    if(sampling) {
      // A fresh tab otherwise replaces the chosen decoder with BP and the
      // sampling budget with 10k. Importing a file never starts sampling.
      const {decoder,shots,seed}=sampling;
      const flag=$("protocol").value==="flag-bridge";
      const supported=Array.from($("decoder").options).some(o=>o.value===decoder) &&
        (flag ? decoder==="flag" : decoder!=="flag");
      const valid=(id,v)=>Number.isSafeInteger(v) && v>=Number($(id).min) && v<=Number($(id).max);
      if(supported && valid("shots",shots) && valid("seed",seed)) {
        if(!flag) $("decoder").value=decoder;
        $("shots").value=shots;
        $("seed").value=seed;
        noiseInputs();
        message+=" Decoder, shot count and seed restored.";
      } else message+=" Check the decoder, shot count and seed before estimating LER.";
    }
    notice(message+" Continue to Encoding to prepare the input.",false); scrollTo(0,0);
  });
}
upload("load","openProject",16000000,openPlacement);

function graphMenu() {
  const featured=["grid-5x5","ibm-heavyhex-27","google-sycamore-23"];
  const groups=new Map(["Featured","Hardware","Azure Quantum","Square grids","Other grids","Triangular & Trihex","Other graphs","Historical hardware"]
    .map(label=>{const group=el("optgroup");group.label=label;return [label,group];}));
  const ordered=featured.map(id=>graphs.find(g=>g.id===id)).concat(graphs.filter(g=>!featured.includes(g.id)));
  for(const {id,label,azure} of ordered) {
    // Keep the old rectangular preset's ID for previously exported projects.
    const group=azure ? (azure.retired?"Historical hardware":"Azure Quantum") :
      id==="iqm-garnet-20" ? "Other grids" :
      featured.includes(id) ? "Featured" : /^(ibm|iqm|rigetti|google)-/.test(id) ? "Hardware" :
      /^grid-(\d+)x\1$/.test(id) ? "Square grids" : id.startsWith("grid") ? "Other grids" :
      id.startsWith("tri") ? "Triangular & Trihex" : "Other graphs";
    const display=azure ? label+" ("+azure.qubits+"q)" :
      id==="rigetti-cepheus-1-108q" ? label+" · Braket (107q)" : label;
    groups.get(group).append(new Option(display,id));
  }
  const grids=groups.get("Square grids");
  grids.replaceChildren(...[...grids.children].sort((a,b)=>a.value.localeCompare(b.value,"en",{numeric:true})));
  $("graph").replaceChildren(...groups.values());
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
  const response=await fetch(new URL("./graphs.json?v=azure1",import.meta.url));
  if(!response.ok) throw Error("Could not load the hardware graph collection. Reload to retry.");
  graphs=await response.json();
  graphMenu();
  const params=new URLSearchParams(location.search);
  const example=$("offlineExample");
  if(example || params.get("demo")==="boris") {
    if(example) await openPlacement(example.textContent);
    else {
      const res=await fetch(new URL("./examples/boris.json?v=prep1",import.meta.url));
      if(!res.ok) throw Error("The Boris example could not load. Reload to retry.");
      // Use the normal import checks. Build both the encoder and the
      // extraction schedule from the placement, without cached results.
      const record=await res.json();
      record.analysisPreparation="verified";
      record.analysisNoise={model:"si1000",p:0.001};
      record.plan={id:"boris",strategy:"joint",alignment:{mode:"reset-measure"}};
      await openPlacement(JSON.stringify(record));
    }
    if(candidate()) {
      $("decoder").value="lut-bp";
      go(2);
      return;
    }
  }
  if(params.get("engine")==="sat") $("engine").value="sat";
  const method=params.get("method");
  if(methods.includes(method)) $("synthesis").elements.method.value=method;
  const desired=params.get("graph");
  await chooseGraph(graphs.some(g=>g.id===desired) ? desired : "grid-5x5");
}
init().catch(error);

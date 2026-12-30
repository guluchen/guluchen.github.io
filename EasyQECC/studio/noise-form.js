import { $, el, enableGroup, show } from "./ui.js";
import { defaults } from "../memory-noise.js?v=20261223-placement1";
import { durations, defaultCustom, gateNames, physicalRates, validateRates, pLimits } from "./noise.js?v=device1";
import { scientific, shiftDecade } from "./probability.js?v=curve1";
import { isDevice } from "./device-noise.js?v=device1";
import { formDevice, restoreDevice, setupDeviceForm, updateDevice } from "./device-form.js?v=device1";

const operations=Object.keys(durations);
const names={single_qubit:"1Q gate",two_qubit:"2Q gate",reset:"Reset",measurement:"Readout",
  idle:"Idle",resonator_idle:"Resonator",S_DAG:"S†",H_YZ:"H_YZ"};
const n=id=>$(id).valueAsNumber;
const customTiming=()=>$("noiseModel").value==="custom" && $("autoIdle").checked;
const fields=["p",...operations,"idle"];

function stepValue(change) {
  const value=n("p"), next=shiftDecade(value,change);
  return next>0 && next!==value && next<=Number($("p").max)?next:null;
}

function adjustP(change) {
  const input=$("p"), next=stepValue(change);
  if(next==null || input.matches(":disabled")) return;
  input.value=String(next);
  input.dispatchEvent(new Event("input",{bubbles:true}));
}

function refreshNumbers() {
  for(const id of fields) {
    const value=n(id), label=$(id+"Scientific");
    label.textContent=Number.isFinite(value) && value>=0 ? scientific(value,8) : "";
    label.classList.toggle("long",label.textContent.length>11);
    label.parentNode.classList.toggle("formatted",!!label.textContent);
  }
  $("pLower").disabled=$("p").disabled || stepValue(-1)==null;
  $("pHigher").disabled=$("p").disabled || stepValue(1)==null;
}

export function setupNoiseForm() {
  setupDeviceForm();
  // Keep the actual numeric controls for decimal entry, validation and
  // project restore. Only the resting label is typeset and rounded.
  for(const id of fields) {
    const input=$(id), wrapper=el("span","probability-input");
    const label=el("span","probability-number");
    label.id=id+"Scientific";
    label.setAttribute("aria-hidden","true");
    input.replaceWith(wrapper);
    wrapper.append(input,label);
  }
  $("pLower").onclick=()=>adjustP(-1);
  $("pHigher").onclick=()=>adjustP(1);
  $("pControl").addEventListener("keydown",e=>{
    if(e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !["ArrowLeft","ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    adjustP(e.key==="ArrowLeft"?-1:1);
  });
  $("gateTimes").addEventListener("invalid",()=>{ $("gateTimes").open=true; },true);
  for (const op of gateNames) {
    const input=el("input");
    Object.assign(input,{id:"ns_"+op,type:"number",min:"0",step:"any",inputMode:"decimal"});
    input.setAttribute("aria-label",op+" duration override in ns");
    $("gateTimeFields").append(el("label","",names[op]??op,input));
  }
}

export function formNoise() {
  const model=$("noiseModel").value;
  if (isDevice(model)) return formDevice();
  if (model!=="custom") return physicalRates(model,n("p"));
  const custom=Object.fromEntries(operations.map(k=>[k,n(k)]));
  if (customTiming()) {
    const overrides_ns={};
    for (const op of gateNames) {
      const field=$("ns_"+op);
      if (field.validity.badInput || field.value!=="") overrides_ns[op]=field.valueAsNumber;
    }
    custom.timing={coherence_us:n("coherenceUs"),overrides_ns,
      durations_ns:Object.fromEntries(operations.map(k=>[k,n("duration_"+k)]))};
  } else custom.idle=n("idle");
  return physicalRates(model,null,custom);
}

export function restoreNoise(raw) {
  const noise=validateRates(raw);
  if (isDevice(noise.model)) return restoreDevice(noise);
  $("noiseModel").value=noise.model ?? "custom";
  if (noise.p!=null) $("p").value=noise.p;
  if ($("noiseModel").value!=="custom") return;
  for (const key of operations) $(key).value=noise[key];
  const t=noise.timing;
  $("autoIdle").checked=!!t;
  if (t) {
    $("coherenceUs").value=t.coherence_us;
    for (const k of operations) $("duration_"+k).value=t.durations_ns[k];
    for (const op of gateNames) $("ns_"+op).value=t.overrides_ns[op]??"";
    $("gateTimes").open=Object.keys(t.overrides_ns).length>0;
  } else $("idle").value=noise.idle;
}

export function resetCustom() {
  restoreNoise(defaultCustom());
  $("idle").value=defaults.idle;
}

function preview(noise) {
  const card=$("noisePreview"), t=noise.timing;
  const entries=t ? Object.entries(t.idle_for_full_wait) :
    [...operations,"idle","resonator_idle"].filter(k=>noise[k]!=null).map(k=>[k,noise[k]]);
  const grid=el("div","probabilities");
  for(const [key,p] of entries) {
    const val=el("strong","",scientific(p));
    val.dataset.probability=String(p);
    val.title=String(p);
    grid.append(el("div","",el("span","",names[key]??key),val));
  }
  const title=t ? "Idle during a full wait" : "Error probabilities";
  card.replaceChildren(el("strong","",title),grid);
  if (t) card.append(el("small","","1 − exp(−t/T). Shorter gates incur idle noise only for the remaining wait."));
}

const extractionGates=new WeakMap();
function describeGates(plan) {
  if (!plan) return "";
  if (!extractionGates.has(plan)) {
    const used=new Set();
    for (const round of plan.rounds) for (const layer of round) for (const {op} of layer) used.add(op);
    const list=gateNames.filter(op=>used.has(op)).map(op=>names[op]??op);
    extractionGates.set(plan,list.length?"Gates in this extraction plan · "+list.join(", "):"");
  }
  return extractionGates.get(plan);
}

export function updateNoiseForm(plan) {
  const model=$("noiseModel").value, custom=model==="custom", timed=customTiming();
  const preset=model==="sd6" || model==="si1000";
  enableGroup("pField",preset);
  $("pLabel").textContent=model==="si1000"?"CZ error probability p":"Error probability p";
  $("p").max=pLimits[model]??0.5;
  refreshNumbers();
  enableGroup("rates",custom);
  enableGroup("coherenceField",timed);
  enableGroup("fixedIdle",custom && !timed);
  enableGroup("gateTimes",timed);
  if (timed) $("plannedGates").textContent=describeGates(plan);
  $("operations").classList.toggle("timed",timed);
  for(const f of $("operations").querySelectorAll("[data-timed]")) {
    f.hidden=!timed;
    if (f.tagName==="INPUT") f.disabled=!timed;
  }
  for(const op of gateNames) {
    const base=op.startsWith("C")?"two_qubit":"single_qubit";
    $("ns_"+op).placeholder=$("duration_"+base).value;
  }
  $("noiseInfo").textContent={
    sd6:"Standard depolarizing. CX gates, single-qubit gates, resets, readouts and idle steps use p. Basis changes count as gates.",
    si1000:"Superconducting model. CZ gates use p. Readout or reset adds a 2p resonator channel once per layer to every other live qubit, even during gates.",
    custom:(timed?"Tap a rate to edit its decimal value. Each layer lasts as long as its longest operation.":
      "Set a fixed idle probability for each unused live qubit per layer.")+
      (plan?.id==="geher" ? " The planned CZ circuit uses the Gehér reset and readout channels." : ""),
    noiseless:"All physical error probabilities are zero. This gives an ideal baseline.",
  }[model]??"";
  updateDevice();
  const box=$("noisePreview");
  show("noisePreview",preset || timed);
  box.classList.remove("invalid");
  $("coherenceUs").setCustomValidity("");
  if (preset || timed) {
    try { preview(formNoise()); }
    catch(e) {
      box.classList.add("invalid");
      box.textContent=e.message;
      // Leave native validation on invalid inputs such as blank fields.
      if (timed && !$("rates").querySelector(":invalid")) $("coherenceUs").setCustomValidity(e.message);
    }
  }
}

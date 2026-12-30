import { $, el, show, enableGroup, download } from "./ui.js";
import { checkDevice, deviceModels, deviceNames, deviceRates, isDevice } from "./device-noise.js?v=device1";
import { scientific } from "./probability.js?v=curve1";

let hardware=null;
const assumptions=["deviceReset","deviceResetNs","deviceReadoutNs"];
const model=()=>$("noiseModel").value;

export function installDevice(hw) {
  hardware=hw;
  const menu=$("noiseModel"), prior=model();
  for(const o of Array.from(menu.options)) if(isDevice(o.value)) o.remove();
  // Require the actual preset. A modified user graph may have the same size.
  const ids=deviceModels(hw.graph.id).filter(id=>{
    try { checkDevice(deviceRates(id),hw); return true; }
    catch { return false; }
  });
  for(const id of ids) menu.add(new Option(deviceNames[id],id),menu.querySelector('[value="custom"]'));
  menu.value=isDevice(prior) && !ids.includes(prior)?"sd6":prior;
  show("deviceGraphNotes",!!ids.length);
  $("deviceGeometry").textContent=ids.length?deviceRates(ids[0]).device.geometry:"";
  if(!ids.includes(prior)) setAssumptions({});
}

function setAssumptions(a) {
  $("deviceReset").value=a.reset_error??0;
  $("deviceResetNs").value=a.reset_ns??0;
  $("deviceReadoutNs").value=a.readout_ns??0;
  $("emeraldFit").checked=!!a.effective_100ns;
  $("medianFill").checked=!!a.median_fill;
}

export function restoreDevice(noise) {
  checkDevice(noise,hardware);
  if(!Array.from($("noiseModel").options).some(o=>o.value===noise.model))
    throw Error("Select the corresponding device first.");
  $("noiseModel").value=noise.model;
  setAssumptions(noise.assumptions);
}
export function formDevice() {
  const id=model();
  const [reset_error,reset_ns,readout_ns]=assumptions.map(k=>$(k).valueAsNumber);
  const noise=deviceRates(id,{assumptions:{reset_error,reset_ns,readout_ns,
    effective_100ns:id==="emerald-20261230" && $("emeraldFit").checked,
    median_fill:id==="cepheus-20261230" && $("medianFill").checked}});
  checkDevice(noise,hardware);
  return noise;
}
export function setupDeviceForm() {
  // Values are assumptions for one profile. Avoid carrying them into a
  // different device or into the other Cepheus calibration period.
  $("noiseModel").addEventListener("input",()=>setAssumptions({}));
  $("deviceAssumptions").addEventListener("invalid",()=>{ $("deviceAssumptions").open=true; },true);
  $("saveDevice").onclick=()=>{
    if(!assumptions.every(id=>$(id).reportValidity())) return;
    const noise=formDevice();
    download("easyqecc-"+noise.model+"-noise.json",JSON.stringify(noise,null,2)+"\n","application/json");
  };
}

function stat(values) {
  const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
  const i=Math.floor(sorted.length/2);
  const median=sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;
  return scientific(median,4);
}

export function updateDevice() {
  const id=model(),active=isDevice(id);
  enableGroup("deviceNoise",active);
  if(!active) return;
  const emerald=id==="emerald-20261230", december=id==="cepheus-20261230";
  enableGroup("fitField",emerald);
  show("fitNote",emerald);
  enableGroup("imputeField",december);
  // Keep the source visible even if the user temporarily clears an input.
  const {device:d,timing}=deviceRates(id,{assumptions:{effective_100ns:emerald && $("emeraldFit").checked}});
  const t=timing.durations_ns;
  $("noiseInfo").textContent=d.kind==="snapshot"?
    d.source+" · "+d.as_of+" · Historical Pauli approximation.":
    d.source+" · Uniform approximation across the selected graph.";
  const stats=el("div","probabilities");
  for(const [title,values] of [
    ["1Q parallel",d.sites.map(s=>s.simultaneous)],["CZ",Object.values(d.cz)],
    ["Readout",d.sites.map(s=>s.readout)],["1Q isolated",d.sites.map(s=>s.isolated)]]) {
    if(values.some(Number.isFinite))
      stats.append(el("div","",el("span","",title),el("strong","",stat(values))));
  }
  const timingText=emerald ? (t.two_qubit?"CZ 100 ns fit · 1Q duration unknown":"1Q and CZ durations unknown · Gate waits omitted"):
    "1Q "+t.single_qubit+" ns · CZ "+t.two_qubit+" ns · "+
    (december?"April times applied to December":id==="garnet-20261230"?"Literature estimates":"April medians");
  $("devicePreview").replaceChildren(
    el("strong","",d.kind==="snapshot"?"Median modeled errors":"Modeled probabilities"),stats,
    el("small","",timingText),
    el("small","",d.kind==="snapshot"?"Simulation uses each site and CZ pair.":"Converted from published median errors."));
  const note=december?($("medianFill").checked?
    "Same-snapshot medians replace 9 unreliable 1Q sites and 9 CZ pairs when used. ":
    "Use of 9 unreliable 1Q sites or 9 CZ pairs blocks estimation. "):d.exceptions.join(" ");
  const override=assumptions.some(id=>$(id).valueAsNumber!==0);
  $("calibrationNote").textContent=[note,override?
    "Using edited assumptions for reset error and reset/readout times. Readout flips are included.":
    "Reset error and reset/readout times default to 0 by assumption. Readout flips are included."].filter(Boolean).join(" ");
  const sources=$("deviceSources");
  sources.replaceChildren(...[d.missing,d.geometry,d.timing,d.reference!==d.source?d.reference:null,
    d.conversion,d.readout,d.idle,...d.exceptions].filter(Boolean).map(x=>el("small","",x)));
  for(const [name,href] of d.links)
    sources.append(Object.assign(el("a","",name+" ↗"),{href,target:"_blank",rel:"noopener noreferrer"}));
}

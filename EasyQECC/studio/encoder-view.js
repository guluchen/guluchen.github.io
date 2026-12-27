import { $, el, show, svg, rate, note } from "./ui.js";
import { coordsFor } from "./graph.js?v=enc1";
import { edgeKey } from "../hardware.js?v=20261223-placement1";
import { encodingStim } from "./analysis.js?v=verify1";

function stateSummary(encoders,verified) {
  const detail=el("details","input-state",el("summary","","State before correction"));
  const rows=encoders.map(e=>e.input_state);
  if(!rows.some(Boolean)) {
    detail.append(note("This estimate covers up to 18 verification bits, check rows and logical observables combined. You can still run the full memory experiment in Analysis."));
    return detail;
  }
  detail.append(note(verified?"Predictions among accepted inputs, before any syndrome extraction.":"Predictions for all inputs, before any syndrome extraction."));
  const table=el("table","",el("thead","",el("tr","",el("th","","State"),el("th","","A"),el("th","","B"))));
  const body=el("tbody","");
  for(const [key,label] of [["target","Target state"],["nonzero_syndrome","Nonzero syndrome"],["wrong_in_codespace","Wrong logical value in code space"]]) {
    const tr=el("tr","",el("th","",label));
    for(const row of rows) {
      const v=row?.[key];
      const value=v==null?"—":v>0 && v<1e-6?(v*100).toPrecision(3)+"%":rate(v);
      tr.append(el("td","",value));
    }
    body.append(tr);
  }
  table.append(body);
  detail.append(table,note("A nonzero syndrome may still be correctable. A wrong logical value inside the code space passes all stabilizer checks. These ideal probes are for diagnosis only. They never affect acceptance or decoding."));
  if(rows.some(v=>!v))detail.append(note("The dash marks a basis above the 18-bit diagnostic limit."));
  return detail;
}

export function inputSummary(prepared,hw) {
  const box=$("preparationPreview");
  if(!prepared) {
    box.replaceChildren(note("Build the input to see both logical bases and the preparation cost."));
    return;
  }
  const method=prepared.preparation;
  const grid=el("div","input-pair");
  const verified=!!prepared.encoders[0].encoding?.verification;
  for(const file of prepared.encoders) {
    const {axis,axes,logicals,encoding:e}=file;
    const label=/^X+$/.test(axes)?"X basis":/^Z+$/.test(axes)?"Z basis":"Product basis";
    const cell=el("div","input-basis",el("b","",axis+" · "+label));
    if(verified) {
      const a=file.acceptance;
      cell.append(el("small","","Predicted acceptance"),el("strong","acceptance",a==null?"Estimate in Analysis":rate(a)));
      if(file.cost) {
        const c=file.cost;
        cell.append(el("small","",c.attempts_per_accept.toFixed(3)+" attempts per accepted input"),
          el("small","",c.two_qubit_per_accept.toFixed(1)+" "+e.native+" · "+c.layers_per_accept.toFixed(1)+
          " layers per accepted input"+(c.ns_per_accept!=null?" · "+(c.ns_per_accept/1000).toFixed(2)+" µs":"")));
      }
    }
    cell.append(el("small","logical-label","Target logical "+(logicals.length===1?"observable":"observables")),
      ...logicals.map(w=>el("code","","+"+w)));
    if(verified) {
      const checks=e.verification.checks;
      const detail=el("details","verification-checks",el("summary","",e.verification.detectors+" verification bits"));
      for(const c of checks) {
        const kind=c.kind==="cat"?"Ancilla tree":"Routed parity";
        detail.append(el("small","","Pass "+c.pass+" · L"+(c.logical+1)+" · "+kind),
          el("code","","+"+c.word),el("small","","Read sites "+c.sites.map(q=>hw.ids[q]).join(", ")));
      }
      for(const [i,s] of (e.verification.screen??[]).entries()) {
        detail.append(el("small","","L"+(i+1)+" · "+s.candidates+" candidate checks · "+
          s.after+" of "+s.conflicts+" ambiguous fault signatures missed"+
          (s.before>s.after?" (down from "+s.before+")":"")));
      }
      cell.append(detail);
    }
    grid.append(cell);
  }
  box.replaceChildren(grid,note("A and B are separate experiments. Each Pauli string follows PCM column order."));
  if(verified) {
    box.append(note("Each attempt completes all verification passes. Cost includes retries and excludes controller delay. Check circuit distance in Extraction."));
    if(prepared.encoders.some(e=>e.encoding.verification.screen?.some(s=>s.after)))
      box.append(el("p","caution","Some encoder faults can still mimic a data error. Inspect the verification bits above and check circuit distance."));
  }
  else if(method==="projected") box.append(note("The projection circuit will use a copy of the first extraction round. No attempts are discarded."));
  else if(method==="product") box.append(note("The input enters the code space during the first extraction round. No separate encoder runs."));
  else if(method==="ideal") box.append(note("The reference input has no physical preparation cost."));
  else box.append(note("All preparations are kept. Check circuit distance in Extraction and estimate logical error rates in Analysis."));
  if(prepared.encoders[0].encoding)box.append(stateSummary(prepared.encoders,verified));
}

// Parse physical gates only. Idle error locations in the transcript
// must never highlight a wire as active or suggest an extra coupler.
function layerMap(hw,layers,helpers) {
  const map=$("encodingMap"),{points,radius:r}=coordsFor(hw,320,260);
  const nodes=new Map(),links=new Map(),temporary=new Set(helpers);
  const ops=layers.map(layer=>layer.trim().split("\n").filter(s=>/^(?:R|M|H|H_YZ|X|S|S_DAG|CX|CZ)(?:\([^)]*\))? /.test(s))
    .map(s=>s.split(" ").slice(1).map(Number)));
  const reset=new Set(ops.flat(2));
  map.replaceChildren();
  for(const layer of ops) for(const [a,b] of layer) {
    if(b==null || links.has(edgeKey(a,b))) continue;
    const [x1,y1]=points[a], [x2,y2]=points[b];
    const line=svg("line",{x1,y1,x2,y2});
    links.set(edgeKey(a,b),line);
    map.append(line);
  }
  points.forEach(([x,y],q)=>{
    if(!reset.has(q)) {
      map.append(svg("circle",{cx:x,cy:y,r:r*.27,fill:"var(--edge)"}));
      return;
    }
    const group=svg("g",{transform:"translate("+x+","+y+")",class:temporary.has(q)?"helper":"data"});
    group.append(svg("title",{},"q"+q+" · Site "+hw.ids[q]+(temporary.has(q)?" · Temporary":" · Data")));
    group.append(svg("circle",{r}));
    if(r>=7) group.append(svg("text",{y:r*.31,"font-size":q<100?r*.93:r*.74},q));
    map.append(group);
    nodes.set(q,group);
  });
  return i=>{
    for(const active of map.querySelectorAll(".active")) active.classList.remove("active");
    for(const [a,b] of ops[i]) {
      nodes.get(a).classList.add("active");
      if(b!=null) {
        nodes.get(b).classList.add("active");
        links.get(edgeKey(a,b)).classList.add("active");
      }
    }
  };
}

// The displayed layers come from the same file used for CC, including
// physical basis changes and idle errors. No second client-side scheduler.
export function encoderView() {
  const slider=$("encodingTick"),inspect=$("inspectEncoder"),preview=$("encoderPreview");
  let viewed=null, layers, hw, basis, highlight;
  function selectLayer(value) {
    if(!viewed) return;
    const i=Math.max(0,Math.min(value-1,layers.length-1));
    slider.value=String(i+1);
    $("encodingPrev").disabled=i===0;
    $("encodingNext").disabled=i===layers.length-1;
    const verification=viewed[basis].encoding.verification;
    let end=verification?.first_layer;
    const check=i>=end && verification.checks.find(c=>i<(end+=c.layers));
    $("encodingLayer").textContent="Layer "+(i+1)+" of "+layers.length+" · Basis "+viewed[basis].axis+
      (check?" · Verification "+check.pass+" · L"+(check.logical+1):"");
    const lines=layers[i].trim().split("\n");
    $("encodingGates").textContent=($("encodingNoise").checked?lines:lines
      .filter(s=>!s.includes("(")||s.startsWith("M(")).map(s=>s.replace(/^M\([^)]+\)/,"M"))).join("\n");
    $("encodingGates").scrollTop=0;
    highlight(i);
  }
  function selectBasis(i) {
    if(!viewed) return;
    basis=i;
    for(const [index,key] of ["A","B"].entries()) $("showEncoder"+key).setAttribute("aria-pressed",index===i);
    const file=viewed[i];
    layers=encodingStim(file).split("TICK\n").slice(0,-1);
    slider.max=String(layers.length);
    const helpers=file.encoding.helpers;
    highlight=layerMap(hw,layers,helpers);
    const wire=q=>hw.ids[q]===q?"q"+q:"q"+q+" (site "+hw.ids[q]+")";
    $("encodingWires").textContent="Temporary wires · "+(helpers.length?helpers.map(wire).join(", "):"None")+
      ". Numbers in Stim are zero-based wire indices.";
    selectLayer(1);
  }
  $("showEncoderA").onclick=()=>selectBasis(0);
  $("showEncoderB").onclick=()=>selectBasis(1);
  $("encodingPrev").onclick=()=>selectLayer(slider.valueAsNumber-1);
  $("encodingNext").onclick=()=>selectLayer(slider.valueAsNumber+1);
  slider.oninput=()=>selectLayer(slider.valueAsNumber);
  $("encodingNoise").onchange=()=>selectLayer(slider.valueAsNumber);
  function expand(yes) {
    preview.hidden=!yes;
    inspect.setAttribute("aria-expanded",yes);
    inspect.textContent=yes?"Hide gates":"View gates";
  }
  function close() {
    viewed=layers=hw=highlight=null;
    $("encodingMap").replaceChildren();
    $("encodingGates").textContent="";
    expand(false);
  }
  function open(files,hardware) {
    hw=hardware;viewed=files;
    selectBasis(0);
    expand(true);
  }
  function render(active,hw,files,report) {
    show("encoderPanel",active);
    if(viewed && (!active || viewed!==files)) close();
    const box=$("encodingSummary");
    box.replaceChildren();
    if(!active) return;
    const info=files??report?.runs;
    if(!info?.every(f=>f.encoding)) {
      box.append(el("small","","View the physical gates for each basis or run an analysis to see the preparation cost. No extra syndrome round is added."));
      return;
    }
    for(const [i,{encoding:e}] of info.entries()) {
      const primary=e.physical_pairs+" "+e.native+" · "+(e.locations.single_qubit??0)+" single-qubit gates";
      const t=e.timing;
      const duration=t.elapsed_ns!=null?" · "+Number((t.elapsed_ns/1000).toPrecision(5))+" µs":"";
      const extra=e.additional_sites.length?" · Extra sites "+e.additional_sites.map(q=>hw.ids[q]).join(", "):"";
      const details=e.locations.reset+" resets · "+t.layers+" layers · "+t.idle_locations+" waits"+duration;
      const v=e.verification;
      box.append(el("div","encoder-row",el("strong","",i?"B":"A"),el("div","",
        el("b","",primary),el("small","",details),
        ...(v?[el("small","",v.passes+" verification "+(v.passes===1?"pass":"passes")+" · "+v.detectors+" readouts included")]:[]),
        el("small","",e.helpers.length+" temporary wires · "+e.total_sites+" sites "+
          ($("main").dataset.step==="2"?"with current placement":"with extraction")+extra))));
    }
  }
  return {render,open,close};
}

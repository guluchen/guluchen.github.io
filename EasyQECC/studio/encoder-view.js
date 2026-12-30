import { $, el, show, svg, rate, note, button } from "./ui.js";
import { coordsFor } from "./graph.js?v=enc1";
import { edgeKey } from "../hardware.js?v=20261223-placement1";
import { encodingStim } from "./analysis.js?v=device1";
import { drawTrace, clearTrace } from "./circuit-trace.js?v=projection1";
import { targetState } from "./memory-bases.js?v=wires1";
import { scientific } from "./probability.js?v=curve1";

function localState(axes) {
  if(axes.length<=12 && !axes.includes("Y"))
    return "|"+axes.replaceAll("Z","0").replaceAll("X","+")+"⟩";
  if(new Set(axes).size===1)
    return "|"+({Z:"0",X:"+",Y:"+i"})[axes[0]]+"⟩⊗"+axes.length;
  return "Local +1 eigenstates";
}

function showInputCheck(result,pcm,memory) {
  show("inputCheck",!!result);
  if(!result) return;
  const {checks,logicals}=result;
  const n=checks.filter(v=>v===1).length;
  const inside=n===checks.length;
  const box=$("inputCheck");
  box.classList.toggle("outside",!inside);
  box.querySelector("summary").replaceChildren(
    el("strong","","Noiseless output · "+(inside?"Encoded":"Outside code space")),
    el("span","",n+"/"+checks.length+" stabilizers at +1"));
  const table=el("table","",el("thead","",el("tr","",
    el("th","","Operator"),el("th","","Pauli string"),el("th","","Expectation"))));
  const body=el("tbody","");
  function row(label,word,value) {
    body.append(el("tr",value===1?"":"unfixed",el("th","",label),el("td","",el("code","",word)),
      el("td","",value===1?"+1":String(value))));
  }
  checks.forEach((v,j)=>row("S"+(j+1),pcm[j],v));
  // Each displayed logical is a product of the raw logicals. The factors
  // use one Pauli basis per wire and the check requires every sign to be +1.
  memory.observables.forEach(({word,terms},j)=>
    row(memory.pauli+(j+1),word,terms.reduce((v,k)=>v*logicals[k],1)));
  table.append(body);
  const detail=$("inputCheckDetails");
  detail.replaceChildren(note("After preparation with noise removed, including any frame updates. The requested logical state needs +1 for every row. Noise can still change the result."));
  if(checks.includes(0)) detail.append(note("An expectation of 0 means a measurement gives +1 or −1 with equal probability."));
  detail.append(table);
}

function stateSummary(encoders,verified,memories) {
  const detail=el("details","input-state",el("summary","","State before correction"));
  const rows=encoders.map(e=>e.input_state);
  if(!rows.some(Boolean)) {
    detail.append(note("This estimate covers up to 18 verification bits, check rows and logical observables combined. You can still run the full memory experiment in Analysis."));
    return detail;
  }
  detail.append(note(verified?"Predictions among accepted inputs, before any syndrome extraction.":"Predictions for all inputs, before any syndrome extraction."));
  const table=el("table","",el("thead","",el("tr","",el("th","","State"),...memories.map(m=>el("th","",m.name)))));
  const body=el("tbody","");
  for(const [key,label] of [["target","Target state"],["nonzero_syndrome","Nonzero syndrome"],["wrong_in_codespace","Wrong logical value in code space"]]) {
    const tr=el("tr","",el("th","",label));
    for(const row of rows) {
      const v=row?.[key];
      const value=v==null?"—":key==="target"?rate(v):scientific(v);
      tr.append(el("td","",value));
    }
    body.append(tr);
  }
  table.append(body);
  detail.append(table,note("A nonzero syndrome may still be correctable. A wrong logical value inside the code space passes all stabilizer checks. These ideal probes are for diagnosis only. They never affect acceptance or decoding."));
  if(rows.some(v=>!v))detail.append(note("The dash marks a basis above the 18-bit diagnostic limit."));
  return detail;
}

export function inputSummary(prepared,hw,memories) {
  const box=$("preparationPreview");
  if(!prepared) {
    box.replaceChildren(note("Build the input to see both logical bases and the preparation cost."));
    return;
  }
  const method=prepared.preparation;
  const grid=el("div","input-pair");
  const verified=!!prepared.encoders[0].encoding?.verification;
  for(const [i,file] of prepared.encoders.entries()) {
    const {axes,encoding:e}=file, m=memories[i];
    const label=method==="product"?localState(axes):"Target "+targetState(m);
    const cell=el("div","input-basis",el("b","",m.name+" · "+label));
    const reference=prepared.noiseless[i];
    if(reference) {
      const n=reference.checks.filter(v=>v===1).length;
      cell.append(el("small",n===reference.checks.length?"fixed":"unfixed",
        "Noiseless · "+n+"/"+reference.checks.length+" stabilizers at +1"));
    }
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
    cell.append(el("small","logical-label","Logical "+(m.observables.length===1?"observable":"observables")),
      ...m.observables.map(({word},j)=>el("code","",m.pauli+(j+1)+"  +"+word)),
      el("small","logical-label","Physical readout"),el("code","",axes));
    const mapping=el("details","verification-checks memory-mapping",el("summary","", "Stim readout mapping"));
    mapping.append(note(m.axis+".stim · Raw observable indices start at 0."));
    m.raw.forEach((w,j)=>mapping.append(el("code","","obs["+j+"]  +"+w)));
    m.observables.forEach(({terms},j)=>mapping.append(el("code","",m.pauli+(j+1)+" = "+terms.map(t=>"obs["+t+"]").join(" ⊕ "))));
    cell.append(mapping);
    if(verified) {
      const checks=e.verification.checks;
      const detail=el("details","verification-checks",el("summary","",e.verification.detectors+" verification bits"));
      for(const c of checks) {
        const kind=c.kind==="cat"?"Ancilla tree":"Routed parity";
        detail.append(el("small","","Pass "+c.pass+" · obs["+c.logical+"] · "+kind),
          el("code","","+"+c.word),el("small","","Read sites "+c.sites.map(q=>hw.ids[q]).join(", ")));
      }
      for(const [i,s] of (e.verification.screen??[]).entries()) {
        detail.append(el("small","","obs["+i+"] · "+s.candidates+" candidate checks · "+
          s.after+" of "+s.conflicts+" ambiguous fault signatures missed"+
          (s.before>s.after?" (down from "+s.before+")":"")));
      }
      cell.append(detail);
    }
    grid.append(cell);
  }
  box.replaceChildren(grid,note("X memory and Z memory are separate tests of the same code. Each Pauli string follows PCM column order. Matching logical indices form a complementary pair."));
  if(verified) {
    box.append(note("Each attempt completes all verification passes. Cost includes retries and excludes controller delay. Check circuit distance in Extraction."));
    if(prepared.encoders.some(e=>e.encoding.verification.screen?.some(s=>s.after)))
      box.append(el("p","caution","Some encoder faults can still mimic a data error. Inspect the verification bits above and check circuit distance."));
  }
  else if(method==="projected") box.append(note(prepared.encoders[0].deferred?
    "Choose a compatible plan in Extraction to build the projection circuit.":
    "The projection circuit uses an extra copy of the first extraction round. Every shot is kept, including preparation faults."));
  else if(method==="product") box.append(note("Local initialization only. The first extraction round sets the syndrome reference. An individual shot can have negative stabilizer signs."));
  else if(method==="ideal") box.append(note("The reference input has no physical preparation cost."));
  else box.append(note("All preparations are kept. Check circuit distance in Extraction and estimate logical error rates in Analysis."));
  if(prepared.encoders[0].encoding && method!=="projected") box.append(stateSummary(prepared.encoders,verified,memories));
}

// Only gates touch the hardware map. An idle channel must never light a wire.
function layerMap(hw,ops,helpers) {
  const map=$("encodingMap"),{points,radius:r}=coordsFor(hw,320,260);
  const nodes=new Map(),links=new Map(),temporary=new Set(helpers);
  const activeWires=new Set(ops.flatMap(layer=>layer.flatMap(g=>g.target==null?[g.q]:[g.q,g.target])));
  map.replaceChildren();
  for(const layer of ops) for(const {q:a,target:b} of layer) {
    if(b==null || links.has(edgeKey(a,b))) continue;
    const [x1,y1]=points[a], [x2,y2]=points[b];
    const line=svg("line",{x1,y1,x2,y2});
    links.set(edgeKey(a,b),line);
    map.append(line);
  }
  points.forEach(([x,y],q)=>{
    if(!activeWires.has(q)) {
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
    for(const {op,q:a,target:b} of ops[i]) {
      if(op.startsWith("IF_")) continue;
      nodes.get(a).classList.add("active");
      if(b!=null) {
        nodes.get(b).classList.add("active");
        links.get(edgeKey(a,b)).classList.add("active");
      }
    }
  };
}

// Read the generated prefix verbatim. The trusted reference has a single
// TICK for the whole Clifford, so use gate order there instead of time.
export function inputLayers(file,ideal) {
  const stim=file.encoding?encodingStim(file):file.stim;
  const projection=file.encoding?.projection;
  const frames=new Map(projection?.frames.map(f=>[f.line,f]));
  const lines=stim.trimEnd().split("\n"), text=[], ops=[];
  let start=0, gates=[];
  function finish(end) {
    text.push(lines.slice(start,end).join("\n"));
    ops.push(gates);
    gates=[];
  }
  for(let i=0;i<lines.length;i++) {
    if(lines[i]==="TICK") {
      if(!ideal) finish(i);
      start=i+1;
      continue;
    }
    // A single frame update can occupy multiple Stim instructions. Keep
    // the exact records for inspection and draw one classical action.
    const frame=frames.get(i+1);
    if(frame) {
      gates.push({op:"IF_"+frame.axis,q:frame.q,row:frame.row,whenEqual:frame.whenEqual});
      i+=frame.size-1;
      continue;
    }
    const [name,a,b]=lines[i].split(" ");
    const op=name.split("(")[0];
    if(op==="DETECTOR" || /^(?:[XYZ]_ERROR|DEPOLARIZE[12])$/.test(op)) continue;
    if(!/^(?:R[XYZ]?|M[XYZ]?|H|H_YZ|X|Y|Z|S|S_DAG|CX|CY|CZ)$/.test(op) ||
       !Number.isInteger(Number(a)) || (b!=null && !Number.isInteger(Number(b))))
      throw Error("Unknown preparation instruction "+op);
    gates.push(b==null?{op,q:Number(a)}:{op,q:Number(a),target:Number(b)});
    if(ideal) {finish(i+1);start=i+1;}
  }
  // Projection ends in detectors and feedback after the last physical
  // TICK. Display this tail as F without assigning a duration to it.
  if(projection && start<lines.length) finish(lines.length);
  return {text,ops};
}

function stages(encoding) {
  if(encoding?.projection) return [
    {label:"Prepare",start:0},
    {label:"Measure",start:encoding.projection.product_layers},
    {label:"Frame",start:encoding.timing.layers},
  ];
  const verification=encoding?.verification;
  const groups=[{label:"Encode",start:0}];
  let start=verification?.first_layer;
  for(const c of verification?.checks??[]) {
    if(c.pass!==groups.at(-1).pass) groups.push({label:"Verify "+c.pass,start,pass:c.pass});
    start+=c.layers;
  }
  return groups;
}

export function encoderView() {
  const slider=$("encodingTick"), inspect=$("inspectEncoder"), preview=$("encoderPreview");
  const chart=$("encodingScroll"), details=$("layerDetails"), passes=$("encodingPasses");
  let viewed=null, layers, hw, basis, highlight, markColumn, groups, context;
  const ideal=()=>context.method==="ideal";
  function selectLayer(value,scroll=true) {
    if(!viewed) return;
    const i=Math.max(0,Math.min(value-1,layers.ops.length-1));
    slider.value=String(i+1);
    $("encodingPrev").disabled=i===0;
    $("encodingNext").disabled=i===layers.ops.length-1;
    markColumn(i,scroll);
    const encoding=viewed[basis].encoding, verification=encoding?.verification;
    let end=verification?.first_layer;
    const check=i>=end && verification.checks.find(c=>i<(end+=c.layers));
    const physical=encoding?.projection?encoding.timing.layers:layers.ops.length;
    const part=i>=physical?"Virtual Pauli frame":(ideal()?"Gate ":"Layer ")+(i+1)+" of "+physical;
    const caption=part+" · "+context.memories[basis].name+
      (check?" · Verification "+check.pass+" · obs["+check.logical+"]":"");
    $("encodingLayer").textContent=caption;
    slider.setAttribute("aria-valuetext",caption);
    for(const [j,btn] of [...passes.children].entries()) {
      btn.setAttribute("aria-pressed",i>=groups[j].start && i<(groups[j+1]?.start??Infinity));
    }
    const gates=layers.ops[i];
    const uniform=gates.length && gates.every(g=>g.op===gates[0].op && g.target==null && !g.op.startsWith("IF_"));
    const names={R:"R · Reset",M:"M · Measure"};
    $("encodingOps").textContent=uniform ?
      (names[gates[0].op]??gates[0].op)+" "+gates.map(g=>"q"+g.q).join(", "):
      gates.map(g=>g.op.startsWith("IF_")?"S"+(g.row+1)+(g.whenEqual?" (matching root readouts)":"")+" → "+g.op.at(-1)+" q"+g.q:
        g.op+" q"+g.q+(g.target==null?"":" q"+g.target)).join("  ·  ");
    if(preview.hidden) return;
    const lines=layers.text[i].split("\n");
    $("encodingGates").textContent=($("encodingNoise").checked?lines:lines
      .filter(s=>!s.includes("(")||s.startsWith("M(")).map(s=>s.replace(/^M\([^)]+\)/,"M"))).join("\n");
    $("encodingGates").scrollTop=0;
    highlight(i);
  }
  function buildMap() {
    const helpers=viewed[basis].encoding?.helpers??[];
    highlight=layerMap(hw,layers.ops,helpers);
    const wire=q=>hw.ids[q]===q?"q"+q:"q"+q+" (site "+hw.ids[q]+")";
    $("encodingWires").textContent="Temporary wires · "+(helpers.length?helpers.map(wire).join(", "):"None")+
      ". Numbers in Stim are zero-based wire indices.";
  }
  function selectBasis(i) {
    if(!viewed) return;
    basis=i;
    const file=viewed[i],memory=context.memories[i];
    for(const [j,key] of ["A","B"].entries()) {
      const tab=$("showEncoder"+key);
      tab.textContent=context.memories[j].name;
      tab.setAttribute("aria-pressed",j===i);
    }
    layers=inputLayers(file,ideal());
    slider.max=String(layers.ops.length);
    groups=stages(file.encoding);
    passes.replaceChildren(...(groups.length===1?[]:groups.map(g=>
      button(g.label,"",()=>selectLayer(g.start+1)))));
    passes.hidden=groups.length===1;
    const method=context.method;
    show("wireLegend",context.step===2 && !!file.encoding?.helpers.length);
    $("encodingCaption").textContent=ideal()?"Gate order · no physical timing":
      method==="product"?"Local initialization":(file.encoding.projection?"Native ":"")+file.encoding.native+" · "+file.encoding.timing.layers+" layers";
    const label=method==="product"?localState(file.axes):"Target "+targetState(memory);
    $("encodingTarget").replaceChildren(el("span","",label),
      ...memory.observables.map(({word},j)=>el("code","",memory.pauli+(j+1)+" = "+word)));
    showInputCheck(context.noiseless?.[i],context.pcm,memory);
    markColumn=drawTrace(chart,{layers:layers.ops,data:context.data,hardware:hw,encoder:true,
      caption:memory.name+" · "+$("encodingTitle").textContent,breaks:groups.slice(1).map(g=>g.start),
      frameColumn:file.encoding?.projection?file.encoding.timing.layers:null,
      onPick:j=>selectLayer(j+1,false)});
    if(!preview.hidden) buildMap();
    selectLayer(1,false);
  }
  $("showEncoderA").onclick=()=>selectBasis(0);
  $("showEncoderB").onclick=()=>selectBasis(1);
  $("encodingPrev").onclick=()=>selectLayer(slider.valueAsNumber-1);
  $("encodingNext").onclick=()=>selectLayer(slider.valueAsNumber+1);
  slider.oninput=()=>selectLayer(slider.valueAsNumber);
  $("encodingNoise").onchange=()=>selectLayer(slider.valueAsNumber,false);
  function expand(yes) {
    preview.hidden=!yes;
    inspect.setAttribute("aria-expanded",yes);
    inspect.textContent=yes?"Hide gates":"View gates";
    details.setAttribute("aria-expanded",yes);
    details.textContent=yes?"Hide details":"Map & gates";
    if(yes) {buildMap();selectLayer(slider.valueAsNumber,false);}
  }
  details.onclick=()=>{
    expand(preview.hidden);
    if(!preview.hidden) preview.scrollIntoView({block:"nearest"});
  };
  function close() {
    viewed=layers=hw=highlight=markColumn=null;
    clearTrace(chart);
    $("encodingMap").replaceChildren();
    $("encodingGates").textContent="";
    $("encodingTarget").replaceChildren();
    $("inputCheck").open=false;
    $("inputCheckDetails").replaceChildren();
    $("encodingOps").textContent="";
    show("encodingDiagram",false);
    show("wireLegend",false);
    expand(false);
  }
  function open(files,hardware) {
    hw=hardware; viewed=files;
    show("encodingDiagram",true);
    selectBasis(0);
    if(context.step!==2) expand(true);
  }
  function render(active,hardware,files,report,next) {
    if(viewed && (!active || viewed!==files || context.step!==next.step)) close();
    context=next;
    show("encoderPanel",active);
    if(!active) return;
    const physical=context.method!=="product" && !ideal();
    const projected=context.method==="projected";
    $("encodingTitle").textContent=projected?"Projection circuit":ideal()?"Ideal encoding circuit":physical?"Encoding circuit":"Product state preparation";
    show("projectionInfo",projected);
    if(projected) $("projectionInfo").replaceChildren(
      el("strong","",(context.provisional?"Preview · ":"Scheduled · ")+context.schedule),
      el("small","",context.provisional?"Uses one extra copy of round 1. Changing the extraction schedule rebuilds this preview.":
        "One extra copy of round 1, before the memory experiment. All trials are kept."));
    show("inspectEncoder",context.step!==2);
    show("layerDetails",context.step===2 && !ideal());
    show("encoderExports",physical);
    show("encodingEnd",physical);
    $("encodingEnd").textContent=projected?
      "These files include the noisy projection and its virtual frame. Use the full memory circuits in Extraction for distance tests.":
      "These files stop before syndrome extraction. Download full memory circuits in Extraction.";
    if(context.step===2 && viewed!==files) open(files,hardware);
    const box=$("encodingSummary");
    box.replaceChildren();
    if(!physical) {
      box.append(note(ideal()?"Ideal reference. Columns follow the gate order with no routing, noise or time cost.":
        "Only local preparation runs here. To see a routed encoding circuit, choose Hardware-aware encoding and press Build input."));
      return;
    }
    const info=files??report?.runs;
    if(!info?.every(f=>f.encoding)) {
      box.append(note(projected?"View the projection gates, readouts and virtual frame for each memory experiment.":
        "View the physical gates for each memory experiment or run an analysis to see the preparation cost."));
      return;
    }
    if(projected) box.append(note("F tracks the Pauli frame from measurement records. Each fX, fY or fZ updates the frame without an extra physical gate or wait."));
    for(const [i,{encoding:e}] of info.entries()) {
      const primary=e.physical_pairs+" "+e.native+" · "+(e.locations.single_qubit??0)+" single-qubit gates";
      const t=e.timing;
      const duration=t.elapsed_ns!=null?" · "+Number((t.elapsed_ns/1000).toPrecision(5))+" µs":
        t.unknown_layers?" · Partial timing · "+t.unknown_layers+" layers with missing durations":"";
      const extra=e.additional_sites.length?" · Extra sites "+e.additional_sites.map(q=>hardware.ids[q]).join(", "):"";
      const costs=e.locations.reset+" resets · "+t.layers+" layers · "+t.idle_locations+" waits"+duration;
      const v=e.verification;
      box.append(el("div","encoder-row",el("strong","",context.memories[i].name),el("div","",
        el("b","",primary),el("small","",costs),
        ...(t.imputed_gates?[el("small","",t.imputed_gates+" gates use same-snapshot medians")]:[]),
        ...(v?[el("small","",v.passes+" verification "+(v.passes===1?"pass":"passes")+" · "+v.detectors+" readouts included")]:[]),
        el("small","",e.projection?e.projection.readouts+" readouts · "+e.helpers.length+" ancilla sites":
          e.helpers.length+" temporary wires · "+e.total_sites+" sites "+
          (context.step===2?"with current placement":"with extraction")+extra))));
    }
  }
  return {render,open,close};
}

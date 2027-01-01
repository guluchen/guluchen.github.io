import { $, button, el, icon, metric, note, number, pill, rate, show } from "./ui.js?v=shots1";
import { flippedLogicals, targetState } from "./memory-bases.js?v=wires1";
import { drawTrace } from "./circuit-trace.js?v=wires1";
import { codeLabel, kinds, title, sharingUsage } from "./pcm.js?v=spacecss1";
import { decoders, zeroFailureSamples } from "./decode.js?v=wide1";
import { papers } from "./papers.js?v=device1";
import { labels, nativeGate } from "./noise.js?v=device1";
import { DATA_EXIT } from "./adaptive-io.js?v=device1";
import { verificationCount } from "./verification.js?v=device1";
import { scientific } from "./probability.js?v=curve1";
import { gateSummary, intervalLabel } from "./ler-curve.js?v=device1";

export function summary(candidates,index,report,select) {
  const {p}=candidates[index];
  const left=el("div","code-heading",el("strong","code",codeLabel(p)),pill(p.css ? "CSS" : "Stabilizer","accent"));
  const right=el("div","line");
  if (candidates.length > 1) {
    const options = el("select","candidate");
    options.setAttribute("aria-label","Choose a placement");
    candidates.forEach(({p:c},i) => options.add(new Option((i+1)+" · "+codeLabel(c)+" · "+(c.score?.toFixed(3) ?? "—"),i)));
    options.selectedIndex=index;
    options.onchange=() => select(options.selectedIndex);
    right.append(options);
  }
  const row=el("div","line code-top",left,right);
  const m=el("div","metrics",
    metric("Code d",p.d ?? "Unknown"),metric("Rank",p.rank),
    metric("Sites",p.total_sites),metric("kt²/n",p.score?.toFixed(3) ?? "—"));
  const info=el("div","code-info");
  const count = kinds(p).map(kind => p.routes.filter(r => r.kind === kind).length+" "+title(kind)).join(" · ");
  info.append(el("span","",count));
  const totalFlags=new Set(p.routes.flatMap(r=>r.flags)).size;
  if(totalFlags) info.append(el("span","",totalFlags+" flag "+(totalFlags===1?"qubit":"qubits")));
  const s=report?.synth;
  if (s?.engine==="space") {
    const time=s.elapsed_ms<1 ? "<1 ms" : s.elapsed_ms<1000 ? s.elapsed_ms+" ms" : (s.elapsed_ms/1000).toFixed(2)+" s";
    info.append(el("span","",(s.css_only?"SPACE · CSS only":"SPACE")+" · "+number(s.counts.nodes)+" nodes · "+time));
    if(s.flags_per_ancilla) info.append(el("span","",number(s.counts.flag_checks)+" matching checks · "+number(s.counts.flag_prunes)+" branches pruned for flags"));
  } else if (s) info.append(el("span","",number(s.stats.trials)+(s.stats.trials===1 ? " SAT model · " : " SAT models · ")+(s.elapsed_ms/1000).toFixed(2)+" s"));
  const {shared,peak}=sharingUsage(p);
  const usage=el("span","",shared ?
    shared+" shared "+(shared===1 ? "site" : "sites")+" · Peak use "+peak+" checks per site" :
    "No shared ancillas or flags");
  usage.id="sharingUsage";
  info.append(usage);
  $("result").replaceChildren(row,m,info);
  if (p.distance_check==="imported") $("result").append(note("The file reports this distance. Encoding will check it automatically."));
  const method=candidates[index].pcmMethod;
  if (method && method !== "direct" && kinds(p).every(k => k === "direct")) {
    $("result").append(note(title(method)+" allows Direct. All checks use Direct in this placement."));
  }
}

export function matrix(p,hw,check,pick) {
  const table=el("table","matrix");
  const header=el("tr","",el("th","","Check"),el("th","","Site"));
  p.data.forEach((v,q) => {
    const th=el("th","",el("span","","D"+(q+1)),el("small","",String(hw.ids[v])));
    th.title="PCM column "+(q+1)+" · hardware "+hw.ids[v];
    header.append(th);
  });
  header.append(el("th","","Weight"),el("th","","Route"));
  table.append(el("thead","",header));
  const body=el("tbody");
  p.pcm.forEach((row,i) => {
    const r=p.routes[i], name=button("S"+(i+1),"check-button",() => {});
    name.setAttribute("aria-label","Highlight check "+(i+1));
    name.setAttribute("aria-pressed",i === check);
    const tr=el("tr",check === i ? "selected" : "",el("th","",name),el("td","",String(hw.ids[r.sites[0]])));
    tr.onclick=() => pick(i===check ? null : i);
    for (const a of row) tr.append(el("td","",el("span","pauli p"+a, a==="I" ? "·" : a)));
    tr.append(el("td","",String(row.replaceAll("I","").length)),el("td","route",title(r.kind)));
    body.append(tr);
  });
  table.append(body);
  $("matrixGrid").replaceChildren(table);
  $("checkInfo").textContent=p.pcm.length+" checks × "+p.n+" data · hardware IDs below columns";
  const detail=$("checkDetail");
  if (check==null) detail.replaceChildren(note("Select a check to highlight its contacts in the graph. Dots denote identity."));
  else {
    const r=p.routes[check];
    const items=["S"+(check+1),title(r.kind),"Syndrome "+hw.ids[r.sites[0]]];
    if (r.sites.length > 1) items.push((r.kind === "tangled" ? "Partner " : "Bridge ")+r.sites.slice(1).map(v => hw.ids[v]).join(", "));
    if (r.corners.length) items.push("Shared data "+r.corners.map(v => hw.ids[v]).join(", "));
    if (r.flags.length) items.push("Flags "+r.flags.map(v => hw.ids[v]).join(", "));
    detail.replaceChildren(el("span","",items.join(" · ")),button("Clear","mini",() => pick(null)));
  }
}

export function references(sources) {
  show("references",!!sources.length);
  $("sources").replaceChildren(...sources.map(k => {
    const p=papers[k];
    const link=el("a","text-link",p.title," ",icon("arrow"));
    link.href=p.url; link.target="_blank"; link.rel="noopener";
    return el("div","source",el("small","",p.author),link,el("small","",p.use));
  }));
}

function alignmentSummary(result) {
  const area=$("alignment");
  show("alignment",!!result);
  area.replaceChildren();
  if(!result) return;
  const {before,after,scope,changed}=result;
  const caption=scope==="full_sweep"?"One complete sweep":"Extraction only";
  area.append(el("strong","",changed?"Grouped resets and measurements":"Original schedule kept"),
    el("small","",caption+" · SI1000 after conversion to CZ"));
  if(!changed) {
    area.append(el("small","","No tested grouping lowered the SI1000 waiting cost."));
    return;
  }
  for(const [key,label] of [
    ["measurement_reset_layers","Reset or measurement layers"],
    ["resonator_idle_locations","Resonator noise locations"],
    ["layers","Total physical layers"],
  ]) {
    area.append(el("div","",el("span","",label),
      el("b",after[key]>before[key]?"increase":"",number(before[key])+" → "+number(after[key]))));
  }
}

export function circuitView() {
  let plan, p, hw, round=0, tick=0, highlight;
  const box=$("gateScroll"), range=$("tick");
  function select(layer,scroll=true) {
    const layers=plan.rounds[round];
    tick=Math.min(layers.length-1, Math.max(0,layer));
    highlight(tick,scroll);
    range.value=tick+1;
    $("tickCount").textContent="Layer "+(tick+1)+" / "+layers.length;
    $("prevTick").disabled=tick===0;
    $("nextTick").disabled=tick===layers.length-1;
    $("tickGates").replaceChildren(...layers[tick].map(g => {
      const sites = hw.ids[g.q]+(g.target==null ? "" : " → "+hw.ids[g.target]);
      const route = plan.checkGroups?.length>1 ? " "+title(p.routes[g.row].kind) : "";
      return el("span","gate-label",el("b","","S"+(g.row+1)+route),g.op+" "+sites);
    }));
  }
  function draw(index) {
    round=index;
    const layers=plan.rounds[round];
    highlight=drawTrace(box,{layers,data:p.data,hardware:hw,
      caption:"Circuit gates for round "+(index+1),onPick:i=>select(i,false)});
    range.max=layers.length;
    $("rounds").replaceChildren(...plan.rounds.map((_,i) => {
      const label = plan.id==="flag-bridge" ? (i ? "If triggered" : "First sweep") :
        plan.id==="geher" ? "Two readings" : "R"+(i+1);
      const btn=button(label,"",() => draw(i));
      btn.setAttribute("aria-pressed",i===index);return btn;
    }));
    select(0,false);
  }
  $("prevTick").onclick=() => select(tick-1);
  $("nextTick").onclick=() => select(tick+1);
  range.oninput=() => select(Number(range.value)-1);
  return (next, candidate,hardware) => {
    if (next === plan) return;
    plan=next; p=candidate.p; hw=hardware;
    $("planStats").replaceChildren(metric("Sites",plan.stats.sites),metric(plan.alignment?"Plan layers":"Layers",plan.stats.ticks),
      metric("2Q gates",plan.stats.pairs),metric("Readouts",plan.stats.reads));
    alignmentSummary(plan.alignment);
    const audit=$("audit");
    const fallback=plan.audit?.fallback;
    const remarks=[];
    if (fallback) {
      const d=fallback.max_d_ext;
      remarks.push("Best d-extend fallback · X "+d.X+" · Z "+d.Z+". "+fallback.reason+".");
    }
    if (plan.audit) remarks.push("Selected schedule · "+plan.audit.selected+".");
    if (plan.stats.frames) remarks.push(plan.stats.frames+" conditional Pauli frame operations.");
    remarks.push(plan.id==="flag-bridge" ? "Counts are upper bounds for both sweeps. "+plan.condition :
      "Counts cover extraction. Circuit distance and LER include preparation and final data readout.");
    audit.replaceChildren(...remarks.map(note));
    show("audit",true);
    draw(0);
  };
}

function adaptiveResults(analysis) {
  const results=$("lerResults");
  results.replaceChildren(el("p","meta","Adaptive Flag-Bridge · Ideal input and recovery"));
  const run=analysis?.runs[0];
  if (run) {
    const a=run.audit;
    results.append(el("div","probes",
      el("div","probe",el("span","meta","LER after protocol"),el("strong","value",scientific(run.rate)),
        el("small","",number(run.failures)+" failures / "+number(run.shots)+" trials"),
        el("small","",intervalLabel(run))),
      el("div","probe",el("span","meta","Second sweep triggered"),el("strong","value",rate(run.triggered/run.shots)),
        el("small","",number(run.triggered)+" triggers / "+number(run.shots)+" trials"),
        el("small","",number(run.flags)+" flagged · "+number(run.misses)+" LUT misses"))));
    results.append(a.passed ? note(number(a.cases)+" single-fault cases passed the lookup-table audit.") :
      el("p","caution",a.cases ? "Diagnostic only. The single-fault audit failed. "+a.ambiguous+
      " ambiguous addresses, "+a.missed+" missed triggers, "+a.wrong+" incorrect corrections and "+
      a.input+" input failures." : "No nonzero fault rates to audit."));
  }
  results.append(note("Each trial is scored once at the end of the protocol, after any second sweep, LUT correction and ideal recovery. A trigger alone adds no failure."));
  $("readout").replaceChildren(note("On the first nonzero outcome, use its flag string and the full second syndrome for lookup. Unknown entries get identity. The ideal exit syndrome is used only for scoring."),
    note("The number of measured groups depends on earlier readouts. Export the branching plan in Extraction. A single fixed Stim circuit does not represent both paths."));
}

export const preparationLabels={product:"Product input",ideal:"Ideal encoded input",projected:"Noisy projection + frame",
  hardware:"Hardware-aware encoding","verified-once":"Hardware · 1 verification pass",verified:"Hardware · 2 verification passes"};
export function distanceText(d) {
  if(!d) return "Not evaluated";
  if(d.status==="no_logical_fault") return "No logical fault";
  if(d.status==="bounded") return d.upper_bound==null?"≥ "+d.lower_bound:
    d.lower_bound+(d.kind==="decoder_failure"?" ≤ w ≤ ":" ≤ d ≤ ")+d.upper_bound;
  if(d.kind==="decoder_failure") return String(d.weight);
  return (d.status==="upper_bound"?"≤ ":d.status==="lower_bound"?"≥ ":"")+d.distance;
}
export function codeParameters(p,proof) {
  $("codeN").textContent=p.n;
  $("codeK").textContent=p.k;
  $("codeD").textContent=proof?.status==="exact"?proof.distance:p.k?"?":"—";
  const status=$("codeStatus");
  status.textContent=!p.k?"No logical qubits. Code distance is undefined.":
    !proof?"Checking code distance in the background…":
    proof.status==="bounded"?(proof.timed_out?"Time limit reached. ":"")+distanceText(proof):
    proof.status==="unknown"?"Code distance unavailable. "+proof.error:
    proof.previous!=null?"The file reported d = "+proof.previous+". The checked distance is "+proof.distance+".":"";
  show("codeStatus",!!status.textContent);
  show("codeDetails",!!proof?.tool);
  const box=$("codeProof");
  box.replaceChildren();
  if(!proof?.tool) return;
  box.append(el("small","",proof.tool+(proof.method==="data_only_bell"?" · Data errors only":"")));
  if(proof.pauli) box.append(el("small","",proof.status==="exact"?"Minimum logical Pauli":"Upper-bound witness"),
    el("code","",proof.pauli));
}
function memoryResults(plan,analysis) {
  const results=$("lerResults");
  const verified=verificationCount(plan.preparation)>0;
  const adaptive=plan.id==="flag-bridge";
  const label=adaptive?"Conditional second sweep":plan.id==="geher" ? "Two readings" : "Three rounds";
  results.replaceChildren(el("p","meta","Plan · "+plan.name+" · "+preparationLabels[plan.preparation]+" · "+label+" · Final data readout"));
  if (plan.checkGroups) {
    const counts=plan.checkGroups.map(g=>g.rows.length+" "+title(g.kind));
    results.append(el("p","meta",counts.join(" · ")+(counts.length>1 ? " · Decoded together" : " checks")));
  }
  if(verified) results.append(el("p","postselection-note","LER counts failures among accepted preparations only. Acceptance uses the verification bits before extraction."));
  const body=el("div","probes");
  for (const i of [0,1]) {
    const run=analysis?.runs[i];
    const panel=el("div","probe",el("span","meta",plan.memories[i].name+" · "+targetState(plan.memories[i])),el("strong","value",scientific(run?.rate)));
    if (run) {
      const post=run.postselection, scored=post?.accepted??run.shots;
      if(scored) panel.append(el("small","",number(run.failures)+" failures / "+number(scored)+(post?" accepted":" shots")),
        el("small","",intervalLabel(run)));
      else panel.append(el("small","","No accepted inputs. LER unavailable."));
      if(post) {
        const acceptance=el("div","observed-acceptance",el("strong","","Accepted "+rate(post.rate)),
          el("small","",number(scored)+" / "+number(post.attempts)+" attempts"),
          el("small","",number(post.rejected)+" rejected"),
          el("small","","95% CI  "+post.interval.map(rate).join(" – ")));
        if(scored) {
          const t=run.encoding.timing, n=post.attempts_per_accept;
          acceptance.append(el("small","",n.toFixed(3)+" attempts per accepted input"),
            el("small","", (n*t.layers).toFixed(1)+" preparation layers"+
              (t.elapsed_ns!=null?" · "+(n*t.elapsed_ns/1000).toFixed(2)+" µs":"")+" per accepted input"));
        }
        panel.append(acceptance);
      }
      if(adaptive && scored) panel.append(
        el("small","","Second sweep "+rate(run.triggered/scored)+" · "+number(run.triggered)+" triggers"),
        el("small","",number(run.flags)+" flagged · "+number(run.misses)+" LUT misses"));
      if (run.lut && scored) {
        const {hits,misses,miss_failures:failed}=run.lut;
        const coverage=el("small","lut-coverage","LUT hit rate "+rate(hits/scored));
        if (run.lut.miss_policy==="bp_osd0") {
          coverage.append(el("br",""),number(misses)+" sent to BP",
            el("br",""),"LUT alone "+scientific(run.lut.lut_only_failures/scored));
          if (misses) coverage.append(el("br",""),number(run.lut.rescued)+" fixed",
            el("br",""),number(run.lut.added_failures)+(run.lut.added_failures===1 ? " new error" : " new errors"));
        } else {
          coverage.append(el("br",""),number(misses)+(misses===1 ? " miss" : " misses"));
          if (misses) coverage.append(el("br",""),number(failed)+" failed on a miss");
        }
        panel.append(coverage);
      }
    } else panel.append(el("small","","Awaiting estimate"));
    body.append(panel);
  }
  results.append(body);
  if (analysis) {
    if(adaptive) {
      const a=analysis.runs[0].audit;
      if(a.cases && !a.passed) results.append(el("p","caution","Extraction LUT audit failed. "+
        a.ambiguous+" ambiguous addresses, "+a.missed+" missed triggers, "+a.wrong+" incorrect corrections and "+
        a.input+" input failures. Treat this LER as a diagnostic."));
    }
    results.append(note((adaptive?"Flag-Bridge LUT + terminal correction":decoders[analysis.decoder])+" · "+number(analysis.shots)+(verified?" attempts":" shots")+" per basis · Seed\u00a0"+analysis.seed));
    if (analysis.decoder==="lut" && analysis.runs.some(r=>r.lut.misses)) {
      results.append(note("A miss means the detector pattern was absent from the table. Those shots are scored without correction."));
    }
    if (analysis.decoder==="lut-bp") {
      results.append(note("Only LUT misses go to BP + OSD-0. Fixed and new errors compare with LUT alone on the same shots."));
    }
  } else results.append(note("Run an estimate for this circuit and noise model. Each basis is sampled separately."));
  const view=plan.probes;
  if (view.blindSingle.some(Boolean)) {
    results.append(el("p","caution","Some individual final readout flips can change a logical bit without changing a terminal check. A decoder may miss these errors."));
  }
  $("readout").replaceChildren(...view.axes.map((axes,i) => el("div","probe-description",
    el("strong","",plan.memories[i].name+" · "+plan.memories[i].axis+(adaptive?".no-trigger.cc.stim":".stim")),
    ...plan.memories[i].observables.map(({word},j)=>el("code","",plan.memories[i].pauli+(j+1)+" = "+word)),
    note("Physical readout"),el("code","",axes),
    note(view.checks[i]+" independent terminal checks · "+view.blindSingle[i]+" blind single readout flips"))),
    note("X memory and Z memory test complementary logical bases. Final axes follow PCM column order. The logical pairing rank is "+view.rank+"."),
    ...(adaptive?[note("The lookup table uses the triggering flags and the repeat syndrome. A miss leaves the frame unchanged. EasyQECC then corrects the fewest readout flips consistent with the measurable terminal checks. A trigger alone does not count as failure.")]:[]),
    note("A shot fails when any predicted logical bit differs from the final readout. Intervals use the 95% Wilson score method. The seeds for the two tests differ by one."));
}

function adaptiveTrace(r,name="") {
  const w=r.witness;
  const title=name+(r.kind==="decoder_failure"?"Decoder failure":"Undetected logical error");
  const trigger=w.trace.find(t=>t.sweep===1 && t.row===w.trigger_row);
  const syndrome=w.trace.filter(t=>t.sweep===2).map(t=>t.syndrome).join("");
  const outcome=!trigger?"No trigger. All first-sweep readouts are zero.":
    "S"+(trigger.row+1)+" triggered sweep 2 (syndrome "+trigger.syndrome+
    (trigger.flags?", flags "+trigger.flags:"")+"). Second syndrome "+syndrome+" in measurement order.";
  const correction=w.lookup==="hit"?"LUT hit · "+w.correction:w.lookup==="miss"?"LUT miss · No correction":"LUT unused";
  return el("div","probe-description",el("strong","",title+(r.status==="exact"?"":" · Upper bound")),
    ...w.faults.map(f=>el("code","",(f.row===-1?titleCase(f.phase):"Sweep "+f.sweep+" · S"+(f.row+1))+
      " · Layer "+f.layer+" · "+(f.gate==="I"?"Idle":f.gate)+" q"+f.qubits.join(", q")+" · "+f.pauli)),
    note(outcome),el("code","",correction+(w.readout_correction!=null?
      " · Final bit correction "+w.readout_correction:" · Residual "+w.residual)));
  function titleCase(x) {return x[0].toUpperCase()+x.slice(1);}
}

function adaptiveMetrics(plan,report,noise,enabled) {
  const paired=plan.exit===DATA_EXIT;
  const cc=report?.circuits??[], lut=paired?report?.decoder_failures??[]:[report?.decoder_failure];
  const memories=paired?plan.memories:[{name:""}];
  $("distanceNoise").textContent=(paired?preparationLabels[plan.preparation]+" · Final data readout":"Ideal input & recovery")+
    " · "+(noise?noiseDescription(noise):"Invalid noise settings");
  $("distanceHelp").textContent=enabled?
    "Up to 600 s per metric"+(paired?" per basis":"")+". An incomplete search shows only proven bounds.":
    "Both tests need positive fault rates. Edit the noise model in Encoding or Analysis.";
  $("adaptiveVersion").textContent=cc.length?cc[0].tool+" · "+cc.map((d,i)=>
    (paired?memories[i].name+" ":"")+d.detectors+" detectors · "+d.observables+(paired?" observables":" Bell observables")).join(" / "):
    "Compute both metrics to generate the Stim "+(paired?"files.":"file.");
  $("adaptiveBoundary").textContent=paired?
    "Both tests include the selected input, verifier, extraction and final data readout. Rejected inputs cannot cause a scored failure. The decoder also corrects terminal readout bits from the available checks.":
    "The legacy comparison uses an ideal encoded input, Bell references and ideal recovery. Only extraction faults count.";
  show("silentStim",!paired);
  for(const m of plan.memories) {
    show("silent"+m.axis,paired);
    if(paired) $("silent"+m.axis).replaceChildren(icon("download"),m.name+" · "+m.axis+".no-trigger.cc.stim");
  }
  $("distanceSummary").textContent=report?memories.map(({name},i)=>(paired?name+" · ":"")+
    "Circuit distance "+distanceText(cc[i])+" · Decoder failure "+distanceText(lut[i])).join(" / "):"Not evaluated";
  function card(title,values,explain) {
    const rows=memories.map(({name},i)=>{
      const d=values[i];
      const status=!d?"":d.status==="exact"?"Exact":d.status==="no_logical_fault"?"Exhausted":
        d.timed_out?"Timeout · bounds":d.resource_limited?"State limit · bounds":"Bounds";
      return el("div","distance-value",...(name?[el("small","",name)]:[]),
        el("strong",d?"":"pending",distanceText(d)),...(status?[el("small","",status)]:[]));
    });
    return el("div","distance-line",el("span","",title),el("div","distance-values",...rows),el("small","",explain));
  }
  $("distances").replaceChildren(
    card("Circuit distance",cc,"Fewest faults that flip a logical value without triggering any detector."),
    card("Minimum decoder-failure weight",lut,"Fewest faults that defeat decoding, including paths that trigger sweep 2."));
  const traces=memories.flatMap(({name},i)=>[cc[i],lut[i]].filter(d=>d?.witness).map(d=>adaptiveTrace(d,name?name+" · ":"")));
  show("faultDetails",traces.length>0);
  $("faultLocations").replaceChildren(...traces,
    note(paired?"Layers count from 1 within preparation, each extraction check or data readout. Corrections follow PCM column order.":
      "Layers count from 1 within each check after noise-model gate conversion. Residual Paulis follow PCM column order after ideal recovery."));
}

export function showDistances(plan,distances,noise,enabled) {
  const adaptive=plan.id==="flag-bridge";
  $("distanceTitle").textContent=adaptive?"Adaptive fault tolerance":"Circuit distance";
  $("distanceSummaryLabel").textContent=adaptive?"Adaptive Flag-Bridge":"Circuit distance";
  $("computeLabel").textContent=adaptive?"Compute both metrics":"Compute circuit distance";
  $("faultHeading").textContent=adaptive?"Fault traces":"Undetected faults";
  $("distances").classList.toggle("adaptive",adaptive);
  show("adaptiveFormat",adaptive);
  show("distanceFormat",!adaptive);
  if(adaptive) return adaptiveMetrics(plan,distances.adaptive,noise,enabled);
  $("distanceNoise").textContent=preparationLabels[plan.preparation]+" · "+
    (noise?noiseDescription(noise):"Invalid noise settings");
  $("distanceHelp").textContent=enabled ?
    "DistQLDPC2 · Up to 600 s per basis. A timeout shows only proven bounds." :
    "Circuit distance needs positive fault rates. Edit the noise model in Encoding.";
  $("solverVersion").textContent=Object.values(distances).find(d=>d.version)?.tool??"";
  $("distanceSummary").textContent=distances.A || distances.B ?
    plan.memories.map(m=>m.name+" "+distanceText(distances[m.axis])).join(" · ") : "Not evaluated";
  const faults=Object.values(distances).filter(d=>d.locations?.length);
  show("faultDetails",faults.length>0);
  $("faultLocations").replaceChildren(...faults.map(d=>{
    const m=plan.memories.find(memory=>memory.axis===d.axis);
    const heading=m.name+" · "+d.axis+".cc.stim"+(d.status==="exact"?" · Minimum witness":" · Upper-bound witness");
    return el("div","probe-description",el("strong","",heading),
      ...d.locations.map(f=>el("code","", (f.phase?title(f.phase)+" · ":"")+"Line "+f.solver_line+" · "+f.pauli+" on q"+f.qubits.join(", q"))),
      note("Flips "+flippedLogicals(m,d.logical_flips).map(i=>m.pauli+i).join(", ")+" without a detector event."));
  }),note("Line numbers refer to the corresponding CC file under Stim files & solver details. Each list describes one shot."));
  $("distances").replaceChildren(...[0,1].map(i => {
    const d=distances[i ? "B" : "A"];
    const text=distanceText(d);
    const status={exact:"Exact",upper_bound:"Upper bound",lower_bound:"Lower bound",reported:"Reported",
      bounded:d?.timed_out?"Timeout · bounds":"Bounds",no_logical_fault:"Exhausted"};
    const where=(d?.locations?.some(f=>f.phase==="encoding")?" · Includes encoder fault":"")+
      (d?.locations?.some(f=>f.phase==="verification")?" · Includes verification fault":"");
    const axes=plan.probes.axes[i];
    const product=new Set(axes).size>1;
    return el("div","distance-line",el("span","",plan.memories[i].name),
      ...(product && axes.length<=16?[el("code","",axes)]:[]),el("strong",d?"":"pending",text),
      ...(d?[el("small","",status[d.status]+(d.version?"":" · "+d.tool)+where)]:[]));
  }));
}

function noiseDescription(noise) {
  const t=noise.timing;
  if(noise.device) {
    const d=t.durations_ns, a=noise.assumptions;
    const time=v=>v==null?"unknown":v+" ns";
    return [noise.device.name,noise.device.as_of,
      "1Q "+time(d.single_qubit),"CZ "+time(d.two_qubit)+(a.effective_100ns?" (fit)":""),
      ...(noise.model==="cepheus-20261230"?["April gate times"]:[]),
      ...(a.median_fill?["Median replacement enabled"]:[]),
      "Assumed reset "+scientific(a.reset_error)+" / "+d.reset+" ns","Readout "+d.measurement+" ns"].join(" · ");
  }
  if (t) {
    const ops=Object.values(t.durations_ns).join(" / ");
    const extra=Object.entries(t.overrides_ns).map(([op,ns])=>op+" "+ns+" ns");
    return ["Custom · T "+t.coherence_us+" µs", "1Q / 2Q / reset / readout · "+ops+" ns",...extra].join(" · ");
  }
  if (nativeGate(noise)) return labels[noise.model]+" · Simulated with "+nativeGate(noise)+" · p = "+scientific(noise.p,8);
  return noise.model==="noiseless" ? "Noiseless" : "Custom · Idle "+scientific(noise.idle);
}

function timingLine(report,memories) {
  const {runs,noise,adaptive}=report;
  const prefix=adaptive?(runs.length===1?"Mean per trial":"Mean per preparation attempt"):runs[0].postselection?"Accepted run before retries":"Per shot";
  function display(k,scale=1) {
    const values=runs.map(r=>Number((r.timing[k]/scale).toPrecision(5)));
    return values[0]===values[1] || runs.length===1?values[0]:memories[0].name+" "+values[0]+" / "+memories[1].name+" "+values[1];
  }
  const items=[prefix,display("layers")+" physical layers"];
  if (noise.timing?.partial) items.push(display("known_ns",1000)+" µs from known times only",
    display("unknown_layers")+" layers with missing durations");
  else if (noise.timing) items.push(display("elapsed_ns",1000)+" µs");
  if(noise.device && runs.some(run=>run.timing.imputed_gates>0))
    items.push(display("imputed_gates")+" gates with median replacements");
  if (noise.model==="si1000") items.push(display("measurement_reset_layers")+" layers with reset or readout",
    display("resonator_idle_locations")+" extra noise locations");
  return items.join(" · ");
}

export function showAnalysis(plan,analysis,history,restoreSettings) {
  if (plan.id==="flag-bridge" && plan.exit!==DATA_EXIT) adaptiveResults(analysis);
  else memoryResults(plan,analysis);
  if(plan.alignment) $("lerResults").prepend(el("p","group-plan",
    plan.alignment.changed?"Grouped resets and measurements · SI1000 scheduling":"Grouping tried · Original schedule kept"));
  if (analysis) {
    const comparison=gateSummary(analysis.runs,analysis.noise);
    if(comparison) {
      const line=el("div","gate-comparison",comparison);
      const n=zeroFailureSamples(analysis.noise.single_qubit);
      if(n && analysis.runs.some(r=>r.rate===0 && (r.postselection?.accepted??r.shots)<n)) {
        const unit=analysis.runs[0].postselection?"accepted inputs":"trials";
        line.append(el("small","","With zero failures, the 95% upper limit falls below the gate rate at "+
          number(n)+" "+unit+(analysis.runs.length>1?" per basis.":".")));
      }
      $("lerResults").querySelector(".probes").after(line);
    }
    const info=el("div","experiment-noise",el("strong","",noiseDescription(analysis.noise)));
    if (analysis.runs[0].timing) info.append(el("small","",timingLine(analysis,plan.memories)));
    $("lerResults").append(info);
  }
  $("saveReport").disabled=!analysis;
  show("history",history.length>0);
  const head=el("div","panel-head",el("h2","","Previous estimates"),pill("Same plan"));
  const log=el("div","history-list");
  for(const item of history) {
    const {report}=item;
    const btn=button("Restore","mini",()=>restoreSettings(item));
    log.append(el("div","estimate",
      el("div","",el("strong","",report.adaptive ? "Flag-Bridge LUT" : decoders[report.decoder]),el("small","",noiseDescription(report.noise)),
        ...(report.runs.length===1?[]:[el("small","",preparationLabels[report.preparation??"product"])]),
        ...(report.noise.model==="custom"?[el("small","",["1Q "+scientific(report.noise.single_qubit),"2Q "+scientific(report.noise.two_qubit),
          "Reset "+scientific(report.noise.reset),"Read "+scientific(report.noise.measurement)].join(" · "))]:[]),
        el("small","",number(report.shots)+(report.runs.length===1?" trials":report.runs[0].postselection?" attempts":" shots")+" · Seed "+report.seed)),
      el("div","",...report.runs.map((r,i) => el("strong","monospace",(report.runs.length===1 ? "" : plan.memories[i].name+" ")+scientific(r.rate)))),btn));
  }
  $("history").replaceChildren(head,log);
}

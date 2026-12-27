import { $, button, el, icon, metric, note, number, pill, rate, show, svg } from "./ui.js";
import { codeLabel, kinds, title, sharingUsage } from "./pcm.js?v=sharing1";
import { decoders } from "./decode.js?v=verify1";
import { papers } from "./planner.js?v=align1";
import { labels, nativeGate } from "./noise.js?v=enc1";
import { verificationCount } from "./verification.js";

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
  const s=report?.synth;
  if (s) info.append(el("span","",number(s.stats.trials)+(s.stats.trials===1 ? " SAT model · " : " SAT models · ")+(s.elapsed_ms/1000).toFixed(2)+" s"));
  const {shared,peak}=sharingUsage(p);
  const usage=el("span","",shared ?
    shared+" shared "+(shared===1 ? "site" : "sites")+" · Peak use "+peak+" checks per site" :
    "No shared ancillas or flags");
  usage.id="sharingUsage";
  info.append(usage);
  $("result").replaceChildren(row,m,info);
  if (p.distance_check==="imported") $("result").append(note("The file reports this distance. Encoding will check it automatically."));
  if (s && s.method !== "direct" && kinds(p).every(k => k === "direct")) {
    $("result").append(note(title(s.method)+" allows Direct. This placement uses no additional helpers."));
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
    return el("div","source",el("small","",p.author),link);
  }));
}

function gateSymbol(g, x, y, target) {
  const group=svg("g",{"data-row":g.row});
  const op=g.op.replace(/^(M|R)Z$/,"$1");
  group.append(svg("title",{},"S"+(g.row+1)+" · "+op));
  if (target != null) {
    group.append(svg("line",{x1:x,x2:x,y1:y,y2:target,class:"control"}),
      svg("circle",{cx:x,cy:y,r:4,class:"control"}),svg("circle",{cx:x,cy:target,r:9,class:"target"}));
    if (op==="CX") group.append(svg("path",{d:"M"+x+" "+(target-6)+"v12m-6-6h12",class:"control"}));
    else group.append(svg("text",{x,y:target+3.5},op[1]));
  } else {
    const cls=op.startsWith("R") ? "reset" : op.startsWith("M") ? "read" : op.startsWith("IF") ? "frame" : "single";
    const text=op === "S_DAG" ? "S†" : op === "H_YZ" ? "Hᵧ" : op.replace("IF_","f");
    group.append(svg("rect",{x:x-14,y:y-10,width:28,height:20,rx:5,class:cls}),svg("text",{x,y:y+3.6},text));
  }
  return group;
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
  let plan, p, hw, round=0, tick=0, stage, current, positions;
  const box=$("gateScroll"), range=$("tick");
  function select(layer,scroll=true) {
    const layers=plan.rounds[round];
    tick=Math.min(layers.length-1, Math.max(0,layer));
    const {center,width}=positions[tick];
    current.setAttribute("x",center-width/2+1); current.setAttribute("width",width-2);
    range.value=tick+1;
    $("tickCount").textContent="Layer "+(tick+1)+" / "+layers.length;
    $("prevTick").disabled=tick===0;
    $("nextTick").disabled=tick===layers.length-1;
    if (scroll && (center < box.scrollLeft+82 || center+70 > box.scrollLeft+box.clientWidth)) {
      box.scrollLeft = Math.max(0,center-box.clientWidth/2);
    }
    $("tickGates").replaceChildren(...layers[tick].map(g => {
      const sites = hw.ids[g.q]+(g.target==null ? "" : " → "+hw.ids[g.target]);
      const route = plan.checkGroups?.length>1 ? " "+title(p.routes[g.row].kind) : "";
      return el("span","gate-label",el("b","","S"+(g.row+1)+route),g.op+" "+sites);
    }));
  }
  function draw(index) {
    round=index;
    const layers=plan.rounds[round];
    const all=layers.flat();
    const wires=p.data.concat([...new Set(all.flatMap(g => [g.q,g.target]).filter(v => v!=null && !p.data.includes(v)))].sort((a,b)=>a-b));
    const y=new Map(wires.map((v,i) => [v,43+23*i]));
    // Spread controls whose vertical spans cross within the same time step.
    // The whole shaded group still represents a single parallel layer.
    positions=[];
    let x=12;
    const height=23*wires.length+34, symbols=[];
    layers.forEach((layer,i) => {
      const lanes=[];
      const assign=layer.map(g => {
        const a=y.get(g.q), b=y.get(g.target) ?? a;
        const lo=Math.min(a,b), hi=Math.max(a,b);
        let idx=lanes.findIndex(lane => lane.every(([u,v]) => hi<u || lo>v));
        if(idx===-1) {idx=lanes.length; lanes.push([]);}
        lanes[idx].push([lo,hi]); return idx;
      });
      const width=lanes.length*27+12, center=x+width/2;
      positions.push({center,width});
      const group=svg("g",{"data-tick":i});
      if(i) group.append(svg("line",{x1:x,x2:x,y1:7,y2:height-5,class:"layer-divider"}));
      group.append(svg("rect",{x,y:0,height,width,class:"clickable-layer"}),
        svg("text",{x:center,y:19,class:"scale-label"},i+1));
      layer.forEach((g,j) => group.append(gateSymbol(g,x+19.5+assign[j]*27,y.get(g.q),y.get(g.target))));
      symbols.push(group);
      x+=width;
    });
    const total=x+10;
    stage=svg("svg",{width:total,height,class:"trace","aria-label":"Circuit gates for round "+(index+1)});
    const labels=svg("svg",{width:57,height,class:"trace-labels","aria-hidden":"true"});
    current=svg("rect",{y:0,height,rx:4,class:"focus-layer"});
    stage.append(current);
    wires.forEach((v,i) => {
      const pos=y.get(v);
      stage.append(svg("line",{x1:0,x2:total,y1:pos,y2:pos,class:"wire"}));
      labels.append(svg("circle",{cx:12,cy:pos,r:3.6,class:i<p.n ? "data-dot" : "ancilla-dot"}),
        svg("text",{x:33,y:pos+4},hw.ids[v]));
    });
    stage.append(...symbols);
    stage.onclick=e => {
      const target=e.target.closest("[data-tick]");
      if(target) select(Number(target.dataset.tick),false);
    };
    box.replaceChildren(labels,stage);
    box.scrollTop=box.scrollLeft=0;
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

const probeLabel = (plan,i) => {
  const axes=plan.probes.axes[i];
  return (i ? "B" : "A")+" · "+(new Set(axes).size===1 ? axes[0]+" basis" : "Product basis");
};
function adaptiveResults(analysis) {
  const results=$("lerResults");
  results.replaceChildren(el("p","meta","Flag-Bridge · One adaptive cycle · Ideal exit"));
  const run=analysis?.runs[0];
  if (run) {
    const a=run.audit;
    results.append(el("div","probes",
      el("div","probe",el("span","meta","Logical failure per cycle"),el("strong","value",rate(run.rate)),
        el("small","",number(run.failures)+" / "+number(run.shots)+" failures"),
        el("small","","95% CI  "+run.interval.map(rate).join(" – "))),
      el("div","probe",el("span","meta","Second sweep triggered"),el("strong","value",rate(run.triggered/run.shots)),
        el("small","",number(run.flags)+" flagged first sweeps"),el("small","",number(run.misses)+" LUT misses"))));
    results.append(a.passed ? note(number(a.cases)+" single-fault cases passed the lookup-table audit.") :
      el("p","caution",a.cases ? "Diagnostic only. The single-fault audit failed. "+a.ambiguous+
      " ambiguous addresses, "+a.missed+" missed triggers, "+a.wrong+" incorrect corrections and "+
      a.input+" input failures." : "No nonzero fault rates to audit."));
  }
  results.append(note("This adaptive experiment uses an ideal input and final recovery. Compare it only with other runs using the same boundaries."));
  $("readout").replaceChildren(note("On the first nonzero outcome, use its flag string and the full second syndrome for lookup. Unknown entries get identity. The ideal exit syndrome is used only for scoring."),
    note("The number of measured groups depends on earlier readouts. Export the branching plan in Extraction. A single fixed Stim circuit does not represent both paths."));
}

export const preparationLabels={product:"Product input",ideal:"Ideal encoded input",projected:"Noisy projection + frame",
  hardware:"Hardware-aware encoding","verified-once":"Hardware · 1 verification pass",verified:"Hardware · 2 verification passes"};
export function distanceText(d) {
  if(!d) return "Not evaluated";
  if(d.status==="no_logical_fault") return "No logical fault";
  if(d.status==="bounded") return d.upper_bound==null?"≥ "+d.lower_bound:d.lower_bound+" ≤ d ≤ "+d.upper_bound;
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
  const label=plan.id==="geher" ? "Two readings" : "Three rounds";
  results.replaceChildren(el("p","meta","Plan · "+plan.name+" · "+preparationLabels[plan.preparation]+" · "+label+" · Final data readout"));
  if (plan.checkGroups) {
    const counts=plan.checkGroups.map(g=>g.rows.length+" "+title(g.kind));
    results.append(el("p","meta",counts.join(" · ")+(counts.length>1 ? " · Decoded together" : " checks")));
  }
  if(verified) results.append(el("p","postselection-note","LER counts failures among accepted preparations only. Acceptance uses the verification bits before extraction."));
  const body=el("div","probes");
  for (const i of [0,1]) {
    const run=analysis?.runs[i];
    const panel=el("div","probe",el("span","meta",probeLabel(plan,i)),el("strong","value",run?.rate!=null ? rate(run.rate) : "—"));
    if (run) {
      const post=run.postselection, scored=post?.accepted??run.shots;
      if(scored) panel.append(el("small","",number(run.failures)+" / "+number(scored)+(post?" failures among accepted":" failures")),
        el("small","","95% CI  "+run.interval.map(rate).join(" – ")));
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
      if (run.lut && scored) {
        const {hits,misses,miss_failures:failed}=run.lut;
        const coverage=el("small","lut-coverage","LUT hit rate "+rate(hits/scored));
        if (run.lut.miss_policy==="bp_osd0") {
          coverage.append(el("br",""),number(misses)+" sent to BP",
            el("br",""),"LUT alone "+rate(run.lut.lut_only_failures/scored));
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
    results.append(note(decoders[analysis.decoder]+" · "+number(analysis.shots)+(verified?" attempts":" shots")+" per basis · Seed\u00a0"+analysis.seed));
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
    el("strong","",probeLabel(plan,i)),el("code","",axes),
    note(view.checks[i]+" independent terminal checks · "+view.blindSingle[i]+" blind single readout flips"))),
    note("A and B are separate experiments on complementary logical bases. Final axes follow PCM column order. The logical pairing rank is "+view.rank+"."),
    note("A shot fails when any predicted logical bit differs from the final readout. Intervals use the 95% Wilson score method. Seeds for A and B differ by one."));
}

export function showDistances(plan,distances,noise,enabled) {
  $("distanceNoise").textContent=preparationLabels[plan.preparation]+" · "+
    (noise?noiseDescription(noise):"Invalid noise settings");
  $("distanceHelp").textContent=enabled ?
    "DistQLDPC2 · Up to 600 s per basis. A timeout shows only proven bounds." :
    "Circuit distance needs positive fault rates. Edit the noise model in Encoding.";
  $("solverVersion").textContent=Object.values(distances).find(d=>d.version)?.tool??"";
  $("distanceSummary").textContent=distances.A || distances.B ?
    ["A","B"].map(axis=>axis+" "+distanceText(distances[axis])).join(" · ") : "Not evaluated";
  const faults=Object.values(distances).filter(d=>d.locations?.length);
  show("faultDetails",faults.length>0);
  $("faultLocations").replaceChildren(...faults.map(d=>{
    const heading=d.axis+(d.status==="exact"?" · Minimum witness":" · Upper-bound witness");
    return el("div","probe-description",el("strong","",heading),
      ...d.locations.map(f=>el("code","", (f.phase?title(f.phase)+" · ":"")+"Line "+f.solver_line+" · "+f.pauli+" on q"+f.qubits.join(", q"))),
      note("Flips "+d.logical_flips.map(i=>"L"+i).join(", ")+" without a detector event."));
  }),note("Line numbers refer to A.cc.stim and B.cc.stim in Stim files & solver details. Each list describes one shot in the selected basis."));
  $("distances").replaceChildren(...[0,1].map(i => {
    const d=distances[i ? "B" : "A"];
    const text=distanceText(d);
    const status={exact:"Exact",upper_bound:"Upper bound",lower_bound:"Lower bound",reported:"Reported",
      bounded:d?.timed_out?"Timeout · bounds":"Bounds",no_logical_fault:"Exhausted"};
    const where=(d?.locations?.some(f=>f.phase==="encoding")?" · Includes encoder fault":"")+
      (d?.locations?.some(f=>f.phase==="verification")?" · Includes verification fault":"");
    const axes=plan.probes.axes[i];
    const product=new Set(axes).size>1;
    return el("div","distance-line",el("span","",probeLabel(plan,i)),
      ...(product && axes.length<=16?[el("code","",axes)]:[]),el("strong",d?"":"pending",text),
      ...(d?[el("small","",status[d.status]+(d.version?"":" · "+d.tool)+where)]:[]));
  }));
}

function noiseDescription(noise) {
  const t=noise.timing;
  if (t) {
    const ops=Object.values(t.durations_ns).join(" / ");
    const extra=Object.entries(t.overrides_ns).map(([op,ns])=>op+" "+ns+" ns");
    return ["Custom · T "+t.coherence_us+" µs", "1Q / 2Q / reset / readout · "+ops+" ns",...extra].join(" · ");
  }
  if (nativeGate(noise)) return labels[noise.model]+" · Simulated with "+nativeGate(noise)+" · p = "+noise.p;
  return noise.model==="noiseless" ? "Noiseless" : "Custom · Idle "+noise.idle;
}

function timingLine(report) {
  const {runs,noise,adaptive}=report;
  const prefix=adaptive?"Mean per cycle":runs[0].postselection?"Accepted run before retries":"Per shot";
  function display(k,scale=1) {
    const values=runs.map(r=>Number((r.timing[k]/scale).toPrecision(5)));
    return values[0]===values[1] || adaptive?values[0]:"A "+values[0]+" / B "+values[1];
  }
  const items=[prefix,display("layers")+" physical layers"];
  if (noise.timing) items.push(display("elapsed_ns",1000)+" µs");
  if (noise.model==="si1000") items.push(display("measurement_reset_layers")+" layers with reset or readout",
    display("resonator_idle_locations")+" extra noise locations");
  return items.join(" · ");
}

export function showAnalysis(plan,analysis,history,restoreSettings) {
  if (plan.id==="flag-bridge") adaptiveResults(analysis);
  else memoryResults(plan,analysis);
  if(plan.alignment) $("lerResults").prepend(el("p","group-plan",
    plan.alignment.changed?"Grouped resets and measurements · SI1000 scheduling":"Grouping tried · Original schedule kept"));
  if (analysis) {
    const info=el("div","experiment-noise",el("strong","",noiseDescription(analysis.noise)));
    if (analysis.runs[0].timing) info.append(el("small","",timingLine(analysis)));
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
        ...(report.adaptive?[]:[el("small","",preparationLabels[report.preparation??"product"])]),
        ...(report.noise.model==="custom"?[el("small","",["1Q "+report.noise.single_qubit,"2Q "+report.noise.two_qubit,
          "Reset "+report.noise.reset,"Read "+report.noise.measurement].join(" · "))]:[]),
        el("small","",number(report.shots)+(report.adaptive?" cycles":report.runs[0].postselection?" attempts":" shots")+" · Seed "+report.seed)),
      el("div","",...report.runs.map((r,i) => el("strong","monospace",(report.adaptive ? "" : i ? "B " : "A ")+(r.rate==null?"—":rate(r.rate))))),btn));
  }
  $("history").replaceChildren(head,log);
}

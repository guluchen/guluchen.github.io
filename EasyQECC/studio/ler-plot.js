import { $, el, svg, show, number } from "./ui.js";
import { scientific, powerOfTen } from "./probability.js?v=curve1";
import { gateLabel, gateSummary, intervalLabel } from "./ler-curve.js?v=device1";
import { physicalRates } from "./noise.js?v=device1";

const referenceColor="#cab5ff";
const reference=(x1,y1,x2,y2)=>svg("line",{x1,y1,x2,y2,stroke:referenceColor,"stroke-width":1.8,
  "stroke-dasharray":"6 4","data-reference":"single-qubit"});

const color=series=>series==="Z" ? "#ffbb78" : "#58dbcb";
const hasLimit=curve=>curve.points.some(p=>p.runs.some(r=>r.rate===0));
const hasGap=curve=>curve.points.some(p=>p.runs.some(r=>!r.scored));
const axisLabel=v=>v===0?"1":powerOfTen(v);
const xLabel=p=>p.toExponential().startsWith("1e")?axisLabel(Math.round(Math.log10(p))):scientific(p,6);
const pointValue=r=>r.rate===0?r.interval?.[1]:r.rate;

function referenceIcon() {
  const glyph=svg("svg",{width:24,height:18,"aria-hidden":"true"});
  glyph.append(reference(0,9,24,9));
  return glyph;
}

function mark(series,x,y,upper=false,overlap=false) {
  // Nested outlines keep coincident X and Z observations visible without
  // displacing either measurement in p or in LER.
  const r=overlap?(series==="Z"?3:7):(series==="Z"?5:4);
  const outline=upper || (overlap && series==="X");
  const style={stroke:color(series),"stroke-width":2,fill:outline?"none":color(series),"stroke-linejoin":"round"};
  if(upper) return svg("polygon",{...style,points:[x-r-1,y-r,x+r+1,y-r,x,y+r].join(" ")});
  if(series==="Z") return svg("polygon",{...style,points:[x-r,y,x,y-r,x+r,y,x,y+r].join(" ")});
  return svg("circle",{...style,cx:x,cy:y,r});
}

// Keep chart geometry, error bars and zero-count conventions identical
// between the responsive view and the standalone SVG download.
function draw(curve,width,metadata) {
  const {points}=curve, small=width<500, exporting=!!metadata;
  const left=small?45:60, right=width-(small?20:32);
  const top=exporting?110:31, bottom=top+(exporting?330:small?212:245);
  const height=bottom+61+(exporting?37:0);
  const root=svg("svg",{width,height,viewBox:[0,0,width,height].join(" "),
    "font-family":"system-ui, sans-serif","font-size":small?11:13,fill:"#b5c7d0"});
  const line=(x1,y1,x2,y2,stroke="#31434f",attrs={})=>svg("line",{x1,y1,x2,y2,stroke,...attrs});
  const label=(x,y,text,attrs={})=>svg("text",{x,y,...attrs},text);
  root.append(svg("title",{},"Logical error rate at the end of the protocol vs physical error probability"),
    svg("rect",{width,height,fill:"#162028"}));
  if(exporting) {
    root.append(label(24,31,"Logical error rate vs p",{fill:"#e8eef2","font-size":21,"font-weight":650}),
      label(24,55,metadata));
    let x=31;
    for(const r of points[0].runs) {
      root.append(mark(r.series,x,79),label(x+13,84,r.name,{fill:color(r.series)}));
      x+=130;
    }
    root.append(reference(x-6,79,x+22,79),label(x+30,84,gateLabel(curve.model),{fill:referenceColor}));
    root.append(label(24,height-16,"End of protocol · 95% Wilson intervals"+
      (hasLimit(curve)?" · ▽ Zero failures at the 95% upper limit":"")+
      (hasGap(curve)?" · Gaps where no inputs passed":"")));
  }
  const low=Math.log10(points[0].p), high=Math.log10(points.at(-1).p);
  const xValues=points.map(({p})=>low===high?(left+right)/2:left+(right-left)*(Math.log10(p)-low)/(high-low));
  const positive=points.flatMap(p=>p.runs.flatMap(r=>[r.rate,...(r.interval??[])])).filter(v=>v>0);
  const rates=points.map(({p})=>physicalRates(curve.model,p).single_qubit);
  const domain=positive.concat(rates.filter(r=>r>0));
  const hi=domain.length?Math.ceil(Math.log10(Math.max(...domain))):0;
  const lo=domain.length?Math.min(hi-1,Math.floor(Math.log10(Math.min(...domain)))):-2;
  const y=v=>bottom-(Math.log10(v)-lo)*(bottom-top)/(hi-lo);
  root.append(svg("rect",{x:left,y:top,width:right-left,height:bottom-top,fill:"#101a22"}),
    label(left,top-12,"LER",{"font-weight":600,fill:"#e8eef2"}),
    label((right+left)/2,bottom+49,"Physical error probability p",{"text-anchor":"middle",fill:"#e8eef2"}));
  const spacing=Math.max(1,Math.ceil((hi-lo)*19/(bottom-top)));
  for(let i=lo;i<=hi;i+=spacing) {
    const yi=y(10**i);
    root.append(line(left,yi,right,yi),label(left-10,yi+4,axisLabel(i),{"text-anchor":"end"}));
  }
  // Keep the extreme ticks and as many inner labels as the viewport fits.
  let previous=-Infinity;
  for(const [i,x] of xValues.entries()) {
    const first=i===0, last=i===points.length-1;
    root.append(line(x,top,x,bottom,"#31434f",{"stroke-dasharray":"3 4"}));
    if(first || last || x-previous>(small?91:111) && right-x>(small?91:111)) {
      const text=xLabel(points[i].p);
      const pad=text.length*(small?3.3:4);
      root.append(label(Math.max(pad,Math.min(width-pad,x)),bottom+21,text,{"text-anchor":"middle"}));
      previous=x;
    }
  }
  if(positive.length && rates.every(r=>r>0)) {
    const x=xValues[0], single=points.length===1;
    root.append(reference(single?x-25:x,y(rates[0]),single?x+25:xValues.at(-1),y(rates.at(-1))));
  }
  const guide=line(0,top,0,bottom,"#a4c0d2",{"stroke-dasharray":"4 3","stroke-width":1.5});
  if(!exporting) root.append(guide);
  const symbols=[];
  for(const [j,r] of points[0].runs.entries()) {
    const stroke=color(r.series);
    const series=svg("g",{"data-series":r.series});
    let prev=null;
    for(const [i,{p,runs}] of points.entries()) {
      const run=runs[j], x=xValues[i], value=pointValue(run);
      if(!(value>0)) {prev=null; continue;}
      const yi=y(value), zero=run.rate===0;
      if(!zero) {
        if(prev) series.append(line(prev.x,prev.y,x,yi,stroke,{"stroke-width":2.3}));
        const [a,b]=run.interval.map(y);
        series.append(svg("path",{d:"M"+x+" "+a+"V"+b+"m-4 0h8M"+(x-4)+" "+a+"h8",
          fill:"none",stroke,"stroke-width":1.4,opacity:.8}));
      }
      const other=runs[1-j] && pointValue(runs[1-j]);
      const symbol=mark(r.series,x,yi,zero,other>0 && Math.abs(y(other)-yi)<3);
      symbol.setAttribute("data-memory",r.series);
      symbol.setAttribute("data-p",p);
      symbol.setAttribute("data-kind",zero?"upper-limit":"estimate");
      symbols.push(symbol);
      prev=zero?null:{x,y:yi};
    }
    root.append(series);
  }
  root.append(...symbols);
  if(!positive.length) root.append(label((left+right)/2,(top+bottom)/2,
    "No accepted inputs",{"text-anchor":"middle",fill:"#e8eef2"}));
  return {root,xValues,guide};
}

export function lerPlot() {
  const plot=$("curvePlot"), meta=$("curveMeta");
  let curve=null, selected=0, chart=null;
  function inspect(i) {
    selected=i;
    const {p,runs}=curve.points[i], x=chart.xValues[i];
    chart.guide.setAttribute("x1",x);
    chart.guide.setAttribute("x2",x);
    const title="p = "+scientific(p,8);
    plot.setAttribute("aria-valuenow",i+1);
    const comparison=gateSummary(runs,physicalRates(curve.model,p));
    plot.setAttribute("aria-valuetext",[title,...runs.map(r=>r.name+" "+(r.scored?scientific(r.rate):"no accepted shots")),comparison].join(", "));
    const parts=runs.map(r=>{
      const name=el("span","",r.name);
      name.style.color=color(r.series);
      const row=el("div","curve-run",name,el("strong","",scientific(r.rate)));
      const unit=curve.boundary==="ideal_recovery"?"trial":curve.preparation.startsWith("verified")?"accepted input":"shot";
      if(r.scored) row.append(el("small","",number(r.failures)+(r.failures===1?" failure / ":" failures / ")+
        number(r.scored)+" "+unit+(r.scored===1?"":"s")),
        el("small","",intervalLabel({...r,shots:r.scored})));
      else row.append(el("small","","No accepted inputs"));
      if(curve.adaptive) {
        row.append(el("small","","Second sweep in "+number(r.triggered)+" of "+number(r.scored)+" trials"));
        if(r.single_fault_audit_passed===false) row.append(el("small","curve-warning","Single-fault audit failed. Diagnostic estimate."));
      }
      return row;
    });
    $("curveReadout").replaceChildren(el("strong","",title),...parts,el("div","gate-comparison",comparison));
  }
  function paint() {
    if(!curve || !plot.clientWidth) return;
    chart=draw(curve,plot.clientWidth);
    plot.replaceChildren(chart.root);
    inspect(selected);
  }
  // Wait until after layout to mutate the SVG. A redraw also changes the
  // observed height when a phone crosses the compact chart breakpoint.
  let resizeFrame=0;
  new ResizeObserver(()=>{
    if(!curve || resizeFrame) return;
    resizeFrame=requestAnimationFrame(()=>{
      resizeFrame=0;
      if(plot.clientWidth!==chart?.root.width.baseVal.value) paint();
    });
  }).observe(plot);
  // Synthetic pointer moves during a viewport resize, scroll or keyboard
  // navigation must not change the inspected observation.
  let usingKeys=false;
  plot.onblur=()=>{usingKeys=false;};
  function point(e) {
    if(!chart || !curve) return;
    if(e.type==="pointerdown") usingKeys=false;
    if(e.type==="pointermove" && !e.buttons && (usingKeys || e.pointerType==="touch" || !e.movementX)) return;
    const x=e.clientX-plot.getBoundingClientRect().left;
    const i=chart.xValues.reduce((best,v,j,a)=>Math.abs(v-x)<Math.abs(a[best]-x)?j:best,0);
    if(i!==selected) inspect(i);
  }
  plot.onpointermove=plot.onpointerdown=point;
  plot.onkeydown=e=>{
    if(!curve) return;
    const n=curve.points.length;
    const i={ArrowLeft:selected-1,ArrowRight:selected+1,ArrowUp:selected+1,ArrowDown:selected-1,Home:0,End:n-1}[e.key];
    if(typeof i!=="number") return;
    e.preventDefault();
    usingKeys=true;
    inspect(Math.max(0,Math.min(i,n-1)));
  };
  function render(data,p,protocol) {
    curve=data;
    show("curveActions",!!curve);
    show("curveResults",!!curve);
    if(!curve) {
      chart=null;
      meta.textContent="Choose Sweep p to plot simulated results, or estimate LER at several positive values of p.";
      return;
    }
    const {points,shots,seed,model,adaptive,preparation}=curve;
    const legacy=curve.boundary==="ideal_recovery";
    const unit=(legacy?" trial":preparation.startsWith("verified")?" attempt":" shot")+
      (shots===1?"":"s")+(legacy?"":" per basis");
    meta.textContent=[model.toUpperCase(),adaptive?"Flag-Bridge LUT":protocol,
      ...(legacy?["Ideal input"]:adaptive?[$("analysisMode").textContent]:[$("decoder").selectedOptions[0].textContent,$("analysisMode").textContent]),
      number(shots)+unit,"Seed "+seed].join(" · ");
    $("curveLegend").replaceChildren(...points[0].runs.map(r=>{
      const glyph=svg("svg",{width:18,height:18,"aria-hidden":"true"});
      glyph.append(mark(r.series,9,9));
      return el("span","",glyph,r.name);
    }),el("span","",referenceIcon(),gateLabel(model)),el("span","",points.length===1?"1 point":points.length+" points"));
    plot.setAttribute("aria-valuemin",1);
    plot.setAttribute("aria-valuemax",points.length);
    selected=Math.max(0,points.findIndex(point=>point.p===p));
    $("curveHint").textContent=(points.length===1?"Use Sweep p to add points. ":"Tap the plot or use ← → to inspect points. ")+
      "Log scales · Pointwise 95% Wilson intervals. The dashed line shows the error rate of one single-qubit gate. "+
      (hasLimit(curve)?"▽ marks the 95% upper limit for zero failures. ":"")+
      (hasGap(curve)?"Gaps indicate no accepted inputs. ":"")+
      (legacy?"One LER decision per complete protocol, with ideal recovery.":
        preparation.startsWith("verified")?"Only accepted attempts enter LER.":"Scored after final readout and decoding.");
    paint();
  }
  return {render,data:()=>curve,exportSVG:()=>new XMLSerializer().serializeToString(draw(curve,920,meta.textContent).root)};
}

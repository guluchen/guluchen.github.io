import {families, modes, report, fmt, ms, esc, chip, icon, title} from "./report.js?v=1";
import {mountPlayer} from "./player.js?v=1";
import {save} from "./inputs.js?v=1";

const $=id=>document.getElementById(id);
const phone=matchMedia("(max-width:920px)");
const key=(id,mode)=>id+"/"+mode;
let db, rows, visible=[], current=null, cleanup, page=0;
const index=new Map(),diagnostics=new Map();
const fields=["search","family","group","mode","status","sort"];
const pageSize=()=>phone.matches?5:9;
const comparisons=[
  {
    title:"The same circuit ran 14.3× faster",
    body:"For a 256-qubit QAOA mirror, padding wire names with zeros kept them in numeric order. The peak fell from 41,244 shared nodes to 1,043. Both runs proved the same property.",
    ids:["qaoa-0256-cycle-p1-ok-general","qaoa-0256-cycle-p1-ok-general-numeric"],
    names:["Lexicographic order","Numeric order"]
  },{
    title:"Checking fewer wires took longer",
    body:"On the same 75-qubit multiplier, checking the full output took 51 ms. Checking only the 15 readout wires reached the deadline in all three trials. The circuit has 17,077 gates.",
    ids:["qasm-0075-multiplier-full-ok","qasm-0075-multiplier-readout-ok"],
    names:["All 75 wires","15 readout wires"]
  },{
    title:"A two-layer QAOA mirror near 10 s",
    body:"With numeric wire order, 832 qubits finished in all three trials. The 864-qubit case timed out while processing gates. These measurements describe this circuit and machine.",
    ids:["qaoa-0832-cycle-p2-ok-general-numeric","qaoa-0864-cycle-p2-ok-general-numeric"],
    names:["832 qubits","864 qubits"]
  }
];

function linkFor(r){
  const url=new URL("./",location.href);
  url.searchParams.set("case",r.id);
  if(r.mode!=="verify")url.searchParams.set("mode",r.mode);
  return url.href;
}
function comparison(n) {
  const item=comparisons[n],pair=item.ids.map(id=>index.get(key(id,"verify")));
  const max=Math.max(...pair.map(r=>r.wall_ms??r.timeout_s*1000));
  $("comparison").innerHTML='<div><h3>'+item.title+'</h3><p>'+item.body+'</p></div><div class="pair">'+
    pair.map((r,i)=>{
      const late=r.status==="TIMEOUT";
      return '<a href="'+linkFor(r)+'" data-case="'+r.id+'" class="'+(late?"late":"")+'"><div class="measure-label"><span>'+
        item.names[i]+'</span><strong>'+(late?"Timeout · 10 s":ms(r.wall_ms))+'</strong>'+icon("next")+
        '</div><div class="bar'+(late?" stop":"")+'" aria-hidden="true"><i style="width:'+((r.wall_ms??max)*100/max)+'%"></i></div></a>';
    }).join("")+'</div>';
  document.querySelectorAll("[data-pair]").forEach(el=>el.setAttribute("aria-pressed",String(+el.dataset.pair===n)));
}
function match(r,q) {
  if(r.mode!==$("mode").value)return false;
  for(const k of ["family","group","status"])if($(k).value && r[k]!==$(k).value)return false;
  return !q.length||q.every(word=>(r.id+" "+r.n+" "+r.size+" "+families[r.family]+" "+title(r)+" "+(r.qasm||"")).toLowerCase().includes(word));
}
function ordering(){
  const pos=Object.keys(families);
  const normal=(a,b)=>pos.indexOf(a.family)-pos.indexOf(b.family)||
    Number(b.variant==="bell")-Number(a.variant==="bell")||a.size-b.size||a.variant.localeCompare(b.variant,"en");
  const compare={
    width:(a,b)=>b.n-a.n,
    slow:(a,b)=>(b.wall_ms??-1)-(a.wall_ms??-1),
    fast:(a,b)=>(a.wall_ms??Infinity)-(b.wall_ms??Infinity),
    memory:(a,b)=>b.max_rss_mib-a.max_rss_mib,
    stopped:(a,b)=>Number(a.wall_ms!=null)-Number(b.wall_ms!=null)
  }[$("sort").value];
  return compare?(a,b)=>compare(a,b)||normal(a,b):normal;
}
function drawList() {
  const size=pageSize(),start=page*size;
  const count=visible.length, last=Math.min(start+size,count);
  $("list").innerHTML=visible.slice(start,last).map(r=>
    '<tr data-id="'+r.id+'" class="'+(r===current?"selected":"")+'"><td><button aria-current="'+String(current===r)+'">'+
    esc(title(r))+'<small>'+esc(r.variant)+'</small></button></td><td>'+fmt(r.n)+'</td><td class="median">'+
    ms(r.wall_ms)+'</td><td>'+chip(r.status)+'</td></tr>').join("");
  $("prev").disabled=!start;$("next-page").disabled=last===count;
  $("pagination").textContent=count?(start+1)+"–"+last+" of "+fmt(count):"0 cases";
  $("empty").hidden=!!count;
  $("count").textContent=fmt(count)+(count===1?" case":" cases");
  $("csv").disabled=!count;
  $("csv").title="Export "+fmt(count)+" filtered native results";
}
function drawDetail(r) {
  if(current===r)return;
  cleanup?.();cleanup=null;
  current=r||null;
  $("detail").hidden=!r;
  if (!r) {$("detail").replaceChildren();return;}
  const related=Object.keys(modes).map(m=>index.get(key(r.id,m))).filter(Boolean);
  $("detail").innerHTML=report(r,related,diagnostics.get(key(r.id,r.mode)));
  cleanup=mountPlayer(db,r);
  const copy=$("copy");
  copy.onclick=async()=>{
    const link=linkFor(r);
    try{
      await navigator.clipboard.writeText(link);
      copy.textContent="Copied";
      setTimeout(()=>{copy.innerHTML=icon("link")+"Copy link";},1800);
    }catch{
      const field=document.createElement("input");
      field.value=link;field.readOnly=true;field.setAttribute("aria-label","Case link");
      copy.parentNode.after(field);field.select();
    }
  };
}
function focusCase() {
  const el=$(phone.matches?"detail":"cases");
  $("detail").focus({preventScroll:true});
  el.scrollIntoView({block:"start"});
}
function setCase(r,write=true) {
  drawDetail(r);drawList();
  if(write)history.replaceState(null,"",r?linkFor(r):new URL("./",location.href));
}
function filter(preferred=current,write=true) {
  const q=$("search").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  visible=rows.filter(r=>match(r,q)).sort(ordering());
  const selected=visible.includes(preferred)?preferred:visible[0];
  page=Math.floor(Math.max(0,visible.indexOf(selected))/pageSize());
  setCase(selected,write);
}
function reset(mode="verify"){
  fields.forEach(k=>{if(k==="search")$(k).value="";else $(k).selectedIndex=0;});
  $("mode").value=mode;
}
function openCase(id,mode="verify"){
  const target=index.get(key(id,mode));
  if(!target)return;
  reset(mode);filter(target);focusCase();
}
function turn(delta) {
  page+=delta;
  setCase(visible[page*pageSize()]);
  if ($("cases").getBoundingClientRect().top<0) $("cases").scrollIntoView({block:"start"});
}
function option(id,value,display){$(id).add(new Option(display,value));}
function bind() {
  for(const [k,v] of Object.entries(families))option("family",k,v);
  for(const [k,v] of Object.entries(modes))option("mode",k,v);
  for(const s of ["SAT","UNSAT","MINIMUM","LIMIT","TIMEOUT","MIXED","CRASH"])option("status",s,s);
  for (const id of fields) $(id).addEventListener(id==="search"?"input":"change",()=>{
    if(id==="mode"){
      const target=current&&index.get(key(current.id,$("mode").value));
      $("status").value="";
      filter(target||null);
    }else filter(id==="sort"?null:current);
  });
  $("clear").onclick=$("reset-empty").onclick=()=>{reset();filter(null);};
  $("prev").onclick=()=>turn(-1);
  $("next-page").onclick=()=>turn(1);
  $("list").onclick=e=>{
    const tr=e.target.closest("tr[data-id]");
    if(!tr)return;
    setCase(index.get(key(tr.dataset.id,$("mode").value)));
    if(phone.matches || $("detail").getBoundingClientRect().top<-120)focusCase();
    else if(e.detail===0)$("list").querySelector(".selected button")?.focus({preventScroll:true});
  };
  $("comparisons").onclick=e=>{
    const button=e.target.closest("[data-pair]"),a=e.target.closest("[data-case]");
    if(button) comparison(+button.dataset.pair);
    if(a&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){e.preventDefault();openCase(a.dataset.case);}
  };
  $("detail").onclick=e=>{
    const chosen=e.target.closest("[data-mode]");
    if(!chosen)return;
    const target=index.get(key(current.id,chosen.dataset.mode));
    $("status").value="";$("mode").value=target.mode;
    filter(target);focusCase();
  };
  $("csv").onclick=()=>{
    const lines=[db.columns,...visible.map(r=>db.columns.map(k=>r[k]??""))];
    const csv=lines.map(line=>line.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(",")).join("\r\n");
    save("quantumsmt-"+$("mode").value+"-selection.csv","\ufeff"+csv+"\r\n","text/csv;charset=utf-8");
  };
  phone.addEventListener("change",()=>{
    page=Math.floor(Math.max(0,visible.indexOf(current))/pageSize());drawList();
  });
  window.addEventListener("pagehide",event=>{if(!event.persisted)cleanup?.();});
}

async function init(){
  const response=await fetch("./results.json?v=1");
  if(!response.ok)throw Error("Missing benchmark data.");
  db=await response.json();
  rows=[];
  db.rows.forEach((values,i)=>{
    const row=Object.fromEntries(db.columns.map((k,j)=>[k,values[j]]));
    row.runs=db.samples[i];
    const k=key(row.id,row.mode);
    if(row.group==="long"||row.group==="explicit-2g")diagnostics.set(k,row);
    else {rows.push(row);index.set(k,row);}
  });
  $("digest").textContent="ZIP SHA-256 · "+db.sha256;
  $("bundle").title="All 602 inputs and recorded results · "+(db.bytes/1048576).toFixed(1)+" MiB";
  bind();comparison(0);
  const params=new URLSearchParams(location.search);
  const id=params.get("case"),mode=params.get("mode")||"verify";
  const requested=index.get(key(id,mode));
  reset(requested?.mode);filter(requested??null,false);
  $("comparisons").hidden=$("explorer").hidden=false;
  if((id||params.has("mode"))&&!requested) {
    $("loading").className="notice";
    $("loading").textContent="The requested case or mode is unavailable. Showing the full suite.";
  }else $("loading").hidden=true;
  if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();
  else if(requested)focusCase();
}
init().catch(()=>{
  $("loading").hidden=false;
  $("loading").innerHTML='The interactive results could not load. <a href="">Retry</a> or <a href="./quantumsmt-benchmarks.zip" download>download the complete ZIP</a>.';
});

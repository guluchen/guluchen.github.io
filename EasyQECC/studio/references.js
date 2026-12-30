import { $, el, icon } from "./ui.js";
import { sourceInfo } from "./papers.js?v=device1";
import { title } from "./pcm.js?v=place1";
import { isDevice } from "./device-noise.js?v=device1";

const sections=[
  ["PCM & placement","EasyQECC selects physical sites. Direct uses one local ancilla. Mixed allows each check to use its own geometry.",["tree","tangled","cadical","catalog"]],
  ["Encoding","EasyQECC builds and checks the input circuits, including hardware routing and optional verification.",["stabilizer","cc"]],
  ["Syndrome extraction","The selected checks determine which gates, readouts and frame updates the circuit needs.",["bridge","boris","extended","alpha"]],
  ["Analysis","EasyQECC measures failure over the complete protocol. Its fixed-circuit LUT scores up to two events and can fall back to BP + OSD-0.",["sd6","idle","bpFirst","bp"]],
  ["Circuit files","",["stim","qasm2","qasm3"]],
  ["Device noise","The selected model lists its calibration date, missing values and time assumptions under Model assumptions & sources.",
    ["avgFidelity","idleTwirl","garnetTime","emeraldFit","iqmTopology"]],
  ["Further reading","",["quits"]],
];

function current(c) {
  const [heading]=sections[c.step-1];
  const keys=[];
  const geometry=()=>{
    if(c.types.includes("bridge")) keys.push("tree");
    if(c.types.includes("tangled")) keys.push("tangled");
  };
  const noise=()=>{
    if(["sd6","si1000"].includes(c.noise)) keys.push("sd6");
    if(c.noise==="custom" && c.autoIdle) keys.push("idle");
    if(isDevice(c.noise)) {
      keys.push("avgFidelity","idleTwirl");
      if(c.noise==="garnet-20261230") keys.push("garnetTime","iqmTopology");
      if(c.noise==="emerald-20261230") {
        keys.push("iqmTopology");
        if($("emeraldFit").checked) keys.push("emeraldFit");
      }
    }
  };
  let note;
  if(c.step===1) {
    if(c.hasPoint) {
      const counts=c.types.map(kind=>c.routes.filter(r=>r.kind===kind).length+" "+title(kind));
      note=title(c.method)+" selected. "+counts.join(" · ")+" checks.";
      geometry();
    } else {
      note=c.place ? "EasyQECC keeps your matrix fixed and searches for sites and per-check contacts." :
        "EasyQECC searches for Pauli rows and physical sites together.";
      if(["bridge","mixed"].includes(c.method)) keys.push("tree");
      if(["tangled","mixed"].includes(c.method)) keys.push("tangled");
    }
    if(c.source || c.catalog) keys.push("catalog");
    if(!c.imported) keys.push("cadical");
  } else if(c.step===2) {
    note=sections[1][1];
    keys.push("stabilizer","cc");
    if(c.preparation==="projected") geometry();
    if(!["ideal","product"].includes(c.preparation)) noise();
  } else if(c.step===3) {
    note=c.types.map(title).join(", ")+" checks. "+c.protocolName+".";
    keys.push(...c.sources);
    if(c.strategy==="joint") keys.push("alpha");
    keys.push("cc");
    if(isDevice(c.noise)) noise();
  } else {
    note="EasyQECC scores the logical result at the end of the complete protocol.";
    if(c.decoder==="flag") keys.push("bridge");
    if(["lut","lut-bp"].includes(c.decoder)) note+=" Its lookup table scores up to two detector error events.";
    if(c.decoder==="lut-bp") note+=" A miss goes to BP + OSD-0.";
    if(["bp","lut-bp"].includes(c.decoder)) keys.push("bpFirst");
    if(["bp","osd","lut-bp"].includes(c.decoder)) keys.push("bp");
    noise();
  }
  return [heading,note,keys];
}

function link(text,url) {
  const a=el("a","text-link",text," ",icon("arrow"));
  a.href=url;
  a.target="_blank";
  a.rel="noopener noreferrer";
  return a;
}

function card(key,source) {
  const p=sourceInfo(key,source);
  const article=el("article","paper",
    el("div","paper-heading",el("strong","",p.name),el("small","",p.role)),
    el("p","",p.use),el("small","",p.author),link(p.title,p.url));
  if(p.extra) article.append(link(...p.extra));
  article.dataset.source=key;
  return article;
}

export function openReferences(context) {
  const dialog=$("citations");
  const render=all=>{
    $("refsStep").setAttribute("aria-pressed",String(!all));
    $("refsAll").setAttribute("aria-pressed",String(all));
    const groups=all ? sections : [current(context)];
    $("referenceList").replaceChildren(...groups.map(([name,description,keys])=>{
      const section=el("section","",el("h3","",name));
      if(description) section.append(el("p","",description));
      section.append(...keys.map(key=>card(key,all?null:context.source)));
      return section;
    }));
    dialog.scrollTop=0;
  };
  $("refsStep").onclick=()=>render(false);
  $("refsAll").onclick=()=>render(true);
  render(false);
  dialog.showModal();
  dialog.scrollTop=0;
}

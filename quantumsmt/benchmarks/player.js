import {readInput, save} from "./inputs.js?v=1";
import {icon, ms, fmt, chip, esc} from "./report.js?v=1";

function preview(row, input, node) {
  const limit = 6000;
  const snippet = (label, text) => '<p class="help">'+label+
    (text.length>limit?" · First 6,000 characters":"")+'</p><pre tabindex="0">'+esc(text.slice(0,limit))+
    (text.length>limit?"\n…":"")+'</pre>';
  if (input.qpf) {
    const url = new URL("../", location.href);
    url.hash = new URLSearchParams({q:input.qpf,s:input.sigma??"",e:"benchmark-"+row.id}).toString();
    node.innerHTML = snippet("Quantum predicate formula C",input.qpf)+
      (input.sigma?snippet("Classical constraints Σ",input.sigma):'<p class="help">Σ is unconstrained.</p>')+
      '<div class="actions">'+(url.href.length<=16000?'<a href="'+esc(url.href)+'" class="btn small" target="_blank" rel="noopener">Open in editor '+icon("external")+'</a>':"")+
      '<button class="btn small" id="get-qpf">Save QPF</button>'+
      (input.sigma?'<button class="btn small" id="get-sigma">Save Σ</button>':"")+'</div>';
    node.querySelector("#get-qpf").onclick=()=>save(row.id+".qpf",input.qpf);
    if(input.sigma) node.querySelector("#get-sigma").onclick=()=>save(row.id+".sigma",input.sigma);
  } else {
    const forward = input.gates.trimEnd().split("\n").reverse().join(";\n")+";";
    node.innerHTML = '<p class="help">Displayed in forward execution order. The downloaded JSON stores gates in reverse order for weakest-precondition computation.</p>'+
      snippet("Precondition A", input.stream.pre)+snippet("Circuit P · "+fmt(input.stream.count)+" gates",forward)+
      snippet("Postcondition B", input.stream.post)+(input.sigma?snippet("Classical constraints Σ",input.sigma):"")+
      (input.stream.basis?'<p class="help">This input also supplies a basis description of the assertions.</p>':"");
  }
  node.insertAdjacentHTML("beforeend",'<p class="digest">Input SHA-256 · '+esc(row.input_sha256)+'</p>');
}

export function mountPlayer(db, row) {
  const $ = id=>document.getElementById(id);
  const action=$("replay"), output=$("live-status"), backend=$("backend"), source=$("source");
  const controller=new AbortController();
  let pending, attempt=0, timer, worker;
  function payload() {
    if (!pending) pending=readInput(db,row,controller.signal).catch(e=>{pending=null;throw e;});
    return pending;
  }
  function inputError() {
    return 'Input unavailable. Retry or <a href="./quantumsmt-benchmarks.zip" download>download the complete ZIP</a> to inspect the original JSON.';
  }
  function end(html) {
    attempt++;
    worker?.terminate();
    worker=null;
    clearTimeout(timer);
    action.innerHTML=icon("run")+"Run case";
    backend.disabled=false;
    output.innerHTML=html;
  }
  action.onclick=async()=>{
    if (backend.disabled) return end("Cancelled. No conclusion was reached.");
    const seq=++attempt;
    backend.disabled=true;
    action.innerHTML=icon("stop")+"Cancel";
    output.textContent="Checking the input…";
    const fail=()=>end("The WebAssembly worker stopped. No conclusion was reached.");
    let payloadData;
    try { payloadData=await payload(); }
    catch { if(seq===attempt)end(inputError());return; }
    if(seq!==attempt)return;
    const explicit=backend.value==="explicit", label=explicit?"Explicit":"SWTA / WFA";
    try {
      worker=new Worker(new URL("./replay.js?v=1",import.meta.url));
      output.textContent="Loading WebAssembly…";
      timer=setTimeout(()=>end("The WebAssembly module did not load in time."),90000);
      function timeout(){end(chip("TIMEOUT")+" "+label+" reached the 10 s browser deadline. No conclusion was reached.");}
      worker.onerror=evt=>{evt.preventDefault();if(seq===attempt) fail();};
      worker.onmessage=({data:d})=>{
        if (seq!==attempt) return;
        if (d.type==="started") {
          clearTimeout(timer);timer=setTimeout(timeout,10000);
          output.textContent="Running "+label+" on this device…";
        } else if (d.type==="progress") {
          output.textContent="Running "+label+" · "+fmt(d.done)+" / "+fmt(d.total)+" gates";
        } else if (d.type==="done") {
          if(d.ms>10000)return timeout();
          const decided=["SAT","UNSAT"].includes(d.status);
          const note=decided?(d.status===row.expected?"Matches the expected order result.":"Differs from the expected order result."):
            (d.message||"No conclusion was reached.");
          end(chip(d.status)+" "+label+(decided?" · "+ms(d.ms):"")+"<br>"+esc(note));
        } else fail();
      };
      worker.postMessage({input:payloadData.input,explicit});
    } catch { fail(); }
  };
  backend.onchange=()=>{output.textContent="";};
  const files=$("get-json");
  files.onclick=async()=>{
    files.disabled=true;
    try {
      const {raw}=await payload();
      if (!controller.signal.aborted) save(row.id+".json",raw,"application/json");
    } catch { if(!controller.signal.aborted)output.innerHTML=inputError(); }
    finally {files.disabled=false;}
  };
  const toggle=$("view-source");
  toggle.onclick=async()=>{
    source.hidden=!source.hidden;
    toggle.textContent=source.hidden?"View input":"Hide input";
    toggle.setAttribute("aria-expanded", String(!source.hidden));
    if (source.hidden||source.dataset.ready)return;
    source.textContent="Checking the input…";
    try {
      const {input}=await payload();
      if(controller.signal.aborted)return;
      preview(row,input,source);source.dataset.ready="true";
    } catch {source.innerHTML=inputError();}
  };
  return ()=>{attempt++;controller.abort();clearTimeout(timer);worker?.terminate();};
}

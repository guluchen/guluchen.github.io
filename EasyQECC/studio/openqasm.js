// OpenQASM for the scheduled gates and for the exact Stim streams produced by
// memory.js. This is intentionally not a general-purpose Stim parser.
import { adaptiveIO, DATA_EXIT } from "./adaptive-io.js?v=shared1";
import { noiseLayers } from "./noise.js?v=timing1";

const one={X:"x",Y:"y",Z:"z",H:"h",S:"s",S_DAG:"sdg"};
const two={CX:"cx",CY:"cy",CZ:"cz"};
const clean=value=>String(value).replace(/ · /g," - ").replace(/[^\x20-\x7e]/g," ").trim();
const wire=q=>"q["+q+"]";

class Program {
  constructor(hw,data,version,split=false) {
    if(version!==2 && version!==3) throw Error("Choose OpenQASM 2.0 or 3.0.");
    this.v=version;
    this.ids=hw.ids;
    this.data=data;
    this.sites=new Set();
    this.split=version===2 && split;
    this.body=[];
    this.registers=[];
    this.count=0;
    for(const q of data) this.site(q);
  }
  site(q) {
    if(!Number.isSafeInteger(q) || q<0 || q>=this.ids.length) throw Error("Unknown OpenQASM wire.");
    this.sites.add(q);
    return wire(q);
  }
  bit(index) {
    if(!Number.isInteger(index) || index<0 || index>=this.count) throw Error("Missing measurement for OpenQASM feedback.");
    return this.split?"m"+index+"[0]":(this.stream??"c")+"["+index+"]";
  }
  feedback(axis,q,index) {
    const bit=this.bit(index), gate=one[axis]+" "+this.site(q)+";";
    this.body.push(this.split ? "if(m"+index+"==1) "+gate : "if ("+bit+") { "+gate+" }");
  }
  gate(op,q,target,output) {
    const a=this.site(q);
    if(Object.hasOwn(two,op)) {
      if(target===q) throw Error("Repeated OpenQASM wire.");
      this.body.push(two[op]+" "+a+", "+this.site(target)+";");
      return;
    }
    if(target!=null) throw Error("Unexpected target in "+op+".");
    const emit=g=>this.body.push(g+" "+a+";");
    if(Object.hasOwn(one,op)) {emit(one[op]);return;}
    // H_YZ = S H S†, up to global phase. S† acts first.
    if(op==="H_YZ") {emit("sdg");emit("h");emit("s");return;}
    if(/^R[XYZ]?$/.test(op)) {
      emit("reset");
      if(op==="RX" || op==="RY") emit("h");
      if(op==="RY") emit("s");
      return;
    }
    if(/^M[XYZ]?$/.test(op)) {
      // Rotate back after projection to preserve the measured eigenstate.
      if(op==="MY") emit("sdg");
      if(op==="MX" || op==="MY") emit("h");
      const i=this.count++;
      const b=output??this.bit(i);
      this.body.push(this.v===3 ? b+" = measure "+a+";" : "measure "+a+" -> "+b+";");
      if(op==="MX" || op==="MY") emit("h");
      if(op==="MY") emit("s");
      return i;
    }
    throw Error("Unsupported OpenQASM operation "+clean(op)+".");
  }
  finish(title,notes=[]) {
    const sites=[...this.sites].sort((a,b)=>a-b);
    const n=sites.at(-1)+1;
    if(!n) throw Error("Empty OpenQASM circuit.");
    const header=["OPENQASM "+this.v+".0;",this.v===3?'include "stdgates.inc";':'include "qelib1.inc";',"",
      "// EasyQECC - "+clean(title),
      "// Ideal operations. Simulated noise and classical decoding are external.",
      "// Barriers separate layers. They do not specify elapsed time.",
      ...notes.map(s=>"// "+clean(s)),
      "// Data in PCM column order: "+this.data.map(wire).join(", ")];
    for(const q of sites) if(String(q)!==String(this.ids[q])) {
      header.push("// "+wire(q)+" = hardware site "+clean(this.ids[q]));
    }
    header.push("",this.v===3 ? "qubit["+n+"] q;" : "qreg q["+n+"];");
    if(this.registers.length) header.push(...this.registers);
    else if(this.split) {
      // OpenQASM 2 conditions compare a whole register. Give each measurement
      // its own register when the circuit needs single-bit feed-forward.
      for(let i=0;i<this.count;i++) header.push("creg m"+i+"[1];");
    } else if(this.count) header.push(this.v===3?"bit["+this.count+"] c;":"creg c["+this.count+"];");
    return header.concat("",this.body,"").join("\n");
  }
}

function appendStim(out,stim) {
  const record=token=>{
    const m=/^rec\[-([1-9]\d*)\]$/.exec(token);
    if(!m) throw Error("Invalid measurement reference.");
    const i=out.count-Number(m[1]);
    out.bit(i);
    return i;
  };
  let detectors=0,observables=0;
  for(const line of stim.trimEnd().split("\n")) {
    if(line==="TICK") {out.body.push("barrier q;");continue;}
    const [op,...args]=line.split(" ");
    if(/^(?:DEPOLARIZE[12]|[XYZ]_ERROR)\([\d.eE+-]+\)$/.test(op)) continue;
    if(op==="DETECTOR" || /^OBSERVABLE_INCLUDE\(\d+\)$/.test(op)) {
      const label=op==="DETECTOR"?"DETECTOR "+detectors++:op;
      if(op!=="DETECTOR") observables++;
      out.body.push("// "+label+" = "+args.map(t=>out.bit(record(t))).join(" ^ "));
    } else if(/^C[XYZ]$/.test(op) && args[0]?.startsWith("rec[")) {
      if(args.length!==2) throw Error("Invalid frame update.");
      out.feedback(op[1],Number(args[1]),record(args[0]));
    } else {
      // Stim M(p) flips the *record* with probability p. Export its ideal M.
      const name=/^M\([\d.eE+-]+\)$/.test(op)?"M":op;
      if(args.length!==(Object.hasOwn(two,name)?2:1) || !args.every(a=>/^\d+$/.test(a)))
        throw Error("Unsupported instruction in the generated circuit.");
      out.gate(name,Number(args[0]),args.length===2?Number(args[1]):undefined);
    }
  }
  return {detectors,observables};
}

// The two complementary memory experiments can swap the historical A/B order.
// Keep the original readout indices even for the normalized k > 1 labels.
export function inputQasm(p,hw,file,memory,{version=3,full=false,preparation}={}) {
  const stim=file.stim;
  if(!stim || !memory || memory.axis!==file.axis) throw Error("Build the selected input first.");
  const feedback=/^C[XYZ] rec\[/m.test(stim);
  const out=new Program(hw,p.data,version,feedback);
  const notes=[memory.name+" - file "+file.axis+", preparation "+preparation+"."];
  if(preparation==="product") notes.push(full?
    "Local initialization only. The first extraction round establishes the syndrome reference.":
    "Local initialization only. No encoding or stabilizer projection. The output may be outside the code space.");
  if(preparation==="ideal") notes.push("Ideal reference preparation may use nonlocal gates.");
  const {detectors,observables}=appendStim(out,stim);
  const verify=file.encoding?.verification?.detectors;
  if(out.count) notes.push("Measurement bits follow Stim record order, starting at zero.");
  if(feedback) notes.push("Virtual Pauli updates are emitted as conditional gates.");
  if(verify) notes.push("Postselect by keeping shots with the first "+verify+" measurement bits all zero.");
  if(full) {
    if(observables!==file.observables || detectors!==file.detectors) throw Error("Memory output count mismatch.");
    for(const [i,{terms}] of memory.observables.entries()) {
      notes.push("Logical "+(i+1)+" = "+terms.map(j=>"OBSERVABLE_INCLUDE("+j+")").join(" ^ "));
    }
  }
  return out.finish(full?"Full memory circuit":preparation==="product"?"Product state preparation":"Input preparation only",notes);
}

// Emit the layers as displayed, before the memory experiment translates
// interactions to the noise model's native gate set.
export function extractionQasm(p,hw,plan,version=3) {
  if(plan.id==="flag-bridge") return adaptiveQasm(p,hw,plan,version);
  const out=new Program(hw,p.data,version,plan.stats.frames>0);
  for(const [i,layers] of plan.rounds.entries()) {
    out.body.push("// Round "+(i+1));
    const roots=p.routes.map(()=>[]);
    for(const layer of layers) {
      for(const {op,q,target,row,pass} of layer) {
        const root=p.routes[row].sites[0];
        if(/^IF_[XYZ]$/.test(op)) {
          // The Tangled correction fires on equal root readouts (00 or 11).
          const axis=op.at(-1);
          out.body.push("// S"+(row+1)+" - update the frame on equal root readings.");
          out.gate(axis,q);
          for(const j of [0,1]) out.feedback(axis,q,roots[row][j]);
        } else {
          if(op.startsWith("M")) out.body.push("// S"+(row+1)+" pass "+(pass+1)+" - "+(q===root?"root":"auxiliary"));
          const index=out.gate(op,q,target);
          if(index!=null && q===root) roots[row][pass]=index;
        }
      }
      out.body.push("barrier q;");
    }
  }
  if(out.count!==plan.stats.reads) throw Error("Extraction readout count mismatch.");
  return out.finish("Extraction only - "+plan.name,["Supply the prepared data on entry. All scheduled rounds are included.",
    "Pauli frame updates are explicit gates. Final data readout is external."]);
}

// Execute one whole check before testing its root and flags. Keep one
// register per check so every conditional reads only initialized bits.
// A copy of the retry block in each mutually exclusive branch also works
// with importers limited to comparisons of a register against an integer.
function adaptiveQasm(p,hw,plan,version,endpoints) {
  if(version!==3) throw Error("Adaptive extraction requires OpenQASM 3.0.");
  if(plan.rounds.length!==2 || JSON.stringify(plan.rounds[0])!==JSON.stringify(plan.rounds[1]))
    throw Error("Adaptive extraction needs matching sweeps.");
  const out=new Program(hw,p.data,version);
  const groups=new Map();
  let previous;
  for(const layer of endpoints?noiseLayers(plan.rounds[0],endpoints.noise):plan.rounds[0]) {
    const row=layer[0]?.row;
    if(!p.routes[row] || !layer.every(g=>g.row===row) || (previous!==row && groups.has(row)))
      throw Error("Adaptive checks must run one at a time.");
    if(!groups.has(row)) groups.set(row,[]);
    groups.get(row).push(layer);
    previous=row;
  }
  if(groups.size!==p.routes.length || groups.size>16 || (plan.order && [...groups.keys()].join()!==plan.order.join()))
    throw Error("Inconsistent adaptive order.");
  const scan=[], retry=[];
  for(const [row,layers] of groups) {
    const r=p.routes[row], sites=r.sites.concat(r.flags);
    for(const prefix of ["scan","retry"]) {
      const reg=prefix+(row+1);
      out.registers.push("bit["+sites.length+"] "+reg+"; // S"+(row+1)+" on "+sites.map(wire).join(", "));
      const read=new Set();
      for(const layer of layers) {
        for(const {op,q,target} of layer) {
          if(op==="M") {
            if(read.has(q) || !sites.includes(q)) throw Error("Unexpected adaptive measurement.");
            read.add(q);
            out.gate(op,q,target,reg+"["+sites.indexOf(q)+"]");
          } else out.gate(op,q,target);
        }
        out.body.push("barrier q;");
      }
      if(read.size!==sites.length) throw Error("Incomplete adaptive readout.");
      const block=out.body.splice(0);
      if(prefix==="scan") scan.push({reg,block});
      else retry.push(...block);
    }
  }
  if(plan.stats.reads!==out.count) throw Error("Adaptive readout count mismatch.");
  function emit(i,indent) {
    if(i===scan.length) {out.body.push(indent+"// All readouts were zero. No retry.");return;}
    const {reg,block}=scan[i];
    for(const s of block) out.body.push(indent+s);
    out.body.push(indent+"if ("+reg+" == 0) {");
    emit(i+1,indent+"  ");
    out.body.push(indent+"} else {");
    for(const s of retry) out.body.push(indent+"  "+s);
    out.body.push(indent+"}");
  }
  const notes=["The first nonzero check triggers one full retry.",
    "Bit 0 is the syndrome. Subsequent bits are bridge and flag readouts in route order.",
    "Ignore skipped registers. Decode externally with the triggering flags and retry syndromes."];
  if(!endpoints) {
    emit(0,"");
    notes.unshift("Supply the prepared logical input. Final scoring is external.");
    return out.finish("Adaptive Flag-Bridge extraction only",notes);
  }
  const {io,memory}=endpoints;
  const write=(name,part)=>{
    out.stream=name;
    out.count=0;
    if(part.count) out.registers.push("bit["+part.count+"] "+name+";");
    appendStim(out,part.lines.join("\n"));
    if(out.count!==part.count) throw Error("Adaptive memory output count mismatch.");
  };
  notes.unshift(memory.name+" - "+io.preparation+" input and final data readout.");
  if(io.preparation==="ideal") notes.push("Ideal reference preparation may use nonlocal gates.");
  write("verify",io.input);
  if(io.input.count) {
    notes.push("Accept only when all preparation verifier bits are zero. Otherwise skip extraction and readout.");
    out.body.push("if (verify == 0) {");
  }
  const first=out.body.length;
  emit(0,"");
  out.body.push("// Terminal parity comments precede classical frame correction.");
  write("data_bits",io.output);
  if(io.input.count) {
    for(let i=first;i<out.body.length;i++) out.body[i]="  "+out.body[i];
    out.body.push("}");
  }
  notes.push("Apply the LUT correction to data bits, then use the minimum-flip terminal decoder.");
  for(const [i,{terms}] of memory.observables.entries())
    notes.push("Logical "+(i+1)+" = "+terms.map(j=>"OBSERVABLE_INCLUDE("+j+")").join(" ^ "));
  return out.finish("Full adaptive Flag-Bridge memory",notes);
}

export function adaptiveMemoryQasm(p,hw,plan,noise,preparation,memory,version=3) {
  if(plan.id!=="flag-bridge" || plan.exit!==DATA_EXIT)
    throw Error("Choose final data readout for a full adaptive memory.");
  const io=adaptiveIO(p,{...plan,hw},noise,preparation,memory.axes);
  return adaptiveQasm(p,hw,plan,version,{io,memory,noise});
}

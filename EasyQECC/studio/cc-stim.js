// Convert the restricted Stim emitted by memory.js into DistQLDPC2's
// supported gate set. Inline record-controlled Paulis by tracking their
// effects on future measurement parities. Never add, remove or split
// physical noise locations when decomposing an ideal Clifford.
function xor(a=[],b=[]) {
  if(!a.length) return b;
  if(!b.length) return a;
  const s=new Set(a);
  for(const i of b) if(!s.delete(i)) s.add(i);
  return [...s];
}
export function solverStim(text) {
  const lines=[], records=[], x=[], z=[];
  function lookup(token) {
    const m=/^rec\[-([1-9]\d*)\]$/.exec(token);
    const row=m && records[records.length-Number(m[1])];
    if(!row) throw Error("Invalid Stim measurement reference.");
    return row;
  }
  function gate(op,a,b) {
    const name=op.split("(")[0];
    switch(name) {
      case "RY": gate("R",a);gate("H",a);gate("S",a);return;
      case "MY":
        gate("S_DAG",a);gate("H",a);gate(op.replace("MY","M"),a);
        gate("H",a);gate("S",a);return;
      case "H_YZ": gate("S_DAG",a);gate("H",a);gate("S",a);return;
      case "CY": gate("S_DAG",b);gate("CX",a,b);gate("S",b);return;
      case "R": case "RX": x[a]=z[a]=[];break;
      case "H": [x[a],z[a]]=[z[a],x[a]];break;
      case "S": case "S_DAG": z[a]=xor(z[a],x[a]);break;
      case "CX": x[b]=xor(x[b],x[a]);z[a]=xor(z[a],z[b]);break;
      case "CZ": z[a]=xor(z[a],x[b]);z[b]=xor(z[b],x[a]);break;
      case "M": case "MX":
        records.push([...(name==="M"?x[a]:z[a])??[],records.length]);break;
      case "X": case "Y": case "Z":
      case "X_ERROR": case "Y_ERROR": case "Z_ERROR":
      case "DEPOLARIZE1": case "DEPOLARIZE2": break;
      default:throw Error("Unsupported Studio gate "+op);
    }
    lines.push([op,a,...(b==null?[]:[b])].join(" "));
  }
  for(const line of text.trim().split("\n")) {
    if(line==="TICK") {lines.push(line);continue;}
    const [op,...args]=line.split(" ");
    if(op==="DETECTOR" || /^OBSERVABLE_INCLUDE\(\d+\)$/.test(op)){
      const rec=args.reduce((a,t)=>xor(a,lookup(t)),[]);
      lines.push([op,...rec.sort((a,b)=>a-b).map(i=>"rec["+(i-records.length)+"]")].join(" "));
    } else if(/^C[XYZ]$/.test(op) && args[0]?.startsWith("rec[")){
      const a=lookup(args[0]), q=args[1];
      if(op!=="CZ") x[q]=xor(x[q],a);
      if(op!=="CX") z[q]=xor(z[q],a);
    } else {
      if(!args.every(s=>/^\d+$/.test(s)) || args.length!==Number(/^(C[XYZ]$|DEPOLARIZE2\()/.test(op))+1)
        throw Error("Invalid Studio operation "+op);
      gate(op,...args);
    }
  }
  return lines.join("\n")+"\n";
}

// ID convention of the pinned Rust parser: 16 * expanded operation + Pauli
// pattern. It encodes DEPOLARIZE2 as two swaps with noise on the second.
// Lines below refer to the actual .cc.stim export and are one-based.
export function faultLocations(text,ids) {
  if(!ids?.length) return [];
  const wanted=new Map(ids.map(id=>[Math.floor(id/16),id]));
  const found=new Map();
  let tick=0,index=0,line=0;
  for(const instruction of text.trim().split("\n")) {
    line++;
    const [op,...args]=instruction.split(" ");
    const gate=op.split("(")[0];
    if(gate==="TICK") {tick++;continue;}
    if(gate==="DETECTOR" || gate==="OBSERVABLE_INCLUDE")continue;
    if(gate==="DEPOLARIZE2") index++;
    const id=wanted.get(index++);
    if(id==null) continue;
    if(!op.includes("(") || !/^(DEPOLARIZE[12]|[XYZ]_ERROR|M)$/.test(gate))
      throw Error("Cannot match a witness to its noise location.");
    const qubits=args.map(Number);
    const pauli=qubits.map((_,i)=>"IXZY"[(id>>2*i)&3]).join("");
    found.set(id,{id,solver_line:line,tick,gate,qubits,pauli});
  }
  if(found.size!==ids.length) throw Error("Incomplete circuit witness.");
  return ids.map(id=>found.get(id));
}

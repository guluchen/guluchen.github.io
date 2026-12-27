// Ideal Clifford preparation and Pauli frames. Qubits in this file are PCM
// columns, before placement. Positive generator signs are part of the state.
import {bit,high,indices,pauliWord,rank,readout} from "./readout.js?v=verify1";

function validate({n,k,pcm}) {
  if (!Number.isSafeInteger(n) || n<1 || n>256 || !Number.isSafeInteger(k) || k<1 || k>n ||
      !Array.isArray(pcm) || pcm.some(w=>typeof w!=="string" || w.length!==n || /[^IXYZ]/.test(w)))
    throw Error("Invalid PCM or code size.");
  if (rank(pcm.map(pauliWord))!==n-k) throw Error("Logical count does not match the PCM rank.");
}

// Conjugate by a sequence mapping each independent input operator to +Z
// on its own pivot. Preserve previous Z pivots by using them only as CX
// controls. Never multiply a requested observable by another row.
function diagonalize(words,n,{strict=true}={}) {
  const rows=words.map(w=>Uint8Array.from(w,c=>"IXZY".indexOf(c)));
  const minus=new Uint8Array(rows.length), pivots=[], independent=[], used=new Set(), gates=[];
  for (let i=0;i<rows.length;i++) {
    function apply(name,a,b) {
      gates.push(b==null?[name,a]:[name,a,b]);
      for (let j=i;j<rows.length;j++) {
        const row=rows[j], p=row[a];
        switch(name) {
          case "H":
            minus[j]^=Number(p===3);
            row[a]=((p&1)<<1)|(p>>1); break;
          case "S_DAG":
            minus[j]^=Number(p===1);
            row[a]^=(p&1)<<1; break;
          case "X": minus[j]^=p>>1; break;
          case "CX": {
            const r=row[b];
            minus[j]^=(p&1)&(r>>1)&(1^(p>>1)^(r&1));
            row[a]^=r&2; row[b]^=p&1; break;
          }
        }
      }
    }
    const row=rows[i];
    for(const q of used) if(row[q]&1) throw Error("The PCM includes anticommuting checks.");
    const pivot=row.findIndex((p,q)=>p!==0 && !used.has(q));
    if(pivot<0) {
      if(strict && minus[i]) throw Error("The requested positive stabilizer signs are inconsistent.");
      continue;
    }
    for(let q=0;q<n;q++) {
      if(row[q]===3) apply("S_DAG",q);
      if(row[q]===1) apply("H",q);
    }
    for(let q=0;q<n;q++) if(q!==pivot && row[q]) apply("CX",q,pivot);
    if(minus[i]) apply("X",pivot);
    used.add(pivot); pivots.push(pivot); independent.push(i);
  }
  const free=Array.from({length:n},(_,q)=>q).filter(q=>!used.has(q));
  const inverse=gates.slice().reverse().map(([op,...qs])=>[op==="S_DAG"?"S":op,...qs]);
  return {gates,inverse,pivots,independent,free};
}

function logicalWords(p,axes) {
  return readout(p,axes).logicals.map(x=>[...axes].map((v,i)=>x&bit(i)?v:"I").join(""));
}

export function idealPreparation(p,axes) {
  validate(p);
  const logicals=logicalWords(p,axes);
  const state=diagonalize([...p.pcm,...logicals],p.n);
  if(state.free.length) throw Error("Readout does not specify a pure logical state.");
  return state.inverse;
}

// Solve for one pure error per independent check. Its syndrome is one-hot
// in the selected independent rows and it commutes with BOTH logical bases.
export function projectionFrame(p,axes) {
  validate(p);
  const {independent}=diagonalize(p.pcm,p.n);
  const rows=[...independent.map(i=>p.pcm[i]),...axes.flatMap(a=>logicalWords(p,a))];
  const basis=new Map();
  for(let q=0;q<p.n;q++) for (const [j,letter] of ["X","Z"].entries()) {
    let x=0n,v=bit(2*q+j);
    for(const [r,w] of rows.entries()) if(w[q]!=="I" && w[q]!==letter) x|=bit(r);
    while(x) {
      const r=high(x), entry=basis.get(r);
      if(!entry){basis.set(r,[x,v]); break;}
      x^=entry[0];v^=entry[1];
    }
  }
  if(axes.length!==2 || basis.size!==rows.length) throw Error("Projection needs two complementary logical bases.");
  return independent.map((row,i)=>{
    let x=bit(i),v=0n;
    while(x) {
      const pair=basis.get(high(x));
      x^=pair[0];v^=pair[1];
    }
    const corrections=[];
    for(let q=0;q<p.n;q++) {
      const c=Number((v>>BigInt(2*q))&3n);
      if(c) corrections.push(["IXZY"[c],q]);
    }
    return {row,corrections};
  });
}

// The CSS API uses Gx to detect X errors, so its rows are Z logicals.
export function cssMatrices(p) {
  validate(p);
  if(!p.pcm.every(w=>/^[IX]+$/.test(w) || /^[IZ]+$/.test(w))) return null;
  const checks=a=>p.pcm.filter(w=>w.includes(a)).map(w=>
    Array.from(w,(c,q)=>c===a?q:-1).filter(q=>q>=0));
  const logicals=a=>readout(p,a.repeat(p.n)).logicals.map(indices);
  return [checks("X"),checks("Z"),logicals("Z"),logicals("X")];
}

// Clean boundary for tests of an arbitrary logical state. The extra k
// reference wires never interact with the hardware between the boundaries.
export function bellBoundary(p) {
  validate(p);
  const {n,k}=p;
  const {pivots,free,inverse,gates}=diagonalize(p.pcm,n,{strict:false});
  if(free.length!==k || !pivots.length) throw Error("Expected a stabilizer code with checks.");
  const bell=free.flatMap((q,i)=>[["H",q],["CX",q,n+i]]);
  return {pivots,free,prepare:bell.concat(inverse),decode:gates.concat(bell.slice().reverse())};
}

// Code-distance probe only. There is exactly one cost-one XYZ channel per
// DATA qubit and no others. A flipped pivot is a syndrome, either decoded
// Bell bit is a logical flip.
export function bellProbe(p) {
  const {n,k}=p;
  const {pivots,free,prepare,decode}=bellBoundary(p);
  const sites=Array.from({length:n+k},(_,i)=>i);
  const lines=["R "+sites.join(" "), ...prepare.map(g=>g.join(" ")),"TICK",
    "DEPOLARIZE1(0.001) "+sites.slice(0,n).join(" "),"TICK",
    ...decode.map(g=>g.join(" ")),"M "+sites.join(" ")];
  const rec=q=>" rec["+(q-n-k)+"]";
  pivots.forEach(q=>lines.push("DETECTOR"+rec(q)));
  free.forEach((q,i)=>{
    lines.push("OBSERVABLE_INCLUDE("+(2*i)+")"+rec(q));
    lines.push("OBSERVABLE_INCLUDE("+(2*i+1)+")"+rec(n+i));
  });
  return {stim:lines.join("\n")+"\n", firstFault:n+k+prepare.length};
}

export function verifyCodeWord(p,word,weight) {
  if(word.length!==p.n || /[^IXYZ]/.test(word) || [...word].filter(c=>c!=="I").length!==weight ||
     p.pcm.some(g=>[...g].reduce((s,c,i)=>s^Number(c!=="I" && word[i]!=="I" && c!==word[i]),0)) ||
     rank([...p.pcm,word].map(pauliWord))!==p.n-p.k+1)
    throw Error("Distance witness failed verification against the original PCM.");
}

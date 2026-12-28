// View-only normalisation, following Ying §4.3 and Figure 7. This module
// works on the seven-rule syntax DAG. No coefficients, gate parameters,
// amplitudes or inner products are evaluated. It never enters Run solver.
import {readProgram,notation} from './unfold.js?v=tfim1';

const one=1n;
const pow2=n=>one<<BigInt(n);
const times=(x,y)=>x==='1'?y:y==='1'?x:'('+x+' * '+y+')';
const unique=qs=>[...new Set(qs)].sort();
const atom=(q,bit)=>({kind:'atom',q,bit,has:x=>x===q});
const scale=(weight,body)=>({kind:'scale',weight,body,has:body.has});
const pair=(kind,left,right)=>({kind,left,right,has:q=>left.has(q)||right.has(q)});
const tensor=(a,b)=>pair('tensor',a,b);
const plus=(a,b)=>pair('add',a,b);
function apply(head,targets,body){
  for(const q of targets)if(!body.has(q))throw Error('The operand of '+head+' does not contain '+q+'.');
  return {kind:'apply',head,targets:unique(targets),body,has:body.has};
}

// Track the intersection of supports as well as the full register.
// Only a qubit absent from at least one term can require Extend.
function fromSyntax(info){
  if(!info?.nodes)throw Error('This assertion cannot be expanded by the current translator.');
  const tree=[];
  for(const n of info.nodes){
    const [a,b]=n.inputs.map(i=>tree[i]);
    let part,common;
    switch(n.rule){
      case 1:part=atom(n.qubit,n.bit);common=n.qv;break;
      case 2:part=scale(n.coefficient,a);common=a.common;break;
      case 3:part=tensor(a,b);common=a.common.concat(b.common);break;
      case 4:part=plus(a,b);common=a.common.filter(q=>b.common.includes(q));break;
      case 5:case 6:case 7:{
        const targets=n.rule===5?[n.qubit]:n.qubits;
        const head=notation(n).split('(#')[0];
        part=apply(head,targets,a);
        common=unique([...a.common,...targets]);
        break;
      }
      default:throw Error('Unrecognized §3 formation rule.');
    }
    const full=new Set(n.qv);
    part.has=q=>full.has(q);
    part.common=common;
    part.vary=n.qv.filter(q=>!common.includes(q));
    tree.push(part);
  }
  return tree[info.root];
}

// A streamed assertion can be a tensor of indexed basis atoms and
// identities. One bit of the requested rank selects each identity summand.
function indexed(side){
  const {ranges,length}=side;
  const has=q=>{
    const i=q.lastIndexOf('_'),x=Number(q.slice(i+1));
    return i>0&&Number.isSafeInteger(x)&&x>=1&&String(x)===q.slice(i+1)&&
      ranges.some(r=>r.name===q.slice(0,i)&&x>=r.a&&x<=r.b);
  };
  const interval=rs=>({kind:'interval',ranges:rs,has,length,
    bits:rs.reduce((v,r)=>v+(r.bit==='I'?r.b-r.a+1:0),0)});
  let value=interval(ranges);
  if(side.complement){
    const id=interval(ranges.map(r=>({...r,bit:'I'})));
    value=plus(id,scale('(-1)',value));
  }
  if(side.scale)value=scale('('+side.scale+')',value);
  value.vary=[];
  return value;
}
function sideTree(side,syntax){
  if(!side)return fromSyntax(syntax);
  const t=indexed(side);
  if(!side.core)return t;
  const c=fromSyntax(syntax);
  for(const q of syntax.qv)if(t.has(q))throw Error('Tensor operands share '+q+'.');
  return {...tensor(c,t),vary:c.vary};
}

function targetsOf(head){
  return head.slice(head.indexOf('[')+1,-1).split(',');
}
function programTree(plan,parts){
  const desc=plan.basis||plan.padding;
  const a=sideTree(desc?.a,parts?.[0]),b=sideTree(desc?.b,parts?.[1]);
  function sequence(seq,at,after){
    let end=seq.count,body=after;
    // Keep long stretches of unary operators as ranges over the original
    // input. A preview of one nomial need only visit its visible prefix.
    function wrap(start){
      if(start===end)return;
      body={kind:'block',at,start,end,body,has:body.has,vary:body.vary};
    }
    let choices=seq.choices;
    for(let i=end-1;i>=0&&(choices||body.vary.length);i--){
      const op=at(i);
      if(typeof op==='string'){
        const qs=targetsOf(op);
        if(!qs.some(q=>body.vary.includes(q)))continue;
        wrap(i+1);
        body={...apply(op,qs,body),vary:body.vary.filter(q=>!qs.includes(q))};
      }else{
        wrap(i+1);
        const q=op.reset||op.qubit;
        const alternatives=[0,1].map(m=>{
          const branch=op.branches?.[m];
          if(branch)choices-=branch.choices;
          const input=branch?sequence(branch,k=>branch.at(k,op.env),body):body;
          return {...apply(branch?'M_'+m+'['+q+']':'['+m+' ▷ 0]_'+q,[q],input),
            vary:input.vary.filter(x=>x!==q)};
        });
        choices--;
        const [l,r]=alternatives;
        // Both branches have the same support as the continuation.
        body={...plus(l,r),has:body.has,vary:unique([...l.vary,...r.vary])};
      }
      end=i;
    }
    wrap(0);
    return body;
  }
  return plus(a,scale('(-1)',sequence(plan,plan.gate,b)));
}

// An outer unary application may need a different number of completions
// for each inner nomial. For a set W of requested qubits, weight a term
// with support S by 2^|W \\ S|. A rank selects the term, the size of this
// block (width), and the offset inside it. No list of supports is needed.
const row=(node,has)=>({node,has,weight:'1',width:one,offset:0n});
function basis(qs,bits){
  const leaves=qs.map((q,i)=>({kind:'atom',q,bit:Number((bits>>BigInt(qs.length-1-i))&one)}));
  function join(lo,hi){
    if(hi-lo===1)return leaves[lo];
    const m=lo+Math.floor((hi-lo)/2);
    return {kind:'tensor',left:join(lo,m),right:join(m,hi)};
  }
  return join(0,qs.length);
}

function normalise(root){
  const memo=new WeakMap();
  function prepare(n,required){
    let bySet=memo.get(n);
    if(!bySet){bySet=new Map();memo.set(n,bySet);}
    const inside=required.filter(n.has);
    const key=inside.join(',');
    let plan=bySet.get(key);
    if(!plan){
      plan=build(n,inside);
      bySet.set(key,plan);
    }
    const factor=pow2(required.length-inside.length);
    if(factor===one)return plan;
    return {count:plan.count*factor,pick(k){
      const a=plan.pick(k/factor);
      return {...a,width:a.width*factor,offset:a.offset*factor+k%factor};
    }};
  }
  function build(n,required){
    switch(n.kind){
      case 'atom':return {count:one,pick:()=>row(n,n.has)};
      case 'interval':return {count:pow2(n.bits),pick:k=>row({...n,rank:k},n.has)};
      case 'scale':{
        const a=prepare(n.body,required);
        return {count:a.count,pick(k){
          const term=a.pick(k);
          return {...term,weight:times(n.weight,term.weight)};
        }};
      }
      case 'add':{
        const a=prepare(n.left,required),b=prepare(n.right,required);
        return {count:a.count+b.count,pick:k=>k<a.count?a.pick(k):b.pick(k-a.count)};
      }
      case 'tensor':{
        const a=prepare(n.left,required.filter(n.left.has));
        const b=prepare(n.right,required.filter(n.right.has));
        return {count:a.count*b.count,pick(k){
          // Appendix B orders the pairs first and their extensions last.
          const x=a.pick(k/b.count);
          const u=x.offset*b.count+k%b.count;
          const y=b.pick(u/x.width);
          return {node:{kind:'tensor',left:x.node,right:y.node},
            has:q=>x.has(q)||y.has(q),weight:times(x.weight,y.weight),
            width:x.width*y.width,offset:y.offset*x.width+u%x.width};
        }};
      }
      case 'apply':{
        const a=prepare(n.body,unique([...required,...n.targets]));
        return {count:a.count,pick(k){
          const t=a.pick(k);
          const absent=n.targets.filter(q=>!t.has(q));
          const width=t.width/pow2(absent.length);
          // Extend only the sites needed by this operation. The higher
          // bits select their basis word, in fixed qubit-name order.
          const body=absent.length?{kind:'tensor',left:t.node,right:basis(absent,t.offset/width)}:t.node;
          const has=absent.length?q=>t.has(q)||absent.includes(q):t.has;
          return {node:{kind:'apply',head:n.head,body},weight:t.weight,has,width,offset:t.offset%width};
        }};
      }
      case 'block':{
        const a=prepare(n.body,required);
        return {count:a.count,pick(k){
          const t=a.pick(k);
          return {...t,node:{kind:'block',at:n.at,start:n.start,end:n.end,has:t.has,body:t.node}};
        }};
      }
      default:throw Error('Missing normalisation rule.');
    }
  }
  return prepare(root,[]);
}

export function makeAnf({syntax,program,n,parts}){
  const root=syntax?fromSyntax(syntax):programTree(readProgram(program,n),parts);
  const family=normalise(root);
  return {count:family.count,term(k){
    if(k<0n||k>=family.count)throw Error('Select an existing term.');
    const value=family.pick(k);
    if(value.width!==one||value.offset!==0n)throw Error('Incomplete identity extension.');
    return value;
  }};
}

// Yield the syntax of a *single* nomial. Even a very long gate prefix can
// be inspected without walking all the gates, or allocating their text.
export function* nomialText(node){
  switch(node.kind){
    case 'atom':yield node.bit+'_'+node.q;return;
    case 'tensor':
      yield '(';yield* nomialText(node.left);
      yield ' ⊗ ';yield* nomialText(node.right);yield ')';return;
    case 'apply':
      yield node.head+'(';yield* nomialText(node.body);yield ')';return;
    case 'block':{
      for(let i=node.start;i<node.end;i++){
        const head=node.at(i);
        for(const q of targetsOf(head))if(!node.has(q))
          throw Error('Operation '+(i+1)+' uses '+q+', absent from the postcondition.');
        yield head+'(';
      }
      yield* nomialText(node.body);
      for(let left=node.end-node.start;left>0;left-=65536)yield ')'.repeat(Math.min(left,65536));
      return;
    }
    case 'interval':{
      const {ranges,length,rank,bits}=node;
      // The leftmost identity is the most significant choice. Leading
      // zeroes are implicit, including for million-qubit registers.
      const digits=rank.toString(2);
      let choice=digits.length-bits,i=0,x=ranges[0].a;
      function* visit(len){
        if(len===1){
          const r=ranges[i],bit=r.bit==='I'?(digits[choice++]||'0'):r.bit;
          yield bit+'_'+r.name+'_'+x;
          if(++x>r.b&&++i<ranges.length)x=ranges[i].a;
        }else{
          const half=Math.floor(len/2);
          yield '(';yield* visit(half);yield ' ⊗ ';yield* visit(len-half);yield ')';
        }
      }
      yield* visit(length);return;
    }
    default:throw Error('Unknown nomial expression.');
  }
}

export function countLabel(n){
  if(n<10n**18n)return n.toLocaleString('en-US');
  const bits=n.toString(2);
  // Use exact short labels for e.g. 2^n + 2 and 6 × 2^(n−5). Avoid a
  // decimal conversion with hundreds of thousands of digits.
  const small=bits.slice(-32);
  const rest=bits.slice(0,-32);
  const len=rest.lastIndexOf('1')+1;
  if(len<=32){
    const a=Number.parseInt(rest.slice(0,len),2),b=Number.parseInt(small,2);
    return (a===1?'':a+' × ')+'2^'+(bits.length-len)+(b?' + '+b:'');
  }
  if(bits.length<=200)return n.toLocaleString('en-US');
  return 'between 2^'+(bits.length-1)+' and 2^'+bits.length;
}

export function previewAnf(family,start=0n,size=8n,maxChars=1250){
  const {count}=family;
  if(start<0n||start>=count||size<=0n)throw Error('Choose a term between 1 and '+countLabel(count)+'.');
  const end=start+size<count?start+size:count;
  const rows=[];
  const label=k=>k<10n**18n?countLabel(k):count-k<10n**18n?
    (k===count?'m':'m − '+countLabel(count-k)):countLabel(k);
  for(let k=start;k<end;k++){
    const {node,weight}=family.term(k);
    let expr='',cut=false;
    for(const s of nomialText(node)){
      if(expr.length+s.length>maxChars){
        expr+=s.slice(0,maxChars-expr.length);
        cut=true;break;
      }
      expr+=s;
    }
    rows.push({index:label(k+1n),weight:weight.slice(0,maxChars)+(weight.length>maxChars?'…':''),
      nomial:expr+(cut?'…':''),truncated:cut||weight.length>maxChars});
  }
  return {count,label:countLabel(count),rows,start,end};
}

// The explicit sum is generated only for an on-demand file export.
export function* anfChunks(family,first=0n,end=family.count){
  let chunk='';
  for(let i=first;i<end;i++){
    const {node,weight}=family.term(i);
    chunk+=(i>first?' +\n':'')+'('+weight+' · ';
    for(const s of nomialText(node)){
      chunk+=s;
      if(chunk.length>=65536){yield chunk;chunk='';}
    }
    chunk+=')';
  }
  if(chunk)yield chunk;
}

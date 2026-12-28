// A purely syntactic front end. No example names, oracle calls or matrices.
// The public result of unfold() is one ordinary §3 predicate, with Σ separate.
const PREVIEW_TEXT=65536, PREVIEW_STEPS=1024;
const fail = message => { throw new Error(message); };
const safe = x => Number.isSafeInteger(x) ? x : fail('Integer outside the exact range.');

// Small integer language for bounds and register indices, with no evaluation
// of user text as JavaScript. Only n and enclosing iteration variables bind.
function integer(raw, names) {
  const tokens=raw.replaceAll('−','-').match(/[a-zA-Z]\w*|[0-9]+|[^\s]/gu) || [];
  if(!tokens.length || tokens.length>64)fail('Expected a short index expression.');
  let p=0;
  function atom() {
    const t=tokens[p++];
    if(t==='(') {
      const fn=sum();
      if(tokens[p++]!==')')fail('Unclosed index expression.');
      return fn;
    }
    if(t==='-') {const fn=atom();return env=>-fn(env);}
    if(/^\d+$/.test(t)){const k=safe(Number(t));return ()=>k;}
    if(names.includes(t))return env=>env[t];
    fail('Unknown static index "'+(t??'')+'".');
  }
  function product() {
    let f=atom();
    while(['*','%','/'].includes(tokens[p])){
      const op=tokens[p++], left=f, right=atom();
      f=env=>{
        const x=left(env),y=right(env);
        if(op==='*')return safe(x*y);
        if(y<=0)fail('The divisor must be positive.');
        if(op==='/')return Math.floor(x/y);
        return ((x%y)+y)%y;
      };
    }
    return f;
  }
  function sum() {
    let f=product();
    while(['+','-'].includes(tokens[p])){
      const op=tokens[p++],left=f,right=product();
      f=env=>safe(left(env)+(op==='+'?1:-1)*right(env));
    }
    return f;
  }
  const fn=sum();
  if(p!==tokens.length)fail('Invalid static expression "'+raw+'".');
  return fn;
}
function site(name,k) {
  if(!Number.isSafeInteger(k)||k<1)fail('Qubit indices start at 1. Found '+name+'['+k+'].');
  return name+'_'+k;
}

// Each operand must be self-contained before it can be embedded in C.
function balanced(text) {
  const pairs={'(':')','[':']','{':'}'},stack=[];
  for(const ch of text){
    if(pairs[ch])stack.push(pairs[ch]);
    else if(')]}'.includes(ch)&&stack.pop()!==ch)fail('Unmatched '+ch+' in a predicate or gate.');
  }
  if(stack.length)fail('Missing '+stack.at(-1)+' in a predicate or gate.');
}
function predicate(raw,n) {
  balanced(raw);
  if(!raw)fail('Expected a nonempty predicate.');
  const number=s=>integer(s,['n'])({n});
  let size=0;
  // Keep intact all ordinary §3 text. Only indexed basis atoms expand here.
  // Balance long products so a wide register does not imply deep nesting.
  function tensor(factors,lo=0,hi=factors.length){
    if(hi-lo===1)return factors[lo];
    const mid=lo+Math.floor((hi-lo)/2);
    return '('+tensor(factors,lo,mid)+' ⊗ '+tensor(factors,mid,hi)+')';
  }
  const text=raw.replace(/([01I])_\{\s*([A-Za-z]\w*)\[([^\[\]]+)\]\s*\}/g,
    (_,bit,name,bounds)=>{
      const v=bounds.split('..').map(number);
      if(v.length>2)fail('A range needs two endpoints.');
      const a=v[0],b=v.at(-1);
      if(b<a)fail('A tensor of projectors needs a nonempty range.');
      site(name,a);site(name,b);
      size=safe(size+b-a+1);
      if(size>4096)return '';
      if(bit==='I'&&b>a)return 'I_{'+Array.from({length:b-a+1},(_,i)=>site(name,a+i)).join(',')+'}';
      const factors=Array.from({length:b-a+1},(_,i)=>bit+'_'+site(name,a+i));
      if(factors.length>32)return tensor(factors);
      return factors.length===1?factors[0]:'('+factors.join(' ⊗ ')+')';
    });
  // Bigger pure products go directly to the interval adapter.
  if(size>4096)return null;
  // A bracketed gate, measurement or identity can itself contain indexed names.
  // Restrict replacement to names in a target list. A literal H[q] stays intact.
  return text.replace(/([\[{,]\s*)([A-Za-z]\w*)\[([^\[\]]+)\](?=\s*[,\]}])/g,
    (_,prefix,name,ix)=>prefix+site(name,number(ix)));
}

function target(part,names) {
  const q=/^([A-Za-z]\w*)(?:\[([^\[\]]+)\])?$/.exec(part.trim());
  if(!q)fail('Invalid gate target "'+part+'".');
  if(!q[2])return ()=>q[1];
  const ix=integer(q[2],names);
  return env=>site(q[1],ix(env));
}

function instruction(line,names) {
  balanced(line);
  const match=/^(H|X|Y|Z|S|T|M_[01]|CNOT|CZ|SWAP|R_[xyz]\s*\([^\[\]{};]+\))\s*\[(.+)\]$/s.exec(line);
  if(!match)fail('Use a declared gate or an outcome projection, for example H[q], CNOT[q,r] or M_0[q].');
  const [,label,body]=match;
  const gate=label.replace(/\s+\(/,'(').replace(/\s+/g,' ');
  const arity=['CNOT','CZ','SWAP'].includes(gate)?2:1;
  const exponent=gate.match(/\^\(([^()]+)\)\)$/);
  const power=exponent?integer(exponent[1],names):null;
  const args=body.split(',').map(part=>target(part,names));
  if(args.length!==arity)fail(gate+' needs '+arity+' qubit(s).');
  return {
    count:1, at:(_,env)=>{
      const qs=args.map(fn=>fn(env));
      if(new Set(qs).size!==qs.length)fail('Repeated qubit in '+gate+'['+qs+'].');
      const exp=power?power(env):0;
      if(exp<0)fail('Choose a nonnegative integer exponent.');
      const symbol=power?gate.slice(0,-exponent[0].length)+'^'+exp+')':gate;
      return symbol+'['+qs.join(',')+']';
    }
  };
}


export function isTriple(text) {
  return /^\s*\{/.test(text)||(/^\s*pre\b/.test(text)&&text.includes(';'));
}

// Ranges refer to the input editor, never to the generated QPF.
function locate(source,offset,error) {
  if(error.inputLocation)return error;
  const lines=source.slice(0,offset).split('\n');
  error.message=lines.length+':'+(Array.from(lines.at(-1)).length+1)+': '+error.message;
  error.inputLocation=true;
  return error;
}

// A downloaded §3 condition may have millions of nested applications.
// Read the outer addition, scalar and gate heads without recursive descent.
// Accept a fully delimited A + ((-1) · U₁(…Uₖ(B)…)) or A − U₁(…Uₖ(B)…).
// All other syntax belongs to the usual §3 reader.
function readCondition(code){
  const text=code.trim();
  if(!text.endsWith(')'))return null;
  let depth=0,pos=0,start=0,outer=0,after;
  const sep=' + ((-1) · ';
  for(;pos<text.length;pos++){
    const c=text[pos];
    if('([{'.includes(c))depth++;
    else if(')]}'.includes(c)){if(--depth<0)return null;}
    else if(depth===1&&text[0]==='('&&text.startsWith(sep,pos)&&text.endsWith('))')){
      start=1;outer=2;after=pos+sep.length;break;
    }else if(depth===0&&(c==='−'||c==='-')&&pos>0){
      after=pos+1;
      while(/\s/u.test(text[after]||''))after++;
      break;
    }
  }
  if(after===undefined)return null;
  const pre=text.slice(start,pos).trim();
  pos=after;
  const head=/(?:H|X|Y|Z|S|T|M_[01]|CNOT|CZ|SWAP|R_[xyz]\([^()\[\]\r\n;]+\))\[[a-zA-Z]\w*(?:,[a-zA-Z]\w*)?\]\(/y;
  const offsets=[pos];
  let selective=false;
  while(pos<text.length){
    head.lastIndex=pos;
    if(!head.test(text))break;
    if(text[pos]==='M')selective=true;
    offsets.push(pos=head.lastIndex);
  }
  const count=offsets.length-1;
  const end=text.length-count-outer;
  if(end<=pos)return null;
  for(let k=end;k<text.length;k++)if(text[k]!==')')return null;
  const post=text.slice(pos,end);
  // Recognize only the exact balanced products emitted by coreChunks.
  // Try the full §3 parser for all other shapes. In particular, the
  // identity and its subtrahend must refer to the same ordered qubits.
  function product(src){
    const atom=/([01])_([a-zA-Z]\w*)_([1-9]\d*)/y;
    const identity=/\(0_([a-zA-Z]\w*)_([1-9]\d*) \+ 1_\1_\2\)/y;
    const weighted=/^\((-?\d+(?:\/[1-9]\d*)?) · /u.exec(src);
    const scale=weighted?.[1];
    if(scale){
      if(!src.endsWith(')'))return null;
      src=src.slice(weighted[0].length,-1);
    }
    function tensor(start){
      const ranges=[];
      let i=start,length=0;
      function factor(level){
        if(level>80)return false;
        let bit,name,number;
        if(src[i]==='('){
          identity.lastIndex=i;
          const match=identity.exec(src);
          if(!match){
            i++;
            if(!factor(level+1)||!src.startsWith(' ⊗ ',i))return false;
            i+=3;
            return factor(level+1)&&src[i++]===')';
          }
          bit='I';
          [,name,number]=match;
          i=identity.lastIndex;
        }else{
          atom.lastIndex=i;
          const match=atom.exec(src);
          if(!match)return false;
          [,bit,name,number]=match;
          i=atom.lastIndex;
        }
        const x=Number(number);
        if(!Number.isSafeInteger(x))return false;
        const last=ranges.at(-1);
        if(last&&last.bit===bit&&last.name===name&&last.b+1===x)last.b=x;
        else ranges.push({bit,name,a:x,b:x});
        length++;
        return true;
      }
      return factor(0)?{length,ranges,end:i}:null;
    }
    const plain=tensor(0);
    if(plain?.end===src.length)return {...plain,scale};
    if(src[0]!=='('||!src.endsWith('))'))return null;
    const id=tensor(1);
    if(!id||!src.startsWith(sep,id.end)||id.ranges.some(r=>r.bit!=='I'))return null;
    const sub=tensor(id.end+sep.length);
    if(!sub||sub.end!==src.length-2||id.length!==sub.length)return null;
    let k=0,lo=id.ranges[0].a;
    for(const r of sub.ranges){
      const current=id.ranges[k];
      if(!current||current.name!==r.name||r.a!==lo||r.b>current.b)return null;
      if(r.b===current.b)lo=id.ranges[++k]?.a;
      else lo=r.b+1;
    }
    return k===id.ranges.length?{...sub,scale,complement:true}:null;
  }
  function suffix(src){
    if(src[0]!=='('||!src.endsWith(')'))return null;
    let depth=0;
    for(let i=1;i<src.length-1;i++){
      if('([{'.includes(src[i]))depth++;
      else if(')]}'.includes(src[i])){if(--depth<0)return null;}
      else if(!depth&&src.startsWith(' ⊗ ',i)){
        const tail=product(src.slice(i+3,-1));
        if(tail&&!tail.scale&&!tail.complement&&tail.ranges.length===1)
          return {...tail,core:src.slice(1,i)};
        return null;
      }else if(!depth&&'+−-'.includes(src[i]))return null;
    }
    return null;
  }
  const a=product(pre),b=product(post);
  const basis=a&&b?{a,b,total:(a.complement?2:1)*a.length+(b.complement?2:1)*b.length+count}:null;
  let padding=null;
  if(!basis){
    balanced(pre);balanced(post);
    const left=suffix(pre),right=suffix(post);
    if(left&&right){
      const x=left.ranges[0],y=right.ranges[0];
      if(x.name===y.name&&x.a===y.a&&x.b===y.b)
        padding={a:left,b:right,total:left.length+right.length+2+count};
    }
  }
  if(!count&&(!outer||(!basis&&!padding)))return null;
  return {direct:true,stream:true,program:code,count,applications:count,choices:0,conditional:false,
    selective,pre:basis&&a.length>32?null:pre,post:basis&&b.length>32?null:post,basis,padding,
    gate:i=>text.slice(offsets[i],offsets[i+1]-1)};
}

// For a triangular loop, the length of each inner run is
// max(0, end − outer − offset + 1). Use the arithmetic-series sum to
// locate a row without allocating an array of row lengths.
function triangular(items){
  if(items.some(({item})=>item.choices))fail('Use fixed bounds for measurement branches.');
  return {rows(index,first,length,step){
    function prefix(rows){
      let result=0;
      for(const {item} of items){
        if(!item.variable){result+=item.count*rows;continue;}
        const {end,offset,width}=item.variable;
        const initial=end-first-offset+1;
        const used=Math.max(0,Math.min(rows,Math.ceil(initial/step)));
        result+=width*(used*(2*initial-step*(used-1))/2);
      }
      return safe(result);
    }
    const count=prefix(length);
    let row=-1,left=0,right=0;
    return {count,applications:count,choices:0,at(k,env){
      if(k<left||k>=right){
        let lo=0,hi=length;
        if(k===left-1&&row>0){hi=row;lo=row-1;}
        else if(k===right&&row>=0){lo=row+1;hi=lo+1;}
        while(lo+1<hi){
          const mid=lo+Math.floor((hi-lo)/2);
          if(prefix(mid)<=k)lo=mid;else hi=mid;
        }
        row=lo;left=prefix(row);right=prefix(row+1);
        if(k<left||k>=right){
          lo=0;hi=length;
          while(lo+1<hi){const mid=lo+Math.floor((hi-lo)/2);if(prefix(mid)<=k)lo=mid;else hi=mid;}
          row=lo;left=prefix(row);right=prefix(row+1);
        }
      }
      const i=first+row*step;
      const here={...env,[index]:i};
      k-=left;
      for(const {item} of items){
        const v=item.variable;
        const len=v?v.width*Math.max(0,v.end-i-v.offset+1):item.count;
        if(k<len)return item.at(k,here);
        k-=len;
      }
      fail('No operation at this position.');
    }};
  }};
}

export function readProgram(program,n) {
  if(!isTriple(program))return readCondition(program)??fail('Expected a Hoare triple or a §3 verification condition.');
  if(!Number.isSafeInteger(n)||n<1)fail('Choose a positive integer n that the browser can represent exactly.');
  if(program.includes('\x00'))fail('Unexpected null character in the program.');
  let pos=0,selective=false;
  const assertions={};
  const space=()=>{while(pos<program.length && /\s/u.test(program[pos]))pos++;};
  function accept(re) {
    space();const m=re.exec(program.slice(pos));if(m)pos+=m[0].length;
    return m;
  }
  function expect(re,message) {
    const m=accept(re);
    if(!m)throw locate(program,pos,new Error(message));
    return m;
  }
  function statement() {
    space();
    const end=program.indexOf(';',pos);
    if(end<0)fail('Missing ; after a gate or predicate.');
    const line=program.slice(pos,end).trim();
    pos=end+1;
    return line;
  }
  const braces=program.trimStart().startsWith('{');
  function assertion(label) {
    function save(text){assertions[label]=text;return predicate(text,n);}
    space();const start=pos;
    try{
      if(!braces){
        expect(label==='A'?/^pre\b/:/^post\b/,'Expected the '+label+' assertion.');
        return save(statement());
      }
      expect(/^\{/,'Use { A } before the program and { B } after it.');
      const left=pos;
      let depth=1;
      while(pos<program.length&&depth){
        const ch=program[pos++];
        if(ch==='{')depth++;
        if(ch==='}')depth--;
      }
      if(depth)fail('Unclosed '+label+' assertion.');
      return save(program.slice(left,pos-1).trim());
    }catch(e){throw locate(program,start,e);}
  }
  function sequence(names,stop,depth=0) {
    if(depth>12)fail('Too many nested program blocks.');
    const items=[];
    let count=0,applications=0,choices=0;
    while(true) {
      space();const start=pos;
      if(stop.test(program.slice(pos)))break;
      if(pos===program.length)throw locate(program,pos,Error(depth?'Unclosed program block.':'Missing postcondition.'));
      let item;
      try{
        const loop=accept(/^for\s+([A-Za-z]\w*)\s*=\s*([^{};]+?)\s+to\s+([^{};]+?)\s*\{/);
        if(loop) {
          const [,v,start,range]=loop;
          const [end,increment,...extra]=range.split(/\s+step\s+/);
          if(extra.length)fail('A loop has only one step.');
          const step=increment==null?1:integer(increment,['n'])({n});
          if(step<1)fail('A loop step must be a positive integer.');
          if(names.includes(v))fail('Use a fresh loop index, found '+v+'.');
          const parent=names.at(-1);
          const variable=names.length>1&&new RegExp('^'+parent+'(?:\\s*\\+\\s*(\\d+))?$').exec(start.trim());
          const a=variable?0:integer(start,['n'])({n}), b=integer(end,['n'])({n});
          const body=sequence([...names,v],/^}/,depth+1);
          expect(/^}/,'Missing } after loop body.');
          accept(/^;/);
          const length=Math.max(0,safe(Math.floor(safe(b-a)/step)+1));
          if(variable){
            if(step!==1||body.rows||body.choices)fail('Use a fixed, unit-step body for a dependent loop.');
            const offset=safe(Number(variable[1]||0));
            item={count:1,variable:{end:b,offset,width:body.count},at(k,env){
              return body.at(k%body.count,{...env,[v]:env[parent]+offset+Math.floor(k/body.count)});
            }};
          }else if(body.rows)item=body.rows(v,a,length,step);
          else item={count:safe(length*body.count),applications:safe(length*body.applications),choices:safe(length*body.choices),at:(k,env)=>{
            const i=a+step*Math.floor(k/body.count);
            return body.at(k%body.count,{...env,[v]:i});
          }};
        }else if(accept(/^if\b/)){

          const m=expect(/^M\s*\[([^\n;{}]+?)\]\s*=\s*([01])\s+then\b/,
            'Use if M[q] = 0 then ... else ... fi;');
          const q=target(m[1],names);
          const yes=sequence(names,/^else\b/,depth+1);
          expect(/^else\b/,'A measurement needs both outcomes.');
          const no=sequence(names,/^fi\b/,depth+1);
          expect(/^fi\b/,'Close the measurement with fi;');
          accept(/^;/);
          if(yes.rows||no.rows)fail('Use fixed bounds in a measurement branch.');
          const branches=m[2]==='0'?[yes,no]:[no,yes];
          item={count:1,applications:safe(2+yes.applications+no.applications),
            choices:safe(1+yes.choices+no.choices),at:(_,env)=>({qubit:q(env),branches,env})};
        }else if(accept(/^skip\s*;/)){
          continue;
        }else if(accept(/^while\b/)){
          fail('Unbounded while requires invariant reasoning. Use a finite for loop for a fixed circuit.');
        }else{
          const text=statement();
          const reset=/^(.+?)\s*:=\s*\|0[⟩>]$/u.exec(text);
          if(reset){

            const q=target(reset[1],names);
            item={count:1,applications:2,choices:1,at:(_,env)=>({reset:q(env)})};
          }else{
            item=instruction(text,names);
            if(/^M_[01]\s*\[/.test(text))selective=true;
          }
        }
        if(item.count){
          count=safe(count+item.count);
          applications=safe(applications+(item.applications??1));
          choices=safe(choices+(item.choices??0));
          items.push({item,end:count,start});
        }
      }catch(e){throw locate(program,start,e);}
    }
    if(items.some(({item})=>item.variable))return triangular(items);
    return {count,applications,choices,at(k,env){
      if(!Number.isSafeInteger(k)||k<0||k>=count)fail('No operation at this index.');
      let lo=0,hi=items.length;
      while(lo<hi){
        const m=(lo+hi)>>>1;
        if(items[m].end<=k)lo=m+1;else hi=m;
      }
      const {item,end,start}=items[lo];
      try{return item.at(k-(end-item.count),env);}
      catch(e){throw locate(program,start,e);}
    }};
  }
  space();const a=pos;
  const pre=assertion('A');
  space();const p=pos;
  const seq=sequence(['n'],braces?/^\{/:/^post\b/);
  const b=pos;
  const post=assertion('B');
  space();if(pos!==program.length)throw locate(program,pos,Error('The postcondition must end the program.'));
  const basis=basisDescription(assertions,n,seq.applications);
  const padding=basis?null:paddingDescription(assertions,n,seq.applications);
  return {pre,post,rawAssertions:assertions,selective,padding,conditional:!!seq.choices,applications:seq.applications,choices:seq.choices,count:seq.count,gate:k=>seq.at(k,{n}),locations:{a,p,b},n,program,
    basis};
}

// Total correctness for a finite program. Build wp from the last statement
// back to the first. Each measurement branch uses the same continuation.
// Bound both the traversal and the duplicated text before allocating it.
export function unfold(program,n=2){
  return displayPlan(readProgram(program,n));
}
function displayPlan(plan){
  const {pre,post,count,gate}=plan;
  const limited={...plan,source:null};
  if(count>PREVIEW_STEPS||pre===null||post===null)return limited;
  let remaining=PREVIEW_STEPS;
  const steps=[];
  function backward(length,at,after,indent=''){
    if(length>remaining)return null;
    remaining-=length;
    let wp=after;
    const lines=[];
    for(let i=length-1;i>=0;i--){
      const op=at(i);
      let line,outcomes;
      if(typeof op==='string'){
        line=op+';';
        if(wp.length+op.length+2>PREVIEW_TEXT)return null;
        wp=op+'('+wp+')';
      }else if(op.reset){
        if(2*wp.length+2*op.reset.length+29>PREVIEW_TEXT)return null;
        line=op.reset+' := |0⟩;';
        wp='([0 ▷ 0]_'+op.reset+'('+wp+') + [1 ▷ 0]_'+op.reset+'('+wp+'))';
      }else{
        const {qubit:q,branches,env}=op;
        const parts=[];
        for(const branch of branches){
          const sub=backward(branch.count,k=>branch.at(k,env),wp,indent+'  ');
          if(!sub)return null;
          parts.push(sub);
        }
        if(parts[0].wp.length+parts[1].wp.length+2*q.length+24>PREVIEW_TEXT)return null;
        wp='(M_0['+q+']('+parts[0].wp+') + M_1['+q+']('+parts[1].wp+'))';
        outcomes=parts.map((part,m)=>({m,program:part.text,predicate:part.wp,term:'M_'+m+'['+q+']('+part.wp+')'}));
        line='if M['+q+'] = 0 then\n'+parts[0].text+'\n'+indent+'else\n'+parts[1].text+'\n'+indent+'fi;';
      }
      lines.push(indent+line);
      if(!indent&&length<=96&&wp.length<=2400)steps.push({line,wp,outcomes});
    }
    return {wp,text:length?lines.reverse().join('\n'):indent+'skip;'};
  }
  const result=backward(count,gate,post);
  if(!result)return limited;
  const {wp,text}=result;
  const source='('+pre+') − '+(count?wp:'('+wp+')');
  if(source.length>PREVIEW_TEXT)return limited;
  return {...plan,wp,source,steps,expanded:text};
}

// A pasted §3 QPF is already the solver query. There is no inferred program.
export function compile(code,n){
  if(isTriple(code))return unfold(code,n);
  const chain=code.length>350&&readCondition(code);
  if(chain&&(chain.count>=72||(chain.basis?.total??chain.padding?.total??0)>192||code.length>8192))return chain;
  return {source:code,direct:true};
}

// Compact formulas can use the ordinary syntax DAG, including its teaching
// view. Longer chains are iterated directly, without allocating wp as text.
// The two paths apply exactly the same §3 operations, innermost first.
export function verificationPlan(code,n=2){
  if(!isTriple(code))return compile(code,n);
  const plan=readProgram(code,n);
  if(plan.applications>=72||plan.choices>6||plan.pre===null||plan.post===null||
      (plan.basis?.total??plan.padding?.total??0)>192)return {...plan,stream:true};
  const compact=displayPlan(plan);
  return compact.source===null?{...plan,stream:true}:compact;
}

// Traverse a shared predicate from the inside out. Parentheses enclose a
// pair of operands with the same continuation. Each transfer or branch
// projection is a §3 rule, just as in the fully printed formula.
export function* applicationHeads(plan){
  function* backward(length,at){
    for(let k=length-1;k>=0;k--){
      const op=at(k);
      if(typeof op==='string'){yield op;continue;}
      yield '(';
      for(let m=0;m<2;m++){
        if(m)yield '+';
        if(op.reset)yield '['+m+' ▷ 0]_'+op.reset;
        else{
          const branch=op.branches[m];
          yield* backward(branch.count,j=>branch.at(j,op.env));
          yield 'M_'+m+'['+op.qubit+']';
        }
      }
      yield ')';
    }
  }
  yield* backward(plan.count,plan.gate);
}

// Indexed basis products can be represented without allocating a string
// for every atom. These intervals describe tensor factors, never a verdict.
function basisDescription(assertions,n,count){
  function product(s){
    const ranges=[];
    let length=0,scale;
    s=s.trim();
    const weighted=/^([−-]?\d+(?:\/[1-9]\d*)?)\s*·\s*/u.exec(s);
    if(weighted){
      scale=weighted[1].replace('−','-');
      s=s.slice(weighted[0].length).trim();
      // An ungrouped scalar applies to the first factor. Moving it
      // outside a product is valid for scalars and tensor products.
      if(s.startsWith('(')&&s.endsWith(')'))s=s.slice(1,-1).trim();
    }
    const complement=s.startsWith('¬(')&&s.endsWith(')');
    if(complement)s=s.slice(2,-1).trim();
    const factors=s.split('⊗');
    for(const factor of factors){
      const match=/^\s*([01I])_\{\s*([A-Za-z]\w*)\[([^\[\]]+)\]\s*\}\s*$/.exec(factor);
      if(!match)return null;
      const [,bit,name,bounds]=match;
      const v=bounds.split('..').map(x=>integer(x,['n'])({n}));
      const a=v[0],b=v.at(-1);
      if(ranges.some(r=>r.name===name&&a<=r.b&&r.a<=b))return null;
      length+=b-a+1;
      if(!Number.isSafeInteger(length))fail('The register length is outside the exact integer range.');
      ranges.push({bit,name,a,b});
    }
    return {ranges,length,complement,scale};
  }
  const a=product(assertions.A),b=product(assertions.B);
  if(!a||!b)return null;
  return {a,b,total:(a.complement?2:1)*a.length+(b.complement?2:1)*b.length+count};
}

// An arbitrary compact assertion may have a final tensor interval.
// Split only at a top-level tensor so A + B ⊗ I keeps its precedence.
function paddingDescription(assertions,n,count){
  function tail(src){
    let cut=-1,depth=0;
    for(let i=0;i<src.length;i++){
      const ch=src[i];
      if('([{'.includes(ch))depth++;
      if(')]}'.includes(ch))depth--;
      if(!depth&&ch==='⊗')cut=i;
      if(!depth&&'+−-'.includes(ch)&&src.slice(0,i).trim())return null;
    }
    if(cut<0)return null;
    const text=src.slice(cut+1).trim();
    if(!/^[01I]_\{/.test(text))return null;
    const factors=basisDescription({A:text,B:text},n,0);
    if(!factors)return null;
    const core=predicate(src.slice(0,cut).trim(),n);
    return core?{core,...factors.a}:null;
  }
  const a=tail(assertions.A),b=tail(assertions.B);
  if(!a||!b)return null;
  const x=a.ranges[0],y=b.ranges[0];
  if(x.name!==y.name||x.a!==y.a||x.b!==y.b)return null;
  return {a,b,total:a.length+b.length+count+2};
}

// Each chunk contains a contiguous piece of the same §3 formula. The tensor
// product is balanced, so a long register does not require a deep JS stack.
export function* coreChunks(plan){
  if(!plan.basis&&!plan.assertions)fail('Check both assertions before exporting.');
  const {a,b}=plan.basis||plan.assertions;
  let part='',done=0;
  function* emit(text,step=0){
    part+=text;
    done+=step;
    if(part.length>=65536){
      yield {text:part,done};
      part='';
    }
  }
  function* word(side){
    if(typeof side==='string'){yield* emit(side,1);return;}
    if(side.nodes){
      for(const chunk of syntaxChunks(side))yield* emit(chunk.text);
      done++;
      return;
    }
    if(side.core){
      yield* emit('(');
      yield* word(side.core);
      yield* emit(' ⊗ ');
      yield* word({...side,core:null});
      yield* emit(')');
      return;
    }
    const {ranges,length}=side;
    if(side.scale)yield* emit('('+side.scale+' · ');
    if(side.complement){
      yield* emit('(');
      yield* word({ranges:ranges.map(range=>({...range,bit:'I'})),length});
      yield* emit(' + ((-1) · ');
    }
    let i=0,x=ranges[0].a;
    function* visit(len){
      if(len===1){
        const range=ranges[i];
        const q=site(range.name,x);
        yield* emit(range.bit==='I'?'(0_'+q+' + 1_'+q+')':range.bit+'_'+q,1);
        if(++x>range.b&&++i<ranges.length)x=ranges[i].a;
      }else{
        const half=Math.floor(len/2);
        yield* emit('(');
        yield* visit(half);
        yield* emit(' ⊗ ');
        yield* visit(len-half);
        yield* emit(')');
      }
    }
    yield* visit(length);
    if(side.complement)yield* emit('))');
    if(side.scale)yield* emit(')');
  }
  yield* emit('(');
  yield* word(a);
  yield* emit(' + ((-1) · ');
  const targets=new Set(plan.assertions?.qv);
  function validate(qs,i){
    for(const q of qs){
      const p=q.lastIndexOf('_'),name=q.slice(0,p),x=Number(q.slice(p+1));
      const inRange=x>=1&&q===name+'_'+x&&b.ranges?.some(r=>r.name===name&&r.a<=x&&r.b>=x);
      if(!inRange&&!targets.has(q))
        fail('Operation '+(i+1)+' uses '+q+', absent from the postcondition.');
    }
  }
  // Print runs of applications iteratively, then print the two branches using
  // references to the very same suffix. The output itself can grow
  // exponentially, so only the traversal stack and one chunk stay live.
  const work=[{close:2},{i:0,end:plan.count,at:plan.gate}];
  while(work.length){
    let frame=work.pop();
    if(frame.close){
      for(let n=frame.close;n>0;n-=65536)yield* emit(')'.repeat(Math.min(65536,n)));
      continue;
    }
    if(frame.text){yield* emit(frame.text);continue;}
    let close=0;
    while(frame){
      if(frame.i>=frame.end){frame=frame.next&&{...frame.next};continue;}
      const i=frame.i,op=frame.at(i);
      if(typeof op==='string'){
        validate(op.slice(op.indexOf('[')+1,-1).split(','),i);
        part+=op+'(';
        done++;close++;
        if(part.length>=65536){yield {text:part,done};part='';}
        frame.i++;
        continue;
      }
      const q=op.reset||op.qubit;
      validate([q],i);
      const continuation={...frame,i:i+1};
      work.push({close:close+1});
      for(let m=1;m>=0;m--){
        const branch=op.branches?.[m];
        const head=branch?'M_'+m+'['+q+']':'['+m+' ▷ 0]_'+q;
        const next={...continuation};
        work.push({close:1},branch?{i:0,end:branch.count,at:j=>branch.at(j,op.env),next}:next,
          {text:(m?' + ':'(')+head+'('});
      }
      break;
    }
    if(!frame){
      yield* word(b);
      for(let n=close;n>0;n-=65536)yield* emit(')'.repeat(Math.min(65536,n)));
    }
  }
  if(part)yield {text:part,done};
}

// Read measurements collected by Rust. Gate labels come from the same
// immutable input and the decomposition reported by the selected backend.
export function* gateRows(g){
  if(!g.tape){yield* g.history||[];return;}
  const {initial,blocks,ids,count,boundaries=[]}=g.tape;
  const plan=readProgram(g.input.program,g.input.n);
  let size=initial,k=0,D=g.tape.D,j=0;
  for(const op of applicationHeads(plan)){
    if(op.length===1)continue;
    const start=op.indexOf('[');
    const transfer=!start||op.startsWith('M_');
    const names=transfer?[op]:g.actions[op.slice(0,start)];
    for(const name of names){
      while(boundaries[j]?.[0]===k){
        [,size,D]=boundaries[j++];
      }
      const delta=blocks[ids[Math.floor(k/256)]]?.[k%256];
      if(!delta)return;
      const before=size;
      size=[size[0]+delta[0],size[1]+delta[1]];
      k++;
      yield {operation:transfer?name:name+op.slice(start),before,J:size,D};
    }
  }
  if(k!==count)fail('The recorded trace has an inconsistent length.');
}
export function* csvChunks(g){
  const parity=g.tape?.paritySteps;
  let part='step,operation,'+(parity?
    'J_form,before_1,before_2,after_1,after_2':g.tape?.product?
    'paths_before,nonzero_branches_before,paths_after,nonzero_branches_after':
    'J_before_nodes,J_before_arcs,J_nodes,J_arcs')+',D_nodes,D_arcs\n';
  let done=0;
  for(const row of gateRows(g)){
    part+=[++done,'"'+row.operation.replaceAll('"','""')+'"',...(parity?[done<=parity?'basis_rules/parity_sites':'nodes/arcs']:[]),...row.before,...row.J,...row.D].join(',')+'\n';
    if(part.length>=65536){yield {text:part,done};part='';}
  }
  if(part)yield {text:part,done};
}

// Render a Rust-checked syntax DAG as the seven §3 formation rules. The
// same iterator drives the limited preview and the complete export.
export function notation(n){
  const refs=n.inputs.map(i=>'#'+i);
  switch(n.rule){
    case 1:return n.bit+'_'+n.qubit;
    case 2:return n.coefficient+' · '+refs[0];
    case 3:return refs.join(' ⊗ ');
    case 4:return refs.join(' + ');
    case 5:return '['+n.to+' ▷ '+n.from+']_'+n.qubit+'('+refs[0]+')';
    case 6:case 7:{
      const suffix=n.rule===7?'_'+n.outcome:n.arguments.length?'('+n.arguments.join(', ')+')':'';
      return n.symbol+suffix+'['+n.qubits.join(',')+']('+refs[0]+')';
    }
  }
}

export function* syntaxChunks(info){
  const stack=[info.root];
  let text='',done=0;
  while(stack.length){
    const item=stack.pop();
    if(typeof item==='string')text+=item;
    else{
      const n=info.nodes[item];
      done++;
      if(n.rule===1)text+=notation(n);
      else{
        if(n.rule===2)text+='('+n.coefficient+' · ';
        else if(n.rule===3||n.rule===4)text+='(';
        else text+=notation(n).split('(#')[0]+'(';
        stack.push(')');
        if(n.inputs.length===2)stack.push(n.inputs[1],n.rule===3?' ⊗ ':' + ');
        stack.push(n.inputs[0]);
      }
    }
    if(text.length>=65536){yield {text,done};text='';}
  }
  if(text)yield {text,done};
}

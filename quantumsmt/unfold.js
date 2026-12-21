// A purely syntactic front end. No example names, oracle calls or matrices.
// The public result of unfold() is one ordinary §3 predicate, with Σ separate.
export const MAX_SIZE=1000000;
const MAX_TEXT=65536, MAX_STEPS=1024;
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
    while(['*','%'].includes(tokens[p])){
      const op=tokens[p++], left=f, right=atom();
      f=env=>{
        const x=left(env),y=right(env);
        if(op==='*')return safe(x*y);
        if(y<=0)fail('The modulus must be positive.');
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
  const text=raw.replace(/([01])_\{\s*([A-Za-z]\w*)\[([^\[\]]+)\]\s*\}/g,
    (_,bit,name,bounds)=>{
      const v=bounds.split('..').map(number);
      if(v.length>2)fail('A range needs two endpoints.');
      const a=v[0],b=v.at(-1);
      if(b<a)fail('A tensor of projectors needs a nonempty range.');
      site(name,a);site(name,b);
      size=safe(size+b-a+1);
      if(size>MAX_STEPS)return '';
      const factors=Array.from({length:b-a+1},(_,i)=>bit+'_'+site(name,a+i));
      return factors.length===1?factors[0]:'('+factors.join(' ⊗ ')+')';
    });
  if(size>MAX_STEPS)return null;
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
  const match=/^(H|X|Y|Z|S|T|CNOT|CZ|SWAP|R_[xyz]\s*\([^\[\]{};]+\))\s*\[(.+)\]$/s.exec(line);
  if(!match)fail('Use an existing unitary gate, for example H[q] or CNOT[q,r].');
  const [,gate,body]=match;
  const arity=['CNOT','CZ','SWAP'].includes(gate)?2:1;
  const args=body.split(',').map(part=>target(part,names));
  if(args.length!==arity)fail(gate+' needs '+arity+' qubit(s).');
  return {
    count:1, at:(_,env)=>{
      const qs=args.map(fn=>fn(env));
      if(new Set(qs).size!==qs.length)fail('Repeated qubit in '+gate+'['+qs+'].');
      return gate+'['+qs.join(',')+']';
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

function readProgram(program,n) {
  if(!Number.isInteger(n)||n<1||n>MAX_SIZE)fail('Choose an integer n from 1 through 1,000,000.');
  if(program.length>MAX_TEXT)fail('A program can have at most 65,536 characters.');
  let pos=0,conditional=false;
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
    let count=0;
    while(true) {
      space();const start=pos;
      if(stop.test(program.slice(pos)))break;
      if(pos===program.length)throw locate(program,pos,Error(depth?'Unclosed program block.':'Missing postcondition.'));
      let item;
      try{
        const loop=accept(/^for\s+([A-Za-z]\w*)\s*=\s*([^{};]+?)\s+to\s+([^{};]+?)\s*\{/);
        if(loop) {
          const [,v,start,end]=loop;
          if(names.includes(v))fail('Use a fresh loop index, found '+v+'.');
          const a=integer(start,['n'])({n}), b=integer(end,['n'])({n});
          const body=sequence([...names,v],/^}/,depth+1);
          expect(/^}/,'Missing } after loop body.');
          accept(/^;/);
          const length=Math.max(0,safe(b-a+1));
          item={count:safe(length*body.count),at:(k,env)=>{
            const i=a+Math.floor(k/body.count);
            return body.at(k%body.count,{...env,[v]:i});
          }};
        }else if(accept(/^if\b/)){
          conditional=true;
          const m=expect(/^M\s*\[([^\n;{}]+?)\]\s*=\s*([01])\s+then\b/,
            'Use if M[q] = 0 then ... else ... fi;');
          const q=target(m[1],names);
          const yes=sequence(names,/^else\b/,depth+1);
          expect(/^else\b/,'A measurement needs both outcomes.');
          const no=sequence(names,/^fi\b/,depth+1);
          expect(/^fi\b/,'Close the measurement with fi;');
          accept(/^;/);
          const branches=m[2]==='0'?[yes,no]:[no,yes];
          item={count:1,at:(_,env)=>({qubit:q(env),branches,env})};
        }else if(accept(/^skip\s*;/)){
          continue;
        }else if(accept(/^while\b/)){
          fail('Unbounded while requires invariant reasoning. Use a finite for loop for a fixed circuit.');
        }else{
          const text=statement();
          const reset=/^(.+?)\s*:=\s*\|0[⟩>]$/u.exec(text);
          if(reset){
            conditional=true;
            const q=target(reset[1],names);
            item={count:1,at:(_,env)=>({reset:q(env)})};
          }else item=instruction(text,names);
        }
        if(item.count){
          count=safe(count+item.count);
          items.push({item,end:count,start});
        }
      }catch(e){throw locate(program,start,e);}
    }
    return {count,at(k,env){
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
  return {pre,post,count:seq.count,gate:k=>seq.at(k,{n}),locations:{a,p,b},n,program,
    basis:conditional?null:basisDescription(assertions,n,seq.count)};
}

// Total correctness for a finite program. Build wp from the last statement
// back to the first. Each measurement branch uses the same continuation.
// Bound both the traversal and the duplicated text before allocating it.
export function unfold(program,n=2){
  const plan=readProgram(program,n);
  const {pre,post,count,gate}=plan;
  const limited={...plan,source:null};
  if(count>MAX_STEPS||pre===null||post===null)return limited;
  let remaining=MAX_STEPS;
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
        if(wp.length+op.length+2>MAX_TEXT)return null;
        wp=op+'('+wp+')';
      }else if(op.reset){
        if(2*wp.length+2*op.reset.length+29>MAX_TEXT)return null;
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
        if(parts[0].wp.length+parts[1].wp.length+2*q.length+24>MAX_TEXT)return null;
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
  if(source.length>MAX_TEXT)return limited;
  return {...plan,wp,source,steps,expanded:text};
}

// A pasted §3 QPF is already the solver query. There is no inferred program.
export function compile(code,n){
  return isTriple(code)?unfold(code,n):{source:code,direct:true};
}

// A second output path handles formulas too deep to parse in the browser.
// Its domain is intentionally narrow: indexed products of disjoint basis
// projectors and fixed standard unitaries. It never computes a verdict.
function basisDescription(assertions,n,count){
  if(count>50000000)return null;
  function product(s){
    const ranges=[];
    let length=0;
    const factors=s.split('⊗');
    if(factors.length>128)return null;
    for(const factor of factors){
      const match=/^\s*([01])_\{\s*([A-Za-z]\w*)\[([^\[\]]+)\]\s*\}\s*$/.exec(factor);
      if(!match)return null;
      const [,bit,name,bounds]=match;
      const v=bounds.split('..').map(x=>integer(x,['n'])({n}));
      const a=v[0],b=v.at(-1);
      if(ranges.some(r=>r.name===name&&a<=r.b&&r.a<=b))return null;
      length+=b-a+1;
      if(length>4000000||name.length>64)return null;
      ranges.push({bit,name,a,b});
    }
    return {ranges,length};
  }
  const a=product(assertions.A),b=product(assertions.B);
  if(!a||!b)return null;
  return {a,b,total:a.length+b.length+count};
}

// Each chunk contains a contiguous piece of the same §3 formula. The tensor
// product is balanced, so a long register does not require a deep JS stack.
export function* coreChunks(plan){
  if(!plan.basis)fail('Large exports require basis products and unitary gates.');
  const {a,b}=plan.basis;
  let part='',done=0;
  function* emit(text,step=0){
    part+=text;
    done+=step;
    if(part.length>=65536){
      yield {text:part,done};
      part='';
    }
  }
  function* word({ranges,length}){
    let i=0,x=ranges[0].a;
    function* visit(len){
      if(len===1){
        const range=ranges[i];
        yield* emit(range.bit+'_'+site(range.name,x),1);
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
  }
  yield* emit('(');
  yield* word(a);
  yield* emit(' + ((-1) · ');
  const valid=/^(?:H|X|Y|Z|S|T|CNOT|CZ|SWAP|R_[xyz]\(\s*[-−]?\s*(?:\d+\s*[*·]\s*)?π(?:\s*\/\s*[1-9]\d*)?\s*\))\[([a-zA-Z]\w*(?:,[a-zA-Z]\w*)?)\]$/;
  for(let i=0;i<plan.count;i++){
    const gate=plan.gate(i);
    const match=valid.exec(gate);
    if(!match)fail('Only standard gates and constant multiples of π are available in a large export.');
    for(const q of match[1].split(',')){
      const p=q.lastIndexOf('_'),name=q.slice(0,p),x=Number(q.slice(p+1));
      if(x<1||q!==name+'_'+x||!b.ranges.some(r=>r.name===name&&r.a<=x&&r.b>=x))
        fail('Operation '+(i+1)+' uses '+q+', absent from the postcondition.');
    }
    part+=gate+'(';
    done++;
    if(part.length>=65536){yield {text:part,done};part='';}
  }
  yield* word(b);
  for(let n=plan.count+2;n>0;n-=65536)yield* emit(')'.repeat(Math.min(65536,n)));
  if(part)yield {text:part,done};
}

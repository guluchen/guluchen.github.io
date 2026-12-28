// Only the ANF inspector creates this worker. No WebAssembly solver is
// loaded here, and the solver never consumes these strings.
import {makeAnf,previewAnf,anfChunks} from './anf.js?v=tfim1';

let family;
async function exportFile({first=0n,end=family.count,gzip=false}){
  if(first<0n||end>family.count||first>=end)throw Error('Choose a valid range of terms.');
  const stream=anfChunks(family,first,end);
  const encode=new TextEncoder();
  let total=0,last=0;
  const raw=new ReadableStream({
    pull(controller){
      const part=stream.next();
      if(part.done){controller.close();return;}
      const chunk=encode.encode(part.value);
      controller.enqueue(chunk);
      total+=chunk.byteLength;
      if(performance.now()-last>250){last=performance.now();postMessage({written:total});}
    }
  });
  const output=gzip?raw.pipeThrough(new CompressionStream('gzip')):raw;
  const file=await new Response(output,{headers:{'Content-Type':gzip?'application/gzip':'text/plain;charset=utf-8'}}).blob();
  postMessage({file,total,gzip});
}

self.onmessage=async({data})=>{
  try{
    if(data.input)family=makeAnf(data.input);
    if(data.export)return await exportFile(data);
    const start=data.start??0n;
    postMessage({page:previewAnf(family,start)});
  }catch(e){
    postMessage({error:e.message||'Could not display this additive form.'});
  }
};

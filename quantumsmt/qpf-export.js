// Text export only. The solver never waits for these files.
import {readProgram,coreChunks,csvChunks,syntaxChunks} from './unfold.js?v=tfim1';
self.onmessage=async({data:{program,n,assertions,gates,syntax,gzip=true}})=>{
  try{
    const plan=gates||syntax?null:{...readProgram(program,n),assertions};
    const parts=gates?csvChunks(gates):syntax?syntaxChunks(syntax):coreChunks(plan);
    const total=gates?gates.tape.count:syntax?Infinity:(plan.basis||assertions).total;
    const encoder=new TextEncoder();
    let percent=-1,bytes=0;
    const raw=new ReadableStream({
      pull(controller){
        const chunk=parts.next();
        if(chunk.done){controller.close();return;}
        const data=encoder.encode(chunk.value.text);
        bytes+=data.length;
        controller.enqueue(data);
        if(plan?.conditional||!Number.isFinite(total)){postMessage({written:bytes});return;}
        const next=Math.floor(100*chunk.value.done/total);
        if(next!==percent){percent=next;postMessage({percent});}
      }
    });
    const output=gzip?raw.pipeThrough(new CompressionStream('gzip')):raw;
    const file=await new Response(output,{headers:{'Content-Type':gzip?'application/gzip':gates?'text/csv':'text/plain;charset=utf-8'}}).blob();
    postMessage({file,bytes});
  }catch(e){postMessage({error:e.message});}
};

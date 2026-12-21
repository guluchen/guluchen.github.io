// Only the large-text export runs here. It is independent of both solvers.
import {unfold,coreChunks} from './unfold.js?v=ds1';
self.onmessage=async({data:{program,n}})=>{
  try{
    const plan=unfold(program,n);
    if(!plan.basis)throw Error('The expanded formula is unavailable for this input.');
    const parts=coreChunks(plan);
    const encoder=new TextEncoder();
    let percent=-1,bytes=0;
    const raw=new ReadableStream({
      pull(controller){
        const chunk=parts.next();
        if(chunk.done){controller.close();return;}
        const data=encoder.encode(chunk.value.text);
        bytes+=data.length;
        if(bytes>1500000000)throw Error('The export exceeds the 1.5 GB text budget.');
        controller.enqueue(data);
        const next=Math.floor(100*chunk.value.done/plan.basis.total);
        if(next!==percent){percent=next;postMessage({percent});}
      }
    });
    const compressed=raw.pipeThrough(new CompressionStream('gzip'));
    const file=await new Response(compressed).blob();
    postMessage({file,bytes});
  }catch(e){postMessage({error:e.message});}
};

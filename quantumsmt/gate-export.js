// Expand at most one small batch at a time, outside the solver worker.
import {observation,covers,csvLine,csvHeader} from './gate-data.js?v=gt1';

async function save({history,n,first,last,gzip}){
  let step=first, h=history, recent=0;
  const encoder=new TextEncoder();
  const stream=new ReadableStream({
    start(c){c.enqueue(encoder.encode(csvHeader));},
    async pull(c){
      if(!covers(h,step)){
        h=await new Promise((resolve,reject)=>{
          self.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.window);
          postMessage({need:step});
        });
        if(!covers(h,step))throw Error('The worker did not return the requested range.');
      }
      const stop=Math.min(step+4096,h.first+h.captured,last+1);
      let text='';
      for(;step<stop;step++)text+=csvLine(observation(h,step),n);
      c.enqueue(encoder.encode(text));
      const now=performance.now();
      if(now-recent>=150||step>last){
        postMessage({rows:step-first});
        recent=now;
      }
      if(step>last)c.close();
    }
  });
  const bytes=gzip?stream.pipeThrough(new CompressionStream('gzip')):stream;
  const data=await new Response(bytes).blob();
  if(!data.size)throw Error('The browser could not create a file of this size. Try a smaller range.');
  postMessage({blob:data.slice(0,data.size,gzip?'application/gzip':'text/csv;charset=utf-8')});
}
self.onmessage=({data})=>save(data).catch(e=>postMessage({error:e.message||'Could not create the file.'}));

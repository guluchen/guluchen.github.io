import {svg} from "./ui.js";

const observers=new WeakMap();
export function clearTrace(box) {
  observers.get(box)?.disconnect();
  observers.delete(box);
  box.onscroll=null;
  box.replaceChildren();
}

// Gates in a single layer need separate horizontal lanes only if the
// vertical spans of their control/target pairs cross. Time stays fixed.
function geometry(layers, y) {
  let x=10;
  return layers.map(layer=>{
    const lanes=[];
    const offsets=layer.map(g=>{
      const a=y.get(g.q), b=y.get(g.target)??a;
      const lo=Math.min(a,b), hi=Math.max(a,b);
      let lane=lanes.findIndex(spans=>spans.every(([u,v])=>hi<u || lo>v));
      if(lane<0) { lane=lanes.length; lanes.push([]); }
      lanes[lane].push([lo,hi]);
      return x+20+lane*29;
    });
    const width=Math.max(1,lanes.length)*29+11;
    const position={x,width,offsets};
    x+=width;
    return position;
  });
}

function gateSymbol(g,x,y,target) {
  const op=g.op.replace(/^(M|R)Z$/,"$1");
  const attrs={"data-op":g.op,"data-q":g.q};
  if(g.row!=null) attrs["data-row"]=g.row;
  if(g.target!=null) attrs["data-target"]=g.target;
  const group=svg("g",attrs);
  const title=(g.row==null?"":"S"+(g.row+1)+" · ")+op+" q"+g.q+(g.target==null?"":" q"+g.target);
  group.append(svg("title",{},title));
  if(target!=null) {
    group.append(svg("line",{x1:x,x2:x,y1:y,y2:target,class:"control"}),
      svg("circle",{cx:x,cy:y,r:4,class:"control"}),svg("circle",{cx:x,cy:target,r:9,class:"target"}));
    if(op==="CX") group.append(svg("path",{d:"M"+x+" "+(target-6)+"v12m-6-6h12",class:"control"}));
    else group.append(svg("text",{x,y:target+3.5},op[1]));
  } else {
    const cls=op.startsWith("R")?"reset":op.startsWith("M")?"read":op.startsWith("IF")?"frame":"single";
    const text=op==="S_DAG"?"S†":op==="H_YZ"?"Hᵧ":op.replace("IF_","f");
    group.append(svg("rect",{x:x-14,y:y-10,width:28,height:20,rx:5,class:cls}),svg("text",{x,y:y+3.6},text));
  }
  return group;
}

export function drawTrace(box,{layers,data,hardware,caption,encoder=false,breaks=[],frameColumn=null,onPick}) {
  clearTrace(box);
  if(!layers.length) return ()=>{};
  const wires=new Set(data);
  for(const layer of layers) for(const {q,target} of layer) {
    wires.add(q);
    if(target!=null) wires.add(target);
  }
  const extra=[...wires].slice(data.length).sort((a,b)=>a-b);
  const y=new Map(data.concat(extra).map((q,i)=>[q,43+23*i]));
  const positions=geometry(layers,y);
  const height=23*y.size+34, last=positions.at(-1), total=last.x+last.width+10;
  const stage=svg("svg",{width:total,height,class:"trace","aria-label":caption});
  const labels=svg("svg",{width:57,height,class:"trace-labels","aria-hidden":"true"});
  const current=svg("rect",{y:0,height,rx:4,class:"focus-layer"});
  stage.append(current);
  for(const [q,pos] of y) {
    const kind=pos<43+23*data.length?"data":encoder?"helper":"ancilla";
    stage.append(svg("line",{x1:0,x2:total,y1:pos,y2:pos,class:"wire"}));
    const text=svg("text",{x:33,y:pos+4},encoder?"q"+q:hardware.ids[q]);
    text.append(svg("title",{},"q"+q+" · Site "+hardware.ids[q]+" · "+kind));
    labels.append(svg("circle",{cx:11,cy:pos,r:3.6,class:kind+"-dot"}),text);
  }
  const separators=new Set(breaks);
  const content=svg("g",{});
  stage.append(content);
  function column(i) {
    const {x,width,offsets}=positions[i];
    const group=svg("g",{"data-tick":i});
    if(i) group.append(svg("line",{x1:x,x2:x,y1:7,y2:height-5,class:separators.has(i)?"pass-divider":"layer-divider"}));
    group.append(svg("rect",{x,y:0,height,width,class:"clickable-layer"}),
      svg("text",{x:x+width/2,y:19,class:"scale-label"},i===frameColumn?"F":i+1));
    layers[i].forEach((g,j)=>group.append(gateSymbol(g,offsets[j],y.get(g.q),y.get(g.target))));
    return group;
  }
  stage.onclick=e=>{
    const target=e.target.closest("[data-tick]");
    if(target) onPick(Number(target.dataset.tick));
  };
  box.replaceChildren(labels,stage);
  box.scrollTop=box.scrollLeft=0;
  // Bound the SVG node count for long imported schedules and encoders.
  // All columns remain addressable by scrolling and via the layer slider.
  let left=0,right=0;
  function drawWindow() {
    const start=box.scrollLeft, end=start+box.clientWidth;
    if(start>=left && end<=right) return;
    left=Math.max(0,start-700); right=end+700;
    let lo=0,hi=positions.length;
    while(lo<hi) {
      const mid=(lo+hi)>>1, p=positions[mid];
      if(p.x+p.width<left) lo=mid+1; else hi=mid;
    }
    const groups=[];
    for(let i=lo;i<positions.length && positions[i].x<right;i++) groups.push(column(i));
    content.replaceChildren(...groups);
    if(lo>0) left+=350;
    right-=350;
  }
  if(total>10000 || layers.some(layer=>layer.length>90)) {
    box.onscroll=drawWindow;
    // A viewport change can expose more columns without a scroll event.
    const observer=new ResizeObserver(drawWindow);
    observers.set(box,observer);
    observer.observe(box);
    drawWindow();
  } else content.replaceChildren(...positions.map((_,i)=>column(i)));
  return (i,scroll=true)=>{
    const {x,width}=positions[i], center=x+width/2;
    current.setAttribute("x",x+1);
    current.setAttribute("width",width-2);
    current.dataset.selected=i;
    if(scroll && (x<box.scrollLeft || x+width+57>box.scrollLeft+box.clientWidth)) {
      box.scrollLeft=Math.max(0,center-(box.clientWidth-57)/2);
    }
    if(box.onscroll) drawWindow();
  };
}

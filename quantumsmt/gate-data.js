// Exact decoder for the observations written after reduction in loop-history.rs.
// Only transport is compressed. These data cannot trigger a solver operation.
const gates=['H','X','Y','Z','S','T','CNOT','CZ','SWAP','MCZ','Rz','CP','Transfer'];
const upper=(r,stride)=>r[0]+(r[1]-1)*stride;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
export function covers(h,step){
  return step>=h.first&&step<h.first+h.captured;
}
export function observation(h,step) {
  if(!Number.isSafeInteger(step)||!covers(h,step))throw RangeError('This step needs another trace window.');
  const stride=h.lanes.length, lane=h.lanes[(step-1)%stride];
  let lo=0,hi=lane.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(lane[mid][0]<=step)lo=mid+1;
    else hi=mid;
  }
  const r=lane[lo-1];
  if(!r||upper(r,stride)<step)throw Error('Missing gate observation.');
  const [first,,code,angle,column,paths,slots,base,delta]=r;
  const k=(step-first)/stride;
  const [before,raw,after]=paths;
  const i=base[0]+delta[0]*k, j=base[1]+delta[1]*k;
  const edges=base[2]+delta[2]*k, ordinal=base[3]+delta[3]*k;
  const [,prior,priorEdges]=h.retained[column-1];
  const name=code===12?'T'+(angle>>1)+(angle&1):gates[code];
  return {step,ordinal,column,name,code,angle,i,j,before,raw,after,slots,edges,
          live:prior+slots,liveEdges:priorEdges+edges};
}
export function actionName(r){
  if(r.code===12)return '|'+(r.angle>>1)+'⟩⟨'+(r.angle&1)+'|['+r.i+']';
  if(r.code===9)return 'MCZ[1..n]†';
  const sites=r.i+(r.j?','+r.j:'');
  const angle=r.code===10?'('+r.angle+'π/2)':r.code===11?
    '('+(r.angle<0?'−':'')+'π'+(Math.abs(r.angle)===1?'':'/'+Math.abs(r.angle))+')':'';
  return r.name+'['+sites+']'+angle+'†';
}
// The runs in each lane are disjoint arithmetic progressions. Use their
// exact covered steps to find jumps and bin maxima without expanding n rows.
export function sizeProfile(h,live=true,nbins=128){
  const bins=Array(Math.min(nbins,h.captured)).fill(0);
  const stride=h.lanes.length;
  for(const lane of h.lanes)for(const r of lane){
    const a=r[0],b=upper(r,stride);
    const slots=r[6]+(live?h.retained[r[4]-1][1]:0);
    const start=Math.floor((a-h.first)*bins.length/h.captured);
    const end=Math.floor((b-h.first)*bins.length/h.captured);
    for(let k=start;k<=end;k++){
      if(bins[k]>=slots)continue;
      const left=h.first+Math.ceil(k*h.captured/bins.length);
      const right=h.first+Math.ceil((k+1)*h.captured/bins.length);
      const first=a+Math.max(0,Math.ceil((left-a)/stride))*stride;
      if(first<right&&first<=b)bins[k]=slots;
    }
  }
  return bins;
}
export function pathChange(h,step,direction){
  const stride=h.lanes.length;
  let hit=null;
  for(const lane of h.lanes)for(const r of lane){
    if(r[5][0]===r[5][2])continue;
    const offset=(step-r[0])/stride;
    const k=direction>0?Math.floor(offset)+1:Math.ceil(offset)-1;
    const id=r[0]+clamp(k,0,r[1]-1)*stride;
    if(direction*(id-step)>0&&(hit===null||direction*(id-hit)<0))hit=id;
  }
  return hit;
}
export const csvHeader='action,gate_index,column,operation,site_1,site_2,angle_in_pi,paths_before,paths_before_reduce,paths_after,active_binary_rules,active_states,active_nonzero_edges,live_binary_rules,live_states,live_nonzero_edges\r\n';
export function csvLine(r,n){
  const angle=r.code===10?r.angle+'/2':r.code===11?(r.angle<0?'-':'')+'1/'+Math.abs(r.angle):'';
  return r.step+','+(r.ordinal||'')+','+r.column+','+r.name+','+(r.code===9?1:r.i)+','+
    (r.code===9?n:r.j||'')+','+angle+','+r.before+','+r.raw+','+r.after+','+
    r.slots+','+(r.slots+1)+','+r.edges+','+r.live+','+(r.live+1)+','+r.liveEdges+'\r\n';
}

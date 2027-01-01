import { assertPlacement, layoutFromPoint, pcmMethod, routeSites } from "./pcm.js?v=spaceflags1";

// A bare placement starts a new experiment. Legacy memory reports omitted
// the product method. Legacy Flag-Bridge always used an ideal Bell boundary.
export function savedPreparation(record) {
  const explicit=record.report?.preparation??record.analysisPreparation??
    (record.schema==="EasyQECC-encoding-v1"?record.preparation:null);
  if(record.plan?.id==="flag-bridge" && !record.plan.exit && explicit==="product") return "ideal";
  if(explicit!=null) return explicit;
  if(record.plan?.id==="flag-bridge") return "ideal";
  return record.plan || record.report || record.history ? "product" : null;
}

// A saved experiment can be read as a *placement*. Never treat imported
// gates, LER samples, distances or decoder output as fresh measurements.
function checked(raw, hw, requested, request) {
  const {n, k, data, pcm, routes} = raw;
  if (!Number.isSafeInteger(k) || k<0 || k>n || !Array.isArray(pcm) ||
      !pcm.every(s => typeof s==="string") || !Array.isArray(routes) || routes.length>256 ||
      !Array.isArray(data) || data.length>256) throw Error("Invalid PCM or route list.");
  const p={n,k,data,pcm,routes,rank:n-k,css:pcm.every(s=>/^[IX]+$|^[IZ]+$/.test(s))};
  assertPlacement(p,hw,request);
  const d=raw.d;
  if (d!=null && (!Number.isSafeInteger(d) || d<1 || d>n)) throw Error("Invalid reported code distance.");
  p.d=d ?? null;
  p.t=d==null ? null : Math.floor((d-1)/2);
  p.score=d==null ? null : k*p.t*p.t/n;
  p.total_sites=n+new Set(routes.flatMap(routeSites)).size;
  p.distance_check=d==null ? "unknown" : "imported";
  return {p,layout:layoutFromPoint(p,hw),pcmMethod:pcmMethod(p,requested)};
}

export async function importPlacement(data, graphs, parse, signal) {
  let raw, source;
  if (data?.schema==="EasyQECC-project-v1" || data?.schema==="EasyQECC-encoding-v1") {
    const g=data.hardware;
    const preset=graphs.find(x=>x.id===g.id && x.el===g.el);
    source=preset || { id:"custom", label:"Custom graph", el:g.el };
    // A terminal search can export several placements for the same graph.
    raw=data.witnesses ?? [data.point];
  } else if (data?.schema==="easyqecc.synth.v1" ||
      (Array.isArray(data?.points) && data.vertices && typeof data.graph==="string")) {
    // Earlier CLI reports used the first token of the .el comment, which
    // may retain the suffix and a colon, or carry the complete-graph name.
    const key=data.graph.replace(/\.el:?$/,"").replace(/^K(\d+)$/,"complete-$1");
    source=graphs.find(g=>g.id===key);
    raw=data.witnesses ?? data.points;
  } else throw Error("Open an EasyQECC project, placement JSON or CLI report with placement witnesses.");
  if (!source || typeof source.el!=="string") throw Error("This graph is missing. Export a placement with an edge list.");
  if(!Array.isArray(raw) || !raw.length || raw.length>64) throw Error("Expected 1–64 placement witnesses.");
  const hw=await parse(source.id,source.el,signal);
  const vertices=data.hardware?.vertices ?? data.vertices;
  if (JSON.stringify(vertices)!==JSON.stringify(hw.ids)) throw Error("The vertex order differs from the saved graph.");
  const method=data.request?.synth?.method ?? data.request?.place_method ?? data.pcmMethod ?? data.method;
  const methods=Array.isArray(data.methods) && data.methods.length===raw.length ? data.methods : [];
  const list=raw.map((p,i)=>checked(p,hw,methods[i] ?? method,data.request ?? data.options)).sort((a,b)=>b.p.score-a.p.score);
  return {hw,label:source.label,list};
}

import { alignPlan } from "./align.js?v=align1";
import { chooseReadout } from "./readout.js";
import { runMemory, circuitFiles } from "./analysis.js?v=timing1";

self.onmessage = async ({data}) => {
  const {type,p,plan,settings} = data;
  try {
    if (type === "init") return self.postMessage({type:"ready"});
    if (type === "align") return self.postMessage({report:alignPlan(p,plan)});
    if (type === "readout") return self.postMessage({report:chooseReadout(p)});
    if (type === "files") return self.postMessage({report:await circuitFiles(p,plan,settings.noise)});
    if (type !== "sample") throw Error("Unknown analysis command.");
    let last = -Infinity;
    const report = runMemory(p,plan,settings,(basis,done) => {
      if (performance.now() - last < 150 && done !== settings.shots) return;
      last = performance.now();
      self.postMessage({type:"event",event:{type:"sample",basis,done}});
    });
    self.postMessage({report});
  } catch(e) { self.postMessage({error:e.message || String(e)}); }
};

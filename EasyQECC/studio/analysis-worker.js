import { alignPlan } from "./align.js?v=align1";
import { chooseReadout } from "./readout.js?v=verify1";
import { runMemory, circuitFiles, prepareInputs } from "./analysis.js?v=projection1";

self.onmessage = async ({data}) => {
  const {type,p,plan,settings} = data;
  try {
    if (type === "init") return self.postMessage({type:"ready"});
    if (type === "align") return self.postMessage({report:alignPlan(p,plan)});
    if (type === "readout") return self.postMessage({report:chooseReadout(p)});
    if (type === "encoding") return self.postMessage({report:await prepareInputs(
      p,data.hw,settings.noise,settings.preparation,plan)});
    if (type === "files") return self.postMessage({report:await circuitFiles(p,plan,settings.noise,settings.preparation)});
    if (type === "cc-code" || type === "cc-circuit" || type === "cc-adaptive") {
      const {loadDistance,codeDistance,circuitDistance}=await import("./distance.js?v=verify1");
      await loadDistance();
      const progress=({lower_bound,upper_bound,metric})=>
        self.postMessage({type:"event",event:{type:"bounds",metric,lower_bound,upper_bound}});
      if(type==="cc-adaptive") {
        const {adaptiveExperiment,adaptiveDistances}=await import("./adaptive-distance.js?v=adaptive1");
        const exp=await adaptiveExperiment(p,plan,settings.noise,data.hw);
        const result=await adaptiveDistances(exp,{progress});
        return self.postMessage({report:{result,stim:exp.file.stim}});
      }
      const result=type==="cc-code" ? codeDistance(p,{progress}) :
        await circuitDistance(data.file,{progress});
      return self.postMessage({report:result});
    }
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

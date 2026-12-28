// Re-export a saved Studio circuit without running synthesis or scheduling.
import { parseArgs } from "node:util";
import { json, preparePlan } from "./cli-plan.mjs";
import { noiseSettings } from "./cli-noise.mjs";
import { circuitFiles, prepareInputs } from "./analysis.js";
import { pairMemories } from "./memory-bases.js";
import { savedPreparation } from "./project.js";
import { adaptiveMemoryQasm, extractionQasm, inputQasm } from "./openqasm.js";

const help=[
  "node qasm.mjs circuit.json [--version 3|2] [--encoding X|Z | --memory X|Z] > circuit.qasm",
  "Use Circuit JSON or a saved Report. The default exports the extraction schedule only.",
  "--encoding writes just the input. --memory includes the input and final readout.",
  "Adaptive extraction and full memory require OpenQASM 3.0. The legacy ideal score has no data readout.",
].join("\n");

async function exportText() {
  const str={type:"string"};
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    help:{type:"boolean"},version:str,encoding:str,memory:str,
  }});
  if(values.help) return help+"\n";
  const version=Number(values.version??3), basis=values.encoding??values.memory;
  if(positionals.length!==1 || ![2,3].includes(version) ||
      (values.encoding!=null && values.memory!=null) ||
      (basis!=null && !["X","Z"].includes(basis))) throw Error(help);
  const record=json(positionals[0]);
  const {point,plan,hw}=await preparePlan(record,{requireSaved:true,withHardware:true});
  if(!basis) return extractionQasm(point,hw,plan,version);
  const preparation=savedPreparation(record);
  const noise=noiseSettings({},record);
  const {probes,encoders}=await prepareInputs(point,hw,noise,preparation,plan);
  const pair=pairMemories(encoders), i=pair.findIndex(m=>m.pauli===basis);
  const full=!!values.memory;
  if(full && plan.id==="flag-bridge") return adaptiveMemoryQasm(point,hw,plan,noise,preparation,pair[i],version);
  const files=full?await circuitFiles(point,{...plan,hw,probes},noise,preparation):encoders;
  return inputQasm(point,hw,files[i],pair[i],{version,full,preparation});
}

exportText().then(text=>process.stdout.write(text)).catch(e=>{console.error(e.message);process.exitCode=1;});

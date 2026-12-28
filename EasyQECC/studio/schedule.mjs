// Step 3. Compile a placement or apply reset/readout grouping to a trusted plan.
import { parseArgs } from "node:util";
import { preparePlan, json } from "./cli-plan.mjs";
import { noiseSettings } from "./cli-noise.mjs";
import { prepareInputs } from "./analysis.js";
import { savedPreparation } from "./project.js";

const usage = [
  "node schedule.mjs placement.json [--align] [--solution 1] [--protocol ID] [--strategy ID]",
  "node schedule.mjs encoding.json [--align] [--protocol ID] [--strategy ID]",
  "node schedule.mjs circuit.json --align > aligned.json",
  "  basic        joint | repeat | serial",
  "  boris        joint | repeat",
  "  routed       parallel | serial",
  "  geher        parallel | serial",
  "  flag-bridge  adaptive",
  "Default to the selected placement's first compatible plan. A Circuit JSON or Report",
  "keeps its exact schedule unless you request a new protocol, strategy or solution.",
  "--align groups resets and measurements under the SI1000 waiting cost.",
  "Writes a fresh Circuit JSON to stdout. Old results and distances are excluded.",
].join("\n");

async function run() {
  const string={type:"string"};
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    help:{type:"boolean"},align:{type:"boolean"},protocol:string,strategy:string,solution:string,
  }});
  if(values.help) return console.log(usage);
  if(positionals.length!==1) throw Error(usage);
  const record=json(positionals[0]);
  const previous=savedPreparation(record);
  const fromInput=record.schema==="EasyQECC-encoding-v1";
  const projection=!record.plan && previous==="projected"?record.projectionSchedule:null;
  const protocol=values.protocol??projection?.protocol;
  const strategy=values.strategy??(protocol===projection?.protocol?projection?.strategy:undefined);
  const {hw,...circuit}=await preparePlan(record,{protocol,strategy,solution:values.solution,
    align:values.align??projection?.align,withHardware:true});
  const prep=previous??(circuit.plan.id==="flag-bridge"?"ideal":"hardware");
  if(circuit.plan.id==="flag-bridge" && !["product","ideal"].includes(prep))
    throw Error("Adaptive Flag-Bridge has its own ideal input. Select a fixed schedule for this encoder.");
  const rates=noiseSettings({},record);
  if(circuit.plan.id!=="flag-bridge") {
    if(fromInput && prep!=="projected" && record.inputBoundary &&
       record.inputBoundary!==(circuit.plan.id==="geher"?"geher":"routed"))
      circuit.plan.inputBoundary=record.inputBoundary;
    const preview=await prepareInputs(circuit.point,hw,rates,prep,circuit.plan);
    // Deferred legacy inputs have no prefix to compare. A new choice of
    // protocol, order or grouping regenerates its dependent projection.
    const samePlan=projection && protocol===projection.protocol && strategy===projection.strategy &&
      preview.projectionSchedule.align===projection.align;
    if(fromInput && (prep!=="projected" || samePlan) && preview.encoders.some((e,i)=>
        e.stim_sha256!==record.encoders?.[i]?.stim_sha256))
      throw Error("The preparation changed. Regenerate the encoding for this placement and native gate set.");
  }
  circuit.analysisPreparation=circuit.plan.id==="flag-bridge"?"ideal":prep;
  circuit.analysisNoise=rates;
  const a=circuit.plan.alignment;
  if(a) {
    const b=a.before,c=a.after;
    console.error((a.changed?"Grouped":"Unchanged")+" · reset/readout layers "+b.measurement_reset_layers+
      " → "+c.measurement_reset_layers+" · SI1000 resonator channels "+b.resonator_idle_locations+
      " → "+c.resonator_idle_locations+" · physical layers "+b.layers+" → "+c.layers);
  }
  console.log(JSON.stringify(circuit,null,2));
}
run().catch(e=>{console.error(e.message || String(e)); process.exitCode=1;});

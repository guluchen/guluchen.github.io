// Step 2. Compile a placement or apply reset/readout grouping to a trusted plan.
import { parseArgs } from "node:util";
import { preparePlan, json } from "./cli-plan.mjs";

const usage = [
  "node schedule.mjs placement.json [--align] [--solution 1] [--protocol ID] [--strategy ID]",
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
  const circuit=await preparePlan(json(positionals[0]),values);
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

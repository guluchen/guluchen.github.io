// Playwright placement test for the public site and docs/demo. Set BROWSER=webkit
// for a phone viewport, CIRCUIT_CLI for native replay, CAPTURE_TEST for images.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { chromium, webkit } = require("playwright");

async function test() {
  const site = process.argv[2] || "http://127.0.0.1:8000/";
  const phone = process.env.BROWSER === "webkit";
  const browser = await (phone ? webkit : chromium).launch();
  const dir = mkdtempSync(join(tmpdir(), "position-test-"));
  const page = await browser.newPage(phone ?
    { viewport:{width:390,height:844}, isMobile:true, hasTouch:true } :
    { viewport:{width:1366,height:960} });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => {
    if (r.status() >= 400 && /\.(wasm|js|css|el|pcm|json)(\?|$)/.test(r.url())) errors.push(r.url());
  });
  page.setDefaultTimeout(210000);
  const el = id => page.locator("#"+id);
  const capture = async (id, name) => {
    if (process.env.CAPTURE_TEST) await el(id).screenshot({path: process.env.CAPTURE_TEST+"-"+name+".png"});
  };
  const ready = async () => {
    await page.waitForFunction(() => !document.querySelector("#memoryRun").disabled &&
      (!document.querySelector("#memoryResults").hidden ||
        document.querySelector("#memoryStatus").classList.contains("warning")));
    assert.ok(await el("memoryResults").isVisible(), await el("memoryStatus").innerText());
    assert.ok(await page.evaluate(() => {
      const panel = document.getElementById("memoryPanel");
      return panel.scrollWidth <= panel.clientWidth+1 && document.documentElement.scrollWidth <= innerWidth+1;
    }));
  };
  const json = async button => {
    await page.evaluate(() => { window.dataBlob = null; });
    await el(button).click();
    await page.waitForFunction(() => !!window.dataBlob);
    return JSON.parse(await page.evaluate(() => window.dataBlob.text()));
  };
  function projection(p) {
    return ["h_x","h_z"].map(key=>p[key].map(row=>p.data_of_qubit.map(v=>row[v])));
  }
  async function compare(strategy,placements,limit) {
    const result = await json("memoryExport");
    assert.equal(result.runs.length,4,JSON.stringify(result.unavailable));
    for (const [i,{report:r,request:q}] of result.runs.entries()) {
      assert.equal(r.memory.basis, i%2 ? "Z" : "X");
      const a = r.allocation, p = a.placement;
      assert.deepEqual(a,result.runs[i^1].report.allocation);
      assert.deepEqual(r.scheduling,result.runs[i^1].report.scheduling);
      assert.equal(a.limits.limit,limit);
      assert.equal(r.scheduling.strategy,strategy);
      assert.deepEqual(projection(a.layout), projection(q.layout));
      assert.equal(a.layout.distinct_ancilla, q.layout.distinct_ancilla);
      assert.ok(a.candidates.length >= 1 && a.candidates.length <= limit * (1 + placements));
      assert.equal(a.candidates[a.chosen].qubits, r.memory.num_qubits);
      assert.equal(a.candidates[a.chosen].single_fault_ok,r.scheduling.single_fault_ok);
      if (!placements) {
        assert.equal(p,undefined);
        for (const k of ["data_of_qubit","ancilla_of_stab"]) assert.deepEqual(a.layout[k],q.layout[k]);
        continue;
      }
      assert.equal(q.memory.allocation.placement,"auto");
      assert.equal(q.memory.allocation.placement_limit,placements);
      assert.equal(p.mode,"auto");
      assert.equal(p.limit,placements);
      assert.ok(p.positions.length <= placements+1);
      assert.equal(p.positions[p.selected].best,a.chosen);
      for (const [j,v] of p.positions.entries()) {
        assert.ok(v.rated<=limit);
        assert.equal(v.rated,a.candidates.filter(c=>c.position===j).length);
      }
      for (const [k,moves] of [["data_of_qubit",p.data_moves],["ancilla_of_stab",p.ancilla_moves]]) {
        assert.deepEqual(p.positions[0][k], q.layout[k]);
        assert.deepEqual(p.positions[p.selected][k], a.layout[k]);
        const ids=q.graph.vertices;
        assert.deepEqual(moves, q.layout[k].flatMap((v,index)=>v===a.layout[k][index]?[]:
          [{index,from:ids[v],to:ids[a.layout[k][index]]}]));
      }
    }
    if (process.env.CIRCUIT_CLI) {
      const path=join(dir,"experiment.json");
      writeFileSync(path,JSON.stringify(result));
      const replay=JSON.parse(execFileSync(process.env.CIRCUIT_CLI,["memory","--request",path],
        {maxBuffer:48*1024*1024,timeout:240000}));
      assert.deepEqual(replay.runs,result.runs);
    }
    return result;
  }
  async function fail(pattern) {
    await el("memoryRun").click();
    await page.waitForFunction(()=> !document.getElementById("memoryRun").disabled &&
      document.getElementById("memoryStatus").classList.contains("warning"));
    assert.match(await el("memoryStatus").innerText(),pattern);
    assert.ok(await el("memoryResults").isHidden());
  }
  try {
    await page.addInitScript(() => {
      const create=URL.createObjectURL;
      URL.createObjectURL = blob => {
        if (blob.type === "application/json") window.dataBlob=blob;
        return create.call(URL,blob);
      };
      window.progress=[];
      document.addEventListener("DOMContentLoaded",()=>{
        const status = document.getElementById("memoryStatus");
        new MutationObserver(()=>window.progress.push(status.textContent)).observe(status,{childList:true,subtree:true});
      });
    });
    const url = new URL(site);
    url.searchParams.set("example","placement");
    const start = Date.now();
    await page.goto(url.href);
    await ready();
    for (const id of ["memoryAllocate","memoryRelocate"]) assert.ok(await el(id).isChecked());
    assert.equal(await el("memoryScheduling").inputValue(),"joint");
    assert.equal(await el("memoryPlacementLimit").inputValue(),"2");
    assert.match(await el("allocationPolicy").innerText(),/12 allocations/);
    assert.match(await el("memoryRows").innerText(),/Data moved/);
    assert.ok(await page.evaluate(()=>window.progress.some(t=>t.includes("Allocations rated"))));
    await capture("allocationControls","setup");
    const first = await compare("joint",2,4);
    console.log(phone?"phone":"desktop",Date.now()-start,"ms including native replay",first.runs.map(({report:r})=>[
      r.allocation.placement.selected,r.wires.length,r.readouts_per_round.bridge_sites,r.memory.sample.logical]));
    await el("allocationDetails").locator("summary").first().click();
    for (const i of [0,2]) {
      const {report:r,request:q}=first.runs[i];
      await el("allocationProtocol").selectOption(r.protocol.id);
      const a=r.allocation, p=a.placement;
      assert.ok(p.selected>0 && p.data_moves.length && p.ancilla_moves.length);
      assert.equal(r.memory.num_qubits,17);
      assert.ok(r.scheduling.single_fault_ok);
      assert.ok(a.candidates[p.positions[0].best].qubits>17);
      assert.equal(await page.locator("#positionScores tbody tr").count(),p.positions.length);
      assert.equal(await page.locator("#positionScores .allocation-winner").count(),1);
      assert.equal(await page.locator("#allocationCandidates tbody tr").count(),a.candidates.length);
      assert.equal(await page.locator("#allocationCandidates .allocation-winner").count(),1);
      const map=page.locator(".placement-map svg");
      assert.equal(await map.locator("g").count(),q.graph.vertices.length);
      assert.equal(await map.locator("g.data").count(),q.layout.n);
      assert.equal(await map.locator("g.root").count(),q.layout.m);
      assert.equal(await map.locator("g.bridge").count(),0);
      const wire=page.locator(".allocation-diagram svg");
      const row=p.ancilla_moves[0];
      await el("allocationCheck").selectOption(String(row.index));
      assert.equal(await wire.locator("g.root text").textContent(),String(row.to));
      await el("placementMoves").locator("summary").click();
      const buttons=page.locator(".placement-moves button");
      assert.equal(await buttons.count(),p.data_moves.length+p.ancilla_moves.length);
      await buttons.first().click();
      assert.equal(await map.locator("circle").count(),2);
      await capture("allocationView",i?"boris":"basic");
      await el("placementOriginal").click();
      assert.equal(await wire.locator("g.root text").textContent(),String(row.from));
      assert.ok(await map.locator("g.bridge").count()>0);
      await capture("allocationView",i?"boris-input":"basic-input");
      // The download still refers to the winner while viewing the input.
      const witness=await json("allocationExport");
      for (const key of ["h_x","h_z","data_of_qubit","ancilla_of_stab","bridge_of_stab","flags_of_stab"]) {
        assert.deepEqual(witness.layout[key],a.layout[key]);
      }
      const graph=q.graph;
      const key=(x,y)=>x<y?x+":"+y:y+":"+x;
      const hard=new Set(graph.edges.map(([x,y])=>key(x,y)));
      assert.deepEqual(witness.layout.active_couplers,
        a.active_couplers.filter(([x,y])=>!hard.has(key(graph.vertices[x],graph.vertices[y]))));
      if (process.env.CIRCUIT_CLI) {
        const path=join(dir,"selected.json"), device=join(dir,"device.el");
        writeFileSync(path,JSON.stringify(witness));
        writeFileSync(device,[
          ...graph.edges.map(e=>e.join(" ")),
          ...(graph.amo_groups || []).map(g=>g.map(e=>e.join(" ")).join(" | ")),
        ].join("\n")+"\n");
        const rerun=JSON.parse(execFileSync(process.env.CIRCUIT_CLI,["basic",device,path,"--shots","8","--p","0"],
          {maxBuffer:32*1024*1024,timeout:30000}));
        for (const {report} of rerun.runs) {
          assert.equal(report.memory.sample.pass,8);
          assert.equal(report.readouts_per_round.bridge_sites,a.candidates[a.chosen].bridge_sites);
          assert.equal(report.readouts_per_round.flag_sites,a.candidates[a.chosen].flag_sites);
        }
      }
      await el("placementSelected").click();
      assert.equal(await wire.locator("g.root text").textContent(),String(row.to));
      assert.equal(await map.locator("circle").count(),2);
      assert.ok(await el("memoryPanel").evaluate(x=>x.scrollWidth<=x.clientWidth+1));
    }
    await el("memoryPlacementLimit").fill("9");
    assert.ok(await el("memoryResults").isHidden());
    await fail(/1 to 8/);
    await el("memoryPlacementLimit").fill("1");
    await el("memoryMaxQubits").fill("16");
    await fail(/at least 17|budget|qubit/i);
    await el("memoryMaxQubits").fill("");
    await el("memoryShots").fill("90000000");
    await el("memoryRun").click();
    await el("memoryStop").click();
    assert.match(await el("memoryStatus").innerText(),/Stopped/);
    await el("memoryShots").fill("256");
    await el("memoryMaxQubits").fill("17");
    await el("memoryMaxBridges").selectOption("0");
    await el("memoryFlagSites").fill("0");
    await el("memoryAllocationLimit").fill("1");
    await el("memoryScheduling").selectOption("repeat");
    await el("memoryRun").click();
    await ready();
    const direct=await compare("repeat",1,1);
    for (const {report:r} of direct.runs) {
      assert.equal(r.allocation.placement.positions[0].best,null);
      assert.equal(r.allocation.placement.selected,1);
      assert.equal(r.readouts_per_round.flag_sites,0);
      assert.equal(r.readouts_per_round.bridge_sites,0);
    }
    await el("memoryRelocate").uncheck();
    assert.ok(await el("memoryAllocate").isChecked());
    assert.ok(await el("memoryPlacementLimit").isDisabled());
    assert.ok(await el("placementBudget").isHidden());
    await el("memoryMaxQubits").fill("");
    await el("memoryMaxBridges").selectOption("2");
    await el("memoryRun").click();
    await ready();
    const fixed=await compare("repeat",0,1);
    assert.deepEqual(first.runs[0].request.layout,fixed.runs[0].request.layout);
    await el("memoryScheduling").selectOption("fixed");
    assert.ok(await el("allocationLimits").isHidden());
    await el("memoryRelocate").check();
    assert.equal(await el("memoryScheduling").inputValue(),"joint");
    assert.ok(await el("memoryAllocate").isChecked());
    await el("memoryAllocate").uncheck();
    assert.ok(!await el("memoryRelocate").isChecked());
    assert.ok(await el("memoryPlacementLimit").isDisabled());
    for (const reuse of [false,true]) {
      const grid=new URL(site);
      grid.searchParams.set("example","placement");
      grid.searchParams.set("graph","grid-5x5");
      if (reuse) grid.searchParams.set("reuse","1");
      await page.goto(grid.href);
      await ready();
      assert.equal(await el("presetSelect").inputValue(),"grid-5x5");
      assert.equal(await el("distinct").isChecked(),!reuse);
      const data=await compare("joint",2,4);
      await el("allocationDetails").locator("summary").first().click();
      assert.equal(await page.locator(".placement-map g").count(),25);
      const p=data.runs[0].report.allocation.placement;
      assert.equal(await page.locator("#placementMoves").count(),p.selected ? 1 : 0);
      if (!reuse) {
        assert.equal(p.selected,0);
        assert.match(await el("allocationView").innerText(),/stayed in place/);
      }
      console.log("grid-5x5",reuse?"reuse":"distinct","moved",p.data_moves.length,p.ancilla_moves.length);
      await capture("allocationView",reuse ? "grid-shared" : "grid");
    }
    // Public-only examples exercise a shared flag and an adaptive circuit.
    if (await el("autoKMin").count()) {
      for (const name of ["shared","bridge-933"]) {
        const example = new URL(site);
        example.searchParams.set("example", name);
        await page.goto(example.href);
        if (name==="shared") await el("runStatus").getByText(/shared flags/).waitFor();
        else await el("log").getByText(/example ready/).waitFor();
        await el("runBtn").click();
        await el("memoryJump").waitFor();
        await el("memoryPanel").locator("summary").first().click();
        assert.ok(!await el("memoryRelocate").isChecked());
        if (name==="bridge-933") {
          assert.ok(await el("memoryRelocate").isDisabled());
          assert.match(await el("allocationHint").innerText(),/Adaptive/);
          continue;
        }
        await el("memoryRelocate").check();
        await el("memoryShots").fill("256");
        await el("memoryFlagSites").fill("1");
        await el("memoryMaxQubits").fill("11");
        await el("memoryRun").click();
        await ready();
        const shared=await compare("joint",2,4);
        const boris=shared.runs[2].report;
        assert.equal(boris.readouts_per_round.flag_sites,1);
        assert.equal(boris.readouts_per_round.flag_bits.length,6);
        assert.ok(boris.verified);
        await el("allocationDetails").locator("summary").first().click();
        await el("allocationProtocol").selectOption("boris-ft");
        assert.match(await el("allocationView").innerText(),/Shares a flag/);
        assert.equal(await page.locator(".placement-map g.flag").count(),1);
      }
    }
    assert.deepEqual(errors,[]);
    console.log("Joint placement, maps, exports, caps, cancellation, repeating, fixed and switches OK");
  } catch (error) {
    console.error(errors, (await page.locator("body").innerText()).slice(-1800));
    console.error(await page.evaluate(()=>window.progress?.slice(-8)));
    throw error;
  } finally {
    await browser.close();
    rmSync(dir,{recursive:true,force:true});
  }
}
test().catch(err=>{console.error(err);process.exitCode=1;});

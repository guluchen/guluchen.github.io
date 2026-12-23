// Playwright resource allocation test for the public site and docs/demo. Set BROWSER=webkit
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
  const dir = mkdtempSync(join(tmpdir(), "resource-replay-"));
  const page = await browser.newPage(phone ?
    { viewport:{width:390,height:844}, isMobile:true, hasTouch:true } :
    { viewport:{width:1366,height:960} });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => {
    if (r.status() >= 400 && /\.(wasm|js|css|el|pcm|json)(\?|$)/.test(r.url())) errors.push(r.url());
  });
  page.setDefaultTimeout(150000);
  const el = id => page.locator("#"+id);
  const capture = async name => {
    if (process.env.CAPTURE_TEST) await el("memoryPanel").screenshot({path: process.env.CAPTURE_TEST+"-"+name+".png"});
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
  const readExperiment = async (strategy, limit) => {
    const data = await json("memoryExport");
    assert.equal(data.runs.length,4,JSON.stringify(data.unavailable));
    for (const [i,{report:r,request:q}] of data.runs.entries()) {
      assert.equal(r.memory.basis, i%2 ? "Z" : "X");
      const a = r.allocation;
      assert.deepEqual(a,data.runs[i^1].report.allocation);
      assert.deepEqual(r.scheduling,data.runs[i^1].report.scheduling);
      assert.equal(r.scheduling.strategy,strategy);
      assert.equal(a.limits.limit,limit);
      assert.ok(a.candidates.length > 0 && a.candidates.length <= limit);
      for (const key of ["h_x","h_z","data_of_qubit","ancilla_of_stab"]) assert.deepEqual(a.layout[key],q.layout[key]);
      const c = a.candidates[a.chosen];
      assert.ok(c.qubits <= a.limits.max_qubits);
      assert.equal(c.qubits,r.wires.length);
      assert.equal(c.bridge_bits,r.readouts_per_round.bridge_bits.length);
      assert.equal(c.flag_bits,r.readouts_per_round.flag_bits.length);
      assert.equal(c.single_fault_ok,r.scheduling.single_fault_ok);
      if (i>=2) assert.ok(r.mapping.ok);
      if (strategy === "repeat") {
        assert.equal(a.limits.max_flag_sites,0);
        assert.equal(c.flag_sites,0);
        assert.equal(c.flag_bits,0);
      }
    }
    if (process.env.CIRCUIT_CLI) {
      const path = join(dir,"memory.json");
      writeFileSync(path,JSON.stringify(data));
      const cli=JSON.parse(execFileSync(process.env.CIRCUIT_CLI,["memory","--request",path],
        {maxBuffer:32*1024*1024,timeout:180000}));
      assert.deepEqual(cli.runs,data.runs);
    }
    return data;
  };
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
    url.searchParams.set("example","resources");
    const start = Date.now();
    await page.goto(url.href);
    await ready();
    assert.ok(await el("memoryAllocate").isChecked());
    assert.equal(await el("memoryScheduling").inputValue(),"joint");
    assert.match(await el("memoryRows").innerText(),/Allocations rated/);
    assert.ok(await page.evaluate(()=>window.progress.some(t=>t.includes("Allocations rated"))));
    const first = await readExperiment("joint",4);
    console.log(phone?"phone":"desktop",Date.now()-start,"ms",first.runs.map(({report:r})=>[
      r.allocation.candidates.length,r.wires.length,r.readouts_per_round.flag_sites,r.memory.sample.logical]));
    await el("allocationDetails").locator("summary").click();
    for (const i of [0,2]) {
      const {report:r}=first.runs[i];
      await el("allocationProtocol").selectOption(r.protocol.id);
      const a=r.allocation;
      assert.ok(a.candidates.length>1);
      assert.equal(await page.locator("#allocationCandidates tbody tr").count(),a.candidates.length);
      assert.equal(await page.locator("#allocationCandidates .allocation-winner").count(),1);
      const witness=await json("allocationExport");
      for (const key of ["h_x","h_z","data_of_qubit","ancilla_of_stab","bridge_of_stab","flags_of_stab"]) {
        assert.deepEqual(witness.layout[key],a.layout[key]);
      }
      const graph=first.runs[i].request.graph;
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
      const wire = page.locator(".allocation-diagram svg");
      for (const [j,root] of a.layout.ancilla_of_stab.entries()) {
        await el("allocationCheck").selectOption(String(j));
        assert.equal(await wire.locator("g.root text").textContent(),String(witness.vertex_ids[root]));
        const row=a.layout.bridge_of_stab?.[j];
        assert.equal(await wire.locator("g.bridge").count(),row?.edges.length || 0);
        assert.equal(await wire.locator("g.flag").count(),a.layout.flags_of_stab[j].length);
        const count=a.layout.data_of_qubit.filter(v=>a.layout.h_x[j][v] || a.layout.h_z[j][v]).length;
        assert.equal(await wire.locator("g.data").count(),count);
        assert.equal(await wire.locator("path").count(),count+(row?.edges.length||0)+a.layout.flags_of_stab[j].length);
      }
      await el("allocationCheck").selectOption("0");
      assert.ok(await el("memoryPanel").evaluate(x=>x.scrollWidth<=x.clientWidth+1));
      await capture(i?"boris":"basic");
    }
    await el("memoryMaxQubits").fill("1");
    assert.ok(await el("memoryResults").isHidden());
    await el("memoryRun").click();
    await page.waitForFunction(()=> !document.getElementById("memoryRun").disabled &&
      document.getElementById("memoryStatus").classList.contains("warning"));
    assert.match(await el("memoryStatus").innerText(),/budget|qubit|allocation|site/i);
    assert.ok(await el("memoryResults").isHidden());
    await el("memoryMaxQubits").fill("");
    await el("memoryShots").fill("90000000");
    await el("memoryRun").click();
    await el("memoryStop").click();
    assert.match(await el("memoryStatus").innerText(),/Stopped/);
    await el("memoryShots").fill("256");
    await el("memoryFlagSites").fill("0");
    await el("memoryAllocationLimit").fill("1");
    await el("memoryScheduling").selectOption("repeat");
    await el("memoryRun").click();
    await ready();
    await readExperiment("repeat",1);
    await el("memoryScheduling").selectOption("fixed");
    assert.ok(await el("allocationLimits").isHidden());
    assert.ok(await el("allocationDetails").isHidden());
    assert.ok(!await el("memoryAllocate").isChecked());
    await el("memoryAllocate").check();
    assert.equal(await el("memoryScheduling").inputValue(),"joint");
    assert.ok(await el("allocationLimits").isVisible());
    // The public app has additional shared-flag and adaptive examples.
    if (await el("autoKMin").count()) {
      for (const name of ["shared","bridge-933"]) {
        const example=new URL(site);
        example.searchParams.set("example",name);
        await page.goto(example.href);
        if (name==="shared") await el("runStatus").getByText(/shared flags/).waitFor();
        else await el("log").getByText(/example ready/).waitFor();
        await el("runBtn").click();
        await el("memoryJump").waitFor();
        await el("memoryPanel").locator("summary").first().click();
        assert.ok(!await el("memoryAllocate").isChecked());
        if (name==="bridge-933") {
          assert.ok(await el("memoryAllocate").isDisabled());
          assert.match(await el("allocationHint").innerText(),/Adaptive/);
          continue;
        }
        await el("memoryAllocate").check();
        await el("memoryShots").fill("256");
        await el("memoryFlagSites").fill("1");
        await el("memoryMaxQubits").fill("11");
        await el("memoryRun").click();
        await ready();
        const shared=await readExperiment("joint",4);
        const boris=shared.runs[2].report;
        assert.equal(boris.readouts_per_round.flag_sites,1);
        assert.equal(boris.readouts_per_round.flag_bits.length,6);
        assert.ok(boris.verified);
        await el("allocationDetails").locator("summary").click();
        await el("allocationProtocol").selectOption("boris-ft");
        assert.match(await el("allocationView").innerText(),/Shares a flag/);
        assert.equal(await page.locator(".allocation-diagram g.flag").count(),1);
        await capture("shared");
        await el("memoryMaxQubits").fill("10");
        await el("memoryRun").click();
        await ready();
        const tight = (await readExperiment("joint",4)).runs[2].report;
        assert.equal(tight.readouts_per_round.flag_sites,0);
        assert.equal(tight.flag_source,"hardware-d-ext");
        assert.ok(!tight.verified);
        assert.match(await el("memoryStatus").innerText(),/FT target|single-fault/);
        console.log("Shared flag and constrained d_ext fallback OK");
      }
    }
    assert.deepEqual(errors,[]);
    console.log("Allocation, replay, cap failure, stop, repeat, switch OK");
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

// Playwright smoke test for the public site and docs/demo. Set BROWSER=webkit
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
  const dir = mkdtempSync(join(tmpdir(), "joint-replay-"));
  const page = await browser.newPage(phone ?
    { viewport:{width:390,height:844}, isMobile:true, hasTouch:true } :
    { viewport:{width:1366,height:960} });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => {
    if (r.status() >= 400 && /\.(wasm|js|css|el|pcm|json)(\?|$)/.test(r.url())) errors.push(r.url());
  });
  page.setDefaultTimeout(45000);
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
  const run = async mode => {
    await el("memoryScheduling").selectOption(mode);
    assert.ok(await el("memoryResults").isHidden());
    await el("memoryRun").click();
    await ready();
  };
  const replay = async (mode, routed) => {
    await page.evaluate(() => { window.jointBlob = null; });
    await el("memoryExport").click();
    await page.waitForFunction(() => !!window.jointBlob);
    const data = JSON.parse(await page.evaluate(() => window.jointBlob.text()));
    assert.equal(data.runs.length, 4, JSON.stringify(data.unavailable));
    for (const [i,{report,request}] of data.runs.entries()) {
      const s = report.scheduling;
      assert.equal(request.memory.scheduling, mode);
      assert.equal(s.strategy, mode);
      assert.equal(s.rounds.length, 3);
      assert.deepEqual(s, data.runs[i^1].report.scheduling);
      assert.equal(report.memory.basis, i%2 ? "Z" : "X");
      const shots = report.memory.sample;
      assert.equal(shots.pass+shots.logical,shots.shots);
      assert.equal(shots.undecided,0);
      assert.equal(report.decoder.kind,"detector-history");
      if (mode === "repeat") assert.equal(s.selected, "repeat");
      if (routed) assert.ok(report.readouts_per_round.bridge_bits.length);
      if (i>=2) { assert.ok(report.mapping.ok); assert.equal(s.pinned_intervals,true); }
    }
    if (process.env.CIRCUIT_CLI) {
      const path = join(dir,"memory.json");
      writeFileSync(path,JSON.stringify(data));
      const cli=JSON.parse(execFileSync(process.env.CIRCUIT_CLI,["memory","--request",path],
        {maxBuffer:24*1024*1024,timeout:90000}));
      assert.deepEqual(cli.runs,data.runs);
    }
    return data;
  };
  try {
    await page.addInitScript(() => {
      const create=URL.createObjectURL;
      URL.createObjectURL = blob => {
        if (blob.type === "application/json") window.jointBlob=blob;
        return create.call(URL,blob);
      };
    });
    for (const routed of [false,true]) {
      const url = new URL(site);
      url.searchParams.set("example",routed?"joint-bridge":"joint");
      if (!routed) url.searchParams.set("graph","grid-5x5");
      const start = Date.now();
      await page.goto(url.href);
      await ready();
      assert.equal(await el("memoryScheduling").inputValue(),"joint");
      const first = await replay("joint",routed);
      assert.match(await el("memoryRows").innerText(),/Round order/);
      await el("memoryScheduleDetails").locator("summary").click();
      for (const id of ["basic-syndrome-extraction","boris-ft"]) {
        await el("scheduleProtocol").selectOption(id);
        const report = first.runs.find(r=>r.report.protocol.id===id).report;
        for (const j of [1,2,0]) {
          await page.locator(".schedule-rounds button").nth(j).click();
          assert.equal(await page.locator(".schedule-ticks li").count(),report.layers_per_round[j]);
          assert.equal(await page.locator(".schedule-gate").count(),report.scheduling.rounds[j].gates.length);
          if (routed) assert.ok(await page.locator(".schedule-gate.bridge").count());
        }
      }
      assert.ok(await el("memoryPanel").evaluate(x=>x.scrollWidth<=x.clientWidth+1));
      await capture(routed?"bridge":"direct");
      console.log(routed?"routed":"direct",phone?"phone":"desktop",Date.now()-start,"ms",
        first.runs.map(({report:r})=>[r.scheduling.chosen.ids,r.memory.sample.logical]));
      if (routed) continue;
      // An aborted calculation must not repopulate the results of a new run.
      await el("memoryShots").fill("90000000");
      await el("memoryRun").click();
      await el("memoryStop").click();
      assert.match(await el("memoryStatus").innerText(),/Stopped/);
      await el("memoryShots").fill("256");
      await run("repeat");
      const repeated = await replay("repeat",false);
      assert.deepEqual(repeated.runs[0].report.scheduling.chosen,first.runs[0].report.scheduling.best_repeat);
      await run("fixed");
      assert.ok(await el("memoryScheduleDetails").isHidden());
      assert.doesNotMatch(await el("memoryRows").innerText(),/Round order/);
      await run("joint");
      const again=await replay("joint",false);
      assert.equal(again.runs[0].report.memory.sample.shots,256);
      assert.deepEqual(again.runs[0].report.scheduling,first.runs[0].report.scheduling);
    }
    // Direct Boris inspector shortcut, shared interval flags, and an
    // adaptive bridge profile go through different parts of the live app.
    const example = async name => {
      const url=new URL(site);
      url.searchParams.set("example",name);
      await page.goto(url.href);
    };
    await example("boris");
    await el("borisOpen").click();
    await page.locator("#borisDecoder summary").filter({ hasText:"Memory experiment" }).click();
    await el("borisJointLink").click();
    assert.equal(await el("memoryScheduling").inputValue(),"joint");
    await el("memoryRun").click();
    await ready();
    const direct=await replay("joint",false);
    assert.equal(direct.runs[2].report.readouts_per_round.flag_bits.length,2);
    for (const name of ["shared","bridge-933"]) {
      await example(name);
      if (name==="shared") await el("runStatus").getByText(/shared flags/).waitFor();
      else await el("log").getByText(/example ready/).waitFor();
      await el("runBtn").click();
      await el("memoryJump").waitFor();
      await el("memoryPanel").locator("summary").first().click();
      await el("memoryShots").fill("512");
      await run("joint");
      if (name==="shared") {
        const data=await replay("joint",false);
        const usage=data.runs[2].report.readouts_per_round;
        assert.equal(usage.flag_sites,1);
        assert.equal(usage.flag_bits.length,6);
      } else {
        assert.match(await el("memoryDescription").innerText(),/primary circuit/);
        assert.match(await el("memoryStatus").innerText(),/single-fault failures/);
        assert.match(await el("memoryRows").innerText(),/Bridge bits\/round\s+7/);
        assert.equal(await el("memoryHead").locator("th").count(),2);
        await el("memoryScheduleDetails").locator("summary").click();
        assert.match(await el("memoryScheduleView").innerText(), /S\d+·S\d+/);
      }
      console.log(name,"schedule path passed");
    }
    assert.deepEqual(errors,[]);
  } catch (error) {
    console.error(errors, (await page.locator("body").innerText()).slice(-1800));
    throw error;
  } finally {
    await browser.close();
    rmSync(dir,{recursive:true,force:true});
  }
}
test().catch(err=>{console.error(err);process.exitCode=1;});

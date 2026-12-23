// Browser coverage for operation-specific noise, including an actual H-gate schedule.
// Usage: node scripts/test-easyqecc-noise-browser.cjs http://127.0.0.1:8000/EasyQECC/
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const { writeFileSync } = require("node:fs");
const url = new URL(process.argv[2] || "http://127.0.0.1:8000/EasyQECC/");
const phone = process.env.BROWSER === "webkit";
const tag = phone ? "phone" : "desktop";
const defaults = {single_qubit:1e-5,two_qubit:1e-3,idle:1e-3,reset:1e-3,measurement:1e-3};
const tuned = {single_qubit:0.000013,two_qubit:0.0011,idle:0.00021,reset:0.00039,measurement:0.00044};
const suffix = {single_qubit:"P1",two_qubit:"P2",idle:"PIdle",reset:"PReset",measurement:"PMeasure"};

async function test() {
  const browser = await (phone ? webkit : chromium).launch();
  try {
    const page = await browser.newPage(phone
      ? {viewport:{width:390,height:844},isMobile:true,hasTouch:true}
      : {viewport:{width:1366,height:910}});
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(() => {
      const create = URL.createObjectURL;
      URL.createObjectURL = blob => {
        if (["application/json", "text/plain"].includes(blob.type)) window.captured = blob;
        return create.call(URL, blob);
      };
    });
    const el = id => page.locator("#" + id);
    const download = async id => {
      await page.evaluate(() => { window.captured = null; });
      await el(id).click();
      await page.waitForFunction(() => !!window.captured);
      return page.evaluate(() => window.captured.text());
    };
    const visit = async name => {
      url.searchParams.set("example", name);
      await page.goto(url.href);
    };
    const edit = async (prefix, rates) => {
      for (const [key, value] of Object.entries(rates)) {
        await el(prefix + suffix[key]).fill(String(value));
      }
    };
    const inspect = async prefix => {
      assert.equal(await el(prefix + "Uniform").isChecked(), false);
      for (const [key, rate] of Object.entries(defaults)) {
        const field = el(prefix + suffix[key]);
        assert.ok(await field.isVisible(), key);
        assert.equal(Number(await field.inputValue()), rate);
      }
      assert.ok(await el(prefix + "NoiseControls").evaluate(n => n.scrollWidth <= n.clientWidth + 1));
      assert.ok(await page.evaluate(() => {
        const ids = Array.from(document.querySelectorAll("[id]"), el => el.id);
        return new Set(ids).size === ids.length;
      }), "unique field IDs");
    };
    const results = async () => {
      await page.waitForFunction(() => !document.getElementById("memoryRun").disabled);
      assert.ok(await el("memoryResults").isVisible(),await el("memoryStatus").innerText());
      return JSON.parse(await download("memoryExport"));
    };
    const rerun = async () => {
      assert.ok(!await el("memoryResults").isVisible());
      await el("memoryRun").click();
      return results();
    };
    const compare = async (name, total) => {
      const experiment = await rerun();
      assert.equal(experiment.runs.length,total);
      for (const {report,request} of experiment.runs) {
        const m = report.memory;
        assert.deepEqual(m.noise,tuned);
        assert.deepEqual(request.memory.noise,tuned);
        assert.equal(m.sample.undecided,0);
        assert.ok(m.stim.includes("DEPOLARIZE2(0.0011)"));
        assert.ok(m.stim.includes("DEPOLARIZE1(0.00021)"));
        assert.ok(m.stim.includes("_ERROR(0.00039)"));
        assert.ok(m.stim.includes("_ERROR(0.00044)"));
        assert.equal(m.stim.includes("DEPOLARIZE1(0.000013)"), name === "bridge");
      }
      if (process.env.CAPTURE_TEST) writeFileSync(`tuned-${tag}-${name}.json`,JSON.stringify(experiment));
    };
    await visit("bridge-933");
    await el("log").getByText(/example ready/).waitFor();
    await el("runBtn").click();
    await el("memoryJump").waitFor();
    await el("memoryJump").click();
    const original = await results();
    assert.equal(original.runs.length,2);
    await inspect("memory");
    assert.equal(await el("memoryNoiseHint").isVisible(),false);
    for (const {report} of original.runs) {
      const m = report.memory;
      assert.deepEqual(m.noise,defaults);
      assert.deepEqual(m.noise_locations,{single_qubit:42,two_qubit:153,idle:1281,reset:51,measurement:51});
      assert.equal(m.stim.match(/^DEPOLARIZE1\(0\.00001\)/gm).length,42);
    }
    await page.locator("#memoryDetails summary").click();
    assert.match(await el("memorySites").innerText(),/1Q gates\s+42/);
    assert.match(await el("memorySites").innerText(),/2Q gates\s+153/);
    if (process.env.CAPTURE_TEST) await el("memoryPanel").screenshot({path:"split-"+tag+".png"});
    for (const [id, bad] of [["memoryP1",""],["memoryP2","1.1"],["memoryPIdle","-1"]]) {
      await el(id).fill(bad);
      await el("memoryRun").click();
      await el("memoryStatus").getByText(/probability/).waitFor();
      assert.equal(await el("memoryResults").isVisible(),false);
      await el(id).fill("0");
    }
    await edit("memory",tuned);
    await compare("bridge",2);
    await el("memoryShots").fill("10000000");
    await el("memoryRun").click();
    await el("memoryStop").waitFor();
    await el("memoryP2").fill("0");
    assert.ok(await el("memoryRun").isEnabled());
    assert.ok(!await el("memoryStop").isVisible());
    await el("memoryShots").fill("128");
    await edit("memory",Object.fromEntries(Object.keys(defaults).map(k=>[k,0])));
    assert.ok((await rerun()).runs.every(r=>r.report.memory.sample.pass===128));
    await el("memoryUniform").check();
    assert.equal(await el("memoryP1").isVisible(), false);
    await el("memoryP").fill("0.002");
    assert.ok((await rerun()).runs.every(r=>r.report.memory.p===0.002));
    await el("memoryUniform").uncheck();
    assert.equal(await el("memoryP1").inputValue(),"0");
    if (phone) {
      await page.setViewportSize({width:320,height:700});
      assert.ok(await el("memoryPanel").evaluate(n => n.scrollWidth <= n.clientWidth + 1));
      await page.setViewportSize({width:390,height:844});
    }
    await visit("ler");
    await el("memoryResults").waitFor();
    await inspect("memory");
    assert.ok(await el("memoryNoiseHint").isVisible());
    await edit("memory",tuned);
    await compare("direct",4);
    await visit("boris");
    await el("borisOpen").click();
    await page.locator("#borisDecoder details summary").last().click();
    await inspect("boris");
    assert.ok(await el("borisNoiseHint").isVisible());
    await edit("boris",tuned);
    const stim = await download("borisStim");
    assert.ok(stim.includes("DEPOLARIZE2(0.0011)"));
    assert.ok(stim.includes("DEPOLARIZE1(0.00021)"));
    assert.ok(!stim.includes("DEPOLARIZE1(0.000013)"));
    assert.ok(stim.includes("_ERROR(0.00039)"));
    assert.ok(stim.includes("_ERROR(0.00044)"));
    await el("borisRun").click();
    await el("borisOutcomes").waitFor();
    await el("borisP1").fill("2");
    assert.equal(await el("borisOutcomes").isVisible(),false);
    await el("borisRun").click();
    await el("borisStimStatus").getByText(/probability/).waitFor();
    assert.deepEqual(errors,[]);
    console.log("Passed", tag, "default and custom rates, bridge H gates, idle, Boris, rerun, cancellation and export");
  } finally {
    await browser.close();
  }
}
test().catch(e => {console.error(e); process.exitCode = 1;});

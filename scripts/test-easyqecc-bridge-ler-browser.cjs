// Run against the live UI with Playwright. BROWSER=webkit uses a phone viewport.
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const fs = require("node:fs");

const url = new URL(process.argv[2] || "http://127.0.0.1:8000/EasyQECC/");
url.searchParams.set("example", "bridge-933");
const phone = process.env.BROWSER === "webkit";
const tag = phone ? "phone" : "desktop";
const graph = "0 5\n1 5\n2 6\n3 7\n4 7\n5 6\n6 7\n8 6\n9 6";

async function test() {
  const browser = await (phone ? webkit : chromium).launch();
  try {
    const page = await browser.newPage(phone
      ? { viewport:{width:390,height:844}, isMobile:true, hasTouch:true }
      : { viewport:{width:1366,height:900} });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(() => {
      const create = URL.createObjectURL;
      URL.createObjectURL = b => {
        if (["application/json","text/plain"].includes(b.type)) window.saved = b;
        return create.call(URL,b);
      };
    });
    const el = id => page.locator("#"+id);
    const pick = (id,value) => el(id).selectOption(value);
    const fill = async (id,value) => { await el(id).fill(String(value)); await el(id).blur(); };
    const read = async selector => {
      await page.evaluate(() => { window.saved = null; });
      await page.locator(selector).click();
      await page.waitForFunction(() => !!window.saved);
      return page.evaluate(() => window.saved.text());
    };
    const save = async label => {
      if (process.env.CAPTURE_TEST) await page.screenshot({path:tag+"-"+label+".png"});
    };
    const ready = () => page.waitForFunction(() => !document.querySelector("#runBtn").disabled);
    const widths = async () => assert.ok(await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth+1 &&
      ["resultActions","memoryPanel","bridgeUsage"].every(id => {
        const node = document.getElementById(id);
        return node.scrollWidth <= node.clientWidth+1;
      })));
    async function trial(label, phi) {
      await fill("fpa",phi);
      await el("runBtn").click();
      await ready();
      assert.ok(await el("memoryJump").isVisible(),await el("log").innerText());
      assert.equal(await el("memoryJump").innerText(),"Run LER");
      assert.equal(await el("memoryStale").isVisible(),false);
      assert.equal(await el("lerExample").isVisible(),false);
      assert.equal(await el("memoryResults").isVisible(),false);
      assert.ok((await el("bridgeUsage").innerText()).includes("φ = "+phi));
      await page.evaluate(()=>scrollTo(0,0));
      await save(label+"-placement");
      await el("memoryJump").click();
      await page.waitForFunction(() => !document.getElementById("memoryRun").disabled);
      const status = await el("memoryStatus").innerText();
      assert.ok(await el("memoryResults").isVisible(),status);
      assert.match(status,/Basic LER complete/);
      assert.ok(!await el("memoryStatus").evaluate(e=>e.classList.contains("warning")));
      assert.equal(await el("memoryJump").innerText(),"View LER");
      assert.ok(await el("useBridge").isChecked());
      assert.equal(await el("fpa").inputValue(),String(phi));
      await widths();
      await save(label+"-ler");
      const memoryText = await read("#memoryExport");
      const bridge = JSON.parse(await read("#bridgeDownload"));
      const placement = await read("[data-placement-file=json]");
      const {params,layout} = JSON.parse(placement);
      assert.equal(params.flags_per_ancilla,phi);
      assert.ok(layout.flags_of_stab.every(row => row.length === phi));
      const {runs} = JSON.parse(memoryText);
      assert.deepEqual(runs.map(row => row.report.memory.basis), ["X","Z"]);
      const m = runs[0].request.circuit.checks.length;
      const summary = bridge.readouts_per_round;
      assert.equal(summary.flag_sites,new Set(layout.flags_of_stab.flat()).size);
      assert.deepEqual(summary.flags_per_check, Array(m).fill(phi));
      assert.equal(summary.flag_bits.length,m*phi);
      assert.equal(await el("bridgeCounts").innerText(),
        "φ = "+phi+" · Per round "+m*phi+" flag bits + "+summary.bridge_bits.length+" bridge bits");
      assert.ok(summary.bridge_bits.length);
      for (const {request,report} of runs) {
        assert.deepEqual(summary,report.readouts_per_round);
        const count = request.circuit.flagCount;
        assert.deepEqual([...summary.bridge_bits,...summary.flag_bits].sort((a,b)=>a-b),
          Array.from({length:count},(_,i)=>i));
        assert.equal(report.memory.flag_det.length,3);
        assert.ok(report.memory.flag_det.every(r=>new Set(r).size===count));
        assert.equal(report.memory.sample.undecided,0);
        assert.equal(report.memory.sample.shots,10000);
        assert.equal(report.memory.rounds,3);
        assert.equal(report.memory.sample.final,"decode");
      }
      const stats = await el("memoryRows").locator("tr").evaluateAll(rows =>
        Object.fromEntries(rows.map(r => [...r.cells].map(c=>c.textContent))));
      assert.equal(+stats["Extra flags/check (φ)"],phi);
      assert.equal(+stats["Extra flag sites"],summary.flag_sites);
      assert.equal(+stats["Extra flag bits/round"],m*phi);
      assert.equal(+stats["Bridge sites"],summary.bridge_sites);
      assert.equal(+stats["Bridge bits/round"],summary.bridge_bits.length);
      assert.ok(await el("memoryPanel").evaluate(p=>p.open));
      if (process.env.CAPTURE_TEST) {
        const prefix = tag+"-"+label;
        fs.writeFileSync(prefix+".el",await read("[data-placement-file=el]"));
        fs.writeFileSync(prefix+".json",placement);
        fs.writeFileSync(prefix+".memory.json",memoryText);
      }
      console.log(label,"φ",phi,"extra",m*phi,"bridge",summary.bridge_bits.length,
        "X",stats["X LER"],"Z",stats["Z LER"]);
      return summary;
    }

    await page.goto(url.href);
    await el("log").getByText(/example ready/).waitFor();
    await fill("timeout",15);
    const base = await trial("tri0",0);
    assert.equal(base.bridge_bits.length,7);
    await pick("bridgeLimit","1");
    await trial("tri-cap1",0);
    await pick("bridgeLimit","2");
    await fill("fpa",1);
    assert.equal(await el("memoryJump").innerText(),"Last run LER");
    await el("memoryJump").click();
    assert.ok(await el("memoryStale").isVisible());
    assert.equal(await el("memoryStop").isVisible(),false);
    await trial("tri1",1);
    await pick("placeCode","9-3-3");
    await trial("manual",1);
    await pick("presetSelect","iqm-aphrodite-54");
    await pick("placeCode","examples/matrices/surface-9-1-3.pcm");
    await el("css").check();
    await el("distinct").check();
    const surface = await trial("surface",1);
    assert.equal(surface.flag_sites,8);
    url.searchParams.set("example","bridge-flags");
    await page.goto(url.href);
    await el("runStatus").getByText(/10 sites/).waitFor();
    assert.equal(await el("fpa").inputValue(),"1");
    assert.equal(await el("runMode").inputValue(),"fixed");
    assert.equal(await el("nFixed").inputValue(),"5");
    assert.equal(await el("kFixed").inputValue(),"1");
    assert.equal(await el("css").isChecked(),false);
    assert.equal(await el("distinct").isChecked(),false);
    assert.ok((await el("customEl").inputValue()).endsWith(graph));
    await fill("timeout",15);
    for (const phi of [0,1,2]) await trial("fixed"+phi,phi);
    await fill("fpa",3);
    await el("runBtn").click();
    await ready();
    assert.match(await el("log").innerText(),/No compatible layout/);
    assert.match(await el("runStatus").innerText(),/LER needs a placement/);
    assert.equal(await el("memoryJump").isVisible(),false);
    assert.equal(await el("memoryPanel").isVisible(),false);
    assert.equal(await el("bridgeCounts").isVisible(),false);
    await pick("runMode","search-min-n");
    await trial("search",1);
    await el("memoryUniform").check();
    await fill("memoryP",0);
    await el("memoryRun").click();
    await page.waitForFunction(() => !document.getElementById("memoryRun").disabled);
    const noiseless = JSON.parse(await read("#memoryExport"));
    assert.equal(noiseless.runs.length,2);
    assert.ok(noiseless.runs.every(r=>r.report.memory.sample.pass===10000));
    assert.deepEqual(errors,[]);
    console.log("Bridge flags and LER passed on "+tag);
  } finally { await browser.close(); }
}
test().catch(e => { console.error(e); process.exitCode = 1; });

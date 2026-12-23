// Requires Playwright. Pass a running EasyQECC URL and optionally BROWSER=webkit.
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const link = new URL(process.argv[2] || "http://127.0.0.1:8000/EasyQECC/");
const local = link.hostname === "127.0.0.1";
const mobile = process.env.BROWSER === "webkit";
const basic = "basic-syndrome-extraction";
const boris = "boris-ft";

async function test() {
  const browser = await (mobile ? webkit : chromium).launch();
  try {
    const page = await browser.newPage(mobile
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1366, height: 910 } });
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", r => {
      if (r.status() >= 400 && new URL(r.url()).pathname.startsWith("/EasyQECC/")) errors.push(r.url());
    });
    await page.addInitScript(() => {
      const create = URL.createObjectURL;
      URL.createObjectURL = blob => {
        if (["application/json", "text/plain"].includes(blob.type)) window.exported = blob;
        return create.call(URL, blob);
      };
    });
    const el = id => page.locator("#" + id);
    const pick = (id, value) => el(id).selectOption(value);
    const check = async id => assert.ok(await el(id).isVisible(), id);
    const download = async id => {
      await page.evaluate(() => { window.exported = null; });
      await el(id).click();
      await page.waitForFunction(() => !!window.exported);
      return page.evaluate(() => window.exported.text());
    };
    const ready = () => el("borisMapping").getByText(/Mapped to|Parallel schedule unavailable/).waitFor();
    link.searchParams.set("example", "boris");
    await page.goto(link.href);
    await ready();
    assert.equal(await el("ftProtocol").inputValue(), boris);
    assert.match(await el("borisMapping").innerText(), /19 qubits.*2 interval flags/);
    assert.equal(await el("decoderPanel").isVisible(), false);
    assert.equal(await el("bridgeSummary").isVisible(), false);
    assert.match(await el("borisInterval").innerText(), /FZ1.*3, 7/);
    const report = JSON.parse(await download("borisDownload"));
    assert.ok(report.verified && report.mapping.ok);
    assert.equal(report.protocol.id, boris);
    assert.deepEqual(report.request.orders, report.orders);
    assert.deepEqual(report.request.graph.vertices, report.vertex_ids);
    assert.equal(report.request.layout.n, report.n);
    assert.deepEqual(report.flags, { X: [], Z: [[0,3,7],[3,3,7]] });
    assert.equal(report.sectors.Z.verification.pairs.pairs, 1711);
    const ids = report.mapping.physical_ids;
    const graph = await page.evaluate(async () => (await fetch("graphs/grid-5x5-diag.json")).json());
    for (const block of Object.values(report.circuit)) {
      for (const layer of block.layers) {
        const busy = new Set();
        for (const [a,b] of layer) {
          assert.ok(!busy.has(ids[a]) && !busy.has(ids[b]));
          busy.add(ids[a]); busy.add(ids[b]);
          assert.ok(graph.edges.some(e => e.includes(ids[a]) && e.includes(ids[b])));
        }
      }
    }
    await el("circuitNext").click();
    await el("circuitPrevious").click();
    await el("borisOpen").click();
    await check("borisRounds");
    await el("borisDecode").click();
    await el("borisResult").getByText(/Frame update/).waitFor();
    assert.match(await el("borisResult").innerText(), /Z2 Z4 Z5/);
    await el("borisRounds").fill("0 10");
    await el("borisDecode").click();
    await el("borisResult").getByText(/needs 4 bits/).waitFor();
    await pick("borisSector","X");
    assert.equal(await el("borisResult").innerText(), "");
    await el("borisRounds").fill("0000\n0000");
    await el("borisFinal").fill("1000");
    await el("borisDecode").click();
    await el("borisResult").getByText(/X1.*decode/).waitFor();
    await page.locator("#borisDecoder details summary").last().click();
    assert.equal(await el("borisFinalMode").inputValue(), "decode");
    assert.match(await el("borisFinalHint").innerText(), /final data measurement/);
    const stim = await download("borisStim");
    assert.match(stim, /^R 0 1 2 3 4 5 6 7 8/);
    assert.match(stim, /DEPOLARIZE2\(0.001\)/);
    assert.match(stim, /OBSERVABLE_INCLUDE\(0\)/);
    const sample = async () => {
      await el("borisRun").click();
      await el("borisOutcomes").waitFor();
      const values = await el("borisCounts").locator("td").allTextContents();
      return values.map(s => Number(s.replaceAll(",","")));
    };
    const closed = await sample();
    assert.equal(closed.length, 3);
    assert.equal(closed[0] + closed[1], 10000);
    assert.equal(closed[2], 0);
    assert.equal(await el("borisUndecided").isVisible(), false);
    assert.match(await el("borisStimStatus").innerText(), /Data readout .* LER/);
    await pick("borisFinalMode", "check");
    assert.equal(await el("borisOutcomes").isVisible(), false);
    assert.match(await el("borisFinalHint").innerText(), /remain undecided/);
    const noisy = await sample();
    assert.equal(noisy.length, 4);
    assert.equal(noisy.reduce((sum,x) => sum+x,0), 10000);
    assert.ok(noisy[2] > 0);
    await check("borisUndecided");
    assert.equal(await download("borisStim"), stim);
    await el("borisUniform").check();
    await el("borisNoise").fill("0");
    await el("borisShots").fill("100");
    await el("borisRun").click();
    await el("borisOutcomes").waitFor();
    assert.deepEqual(await el("borisCounts").locator("td").allTextContents(),["100","0","0","0"]);
    await pick("borisFinalMode", "decode");
    assert.deepEqual(await sample(), [100,0,0]);
    await el("borisSample").click();
    assert.equal(await el("borisOutcomes").isVisible(),false);
    await el("borisShots").fill("10000000");
    await el("borisRun").click();
    await el("borisStop").click();
    assert.equal(await el("borisStimStatus").innerText(),"Stopped.");
    assert.ok(await el("borisRun").isEnabled());
    await el("borisEdit").click();
    await el("borisOrders").fill('{"X":[],"Z":[]}');
    await el("borisApply").click();
    assert.match(await el("borisOrderError").innerText(), /4 X rows/);
    const orders = structuredClone(report.orders);
    orders.Z[0] = [0,3,1,4];
    orders.Z[3] = [4,7,5,8];
    await el("borisOrders").fill(JSON.stringify(orders));
    await el("borisApply").click();
    await el("borisMapping").getByText(/17 qubits.*0 interval/).waitFor();
    assert.equal(await el("borisInterval").isVisible(),false);
    assert.equal(await el("borisRounds").isVisible(),false);
    const changed = JSON.parse(await download("borisDownload"));
    assert.deepEqual(changed.orders, orders);
    assert.equal(changed.sectors.Z.d_ext,3);
    await pick("ftProtocol", basic);
    await check("decoderPanel");
    await pick("ftProtocol", boris);
    await el("borisMapping").getByText(/17 qubits.*0 interval/).waitFor();
    assert.deepEqual(JSON.parse(await download("borisDownload")).request.orders, orders);
    await el("borisEdit").click();
    await el("borisReset").click();
    await el("borisMapping").getByText(/19 qubits/).waitFor();
    await pick("ftProtocol", basic);
    await check("decoderPanel");
    assert.equal(await el("borisPanel").isVisible(),false);
    assert.equal(await el("borisDecoder").isVisible(),false);
    assert.equal(await el("circuitCheck").inputValue(),"0");
    if (local) {
      // A slow worker on the same placement must not reinstall an old decoder.
      const pattern = "**/boris-worker.js?*";
      let release;
      const hold = new Promise(resolve => { release = resolve; });
      await page.route(pattern, async route => { await hold; await route.continue().catch(() => {}); });
      const start = page.waitForRequest(pattern);
      await pick("ftProtocol",boris);
      await start;
      await check("ftBuildStatus");
      await pick("ftProtocol",basic);
      release();
      await page.unroute(pattern);
      await check("decoderPanel");
      assert.equal(await el("borisPanel").isVisible(),false);
    }
    await pick("ftProtocol",boris);
    await ready();
    await pick("presetSelect","grid-5x5");
    await el("runBtn").click();
    await page.waitForFunction(() => !document.querySelector("#runBtn").disabled);
    await pick("ftProtocol",boris);
    await el("borisMapping").getByText(/Best d_ext .*3\/3/).waitFor();
    await check("circuitDiagram");
    await check("ftProtocol");
    const recovered = JSON.parse(await download("borisDownload"));
    assert.equal(recovered.mapping.ok,true);
    assert.ok(recovered.verified);
    assert.deepEqual(recovered.flags,{X:[], Z:[]});
    assert.deepEqual(recovered.request.orders,recovered.fallback.requested_orders);
    assert.notDeepEqual(recovered.request.orders,recovered.orders);
    await pick("ftProtocol",basic);
    await check("circuitDiagram");
    await pick("presetSelect","grid-5x5-diag");
    await pick("runMode","place");
    await pick("placeCode","examples/matrices/surface-9-1-3.pcm");
    await el("distinct").check();
    await el("css").check();
    await el("fpa").fill("1");
    await el("runBtn").click();
    await page.waitForFunction(() => !document.querySelector("#runBtn").disabled);
    await check("ftProtocol");
    assert.equal(await el("ftProtocol").inputValue(),basic);
    await pick("ftProtocol",boris);
    await ready();
    assert.match(await el("borisMapping").innerText(),/Mapped to 19/);
    await check("borisInterval");
    await pick("ftProtocol",basic);
    await page.locator("#decoderPanel > summary").click();
    await el("decoderRows").locator("tr").first().waitFor();
    await el("borisExample").click();
    await ready();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    assert.deepEqual(errors, []);
    console.log("Boris live placements, flag binding, readouts, exports, order changes and Basic switching passed in " +
      (mobile ? "mobile WebKit" : "Chromium"));
  } finally { await browser.close(); }
}
test().catch(e => { console.error(e); process.exitCode = 1; });

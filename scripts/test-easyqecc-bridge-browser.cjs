// Usage: node scripts/test-easyqecc-bridge-browser.cjs http://127.0.0.1:8000/EasyQECC/
// Set BROWSER=webkit for the mobile viewport. Requires Playwright.
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const url = process.argv[2] || "http://127.0.0.1:8000/EasyQECC/";
const mobile = process.env.BROWSER === "webkit";
const offline = new URL(url).hostname === "127.0.0.1";
const key = (a, b) => [Math.min(a, b), Math.max(a, b)].join(",");
const AUTO = "qecchallenge:auto";
const lines = pairs => pairs.map(e => e.join(" ")).join("\n");

function verifyFile(file, edges) {
  const allowed = new Set(edges.map(([a, b]) => key(a, b)));
  const data = new Set(file.data);
  assert.equal(data.size, file.data.length);
  const ancillas = new Set(file.routes.flatMap(r => [r.readout, ...r.bridges]));
  const flags = file.routes.flatMap(r => r.flags);
  assert.equal(new Set(flags).size, flags.length);
  assert.ok(flags.every(v => !data.has(v) && !ancillas.has(v)));
  assert.ok([...ancillas].every(v => !data.has(v)));
  const routes = file.routes;
  for (const [i, route] of routes.entries()) {
    const support = file.data.filter((_, q) => file.pcm[i][q] !== "I");
    assert.equal(support.length, route.controls.length);
    for (const [j, v] of support.entries()) {
      assert.ok([route.readout, ...route.bridges].includes(route.controls[j]));
      assert.ok(allowed.has(key(v, route.controls[j])));
    }
    for (const [a, b] of route.tree) assert.ok(allowed.has(key(a, b)));
    for (const v of route.flags) assert.ok(allowed.has(key(v, route.readout)));
  }
  for (const gates of [file.primary, ...Object.values(file.adaptive?.probes ?? {}).map(t => t.gates)]) {
    const busy = new Set();
    for (const gate of gates) {
      assert.ok(gate.qubits.every(v => data.has(v) || ancillas.has(v) || flags.includes(v)));
      if (gate.kind === "control") assert.ok(allowed.has(key(...gate.qubits)));
      for (const v of gate.qubits) {
        const when = gate.tick + "," + v;
        assert.ok(!busy.has(when));
        busy.add(when);
      }
    }
  }
}

async function test() {
  const browser = await (mobile ? webkit : chromium).launch();
  const errors = [];
  try {
    const page = await browser.newPage(mobile ? {
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    } : { viewport: { width: 1366, height: 910 } });
    page.setDefaultTimeout(20000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", r => {
      if (r.status() >= 400 && new URL(r.url()).pathname.startsWith("/EasyQECC/") &&
          !r.url().includes("favicon")) errors.push(r.status() + " " + r.url());
    });
    await page.addInitScript(() => {
      const original = URL.createObjectURL;
      URL.createObjectURL = function (blob) {
        if (blob.type === "application/json") window.lastJSON = blob;
        return original.call(this, blob);
      };
    });
    const el = id => page.locator("#" + id);
    const choose = (id, value) => el(id).selectOption(value);
    const change = async (id, value) => {
      await el(id).fill(String(value));
      await el(id).blur();
    };
    const run = async pattern => {
      await el("runBtn").click();
      await page.waitForFunction(() => !document.querySelector("#runBtn").disabled, null, { timeout: 40000 });
      const log = await el("log").innerText();
      assert.match(log, pattern);
      assert.deepEqual(errors, []);
      return log;
    };
    const download = async () => {
      await page.evaluate(() => { window.lastJSON = null; });
      await el("bridgeDownload").click();
      return page.evaluate(async () => JSON.parse(await window.lastJSON.text()));
    };
    const ready = () => page.waitForFunction(() => document.querySelector("#presetSelect option[value=custom]"));
    await page.goto(url);
    await ready();
    assert.equal(await el("useBridge").isChecked(), false);
    assert.equal(await el("bridgeParams").isVisible(), false);
    await choose("runMode", "place");
    await choose("placeCode", AUTO);
    assert.ok(await el("autoKMin").isVisible());
    await el("useBridge").check();
    assert.ok(await el("autoNMax").isVisible());
    assert.equal(await el("bridgeExample").count(),0);
    await choose("presetSelect","trihex-36");
    await change("autoKMin",3);
    await change("autoDMin",3);
    await change("autoNMax",9);
    await choose("autoWeightMax","5");
    await el("css").uncheck();
    await el("distinct").uncheck();
    const graph = await page.evaluate(async () => (await fetch("graphs/trihex-36.json")).json());
    assert.equal(await el("presetSelect").inputValue(), "trihex-36");
    assert.equal(await el("distinct").isChecked(), false);
    assert.equal(await el("css").isChecked(), false);
    await change("timeout", 10);
    const log = await run(/Best placeable PCM · 9-3-3/);
    assert.match(log, /1 eligible/);
    assert.match(log, /3 physical ancillas/);
    assert.match(log, /51 layers/);
    await el("bridgeOpenDecoder").waitFor();
    assert.equal(await el("syndromeTitle").innerText(), "Basic syndrome extraction");
    assert.equal(await el("ftProtocol").isVisible(), false);
    assert.equal(await el("ftProtocol").inputValue(), "basic-syndrome-extraction");
    await el("bridgeJump").click();
    assert.match(await el("bridgeFocus").innerText(), /132/);
    await el("bridgeFocus").click();
    assert.equal(await el("bridgeFocus").innerText(), "Fit placement");
    await el("bridgeFocus").click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await el("circuitNext").click();
    assert.match(await el("circuitStep").innerText(), /Layer 2.*H · v/);
    await choose("circuitCheck", "2");
    assert.match(await el("circuitStep").innerText(), /S2·S4/);
    const file = await download();
    assert.deepEqual(file.protocol, { id: "basic-syndrome-extraction", name: "Basic syndrome extraction" });
    assert.equal(file.adaptive.limit, 2);
    assert.equal(file.primary.length, 93);
    assert.equal(file.adaptive.probes["S2·S5"].flags, 2);
    verifyFile(file, graph.edges);
    await el("bridgeOpenDecoder").click();
    await choose("adaptiveExample", "hook");
    assert.match(await el("adaptiveResult").innerText(), /Y3 .* Y4 .*[\s\S]*IIYYIIIII/);
    await choose("adaptiveExample", "data");
    assert.equal(await el("adaptiveS").inputValue(), "0000101");
    for (const k of ["S6", "S5", "S2·S4"]) {
      assert.equal(await el("circuitPhase").inputValue(), k);
      await el("adaptiveSubmit").click();
    }
    assert.match(await el("adaptiveResult").innerText(), /X9 .*[\s\S]*78 layers/);
    await el("adaptiveUndo").click();
    assert.equal(await el("circuitPhase").inputValue(), "S2·S4");
    await change("adaptiveFrame", "IIIIIIIIX");
    assert.match(await el("adaptiveResult").innerText(), /Frame update · I\nCumulative frame · IIIIIIIIX/);
    await choose("adaptiveExample", "late");
    for (const [label, y, flags] of [["S2·S5", "0", "00"], ["S2", "1", "0"], ["S5", "1", "0"], ["S4", "1", "0"]]) {
      assert.equal(await el("circuitPhase").inputValue(), label);
      await choose("adaptiveY", y);
      await choose("adaptiveFlags", flags);
      await el("adaptiveSubmit").click();
    }
    assert.match(await el("adaptiveResult").innerText(), /Z3/);
    await choose("adaptiveExample", "zero");
    await change("adaptiveF", "1100000");
    assert.match(await el("adaptiveResult").innerText(), /Hold the frame/);
    await change("adaptiveS", "101");
    assert.match(await el("adaptiveResult").innerText(), /seven binary/);
    await page.locator("#decoderPanel summary").click();
    await choose("decoderMode", "circuit");
    assert.match(await el("decoderDescription").innerText(), /Primary checks only/);
    await el("decoderRows").locator("tr").first().waitFor();
    assert.ok((await el("decoderRows").locator("tr").count()) > 0);
    await page.locator("#decoderPanel summary").click();
    await choose("bridgeLimit", "1");
    await run(/Best placeable PCM · 9-3-3/);
    await el("bridgeOpenDecoder").waitFor();
    const one = await download();
    assert.equal(one.adaptive.limit, 1);
    assert.ok(!one.adaptive.probes["S2·S5"]);
    assert.match(await el("adaptiveModel").textContent(), /up to 6 follow-ups/);
    verifyFile(one, graph.edges);
    // A late preset must not replace a new live solve or restore an older profile.
    if (offline) {
      const pattern = "**/graphs/grid-5x5.json?*";
      let release;
      const wait = new Promise(r => { release = r; });
      await page.route(pattern, async route => {
        await wait;
        await route.continue().catch(() => {});
      });
      const started = page.waitForRequest(pattern);
      await choose("presetSelect","grid-5x5");
      await started;
      await choose("presetSelect","trihex-36");
      await run(/Best placeable PCM · 9-3-3/);
      release();
      await page.unroute(pattern);
      await el("bridgeOpenDecoder").waitFor();
      assert.equal(await el("bridgeLimit").inputValue(), "1");
    }
    await page.reload();
    await ready();
    await el("bridgeOpenDecoder").waitFor();
    assert.equal(await el("bridgeLimit").inputValue(), "1");
    assert.equal(await el("autoNMax").inputValue(), "9");
    await el("distinct").check();
    await run(/0 eligible/);
    assert.equal(await el("adaptivePanel").isVisible(), false);
    await el("distinct").uncheck();
    await el("css").check();
    await run(/0 eligible/);
    await el("css").uncheck();
    await choose("placeCode", "9-3-3");
    assert.equal(await el("autoBridgeLimits").isVisible(), false);
    await run(/Placed PCM · 9-3-3/);
    console.log("Trihex-36, both profiles, physical exports, adaptive readouts, filters, preset switching and reload passed.");

    await choose("presetSelect", "custom");
    const custom = pairs => change("customEl", lines(pairs));
    const tanner = file.pcm.flatMap((row, i) => [...row].flatMap((p, q) =>
      p === "I" ? [] : [[q + 1, 100 + i]]));
    await custom(tanner);
    await el("useBridge").uncheck();
    await el("distinct").check();
    await run(/Layout found|Parity checks/);
    assert.equal(await el("bridgeSummary").isVisible(), false);
    await choose("placeCode", AUTO);
    await el("css").check();
    await el("distinct").uncheck();
    const pair = [[10, 20], [10, 11], [10, 12], [20, 21], [20, 22]];
    await custom(pair);
    await change("autoKMin", 2);
    await change("autoDMin", 2);
    await run(/Maximum degree 3/);
    await el("useBridge").check();
    await change("autoNMax", 4);
    await choose("autoWeightMax", "4");
    await run(/Best placeable PCM · 4-2-2/);
    const four = await download();
    assert.deepEqual(four.protocol, file.protocol);
    assert.equal(await el("borisPanel").isVisible(), false);
    assert.equal(four.adaptive, null);
    assert.ok(four.routes.every(r => r.bridges.length === 1));
    verifyFile(four, pair);
    assert.match(await el("bridgeRoute").innerText(), /FT unverified/);
    assert.ok(!await el("adaptivePanel").isVisible());
    await el("distinct").check();
    await run(/No PCM/);
    await el("distinct").uncheck();
    await change("fpa", 1);
    await run(/No connected ancilla group|No PCM/);
    const isolated = [10, 20, 30, 40].flatMap(v => [
      [v, v + 1], [v, 1], [v, 2], [v + 1, 3], [v + 1, 4], [v, v + 2],
    ]);
    await custom(isolated);
    await el("distinct").check();
    await run(/Best placeable PCM · 4-2-2/);
    const flags = await download();
    verifyFile(flags, isolated);
    const groups = flags.routes.flatMap(r => [r.readout, ...r.bridges]);
    assert.equal(new Set(groups).size, groups.length);
    assert.ok(flags.routes.every(r => r.flags.length === 1));
    await el("distinct").uncheck();
    await change("fpa", 0);
    const triplet = [[10, 20], [20, 30], [10, 11], [10, 12], [20, 21], [20, 22], [30, 31], [30, 32]];
    await custom(triplet);
    await change("autoNMax", 6);
    await change("autoKMin", 4);
    await choose("autoWeightMax", "6");
    await run(/No PCM/);
    await choose("bridgeLimit", "2");
    await run(/Best placeable PCM · 6-4-2/);
    const six = await download();
    verifyFile(six, triplet);
    assert.ok(six.routes.every(r => r.bridges.length === 2));
    await change("autoKMin", 2);
    await change("autoNMax", 4);
    await change("customEl", lines(pair.slice(1)) + "\namo 10 20 | 11 22");
    await run(/Best placeable PCM · 4-2-2/);
    const optional = await download();
    assert.deepEqual(optional.active_couplers, [[10, 20]]);
    verifyFile(optional, pair);
    await change("customEl", lines([pair[0], pair[1], pair[3]]) + "\n10 12 | 20 22");
    await run(/No PCM/);
    assert.ok(!await el("bridgeSummary").isVisible());
    assert.ok(!await el("bridgeJump").isVisible());
    console.log("Direct and bridge placement, 2- and 3-member groups, exclusive flags, noncontiguous IDs and AMO passed.");
    const link = new URL(url);
    link.searchParams.set("example", "bridge-933");
    await page.goto(link.href);
    await page.waitForFunction(() => document.querySelector("#log").textContent.includes("example ready"));
    assert.equal(await el("bridgeLimit").inputValue(), "2");
    if (offline) {
      const pattern = "**/pcm/matrices/9-3-3.pcm?*";
      let release;
      const hold = new Promise(resolve => { release = resolve; });
      await page.route(pattern, async route => { await hold; await route.abort().catch(() => {}); });
      await el("runBtn").click();
      await el("log").getByText(/Trying 1\/1/).waitFor();
      assert.ok(await el("presetSelect").isDisabled());
      await el("cancelBtn").click();
      await page.waitForFunction(() => !document.querySelector("#runBtn").disabled);
      release();
      await page.unroute(pattern);
      assert.match(await el("bridgeRunStatus").innerText(), /cancelled/);
    }
    await run(/Best placeable PCM · 9-3-3/);
    await el("bridgeOpenDecoder").waitFor();
    assert.deepEqual(errors, []);
    console.log("Example link and rerun passed in " + (mobile ? "mobile WebKit" : "Chromium") + ".");
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });

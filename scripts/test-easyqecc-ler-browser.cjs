// Usage: node test-easyqecc-ler-browser.cjs http://127.0.0.1:8000/EasyQECC/
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");

async function test() {
  const link = new URL(process.argv[2] || "http://127.0.0.1:8000/EasyQECC/");
  const mobile = process.env.BROWSER === "webkit";
  const browser = await (mobile ? webkit : chromium).launch();
  try {
    const page = await browser.newPage(mobile
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1366, height: 910 } });
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", r => {
      if (r.status() >= 400 && new URL(r.url()).pathname.includes("/EasyQECC/")) errors.push(r.url());
    });
    await page.addInitScript(() => {
      const create = URL.createObjectURL;
      URL.createObjectURL = blob => {
        if (["application/json", "text/plain"].includes(blob.type)) window.exported = blob;
        return create.call(URL, blob);
      };
    });
    const el = id => page.locator("#" + id);
    const download = async button => {
      await page.evaluate(() => { window.exported = null; });
      await button.click();
      await page.waitForFunction(() => !!window.exported);
      return page.evaluate(() => window.exported.text());
    };
    const json = async () => JSON.parse(await download(el("memoryExport")));
    const ready = async () => {
      await page.waitForFunction(() => !document.querySelector("#memoryResults").hidden ||
        document.querySelector("#memoryStatus").classList.contains("warning"));
      assert.ok(await el("memoryResults").isVisible(), await el("memoryStatus").innerText());
    };
    const rows = () => el("memoryRows").locator("td").allTextContents();
    const run = async () => { await el("memoryRun").click(); await ready(); };
    link.searchParams.set("example", "ler");
    await page.goto(link.href);
    await ready();
    assert.equal(await el("ftProtocol").inputValue(), "basic-syndrome-extraction");
    const expected = ["6.420%","1.030%","6.730%","1.280%","17","19","0","2","40","14"];
    assert.deepEqual(await rows(), expected);
    assert.match(await el("memoryNote").innerText(), /2 extra flag sites/);
    assert.ok(await el("memoryPanel").evaluate(n => n.scrollWidth <= n.clientWidth + 1));
    if (process.env.CAPTURE_TEST) await el("memoryPanel").screenshot({path: `memory-${mobile ? "mobile" : "desktop"}.png`});
    const original = await json();
    if (process.env.CAPTURE_TEST) {
      require("node:fs").writeFileSync(mobile ? "mobile.json" : "desktop.json", JSON.stringify(original));
    }
    assert.equal(original.runs.length,4);
    for (const {request, report} of original.runs) {
      assert.equal(request.memory.basis, report.memory.basis);
      assert.equal(report.memory.sample.undecided, 0);
      assert.equal(report.memory.sample.final, "decode");
      assert.equal(report.memory.rounds, 3);
      assert.equal(report.memory.p, 0.001);
      assert.equal(report.memory.idle, true);
      assert.equal(report.memory.sample.shots, 10000);
    }
    await page.locator("#memoryDetails summary").click();
    assert.match(await el("memoryCounts").innerText(), /642 logical.*9,358 pass.*0 rejected/);
    assert.equal(await download(el("memoryCounts").locator("button").first()), original.runs[0].report.memory.stim);
    await el("memoryP").fill("0");
    assert.ok(!await el("memoryResults").isVisible());
    await run();
    assert.deepEqual((await rows()).slice(0,4), Array(4).fill("0.000%"));
    await el("memoryP").fill("1.5");
    await el("memoryRun").click();
    await el("memoryStatus").getByText(/probability/).waitFor();
    await el("memoryP").fill("0.001");
    await el("memoryShots").fill("1.5");
    await el("memoryRun").click();
    await el("memoryStatus").getByText(/whole number/).waitFor();
    await el("memoryShots").fill("10000000");
    await el("memoryRun").click();
    await el("memoryStop").click();
    assert.equal(await el("memoryStatus").innerText(), "Stopped.");
    await el("memoryRun").click();
    await el("ftProtocol").selectOption("boris-ft");
    await el("borisMapping").getByText(/Mapped to 19/).waitFor();
    assert.ok(!await el("memoryResults").isVisible());
    await el("memoryShots").fill("10000");
    await run();
    assert.deepEqual(await rows(), expected);
    await el("borisEdit").click();
    const orders = structuredClone(original.runs.at(-1).report.orders);
    orders.Z[0] = [0,3,1,4];
    orders.Z[3] = [4,7,5,8];
    await el("borisOrders").fill(JSON.stringify(orders));
    await el("borisApply").click();
    await el("borisMapping").getByText(/17 qubits.*0 interval/).waitFor();
    assert.ok(!await el("memoryResults").isVisible());
    await el("ftProtocol").selectOption("basic-syndrome-extraction");
    await run();
    const edited = await json();
    assert.deepEqual(edited.runs.at(-1).report.orders, orders);
    assert.deepEqual(edited.runs[0].report, original.runs[0].report);
    const delayed = "**/cases/grid-5x5-place-surface-9-1-3.json?*";
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    await page.route(delayed, async route => { await hold; await route.continue(); });
    await el("caseSelect").selectOption("grid-5x5-place-surface-9-1-3");
    await el("stageHead").getByText(/Loading saved case/).waitFor();
    assert.ok(!await el("memoryRun").isVisible());
    assert.ok(!await el("memoryResults").isVisible());
    release();
    await el("stageHead").getByText(/case grid-5x5-place-surface-9-1-3$/).waitFor();
    await page.unroute(delayed);
    await run();
    const recovered = await json();
    assert.equal(recovered.runs.length,4);
    const recoveredBoris = recovered.runs[2].report;
    assert.equal(recoveredBoris.mapping.ok,true);
    assert.equal(recoveredBoris.verified,true);
    assert.deepEqual(recoveredBoris.fallback.max_d_ext,{X:3,Z:3});
    assert.ok(!(await el("memoryNote").innerText()).includes("Unmapped"));
    await el("caseSelect").selectOption("grid-6x6-diag-place-surface-9-1-3-fpa1");
    await el("stageHead").getByText(/grid-6x6/).waitFor();
    await run();
    assert.match(await el("memoryStatus").innerText(), /same sector share/);
    assert.equal((await json()).runs.length,2);
    await el("caseSelect").selectOption("grid-5x5-diag-fixed-n5-k1");
    await el("stageHead").getByText(/grid-5x5/).waitFor();
    await run();
    const mixed = await json();
    assert.equal(mixed.runs.length,2);
    assert.equal(mixed.runs[0].report.decoder.kind,"mixed-history");
    link.searchParams.set("case", "grid-5x5-place-surface-9-1-3");
    await page.goto(link.href);
    await ready();
    assert.equal(await el("caseSelect").inputValue(), "grid-5x5-place-surface-9-1-3");
    assert.deepEqual(await rows(), ["6.420%","0.870%","6.730%","0.940%","17","17","0","0","40","12"]);
    assert.match(await el("memoryNote").innerText(), /Best d_ext .*3\/3/);
    if (process.env.CAPTURE_TEST) {
      require("node:fs").writeFileSync(mobile ? "tight-mobile.json" : "tight-desktop.json", JSON.stringify(await json()));
    }
    assert.deepEqual(errors,[]);
    console.log("Basic + Boris memory, seeded replay, exports, stop, order change, max d_ext and Basic-only cases passed.");
  } finally { await browser.close(); }
}
test().catch(error => { console.error(error); process.exitCode = 1; });

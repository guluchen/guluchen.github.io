// Run against the Pages build with Playwright. BROWSER=webkit selects a phone viewport.
// Usage: node scripts/test-easyqecc-flows-browser.cjs http://127.0.0.1:8000/EasyQECC/
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const url = process.argv[2] || "http://127.0.0.1:8000/EasyQECC/";
const phone = process.env.BROWSER === "webkit";
const local = new URL(url).hostname === "127.0.0.1";
const auto = "qecchallenge:auto", surface = "examples/matrices/surface-9-1-3.pcm";
const basic = "basic-syndrome-extraction", boris = "boris-ft";
const lines = edges => edges.map(pair => pair.join(" ")).join("\n");
const sharedSteane = lines([[0,1,2,3], [0,1,4,5], [0,2,4,6]].flatMap((support,i) =>
  [...support,10].map(q => [7+i,q])));

async function test() {
  const browser = await (phone ? webkit : chromium).launch();
  const page = await browser.newPage(phone ? {
    viewport:{width:390,height:844},hasTouch:true,isMobile:true,
  } : {viewport:{width:1366,height:910}});
  const errors = [];
  const el = id => page.locator("#"+id);
  const pick = (id,v) => el(id).selectOption(v);
  const change = async (id,v) => { await el(id).fill(String(v)); await el(id).blur(); };
  const set = (id,v) => el(id).setChecked(v);
  const ready = () => page.waitForFunction(() =>
    document.querySelector("#presetSelect option[value=custom]") && !document.getElementById("runBtn").disabled);
  const idle = () => page.waitForFunction(() => !window.liveWorkers.size);
  const state = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("easyqecc-demo-live-v5")));
  const exportJSON = async id => {
    await page.evaluate(() => { window.blob = null; });
    await el(id).click();
    await page.waitForFunction(() => window.blob);
    return page.evaluate(async () => JSON.parse(await window.blob.text()));
  };
  const fileOf = async kind => {
    await page.evaluate(() => { window.blob = null; });
    await page.locator('[data-placement-file="'+kind+'"]').click();
    await page.waitForFunction(() => window.blob);
    return page.evaluate(async () => window.blob.text());
  };
  const open = async id => {
    if (!await el(id).evaluate(e=>e.open)) await el(id).locator("summary").first().click();
  };
  const fit = async () => assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth + 1), "page overflows horizontally");
  let runs = 0;
  const settled = async pattern => {
    await ready();
    assert.equal(await el("cancelBtn").isEnabled(),false);
    assert.equal(await el("runBadge").isVisible(),false);
    const text = await el("log").innerText();
    assert.match(text,pattern);
    assert.ok(await el("presetSelect").isEnabled() && await el("runMode").isEnabled());
    assert.equal((await state()).jobId,null);
    assert.deepEqual(errors,[]);
    await idle();
    await fit();
    console.log(++runs, (await el("runStatus").textContent()).slice(0,86));
    return (await state()).live.layout;
  };
  const run = async (pattern=/Parity checks/) => {
    await el("runBtn").click();
    return settled(pattern);
  };
  const memory = async (expected, shots=64) => {
    await open("memoryPanel");
    await change("memoryShots",shots);
    await el("memoryUniform").check();
    await change("memoryP",0);
    await el("memoryRun").click();
    await el("memoryResults").waitFor();
    await page.waitForFunction(() => !document.getElementById("memoryRun").disabled);
    await idle();
    const out = await exportJSON("memoryExport");
    assert.equal(out.runs.length,expected,JSON.stringify(out.unavailable));
    for (const {report} of out.runs) {
      assert.equal(report.memory.sample.pass,shots);
      assert.equal(report.memory.rounds,3);
      assert.equal(report.memory.sample.undecided,0);
    }
    await fit();
    return out;
  };
  async function hold(pattern, start, during) {
    let release;
    const wait = new Promise(resolve => {release = resolve;});
    const block = async route => {await wait; await route.continue().catch(()=>{});};
    await page.route(pattern,block);
    try {
      await Promise.all([page.waitForRequest(pattern),start()]);
      await during();
    } finally {
      release();
      await page.unroute(pattern,block);
    }
  }
  try {
    page.setDefaultTimeout(30000);
    page.on("pageerror",error => errors.push(error.message));
    page.on("request", r => {
      if (new URL(r.url()).pathname.includes("/cases/")) errors.push("unexpected saved case fetch");
    });
    await page.addInitScript(() => {
      const Worker = window.Worker, create = URL.createObjectURL;
      const get = window.fetch;
      window.fetch = (...args) => {
        if (window.failAdaptive && String(args[0]).includes("bridge-933.json")) {
          window.failAdaptive = false;
          return Promise.reject(new Error("Test interrupted decoder download"));
        }
        return get(...args);
      };
      window.liveWorkers = new Set();
      window.workersStarted = 0;
      window.Worker = class extends Worker {
        constructor(...args) { super(...args); liveWorkers.add(this); window.workersStarted++; }
        postMessage(input, ...args) {
          if (window.holdBoris && input.layout && input.graph) return;
          super.postMessage(input, ...args);
        }
        terminate() { liveWorkers.delete(this); super.terminate(); }
      };
      URL.createObjectURL = blob => {
        if (["application/json", "text/plain"].includes(blob.type)) window.blob = blob;
        return create.call(URL,blob);
      };
    });
    await page.goto(url);
    await ready();
    assert.equal(await page.locator("#modeStatic,#caseSelect,#saveCase").count(),0);
    assert.equal(await el("useBridge").isChecked(),false);
    await pick("presetSelect","grid-5x5-diag");
    await pick("runMode","place");
    await pick("placeCode",surface);
    await change("timeout",5);
    await run();
    await el("viewCircuit").click();
    assert.ok(await el("nextRun").evaluate(e => {
      const r = e.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    }));
    await el("nextRun").click();
    assert.equal(await page.evaluate(() => document.activeElement.id),"presetSelect");
    assert.equal(await el("presetSelect").inputValue(),"grid-5x5-diag");
    await run();
    await pick("ftProtocol",boris);
    await el("borisPanel").waitFor();
    await pick("ftProtocol",basic);
    await open("decoderPanel");
    await pick("decoderMode","circuit");
    await el("decoderRows").locator("tr").first().waitFor();
    await el("decoderPanel").locator("summary").click();
    await idle();

    // A real shared-flag Steane witness with different readout ancillas.
    await pick("presetSelect","custom");
    await change("customEl",sharedSteane);
    await pick("placeCode","examples/matrices/steane-7-1-3.pcm");
    await set("distinct",false);
    await change("fpa",1);
    const steane = await run(/Reused flags/);
    assert.equal(new Set(steane.ancilla_of_stab).size,3);
    assert.equal(new Set(steane.flags_of_stab.flat()).size,1);
    assert.equal(steane.distinct_ancilla,false);
    await pick("ftProtocol",boris);
    await el("borisMapping").getByText(/6 interval flags on 1 physical site/).waitFor();
    const report = await exportJSON("borisDownload");
    assert.equal(report.verified,true);
    assert.equal(report.circuit.X.batches.length,3);
    assert.equal(report.circuit.Z.batches.length,3);
    const shared = await memory(4);
    for (const r of shared.runs) assert.equal(r.report.memory.num_qubits,11);
    await pick("ftProtocol",basic);
    await set("distinct",true);
    assert.equal(await run(/need .*V|No compatible|too few|does not fit/i),null);
    await set("distinct",false);
    await change("customEl","0 0");
    assert.equal(await run(/loop|invalid|self/i),null);
    await change("customEl",sharedSteane);
    await run(/Reused flags/);

    // All four checks of [[4,2,2]] can share the sole idle flag.
    await pick("placeCode",auto);
    await change("autoKMin",2);
    await change("autoDMin",2);
    await change("customEl",lines([1,2,3,4,5].map(v=>[0,v])));
    const star = await run(/Best placeable PCM · 4-2-2/);
    assert.equal(new Set(star.flags_of_stab.flat()).size,1);
    assert.equal(star.flags_of_stab.length,4);
    assert.equal(star.catalog_distance,2);
    assert.equal(await el("ftProtocol").isVisible(),false);
    assert.match(await el("protocolPath").innerText(),/d = 2/);
    await memory(2);
    await set("distinct",true);
    assert.equal(await run(/No PCM/),null);
    await set("distinct",false);
    await change("customEl",lines([[10,20],[10,11],[10,12],[10,13],[20,21],[20,22]]));
    await set("useBridge",true);
    await change("autoNMax",4);
    await pick("bridgeLimit","1");
    const routed = await run(/Best placeable PCM · 4-2-2/);
    assert.ok(routed.bridge_of_stab.every(row=>row.members.length===2));
    assert.equal(new Set(routed.flags_of_stab.flat()).size,1);
    assert.equal(await el("ftProtocol").isVisible(),false);
    assert.match(await el("protocolPath").innerText(),/bridge gates/);
    const file = await exportJSON("bridgeDownload");
    assert.equal(file.distinct_ancilla,false);
    assert.equal(new Set(file.routes.flatMap(row=>row.flags)).size,1);
    await memory(2);
    assert.equal(await el("bridgeExample").count(),0);
    await pick("presetSelect","trihex-36");
    await change("autoKMin",3);
    await change("autoDMin",3);
    await change("autoNMax",9);
    await pick("autoWeightMax","5");
    await pick("bridgeLimit","2");
    await set("css",false);
    await change("fpa",0);
    if (local) await page.evaluate(()=>{window.failAdaptive=true;});
    const adaptive = await run(/Best placeable PCM · 9-3-3/);
    assert.equal(adaptive.bridge_profile.limit,2);
    if (local) {
      await el("bridgeRetry").waitFor();
      assert.ok(await el("bridgeDownload").isDisabled());
      await el("bridgeRetry").click();
    }
    await el("bridgeOpenDecoder").waitFor();
    assert.equal(await el("bridgeRetry").isVisible(),false);
    await memory(2);
    assert.match(await el("memoryDescription").innerText(),/primary circuit/);

    // Exact and incremental searches all terminate on this path graph.
    await pick("presetSelect","custom");
    await change("customEl","0 1\n1 2\n2 3\n3 4");
    await set("useBridge",false);
    await set("distinct",true);
    await set("css",true);
    for (const [task,mode] of [["fixed","exact"],["search-min-n","cegar"],
          ["search-min-n-k2","strict"],["search","cegar-distqldpc"]]) {
      await pick("runMode",task);
      await pick("distanceMode",mode);
      if(task==="fixed") {
        await change("nFixed",3);
        await change("kFixed",1);
      }
      assert.equal(await run(/No compatible layout/),null);
    }
    await pick("runMode","place");
    await pick("presetSelect","grid-5x5-diag");
    await pick("placeCode",surface);
    await run();

    // Fixed size and both search orders use the same tree constraints.
    await pick("runMode","fixed");
    assert.ok(await el("useBridge").isVisible());
    await set("useBridge",true);
    await el("bridgeSearchExample").click();
    await el("runStatus").getByText(/8 sites/).waitFor();
    assert.equal(await el("distanceMode").inputValue(),"cegar-classic");
    assert.equal(await el("css").isChecked(),false);
    assert.equal(await el("distinct").isChecked(),false);
    assert.equal(await el("autoBridgeLimits").isVisible(),false);
    const chain = await run(/Bridge placement/);
    assert.equal(chain.n,5);
    assert.equal(chain.k,1);
    assert.ok(chain.bridge_of_stab.every(r=>r.members.length === 3 && r.edges.length===2));
    const tree = await exportJSON("bridgeDownload");
    assert.equal(tree.adaptive,null);
    assert.equal(tree.primary.length,56);
    const physical = new Set(["0:5","1:5","2:6","3:7","4:7","5:6","6:7"]);
    for (const g of tree.primary.filter(g=>g.kind === "control")) {
      assert.ok(physical.has([...g.qubits].sort((a,b)=>a-b).join(":")));
    }
    const noiseFree = await memory(2);
    assert.ok(noiseFree.runs.every(r=>r.report.memory.num_qubits===8));
    await pick("bridgeLimit","1");
    await page.reload();
    await ready();
    assert.match(await el("runStatus").innerText(), /Settings changed/);
    assert.equal(await el("bridgeLimit").inputValue(),"1");
    // Unsubmitted edits must not change the last solved case or its graph.
    const solved = JSON.parse(await fileOf("json"));
    assert.equal(solved.params.bridge_qubits,2);
    assert.equal(solved.params.distinct_ancilla,false);
    assert.equal(solved.params.mode,"fixed");
    assert.equal(solved.params.el, undefined);
    assert.deepEqual(solved.layout,chain);
    assert.deepEqual(solved.vertex_ids,[0,1,2,3,4,5,6,7]);
    assert.equal((await fileOf("el")).trim(),(await el("customEl").inputValue()).trim());
    assert.deepEqual((await fileOf("pcm")).trim().split("\n"),tree.pcm);
    assert.equal(await run(/No compatible layout/),null);
    assert.equal(await el("memoryPanel").isVisible(),false);
    await change("customEl",lines([[0,5],[1,5],[2,5],[3,6],[4,6],[5,6]]));
    await set("useBridge",false);
    assert.equal(await run(/No compatible layout/),null);
    await set("useBridge",true);
    for (const task of ["fixed","search-min-n","search"]) {
      await pick("runMode",task);
      const found = await run(/Bridge placement/);
      assert.equal(found.n,5);
      assert.equal(found.k,1);
      assert.ok(found.bridge_of_stab.every(r=>r.members.length === 2 && r.edges.length===1));
    }
    await pick("runMode","search-min-n-k2");
    assert.equal(await run(/No compatible layout/),null);
    await pick("distanceMode","cegar-distqldpc");
    assert.ok(await el("css").isChecked());
    await pick("runMode","place");
    await set("css",false);
    await set("distinct",true);
    await set("useBridge",false);
    await pick("placeCode","examples/matrices/five-qubit.pcm");
    await change("customEl", lines(Array.from({length:9}, (_,i) =>
      Array.from({length:i}, (_,j) => [i,j])).flat()));
    assert.equal((await run()).css,false);
    await pick("presetSelect","grid-5x5-diag");
    await pick("placeCode",surface);
    await set("css",true);
    await change("timeout",5);
    await run();

    // A previous LER job must never reappear on a new placement.
    await open("memoryPanel");
    await change("memoryShots",10000000);
    await el("memoryRun").click();
    await el("memoryStop").waitFor();
    await pick("placeCode","9-3-3");
    await run(/not CSS/i);
    assert.equal(await el("memoryPanel").isVisible(),false);
    await pick("placeCode",surface);
    await run();
    await pick("presetSelect","grid-6x6-diag");
    await change("fpa",1);
    await set("distinct",false);
    const flagged = await run();
    assert.ok(flagged.flags_of_stab.every(f=>f.length===1));
    await pick("ftProtocol",boris);
    await el("borisPanel").waitFor();
    await el("nextRun").click();
    assert.equal(await el("presetSelect").inputValue(),"grid-6x6-diag");
    assert.equal(await el("placeCode").inputValue(),surface);
    await pick("presetSelect","grid-5x5-diag");
    await change("fpa",0);
    await set("distinct",true);
    await run();

    // Intentionally interrupted jobs. Keep the online smoke test read-only.
    const native = (await el("modeHint").textContent()).includes("local demo server");
    if (local) {
      const graph = native ? "**/api/graphs/grid-5x5-diag" : "**/graphs/grid-5x5-diag.json?*";
      await hold(graph, () => el("runBtn").click(), async () => {
        assert.ok(await el("cancelBtn").isEnabled());
        await el("cancelBtn").click();
        await settled(/cancelled/);
      });
      await run();
      const staleGraph = native ? "**/api/graphs/grid-6x6-diag" : "**/graphs/grid-6x6-diag.json?*";
      await hold(staleGraph, () => pick("presetSelect","grid-6x6-diag"), async () => {
        await pick("presetSelect","grid-5x5-diag");
        await el("stageHead").getByText(/25 qubits/).waitFor();
      });
      await run();
      assert.equal((await state()).live.graph.n_vertices,25);
      await hold("**/boris-worker.js?*", () => pick("ftProtocol",boris), async () => {
        await el("stopProtocol").click();
        assert.equal(await el("ftProtocol").inputValue(),basic);
        await idle();
      });
      await hold("**/decoder-worker.js?*", () => open("decoderPanel"), async () => {
        await el("decoderPanel").locator("summary").click();
        await idle();
      });
      await open("decoderPanel");
      await el("decoderRows").locator("tr").first().waitFor();
      await el("decoderPanel").locator("summary").click();
      // Simulate one stalled protocol while Basic returns real samples.
      await page.evaluate(()=>{window.holdBoris=true;});
      await open("memoryPanel");
      await change("memoryShots",128);
      await el("memoryRun").click();
      await el("memoryStatus").getByText(/Basic finished.*Boris/).waitFor();
      await el("memoryStop").click();
      await idle();
      const partial = await exportJSON("memoryExport");
      assert.equal(partial.runs.length,2);
      assert.ok(partial.runs.every(r=>r.report.protocol.id===basic));
      assert.match(partial.unavailable[boris],/Stopped/);
      await page.evaluate(()=>{window.holdBoris=false;});
      await memory(4);
      if (!native) {
        const worker = "**/worker.js?*";
        await page.route(worker,route => route.abort(),{times:1});
        assert.equal(await run(/load|failed|network|error/i),null);
        await run();
        await hold(worker, () => el("runBtn").click(), async () => {
          assert.ok(await el("useBridge").isDisabled());
          assert.ok(await el("runMode").isDisabled());
          await el("cancelBadgeBtn").click();
          await settled(/cancelled/);
        });
        await run();
        // An interrupted decision is unknown. It must release the form for another run.
        await page.route(worker, route => route.fulfill({contentType:"text/javascript",
          body:"self.onmessage=e=>postMessage(e.data.type==='init'?{type:'ready'}:{type:'event',event:{type:'error',message:'solver interrupted'}});"}),{times:1});
        assert.equal(await run(/solver interrupted.*still unknown/i),null);
        await run();
        // A worker can load normally and stop responding during encoding.
        await page.route(worker,route => route.fulfill({contentType:"text/javascript",
          body:"self.onmessage=e=>{if(e.data.type==='init')postMessage({type:'ready'})};"}),{times:1});
        assert.equal(await run(/exceeded the time limit.*unknown/i),null);
        await run();
      } else {
        const poll = "**/api/jobs/*/events?*";
        // Cancel before the server has returned an ID and submit again immediately.
        await hold("**/api/solve", () => el("runBtn").click(),async ()=>{
          await el("cancelBtn").click();
          await settled(/cancelled/);
          await el("runBtn").click();
          await el("runStatus").getByText(/Finishing previous/).waitFor();
        });
        await settled(/Parity checks/);
        await page.route(poll,route=>route.abort(),{times:1});
        await run();
        await hold(poll, () => el("runBtn").click(),async ()=>{
          await el("cancelBtn").click();
          await settled(/cancelled/);
        });
        await run();
      }
    }
    const seen = await page.evaluate(()=>window.workersStarted);
    console.log("Workers created and released",seen);
    // Reloading must discard browser job IDs that cannot be resumed.
    await page.evaluate(()=>{
      const key="easyqecc-demo-live-v5", saved=JSON.parse(sessionStorage.getItem(key));
      saved.jobId="wasm";
      sessionStorage.setItem(key,JSON.stringify(saved));
    });
    await page.reload();
    await ready();
    assert.ok(!await el("runBadge").isVisible());
    assert.match(await el("runStatus").textContent(), /Reload ended/);
    await run();
    // Links in the workflow open editable, unexecuted Live examples.
    for (const name of ["shared","auto","search","bridge-search"]) {
      const dest = new URL(url);
      dest.searchParams.set("example", name);
      await page.goto(dest.href);
      await el("runStatus").getByText(/Press Run/).waitFor();
      await ready();
      assert.equal((await state()).live.layout,null);
      if (name === "shared") {
        const example = await run(/Reused flags/);
        assert.equal(new Set(example.ancilla_of_stab).size,3);
        assert.equal(new Set(example.flags_of_stab.flat()).size,1);
        await pick("ftProtocol",boris);
        await el("borisMapping").getByText(/6 interval flags on 1 physical site/).waitFor();
        await memory(4);
      } else if (name === "bridge-search") {
        assert.equal(await el("runMode").inputValue(), "fixed");
        assert.equal(await el("bridgeLimit").inputValue(), "2");
        assert.equal(await el("useBridge").isChecked(), true);
        assert.ok((await run()).bridge_of_stab.every(r=>r.members.length === 3));
        await page.reload();
        await ready();
        assert.equal((await state()).live.layout.n,5);
        assert.equal(await el("bridgeLimit").inputValue(), "2");
        await memory(2);
      } else if (name === "auto") {
        assert.equal(await el("placeCode").inputValue(), auto);
        assert.equal(await el("autoDMin").inputValue(),"3");
      } else {
        assert.equal(await el("runMode").inputValue(),"search-min-n");
      }
      await fit();
    }
    await idle();
    assert.deepEqual(errors,[]);
    console.log("Passed",runs,"sequential placements. Active workers",await page.evaluate(()=>liveWorkers.size));
  } catch (error) {
    console.error(await page.evaluate(() => ({
      status:document.getElementById("runStatus")?.textContent,log:document.getElementById("log")?.textContent.slice(0,240),
      memory:document.getElementById("memoryStatus")?.textContent,
      active:window.liveWorkers?.size, width:[document.documentElement.scrollWidth,innerWidth],
    })).catch(()=>{}),errors);
    throw error;
  } finally {
    await browser.close();
  }
}
test().catch(error=>{console.error(error);process.exitCode=1;});

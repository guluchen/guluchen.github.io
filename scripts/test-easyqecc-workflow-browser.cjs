// Usage: node scripts/test-easyqecc-workflow-browser.cjs http://127.0.0.1:8000/EasyQECC/
// Set BROWSER=webkit for the phone layout. The guide is also a standalone file.
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const { chromium, webkit } = require("playwright");

const base = new URL(process.argv[2] || "http://127.0.0.1:8000/EasyQECC/");
const mobile = process.env.BROWSER === "webkit";
const offline = pathToFileURL(resolve(__dirname, "../EasyQECC/workflow.html"));
const guide = new URL("workflow.html", base);
guide.search = base.search;

async function test() {
  const browser = await (mobile ? webkit : chromium).launch();
  const size = mobile ? { width: 390, height: 844 } : { width: 1366, height: 910 };
  try {
    const page = await browser.newPage({ viewport: size, hasTouch: mobile, isMobile: mobile });
    const errors = [];
    const locate = selector => page.locator(selector);
    page.setDefaultTimeout(12000);
    page.on("pageerror", e => errors.push(e.message));
    const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const fits = async () => {
      await frame();
      assert.deepEqual(await page.evaluate(() => {
        const bad = [];
        if (document.documentElement.scrollWidth > innerWidth+1) bad.push("page width");
        for (const el of document.querySelectorAll(".step, #detail, .legend, #sheet, .modes, header > div")) {
          if (el.clientWidth && el.scrollWidth > el.clientWidth + 2) bad.push(el.dataset.id || el.className || el.id);
        }
        const steps = [...document.querySelectorAll(".step")];
        for (const el of document.querySelectorAll(".wires [data-edge]")) {
          const {left, top} = el.ownerSVGElement.getBoundingClientRect();
          for (let i=0;i<=el.getTotalLength();i+=3) {
            const p = el.getPointAtLength(i);
            for (const step of steps) {
              const b = step.getBoundingClientRect();
              if (p.x+left>b.left+1.5 && p.x+left<b.right-1.5 &&
                  p.y+top>b.top+1.5 && p.y+top<b.bottom-1.5) {
                bad.push(el.dataset.edge+" crosses "+step.dataset.id);
                break;
              }
            }
          }
        }
        return Array.from(new Set(bad));
      }),[]);
    };
    await page.goto(guide.href);
    await locate('[data-id="live"]').waitFor();
    assert.equal(await locate(".step").count(),19);
    assert.equal(await locate(".wires [data-edge]").count(),29);
    for (const edge of ["example-live","search-direct","search-bridge","rules-distance","distance-run"]) {
      assert.equal(await locate('[data-edge="'+edge+'"]').count(),1);
    }
    assert.equal(await locate("#printDetails article").count(),19);
    assert.equal(await locate("#printDetails section").count(),3);
    const ids = await locate(".step").evaluateAll(items => items.map(i=>i.dataset.id));
    const examples = new Set();
    for (const lang of ["zh-Hant","en"]) {
      assert.equal(await locate("html").getAttribute("lang"),lang);
      for (const id of ids) {
        await locate('[data-id="'+id+'"]').click();
        await locate("#detail").waitFor();
        if (mobile) assert.ok(await locate("#sheet").isVisible());
        assert.ok((await locate("#title").textContent()).length>2);
        assert.equal(await locate("#instructions li").count(),3);
        assert.equal(await locate('[aria-pressed="true"].step').getAttribute("data-id"),id);
        assert.ok((await locate("#note").textContent()).length>10);
        const target = new URL(await locate("#launch").getAttribute("href"));
        assert.ok(target.href.startsWith(new URL("./",base).href));
        examples.add(target.searchParams.get("example") || target.pathname.split("/").at(-2));
        assert.ok((await locate(".next button").count())>0);
        assert.ok(await locate("#detail").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
        if (id === "memory") {
          for (const name of ["joint","resources","placement"]) {
            const link = locate("#"+name+"Launch");
            assert.ok(await link.isVisible());
            assert.equal(new URL(await link.getAttribute("href")).searchParams.get("example"), name === "joint" ? "joint-bridge" : name);
          }
          assert.match(await locate("#instructions").innerText(),/Optimize data & syndrome positions/);
        }
        if (id === "example") {
          await locate("#commands summary").click();
          const text = await locate("#commands pre").innerText();
          assert.match(text,/--bridge-qubits 2/);
          assert.match(text,/easyqecc-circuit basic/);
          const graph = decodeURIComponent((await locate("#chain").getAttribute("href")).split(",")[1]);
          assert.equal(graph.trim().split("\n").filter(l=>/^\d/.test(l)).length,7);
          await fits();
        }
        if (mobile) await locate("#close").click();
      }
      for (const w of mobile ? [320,350,390,414,700] : [971,1024,1151,1366,1600]) {
        await page.setViewportSize({width:w,height:size.height});
        await fits();
      }
      await page.setViewportSize(size);
      await locate("#language").click();
    }
    for (const key of ["bridge-search","bridge-flags","auto","bridge-933","boris","shared","search","ler","pcm"]) assert.ok(examples.has(key),key);
    for (const key of ["all","auto","search","bridge","shared","boris","ler","again"]) {
      await locate('[data-path="'+key+'"]').click();
      assert.equal(await locate('[data-path][aria-pressed="true"]').getAttribute("data-path"),key);
      if (key!=="all") assert.ok((await locate(".edge.emphasis").count())>0);
    }
    await locate('[data-path="bridge"]').click();
    const saved = page.url();
    await page.reload();
    await locate('[data-id="bridge"][aria-pressed="true"]').waitFor();
    assert.equal(page.url(),saved);
    await locate(mobile?"#quick":'[data-id="bridge"]').click();
    await locate('[data-goal="rules"]').click();
    assert.equal(await locate('[aria-pressed="true"].step').getAttribute("data-id"),"rules");
    assert.match(await locate("#launch").getAttribute("href"),/example=shared/);
    if (mobile) await page.keyboard.press("Escape");
    await locate("#sheet").waitFor({state:"hidden"});
    if (!mobile) {
      await page.emulateMedia({media:"print"});
      await fits();
      assert.ok(await locate("#printDetails").isVisible());
      const pdf = await page.pdf({preferCSSPageSize:true});
      assert.match(pdf.toString("latin1"),/\/Count 4\b/);
      await page.emulateMedia({media:"screen"});
    }
    await page.goto(offline.href);
    await locate('[data-id="memory"]').click();
    assert.equal(await locate("#launch").getAttribute("href"),"https://guluchen.github.io/EasyQECC/?example=ler");
    assert.equal(await locate("#jointLaunch").getAttribute("href"),"https://guluchen.github.io/EasyQECC/?example=joint-bridge");
    assert.ok(await locate("#jointLaunch").isVisible());
    assert.deepEqual(errors,[]);
    console.log("19 steps, 8 routes, both languages, connector positions, linked examples, reload and offline passed in",mobile?"mobile WebKit":"Chromium");
  } finally {
    await browser.close();
  }
}

test().catch(error=>{ console.error(error); process.exitCode=1; });

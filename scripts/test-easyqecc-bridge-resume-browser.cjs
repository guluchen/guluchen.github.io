// Run with Playwright and a Studio URL. Observe the real worker without
// changing its inputs, outputs, timing or SAT implementation.
const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict");

async function main() {
  const phone = process.env.BROWSER === "webkit";
  const browser = await (phone ? webkit : chromium).launch();
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: phone, hasTouch: phone, reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {
    window.jobs = [];
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        const job = { attempts: 0 };
        this.addEventListener("message", ({ data: { event } }) => {
          if (event?.type === "attempt") {
            if (!job.attempts++) window.jobs.push(job);
          }
          if (event?.type === "done") {
            job.matrix = event.params?.matrix;
            job.sat = event.params?.bridge_sat;
          }
        });
      }
    };
  });
  const idle = () => page.waitForFunction(() =>
    document.querySelector('#main[aria-busy="false"] #network .node'), null, { timeout: 45000 });
  const click = async selector => { await page.click(selector); await idle(); };
  const site = new URL(process.argv[2]);
  site.searchParams.set("graph", "grid-6x6");
  try {
    await page.goto(site.href);
    await idle();
    await click("input[name=task][value=place]+span");
    await click("input[name=method][value=bridge]+span");
    await page.selectOption("#bridges", "2");
    await page.fill("#maxSharedAncilla", "0");
    await page.fill("#time", "25");
    await click("#run");
    const first = await page.evaluate(() => window.jobs.at(-1));
    assert.equal(first.matrix, "9-1-3-c");
    assert(first.sat.resumed > 0 && first.sat.peak > 0);
    console.log("PASS real 6x6 Bridge retry", JSON.stringify(first));

    await page.selectOption("#graph", "grid-20x20");
    await idle();
    await page.click("#run");
    await page.waitForFunction(() => window.jobs.length >= 2 && window.jobs.at(-1).attempts >= 2);
    await click("#cancel");
    await page.fill("#maxSharedAncilla", "4");
    await page.selectOption("#bridges", "2");
    await click("#moreSettings summary");
    await page.fill("#autoNMax", "8");
    await click("#run");
    const jobs = await page.evaluate(() => window.jobs);
    assert.equal(jobs.length, 3);
    assert.equal(jobs[1].matrix, undefined);
    assert.equal(jobs[2].matrix, "8-3-3");
    assert.equal(jobs[2].sat.resumed, 0);
    assert(await page.locator("#next").isVisible());
    assert.deepEqual(errors, []);
    console.log("PASS cancel and fresh 20x20 Bridge run", JSON.stringify(jobs[2]));
  } catch (e) {
    console.error(await page.locator("#notice").textContent(), errors, await page.evaluate(() => window.jobs));
    throw e;
  } finally {
    await browser.close();
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });

#!/usr/bin/env node
// B3 dynamic resolution (client/src/perf.ts, post.ts baseDpr): under slow frames the renderer pixel ratio steps down to
// the 0.75 floor (never below), with headroom it steps back up, `?nodyn` keeps it fixed, phones start at ≤ 1.25.
// Uses the QA hook window.__gtDyn (force = fake frame ms). Usage: node scripts/qa/dynres.cjs [baseUrl=http://127.0.0.1:4880]
const { chromium } = require("playwright");
const base = process.argv[2] || "http://127.0.0.1:4880";
const results = {}; const ok = (k, v, d = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (d ? `  (${d})` : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const open = async (q, ctxOpts = {}) => {
    const ctx = await b.newContext({ viewport: { width: 1100, height: 720 }, ...ctxOpts });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 200)));
    await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&nostat" + q, { timeout: 120000 });
    await p.evaluate(() => { localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); });
    await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
    if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
    await p.waitForFunction(() => window.__gt && window.__gtDyn, null, { timeout: 240000 });
    return { p, ctx };
  };
  const dyn = (p) => p.evaluate(() => { const d = window.__gtDyn; return { on: d.on, base: d.base, dpr: d.dpr, scale: d.scale, changes: d.changes, cw: document.querySelector("canvas").width }; });

  // 1) desktop, low tier, DPR 2: base 1.5. Software GL is slow by itself; force 80 ms frames to be sure.
  { const { p, ctx } = await open("", { deviceScaleFactor: 2 });
    const d0 = await dyn(p); ok("base = 1.5 (low tier, DPR 2)", d0.base === 1.5, JSON.stringify(d0));
    await p.evaluate(() => (window.__gtDyn.force = 80));
    const t0 = Date.now(); let d; const seen = [];
    while (Date.now() - t0 < 60000) { await sleep(1000); d = await dyn(p); if (seen[seen.length - 1] !== d.dpr) seen.push(d.dpr); if (d.dpr <= 0.75) break; }
    ok("slow frames step down to the floor", d.dpr === 0.75, `path ${seen.join(" → ")} in ${((Date.now() - t0) / 1000).toFixed(0)} s, canvas ${d.cw}px`);
    await sleep(5000); d = await dyn(p); ok("never below 0.75", d.dpr === 0.75, `${d.dpr}`);
    await p.evaluate(() => (window.__gtDyn.force = 10));
    const t1 = Date.now(); let d1 = d;
    while (Date.now() - t1 < 45000) { await sleep(1000); d1 = await dyn(p); if (d1.dpr > 0.75) break; }
    ok("headroom raises one step, slowly (≥ 20 s)", d1.dpr > 0.75 && Date.now() - t1 >= 19000, `${d1.dpr} after ${((Date.now() - t1) / 1000).toFixed(0)} s`);
    await sleep(5000); const d2 = await dyn(p); ok("no immediate second raise", d2.dpr === d1.dpr, `${d2.dpr}`);
    await ctx.close(); }

  // 2) ?nodyn: fixed
  { const { p, ctx } = await open("&nodyn", { deviceScaleFactor: 2 });
    await p.evaluate(() => (window.__gtDyn.force = 80));
    await sleep(8000); const d = await dyn(p);
    ok("?nodyn keeps the ratio fixed", !d.on && d.dpr === 1.5 && d.changes === 0, JSON.stringify(d));
    await ctx.close(); }

  // 3) phone (coarse pointer, DPR 3): starts at 1.25
  { const { p, ctx } = await open("", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const d = await dyn(p); ok("phone starts at ≤ 1.25", d.base === 1.25, JSON.stringify(d));
    await ctx.close(); }

  await b.close();
  const fails = Object.entries(results).filter(([, v]) => !v);
  console.log(fails.length ? `FAIL ${fails.length}/${Object.keys(results).length}` : `PASS ${Object.keys(results).length}/${Object.keys(results).length}`);
  process.exit(fails.length ? 1 : 0);
})();

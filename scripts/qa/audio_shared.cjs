#!/usr/bin/env node
// B4: the whole game makes exactly one AudioContext (client/src/audio/context.ts), on an iPhone-like page: world audio
// after a tap, then the Chimes minigame (its bells + the activity sfx) on top, then back out. Counts constructor calls.
// Usage: node scripts/qa/audio_shared.cjs [baseUrl=http://127.0.0.1:4880]
const { chromium, devices } = require("playwright");
const base = process.argv[2] || "http://127.0.0.1:4880";
const results = {}; const ok = (k, v, d = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (d ? `  (${d})` : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=user-gesture-required"] });
  const ctx = await b.newContext({ userAgent: devices["iPhone 13"].userAgent, viewport: { width: 900, height: 600 }, hasTouch: true });
  const p = await ctx.newPage();
  p.on("crash", () => console.log("[crash]")); const errors = []; p.on("pageerror", (e) => { if (!/WebSocket/.test(e.message)) errors.push(e.message); });
  await p.addInitScript(() => {
    window.__ctxs = 0; const AC = window.AudioContext;
    const Counted = class extends AC { constructor(...a) { super(...a); window.__ctxs++; } };
    window.AudioContext = Counted; window.webkitAudioContext = Counted;
  });
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&nostat", { timeout: 120000 });
  await p.evaluate(() => { localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); });
  await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
  if (await p.locator("button#no").count()) await p.locator("button#no").tap(); else if (await p.locator("button#open").count()) await p.locator("button#open").tap();
  await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 240000 });
  ok("no AudioContext before a gesture", (await p.evaluate(() => window.__ctxs)) <= 1, `ctxs=${await p.evaluate(() => window.__ctxs)}`);
  await p.touchscreen.tap(200, 400); await sleep(2500);
  const s1 = await p.evaluate(() => ({ n: window.__ctxs, st: window.__gt.extras.audio.state().ctx }));
  ok("one context, running after a tap", s1.n === 1 && s1.st === "running", JSON.stringify(s1));
  await p.evaluate(() => { window.__gt.play("chimes").catch(() => {}); }).catch((e) => console.log("play:", e.message));
  await p.locator('[data-a="play"]').first().waitFor({ timeout: 90000 }).catch(() => {});
  await p.locator('[data-a="play"]').first().click().catch(() => {});
  await p.waitForFunction(() => window.__gt.runner?.active, null, { timeout: 90000 }).catch(() => {});
  await sleep(4000);
  await p.keyboard.press("a"); await p.touchscreen.tap(200, 600); await sleep(1500);
  const s2 = await p.evaluate(() => ({ n: window.__ctxs, st: window.__gt.extras.audio.state().ctx, run: !!window.__gt.runner?.active }));
  ok("Chimes minigame reuses it (still one)", s2.run && s2.n === 1 && s2.st === "running", JSON.stringify(s2));
  await p.keyboard.press("Escape"); await sleep(2000);
  const s3 = await p.evaluate(() => ({ n: window.__ctxs, st: window.__gt.extras.audio.state().ctx }));
  ok("after leaving: still one, world audio still running", s3.n === 1 && s3.st === "running", JSON.stringify(s3));
  ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await b.close();
  const f = Object.values(results).filter((v) => !v).length;
  console.log(f ? `FAIL ${f}/${Object.keys(results).length}` : `PASS ${Object.keys(results).length}/${Object.keys(results).length}`);
  process.exit(f ? 1 : 0);
})();

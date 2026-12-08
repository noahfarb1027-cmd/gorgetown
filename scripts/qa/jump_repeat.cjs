#!/usr/bin/env node
// P0.2: holding Space (key auto-repeat) gives exactly one jump — no re-jumps, no gorge double-jump.
// Also P0.7: the frame-stats reporter (perf.ts) exposes window.__gtPerf in QA builds; flush() returns a report.
// Usage: node scripts/qa/jump_repeat.cjs [base=http://localhost:4820]   (a `vite build --mode qa` build)
const { chromium } = require("playwright");
const base = (process.argv[2] || "http://localhost:4820").replace(/\/$/, "");
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 960, height: 600 } });
  const results = {}; const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const S = (f, a) => p.evaluate(f, a);
  const sim = (s) => S((s) => new Promise((res) => { let acc = 0, last = performance.now(); const f = (now) => { acc += Math.min(0.05, (now - last) / 1000); last = now; if (acc >= s) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), s);
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); });
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.gorge && window.__gt.hasInteriors(), null, { timeout: 240000 }).then(() => true).catch(() => false));
  await p.mouse.click(480, 300).catch(() => {});
  await sim(2);
  ok("grounded before", await S(() => window.__gt.player.grounded));
  // watch take-offs (grounded → airborne with upward speed) and mid-air velocity kicks (double jump) every frame
  await S(() => { const P = window.__gt.player; const o = window.__jr = { takeoffs: 0, kicks: 0, frames: 0 }; let g = P.grounded, vy = P.vel.y;
    const f = () => { o.frames++; if (g && !P.grounded && P.vel.y > 1) o.takeoffs++; if (!P.grounded && !g && P.vel.y > vy + 2) o.kicks++; g = P.grounded; vy = P.vel.y; if (!o.stop) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await p.keyboard.down("Space"); // first press
  for (let i = 0; i < 40; i++) { await sim(0.06); await p.keyboard.down("Space"); } // auto-repeat keydowns (repeat: true) for ~2.4 s of game time
  await p.keyboard.up("Space");
  await sim(1);
  const jr = await S(() => { window.__jr.stop = true; return window.__jr; });
  ok("holding Space = one jump", jr.takeoffs === 1 && jr.kicks === 0, JSON.stringify(jr));
  // control: a fresh tap after landing still jumps
  await S(() => { window.__jr2 = 0; const P = window.__gt.player; let g = P.grounded; const f = () => { if (g && !P.grounded) window.__jr2++; g = P.grounded; if (window.__jr2 < 5) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await p.keyboard.press("Space"); await sim(1.2);
  ok("a new tap still jumps", (await S(() => window.__jr2)) === 1);
  const sentBefore = await S(() => window.__gtPerf && window.__gtPerf.sent);
  const r = await S(() => window.__gtPerf && window.__gtPerf.flush());
  console.log("perf reports sent by the minute timer before flush:", sentBefore);
  ok("perf report (QA hook)", r && r.frames >= 5 && r.p50 > 0 && r.p99 >= r.p95 && r.p95 >= r.p50 && typeof r.dpr === "number" && (r.quality === "low" || r.quality === "high"), JSON.stringify(r));
  await b.close();
  const bad = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(bad.length ? `FAIL: ${bad.join(", ")}` : "ALL OK"); process.exit(bad.length ? 1 : 0);
})();

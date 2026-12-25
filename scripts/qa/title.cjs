#!/usr/bin/env node
// Title flyover (client/src/title/flyover.ts) behind the landing card:
//   - time to the card ("Are you at Cornell?") and to "Campus ready", this build vs a baseline build (HEAD), alternated
//   - the flyover runs (?flyover=1 on software GL), captions appear and change at the cuts, no page errors
//   - on software GL without ?flyover=1 it falls back to the plain orbit (slow-frame guard)
//   - entering stops it (caption + veil gone, camera handed to the game)
//   - reduced motion: one still, captioned shot
//   - screenshots docs/screens/title-*.png
// Usage: node scripts/qa/title.cjs [base=http://127.0.0.1:4740] [baselineBase] [runs=3]
const { chromium } = require("playwright");
const path = require("path");
const [base = "http://127.0.0.1:4740", head = "", runsArg = "3"] = process.argv.slice(2);
const shots = require("./lib/docs.cjs").shotsDir("title");
const Q = "/?hour=14&wx=clear&q=low&intro=0";
const results = {}; const ok = (k, v, d = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (d ? `  (${d})` : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = async (opts = {}) => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, ...opts });
    const p = await ctx.newPage();
    p.errors = []; p.on("pageerror", (e) => { p.errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
    return p;
  };
  // the landing card: "Are you at Cornell?" Yes / No (older baselines: #guest / #gname)
  const card = (p) => p.waitForSelector("button#no, button#guest, #gname", { state: "visible", timeout: 120000 });

  // ── 1. time to the card / campus ready: this build vs the baseline ──
  const timing = async (url) => {
    const p = await page(); const t0 = Date.now();
    await p.goto(url + Q, { timeout: 120000 }); await card(p); const tCard = Date.now() - t0;
    await p.waitForFunction(() => document.querySelector(".landing")?.classList.contains("is-ready"), null, { timeout: 300000 }); const tReady = Date.now() - t0;
    await p.context().close(); return { tCard, tReady };
  };
  const runs = Math.max(1, +runsArg);
  if (head) {
    const A = { card: [], ready: [] }, H = { card: [], ready: [] };
    for (let i = 0; i < runs; i++) {
      for (const [u, acc] of i % 2 ? [[head, H], [base, A]] : [[base, A], [head, H]]) { const t = await timing(u); acc.card.push(t.tCard); acc.ready.push(t.tReady); }
    }
    console.log(`  card   ms  this ${A.card.join(", ")} · baseline ${H.card.join(", ")}`);
    console.log(`  ready  ms  this ${A.ready.join(", ")} · baseline ${H.ready.join(", ")}`);
    ok(`time to the card not worse (median ${med(A.card)} vs ${med(H.card)} ms)`, med(A.card) <= med(H.card) * 1.2 + 150);
    ok(`time to "Campus ready" not worse (median ${med(A.ready)} vs ${med(H.ready)} ms)`, med(A.ready) <= med(H.ready) * 1.1 + 1500);
  } else console.log("  (no baseline URL: timing comparison skipped)");

  // ── 2. default on software GL: the slow-frame guard keeps the plain orbit ──
  {
    const p = await page();
    await p.goto(base + Q, { timeout: 120000 }); await card(p);
    await p.waitForFunction(() => document.body.classList.contains("gt-live"), null, { timeout: 300000 });
    await p.waitForFunction(() => document.querySelector(".gt-fly:not(.is-out)"), null, { timeout: 30000 }).catch(() => {});
    await sleep(15000);
    // the slow-frame guard decides after ~8 drawn frames: on a box drawing a frame every few seconds that is longer than
    // 15 s, so wait for its verdict (frames counted, or lowFps set) rather than reading it half way
    await p.waitForFunction(() => { const d = window.__gtTitle.debug(); return d.lowFps || d.frames >= 8 || d.frames === undefined; }, null, { timeout: 120000, polling: 500 }).catch(() => {});
    const d = await p.evaluate(() => window.__gtTitle.debug());
    console.log("  default:", JSON.stringify(d));
    ok("default: caption over the live view", /Central Campus/.test(d.caption ?? ""));
    // the slow-frame guard: below ~6 fps it keeps the plain orbit; above, the flyover runs (its clock follows frames)
    ok(`default on software GL (${d.frameMs} ms/frame): ${d.lowFps ? "slow frames → stays on the orbit (no cuts)" : d.mode === "orbit" ? "low-end → orbit" : "fast enough → flyover on"}`, d.lowFps ? d.frameMs > 160 : d.mode === "orbit" || (d.mode === "flyover" && d.frameMs > 0 && d.frameMs <= 160));
    ok("default: no page errors", !p.errors.length);
    await p.context().close();
  }

  // ── 3. the flyover (forced on software GL) ──
  const p = await page();
  await p.goto(base + Q + "&flyover=1", { timeout: 120000 }); await card(p);
  ok("no caption before the live view is revealed", await p.evaluate(() => document.body.classList.contains("gt-live") || !document.querySelector(".gt-fly")));
  await p.waitForFunction(() => document.body.classList.contains("gt-live"), null, { timeout: 300000 });
  await p.waitForFunction(() => document.querySelector(".gt-fly:not(.is-out)"), null, { timeout: 30000 }).catch(() => {});
  let d = await p.evaluate(() => window.__gtTitle.debug());
  ok(`flyover mode with the opening caption ("${d.title}")`, d.mode === "flyover" && /Central Campus/.test(d.caption ?? ""));
  await p.screenshot({ path: path.join(shots, "title-0-orbit.png") });
  // let the opening shot end on its own: the veil fades to black and it cuts to the next landmark
  await p.evaluate(() => window.__gtTitle.jump(0, 0.97));
  const sawVeil = await p.waitForFunction(() => +(document.querySelector(".gt-fly-veil")?.style.opacity ?? 0) > 0.5, null, { timeout: 120000 }).then(() => true).catch(() => false);
  ok("cut: fades through black", sawVeil);
  const cut = await p.waitForFunction(() => window.__gtTitle.debug().shot === 1 && window.__gtTitle.debug().phase === "show", null, { timeout: 180000 }).then(() => true).catch(() => false);
  await p.waitForFunction(() => document.querySelector(".gt-fly:not(.is-out)"), null, { timeout: 30000 }).catch(() => {});
  d = await p.evaluate(() => window.__gtTitle.debug());
  ok(`cut to the next landmark, caption changed ("${d.title}")`, cut && d.title === "Arts Quad" && /Arts Quad/.test(d.caption ?? ""));
  // the cut holds on black until the new area is built (prefetched during the shot before), never longer than 1.6 s
  ok(`cut held on black until the area was in (${(d.holds ?? []).join(", ")} s)`, Array.isArray(d.holds) && d.holds.length >= 1 && d.holds.every((h) => h >= 0.3 && h <= 1.7));
  // camera moves within a shot
  const pos = () => p.evaluate(() => { const t = window.__gtTitle; return t._p ? [t._p.x, t._p.y, t._p.z] : null; });
  const a = await pos(); await sleep(4000); const bb = await pos();
  ok("the camera drifts during a shot", a && bb && Math.hypot(a[0] - bb[0], a[1] - bb[1], a[2] - bb[2]) > 0.05, a && bb ? `${Math.hypot(a[0] - bb[0], a[1] - bb[1], a[2] - bb[2]).toFixed(2)} m in 4 s` : "");
  // every landmark, for the screenshots
  const n = await p.evaluate(() => window.__gtTitle.count);
  const names = [];
  for (let i = 1; i < n; i++) {
    await p.evaluate((i) => window.__gtTitle.jump(i, 0.5), i);
    await sleep(8000);
    const q = await p.evaluate(() => window.__gtTitle.debug());
    names.push(q.title);
    const slug = q.title.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
    await p.screenshot({ path: path.join(shots, `title-${i}-${slug}.png`) });
  }
  ok(`captions for ${names.length + 1} shots (${["Central Campus", ...names].join(", ")})`, names.length >= 5 && names.every(Boolean));
  ok("caption never covers the card (desktop)", await p.evaluate(() => { const c = document.querySelector(".gt-fly")?.getBoundingClientRect(), k = document.querySelector(".landing-card")?.getBoundingClientRect(); return !!c && !!k && (c.right <= k.left || c.left >= k.right || c.bottom <= k.top || c.top >= k.bottom); }));
  // ── 4. entering stops it ──
  if (await p.locator("button#no").count()) await p.click("button#no"); // No → the open world
  else if (await p.locator("button#guest").count()) await p.click("button#guest"); else { await p.fill("#gname", "Bot"); await p.keyboard.press("Enter"); }
  await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 200000 });
  await sleep(1500);
  await p.waitForFunction(() => !document.querySelector(".gt-fly, .gt-fly-veil"), null, { timeout: 15000 }).catch(() => {});
  const after = await p.evaluate(() => ({ d: window.__gtTitle.debug(), cap: !!document.querySelector(".gt-fly"), veil: !!document.querySelector(".gt-fly-veil") }));
  ok("entering stops the flyover (caption and veil removed)", after.d.stopped && !after.cap && !after.veil, JSON.stringify({ stopped: after.d.stopped, cap: after.cap, veil: after.veil }));
  const shot1 = await p.evaluate(() => window.__gtTitle.debug().shot);
  await sleep(3000);
  ok("…and it never moves on afterwards", (await p.evaluate(() => window.__gtTitle.debug().shot)) === shot1);
  ok("flyover: no page errors", !p.errors.length, p.errors.slice(0, 2).join(" | "));
  await p.context().close();

  // ── 5. reduced motion: one still shot ──
  {
    const r = await page({ reducedMotion: "reduce" });
    await r.goto(base + Q + "&flyover=1", { timeout: 120000 }); await card(r);
    await r.waitForFunction(() => document.body.classList.contains("gt-live"), null, { timeout: 300000 });
    await r.waitForFunction(() => document.querySelector(".gt-fly:not(.is-out)"), null, { timeout: 30000 }).catch(() => {});
    const m = await r.evaluate(() => window.__gtTitle.debug());
    const s0 = await r.screenshot(); await sleep(6000); const s1 = await r.screenshot();
    const same = Buffer.compare(s0, s1) === 0;
    ok(`reduced motion: still shot (mode ${m.mode}, caption "${m.title}")`, m.mode === "still" && /Central Campus/.test(m.caption ?? ""));
    ok("reduced motion: nothing moves for 6 s", same || (await r.evaluate(() => window.__gtTitle.debug().seen.length)) === 1, same ? "identical frames" : "frames differ (clouds/trees), but no cut");
    await r.screenshot({ path: path.join(shots, "title-reduced-motion.png") });
    ok("reduced motion: no page errors", !r.errors.length);
    await r.context().close();
  }
  // ── 6. phone width: the caption hides where the card would cover it ──
  {
    const m = await page({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await m.goto(base + Q + "&flyover=1", { timeout: 120000 }); await card(m);
    await m.waitForFunction(() => document.body.classList.contains("gt-live"), null, { timeout: 300000 });
    await sleep(3000);
    const v = await m.evaluate(() => { const c = document.querySelector(".gt-fly"); if (!c) return "none"; if (c.classList.contains("is-covered")) return "covered"; const a = c.getBoundingClientRect(), k = document.querySelector(".landing-card").getBoundingClientRect(); return a.bottom <= k.top || a.top >= k.bottom ? "clear" : "overlap"; });
    ok(`phone width: caption ${v}`, v === "covered" || v === "clear" || v === "none");
    await m.screenshot({ path: path.join(shots, "title-phone.png") });
    await m.context().close();
  }
  await b.close();
  const all = Object.values(results).every(Boolean);
  console.log(all ? "ALL OK" : "FAILURES");
  process.exit(all ? 0 : 1);
})();

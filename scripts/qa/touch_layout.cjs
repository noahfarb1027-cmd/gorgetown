#!/usr/bin/env node
// Touch controls on phones (landscape and portrait): with every touch control up at once — joystick, jump, run/sprint,
// the scooter button (riding) and its battery gauge, the camera chip, the snowball Throw button — each one is inside
// the screen and overlaps none of the others, the minimap (+ its guide chip "1 m Objective"), the bottom row
// (Photograph / This place / Connections, the emote button). Also checks that ui/clear.ts CONTROLS lists them.
// The scooter is ridden for real (the kick scooter); the snowball fight and Story-only parts (battery, guide chip) are
// shown through their own elements (their text filled as in play), since a real fight needs a Story save.
// The first-visit tips card (ui/welcome.ts), each tip in turn, riding: shown, on screen, and clear of all of those and
// the Story tracker.
// Screenshots: $GT_QA_OUT (default /tmp/claude-0/qa/touch_layout/).
// Usage: node scripts/qa/touch_layout.cjs [baseUrl=http://localhost:4898]   (a `vite build --mode qa` build)
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const base = (process.argv[2] || "http://localhost:4898").replace(/\/$/, "");
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/touch_layout"; fs.mkdirSync(out, { recursive: true });
const results = {}; const ok = (k, v, d = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (d ? `  (${d})` : "")); };
const SIZES = [[844, 390], [667, 375], [932, 430], [390, 844], [360, 740]];
const BTNS = { joy: ".joy", jump: ".jump-btn", run: ".boost-btn", scoot: ".scoot-btn", batt: ".gt-batt", cam: ".gt-cam-btn", throw: ".gt-snow-btn" };
const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const [w0, h0] = SIZES[0];
  const ctx = await b.newContext({ viewport: { width: w0, height: h0 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  let errors = 0; p.on("pageerror", (e) => { errors++; console.log("[pageerror]", e.message.slice(0, 200)); });
  await p.goto(base + "/?hour=13&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); });
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.player, null, { timeout: 240000 }).then(() => true).catch(() => false));
  await p.waitForTimeout(3000);
  await p.evaluate(() => document.querySelector('.gt-creator-card [data-a="done"]')?.click());
  // on the scooter (a flat spot on the Arts Quad) and every control up
  await p.evaluate(() => { window.__gt.tp(-30, -230); window.__gt.player.input.setScooter(true); });
  const showAll = () => p.evaluate(() => {
    document.querySelectorAll(".ob-keys, .gt-toast, .gt-hint").forEach((e) => e.remove()); // passing hints: not under test
    const sb = document.querySelector(".scoot-btn"); sb?.classList.remove("off", "gone");
    const cam = document.querySelector(".gt-cam-btn"); if (cam) cam.hidden = false;
    let snow = document.querySelector(".gt-snow-btn");
    if (!snow) { snow = document.createElement("button"); snow.className = "gt-snow-btn"; snow.textContent = "Throw"; document.body.appendChild(snow); }
    snow.hidden = false;
    let bt = document.querySelector(".gt-batt");
    if (!bt) { bt = document.createElement("div"); bt.className = "gt-batt"; bt.innerHTML = '<i class="gt-batt-cell"><b style="width:100%"></b></i><span></span>'; document.body.appendChild(bt); }
    bt.hidden = false; bt.querySelector("span").textContent = "100% · low";
    const mm = document.querySelector(".gt-mm"); mm?.classList.remove("is-off", "is-closed");
    const g = mm?.querySelector(".gt-mm-guide");
    if (g) { g.hidden = false; const s = g.querySelector("b"), t = g.querySelector("span"); if (s) s.textContent = "1 m"; if (t) t.textContent = "Objective: the Dairy Bar at Stocking Hall"; }
  });
  const rects = () => p.evaluate((BTNS) => {
    const r = (el) => { if (!el) return null; const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || el.closest("[hidden]") || +cs.opacity === 0) return null;
      const q = el.getBoundingClientRect(); return q.width && q.height ? { left: q.left, top: q.top, right: q.right, bottom: q.bottom } : null; };
    const btn = {}; for (const [k, s] of Object.entries(BTNS)) btn[k] = r(document.querySelector(s));
    const mm = document.querySelector(".gt-mm");
    const obst = { minimap: r(mm?.querySelector(".gt-mm-card")) ?? r(mm?.querySelector(".gt-mm-show")), guide: r(mm?.querySelector(".gt-mm-guide")),
      say: r(document.querySelector(".gt-say > .gt-btn")) };
    [...document.querySelectorAll(".gt-actions .gt-btn")].forEach((e, i) => { obst["row" + i] = r(e); });
    return { btn, obst, w: innerWidth, h: innerHeight };
  }, BTNS);
  // ui/clear.ts keeps cards off the controls: its CONTROLS list must name the tappable ones
  const clearSrc = fs.readFileSync(path.join(__dirname, "../../client/src/ui/clear.ts"), "utf8");
  const listed = (clearSrc.match(/const CONTROLS = "([^"]+)"/) || [])[1] || "";
  const missing = ["jump", "run", "scoot", "cam", "throw", "batt"].filter((k) => !listed.split(/,\s*/).includes(BTNS[k]));
  ok("ui/clear.ts CONTROLS lists every touch control", !missing.length, missing.length ? `missing ${missing.map((k) => BTNS[k]).join(" ")}` : listed);

  const table = [];
  for (const [w, h] of SIZES) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(1500); await showAll(); await p.waitForTimeout(700); await showAll(); await p.waitForTimeout(300);
    const R = await rects();
    const tag = `${w}x${h}`;
    await p.screenshot({ path: path.join(out, `${tag}.png`) });
    const bad = [];
    for (const [k, a] of Object.entries(R.btn)) {
      if (!a) { bad.push(`${k} not visible`); continue; }
      if (a.left < 0 || a.top < 0 || a.right > R.w || a.bottom > R.h) bad.push(`${k} off screen`);
      for (const [k2, c] of Object.entries(R.btn)) if (k < k2 && c && over(a, c)) bad.push(`${k}×${k2}`);
      for (const [k2, c] of Object.entries(R.obst)) if (c && over(a, c)) bad.push(`${k}×${k2}`);
    }
    if (!R.obst.minimap) bad.push("minimap not visible");
    ok(`${tag}: every touch control visible, on screen, clear of each other, the minimap + guide and the bottom row`, !bad.length, bad.join(", "));
    // the first-visit tips card, each tip (their lengths differ), while riding with every control up
    const wbad = [];
    const hasTips = await p.evaluate(() => !!window.__gt.welcome?.tip);
    if (!hasTips) wbad.push("no __gt.welcome.tip (QA build?)");
    for (let i = 0; hasTips && i < 5; i++) {
      await p.evaluate((i) => {
        window.__gt.welcome.tip(i);
        // the first tip carries the live count in play (no server here): add it as welcome.ts does
        const q = document.querySelector(".gt-welcome p");
        if (i === 0 && q && !q.querySelector(".gt-welcome-live")) q.insertAdjacentHTML("beforeend", ' <span class="gt-welcome-live"><i class="gt-live-dot"></i>You’re one of 12 people on campus right now.</span>');
      }, i); await showAll(); await p.waitForTimeout(900);
      const W = await p.evaluate(() => {
        const el = document.querySelector(".gt-welcome"); if (!el || el.hidden || el.classList.contains("out")) return null;
        const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none") return null;
        const q = el.getBoundingClientRect(); const tr = [...document.querySelectorAll(".sy-tracker")].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
        return { r: { left: q.left, top: q.top, right: q.right, bottom: q.bottom }, tr: tr.map((q) => ({ left: q.left, top: q.top, right: q.right, bottom: q.bottom })), txt: el.querySelector("b")?.textContent };
      });
      const R2 = await rects();
      if (!W) { wbad.push(`tip ${i} not showing`); continue; }
      if (W.r.left < 0 || W.r.top < 0 || W.r.right > R2.w || W.r.bottom > R2.h) wbad.push(`tip ${i} off screen`);
      for (const [k, c] of [...Object.entries(R2.btn), ...Object.entries(R2.obst), ...W.tr.map((q, j) => ["tracker" + j, q])]) if (c && over(W.r, c)) wbad.push(`tip ${i} × ${k}`);
      if (i === 2) await p.screenshot({ path: path.join(out, `${tag}-tips.png`) });
    }
    await p.evaluate(() => window.__gt.welcome?.close());
    ok(`${tag}: the tips card (every tip, riding) is on screen and clear of the controls, minimap + guide, tracker and bottom row`, !wbad.length, wbad.join(", "));
    const f = (q) => (q ? `${Math.round(q.left)},${Math.round(q.top)}–${Math.round(q.right)},${Math.round(q.bottom)}` : "—");
    table.push({ size: tag, ...Object.fromEntries(Object.entries({ ...R.btn, minimap: R.obst.minimap, guide: R.obst.guide, row0: R.obst.row0 }).map(([k, q]) => [k, f(q)])) });
  }
  console.table(table);
  ok("no page errors", errors === 0, `${errors}`);
  await b.close();
  const fails = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(fails.length ? `FAILED: ${fails.length}/${Object.keys(results).length}` : `ALL OK (${Object.keys(results).length})`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

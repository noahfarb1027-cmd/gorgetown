#!/usr/bin/env node
// UI declutter bot (ui/prompt_gate.ts, ui/hud.ts toasts + place titles, sit.ts): walks a scripted ~2-minute route across
// the Arts Quad, Libe Slope and Ho Plaza and counts every prompt, sit chip, toast and place-title card that appears,
// plus the share of sampled frames with any prompt on screen. Then checks the rules on the new build:
//   - no sit prompt on open grass (C still sits there), a "Sit" prompt at a bench when stopped facing it
//   - the E prompt at a door (facing it, none facing away), at a bike dock and at a minigame marker
//   - the toast limiter: never more than one on screen, ≥ ~4 s between two non-critical toasts
// Usage: node scripts/qa/declutter.cjs <afterUrl=http://localhost:4790> [beforeUrl]   (before: metrics only)
// One headless Chromium at a time (the builds run one after the other).
// Time: software GL draws ~1–3 fps here, far too slow to walk for two minutes in real time. The page runs on
// Playwright's fake clock (page.clock): each step advances game time by exactly that much (rAF every 16 ms, every
// setTimeout / setInterval / performance.now in step), and frames are not drawn while walking (the GPU fence reads
// "busy", so main.ts skips the draw; one frame still goes out every ~4 s). Screenshots draw a few frames first.
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const after = process.argv[2] || "http://localhost:4790", before = process.argv[3] || null;
const shots = path.join(__dirname, "../../docs/screens"); fs.mkdirSync(shots, { recursive: true });
const ROUTE_S = +(process.env.ROUTE_S || 120);
const results = {}; const ok = (k, v, d = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (d ? `  (${d})` : "")); };

async function boot(b, base) {
  const p = await b.newPage({ viewport: { width: 1100, height: 680 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  await p.clock.install(); // time flows normally until pauseAt (below)
  // no draws while walking (window.__noDraw): main.ts gpuBusy() sees the last frame's fence as still pending
  await p.addInitScript(() => {
    const W2 = WebGL2RenderingContext.prototype, cws = W2.clientWaitSync;
    W2.clientWaitSync = function (...a) { return window.__noDraw ? this.TIMEOUT_EXPIRED : cws.apply(this, a); };
  });
  // counters: every toast / prompt / sit chip / place card that appears, sampled every 100 ms
  await p.addInitScript(() => {
    const m = window.__dc = { toasts: [], prompts: 0, sits: 0, places: 0, frames: 0, promptFrames: 0, anyFrames: 0, maxToasts: 0, texts: [], sitTexts: [], placeTexts: [] };
    let pv = false, sv = false, wv = false, pt = "", wt = "";
    new MutationObserver((ms) => { for (const r of ms) for (const n of r.addedNodes) if (n.nodeType === 1 && n.classList?.contains("gt-toast")) m.toasts.push({ t: performance.now(), text: n.textContent }); })
      .observe(document, { childList: true, subtree: true });
    const sample = m.sample = () => {
      if (!m.on) return;
      const pr = document.querySelector(".gt-prompt"), si = document.querySelector(".gt-sit"), wh = document.querySelector(".gt-where");
      const p = !!pr && !pr.hidden, s = !!si && !si.hidden;
      const ptxt = p ? pr.textContent.trim() : "";
      if (p && (!pv || ptxt !== pt)) { m.prompts++; m.texts.push(ptxt); }
      if (s && !sv) { m.sits++; m.sitTexts.push(si.textContent.trim()); }
      // place title: the new build reveals a card (.is-show); the old one always showed it and swapped the text
      const w = !!wh && (wh.classList.contains("is-show") || getComputedStyle(wh).opacity > 0.5), wtxt = wh?.querySelector(".gt-title")?.textContent ?? "";
      if (w && (!wv || wtxt !== wt)) { m.places++; m.placeTexts.push(wtxt); }
      pv = p; sv = s; wv = w; pt = ptxt; wt = wtxt;
      m.frames++; if (p) m.promptFrames++; if (p || s) m.anyFrames++;
      m.maxToasts = Math.max(m.maxToasts, document.querySelectorAll(".gt-toast.is-in").length);
    };
    setInterval(() => { if (!m.stepping) sample(); }, 100);
  });
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0", { timeout: 120000 });
  await p.evaluate(() => { localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_onboard", "done"); localStorage.removeItem("gt_sit_learned"); });
  // landing (any build): "Are you at Cornell?" → No = open world, a one-tap "Open World", or the older name card #gname
  await p.waitForFunction(() => document.querySelector("button#no, button#open, #gname") || window.__gt, null, { timeout: 120000 });
  if (await p.locator("button#open").count()) await p.click("button#open");
  else if (await p.locator("button#no").count()) { await p.click("button#no"); await p.waitForTimeout(800); if (await p.locator("button#open").count()) await p.click("button#open"); }
  else if (await p.locator("#gname").count()) { await p.fill("#gname", "Declutter Bot"); await p.keyboard.press("Enter"); }
  await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 200000 });
  if (await p.locator(".gt-creator-card").waitFor({ timeout: 8000 }).then(() => true).catch(() => false)) await p.locator('.gt-creator-card [data-a="done"]').click();
  await p.waitForTimeout(2500);
  // from here on the page's clock only moves when adv() runs it
  await p.clock.pauseAt(await p.evaluate(() => Date.now() + 200));
  await p.evaluate(() => { const h = window.__gt.hud, raw = h.toast.bind(h); window.__dc.calls = []; h.toast = (...a) => { window.__dc.calls.push(a[0]); return raw(...a); }; });
  return { p, errors };
}

/** Route waypoints from real buildings: Goldwin Smith → Arts Quad → McGraw Tower → Libe Slope → Ho Plaza → back. */
async function route(p) {
  return p.evaluate(() => {
    const B = window.__gt.world.buildings, c = (f) => { const b = B.byFac.get(f)?.[0]; return b ? { x: b.cx, z: b.cz, r: b.radius } : null; };
    // 2013 Goldwin Smith (east side of the quad), 2001 Morrill (west side), 2010T McGraw Tower, 2047 Olin, 2020 Willard Straight, 2005 Sage Chapel
    const gs = c("2013"), mo = c("2001"), mt = c("2010T"), ol = c("2047"), ws = c("2020"), sc = c("2005");
    const quad = { x: (gs.x + mo.x) / 2, z: (gs.z + mo.z) / 2 };
    const away = (a, from, m) => { const dx = a.x - from.x, dz = a.z - from.z, l = Math.hypot(dx, dz) || 1; return { x: a.x + dx / l * m, z: a.z + dz / l * m }; };
    const pts = [
      { ...away(gs, quad, -(gs.r + 12)), k: "Arts Quad (Goldwin Smith side)" },
      { ...quad, k: "Arts Quad" },
      { ...away(mo, quad, -(mo.r + 10)), k: "Morrill Hall" },
      { ...away(mt, quad, 12), k: "McGraw Tower" },
      { ...away(mt, quad, 70), k: "Libe Slope" },
      { ...away(ol, quad, -(ol.r + 10)), k: "Olin Library" },
      { x: (ws.x + sc.x) / 2, z: (ws.z + sc.z) / 2, k: "Ho Plaza" },
      { ...quad, k: "Arts Quad (back)" },
    ];
    return { start: pts[0], pts, quad };
  });
}

/** Advance the game `secs` seconds on the page's fake clock, without drawing (see the header). */
async function adv(p, secs) {
  await p.evaluate(() => { window.__noDraw = true; });
  for (let t = 0; t < secs - 1e-6; t += 0.25) { await p.clock.runFor(Math.round(Math.min(0.25, secs - t) * 1000)); await p.waitForTimeout(5); }
}

/** Draw a few frames, then screenshot. */
async function shot(p, name) {
  await p.evaluate(() => { window.__noDraw = false; });
  for (let i = 0; i < 4; i++) { await p.clock.runFor(40); await p.waitForTimeout(150); }
  await p.screenshot({ path: path.join(shots, name) });
  await p.evaluate(() => { window.__noDraw = true; });
}

/** Step the game until fn() holds (≤ secs of game time). */
async function until(p, fn, secs) {
  for (let t = 0; t <= secs; t += 0.5) { if (await p.evaluate(fn)) return true; await adv(p, 0.5); }
  return false;
}

async function walk(p, pts, seconds) {
  let i = 1, gt = 0, dist = 0, last = null, stuck = 0; const r0 = Date.now();
  await p.evaluate((s) => { window.__gt.tp(s.x, s.z); }, pts[0]);
  await adv(p, 1.5);
  await p.evaluate(() => { window.__dc.on = true; window.__dc.t0 = performance.now(); window.__dc.calls = []; });
  await p.keyboard.down("ShiftLeft"); await p.keyboard.down("KeyW"); // a brisk jog across campus
  const stops = new Set([3, 6]); // pause a few seconds at the tower and on Ho Plaza, like a player looking around
  while (gt < seconds) {
    const t = pts[i % pts.length];
    if (await p.evaluate(() => !!window.__gt.inside())) { // walked in through a door: a look, then back out and on
      await p.keyboard.up("KeyW"); await adv(p, 2); await p.evaluate(() => { void window.__gt.exit(); }); /* not awaited: its fade runs on the paused clock */ await adv(p, 3); await p.keyboard.down("KeyW"); i++; last = null; continue;
    }
    const st = await p.evaluate((q) => { const g = window.__gt, P = g.player.pos; g.player.input.yaw = Math.atan2(-(q.x - P.x), -(q.z - P.z)); return { d: Math.hypot(q.x - P.x, q.z - P.z), x: P.x, z: P.z }; }, t);
    const step = last ? Math.hypot(st.x - last.x, st.z - last.z) : 1; dist += last ? step : 0; last = st;
    stuck = step < 0.2 ? stuck + 0.5 : 0;
    if (st.d < 6 || stuck > 3) { // there (or blocked by a wall / crowd for 3 s): next waypoint
      stuck = 0;
      if (stops.has(i % pts.length)) { await p.keyboard.up("KeyW"); await adv(p, 4); gt += 4; await p.keyboard.down("KeyW"); }
      i++;
    }
    await adv(p, 0.5); gt += 0.5;
    if (gt % 10 < 0.5) console.log(`  walk ${gt}s game · ${Math.round((Date.now() - r0) / 1000)}s real · leg ${i} · ${Math.round(dist)} m`);
  }
  await p.keyboard.up("KeyW"); await p.keyboard.up("ShiftLeft");
  const m = await p.evaluate(() => { const m = window.__dc; m.on = false; return { ...m, sample: undefined }; });
  return { ...m, secs: gt, real: (Date.now() - r0) / 1000, dist, legs: i - 1 };
}

async function measure(base, label) {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const { p, errors } = await boot(b, base);
    const r = await route(p);
    // a mid-walk frame on the quad for the before / after screenshot
    const m = await walk(p, r.pts, ROUTE_S);
    // the quad mid-route, for the before / after screenshot (one drawn frame)
    await p.evaluate((q) => { const g = window.__gt; g.tp(q.x, q.z); }, r.pts[1]); await adv(p, 2);
    await shot(p, `declutter-${label}-quad.png`);
    // standing by Goldwin Smith's main door, looking along the quad (doors, plaques, benches, the sit chip all near)
    await p.evaluate(() => { const g = window.__gt, B = g.world.buildings, b = B.byFac.get("2013")?.[0], d = B.doorsOf(b).find((q) => q.main) ?? B.doorsOf(b)[0]; g.tp(d.x + d.nx * 2.2, d.z + d.nz * 2.2); g.player.faceToward(d.x + d.nx * 2.2 - d.nz * 10, d.z + d.nz * 2.2 + d.nx * 10); });
    await adv(p, 3); await shot(p, `declutter-${label}-door.png`);
    const out = {
      label, seconds: Math.round(m.secs), realSeconds: Math.round(m.real), metres: Math.round(m.dist), toastCalls: m.calls.length, prompts: m.prompts, sitChips: m.sits, toasts: m.toasts.length, placeCards: m.places,
      promptFrameShare: +(m.anyFrames / Math.max(1, m.frames)).toFixed(3), maxToastsOnScreen: m.maxToasts,
      toastCallTexts: m.calls.map((t) => String(t).slice(0, 70)).slice(0, 12), promptTexts: [...new Set(m.texts)].slice(0, 12), sitTexts: [...new Set(m.sitTexts)].slice(0, 6), toastTexts: m.toasts.map((t) => t.text).slice(0, 12), placeTexts: [...new Set(m.placeTexts)].slice(0, 12),
      errors: errors.length,
    };
    console.log(`\n[${label}]`, JSON.stringify(out, null, 1));
    return { out, b, p, errors, r };
  } catch (e) { await b.close(); throw e; }
}

async function rules({ b, p, errors, r }) {
  const S = (f, a) => p.evaluate(f, a);
  if (await S(() => !!window.__gt.inside())) { await S(() => { void window.__gt.exit(); }); await adv(p, 3); }
  const has = await S(() => "offered" in window.__gt.sit);
  ok("new build exposes the sit gate (sit.offered)", has);
  // ── sit: open grass — no prompt, C still sits ──
  const grass = await S((q) => {
    const g = window.__gt, W = g.world;
    for (let k = 0; k < 60; k++) { // a grass spot on the quad away from benches, paths and buildings
      const a = k * 2.4, rr = 6 + k * 0.7, x = q.x + Math.cos(a) * rr, z = q.z + Math.sin(a) * rr;
      if (W.ground?.surfaceAt?.(x, z) !== "grass") continue;
      if ((W.props?.benches ?? []).some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 4)) continue;
      if (W.buildings.nearest(x, z, 6)) continue;
      return { x, z };
    }
    return null;
  }, r.quad);
  ok("found an open-grass spot on the Arts Quad", !!grass);
  if (grass) {
    await S((q) => { window.__gt.tp(q.x, q.z); window.__gt.player.vel.set(0, 0, 0); }, grass);
    await adv(p, 2.5);
    const g = await S(() => ({ chip: !document.querySelector(".gt-sit").hidden, offered: !!window.__gt.sit.offered, found: window.__gt.sit.found?.label ?? null, prompt: !document.querySelector(".gt-prompt").hidden }));
    ok("open grass: no sit prompt (and no E prompt)", !g.chip && !g.offered && !g.prompt, JSON.stringify(g));
  }
  // ── sit: a bench, stopped right at it and facing it ──
  const bench = await S((q) => {
    const bs = window.__gt.world.props?.benches ?? []; let best = null, bd = 1e9;
    for (const [bx, bz, deg] of bs) { const d = Math.hypot(bx - q.x, bz - q.z); if (d < bd) { bd = d; best = { bx, bz, deg }; } }
    if (!best) return null;
    const th = -best.deg * Math.PI / 180, fx = -Math.sin(th), fz = -Math.cos(th); // the sitter's forward
    return { x: best.bx + fx * 0.85, z: best.bz + fz * 0.85, bx: best.bx, bz: best.bz };
  }, r.quad);
  ok("found a campus bench", !!bench);
  if (bench) {
    await S((q) => { const g = window.__gt; g.tp(q.x, q.z); g.player.faceToward(q.bx, q.bz); }, bench);
    const seen = await until(p, () => { const e = document.querySelector(".gt-sit"); return !!e && !e.hidden && /bench/i.test(e.textContent); }, 8);
    await shot(p, "declutter-after-bench.png");
    ok("bench: \"Sit on the bench\" prompt when stopped facing it", seen, await S(() => document.querySelector(".gt-sit").textContent));
    // facing away from the bench: no prompt
    await S((q) => { const g = window.__gt; g.player.faceToward(q.x * 2 - q.bx, q.z * 2 - q.bz); }, bench);
    await adv(p, 1.5);
    // (right at a bench the 0.7 m "at it" rule may still hold; only report)
    console.log("  bench, facing away: chip", await S(() => !document.querySelector(".gt-sit").hidden));
    // sit with C, then the prompt retires (learned) on keyboard
    await S((q) => { const g = window.__gt; g.player.faceToward(q.bx, q.bz); }, bench); await adv(p, 0.8);
    await p.keyboard.press("KeyC"); await adv(p, 1.2);
    const sat = await S(() => !!window.__gt.player.sit);
    ok("C sits on the bench", sat);
    await p.keyboard.press("KeyC"); await adv(p, 1.2);
    await S((q) => { const g = window.__gt; g.tp(q.x, q.z); g.player.faceToward(q.bx, q.bz); }, bench); await adv(p, 2.0);
    ok("after sitting once (keyboard), the sit prompt is retired", await S(() => document.querySelector(".gt-sit").hidden && localStorage.getItem("gt_sit_learned") === "1"));
  }
  if (grass) {
    await S((q) => { window.__gt.tp(q.x, q.z); window.__gt.player.vel.set(0, 0, 0); }, grass); await adv(p, 1.5);
    await p.keyboard.press("KeyC"); await adv(p, 1.2);
    ok("C still sits on open grass (no prompt needed)", await S(() => window.__gt.player.sit?.kind === 6 || window.__gt.player.avatar?.anim === 6 || !!window.__gt.player.sit));
    await p.keyboard.press("KeyC"); await adv(p, 0.8);
  }
  // ── E prompts: a door (facing / facing away), a bike dock, a minigame marker ──
  const door = await S(() => { const B = window.__gt.world.buildings, b = B.byFac.get("2013")?.[0], ds = b ? B.doorsOf(b) : [], d = ds.find((q) => q.main) ?? ds[0]; return d ? { x: d.x + d.nx * 1.8, z: d.z + d.nz * 1.8, dx: d.x, dz: d.z, ox: d.x + d.nx * 6, oz: d.z + d.nz * 6 } : null; });
  ok("Goldwin Smith Hall has a door", !!door);
  if (door) {
    await S((q) => { const g = window.__gt; g.tp(q.x, q.z); g.player.faceToward(q.ox, q.oz); }, door); // facing away first
    await adv(p, 1.5);
    const away = await S(() => document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? "");
    ok("door: no \"Enter\" prompt when facing away from it", !/Enter/.test(away), away);
    await S((q) => { window.__gt.player.faceToward(q.dx, q.dz); }, door);
    const t0 = Date.now();
    const pr = await until(p, () => /Enter/.test(document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? ""), 8);
    ok("door: \"Enter …\" prompt when at it and facing it", pr, `${Date.now() - t0} ms`);
    await shot(p, "declutter-after-door-facing.png");
  }
  const dock = await S(() => { const ds = window.__gt.bikes.docks.list; const d = ds.find((q) => window.__gt.bikes.docks.count(q) > 0) ?? ds[0]; return d ? { x: d.x + Math.sin(d.ry) * 1.6, z: d.z + Math.cos(d.ry) * 1.6, dx: d.x, dz: d.z } : null; });
  ok("a Big Red Bike dock exists", !!dock);
  if (dock) {
    await S((q) => { const g = window.__gt; g.tp(q.x, q.z); g.player.faceToward(q.dx, q.dz); }, dock);
    const pr = await until(p, () => /Big Red Bike|dock/i.test(document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? ""), 8);
    ok("bike dock: its prompt appears", pr, await S(() => document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? ""));
  }
  const mk = await S(() => window.__gt.markerSpots()[0] ?? null);
  ok("a minigame marker exists", !!mk);
  if (mk) {
    await S((q) => { const g = window.__gt; g.tp(q.x + 1.5, q.z); g.player.faceToward(q.x, q.z); }, mk);
    const pr = await until(p, () => /^\s*\S*\s*Play:/.test(document.querySelector(".gt-prompt:not([hidden]) span")?.textContent ?? ""), 8);
    ok("minigame marker: \"Play: …\" prompt", pr);
    await shot(p, "declutter-after-marker.png");
  }
  // ── toast limiter ──
  await S(() => { window.__dc.toasts = []; window.__dc.maxToasts = 0; window.__dc.on = true; });
  await adv(p, 4.5); // anything from the steps above has cleared
  await S(() => { window.__dc.toasts = []; const h = window.__gt.hud; for (let i = 0; i < 6; i++) h.toast(`QA toast ${i}`, 1500); for (let i = 0; i < 4; i++) h.toast(`QA low ${i}`, 1500, "low"); });
  await adv(p, 14);
  const tl = await S(() => ({ ts: window.__dc.toasts.map((t) => ({ t: t.t, text: t.text })), max: window.__dc.maxToasts, stats: window.__gt.hud.toastStats?.() }));
  const gaps = tl.ts.slice(1).map((t, i) => t.t - tl.ts[i].t);
  ok("toasts: never more than one on screen", tl.max <= 1, `max ${tl.max}`);
  ok("toasts: ≥ ~4 s between two normal toasts", gaps.every((g) => g > 3800), gaps.map((g) => Math.round(g)).join(", "));
  ok("toasts: a burst of 6 + 4 ambient shows at most 3 (rest queued briefly or dropped)", tl.ts.length <= 3, `${tl.ts.length} shown · ${JSON.stringify(tl.stats)}`);
  await S(() => { window.__dc.toasts = []; const h = window.__gt.hud; h.toast("QA normal", 3000); h.toast("QA critical", 2000, "critical"); });
  await adv(p, 0.5);
  ok("toasts: a critical one replaces the current one at once", await S(() => document.querySelectorAll(".gt-toast.is-in").length === 1 && document.querySelector(".gt-toast.is-in").textContent === "QA critical"));
  ok(`no page errors (${errors.length})`, errors.length === 0);
}

(async () => {
  const rows = [];
  if (before) { const m = await measure(before, "before"); rows.push(m.out); await m.b.close(); }
  const m = await measure(after, "after"); rows.push(m.out);
  await rules(m);
  await m.b.close();
  console.log("\nmetric                     " + rows.map((r) => r.label.padStart(10)).join(""));
  for (const k of ["seconds", "prompts", "sitChips", "toasts", "placeCards", "promptFrameShare", "maxToastsOnScreen"]) console.log(k.padEnd(27) + rows.map((r) => String(r[k]).padStart(10)).join(""));
  const outJ = process.env.OUT_JSON || "/tmp/claude-0/qa-declutter.json"; fs.mkdirSync(path.dirname(outJ), { recursive: true }); fs.writeFileSync(outJ, JSON.stringify(rows, null, 1));
  process.exit(Object.values(results).every(Boolean) ? 0 : 1);
})();

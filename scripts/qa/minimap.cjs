#!/usr/bin/env node
// Minimap + waypoints bot (docs/REFERENCE_SSIM.md (c), client/src/ui/minimap.ts, ui/waypoint.ts, ui/nav.ts):
//  free roam @1280×720 — the minimap is drawn and follows you (a fixed point moves 50 m × scale px within 2 px when you
//  go 50 m north), north-up stays put while the camera turns, heading-up rotates with the camera yaw, markers show
//  (objective, activities), zoom ±, N hides / shows it, hidden in photo mode; map sheet: right-click drops a pin →
//  Set waypoint → gold light column in the world + HUD pin + guide arrow (within 5° of the true bearing) → arriving
//  within 8 m clears it; Travel here moves you; frame cost < 1 ms avg.
//  Story Mode: travel locked → no "Travel here", Set waypoint still works, nav.travel refuses; the story objective is
//  on the minimap. Layout: map sheet at 800×450 (no squeezed title), 1280×720 and a 390×844 phone.
// Screenshots: docs/screens/map-*.png.  Usage: node scripts/qa/minimap.cjs [baseUrl=http://localhost:4173]
const { chromium } = require("playwright");
const path = require("path");
const base = process.argv[2] || "http://localhost:4173";
const docs = require("./lib/docs.cjs").shotsDir("minimap");
const only = process.env.GT_QA_ONLY; // free | story | phone (default: all three)
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const results = {}; const ok = (k, v) => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k); };
  const errors = [];
  const open = async (opts, url) => {
    const ctx = await b.newContext(opts);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
    p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|WebSocket|ERR_CONNECTION|net::/i.test(m.text())) console.log("[console.error]", m.text().slice(0, 200)); });
    await p.goto(base + "/" + url, { timeout: 120000 });
    return { ctx, p };
  };
  const enter = async (p, pre) => {
    await p.evaluate((pre) => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); for (const [k, v] of Object.entries(pre || {})) localStorage.setItem(k, v); }, pre);
    await p.reload({ timeout: 120000 });
    // the landing asks "Are you at Cornell?" now (No → the open world); older builds asked for a name
    await p.waitForSelector("button#no, input", { timeout: 90000 });
    if (await p.$("button#no")) await p.click("button#no"); else { await p.fill("input", "Map Bot"); await p.keyboard.press("Enter"); }
    return p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gtNav, null, { timeout: 240000 }).then(() => true).catch(() => false);
  };
  /** Story Mode the way a player gets there: "Are you at Cornell?" Yes → Story Mode (a QA build needs no sign-in),
   *  make the student, the intro's Go, past the move-in cinematic, orientation skipped (story_tutorial.cjs plays it). */
  const enterStory = async (p) => {
    await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); });
    await p.reload({ timeout: 120000 });
    await p.waitForSelector("button#yes", { timeout: 90000 }); await p.click("button#yes"); await p.click("button#story");
    const up = await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story && window.__gtNav, null, { timeout: 240000 }).then(() => true).catch(() => false);
    if (!up) return false;
    const creator = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 60000 }).catch(() => null);
    if (creator) await p.evaluate(() => document.querySelector(".gt-creator [data-a=done]")?.click());
    await p.waitForSelector(".sy-intro", { timeout: 60000 }).catch(() => null);
    await p.evaluate(() => document.querySelector(".sy-intro [data-a=go]")?.click());
    for (let i = 0; i < 60; i++) {
      const t = await p.evaluate(() => { const d = window.__gt.extras.story.dev; document.querySelector(".sy-cine-skip")?.click(); if (d.tut().stage === "orient") d.skipTut(); return d.tut().stage; });
      if (t !== "orient" && !(await p.$(".sy-cine"))) break;
      await p.waitForTimeout(1000);
    }
    return p.evaluate(() => window.__gt.mode === "story" && window.__gt.extras.story.active);
  };
  const S = (p, f, a) => p.evaluate(f, a);
  /** wait until the minimap has drawn a frame newer than now (draws are capped at 10 Hz) */
  const redraw = async (p) => { const n = await S(p, () => __gtNav.stats.draws); await p.waitForFunction((n) => __gtNav.stats.draws > n + 1, n, { timeout: 30000, polling: 50 }).catch(() => {}); };
  const clearCards = (p) => S(p, () => { document.querySelectorAll(".sy-popwrap [data-a=ok], .sy-scrim [data-a=ok], .sy-scrim [data-a=yes]").forEach((x) => x.click()); });
  const openMap = async (p) => { await p.evaluate(() => { if (!document.querySelector(".gt-hud.has-sheet")) __gt.hud.openMap(); }); await p.waitForSelector(".gt-sheet .gt-map", { timeout: 40000 }); await p.waitForFunction(() => { const r = document.querySelector(".gt-sheet .gt-map").getBoundingClientRect(); return r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.width > 50; }, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300); };
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const deg = (r) => (r * 180) / Math.PI;

  // ───────────── free roam, 1280×720 ─────────────
  if (!only || only === "free") {
    const { ctx, p } = await open({ viewport: { width: 1280, height: 720 } }, "?hour=14&wx=clear&q=low&intro=0&life=0&story=0");
    ok("world loads (free roam)", await enter(p));
    await p.waitForFunction(() => __gtNav.stats.cacheRenders > 0, null, { timeout: 60000 }).catch(() => {});
    await p.waitForTimeout(1500);
    const st0 = await S(p, () => ({ ...__gtNav.minimap.state, why: __gtNav.why(), box: document.querySelector(".gt-mm-face")?.getBoundingClientRect().toJSON() }));
    ok(`minimap shown in the HUD corner (${Math.round(st0.box?.width)} px, ${st0.span} m across)`, st0.shown && st0.box && st0.box.width >= 100 && st0.box.right <= 1280 && st0.box.top > 60);
    // the face has real map ink: count distinct colours on the canvas
    const inks = await S(p, () => { const c = document.querySelector(".gt-mm-face canvas"), g = c.getContext("2d"), d = g.getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 4 * 7) s.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4)); return s.size; });
    ok(`minimap draws buildings / paths / water (${inks} colours)`, inks >= 6);
    // a clear outdoor spot on the Arts Quad, camera facing north
    const at = await S(p, () => { const P = __gt.player.pos; return { x: P.x, z: P.z }; });
    await S(p, (q) => { __gt.tp(q.x, q.z); __gt.player.face(0); }, at); await redraw(p);
    const ref = { x: at.x + 30, z: at.z - 20 };
    const a0 = await S(p, (r) => ({ pr: __gtNav.minimap.project(r.x, r.z), k: __gtNav.minimap.state.k, dpr: devicePixelRatio, rot: __gtNav.minimap.state.rot }), ref);
    await S(p, (q) => { __gt.tp(q.x, q.z - 50); __gt.player.face(0); }, at); await redraw(p);
    const a1 = await S(p, (r) => ({ pr: __gtNav.minimap.project(r.x, r.z), st: __gtNav.minimap.state }), ref);
    const moved = a1.pr.y - a0.pr.y, want = 50 * a0.k;
    ok(`minimap follows you: 50 m north moves the map ${moved.toFixed(1)} px (want ${want.toFixed(1)} ± 2)`, Math.abs(moved - want) <= 2 && Math.abs(a1.pr.x - a0.pr.x) <= 2 && Math.abs(a1.st.z - (at.z - 50)) < 1);
    await p.screenshot({ path: `${docs}/map-minimap-desktop.png` });
    // north-up stays fixed while the camera turns; heading-up follows the camera yaw
    await S(p, () => __gt.player.face(1.2)); await redraw(p);
    const nu = await S(p, () => __gtNav.minimap.state);
    ok(`north-up stays north-up when the camera turns (rot ${nu.rot.toFixed(3)})`, !nu.heading && Math.abs(nu.rot) < 1e-6);
    await p.click('.gt-mm [data-mm="rot"]'); await redraw(p);
    const hu1 = await S(p, () => ({ st: __gtNav.minimap.state, ry: __gt.player.ry }));
    await S(p, () => __gt.player.face(-0.9)); await redraw(p);
    const hu2 = await S(p, () => ({ st: __gtNav.minimap.state, ry: __gt.player.ry }));
    // camera behind the player looks along the player's facing: bearing = -ry
    const e1 = Math.abs(deg(wrap(hu1.st.rot + hu1.ry))), e2 = Math.abs(deg(wrap(hu2.st.rot + hu2.ry))), turned = Math.abs(deg(wrap(hu2.st.rot - hu1.st.rot)));
    ok(`heading-up rotates with the camera yaw (err ${e1.toFixed(1)}°, ${e2.toFixed(1)}°; turned ${turned.toFixed(0)}°)`, hu1.st.heading && e1 < 6 && e2 < 6 && turned > 100);
    await p.screenshot({ path: `${docs}/map-minimap-heading.png` });
    await p.click('.gt-mm [data-mm="rot"]');
    // zoom
    const z0 = await S(p, () => __gtNav.minimap.state.span);
    await p.click('.gt-mm [data-mm="out"]'); await redraw(p);
    const z1 = await S(p, () => __gtNav.minimap.state.span);
    await p.click('.gt-mm [data-mm="in"]'); await p.click('.gt-mm [data-mm="in"]'); await redraw(p);
    const z2 = await S(p, () => __gtNav.minimap.state.span);
    ok(`zoom − / + (${z0} → ${z1} → ${z2} m)`, z1 > z0 && z2 < z0);
    await p.click('.gt-mm [data-mm="out"]');
    // markers: an activity marker nearby, and the objective (free-roam mission / onboarding trail)
    const spot = await S(p, () => __gt.markerSpots()[0]);
    if (spot) { await S(p, (q) => { __gt.tp(q.x + 25, q.z + 25); }, spot); await redraw(p); }
    const mk = await S(p, () => ({ ...__gtNav.minimap.state.marks, obj: !!__gt.objective(), online: __gt.host.online().length }));
    ok(`markers on the minimap (activities ${mk.activities}, objective ${mk.objective})`, mk.activities >= 1 && mk.objective === mk.obj);
    ok(`other-player dots only for real players (${mk.players} shown of ${mk.online} connected)`, mk.players <= mk.online);
    // N hides / shows; photo mode hides it
    await p.keyboard.press("n"); await p.waitForTimeout(300);
    const hid = await S(p, () => getComputedStyle(document.querySelector(".gt-mm-card")).display === "none" && getComputedStyle(document.querySelector(".gt-mm-show")).display !== "none");
    await p.keyboard.press("n"); await p.waitForTimeout(300);
    const back = await S(p, () => getComputedStyle(document.querySelector(".gt-mm-card")).display !== "none");
    ok("N collapses the minimap to a button and brings it back", hid && back);
    const photoHidden = await S(p, async () => { document.querySelector('.gt-hud [data-a="photo"]').click(); await new Promise((r) => requestAnimationFrame(() => r())); const v = getComputedStyle(document.querySelector(".gt-mm-card")).visibility; return v; });
    ok(`hidden in photo mode (${photoHidden})`, photoHidden === "hidden");
    // photo mode (ui/photomode.ts): shoot, close the preview, then Done
    await p.waitForSelector(".gt-pm-shoot", { timeout: 30000 }).catch(() => {});
    await S(p, () => document.querySelector(".gt-pm-shoot")?.click());
    await p.waitForSelector(".gt-photo", { timeout: 30000 }).catch(() => {}); await p.waitForTimeout(600);
    await S(p, () => document.querySelector('.gt-photo [data-a="close"]')?.click());
    await p.waitForFunction(() => !document.querySelector(".gt-photo"), null, { timeout: 10000 }).catch(() => {}); await p.waitForTimeout(500);
    await S(p, () => document.querySelector('.gt-pm [data-a="done"]')?.click());
    await p.waitForFunction(() => !document.querySelector(".gt-pm"), null, { timeout: 10000 }).catch(() => {}); await p.waitForTimeout(300);

    // ── waypoint: open the map, right-click open ground ~260 m away, Set waypoint ──
    const me = await S(p, () => ({ x: __gt.player.pos.x, z: __gt.player.pos.z }));
    await openMap(p); await p.waitForTimeout(900);
    const mb = await S(p, () => document.querySelector(".gt-sheet .gt-map").getBoundingClientRect().toJSON());
    await p.mouse.click(mb.x + mb.width * 0.3, mb.y + mb.height * 0.35, { button: "right" }); await p.waitForTimeout(500);
    const dropCard = await S(p, () => ({ wp: !!document.querySelector(".gt-pick [data-wp]"), travel: !!document.querySelector(".gt-pick [data-travel]"), pin: !!document.querySelector(".gt-map-drop"), h: document.querySelector(".gt-pick h3")?.textContent }));
    ok(`right-click drops a pin with Set waypoint / Travel here ("${dropCard.h}")`, dropCard.wp && dropCard.travel && dropCard.pin);
    await p.screenshot({ path: `${docs}/map-waypoint-drop.png` });
    await p.click(".gt-pick [data-wp]"); await p.waitForTimeout(600);
    const wp = await S(p, () => __gtNav.nav.get());
    const wpInfo = await S(p, () => { const w = __gtNav.nav.get(); return { d: w ? Math.round(Math.hypot(w.x - __gt.player.pos.x, w.z - __gt.player.pos.z)) : 0, sheet: !!document.querySelector(".gt-hud.has-sheet") }; });
    ok(`Set waypoint (${wp && wp.label} at ${wpInfo.d} m)`, !!wp && !wpInfo.sheet);
    // face the waypoint, a little to the left of it, so the column is in view
    await S(p, (w) => { const P = __gt.player.pos; __gt.player.face(Math.atan2(-(w.x - P.x), -(w.z - P.z)) + 0.25); }, wp); await p.waitForTimeout(2500);
    const wv = await S(p, () => { const w = __gtNav.nav.get(), P = __gt.player.pos, cam = __gt.camera; cam.updateMatrixWorld(); const v = __gtNav.beam.position.clone().setY(__gtNav.beam.position.y + 40).project(cam); return { beam: __gtNav.beam.visible, inView: Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1, pin: __gtNav.arrow.state, d: Math.hypot(w.x - P.x, w.z - P.z), guide: !document.querySelector(".gt-mm-guide").hidden && document.querySelector(".gt-mm-guide").textContent }; });
    ok(`gold light column in the world, in view at ${Math.round(wv.d)} m`, wv.beam && wv.inView);
    ok(`HUD pin over the waypoint + guide chip ("${(wv.guide || "").trim()}")`, wv.pin.shown && wv.pin.on && wv.guide);
    await p.screenshot({ path: `${docs}/map-waypoint-beam.png` });
    // HUD arrow bearing: turn 120° away, the edge arrow and the guide arrow must point at the waypoint
    await S(p, (w) => { const P = __gt.player.pos; __gt.player.face(Math.atan2(-(w.x - P.x), -(w.z - P.z)) - 2.1); }, wp); await p.waitForTimeout(1500);
    // let the camera settle (a few rendered frames; software GL is ~1 fps here)
    { const f0 = await S(p, () => __gtNav.stats.frames); await p.waitForFunction((f) => __gtNav.stats.frames > f + 4, f0, { timeout: 60000, polling: 100 }).catch(() => {}); }
    const ar = await S(p, () => {
      const w = __gtNav.nav.get(), P = __gt.player.pos, cam = __gt.camera, d = cam.getWorldDirection(cam.position.clone());
      const camB = Math.atan2(d.x, -d.z), trueB = Math.atan2(w.x - P.x, -(w.z - P.z));
      const t = getComputedStyle(document.querySelector(".gt-mm-arrow")).transform, m = new DOMMatrix(t), guideA = Math.atan2(m.b, m.a);
      return { want: Math.atan2(Math.sin(trueB - camB), Math.cos(trueB - camB)), guideA, pin: __gtNav.arrow.state };
    });
    const ge = Math.abs(deg(wrap(ar.guideA - ar.want)));
    ok(`HUD guide arrow within 5° of the true bearing (err ${ge.toFixed(1)}°); edge pin on the ${ar.pin.ang > 0 ? "right" : "left"}`, ge < 5 && !ar.pin.on && Math.sign(ar.pin.ang) === Math.sign(ar.want));
    // frame cost: walk toward it for a while (W held), sample the minimap + waypoint main-thread cost
    await S(p, (w) => { const P = __gt.player.pos; __gt.player.face(Math.atan2(-(w.x - P.x), -(w.z - P.z))); }, wp);
    const s0 = await S(p, () => ({ ...__gtNav.stats }));
    await p.keyboard.down("w"); await p.waitForTimeout(8000); await p.keyboard.up("w");
    const s1 = await S(p, () => ({ ...__gtNav.stats }));
    // software GL here runs ~1 fps, so every frame is also a minimap redraw; at 60 fps only 1 frame in 6 redraws (10 Hz
    // cap). Cost per frame at 60 fps = per-frame overhead (beam, pin, guide) + per-draw cost × 10 / 60, cache renders amortised.
    const fr = s1.frames - s0.frames, dr = s1.draws - s0.draws, perDraw = (s1.drawMs - s0.drawMs) / Math.max(1, dr);
    const perFrame = ((s1.ms - s0.ms) - (s1.drawMs - s0.drawMs)) / Math.max(1, fr), at60 = perFrame + perDraw * Math.min(1, 10 / 60);
    ok(`frame cost ${at60.toFixed(3)} ms avg at 60 fps (per-frame ${perFrame.toFixed(3)} ms + ${perDraw.toFixed(2)} ms per 10 Hz redraw; ${fr} frames, ${dr} draws, ${s1.cacheRenders - s0.cacheRenders} cache renders, raw avg ${((s1.ms - s0.ms) / Math.max(1, fr)).toFixed(2)} ms)`, fr > 5 && at60 < 1);
    // arrival: within 8 m clears it
    await S(p, (w) => __gt.tp(w.x + 5, w.z + 2), wp); await p.waitForTimeout(1200);
    const cleared = await S(p, () => ({ wp: __gtNav.nav.get(), beam: __gtNav.beam.visible, toast: document.querySelector(".gt-toasts")?.textContent ?? "" }));
    ok(`arriving within 8 m clears the waypoint ("${cleared.toast.slice(-60)}")`, !cleared.wp && !cleared.beam && /waypoint/i.test(cleared.toast));
    // Travel here (free roam): drop a pin and travel
    await openMap(p); await p.waitForTimeout(900);
    const mb2 = await S(p, () => document.querySelector(".gt-sheet .gt-map").getBoundingClientRect().toJSON());
    const before = await S(p, () => ({ x: __gt.player.pos.x, z: __gt.player.pos.z }));
    // open ground (a pin dropped on a building offers no Travel: you'd land on its roof)
    let roofRefused = false;
    for (const [fx, fy] of [[0.7, 0.6], [0.2, 0.8], [0.55, 0.25], [0.85, 0.85], [0.4, 0.5], [0.15, 0.2]]) {
      await p.mouse.click(mb2.x + mb2.width * fx, mb2.y + mb2.height * fy, { button: "right" }); await p.waitForTimeout(400);
      const c = await S(p, () => ({ travel: !!document.querySelector(".gt-pick [data-travel]"), solid: (() => { const m = document.querySelector(".gt-sheet .gt-map"); return false; })() }));
      if (c.travel) break; roofRefused = true;
    }
    console.log(`  (a pin on a building hid Travel here: ${roofRefused})`);
    await p.click(".gt-pick [data-travel]"); await p.waitForTimeout(1500);
    const after = await S(p, () => ({ x: __gt.player.pos.x, z: __gt.player.pos.z }));
    ok(`Travel here moves you (${Math.round(Math.hypot(after.x - before.x, after.z - before.z))} m)`, Math.hypot(after.x - before.x, after.z - before.z) > 30);
    // a place's Set waypoint, cleared from the map
    await p.keyboard.press("m"); await p.waitForTimeout(900);
    await p.click(".gt-list .gt-row"); await p.waitForTimeout(300);
    await p.click(".gt-pick [data-wp]"); await p.waitForTimeout(300);
    const placeWp = await S(p, () => __gtNav.nav.get());
    await p.keyboard.press("m"); await p.waitForTimeout(900);
    const clr = await S(p, () => !!document.querySelector(".gt-pick [data-clearwp]") && !!document.querySelector(".gt-sheet .gt-map-wp"));
    await p.click(".gt-pick [data-clearwp]"); await p.waitForTimeout(300);
    ok(`a place's Set waypoint (${placeWp && placeWp.label}); Clear waypoint on the map`, !!placeWp && clr && !(await S(p, () => __gtNav.nav.get())));
    await p.keyboard.press("Escape");
    // layout: sheet open at 1280×720 and at 800×450 (the place title must not squeeze into a letter column)
    for (const [w, h] of [[1280, 720], [800, 450]]) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(600);
      const closed = await S(p, () => { const r = (s) => document.querySelector(s)?.getBoundingClientRect().toJSON(); return { mm: r(".gt-mm-card"), tr: r(".gt-btnrow"), st: r(".gt-status"), bot: r(".gt-actions"), title: r(".gt-title") }; });
      const inside = closed.mm && closed.mm.right <= w && closed.mm.bottom <= h && closed.mm.top >= closed.st.bottom - 1 && closed.mm.bottom < closed.bot.top;
      await p.screenshot({ path: `${docs}/map-hud-${w}x${h}.png` });
      await p.keyboard.press("m"); await p.waitForTimeout(900);
      const t = await S(p, () => { const e = document.querySelector(".gt-title"), r = e.getBoundingClientRect(), cs = getComputedStyle(document.querySelector(".gt-where")); return { w: r.width, h: r.height, vis: cs.visibility, lines: Math.round(r.height / parseFloat(getComputedStyle(e).lineHeight)) }; });
      const titleOk = t.vis === "hidden" || (t.w >= 120 && t.lines <= 3);
      ok(`${w}×${h}: minimap clear of the chrome; with the map open the title is ${t.vis === "hidden" ? "tucked away" : `${Math.round(t.w)} px wide, ${t.lines} lines`}`, inside && titleOk);
      await p.screenshot({ path: `${docs}/map-sheet-${w}x${h}.png` });
      await p.keyboard.press("Escape"); await p.waitForTimeout(500);
    }
    await ctx.close();
  }

  // ───────────── Story Mode: travel locked, waypoints still work, story objective on the minimap ─────────────
  if (!only || only === "story") {
    const { ctx, p } = await open({ viewport: { width: 1280, height: 720 } }, "?hour=14&wx=clear&q=low&intro=0&life=0&enc=0");
    ok("world loads (Story Mode)", await enterStory(p));
    await p.waitForTimeout(3000); await clearCards(p);
    await S(p, () => { window.__qaPop ||= setInterval(() => document.querySelectorAll(".sy-popwrap [data-a=ok], .sy-card [data-a=ok]").forEach((x) => x.click()), 400); });
    const settle = async () => { for (let i = 0; i < 6; i++) { await clearCards(p); await S(p, () => [...document.querySelectorAll(".sy-scrim button, .sy-card button")].find((x) => /surprise me|continue|got it|let's go|ok/i.test(x.textContent))?.click()); await p.waitForTimeout(700); } };
    await settle();
    await S(p, () => { const D = __gt.extras.story.dev; D.jump("y1f_prelim.eng", 0); }); await p.waitForTimeout(1500); await settle();
    // the jump may walk you into Barton (a door transition: veil, streaming), and walking out is one too: let any
    // transition finish before asking to leave (walkOut ignores a request mid-transition), then wait for the street
    // (and the story may still be busy putting you somewhere: move-in day's sweep ends in your dorm room)
    await p.waitForFunction(() => { const c = __gt.extras.story.dev.current(); return !__gt.extras.story.busy && (!c || !c.busy) && !document.querySelector(".sy-cine"); }, null, { timeout: 60000, polling: 300 }).catch(() => {});
    for (let i = 0; i < 4; i++) {
      await p.waitForFunction(() => !__gt.doors().transit, null, { timeout: 30000 }).catch(() => {});
      if (!(await S(p, () => !!__gt.inside()))) break;
      await S(p, () => __gt.exit()); await p.waitForTimeout(1000);
      await p.waitForFunction(() => !__gt.inside() && !__gt.doors().transit, null, { timeout: 30000 }).catch(() => {});
    }
    await p.waitForTimeout(1500);
    const lk = await S(p, () => ({ block: __gtNav.nav.travelBlock(), active: __gt.extras.story.active, obj: __gt.objective() }));
    ok(`Story Mode is travel-locked (${(lk.block || "").slice(0, 40)}…)`, lk.active && !!lk.block);
    await redraw(p);
    const smk = await S(p, () => ({ ...__gtNav.minimap.state, why: __gtNav.why() }));
    if (smk.why) console.log("  minimap hidden:", JSON.stringify(await S(p, () => ({ inside: __gt.inside(), doors: __gt.doors(), busy: __gt.extras.story.busy, cur: __gt.extras.story.dev.current(), P: __gt.player.pos }))));
    ok(`story objective on the minimap (shown ${smk.shown}${smk.why ? `, hidden: ${smk.why}` : ""})`, !lk.obj || lk.obj.indoor || (smk.shown && smk.marks.objective));
    const opened = await openMap(p).then(() => true).catch(() => false);
    if (opened) {
      const mb = await S(p, () => document.querySelector(".gt-sheet .gt-map").getBoundingClientRect().toJSON());
      const hit = await S(p, (q) => { const e = document.elementFromPoint(q.x, q.y); return e ? `${e.tagName}.${e.className}` : null; }, { x: mb.x + mb.width * 0.62, y: mb.y + mb.height * 0.4 });
      console.log("  story map click lands on:", hit, JSON.stringify(mb));
      await p.mouse.click(mb.x + mb.width * 0.62, mb.y + mb.height * 0.4, { button: "right" }); await p.waitForTimeout(400);
      const c = await S(p, () => ({ wp: !!document.querySelector(".gt-pick [data-wp]"), travel: !!document.querySelector(".gt-pick [data-travel]") }));
      await p.screenshot({ path: `${docs}/map-story-locked.png` });
      ok("Story Mode: the dropped pin offers Set waypoint but no Travel here", c.wp && !c.travel);
      await p.click(".gt-pick [data-wp]"); await p.waitForTimeout(500);
    }
    const before = await S(p, () => ({ x: __gt.player.pos.x, z: __gt.player.pos.z }));
    const refused = await S(p, (b) => __gtNav.nav.travel(b.x + 300, b.z + 300), before);
    const after = await S(p, () => ({ x: __gt.player.pos.x, z: __gt.player.pos.z }));
    const swp = await S(p, () => ({ wp: __gtNav.nav.get(), beam: __gtNav.beam.visible }));
    ok(`Story Mode: waypoint set + beam; travel refused and you stay put`, !!swp.wp && swp.beam && !!refused && Math.hypot(after.x - before.x, after.z - before.z) < 1);
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${docs}/map-story-waypoint.png` });
    await ctx.close();
  }

  // ───────────── phone 390×844 (touch) ─────────────
  if (!only || only === "phone") {
    const { ctx, p } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, "?hour=14&wx=clear&q=low&intro=0&life=0&story=0");
    ok("world loads (phone)", await enter(p));
    await p.waitForFunction(() => __gtNav.stats.cacheRenders > 0, null, { timeout: 60000 }).catch(() => {});
    await p.waitForTimeout(1500); await clearCards(p);
    const r = await S(p, () => { const q = (s) => document.querySelector(s)?.getBoundingClientRect().toJSON(); return { mm: q(".gt-mm-card"), st: q(".gt-status"), tr: q(".gt-btnrow"), joy: q(".joy"), jump: q(".jump-btn"), shown: __gtNav.minimap.state.shown }; });
    const fits = r.mm && r.mm.right <= 390 && r.mm.left >= 0 && r.mm.width <= 120 && r.mm.top >= r.st.bottom - 1 && (!r.jump || r.mm.bottom < r.jump.top);
    ok(`phone: compact minimap (${r.mm && Math.round(r.mm.width)} px) under the chips, clear of the controls`, r.shown && fits);
    await p.screenshot({ path: `${docs}/map-phone.png` });
    await p.tap(".gt-mm [data-mm=hide]"); await p.waitForTimeout(300);
    const col = await S(p, () => { const e = document.querySelector(".gt-mm-show").getBoundingClientRect(); return getComputedStyle(document.querySelector(".gt-mm-card")).display === "none" && e.width >= 40; });
    await p.tap(".gt-mm-show"); await p.waitForTimeout(300);
    ok("phone: collapses to a 44 px button and back", col && (await S(p, () => getComputedStyle(document.querySelector(".gt-mm-card")).display !== "none")));
    // tap the minimap → campus map; tap open ground → dropped pin
    await p.tap(".gt-mm-face"); await p.waitForTimeout(1500);
    await S(p, () => document.querySelector(".gt-sheet .gt-map")?.scrollIntoView({ block: "center" })); await p.waitForTimeout(600);
    const mb = await S(p, () => document.querySelector(".gt-sheet .gt-map")?.getBoundingClientRect().toJSON());
    // tap open ground (not a pin): try a few spots
    const grid = []; for (let i = 1; i < 8; i++) for (let j = 1; j < 6; j++) grid.push([i / 8, j / 6]);
    if (mb) for (const [fx, fy] of grid) {
      const onPin = await S(p, (q) => !!document.elementFromPoint(q.x, q.y)?.closest("[data-id], .gt-map-ctl, .gt-map-hint"), { x: mb.x + mb.width * fx, y: mb.y + mb.height * fy });
      if (onPin) continue;
      await p.touchscreen.tap(mb.x + mb.width * fx, mb.y + mb.height * fy); await p.waitForTimeout(500);
      if (await S(p, () => !!document.querySelector(".gt-sheet .gt-map-drop"))) break;
    }
    const pc = await S(p, () => ({ drop: !!document.querySelector(".gt-sheet .gt-map-drop"), wp: !!document.querySelector(".gt-pick [data-wp]") }));
    ok(`phone: the minimap opens the map; a tap on open ground drops a pin`, !!mb && pc.drop && pc.wp);
    await S(p, () => document.querySelector(".gt-pick")?.scrollIntoView({ block: "center" })); await p.waitForTimeout(300);
    await p.screenshot({ path: `${docs}/map-phone-sheet.png` });
    await ctx.close();
  }

  ok(`no page errors (${errors.length})`, errors.length === 0);
  await b.close();
  const bad = Object.entries(results).filter(([, v]) => !v);
  console.log(bad.length ? `FAILED ${bad.length}/${Object.keys(results).length}` : `ALL ${Object.keys(results).length} PASSED`);
  process.exit(bad.length ? 1 : 0);
})();

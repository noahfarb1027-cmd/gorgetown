#!/usr/bin/env node
/**
 * Camera rigs bot (client/src/camera/rigs.ts, docs/REFERENCE_SSIM.md §d):
 *   - every rig through its key (F cycles, V first person) at the Arts Quad and McGraw Tower: lens, distance, pitch and
 *     first-person eye height match the rig; screenshots docs/screens/cam-rig-<rig>-<place>.png
 *   - 20 quick switches, then Follow: back at its rest pose within 1 cm and 0.1° (no drift)
 *   - in a dorm room: the room camera stays (no wall between head and camera), Overhead is refused with a toast,
 *     first person is at the eyes; screenshots
 *   - Q swaps the shoulder side; the Settings picker switches rigs; Reduced motion makes switches instant cuts and
 *     zeroes the speed lens kick; the choice persists across a reload
 *   - Story Mode: keys still switch rigs; a cutscene (frozen player) shows the avatar even in first person
 * Usage: node scripts/qa/views.cjs [base=http://localhost:4531]   (one browser, small viewport)
 */
const { chromium } = require("playwright");
const path = require("path");
const base = (process.argv[2] || "http://localhost:4531").replace(/\/$/, "");
const DOCS = require("./lib/docs.cjs").shotsDir("views");
const W = 960, H = 600;

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: W, height: H } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  const results = {}; const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const S = (f, a) => p.evaluate(f, a);
  const wait = (ms) => p.waitForTimeout(ms);
  const key = async (code) => { await p.keyboard.press(code); await wait(80); };
  const shot = (name) => p.screenshot({ path: path.join(DOCS, `cam-rig-${name}.png`) });
  /** Camera state: rig, fov, distance from the head pivot, pitch, eye-ness, avatar opacity. */
  const cam = () => S(() => {
    const g = window.__gt, c = g.camera, P = g.player.pos, R = g.rigs.debug();
    const head = { x: P.x, y: P.y + 1.35, z: P.z };
    const d = Math.hypot(c.position.x - head.x, c.position.y - head.y, c.position.z - head.z);
    const av = g.player.avatar;
    return { rig: R.rig, t: R.t, fov: c.fov, d, camY: c.position.y - P.y, dist: R.dist, pitch: R.pitch, side: R.side, reduced: R.reduced, speedFov: R.cur.speedFov,
      op: av.root.visible ? av.opacity : 0, aspect: c.aspect, first: R.cur.first, rigFov: R.cur.fov, frozen: g.player.frozen, busy: g.runner.busy, fpFlag: av.firstPerson };
  });
  /** Wait until the camera stops changing (software GL runs a few frames a second; the lens eases in). */
  const settle = async (max = 25000) => {
    const t0 = Date.now(); let a = await cam();
    let calm = 0;
    while (Date.now() - t0 < max) { await wait(600); const c = await cam(); calm = c.t === 1 && Math.abs(c.fov - c.rigFov) < 0.02 && Math.abs(c.fov - a.fov) < 0.01 && Math.abs(c.d - a.d) < 0.003 && Math.abs(c.op - a.op) < 0.01 ? calm + 1 : 0; a = c; if (calm >= 2) return c; }
    return a;
  };
  const expectFov = (rig, aspect) => rig === "wide" ? Math.min(100, 2 * Math.atan(Math.tan(48 * Math.PI / 180) / aspect) * 180 / Math.PI)
    : ({ follow: 58, shoulder: 50, telephoto: 24, overhead: 45, first: 75 })[rig];
  const REST = { follow: [5.2, 0.32], shoulder: [2.4, 0.2], wide: [4, 0.28], telephoto: [14, 0.18], overhead: [28, 1.15] };

  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); });
  await p.reload({ timeout: 120000 });
  // the landing card asks "Are you at Cornell?": No → the open world
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.rigs && window.__gt.hasInteriors(), null, { timeout: 240000 }).then(() => true).catch(() => false));
  await wait(2500);
  await p.click(".sy-opt[data-m=free]", { timeout: 2500 }).catch(() => {});
  ok("default rig is Follow", (await cam()).rig === "follow");

  // ── every rig at two outdoor places ──
  const places = await S(() => {
    const B = window.__gt.world.buildings, t = B.byFac.get("2010T")?.[0];
    return { quad: { x: 0, z: 0, look: t ? { x: t.cx, z: t.cz } : null }, tower: t ? { x: t.cx + 60, z: t.cz + 70, look: { x: t.cx, z: t.cz } } : null };
  });
  const arts = await S(() => { const P = window.__gt.player.pos; return { x: P.x, z: P.z }; }); // the spawn: the Arts Quad
  places.quad = { ...places.quad, ...arts };
  for (const [pl, at] of Object.entries(places)) {
    if (!at) continue;
    await S((a) => { window.__gt.host && window.__gt.tp(a.x, a.z); if (a.look) window.__gt.player.faceToward(a.look.x, a.look.z, 0.32); }, at);
    await wait(1500);
    // F cycles follow → shoulder → wide → telephoto → overhead; V first person
    let st = await cam();
    while (st.rig !== "follow") { await key("KeyF"); st = await cam(); }
    for (const rig of ["follow", "shoulder", "wide", "telephoto", "overhead", "first"]) {
      if (rig === "first") await key("KeyV"); else if (rig !== "follow") await key("KeyF");
      const c = await settle();
      const ef = expectFov(rig, c.aspect);
      if (rig === "first") ok(`${pl}: First person (V) at the eyes, lens ${ef}°, avatar hidden`, c.rig === "first" && Math.abs(c.fov - ef) < 1 && Math.abs(c.camY - 1.62) < 0.08 && c.op === 0, `fov ${c.fov.toFixed(1)}, eye ${c.camY.toFixed(2)} m, opacity ${c.op}`);
      else {
        const [rd, rp] = REST[rig];
        ok(`${pl}: ${rig} (F) lens ${ef.toFixed(1)}°, ${rd} m, pitch ${rp}`, c.rig === rig && Math.abs(c.fov - ef) < 1 && Math.abs(c.dist - rd) < 0.05 && Math.abs(c.pitch - rp) < 0.01 && c.d <= rd + 0.6 && c.op > 0.9,
          `rig ${c.rig}, fov ${c.fov.toFixed(1)}, dist ${c.dist.toFixed(2)} (camera ${c.d.toFixed(2)} m from the head), pitch ${c.pitch.toFixed(2)}`);
      }
      await shot(`${rig}-${pl}`);
    }
    await key("KeyV"); await wait(400); // back to third person
  }

  // ── drift: 20 quick switches, then Follow's rest pose ──
  for (let i = 0; i < 20; i++) { await p.keyboard.press(i % 7 === 3 ? "KeyV" : "KeyF"); await wait(60); }
  let st = await cam();
  for (let i = 0; i < 8 && st.rig !== "follow"; i++) { await key(st.rig === "first" ? "KeyV" : "KeyF"); st = await cam(); }
  st = await settle(70000); // the lens eases at ~17 %/frame: a few dozen frames, many seconds on software GL
  const restOk = st.rig === "follow" && Math.abs(st.dist - 5.2) < 0.01 && Math.abs(st.pitch - 0.32) < 0.002 && Math.abs(st.fov - 58) < 0.1;
  ok("20 quick switches leave no drift (Follow rest pose within 1 cm / 0.1°)", restOk, `dist ${st.dist.toFixed(3)}, pitch ${st.pitch.toFixed(4)}, fov ${st.fov.toFixed(2)}, camera ${st.d.toFixed(3)} m`);

  // ── Q swaps the shoulder ──
  const s0 = (await cam()).side; await key("KeyQ"); const s1 = (await cam()).side; await key("KeyQ");
  ok("Q swaps the shoulder side", s0 === -s1, `${s0} → ${s1}`);

  // ── interiors: the room camera stays; Overhead refused ──
  await S(() => window.__gt.room("3206", "dorm:@lowrise_double"));
  await p.waitForFunction(() => !!window.__gt.inside() && !window.__gt.doors().transit, null, { timeout: 90000 }).catch(() => {});
  await wait(1200);
  const roomCheck = () => S(() => {
    const g = window.__gt, rc = g.roomCam(), P = g.player.pos, c = g.camera.position, V = P.constructor;
    const head = new V(P.x, P.y + 1.35, P.z), d = c.distanceTo(head), dir = c.clone().sub(head).normalize();
    return { wall: rc ? rc.cast(head, dir, d) < d - 0.05 : null, d, fov: g.camera.fov, rig: g.rigs.debug().rig };
  });
  for (const rig of ["follow", "shoulder", "wide", "telephoto"]) {
    let c = await cam(); for (let i = 0; i < 6 && c.rig !== rig; i++) { await key("KeyF"); c = await cam(); }
    await wait(1200);
    const r = await roomCheck();
    ok(`dorm room: ${rig} keeps the room camera (no wall between head and camera)`, r.rig === rig && r.wall === false && r.fov > 60, `fov ${r.fov.toFixed(1)}, camera ${r.d.toFixed(2)} m from the head`);
    if (rig === "follow" || rig === "shoulder") await shot(`${rig}-dorm`);
  }
  // the refusal is ambient feedback (a "low" toast): the HUD drops it while another toast is up or within 4 s of the
  // last one (hud.ts TOAST_GAP), so press only after 4.2 s with no toast at all, then watch for it
  await S(() => { const h = window.__gt.hud, f = h.toast; h.toast = (t, ...a) => /Overhead/.test(t) ? undefined : f.call(h, t, ...a); });
  await S(() => new Promise((res) => {
    const h = window.__gt.hud, t0 = performance.now(); let shown = -1, quiet = t0;
    const iv = setInterval(() => {
      const s = h.toastStats(), now = performance.now();
      if (s.shown !== shown || s.visible || s.queued) { shown = s.shown; quiet = now; }
      if (now - quiet > 4200 || now - t0 > 30000) { clearInterval(iv); res(); }
    }, 100);
  }));
  const seen = p.waitForFunction(() => document.body.innerText.includes("Overhead view works outdoors"), null, { timeout: 5000, polling: 50 }).then(() => true).catch(() => false);
  await key("KeyF"); // telephoto → overhead is skipped indoors (toast) → follow
  const toast = await seen;
  const afterOv = (await cam()).rig;
  ok("Overhead is refused indoors with a toast", toast && afterOv !== "overhead", `rig now ${afterOv}`);
  await key("KeyV"); await wait(1500);
  const fp = await cam(), fr = await roomCheck();
  ok("dorm room: first person at the eyes, avatar hidden", fp.rig === "first" && Math.abs(fp.camY - 1.62) < 0.08 && fp.op === 0, `eye ${fp.camY.toFixed(2)} m, opacity ${fp.op}`);
  await shot("first-dorm");
  await key("KeyV"); await wait(800);
  await S(() => window.__gt.exit());
  await p.waitForFunction(() => !window.__gt.inside() && !window.__gt.doors().transit, null, { timeout: 30000 }).catch(() => {});
  await wait(800);
  const out = await S(() => { const I = window.__gt.player.input; return { min: I.distMin, max: I.distMax, rig: window.__gt.rigs.debug().rig }; });
  ok("outdoors again: the rig's zoom range is back", out.min === 3 && out.max === 40, JSON.stringify(out));
  void fr;

  // ── Settings picker, Reduced motion, persistence ──
  await S(() => window.__gt.extras.phone.open("Settings")); await wait(800);
  const sel = await p.$(".gt-cam-sel");
  if (sel) { await sel.selectOption("telephoto"); await wait(300); }
  ok("Settings picker switches the rig", !!sel && (await cam()).rig === "telephoto");
  await p.click('.gt-cam-set [data-rm="on"]').catch(() => {}); await wait(300);
  await S(() => window.__gt.extras.phone.close());
  // a frame must have run since the key (the rig blends in its per-frame update): a fixed 120 ms can pass without one
  // while a software-GL box streams
  await key("KeyF"); await wait(120); await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const rm = await cam();
  ok("Reduced motion: switching is an instant cut, no speed lens kick", rm.reduced && rm.t === 1 && rm.speedFov === 0 && rm.rig === "overhead", `rig ${rm.rig}, blend ${rm.t}, kick ${rm.speedFov}`);
  await key("KeyF"); await wait(200); // → follow
  await key("KeyF"); await wait(200); // → shoulder
  await p.reload({ timeout: 120000 });
  // (a returning open-world player goes straight back in; the card only if it asks again)
  await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt?.rigs, null, { timeout: 120000 });
  if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
  await p.waitForFunction(() => window.__gt && window.__gt.rigs, null, { timeout: 240000 }).catch(() => {});
  await wait(1500);
  const re = await cam();
  ok("the rig and Reduced motion persist across a reload", re.rig === "shoulder" && re.reduced, `rig ${re.rig}, reduced ${re.reduced}`);
  await S(() => { window.__gt.rigs.setReduce("auto"); window.__gt.rigs.set("follow"); });

  // ── Story Mode: rigs work; a cutscene shows the avatar even in first person ──
  await S(() => { const st = window.__gt.extras.story; st.setMode("story"); st.s.intro = true; st.s.tut = "done"; st.dev.jump("y1f_convo", 0); });
  // let the story settle (a card it opens freezes the player like a cutscene): take the default on any card
  for (let i = 0; i < 6 && (await S(() => window.__gt.player.frozen || (window.__gt.extras.story.dev.current()?.overlays ?? 0) > 0)); i++) { await p.click(".sy-card button, .sy-card [data-a], .sy-title", { timeout: 1500 }).catch(() => {}); await wait(1200); }
  await key("KeyF"); await wait(600);
  ok("Story Mode: F still switches rigs", (await cam()).rig === "shoulder");
  await key("KeyV");
  const inFp = await settle();
  await S(() => { window.__gt.player.frozen = true; }); // what a Story cutscene does (freeze + its own shot)
  const cut = await settle();
  await key("KeyF"); await wait(200);
  const cutKey = (await cam()).rig;
  await S(() => { window.__gt.player.frozen = false; window.__gt.player.snapCamera(); });
  const back = await settle();
  ok("cutscene overrides the rig: avatar drawn, keys ignored, first person resumes after", inFp.op === 0 && cut.op > 0.9 && cut.first === 0 && cutKey === "first" && back.first > 0.99 && back.op === 0,
    `${JSON.stringify(inFp)} | fp opacity ${inFp.op} → cutscene ${cut.op} (first ${cut.first}), key during cutscene → ${cutKey}, after ${back.first}`);
  await S(() => { window.__gt.rigs.set("follow"); window.__gt.extras.story.setMode("free"); });

  ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  const failed = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAILED: ${failed.join("; ")}` : "ALL PASS");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();

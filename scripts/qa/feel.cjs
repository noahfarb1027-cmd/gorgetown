#!/usr/bin/env node
// A1/A2/A5/A6 movement feel (docs/GAME-AUDIT.md), deterministic: every check runs Player.tick at fixed steps inside one
// page.evaluate (no page frames in between), so the numbers are the same on any machine. Each item's URL kill switch
// (?nobuffer ?oldjump ?oldslope ?oldcam) is flipped at runtime through window.__feel (feel.ts) for the before numbers.
// Usage: node scripts/qa/feel.cjs [base=http://localhost:4822]   (a `vite build -c vite.qa.config.ts --mode qa` build)
const { chromium } = require("playwright");
const base = (process.argv[2] || "http://localhost:4822").replace(/\/$/, "");
const PROBE = process.env.PROBE;
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 960, height: 600 } });
  const results = {}; const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const S = (f, a) => p.evaluate(f, a);
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); });
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.hasInteriors() && window.__feel, null, { timeout: 240000 }).then(() => true).catch(() => false));
  // shared helpers, installed once: run(n, dt, each) ticks the player n times at a fixed dt
  await S(() => {
    const g = window.__gt, P = g.player, I = P.input;
    if (g.gorge) g.gorge.settings.on = false; // the plain moves (gorge double jump tested by gorge_mode.cjs)
    window.__f = {
      set(o) { Object.assign(window.__feel, { buffer: true, arc: true, slope: true, cam: true }, o); },
      at(x, z, ry) { I.keys.clear(); I.setScooter(false); I.jumpPressed = false; g.tp(x, z); P.vel.set(0, 0, 0); P.face(ry, 0.3); g.world.resetSweep?.(); for (let i = 0; i < 30; i++) P.tick(1 / 60); },
      run(n, dt, each) { for (let i = 0; i < n; i++) { if (each && each(i) === false) return i; P.tick(dt); } return n; },
    };
  });
  if (PROBE) { console.log(JSON.stringify(await S(new Function("return (" + PROBE + ")()")), null, 1)); await b.close(); return; }
  // the scenarios (in-page). The world streams detail around the player, so each one is first visited for a moment
  // (place + wait), then measured with the new and the old switches back to back on the same loaded ground.
  await S(() => {
    const g = window.__gt, P = g.player, I = P.input, F = window.__f;
    const KERB = [-97, -257, 0], FLAT = [18, -449.6, -Math.PI / 2];
    // A1 coyote: walk off a 0.36 m terrace step (heading -z), press k ticks (1/60 s) after the tick the feet left
    const offKerb = (k) => {
      F.at(...KERB); I.keys.add("KeyW");
      const left = F.run(240, 1 / 60, () => P.grounded);
      F.run(k - 1, 1 / 60);
      I.jumpPressed = true; I.keys.add("Space"); P.tick(1 / 60); I.keys.clear();
      return { left, jumped: P.vel.y > 3 };
    };
    // dt: the tick (1/60 s, or 0.05 s = the clamped step of a slow phone / headless run at a few fps)
    const jump = (hold, pressAt, dt = 1 / 60) => {
      F.at(...FLAT); const y0 = P.pos.y; let top = 0, air = 0, takeoffs = 0, landT = -1, gr = P.grounded;
      I.jumpPressed = true; if (hold) I.keys.add("Space");
      for (let i = 0; i < Math.round(2 / dt); i++) {
        if (i === pressAt) I.jumpPressed = true;
        P.tick(dt);
        if (gr && !P.grounded && P.vel.y > 3) takeoffs++;
        if (!P.grounded && takeoffs === 1) air++;
        if (P.grounded && !gr && landT < 0) landT = i;
        gr = P.grounded; top = Math.max(top, P.pos.y - y0);
      }
      I.keys.clear(); return { top: +top.toFixed(3), air: +(air * dt).toFixed(3), landT, takeoffs };
    };
    // A5: the scooter at 20 m/s from `back` m before (x, z) along heading ry; airborne ticks
    const ride = (x, z, ry, back) => {
      const fx = -Math.sin(ry), fz = -Math.cos(ry); F.at(x - fx * back, z - fz * back, ry); I.setScooter(true); I.keys.add("KeyW");
      P.vel.set(fx * 20, 0, fz * 20); let airF = 0;
      F.run(Math.round(((back + 8) / 20) * 60), 1 / 60, () => { if (!P.grounded) airF++; });
      I.keys.clear(); I.setScooter(false); return airF;
    };
    // A6: zoom out standing still, camera after 0.2 s at a fixed step
    const cam = (dt) => { F.at(...FLAT); I.dist = 5.2; F.run(60, 1 / 60); I.dist = 12; F.run(Math.round(0.2 / dt), dt); const c = g.camera.position.clone(); I.dist = 5.2; return c; };
    window.__sc = {
      kerb: { at: KERB, run() { const out = { left: offKerb(5).left, coyote83: offKerb(5).jumped }; let w = 0; for (let k = 1; k <= 12; k++) { if (offKerb(k).jumped) w = k; else break; } out.coyoteMs = Math.round((w * 1000) / 60); return out; } },
      flat: { at: FLAT, run() { const held = jump(true), tap = jump(false); F.at(...FLAT); const c30 = cam(1 / 30), c60 = cam(1 / 60); return { held, tap, held20: jump(true, -1, 0.05), tap20: jump(false, -1, 0.05), buffered: jump(true, held.landT - 6).takeoffs, camDiff: +c30.distanceTo(c60).toFixed(4) }; } },
      // the steep hillside crests at the west edge (a flat top, then a grade of ~1.6) and a 0.36 m terrace step
      crest: { at: [-683.4 + 10.6, 216.6 + 10.6, 0.79], run: () => ({ crestAir: ride(-683.4, 216.6, 0.79, 15) }) },
      crest2: { at: [-614.4 + 10.6, -664.4 + 10.6, 0.79], run: () => ({ crest2Air: ride(-614.4, -664.4, 0.79, 15) }) },
      step: { at: [-97, -244.5, 0], run: () => ({ stepAir: ride(-97, -259.5, 0, 15) }) },
    };
  });
  const NEW = {}, OLD = {};
  for (const k of ["kerb", "flat", "crest", "crest2", "step"]) {
    await S((k) => window.__f.at(...window.__sc[k].at), k);
    await p.waitForTimeout(2500); // let the ground around it stream in (page frames run here)
    const r = await S((k) => { const F = window.__f, sc = window.__sc[k]; F.set({}); const n = sc.run(); F.set({ buffer: false, arc: false, slope: false, cam: false }); const o = sc.run(); F.set({}); return [n, o]; }, k);
    Object.assign(NEW, r[0]); Object.assign(OLD, r[1]);
  }
  console.log("new:", JSON.stringify(NEW)); console.log("old:", JSON.stringify(OLD));
  ok("kerb: walked off the step", NEW.left < 240 && OLD.left < 240, `${NEW.left} ticks`);
  ok("A1 coyote: jump pressed 83 ms after walking off works", NEW.coyote83, `window ${NEW.coyoteMs} ms`);
  ok("A1 ?nobuffer: the same late press does nothing", !OLD.coyote83 && OLD.coyoteMs === 0);
  ok("A1 buffer: press 100 ms before landing jumps on landing", NEW.buffered === 2, `${NEW.buffered} take-offs`);
  ok("A1 ?nobuffer: the early press is lost", OLD.buffered === 1, `${OLD.buffered} take-offs`);
  ok("A2 tap jump is lower than a held jump", NEW.tap.top < NEW.held.top - 0.15, `tap ${NEW.tap.top} m / held ${NEW.held.top} m`);
  ok("A2 held jump reaches >= 0.7 m", NEW.held.top >= 0.7, `${NEW.held.top} m, airtime ${NEW.held.air} s (old ${OLD.held.top} m, ${OLD.held.air} s)`);
  ok("A2 ?oldjump: tap = hold", OLD.tap.top === OLD.held.top);
  // the arc must not depend on the frame rate (headless runs and slow phones step 0.05 s): same apex, same airtime
  ok("A2 held jump: same apex at 20 and 60 fps", Math.abs(NEW.held20.top - NEW.held.top) < 0.02, `${NEW.held20.top} / ${NEW.held.top} m`);
  ok("A2 tap hop: same apex at 20 and 60 fps", Math.abs(NEW.tap20.top - NEW.tap.top) < 0.02, `${NEW.tap20.top} / ${NEW.tap.top} m`);
  ok("A2 held jump: same airtime at 20 and 60 fps", Math.abs(NEW.held20.air - NEW.held.air) < 0.06, `${NEW.held20.air} / ${NEW.held.air} s`);
  ok("A5 scooter stays grounded over the crest", NEW.crestAir === 0 && NEW.crest2Air === 0, `air frames ${NEW.crestAir}/${NEW.crest2Air} (old ${OLD.crestAir}/${OLD.crest2Air})`);
  ok("A5 ?oldslope: the crest launched it", OLD.crest2Air > 0);
  ok("A5 a terrace step still drops the scooter", NEW.stepAir > 0, `${NEW.stepAir} air frames`);
  ok("A6 camera matches at 30 vs 60 fps", NEW.camDiff < 0.01, `${NEW.camDiff} m apart (old ${OLD.camDiff} m)`);
  // the URL kill switches themselves (feel.ts reads them at load)
  const p2 = await b.newPage();
  await p2.goto(base + "/?nobuffer&oldjump&oldslope&oldcam&intro=0&story=0", { timeout: 120000 });
  const fl = await p2.waitForFunction(() => window.__feel, null, { timeout: 120000 }).then((h) => h.jsonValue()).catch(() => null);
  ok("URL switches turn every item off", fl && !fl.buffer && !fl.arc && !fl.slope && !fl.cam, JSON.stringify(fl));
  await b.close();
  const bad = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(bad.length ? `FAIL: ${bad.join(", ")}` : "ALL OK"); process.exit(bad.length ? 1 : 0);
})();

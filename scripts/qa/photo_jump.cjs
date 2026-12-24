#!/usr/bin/env node
/**
 * Jump take-off anticipation, the mantle's jump buffer and photo mode's free camera (docs/GAME-AUDIT.md rows
 * "Animation principles", "Animation cancelling", "Photo mode"):
 *   1. a jump still leaves the ground on the press's own frame (no input lag), and the avatar starts it from a crouch
 *      (avatar.ts dbg.antic) that is gone again after ~0.1 s
 *   2. a jump pressed near the end of a mantle (moves/gorge.ts) lets the climb finish — the player stands on top,
 *      grounded — and only then jumps; one pressed early in the climb is dropped (no stale jump after it)
 *   3. photo mode (camera/photocam.ts, ui/photomode.ts), desktop: P opens it with the HUD hidden and the view unchanged;
 *      the move keys / Q / E move the camera and not the player; drag orbits, the wheel zooms; the camera stays within
 *      25 m of the player, out of buildings and above the ground; campus keys (map, shoulder) do nothing meanwhile;
 *      P shoots (the photo sheet), closing it comes back; Esc leaves (no Settings), the gameplay camera returns;
 *      no key bound twice (keymap.duplicates())
 *   4. photo mode on a phone (touch): the Photograph button opens it, one finger orbits, two fingers move and pinch
 *      zooms, the shutter bar is on screen, the shutter takes the photo, Done leaves
 * Waits on game time / conditions, not wall-clock sleeps (software GL runs ~2 fps).
 * Usage: node scripts/qa/photo_jump.cjs [base=http://localhost:4961]   (a `vite build --mode qa` build)
 */
const { chromium } = require("playwright");
const path = require("path");
const base = (process.argv[2] || "http://localhost:4961").replace(/\/$/, "");
const OUT = require("./lib/docs.cjs").shotsDir("photo_jump");
const results = {}; const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
const ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

async function boot(ctx) {
  const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  p.on("pageerror", (e) => { results[`no page error: ${e.message.slice(0, 60)}`] = false; console.log("[pageerror]", e.message.slice(0, 200)); });
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0", { timeout: 120000 });
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); });
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no");
  const up = await p.waitForFunction(() => window.__gt && window.__gt.gorge && window.__gt.photoCam && window.__gt.hasInteriors(), null, { timeout: 240000 }).then(() => true).catch(() => false);
  await p.evaluate(() => document.querySelector('.gt-creator-card [data-a="done"]')?.click());
  return { p, up };
}
const helpers = (p) => {
  const S = (f, a) => p.evaluate(f, a);
  /** `s` seconds of game time (the loop's dt is min(50 ms, frame time)). */
  const sim = (s) => S((s) => new Promise((res) => { let acc = 0, last = performance.now(); const f = (now) => { acc += Math.min(0.05, (now - last) / 1000); last = now; if (acc >= s) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), s);
  const until = (f, a, ms = 60000) => p.waitForFunction(f, a, { timeout: ms, polling: "raf" }).then(() => true).catch(() => false);
  return { S, sim, until };
};

(async () => {
  const b = await chromium.launch({ args: ARGS });
  // ───────────────────────── desktop ─────────────────────────
  {
    const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
    const { p, up } = await boot(ctx);
    const { S, sim, until } = helpers(p);
    ok("world loads (desktop)", up);
    // a flat open spot on the Arts Quad
    await S(() => { window.__gt.tp(-30, -230); }); await sim(1.5);
    await until(() => window.__gt.player.grounded);

    // ── 1. take-off anticipation ──
    const jt = await S(() => new Promise((res) => {
      const P = window.__gt.player, A = P.avatar, o = { pressFrame: -1, liftFrame: -1, frames: 0, antic: [], vy0: 0 };
      addEventListener("keydown", (e) => { if (e.code === "Space" && o.pressFrame < 0) o.pressFrame = o.frames; }, { capture: true, once: true });
      let t = 0, last = performance.now();
      const f = (now) => {
        o.frames++;
        if (o.pressFrame >= 0) {
          t += Math.min(0.05, (now - last) / 1000);
          if (o.liftFrame < 0 && !P.grounded && P.vel.y > 0) { o.liftFrame = o.frames; o.vy0 = P.vel.y; }
          if (o.liftFrame >= 0) o.antic.push({ t: +t.toFixed(3), w: +A.dbg.antic.toFixed(2), st: A.dbg.state });
        }
        last = now;
        if (o.liftFrame >= 0 && t > 0.3) return res(o);
        if (o.frames > 400) return res(o);
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
      setTimeout(() => dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " " })), 50);
      setTimeout(() => dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " " })), 600);
    }));
    const lag = jt.liftFrame - jt.pressFrame;
    ok("jump leaves the ground on the first frame after the press (no added input lag)", jt.liftFrame >= 0 && lag <= 2 && jt.vy0 > 4, `press frame ${jt.pressFrame}, airborne frame ${jt.liftFrame}, vy ${jt.vy0.toFixed(2)}`);
    const a0 = jt.antic[0]?.w ?? 0, late = jt.antic.filter((a) => a.t > 0.12);
    ok("take-off starts from a crouch (anticipation pose) on the take-off frame", a0 >= 0.5 && jt.antic[0]?.st === "takeoff", JSON.stringify(jt.antic.slice(0, 3)));
    ok("the crouch is gone after ~0.1 s", late.length > 0 && late.every((a) => a.w === 0), `${late.length} later frames, max ${Math.max(0, ...late.map((a) => a.w))}`);
    await until(() => window.__gt.player.grounded); await sim(0.6);

    // ── 2. the mantle's jump buffer (a scripted climb onto the spot 1 m ahead) ──
    const mantle = (pressAt) => S((pressAt) => new Promise((res) => {
      const g = window.__gt, P = g.player, G = g.gorge, fx = -Math.sin(P.ry), fz = -Math.cos(P.ry);
      const x1 = P.pos.x + fx, z1 = P.pos.z + fz, y1 = g.world.floorAt(x1, z1, P.pos.y + 1);
      G.mantle = { x0: P.pos.x, y0: P.pos.y, z0: P.pos.z, x1, y1, z1, t: 0, v: 0 };
      const j0 = G.stats.mantleJumps, o = { log: [], pressedAt: null, doneFrame: -1, liftFrame: -1, endPos: null, j: 0 };
      let n = 0, t = 0, last = performance.now(), sent = false;
      const f = (now) => {
        n++; t += Math.min(0.05, (now - last) / 1000); last = now;
        const M = G.mantle;
        if (M && !sent && M.t >= pressAt) { sent = true; o.pressedAt = +M.t.toFixed(2); dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " " })); setTimeout(() => dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " " })), 400); }
        if (!M && o.doneFrame < 0) { o.doneFrame = n; o.endPos = { dx: Math.hypot(P.pos.x - x1, P.pos.z - z1), dy: P.pos.y - y1, grounded: P.grounded, vy: P.vel.y }; }
        if (o.doneFrame >= 0 && o.liftFrame < 0 && !P.grounded && P.vel.y > 1) o.liftFrame = n;
        o.log.push(`${M ? "M" + M.t.toFixed(2) : P.grounded ? "g" : "a"}`);
        if ((o.doneFrame >= 0 && t > 1.4) || n > 600) { o.j = G.stats.mantleJumps - j0; o.log = o.log.slice(0, 24).join(" "); return res(o); }
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    }), pressAt);
    const late1 = await mantle(0.62);
    ok("a jump pressed late in a mantle: the climb finishes first (on top, grounded)", late1.doneFrame > 0 && late1.endPos && late1.endPos.dx < 0.05 && Math.abs(late1.endPos.dy) < 0.05 && late1.endPos.grounded, `pressed at t=${late1.pressedAt}; ${JSON.stringify(late1.endPos)}; ${late1.log}`);
    ok("…then the buffered jump fires from the top", late1.liftFrame > late1.doneFrame && late1.liftFrame - late1.doneFrame <= 2 && late1.j === 1, `finished frame ${late1.doneFrame}, airborne frame ${late1.liftFrame}, buffered ${late1.j}`);
    await until(() => window.__gt.player.grounded); await sim(0.6);
    const early = await mantle(0.12);
    ok("a jump pressed early in a mantle is dropped (no stale jump after the climb)", early.doneFrame > 0 && early.endPos?.grounded && early.liftFrame < 0 && early.j === 0, `pressed at t=${early.pressedAt}; ${early.log}`);
    await until(() => window.__gt.player.grounded); await sim(0.5);

    // ── 3. photo mode, desktop ──
    await p.mouse.move(480, 300);
    const before = await S(() => ({ cam: window.__gt.camera.position.toArray(), pl: window.__gt.player.pos.toArray(), side: window.__gt.rigs.side }));
    await p.keyboard.press("KeyP");
    const opened = await until(() => window.__gt.photoCam.active && document.querySelector(".gt-pm") && document.body.classList.contains("gt-shooting"), null, 20000);
    await sim(0.2);
    const st0 = await S(() => ({ ...window.__gt.photoCam.state(), hud: getComputedStyle(document.querySelector(".gt-hud .gt-top")).visibility, joy: !!document.querySelector(".gt-pm-shoot") }));
    const jump = Math.hypot(st0.cam[0] - before.cam[0], st0.cam[1] - before.cam[1], st0.cam[2] - before.cam[2]);
    ok("P opens photo mode: free camera on, HUD hidden, shutter shown", opened && st0.hud === "hidden" && st0.joy);
    ok("entering photo mode keeps the view where it was", jump < 0.6, `camera moved ${jump.toFixed(2)} m`);
    await p.screenshot({ path: path.join(OUT, "photo-mode-desktop.png") });
    const hold = async (code, s) => { await p.keyboard.down(code); await sim(s); await p.keyboard.up(code); };
    const f0 = (await S(() => window.__gt.photoCam.state())).focus;
    await hold("KeyW", 1.2);
    const s1 = await S(() => ({ ...window.__gt.photoCam.state(), pl: window.__gt.player.pos.toArray() }));
    const fmove = Math.hypot(s1.focus[0] - f0[0], s1.focus[2] - f0[2]), pmove = Math.hypot(s1.pl[0] - before.pl[0], s1.pl[2] - before.pl[2]);
    ok("W moves the photo camera, not the player", fmove > 2 && pmove < 0.1, `focus ${fmove.toFixed(2)} m, player ${pmove.toFixed(3)} m`);
    await hold("KeyE", 0.8);
    const s2 = await S(() => window.__gt.photoCam.state());
    await hold("KeyQ", 0.8);
    const s3 = await S(() => ({ ...window.__gt.photoCam.state(), side: window.__gt.rigs.side }));
    ok("E raises and Q lowers the camera (Q does not swap the shoulder)", s2.focus[1] > s1.focus[1] + 1.5 && s3.focus[1] < s2.focus[1] - 1.5 && s3.side === before.side, `y ${s1.focus[1].toFixed(2)} → ${s2.focus[1].toFixed(2)} → ${s3.focus[1].toFixed(2)}`);
    await p.mouse.move(480, 300); await p.mouse.down(); for (let i = 1; i <= 6; i++) await p.mouse.move(480 + i * 25, 300 + i * 6); await p.mouse.up();
    const s4 = await S(() => window.__gt.photoCam.state());
    ok("mouse drag orbits", Math.abs(s4.yaw - s3.yaw) > 0.4 && s4.pitch !== s3.pitch, `yaw ${s3.yaw.toFixed(2)} → ${s4.yaw.toFixed(2)}, pitch ${s3.pitch.toFixed(2)} → ${s4.pitch.toFixed(2)}`);
    await p.mouse.wheel(0, 400); await sim(0.1);
    const s5 = await S(() => window.__gt.photoCam.state());
    ok("the wheel moves the camera out", s5.dist > s4.dist * 1.3, `${s4.dist.toFixed(2)} → ${s5.dist.toFixed(2)} m`);
    await p.keyboard.press("KeyM"); await sim(0.3);
    ok("campus keys do nothing in photo mode (M: no map)", await S(() => !document.querySelector(".gt-hud.has-sheet") && window.__gt.photoCam.active));
    // fly far with Shift: clamped to 25 m; watch every frame for out-of-radius, inside a building or under the ground
    const watch = () => S(() => { const g = window.__gt, B = g.world.buildings, o = window.__pmw = { frames: 0, maxR: 0, inside: 0, under: 0, stop: false };
      const f = () => { const c = g.camera.position, s = g.photoCam.state(); o.frames++; o.maxR = Math.max(o.maxR, s.fromHead);
        const bb = B.nearest(c.x, c.z, 0.01); if (bb && bb.solid && bb.rec.kind !== "bridge" && c.y < (bb.rec.top ?? 1e9) - 0.5 && !bb.walkTop) o.inside++;
        if (c.y < g.world.terrain.heightAt(c.x, c.z) + 0.3) o.under++;
        if (!o.stop) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const unwatch = () => S(() => { window.__pmw.stop = true; return window.__pmw; });
    await watch();
    await p.keyboard.down("ShiftLeft"); await hold("KeyW", 3); await hold("KeyQ", 1.5); await p.keyboard.up("ShiftLeft");
    await p.mouse.wheel(0, 2000); await sim(0.3);
    const w1 = await unwatch();
    ok("the camera stays within 25 m of the player", w1.maxR <= 25.05 && w1.frames > 3, `max ${w1.maxR.toFixed(2)} m over ${w1.frames} frames`);
    ok("…above the ground", w1.under === 0, `${w1.under} frames under`);
    // into a building: stand in front of Uris Library's door, aim the camera at it and drive in
    await p.keyboard.press("Escape"); await until(() => !window.__gt.photoCam.active);
    await S(() => { const B = window.__gt.world.buildings, u = B.list.find((q) => /uris library/i.test(q.facts?.name ?? q.rec.name ?? "")); if (u) window.__gt.host.goTo(u.rec.id); });
    await sim(2.5); await until(() => window.__gt.player.grounded);
    await p.keyboard.press("KeyP"); await until(() => window.__gt.photoCam.active);
    await S(() => { const g = window.__gt, P = g.player, B = g.world.buildings, u = B.list.find((q) => /uris library/i.test(q.facts?.name ?? q.rec.name ?? "")); if (u) g.photoCam.yaw = Math.atan2(-(u.cx - P.pos.x), -(u.cz - P.pos.z)); g.photoCam.pitch = 0.1; });
    await watch();
    await p.keyboard.down("ShiftLeft"); await hold("KeyW", 2.5); await hold("KeyQ", 1); await p.keyboard.up("ShiftLeft");
    for (const dy of [-600, 900]) { await p.mouse.wheel(0, dy); await sim(0.4); }
    const w2 = await unwatch();
    ok("the camera never goes inside a building (driven at Uris Library)", w2.inside === 0 && w2.under === 0 && w2.frames > 3, `${w2.inside} frames inside, ${w2.under} under ground, ${w2.frames} frames`);
    await p.screenshot({ path: path.join(OUT, "photo-mode-wall.png") });
    // shoot: the sheet, then back to photo mode
    await p.keyboard.press("KeyP");
    const sheet = await until(() => document.querySelector(".gt-photo") && document.querySelector(".gt-pm")?.hidden, null, 30000);
    ok("P in photo mode takes the photograph (preview sheet)", sheet);
    await p.screenshot({ path: path.join(OUT, "photo-mode-sheet.png") });
    await p.keyboard.press("Escape");
    const back = await until(() => !document.querySelector(".gt-photo") && document.querySelector(".gt-pm") && !document.querySelector(".gt-pm").hidden && window.__gt.photoCam.active, null, 20000);
    ok("closing the sheet comes back to photo mode", back);
    await p.keyboard.press("Escape");
    const left = await until(() => !window.__gt.photoCam.active && !document.querySelector(".gt-pm") && !document.body.classList.contains("gt-shooting"), null, 20000);
    await sim(0.6);
    const after = await S(() => ({ set: !document.querySelector(".gt-set")?.hidden, hud: getComputedStyle(document.querySelector(".gt-hud .gt-top")).visibility, cam: window.__gt.camera.position.toArray(), head: [window.__gt.player.pos.x, window.__gt.player.pos.y + 1.45, window.__gt.player.pos.z] }));
    const back2 = Math.hypot(after.cam[0] - after.head[0], after.cam[1] - after.head[1], after.cam[2] - after.head[2]);
    ok("Esc leaves photo mode (no Settings sheet), the HUD and the gameplay camera return", left && !after.set && after.hud === "visible" && back2 < 12, `camera ${back2.toFixed(1)} m from the head`);
    ok("one key, one meaning: keymap.duplicates() is empty", (await S(() => window.__gt.settings.keymap.duplicates())).length === 0);
    await ctx.close();
  }
  // ───────────────────────── phone ─────────────────────────
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const { p, up } = await boot(ctx);
    const { S, sim, until } = helpers(p);
    ok("world loads (phone)", up);
    await S(() => { window.__gt.tp(-30, -230); }); await sim(1.5);
    await p.locator('.gt-hud [data-a="photo"]').tap();
    const opened = await until(() => window.__gt.photoCam.active && document.querySelector(".gt-pm.is-touch"), null, 20000);
    await sim(0.2);
    const lay = await S(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect().toJSON(); return { shoot: r(".gt-pm-shoot"), done: r('.gt-pm [data-a="done"]'), reset: r('.gt-pm [data-a="reset"]'), joy: document.querySelector(".joy") ? getComputedStyle(document.querySelector(".joy")).visibility : "none", W: innerWidth, H: innerHeight,
      others: [...document.querySelectorAll("#ui > :not(.gt-pm):not(.gt-hud)")].filter((e) => !e.hidden && getComputedStyle(e).visibility === "visible" && e.getBoundingClientRect().width > 0).map((e) => e.className), tag: window.__gt.player.avatar.tag?.visible ?? false }; });
    const inside = (q) => q && q.left >= 0 && q.top >= 0 && q.right <= lay.W && q.bottom <= lay.H;
    const over = (a, c) => a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom;
    ok("phone: the Photograph button opens photo mode, the joystick hides", opened && lay.joy !== "visible", `joystick ${lay.joy}`);
    ok("phone: other overlays (tips card) step aside and the name tag is off in photo mode", lay.others.length === 0 && lay.tag === false, JSON.stringify(lay.others));
    ok("phone: shutter, Reset and Done on screen, not overlapping, ≥ 44 px", inside(lay.shoot) && inside(lay.done) && inside(lay.reset) && !over(lay.shoot, lay.done) && !over(lay.shoot, lay.reset) && lay.shoot.width >= 44 && lay.done.height >= 44, JSON.stringify({ shoot: [lay.shoot.left, lay.shoot.top, lay.shoot.width], done: [lay.done.left, lay.done.top] }));
    await p.screenshot({ path: path.join(OUT, "photo-mode-phone.png") });
    const cdp = await ctx.newCDPSession(p);
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
    const s0 = await S(() => window.__gt.photoCam.state());
    await touch("touchStart", [[195, 420]]); for (let i = 1; i <= 6; i++) { await touch("touchMove", [[195 + i * 22, 420 + i * 5]]); } await touch("touchEnd", []);
    await sim(0.1);
    const s1 = await S(() => window.__gt.photoCam.state());
    ok("phone: one-finger drag orbits", Math.abs(s1.yaw - s0.yaw) > 0.4, `yaw ${s0.yaw.toFixed(2)} → ${s1.yaw.toFixed(2)}`);
    // two fingers: drag together (move), then spread (pinch → closer)
    await touch("touchStart", [[150, 420], [240, 420]]); for (let i = 1; i <= 6; i++) await touch("touchMove", [[150, 420 + i * 30], [240, 420 + i * 30]]); await touch("touchEnd", []);
    await sim(0.1);
    const s2 = await S(() => window.__gt.photoCam.state());
    const moved = Math.hypot(s2.focus[0] - s1.focus[0], s2.focus[2] - s1.focus[2]);
    ok("phone: two-finger drag moves the camera", moved > 1 && Math.abs(s2.yaw - s1.yaw) < 0.01, `focus ${moved.toFixed(2)} m`);
    await touch("touchStart", [[175, 420], [215, 420]]); for (let i = 1; i <= 6; i++) await touch("touchMove", [[175 - i * 18, 420], [215 + i * 18, 420]]); await touch("touchEnd", []);
    await sim(0.1);
    const s3 = await S(() => window.__gt.photoCam.state());
    ok("phone: pinch out brings the camera closer", s3.dist < s2.dist * 0.6, `${s2.dist.toFixed(2)} → ${s3.dist.toFixed(2)} m`);
    await p.locator(".gt-pm-shoot").tap();
    ok("phone: the shutter takes the photograph", await until(() => document.querySelector(".gt-photo"), null, 30000));
    await p.locator('.gt-photo [data-a="close"]').tap();
    await until(() => !document.querySelector(".gt-photo") && !document.querySelector(".gt-pm").hidden, null, 20000);
    await p.locator('.gt-pm [data-a="done"]').tap();
    ok("phone: Done leaves photo mode and the controls return", await until(() => !window.__gt.photoCam.active && !document.querySelector(".gt-pm") && getComputedStyle(document.querySelector(".joy")).visibility === "visible", null, 20000));
    await ctx.close();
  }
  await b.close();
  const bad = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(bad.length ? `FAIL: ${bad.join(", ")}` : "ALL OK"); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

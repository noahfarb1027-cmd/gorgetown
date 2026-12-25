#!/usr/bin/env node
/**
 * Gorge mode bot (client/src/moves/gorge.ts, docs/REFERENCE_SSIM.md §f):
 *   - off by default: G / X / R and a second Space in the air do nothing (normal jump height, nothing counted)
 *   - turned on through Phone → Settings → Gorge mode
 *   - double jump clears more than a single jump; tower hop (hold R ~1 s) reaches 8–9.3 m
 *   - Gorge glider from the top of Libe Slope to its foot without touching the ground (≥ 100 m, ≥ 15 m lower)
 *   - slope slide down Libe Slope beats the sprint speed
 *   - ledge mantle onto a 0.45–1.6 m ledge found near Uris Library / the Arts Quad
 *   - building collisions stay sane: a tower hop and a glide pushed into a building never end up inside its footprint
 *   - horizontal speed stays under the server's 26 m/s cap during every move
 *   - forced off in Story Mode (G toasts why); on in the open world (no account needed)
 * Screenshots: docs/screens/gorge-*.png.  Usage: node scripts/qa/gorge_mode.cjs [base=http://localhost:4531]
 */
const { chromium } = require("playwright");
const path = require("path");
const base = (process.argv[2] || "http://localhost:4531").replace(/\/$/, "");
const DOCS = require("./lib/docs.cjs").shotsDir("gorge_mode");
/** ONLY=mantle skips the jump / hop / glide / slide checks (quicker reruns). */
const ONLY = process.env.ONLY || "";

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 960, height: 600 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  const results = {}; const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const S = (f, a) => p.evaluate(f, a);
  const wait = (ms) => p.waitForTimeout(ms);
  /** Wait `s` seconds of game time: the loop advances min(50 ms, frame time) per frame, so on software GL a game
   *  second can take several real seconds — every hold and window below is in game time. */
  const sim = (s) => S((s) => new Promise((res) => { let acc = 0, last = performance.now(); const f = (now) => { acc += Math.min(0.05, (now - last) / 1000); last = now; if (acc >= s) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), s);
  const hold = async (code, s) => { await p.keyboard.down(code); await sim(s); await p.keyboard.up(code); };
  const shot = (n) => p.screenshot({ path: path.join(DOCS, `gorge-${n}.png`) });
  /** Record the player every frame for `ms`: height above the floor, grounded, horizontal speed, footprint hits. */
  const record = (ms) => S((ms) => new Promise((res) => {
    const g = window.__gt, P = g.player, B = g.world.buildings, y0 = P.pos.y, x0 = P.pos.x, z0 = P.pos.z;
    let acc = 0, last = performance.now();
    const f0 = g.world.floorAt(x0, z0, y0 + 0.5), o = { groundDrop: 0, maxUp: 0, minClear: Infinity, groundedFrames: 0, frames: 0, maxHs: 0, inside: 0, dist: 0, drop: 0, endClear: 0 };
    const f = () => {
      const fl = g.world.floorAt(P.pos.x, P.pos.z, P.pos.y), clear = P.pos.y - fl;
      o.frames++; o.maxUp = Math.max(o.maxUp, P.pos.y - y0); o.minClear = Math.min(o.minClear, clear); if (P.grounded) o.groundedFrames++;
      o.maxHs = Math.max(o.maxHs, Math.hypot(P.vel.x, P.vel.z));
      const bb = B.nearest(P.pos.x, P.pos.z, 0.01); if (bb && bb.solid && bb.rec.kind !== "bridge" && P.pos.y < (bb.rec.top ?? 1e9) - 0.5 && !bb.walkTop) o.inside++;
      o.dist = Math.hypot(P.pos.x - x0, P.pos.z - z0); o.drop = y0 - P.pos.y; o.endClear = clear; o.groundDrop = f0 - fl;
      const now = performance.now(); acc += Math.min(0.05, (now - last) / 1000); last = now;
      if (acc * 1000 < ms) requestAnimationFrame(f); else res(o);
    };
    requestAnimationFrame(f);
  }), ms);
  const tp = async (x, z, face) => { await S(([x, z, f]) => { window.__gt.tp(x, z); window.__gt.world.resetSweep?.(); if (f) window.__gt.player.faceToward(f.x, f.z, 0.3); }, [x, z, face]); await sim(1); };
  const stats = () => S(() => ({ ...window.__gt.gorge.stats, active: window.__gt.gorge.active, on: window.__gt.gorge.settings.on }));

  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0&nogorge", { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); });
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no"); // "Are you at Cornell?" No → the open world
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.gorge && window.__gt.hasInteriors(), null, { timeout: 240000 }).then(() => true).catch(() => false));
  await wait(2500);

  // Libe Slope: from McGraw Tower, the direction (west-ish) with the biggest steady drop over 220 m. Stand at the tower
  // first so the buildings there have their near colliders (the run-out check below needs them).
  await S(() => { const t = window.__gt.world.buildings.byFac.get("2010T")?.[0]; if (t) window.__gt.tp(t.cx + 20, t.cz); }); await sim(1);
  const libe = await S(() => {
    const g = window.__gt, t = g.world.buildings.byFac.get("2010T")?.[0]; if (!t) return null;
    const H = (x, z) => g.world.terrain.heightAt(x, z), B = g.world.buildings, v = g.player.pos.clone();
    // a body walking the first 14 m down the line must not meet anything solid: features the architecture puts outside
    // a footprint (Uris Library's underground reading-room glass band stands right on the slope's lip west of the tower)
    const blocked = (x, z, dx, dz) => { for (let k = 0; k <= 14; k += 0.5) { const px = x + dx * k, pz = z + dz * k; v.set(px, H(px, pz) + 0.05, pz); g.world.collideAt(v, 0.32); if (Math.hypot(v.x - px, v.z - pz) > 0.05) return true; } return false; };
    let best = null;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      // the slope's lip: the first point past the tower where the ground starts falling ≥ 3 m in 25 m, clear of buildings
      for (let r = 25; r < 120; r += 5) {
        const x = t.cx + dx * r, z = t.cz + dz * r;
        if (B.nearest(x, z, 4)) continue;
        if (H(x, z) - H(x + dx * 25, z + dz * 25) < 3) continue;
        if (blocked(x, z, dx, dz)) continue;
        const drop = H(x, z) - H(x + dx * 220, z + dz * 220);
        if (!best || drop > best.drop) best = { x, z, dx, dz, drop };
        break;
      }
    }
    return best;
  });
  ok("found the top of Libe Slope", !!libe && libe.drop > 20, libe ? `drop ${libe.drop.toFixed(1)} m over 220 m` : "");

  // ── 1. off by default: the keys do nothing ──
  const off0 = await stats();
  ok("Gorge mode is off by default", !off0.on && !off0.active);
  await tp(libe.x - libe.dx * 8, libe.z - libe.dz * 8, { x: libe.x, z: libe.z });
  const offRec = record(2200);
  await p.keyboard.press("Space"); await sim(0.2); await p.keyboard.press("Space"); await p.keyboard.press("KeyG");
  await hold("KeyR", 0.9); await hold("KeyX", 0.3);
  const offR = await offRec, off1 = await stats();
  ok("off: no double jump, glide, hop or slide", offR.maxUp < 0.9 && off1.glides + off1.doubles + off1.hops + off1.slides === 0, `peak ${offR.maxUp.toFixed(2)} m, ${JSON.stringify(off1)}`);

  // ── 2. on through Phone → Settings ──
  await S(() => window.__gt.extras.phone.open("Settings")); await wait(800);
  await p.click('.gt-gorge [data-g="1"]').catch(() => {}); await wait(300);
  const moveRows = await S(() => document.querySelectorAll(".gt-gorge [data-mv]").length);
  await p.screenshot({ path: path.join(DOCS, "gorge-settings.png") });
  await S(() => window.__gt.extras.phone.close()); await wait(400);
  const on = await stats();
  ok("Settings → Gorge mode On (a switch per move)", on.on && on.active && moveRows === 10, `rows ${moveRows / 2}`);

  if (!ONLY || ONLY === "moves") {
    // ── 3. double jump (against a single jump measured the same way) ──
    // (Space held through the jump: a quick tap is a short hop since A2's variable jump height, player.ts JUMP_CUT)
    const sjRec = record(1400); await p.keyboard.down("Space"); const sj = await sjRec; await p.keyboard.up("Space"); await sim(0.5);
    const dRec = record(1800);
    await p.keyboard.down("Space"); await sim(0.22); await p.keyboard.up("Space"); await p.keyboard.press("Space");
    const dR = await dRec;
    ok("double jump clears more than a single jump", dR.maxUp > sj.maxUp + 0.2 && (await stats()).doubles >= 1, `peak ${dR.maxUp.toFixed(2)} m, single ${sj.maxUp.toFixed(2)} m`);
    await sim(0.8);

    // ── 4. tower hop ──
    const hRec = record(4200);
    await hold("KeyR", 1.1);
    await sim(0.9); await shot("hop");
    const hR = await hRec;
    ok("tower hop (hold R ~1 s) reaches 8–9.3 m", hR.maxUp > 8 && hR.maxUp < 9.3, `peak ${hR.maxUp.toFixed(2)} m`);
    await wait(800);

    // ── 5. glider down Libe Slope ──
    // a few metres down from the lip (the top edge has a low wall the run-up would hit)
    await tp(libe.x + libe.dx * 7, libe.z + libe.dz * 7, { x: libe.x + libe.dx * 60, z: libe.z + libe.dz * 60 });
    await p.keyboard.down("ShiftLeft"); await p.keyboard.down("KeyW"); await sim(0.5);
    await p.keyboard.press("Space"); await sim(0.25); await p.keyboard.press("Space"); await sim(0.3);
    await p.keyboard.press("KeyG"); await p.keyboard.up("ShiftLeft");
    await sim(0.2);
    const gRec = record(13000);
    await sim(4); await shot("glide");
    const gR = await gRec;
    await p.keyboard.up("KeyW");
    const gs = await stats();
    console.log(`  glider: ${JSON.stringify(gs)}`);
    ok("Gorge glider: Libe Slope top to its foot without touching the ground", gs.glides >= 1 && gR.groundedFrames === 0 && gR.dist > 100 && gR.groundDrop > 15,
      `${Math.round(gR.dist)} m ahead over ground ${gR.groundDrop.toFixed(1)} m lower (you ${gR.drop.toFixed(1)} m lower), min clearance ${gR.minClear.toFixed(2)} m, grounded frames ${gR.groundedFrames}`);
    ok("glide speed under the server cap", gR.maxHs < 20, `${gR.maxHs.toFixed(1)} m/s`);
    await sim(4);

    // ── 6. slope slide ──  (fold the wing first if the glide hasn't come down yet: a glider ignores X)
    await S(() => { const G = window.__gt.gorge; if (G.gliding) G.stop(); });
    await tp(libe.x + libe.dx * 4, libe.z + libe.dz * 4, { x: libe.x + libe.dx * 60, z: libe.z + libe.dz * 60 });
    await p.keyboard.down("KeyW"); await sim(0.5); await p.keyboard.down("KeyX");
    const sRec = record(4500);
    await sim(2); await shot("slide");
    const sR = await sRec;
    await p.keyboard.up("KeyX"); await p.keyboard.up("KeyW");
    ok("slope slide down Libe Slope beats a sprint (7.8 m/s), under 20 m/s", (await stats()).slides >= 1 && sR.maxHs > 8.5 && sR.maxHs < 20, `top ${sR.maxHs.toFixed(1)} m/s`);
    await sim(1.5);

  }
  // ── 7. ledge mantle near Uris Library / the Arts Quad: candidates where the floor 0.7 m ahead is 0.6–1.5 m higher
  //    (and solid at foot level), tried in turn — a candidate that is really a railing or a deck stops you, no climb ──
  // stand by Uris Library first: building solids, steps and terraces exist only for buildings near the player
  await S(() => { const B = window.__gt.world.buildings, u = B.list.find((q) => /uris library/i.test(q.facts?.name ?? q.rec.name ?? "")); if (u) window.__gt.host.goTo(u.rec.id); });
  await sim(2.5);
  const ledges = await S(() => {
    const g = window.__gt, B = g.world.buildings, W = g.world, V = g.player.pos.constructor, out = [];
    const c = { x: g.player.pos.x, z: g.player.pos.z };
    const pushed = (x, y, z, r) => { const q = new V(x, y, z); W.collideAt(q, r); return Math.hypot(q.x - x, q.z - z) > 0.02; };
    // the same tests the mantle makes (moves/gorge.ts): a ledge 0.6–1.5 m up with room on top, or a low solid with
    // a top (it stops blocking below 1.35 m) and the same ground behind it
    for (let r = 2; r < 70 && out.length < 8; r += 1.5) for (let k = 0; k < 64 && out.length < 8; k++) {
      const a = (k / 64) * Math.PI * 2, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      if (B.nearest(x, z, 0.6) || pushed(x, W.floorAt(x, z, 999) + 0.3, z, 0.35)) continue;
      if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 4)) continue;
      const y = W.floorAt(x, z, 999);
      for (let j = 0; j < 16; j++) {
        const b = (j / 16) * Math.PI * 2, dx = Math.cos(b), dz = Math.sin(b), wx = x + dx * 0.9, wz = z + dz * 0.9;
        if (!pushed(wx, y + 0.35, wz, 0.25)) continue; // something solid at foot level, 0.9 m ahead
        const top = W.floorAt(x + dx * 1.3, z + dz * 1.3, y + 1.6), rise = top - y;
        if (rise >= 0.6 && rise <= 1.5 && Math.abs(W.floorAt(x + dx * 1.65, z + dz * 1.65, top + 0.3) - top) < 0.2 && !pushed(x + dx * 1.65, top + 0.05, z + dz * 1.65, 0.3)) {
          out.push({ x, z, fx: wx, fz: wz, rise, top, y, kind: "ledge" }); break;
        }
        let wall = -1; for (let hh = 0.35; hh <= 1.36; hh += 0.15) if (!pushed(wx, y + hh, wz, 0.25)) { wall = hh + 0.25; break; }
        const fb = W.floorAt(x + dx * 2.0, z + dz * 2.0, y + 0.5);
        if (wall >= 0.6 && Math.abs(fb - y) < 0.5 && !pushed(x + dx * 2.0, fb + 0.05, z + dz * 2.0, 0.3)) { out.push({ x, z, fx: wx, fz: wz, rise: wall, top: y + wall, y, kind: "wall" }); break; }
      }
    }
    return out;
  });
  let mantled = null;
  for (const L of ledges) {
    await tp(L.x, L.z, { x: L.fx, z: L.fz });
    const m0 = (await stats()).mantles;
    // walk in until the climb starts (then let go: walking on could carry you through a door)
    await p.keyboard.down("KeyW");
    for (let t = 0; t < 2.2; t += 0.1) { await sim(0.1); if ((await stats()).mantles > m0) break; }
    await p.keyboard.up("KeyW"); await sim(0.7);
    const m1 = await S((L) => { const g = window.__gt, P = g.player.pos, q = P.clone(); q.y += 0.3; g.world.collideAt(q, 0.3);
      return { inside: !!g.inside(), y: P.y, m: g.gorge.stats.mantles, moved: Math.hypot(P.x - L.x, P.z - L.z), free: Math.hypot(q.x - P.x, q.z - P.z) < 0.03, rise: g.gorge.probe?.rise ?? 0 }; }, L);
    const diag = await S(() => { const g = window.__gt, P = g.player, fx = -Math.sin(P.ry), fz = -Math.cos(P.ry), out = [];
      for (let h = 0.35; h < 4; h += 0.3) { const q = P.pos.clone(); q.x += fx * 0.55; q.z += fz * 0.55; q.y += h; const x0 = q.x, z0 = q.z; g.world.collideAt(q, 0.25); out.push(Math.hypot(q.x - x0, q.z - z0) > 0.02 ? 1 : 0); }
      const b = g.world.buildings.nearest(P.pos.x + fx * 0.8, P.pos.z + fz * 0.8, 0.3);
      return { pushed: out.join(""), bld: b ? (b.facts?.name ?? b.rec.name) : null, ahead: [0.5, 1, 1.5].map((d) => +(g.world.floorAt(P.pos.x + fx * d, P.pos.z + fz * d, P.pos.y + 1.6) - P.pos.y).toFixed(2)) }; });
    console.log(`  diag ${JSON.stringify(diag)}`);
    console.log(`  ledge try: rise ${L.rise.toFixed(2)} → ${JSON.stringify({ y: m1.y, m: m1.m, probe: await S(() => window.__gt.gorge.probe), act: await S(() => window.__gt.gorge.active) })}`);
    if (m1.m > m0) { mantled = { ...L, y0: L.y, ...m1 }; await shot("mantle"); break; }
  }
  ok(`ledge mantle: onto a ledge or over a low wall (${ledges.length} candidates near Uris Library)`, !!mantled && !mantled.inside && mantled.free && (mantled.y > mantled.y0 + 0.4 || mantled.moved > 1.5),
    mantled ? `${mantled.kind}: ${mantled.y > mantled.y0 + 0.4 ? "climbed" : "vaulted"} a ${mantled.rise.toFixed(2)} m obstacle: ${mantled.y0.toFixed(2)} → ${mantled.y.toFixed(2)} m, ${mantled.moved.toFixed(1)} m on, standing clear` : "none climbed");

  // ── 8. collisions: hop and glide into a building ──
  const wall = await S(() => {
    const g = window.__gt, B = g.world.buildings, P = g.player.pos;
    const bs = B.list.filter((q) => q.solid && q.rec.kind !== "bridge" && !q.walkTop && Math.hypot(q.cx - P.x, q.cz - P.z) < 400 && q.radius > 12).sort((a, b) => Math.hypot(a.cx - P.x, a.cz - P.z) - Math.hypot(b.cx - P.x, b.cz - P.z));
    for (const b of bs) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, x = b.cx + Math.cos(a) * (b.radius + 6), z = b.cz + Math.sin(a) * (b.radius + 6);
      if (!B.nearest(x, z, 2.5)) return { x, z, cx: b.cx, cz: b.cz, name: b.facts?.name ?? b.rec.name };
    }
    return null;
  });
  if (wall) {
    await tp(wall.x, wall.z, { x: wall.cx, z: wall.cz });
    const cRec = record(6500);
    await p.keyboard.down("KeyW"); await hold("KeyR", 1.0);
    await sim(0.7); await p.keyboard.press("KeyG"); await sim(3.5); await p.keyboard.up("KeyW");
    const cR = await cRec;
    ok(`hop + glide into ${wall.name}: never inside the building`, cR.inside === 0, `${cR.inside} frames inside of ${cR.frames}, peak ${cR.maxUp.toFixed(1)} m`);
    await sim(1.5);
  }

  // ── 9. the open world (no account): the gate allows it ──
  const gate = await S(() => ({ mode: window.__gt.mode, ...window.__gt.gorgeGate() }));
  ok("open world: Gorge mode allowed without an account", gate.mode === "open_world" && gate.allowed === true, JSON.stringify(gate));

  // ── 10. forced off in Story Mode. Entered the way a player does it: "Are you at Cornell?" Yes → Story Mode (a QA
  // build needs no sign-in), make the student, the intro's Go, orientation skipped. (The URL above carries ?story=0,
  // which pauses the story engine, so a reload of it would never be in Story Mode.)
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("gt_look_set", "1"); });
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#yes", { timeout: 90000 }); await p.click("button#yes"); await p.click("button#story");
  await p.waitForFunction(() => window.__gt && window.__gt.gorge && window.__gt.extras && window.__gt.extras.story && window.__gt.mode === "story", null, { timeout: 240000 }).catch(() => {});
  if (await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 60000 }).catch(() => null)) await S(() => document.querySelector(".gt-creator [data-a=done]")?.click());
  await p.waitForSelector(".sy-intro", { timeout: 60000 }).catch(() => null);
  await S(() => document.querySelector(".sy-intro [data-a=go]")?.click());
  for (let i = 0; i < 60; i++) {
    const t = await S(() => { const d = window.__gt.extras.story.dev; document.querySelector(".sy-cine-skip")?.click(); if (d.tut().stage === "orient") d.skipTut(); return d.tut().stage; }).catch(() => "orient");
    if (t !== "orient" && !(await p.$(".sy-cine"))) break;
    await wait(1000);
  }
  await wait(1500);
  await S(() => { window.__gt.gorge.settings.on = true; });
  const sm = await stats();
  // G toasts why. Story Mode's opening queues its own toasts (one on screen at a time, ≥ 4 s apart, stale after 12 s:
  // ui/hud.ts), so wait for them to pass first, then poll for the answer instead of reading once after a fixed wait.
  await S(() => { window.__qaPop ||= setInterval(() => { document.querySelector(".sy-popwrap [data-a=ok]")?.click(); document.querySelector(".sy-scrim [data-a=rand]")?.click(); }, 400); });
  await p.waitForFunction(() => { const t = window.__gt.hud.toastStats(); return t.visible === 0 && t.queued === 0; }, null, { timeout: 60000, polling: 200 }).catch(() => {});
  await p.keyboard.press("Space"); await wait(250); await p.keyboard.press("KeyG");
  const why = await p.waitForFunction(() => document.body.innerText.includes("Gorge mode is off in Story Mode"), null, { timeout: 20000, polling: 100 }).then(() => true).catch(() => false);
  const gateSm = await S(() => ({ story: window.__gt.extras.story.active, ...window.__gt.gorgeGate() }));
  ok("Story Mode forces it off (G says why)", sm.on && !sm.active && why && gateSm.story && !gateSm.allowed, JSON.stringify({ ...sm, why, ...gateSm }));

  // ── A8: a fresh player (no saved setting, no ?nogorge) has it on ──
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0", { timeout: 120000 });
  await S(() => localStorage.clear());
  await p.reload({ timeout: 120000 });
  await p.waitForFunction(() => window.__gt && window.__gt.gorge, null, { timeout: 120000 });
  ok("A8: on by default for a new player", (await stats()).on === true);

  ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));

  const failed = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAILED: ${failed.join("; ")}` : "ALL PASS");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();

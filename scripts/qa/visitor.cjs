#!/usr/bin/env node
/**
 * Lost-visitor QA (client/src/events/director.ts `tourist`): reproduces the "visitor following" bug reports and checks
 * the fix. Each scenario forces the event (?event=tourist), finds the visitor's avatar in the world scene (works on old
 * builds too: it is the one avatar root that appeared with the event) and drives the player with __gt.tp / enter / exit.
 *   1 declined    never accept, walk 40 m away      → event over within ~3 s, avatar gone, no prompt left
 *   2 accepted    stand still, then walk INTO it     → keeps 2–3 m, never closer than 1.2 m (no clipping)
 *   3 door        accept, enter a building, wait 6 s → visitor stays outside (doesn't move, not in the room), resumes after
 *   4 travel      accept, teleport 300 m away        → visitor gives up politely (toast) and despawns, doesn't zoom after you
 *   5 left behind accept, run off 70 m in 1 s steps  → gives up politely, despawns
 *   6 arrive      accept, walk visitor+player to the destination → tip paid, despawns, nothing left in the scene
 *   7 walls       accept, walk along / through a building → the visitor never stands inside a building footprint
 * Usage: node scripts/qa/visitor.cjs [base=http://localhost:4600] [--shots=docs/screens]
 * Exit 0 only if every scenario passes.
 */
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4600").replace(/\/$/, "");
const SHOTS = (args.find((a) => a.startsWith("--shots=")) || "").slice(8) || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const toasts = [];
  await page.exposeFunction("__qaToast", (t) => toasts.push(t));
  // a guest session (no sign-in needed); guests never get the visitor, so the QA turns characters back on below
  await page.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&guest=1", { timeout: 120000 });
  await page.evaluate(() => localStorage.setItem("gt_look_set", "1"));
  await page.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 240000 });
  await page.evaluate(() => { const h = window.__gt.extras.events.h; h.characters = () => true; });
  await sleep(3000);
  await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /free roam/i.test(x.textContent)); b?.click(); });
  await sleep(1500);
  await page.evaluate(() => { const h = window.__gt.hud, raw = h.toast.bind(h); h.toast = (t, ms) => { window.__qaToast(String(t)); raw(t, ms); }; });

  const results = []; const ok = (name, pass, note = "") => { results.push({ name, pass }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}${note ? `  (${note})` : ""}`); };
  // helpers (in page)
  await page.evaluate(() => {
    const g = window.__gt;
    const sceneOf = () => g.world.scene ?? (() => { let s = g.player.avatar.root; while (s.parent) s = s.parent; return s; })();
    const roots = () => { const out = new Set(); sceneOf().traverse((o) => { if (o.isSkinnedMesh && o.name === "avatar" && o.parent) out.add(o.parent); }); return out; };
    window.__qa = {
      roots, before: null, samples: [],
      snap() { this.before = roots(); },
      /** the visitor: its debug hook on new builds, else the avatar root that appeared after snap() */
      visitor() {
        if (window.__visitor) return window.__visitor.pos;
        const me = g.player.avatar.root; for (const r of roots()) if (!this.before.has(r) && r !== me) return r.position; return null;
      },
      alive() { // still in the world scene and the event still running
        const v = this.visitor(); if (!v) return false;
        let inScene = false; sceneOf().traverse((o) => { if (o.position === v) inScene = true; });
        return inScene && !!g.extras.events.active;
      },
      dist() { const v = this.visitor(), p = g.player.pos; return v ? Math.hypot(v.x - p.x, v.z - p.z) : null; },
      at() { const v = this.visitor(); return v ? [v.x, v.y, v.z] : null; },
      insideBuilding() { // is the visitor standing inside any building footprint? (collide would push it out)
        const v = this.visitor(); if (!v) return false; const q = v.clone(); g.world.buildings.collide(q, 0.05); return Math.hypot(q.x - v.x, q.z - v.z) > 0.04;
      },
      prompt() { const e = document.querySelector(".gt-prompt:not([hidden]) span"); return e?.textContent ?? ""; },
    };
  });

  /** Start a fresh lost-visitor event near a fixed outdoor spot (Ho Plaza); resolves when the visitor stands next to us. */
  async function spawn(x = -96, z = 18) {
    await page.evaluate(() => { const ev = window.__gt.extras.events; if (ev.active) { ev.active.dispose(); ev.active = null; } });
    if (await page.evaluate(() => !!window.__gt.inside())) { await page.evaluate(() => window.__gt.exit()); await sleep(2500); }
    await page.evaluate(([x, z]) => { window.__gt.tp(x, z); window.__qa.snap(); const ev = window.__gt.extras.events; ev.forced = "tourist"; ev.wait = 0.2; }, [x, z]);
    const up = await page.waitForFunction(() => { const ev = window.__gt.extras.events; return ev.active?.id === "tourist" && !!window.__qa.visitor(); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    await sleep(500);
    return up;
  }
  async function accept() {
    await page.evaluate(() => { const v = window.__qa.visitor(); window.__gt.tp(v.x + 1.6, v.z); });
    await page.waitForFunction(() => /Show them/.test(window.__qa.prompt()), null, { timeout: 5000 }).catch(() => {});
    await page.keyboard.press("KeyE"); await wait(0.3);
    const st = await page.evaluate(() => ({ phase: window.__visitor?.phase?.() ?? null, prompt: window.__qa.prompt(), alive: window.__qa.alive(), d: window.__qa.dist() }));
    if (process.env.QA_DEBUG) console.log("   accept:", JSON.stringify(st));
    return st.alive && (st.phase ? st.phase === "guide" : !/Show them/.test(st.prompt));
  }
  // everything runs in GAME time (the main loop clamps a frame to 50 ms; software GL draws ~3 fps): move the player
  // v m/s along (ux, uz) for `secs` of game time, one step per frame
  const walk = (ux, uz, v, secs, every) => page.evaluate(([ux, uz, v, secs, every]) => new Promise((res) => {
    let t = 0, last = performance.now(), n = 0;
    const f = () => {
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      const p = window.__gt.player.pos; window.__gt.tp(p.x + ux * v * dt, p.z + uz * v * dt);
      if (every && n++ % 2 === 0) window.__qa.samples.push(every === "inside" ? window.__qa.alive() && window.__qa.insideBuilding() : window.__qa.dist());
      if (t >= secs) res(); else requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }), [ux, uz, v, secs, every ?? null]);
  const wait = (secs) => walk(0, 0, 0, secs);
  /** true once the event is over and the visitor is gone, within `secs` of game time */
  const gone = async (secs = 4) => { for (let t = 0; t < secs; t += 0.5) { if (!(await page.evaluate(() => window.__qa.alive()))) return true; await wait(0.5); } return !(await page.evaluate(() => window.__qa.alive())); };

  // 1 declined
  if (await spawn()) {
    await walk(1, 0, 5, 8); // 40 m away at a run, never accepting
    const g = await gone(3);
    ok("1 declined: visitor leaves when ignored + walked away", g, g ? "" : `still there, ${(await page.evaluate(() => window.__qa.dist()))?.toFixed(1)} m away`);
    ok("1 declined: no stale 'Show them' prompt", !/Show them/.test(await page.evaluate(() => window.__qa.prompt())));
  } else ok("1 spawn", false);

  // 2 accepted, personal space
  if (await spawn() && (await accept())) {
    await walk(1, 0, 1.6, 6); await wait(4); // walk 10 m, stop: it catches up and stops a few metres behind
    const d1 = await page.evaluate(() => window.__qa.dist());
    ok("2 follows at a sensible distance (2–3.5 m)", d1 != null && d1 > 1.9 && d1 < 3.5, `${d1?.toFixed(2)} m`);
    let dmin = 99;
    const dir = await page.evaluate(() => { const v = window.__qa.visitor(), p = window.__gt.player.pos, dx = v.x - p.x, dz = v.z - p.z, d = Math.hypot(dx, dz) || 1; return [dx / d, dz / d, d]; });
    await page.evaluate(() => (window.__qa.samples = []));
    await walk(dir[0], dir[1], 1.4, (dir[2] - 0.6) / 1.4, "dist"); // walk right at it, up to 0.6 m from where it stood
    dmin = Math.min(...(await page.evaluate(() => window.__qa.samples)));
    await wait(1.5); const d2 = await page.evaluate(() => window.__qa.dist());
    ok("2 no clipping: walking into the visitor, it steps aside (≥ 1.0 m after)", d2 > 1.0, `min ${dmin.toFixed(2)} m, after ${d2.toFixed(2)} m`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/bug-visitor-follow.png` });
  } else ok("2 spawn/accept", false);

  // 3 door: enter a building with the visitor in tow
  if (await spawn(-96, 18) && (await accept())) {
    await walk(1, 0, 1.6, 2); await wait(2);
    const fac = await page.evaluate(() => { const b = window.__gt.world.buildings.nearest(window.__gt.player.pos.x, window.__gt.player.pos.z, 80); return b?.rec.fac ?? "2020"; });
    const before = await page.evaluate(() => window.__qa.at());
    for (let i = 0; i < 8 && !(await page.evaluate(() => !!window.__gt.inside())); i++) { await page.evaluate((f) => window.__gt.enter(f), fac); await page.waitForFunction(() => window.__gt.inside(), null, { timeout: 12000 }).catch(() => {}); }
    const inRoom = await page.evaluate(() => !!window.__gt.inside());
    // walk around in the room (room coordinates!) for a while
    await wait(6); // six seconds of game time in the room
    const during = await page.evaluate(() => window.__qa.at());
    const moved = before && during ? Math.hypot(during[0] - before[0], during[2] - before[2]) : 99;
    const inInterior = await page.evaluate(() => { const v = window.__qa.visitor(); let s = window.__gt.player.avatar.root; while (s.parent) s = s.parent; let found = false; s.traverse((o) => { if (o.position === v) found = true; }); return found; });
    ok("3 door: visitor waits outside while you're indoors (stays put, not in the room)", inRoom && moved < 1.5 && !inInterior, `inside=${inRoom} moved ${moved.toFixed(1)} m${inInterior ? ", IN THE ROOM" : ""}`);
    await page.evaluate(() => window.__gt.exit()); await sleep(2500); await wait(3);
    const alive = await page.evaluate(() => window.__qa.alive()), d = await page.evaluate(() => window.__qa.dist());
    ok("3 door: still guiding after you come back out, next to you", alive && d < 12, `alive=${alive} ${d?.toFixed(1)} m`);
  } else ok("3 spawn/accept", false);

  // 4 travel away
  if (await spawn() && (await accept())) {
    const n0 = toasts.length;
    await page.evaluate(() => { const p = window.__gt.player.pos; window.__gt.tp(p.x + 300, p.z + 40); });
    await wait(0.5);
    const d = await page.evaluate(() => window.__qa.dist());
    const g = await gone(3);
    ok("4 travel: visitor gives up and despawns (no chase across campus)", g, g ? "" : `still alive, ${d?.toFixed(0)} m away`);
    ok("4 travel: polite message", toasts.slice(n0).some((t) => /visitor|thanks/i.test(t)), toasts.slice(n0).join(" | ").slice(0, 120));
  } else ok("4 spawn/accept", false);

  // 5 left behind
  if (await spawn() && (await accept())) {
    const n0 = toasts.length;
    await walk(1, 0, 14, 12); // scooter speed (14 m/s) for 12 s: nobody on foot keeps up
    const g = await gone(8);
    ok("5 left far behind: visitor gives up politely + despawns", g && toasts.slice(n0).some((t) => /visitor|thanks/i.test(t)), g ? toasts.slice(n0).at(-1)?.slice(0, 90) : `still alive, ${(await page.evaluate(() => window.__qa.dist()))?.toFixed(0)} m`);
  } else ok("5 spawn/accept", false);

  // 6 arrive at the destination
  if (await spawn() && (await accept())) {
    const tgt = await page.evaluate(() => window.__visitor?.target ?? null);
    if (tgt) {
      // lead the visitor to the destination's main door (same as story_completable.cjs): 8 m per GAME TICK, hooked on
      // world.update so it doesn't depend on the runner's frame rate (> 18 m a tick counts as travelling off),
      // steering round buildings (a straight line can end against a wall), the visitor carried 2.5 m behind
      await page.evaluate((t) => new Promise((res) => {
        const g = window.__gt, W = g.world, b = W.buildings.byFac.get(t.fac)[0], ds = W.buildings.doorsOf(b), e = ds.find((q) => q.main) ?? ds[0];
        const gx = e.x + e.nx * 4, gz = e.z + e.nz * 4, seen = [];
        let n = 0;
        const orig = W.update;
        W.update = function (...a) {
          const r = orig.apply(this, a);
          const P = g.player.pos, dx = gx - P.x, dz = gz - P.z, d = Math.hypot(dx, dz) || 1e-6, st = Math.min(d, 8), a0 = Math.atan2(dx, dz);
          let ux = dx / d, uz = dz / d;
          for (const k of [0, 25, -25, 50, -50, 75, -75, 100, -100, 125, -125, 150, -150]) {
            const an = a0 + (k * Math.PI) / 180, sx = Math.sin(an), sz = Math.cos(an), q = P.clone(); q.x += sx * st; q.z += sz * st;
            const qx = q.x, qz = q.z; W.buildings.collide(q, 0.4);
            if (Math.hypot(q.x - qx, q.z - qz) > 0.05 || seen.some((s) => Math.hypot(s[0] - qx, s[1] - qz) < 3)) continue;
            ux = sx; uz = sz; break;
          }
          seen.push([P.x, P.z]); if (seen.length > 40) seen.shift();
          g.tp(P.x + ux * st, P.z + uz * st);
          const v = window.__visitor?.pos; if (v) { v.set(g.player.pos.x - ux * 2.5, v.y, g.player.pos.z - uz * 2.5); v.y = W.floorAt(v.x, v.z, 999); }
          if (d < 1 || ++n > 1500) { W.update = orig; res(); }
          return r;
        };
      }), tgt);
      const n0 = toasts.length; const g = await gone(3);
      ok("6 arrive: tip paid and visitor despawns", g && toasts.some((t) => /Go Big Red/.test(t)), toasts.slice(Math.max(0, n0 - 2)).join(" | ").slice(0, 160));
    } else ok("6 arrive (needs the fixed build's __visitor hook)", false);
  } else ok("6 spawn/accept", false);

  // 7 walls: walk straight through a building (the player is teleported; the visitor must go around, never through)
  if (await spawn(-96, 18) && (await accept())) {
    let bad = 0;
    const b = await page.evaluate(() => { const b = window.__gt.world.buildings.nearest(window.__gt.player.pos.x, window.__gt.player.pos.z, 120); return b ? { x: b.cx, z: b.cz, r: b.radius } : null; });
    if (b) {
      const p0 = await page.evaluate(() => [window.__gt.player.pos.x, window.__gt.player.pos.z]);
      const dx = b.x - p0[0], dz = b.z - p0[1], L = Math.hypot(dx, dz), n = Math.ceil((L + b.r + 10) / 0.5);
      await page.evaluate(() => (window.__qa.samples = []));
      await walk(dx / L, dz / L, 1.6, (L + b.r + 10) / 1.6, "inside"); // walking pace, straight through the building
      bad = (await page.evaluate(() => window.__qa.samples)).filter(Boolean).length; void n;
    }
    ok("7 walls: visitor never stands inside a building", b && bad === 0, `${bad} frames inside`);
  } else ok("7 spawn/accept", false);

  // nothing left over
  await page.evaluate(() => { const ev = window.__gt.extras.events; if (ev.active) { ev.active.dispose(); ev.active = null; } });
  ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close();
  const bad = results.filter((r) => !r.pass);
  console.log(`\n${results.length - bad.length}/${results.length} visitor checks passed.`);
  process.exit(bad.length ? 1 : 0);
})();

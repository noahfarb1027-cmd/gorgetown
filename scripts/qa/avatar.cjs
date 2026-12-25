#!/usr/bin/env node
/**
 * Avatar v3 QA (docs/REFERENCE_SSIM.md "(a) The character", spec "Avatar v3"):
 *   proportions   the player's avatar is 1.70–1.82 m tall and 6.6–7.6 heads (head = chin to crown)
 *   states        idle, walk, jog, run, sprint, backwards walk, strafe, turn in place, jump (take-off / air / land), sit
 *                 each trigger (Avatar.dbg.state / .gait read back while the real player is driven by real keys)
 *   foot slide    while a foot is in stance its world speed stays under 0.15 m/s (walk, run, sprint)
 *   remote        a remote player (net.ts remote path, fed fake server states) animates: legs move, air state shows
 *   saved looks   20 stored looks (v1 / v2 / v3 JSON) load, keep their hair, top and colours and rebuild without errors
 *   perf          30 extra avatars walking: FPS and draw calls with and without them (--perf / --perf-only)
 *   shots         docs/screens/av3-{idle,walk,run,jump,sit,custom,crowd}.png (--shots)
 * Usage: node scripts/qa/avatar.cjs [base=http://localhost:4580] [--perf] [--perf-only] [--shots] [--out=docs/screens]
 * One browser, 960×540, closed at the end.
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4580").replace(/\/$/, "");
const SHOTS_ONLY = flag("shots-only"), PERF = flag("perf") || flag("perf-only"), PERF_ONLY = flag("perf-only") || SHOTS_ONLY, SHOTS = flag("shots") || SHOTS_ONLY;
const OUT = (opt("out", "") || require("./lib/docs.cjs").shotsDir("avatar"));
const SLIDE = 0.15;

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
  // count draw calls per frame (both builds: no game hooks needed)
  await ctx.addInitScript(() => {
    const W = window; W.__calls = 0; W.__callsFrame = 0;
    const wrap = (proto) => { for (const k of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) { const f = proto[k]; if (!f) continue; proto[k] = function (...a) { W.__calls++; return f.apply(this, a); }; } };
    if (W.WebGL2RenderingContext) wrap(WebGL2RenderingContext.prototype);
    if (W.WebGLRenderingContext) wrap(WebGLRenderingContext.prototype);
    const raf = W.requestAnimationFrame.bind(W);
    let lastT = -1; W.requestAnimationFrame = (cb) => raf((t) => { if (t !== lastT) { lastT = t; W.__callsFrame = W.__calls; W.__calls = 0; W.__frames = (W.__frames || 0) + 1; } cb(t); });
  });
  const p = await ctx.newPage();
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 240)); });
  const results = {}; const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const S = (f, a) => p.evaluate(f, a);
  const wait = (ms) => p.waitForTimeout(ms);
  const SPOT = { x: 0, z: 0 };
  try {
    await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&story=0", { timeout: 120000 });
    await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); });
    await p.reload({ timeout: 120000 });
    await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no"); // landing "Are you at Cornell?" → No = open world
    ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 240000 }).then(() => true).catch(() => false));
    await wait(4000);
    // where the player spawned (open ground)
    const spot = await S(() => { const g = window.__gt, pl = g.player; return { x: pl.pos.x, z: pl.pos.z }; });
    Object.assign(SPOT, spot);
    await p.mouse.click(480, 300); // focus the canvas (keys)
    await S(() => { if (window.__gt.Avatar) window.__gt.Avatar.debug = true; });

    if (!PERF_ONLY) {
      const has3 = await S(() => !!window.__gt.Avatar.V3);
      ok("Avatar v3 present", has3);
      // ── proportions ──
      const prop = await S(() => {
        const g = window.__gt, a = g.player.avatar; a.root.updateMatrixWorld(true);
        const m = a.measure();
        return m;
      });
      ok("height 1.70–1.82 m", prop.height >= 1.7 && prop.height <= 1.82, `${prop.height.toFixed(3)} m`);
      ok("6.6–7.6 heads tall", prop.heads >= 6.6 && prop.heads <= 7.6, `${prop.heads.toFixed(2)} heads, head ${prop.head.toFixed(3)} m, legs ${(prop.legFrac * 100).toFixed(0)} %`);
      ok("hands and feet bones", prop.bones >= 16, `${prop.bones} bones`);

      // ── drive the real player: real key events set the input, then the game's own Player.tick is stepped at a
      //    fixed 60 Hz from the page (software GL renders ~2 fps here, too few frames to judge motion) ──
      const step = (sec, opt = {}) => S(([sec, opt]) => {
        const g = window.__gt, pl = g.player, a = pl.avatar, R = { states: {}, gaits: {}, dirs: {}, slide: { walk: [], jog: [], run: [], sprint: [] }, speed: [], steps0: a.dbg.steps, legs: [] };
        const n = Math.round(sec * 60), ry0 = pl.ry;
        for (let i = 0; i < n; i++) {
          if (opt.turn) pl.ry = ry0 + Math.min(1, i / 60 / 0.8) * opt.turn;
          if (opt.auto) { const f = opt.auto; pl.faceLock = ry0; pl.auto = new pl.pos.constructor((-Math.sin(ry0) * f[0] + Math.cos(ry0) * f[1]), 0, (-Math.cos(ry0) * f[0] - Math.sin(ry0) * f[1])); }
          pl.tick(1 / 60);
          const d = a.dbg;
          R.states[d.state] = (R.states[d.state] || 0) + 1;
          if (d.gait) R.gaits[d.gait] = (R.gaits[d.gait] || 0) + 1;
          if (d.state === "move") R.dirs[d.dir] = (R.dirs[d.dir] || 0) + 1;
          if (d.state === "move" && d.gait && d.stanceSpeed != null && i > 60) R.slide[d.gait].push(d.stanceSpeed);
          if (i > n / 2) R.speed.push(pl.speed);
          R.dip = Math.max(R.dip ?? 0, d.lastLandDip);
        }
        if (opt.auto) { pl.auto = null; pl.faceLock = null; }
        R.steps = a.dbg.steps - R.steps0;
        R.avgSpeed = R.speed.reduce((x, y) => x + y, 0) / Math.max(1, R.speed.length);
        delete R.speed; return R;
      }, [sec, opt]);
      const slideOf = (arr) => { if (!arr || !arr.length) return { n: 0, p90: 0, max: 0 }; const s = [...arr].sort((x, y) => x - y); return { n: s.length, p90: s[Math.floor(s.length * 0.9)], max: s[s.length - 1] }; };
      const reset = async () => { await S((s) => { const g = window.__gt; g.tp(s.x, s.z); }, SPOT); await step(1.5); };
      const slideOk = (name, r, gait) => { const q = slideOf(r.slide[gait]); ok(`${name}: stance foot speed < ${SLIDE} m/s`, q.n > 20 && q.p90 < SLIDE, `p90 ${q.p90.toFixed(3)}, max ${q.max.toFixed(3)} m/s over ${q.n} stance frames`); };
      await reset();
      const idle = await step(3);
      ok("idle state", (idle.states.idle || 0) > 150, JSON.stringify(idle.states));
      await reset(); await p.keyboard.down("KeyW"); const walk = await step(5); await p.keyboard.up("KeyW");
      // default pace is a brisk walk (SPEED.WALK 2.8): the blend sits between the walk and jog clips
      ok("brisk walk gait (W)", (walk.gaits.walk || 0) + (walk.gaits.jog || 0) > 200, JSON.stringify(walk.gaits));
      ok("default pace is a brisk walk (2.6–3.0 m/s)", walk.avgSpeed >= 2.6 && walk.avgSpeed <= 3.0, `${walk.avgSpeed.toFixed(2)} m/s`);
      slideOk("brisk walk", walk, (walk.gaits.walk || 0) > (walk.gaits.jog || 0) ? "walk" : "jog");
      await reset(); await p.keyboard.down("ShiftLeft"); await p.keyboard.down("KeyW"); const run = await step(5); await p.keyboard.up("KeyW"); await p.keyboard.up("ShiftLeft");
      ok("run gait (Shift + W)", (run.gaits.run || 0) > 100, `${JSON.stringify(run.gaits)}, ${run.avgSpeed.toFixed(2)} m/s`);
      ok("passes through jog between walk and run", (run.gaits.jog || 0) > 5, JSON.stringify(run.gaits));
      slideOk("run", run, "run");
      await reset(); await p.keyboard.down("KeyW"); await p.keyboard.press("ShiftLeft"); await p.keyboard.down("ShiftLeft"); const spr = await step(5); await p.keyboard.up("ShiftLeft"); await p.keyboard.up("KeyW");
      ok("sprint gait (double-tap Shift)", (spr.gaits.sprint || 0) > 60, `${JSON.stringify(spr.gaits)}, ${spr.avgSpeed.toFixed(2)} m/s`);
      slideOk("sprint", spr, "sprint");
      await reset(); const back = await step(3, { auto: [-1.4, 0] });
      ok("backwards walk", (back.dirs.back || 0) > 60, JSON.stringify(back.dirs));
      slideOk("backwards", back, "walk");
      await reset(); const side = await step(3, { auto: [0, 1.4] });
      ok("strafe", (side.dirs.strafeR || 0) + (side.dirs.strafeL || 0) > 60, JSON.stringify(side.dirs));
      await reset(); const turn = await step(2.5, { turn: 2.6 });
      ok("turn in place takes steps", turn.steps >= 2 && (turn.states.turn || 0) > 0, `${turn.steps} steps, ${JSON.stringify(turn.states)}`);
      // hold Space through the rise: a bare tap is a short hop by design (player.ts A2), too brief for the air state
      await reset(); await p.keyboard.down("Space"); const jump = await step(2); await p.keyboard.up("Space");
      ok("jump take-off / air / land", (jump.states.takeoff || 0) > 0 && (jump.states.air || 0) > 10 && (jump.states.land || 0) > 0, JSON.stringify(jump.states));
      ok("landing crouch", jump.dip > 0.03, `pelvis dip ${(jump.dip * 100).toFixed(1)} cm`);
      await reset();
      const sat = await S(() => { const g = window.__gt, pl = g.player; pl.sitDown({ kind: 6, x: pl.pos.x, y: pl.pos.y, z: pl.pos.z, ry: pl.ry, h: 0, label: "grass" }); for (let i = 0; i < 120; i++) pl.tick(1 / 60); return { st: pl.avatar.dbg.state, hip: pl.avatar.dbg.hipY }; });
      ok("sit", sat.st === "sit" && sat.hip < 0.5, JSON.stringify(sat));
      await p.keyboard.down("KeyW"); await step(0.5); await p.keyboard.up("KeyW"); await reset();

      // ── remote player: the net.ts remote path, fed fake server states at 20 Hz ──
      const rem = await S(() => {
        const g = window.__gt;
        const r = g.net.debugRemote ? g.net.debugRemote() : null; if (!r) return { err: "no debugRemote" };
        const x0 = g.player.pos.x + 3, z0 = g.player.pos.z - 4, y0 = g.player.pos.y; const st = {}, legs = [];
        for (let i = 0; i < 240; i++) {
          const t = i / 60;
          if (i % 3 === 0) { const air = t > 2.6 && t < 3.1; r.feed({ x: x0 + Math.min(t, 2.5) * 1.6, y: y0 + (air ? 0.6 * Math.sin((t - 2.6) / 0.5 * Math.PI) : 0), z: z0, ry: -Math.PI / 2, a: air ? 3 : t < 2.5 ? 1 : 0, s: air ? 2 : 1, v: air ? -8 : 0 }); }
          g.net.tick(1 / 60);
          st[r.avatar.dbg.state] = (st[r.avatar.dbg.state] || 0) + 1; legs.push(r.avatar.legL.rotation.x);
        }
        r.drop(); return { st, swing: Math.max(...legs) - Math.min(...legs) };
      });
      ok("remote player animates (walk + air)", !rem.err && rem.swing > 0.3 && (rem.st.move || 0) > 30 && (rem.st.air || 0) > 5, JSON.stringify(rem));

      // ── saved looks ──
      const looks = await S(() => {
        const g = window.__gt, A = g.Avatar, out = [];
        const L = [
          { hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 1, goose: false, jersey: 0 },
          { hoodie: "#1f4e79", pants: "#222222", skin: "#8d5524", hat: 2, goose: false, jersey: 12 },
          { hoodie: "#2e7d32", pants: "#4e342e", skin: "#f1c27d", hat: 0, goose: true, jersey: 0 },
          { hoodie: "#6a1b9a", pants: "#263238", skin: "#c68642", hat: 0, goose: false, jersey: 0, hair: 2, hairColor: "#a4442a", top: 2, bottom: 2, shoes: "#111111" },
          { hoodie: "#ffffff", pants: "#37474f", skin: "#ffdbac", hat: 0, goose: false, jersey: 0, hair: 5, hairColor: "#c9a46a", top: 1, bottom: 1 },
          { hoodie: "#f57c00", pants: "#1a237e", skin: "#55362a", hat: 0, goose: false, jersey: 0, hair: 4, top: 3 },
          { hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 0, goose: false, jersey: 0, hair: 6, hatItem: "beanie_red" },
          { hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 0, goose: false, jersey: 0, hair: 7, glasses: "glasses_round", scarf: "scarf_red" },
          { hoodie: "#455a64", pants: "#212121", skin: "#a86f45", hat: 0, goose: false, jersey: 0, hair: 3, pack: "pack_rolltop", charm: "charm_goose" },
          { hoodie: "#000000", pants: "#000000", skin: "#e0ac69", hat: 2, goose: false, jersey: 99, hair: 1 },
          { hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 1, goose: false, jersey: 0, build: 0 },
          { hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 1, goose: false, jersey: 0, build: 1, h: 4 },
          { hoodie: "#c2185b", pants: "#3e2723", skin: "#f1d3b8", hat: 0, goose: false, jersey: 0, hair: 2, build: 0, h: -4, top: 2, bottom: 2 },
          { hoodie: "#0d47a1", pants: "#263238", skin: "#7d4f30", hat: 0, goose: true, jersey: 0, hair: 0, build: 1 },
          { hoodie: "#b31b1b" },
          {},
          { hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 9, goose: false, jersey: -3, hair: 42, top: 17, bottom: 9, bad: 1 },
          { hoodie: "#fafafa", pants: "#fafafa", skin: "#e0b48f", hat: 0, goose: false, jersey: 0, hair: 5, build: 0, hatItem: "nope" },
          { hoodie: "#795548", pants: "#5d4037", skin: "#c68c5e", hat: 2, goose: false, jersey: 7, hair: 6, build: 1, top: 0 },
          { hoodie: "#9e9e9e", pants: "#424242", skin: "#e0ac69", hat: 0, goose: false, jersey: 0, hair: 2, hairColor: "#e3d7c2", top: 1, bottom: 0, build: 0 },
        ];
        for (const l of L) {
          try {
            const json = JSON.stringify(l);
            const look = { ...{ hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 1, goose: false, jersey: 0 }, ...JSON.parse(json) };
            const a = new A(look, "t"); const st = A.lookStyle ? A.lookStyle(look) : null;
            const m = a.measure(); const fine = Number.isFinite(m.height) && a.meshCount >= 1;
            // round trip: migrate → stringify → parse keeps the visible fields
            const mig = A.migrateLook ? A.migrateLook(JSON.parse(json)) : look;
            const kept = l.bad ? mig.hair === 7 && mig.top === 3 && mig.jersey === 0 : ["hoodie", "pants", "skin", "hair", "hairColor", "top"].every((k) => l[k] === undefined || mig[k] === l[k]) && JSON.stringify(mig).length < 400;
            out.push({ ok: fine && kept, h: +m.height.toFixed(2), hair: st?.hair, top: st?.top });
            a.dispose();
          } catch (e) { out.push({ ok: false, err: String(e) }); }
        }
        return out;
      });
      ok(`20 saved looks load and keep their fields`, looks.length === 20 && looks.every((l) => l.ok), looks.filter((l) => !l.ok).map((l) => JSON.stringify(l)).join(" ") || `${looks.length} ok`);
    }

    // ── perf: 30 extra avatars walking ──
    if (PERF && !SHOTS_ONLY) {
      const measure = (n) => S(async (n) => {
        const g = window.__gt, pl = g.player;
        for (const d of g.dummies.splice(0)) { d.root.removeFromParent(); d.dispose?.(); }
        const looks = ["#b31b1b", "#1f4e79", "#2e7d32", "#6a1b9a", "#f57c00", "#455a64"];
        const cx = pl.pos.x - Math.sin(pl.ry) * 12, cz = pl.pos.z - Math.cos(pl.ry) * 12;
        for (let i = 0; i < n; i++) g.dummy({ hoodie: looks[i % 6], hair: i % 8, top: i % 4 }, cx + (i % 6 - 2.5) * 2.2, cz + Math.floor(i / 6) * 2.2 - 4, 0, 1);
        // walk them round small circles (moving roots: the gait is measured from motion)
        const t0 = performance.now(); const ds = g.dummies.slice();
        const base = ds.map((d) => d.root.position.clone());
        let run = true; const f = () => { const t = (performance.now() - t0) / 1000; ds.forEach((d, i) => { const a = t * 1.5 / 1.2 + i; d.root.position.set(base[i].x + Math.cos(a) * 1.2, base[i].y, base[i].z + Math.sin(a) * 1.2); d.root.rotation.y = -a; }); if (run) requestAnimationFrame(f); }; f();
        await new Promise((r) => setTimeout(r, 2500));
        const f0 = window.__frames, c = []; const t1 = performance.now();
        await new Promise((r) => { const s = () => { c.push(window.__callsFrame); if (performance.now() - t1 < 8000) requestAnimationFrame(s); else r(); }; s(); });
        const fps = (window.__frames - f0) / ((performance.now() - t1) / 1000);
        // CPU cost of one avatar update (tick + skinning matrices)
        let tick = 0;
        // (min of 5 runs of 40 frames: other processes share this CPU; the matrix update is what the renderer then does)
        let full = 0;
        if (ds.length) {
          tick = full = 1e9;
          for (let r = 0; r < 5; r++) {
            let T = performance.now(); for (let k = 0; k < 40; k++) for (const d of ds) { const p = d.root.position; p.x += 0.025; d.tick(1 / 60, 0); } tick = Math.min(tick, (performance.now() - T) / (40 * ds.length));
            T = performance.now(); for (let k = 0; k < 40; k++) for (const d of ds) { const p = d.root.position; p.x += 0.025; d.tick(1 / 60, 0); d.root.updateMatrixWorld(true); } full = Math.min(full, (performance.now() - T) / (40 * ds.length));
          }
        }
        run = false;
        let tris = 0; if (ds.length) { const m = ds[0].root.getObjectByProperty('isSkinnedMesh', true); tris = m ? (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 : 0; }
        c.sort((x, y) => x - y);
        return { n, fps: +fps.toFixed(2), calls: c[Math.floor(c.length / 2)], tickMs: +tick.toFixed(4), withMatricesMs: +full.toFixed(4), tris };
      }, n);
      const r0 = await measure(0), r30 = await measure(30);
      if (SHOTS) await shot("crowd");
      await measure(0);
      console.log(`perf: 0 avatars ${JSON.stringify(r0)}`);
      console.log(`perf: 30 avatars ${JSON.stringify(r30)}`);
      console.log(`perf: +${r30.calls - r0.calls} draw calls for 30 avatars (${((r30.calls - r0.calls) / 30).toFixed(2)} each), fps ${r0.fps} → ${r30.fps}, ${(r30.tickMs * 1000).toFixed(1)} µs per avatar tick (${(r30.withMatricesMs * 1000).toFixed(1)} µs with its world matrices), ${r30.tris} triangles each`);
      results.perf = true;
      fs.writeFileSync("/var/tmp/av3-perf-" + (flag("perf-only") ? "base" : "v3") + ".json", JSON.stringify({ base, r0, r30 }, null, 1));
    }
    if (SHOTS && (!PERF_ONLY || SHOTS_ONLY)) await shots();
  } catch (e) { console.log("ERROR", e); results.error = false; }
  ok(`no page errors (${errors.length})`, errors.length === 0);
  await b.close();
  process.exit(Object.values(results).every(Boolean) ? 0 : 1);

  async function shot(name) { fs.mkdirSync(OUT, { recursive: true }); await p.screenshot({ path: path.join(OUT, `av3-${name}.png`) }); console.log("  shot av3-" + name); }
  async function shots() {
    // a QA camera on top of the game's (after player.tick): az = angle round the avatar from its front, at dist m,
    // eye height y, looking at height ly, lens fov; follows the avatar. Motion by player.auto with the facing held.
    await S(() => {
      const g = window.__gt, pl = g.player, orig = pl.tick.bind(pl);
      pl.tick = (dt) => { orig(dt); const o = window.__camOv; if (!o) return; const c = g.camera, a = pl.ry + o.az, P = pl.avatar.root.position;
        c.position.set(P.x - Math.sin(a) * o.d, P.y + o.y, P.z - Math.cos(a) * o.d); c.lookAt(P.x, P.y + o.ly, P.z); if (c.fov !== o.fov) { c.fov = o.fov; c.updateProjectionMatrix(); } };
    });
    const cam = (az, d, y, ly, fov) => S((o) => { window.__camOv = o; }, { az, d, y, ly, fov });
    const go = (speed) => S((v) => { const pl = window.__gt.player; pl.faceLock = v ? pl.ry : null; pl.auto = v ? new pl.pos.constructor(-Math.sin(pl.ry) * v, 0, -Math.cos(pl.ry) * v) : null; }, speed);
    const run = (sec) => S((n) => { const pl = window.__gt.player; for (let i = 0; i < n; i++) pl.tick(1 / 60); }, Math.round(sec * 60));
    const home = async () => { await S((s) => { window.__gt.tp(s.x, s.z); }, SPOT); await run(1.5); await wait(400); };
    await home();
    await cam(0.5, 3.6, 1.25, 0.95, 38); await run(2); await wait(800); await shot("idle");
    await cam(Math.PI / 2, 4.4, 1.0, 0.9, 36); await go(1.7); await run(2.37); await wait(300); await shot("walk");
    await go(5.2); await run(2.5); await wait(300); await shot("run"); await go(0); await run(1.5);
    await home();
    await cam(1.1, 4.2, 1.2, 1.0, 38);
    await p.keyboard.press("Space"); await run(0.3); await wait(300); await shot("jump"); await run(2);
    await S(() => { const pl = window.__gt.player; pl.sitDown({ kind: 6, x: pl.pos.x, y: pl.pos.y, z: pl.pos.z, ry: pl.ry, h: 0, label: "grass" }); });
    await cam(0.7, 3.2, 1.1, 0.5, 38); await run(2); await wait(600); await shot("sit");
    await p.keyboard.down("KeyW"); await run(0.4); await p.keyboard.up("KeyW"); await run(1.5);
    await cam(0.35, 1.5, 1.62, 1.55, 24); await run(1); await wait(600); await shot("face");
    await S(() => { window.__camOv = null; });
    // crowd: 30 avatars (the perf set) seen from behind the player
    await S(() => {
      const g = window.__gt, pl = g.player;
      for (const d of g.dummies.splice(0)) { d.root.removeFromParent(); d.dispose?.(); }
      const hoodies = ["#b31b1b", "#1f2a44", "#2f5d3a", "#d9d2c3", "#3a3a3a", "#6b4fa0", "#c9772b", "#2f7fb3"], skins = ["#f1c9a5", "#e0ac69", "#c68c5e", "#a56b43", "#7a4b2a", "#4f301b"];
      const fx = -Math.sin(pl.ry), fz = -Math.cos(pl.ry), rx = -fz, rz = fx;
      for (let i = 0; i < 30; i++) { const row = Math.floor(i / 6), col = i % 6, x = pl.pos.x + fx * (5 + row * 2.4) + rx * (col - 2.5) * 1.6, z = pl.pos.z + fz * (5 + row * 2.4) + rz * (col - 2.5) * 1.6;
        g.dummy({ hoodie: hoodies[i % 8], skin: skins[(i * 5) % 6], hair: i % 8, top: i % 4, build: i % 2, hat: i % 5 === 0 ? 1 : 0, bottom: i % 3 === 0 ? 2 : 1 }, x, z, pl.ry + Math.PI + (Math.random() - 0.5) * 1.2, 0); }
      const t0 = performance.now(), ds = g.dummies.slice(), base = ds.map((d) => d.root.position.clone());
      window.__crowd = () => { const t = (performance.now() - t0) / 1000; ds.forEach((d, i) => { if (i % 3) return; const a = t * 1.3 + i; d.root.position.set(base[i].x + Math.cos(a) * 1.1, base[i].y, base[i].z + Math.sin(a) * 1.1); d.root.rotation.y = -a; }); if (window.__crowd) requestAnimationFrame(window.__crowd); }; window.__crowd();
    });
    await cam(Math.PI, 5, 2.6, 1.2, 50); await wait(3500); await shot("crowd");
    await S(() => { window.__crowd = null; window.__camOv = null; const g = window.__gt; for (const d of g.dummies.splice(0)) { d.root.removeFromParent(); d.dispose?.(); } });
    // customisation: the creator (open world: Esc → Settings → Character → Edit look; no creator stop on first entry)
    await p.mouse.click(480, 300); await p.keyboard.press("Escape");
    await p.click('.gt-set-tabs [data-tab="Character"]', { timeout: 30000 }).catch(() => {});
    await p.click(".gt-set [data-avatar]", { timeout: 15000 }).catch(() => {});
    const cr = await p.waitForSelector(".gt-creator", { timeout: 60000 }).then(() => true).catch(() => false);
    if (cr) {
      await wait(1500);
      for (const [k, v] of [["build", "0"], ["hair", "5"], ["top", "2"], ["bottom", "2"]]) { await p.click(`.gt-creator [data-k="${k}"] button[data-v="${v}"]`).catch(() => {}); await wait(400); }
      await S(() => { document.querySelectorAll(".gt-creator *").forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }); });
      await wait(2000); fs.mkdirSync(OUT, { recursive: true }); await (await p.$(".gt-creator-card")).screenshot({ path: path.join(OUT, "av3-custom.png") }); console.log("  shot av3-custom");
    }
  }
})();

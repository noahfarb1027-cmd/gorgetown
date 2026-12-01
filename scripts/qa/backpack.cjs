#!/usr/bin/env node
/**
 * Backpack QA (client/src/avatar.ts secondary(): the pack rides Bone.Pack, a child of the chest, with a small spring sway):
 * the pack stays on the torso. Measured each update: a point on the pack (its lower middle) against where it sits when
 * rigid on the chest (world metres). "dev" = largest offset, "jump" = largest change of that offset in one update.
 *   creator   "Make your student" (client/src/ui/creator.ts, opened on first entry): its own loop stepped through
 *             __gtCreator with uneven frame times (8–50 ms, hitches): idle turntable, 20 fps turntable, outfit / body
 *             edits (each rebuilds the preview avatar); the preview updates every frame at full detail
 *   game      the local player stepped at uneven frame times: walk, sprint, fast turns while sprinting, teleports,
 *             a long hitch, riding the bike; a remote player (net.ts remote path) walking, turning and teleporting
 *   rest      once still, the pack settles back onto the torso
 * (Pedestrians, world/life: the pack is in the shader's rigid torso group, so it cannot sway.)
 * Shots: docs/screens/pack-<tag>-{creator,walk}.png (tag: --tag=before|after, default after)
 * Usage: node scripts/qa/backpack.cjs [base=http://localhost:4780] [--tag=after] [--out=docs/screens] [--no-assert]
 * One browser, 1000×640, closed at the end.
 */
let chromium; try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4780").replace(/\/$/, "");
const OUT = opt("out", path.join(__dirname, "..", "..", "docs", "screens"));
const TAG = opt("tag", "after");
const ASSERT = !args.includes("--no-assert");
// limits (metres): a pack swaying a few cm is fine; a jump of more than ~1.5 cm between two frames reads as a pop
const DEV_MAX = 0.04, JUMP_MAX = 0.015, REST_MAX = 0.004;

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1000, height: 640 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 240)); });
  const results = {}; const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const S = (f, a) => p.evaluate(f, a);
  const fmt = (r) => `dev ${(r.dev * 100).toFixed(2)} cm, jump ${(r.jump * 100).toFixed(2)} cm, angle ${r.ang.toFixed(1)}°, ${r.n} updates`;
  const judge = (name, r) => ok(`${name}: pack stays on the torso`, r.n > 20 && r.dev <= DEV_MAX && r.jump <= JUMP_MAX && Number.isFinite(r.dev), fmt(r));
  fs.mkdirSync(OUT, { recursive: true });
  try {
    await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&story=0", { timeout: 180000 });
    await S(() => { localStorage.clear(); sessionStorage.clear(); }); // first entry: the creator opens
    await p.reload({ timeout: 180000 });
    // the landing card: "Are you at Cornell?" → No = the open world, one tap (a reload / a returning player goes straight in)
    await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 180000 });
    if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
    ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 400000 }).then(() => true).catch(() => false));
    ok("creator opens on first entry", await p.waitForFunction(() => !!window.__gtCreator, null, { timeout: 60000 }).then(() => true).catch(() => false));

    // ── in-page probe: pack offset from its rigid place on the chest, per update ──
    await S(() => {
      const g = window.__gt, V = g.player.pos.constructor, M = g.camera.matrixWorld.constructor;
      const pt = new V(), rest = new V(), off = new V(), last = new V(), m = new M();
      let seeded = false;
      // the pack's lower middle in pack-bone space (body units; the bone hangs from the top of the pack)
      const P = [0, -0.26, 0.08];
      window.__pack = {
        reset() { seeded = false; return { dev: 0, jump: 0, ang: 0, n: 0, worstAt: -1 }; },
        sample(a, R) {
          a.root.updateMatrixWorld(true); // what the renderer does before drawing this frame
          pt.set(P[0], P[1], P[2]).applyMatrix4(a.packBone.matrixWorld);
          m.compose(a.packBone.position, a.packBone.quaternion.clone().identity(), a.packBone.scale);
          rest.set(P[0], P[1], P[2]).applyMatrix4(m).applyMatrix4(a.chest.matrixWorld);
          off.subVectors(pt, rest);
          const d = off.length();
          if (!Number.isFinite(d)) { R.dev = NaN; return; }
          if (seeded) { const j = off.distanceTo(last); if (j > R.jump) { R.jump = j; R.worstAt = R.n; } }
          last.copy(off); seeded = true;
          R.dev = Math.max(R.dev, d);
          const q = a.packBone.quaternion; R.ang = Math.max(R.ang, 2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180 / Math.PI);
          R.n++;
        },
      };
      // uneven frame times: 60 Hz with 120 / 144 Hz and 30 Hz frames, and a 50 ms hitch now and then (seeded)
      let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      window.__dts = (n) => Array.from({ length: n }, () => { const r = rnd(); return r < 0.06 ? 0.05 : r < 0.25 ? 1 / 144 : r < 0.4 ? 1 / 120 : r < 0.55 ? 1 / 30 : r < 0.6 ? 0.008 : 1 / 60; });
    });

    // ── creator ──
    const creator = (sec, dtFixed) => S(([sec, dtFixed]) => {
      const C = window.__gtCreator, R = window.__pack.reset();
      C.hold(true);
      let t = 0; const dts = window.__dts(Math.ceil(sec * 60));
      for (const dt0 of dts) { const dt = dtFixed || dt0; C.step(dt); window.__pack.sample(C.avatar(), R); t += dt; if (t >= sec) break; }
      C.hold(false);
      R.lod = C.avatar().lod; return R;
    }, [sec, dtFixed || 0]);
    await p.waitForTimeout(1500);
    const cIdle = await creator(5);
    judge("creator: idle turntable (uneven frames)", cIdle);
    ok("creator: preview at full detail (hi LOD)", cIdle.lod === "hi", `lod ${cIdle.lod}`);
    const cSlow = await creator(5, 0.05);
    judge("creator: turntable at 20 fps", cSlow);
    // edits: click real options (each rebuilds the preview avatar), a few frames between clicks
    const edits = [['[data-k="build"] [data-v="1"]'], ['[data-k="h"] [data-v="4"]'], ['[data-k="top"] [data-v="1"]'], ['[data-k="hoodie"] button:nth-child(3)'], ['[data-k="goose"] [data-v="1"]'], ['[data-k="h"] [data-v="-4"]'], ['[data-k="build"] [data-v="0"]'], ['[data-k="goose"] [data-v="0"]']];
    const cEdit = { dev: 0, jump: 0, ang: 0, n: 0 };
    for (const [sel] of edits) {
      await p.click(`.gt-creator ${sel}`);
      const r = await creator(0.6);
      cEdit.dev = Math.max(cEdit.dev, r.dev); cEdit.jump = Math.max(cEdit.jump, r.jump); cEdit.ang = Math.max(cEdit.ang, r.ang); cEdit.n += r.n;
    }
    judge("creator: outfit / body edits (rebuilds)", cEdit);
    await S(() => window.__gtCreator.step(1 / 60));
    await p.locator(".gt-creator-stage").screenshot({ path: path.join(OUT, `pack-${TAG}-creator.png`) });
    await p.click(".gt-creator [data-a=done]");
    await p.waitForTimeout(1500);
    // a mode chooser may follow the creator (signed-in builds): take free roam
    if (await p.locator(".sy-scrim [data-m=free]").count()) await p.click(".sy-scrim [data-m=free]");

    // ── game: local player ──
    await p.mouse.click(500, 320);
    await S(() => {
      const g = window.__gt, pl = g.player;
      window.__spot = { x: pl.pos.x, z: pl.pos.z };
      window.__run = (sec, o = {}) => {
        const R = window.__pack.reset(), a = pl.avatar, bk = g.bikes, I = pl.input;
        const dts = o.dt ? Array(Math.ceil(sec / o.dt)).fill(o.dt) : window.__dts(Math.ceil(sec * 60));
        let t = 0, i = 0; const ry0 = pl.ry;
        for (const dt of dts) {
          if (o.spin) pl.ry = ry0 + Math.sin(t * o.spin) * 2.2;           // fast left / right turns
          if (o.tpEvery && i > 0 && i % o.tpEvery === 0) g.tp(window.__spot.x + (i % (2 * o.tpEvery) ? 40 : 0), window.__spot.z);
          if (o.hitchAt === i) { pl.tick(0.25); if (bk) bk.update(0.25); }
          if (o.joy) I.joy.set(o.joy[0] * Math.sign(Math.sin(t * 1.3)), o.joy[1]);
          pl.tick(dt); if (bk) bk.update(dt);
          window.__pack.sample(a, R); t += dt; i++; if (t >= sec) break;
        }
        if (o.joy) I.joy.set(0, 0);
        return R;
      };
    });
    const run = (sec, o) => S(([sec, o]) => window.__run(sec, o), [sec, o || {}]);
    const home = () => S(() => { const g = window.__gt; g.tp(window.__spot.x, window.__spot.z); });
    await home(); await run(1);
    await p.keyboard.down("KeyW"); const walk = await run(4); await p.keyboard.up("KeyW");
    judge("game: walk", walk);
    await home(); await run(1);
    await p.keyboard.down("KeyW"); await p.keyboard.press("ShiftLeft"); await p.keyboard.down("ShiftLeft");
    const spr = await run(4);
    judge("game: sprint", spr);
    const sprTurn = await run(4, { spin: 3.2 });
    judge("game: sprint with fast turns", sprTurn);
    const hitch = await run(2, { hitchAt: 40 });
    judge("game: sprint through a 250 ms hitch", hitch);
    await p.keyboard.up("ShiftLeft"); await p.keyboard.up("KeyW");
    await home(); await run(1);
    const spin = await run(3, { spin: 5 });
    judge("game: fast turns standing", spin);
    await p.keyboard.down("KeyW");
    const tp = await run(4, { tpEvery: 45 });
    await p.keyboard.up("KeyW");
    judge("game: teleports while walking", tp);
    await home();
    const settle = await run(2.5);
    const restNow = await S(() => { const R = window.__pack.reset(); window.__pack.sample(window.__gt.player.avatar, R); return R; });
    ok("rest: the pack settles back onto the torso", restNow.dev <= REST_MAX, `${(restNow.dev * 100).toFixed(2)} cm after 2.5 s still (settling: ${fmt(settle)})`);
    // screenshot: walking, seen from behind-ish
    await p.keyboard.down("KeyW"); await run(1.2, { dt: 1 / 60 }); await p.keyboard.up("KeyW");
    await p.waitForTimeout(1500);
    await p.screenshot({ path: path.join(OUT, `pack-${TAG}-walk.png`) });

    // ── game: bike ──
    const bike = await S(async () => {
      const g = window.__gt, bk = g.bikes; if (!bk) return { skip: "no bikes" };
      return { ok: true };
    });
    if (!bike.skip) {
      await home(); await run(0.5);
      await p.keyboard.press("KeyB");
      await run(6, { dt: 1 / 60 });
      await p.waitForFunction(() => { const e = document.querySelector(".gt-prompt"); return !!e && !e.hidden && /ride your bike/i.test(e.textContent); }, null, { timeout: 20000, polling: 250 }).catch(() => {});
      await p.keyboard.press("KeyE");
      await run(2.5, { dt: 1 / 60 });
      const mode = await S(() => window.__gt.bikes.mode);
      if (mode === "ride") {
        const ride = await run(5, { joy: [0.8, 1] });
        judge("game: riding the bike (uneven frames, weaving)", ride);
      } else ok("game: riding the bike", false, `could not mount (mode ${mode})`);
    } else console.log("- bike skipped:", bike.skip);

    // ── remote player ──
    const rem = await S(() => {
      const g = window.__gt, r = g.net.debugRemote ? g.net.debugRemote() : null; if (!r) return { err: "no debugRemote" };
      const R = window.__pack.reset(), x0 = g.player.pos.x + 3, z0 = g.player.pos.z - 4, y0 = g.player.pos.y;
      const dts = window.__dts(360); let t = 0, nf = 0, ry = 0;
      for (let i = 0; i < dts.length; i++) {
        const dt = dts[i]; t += dt;
        if (t - nf >= 0.05) { nf = t; ry = -Math.PI / 2 + Math.sin(t * 3) * 1.5; const jumpX = t > 4 ? 30 : 0; r.feed({ x: x0 + jumpX + Math.min(t, 3.5) * 4.5, y: y0, z: z0 + Math.sin(t * 2) * 1.5, ry, a: 2, s: 1 | 0x10, v: 0 }); }
        g.net.tick(dt);
        window.__pack.sample(r.avatar, R);
      }
      r.drop(); return R;
    });
    if (rem.err) ok("remote player", false, rem.err); else judge("remote: running, turning, teleport", rem);

    ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  } catch (e) {
    console.log("FAILED:", e.message); results.crash = false;
  } finally {
    await b.close();
  }
  const fails = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(fails.length ? `\n${fails.length} failed: ${fails.join("; ")}` : "\nall passed");
  process.exit(ASSERT && fails.length ? 1 : 0);
})();

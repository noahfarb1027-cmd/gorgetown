#!/usr/bin/env node
/**
 * Big Red Bikes QA (docs/REFERENCE_SSIM.md "(b) Bike riding", spec "Big Red Bikes"; client/src/bike/):
 *   docks         bike-share docks placed on real racks (≥ 10), each with bikes
 *   call          B calls your bike: it rolls in along a clear line (never inside a building) and parks beside you
 *   mount         E (the real prompt) → approach, mount animation, riding
 *   route         ride across the Arts Quad and up Libe Slope, then coast back down: climbing is slower than the flat,
 *                 the descent is faster; wheels never sink into the ground
 *   sync          wheel turns = distance / r; crank turns = distance / gear development while pedalling; pedals level
 *                 when coasting; lean grows with speed × turn rate and stays within ±25°
 *   rider IK      feet on the pedals (≤ 2 cm in 95 % of frames), hands on the grips
 *   hop, bell     Space hops (≥ 0.2 m); H rings (state bit sent)
 *   collision     riding into a wall bumps you back: never inside the building
 *   door          riding at a door: you get off outside and the bike is parked by the door
 *   share         take a bike from a dock (count −1), ride, dock it again (count back)
 *   remote        a remote player (net.ts remote path, fake server states) shows a bike, pedals and leans
 *   errors        no page errors
 * Shots: docs/screens/bike-{called,mount,ride,lean,stand,hop,dock,remote,door}.png (canvas renders, no HUD)
 * Usage: node scripts/qa/bike.cjs [base=http://localhost:4610] [--out=docs/screens]
 * One browser, 960×540, closed at the end. The game is stepped at a fixed 60 Hz from the page (software GL draws
 * ~2 fps here: too few frames to drive by wall-clock).
 */
let chromium; try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4610").replace(/\/$/, "");
const OUT = opt("out", path.join(__dirname, "..", "..", "docs", "screens"));

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
  const p = await ctx.newPage();
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 300)); });
  const results = {}; const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const S = (f, a) => p.evaluate(f, a);
  const wait = (ms) => p.waitForTimeout(ms);
  // a canvas render of the current frame (the game's own pipeline, via host.photograph) saved as a PNG
  // side: optional camera placement (a = angle from the rider's heading, d = distance, h = height; who = "remote")
  const shot = async (name, side) => {
    const data = await S(async (side) => {
      if (side) {
        const g = window.__gt, A = side.who === "remote" && window.__rem ? window.__rem.avatar.root : g.player.avatar.root, P = A.position, ry = A.rotation.y, c = g.camera, a = ry + side.a;
        c.position.set(P.x - Math.sin(a) * side.d, P.y + side.h, P.z - Math.cos(a) * side.d); c.lookAt(P.x, P.y + 0.85, P.z);
      }
      const bl = await window.__gt.host.photograph(); const buf = new Uint8Array(await bl.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); }, side || null);
    const f = path.join(OUT, `bike-${name}.png`);
    // photograph() gives a JPEG; re-encode as PNG through the page (keeps the docs/screens convention)
    const png = await S(async (b64) => { const img = new Image(); img.src = "data:image/jpeg;base64," + b64; await img.decode(); const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; c.getContext("2d").drawImage(img, 0, 0); return c.toDataURL("image/png").split(",")[1]; }, data);
    fs.writeFileSync(f, Buffer.from(png, "base64")); console.log("  shot", path.relative(process.cwd(), f));
  };
  try {
    await p.goto(base + "/?hour=15&wx=clear&q=low&intro=0&life=0&story=0", { timeout: 120000 });
    await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); });
    await p.reload({ timeout: 120000 });
    // the landing (current builds): "Are you at Cornell?" → No = the open world; older builds: one-tap "Open World" / a name field
    await p.waitForFunction(() => document.querySelector("button#no, button#open, input") || window.__gt, null, { timeout: 90000 });
    if (await p.locator("button#no").count()) await p.click("button#no");
    else if (await p.locator("button#open").count()) await p.click("button#open");
    else if (await p.locator("input").count()) { await p.fill("input", "Bike Bot"); await p.keyboard.press("Enter"); }
    ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.bikes && window.__gt.extras, null, { timeout: 240000 }).then(() => true).catch(() => false));
    await wait(4000);
    await p.mouse.click(480, 300);
    // the in-page driver: steps Player.tick + bikes.update at 60 Hz; optional autopilot through waypoints (joystick)
    await S(() => {
      const g = window.__gt, bk = g.bikes, pl = g.player, I = pl.input, W = g.world;
      bk.setMeasure(true);
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      window.__step = (sec, o = {}) => {
        const n = Math.round(sec * 60), out = { samples: [], reached: 0, minY: 1e9 };
        let wi = 0;
        for (let i = 0; i < n; i++) {
          if (o.wps && wi < o.wps.length) {
            const w = o.wps[wi], dx = w[0] - pl.pos.x, dz = w[1] - pl.pos.z, d = Math.hypot(dx, dz);
            if (d < (o.reach ?? 5)) { wi++; out.reached = wi; continue; }
            const want = Math.atan2(-dx, -dz), err = wrap(want - bk.ride.yaw);
            I.joy.set(Math.max(-1, Math.min(1, -err * 2.2)), o.coast ? 0 : o.pedal ?? 1);
          } else if (o.wps) I.joy.set(0, o.release && bk.ride.v <= 0.35 ? 0 : -1); // all reached: brake (release: let go once stopped — S held at a stop walks the bike backwards)
          else if (o.joy) I.joy.set(o.joy[0], o.joy[1]);
          if (o.keys) for (const k of o.keys) I.keys.add(k);
          if (o.at === i && o.hop) I.jumpPressed = true;
          pl.tick(1 / 60); bk.update(1 / 60);
          const D = bk.ride, f = W.floorAt(pl.pos.x, pl.pos.z, pl.pos.y + 0.5);
          out.samples.push({ x: pl.pos.x, y: pl.pos.y, z: pl.pos.z, v: D.v, lean: (D.lean + D.counter) * 180 / Math.PI, yr: D.yawRate, crank: D.crank, wheel: D.wheel, gear: D.gear, ped: D.pedalling, h: D.h, floor: f, foot: bk.debug().rider.foot, hand: bk.debug().rider.hand, mode: bk.mode });
        }
        I.joy.set(0, 0); if (o.keys) for (const k of o.keys) I.keys.delete(k);
        // seconds of game time went by in one page frame: tell the game server, or its speed check "corrects" a long
        // stretch (Libe Slope's 115 m climb) straight back to where the step began
        g.net.teleport(pl.pos.x, pl.pos.y, pl.pos.z);
        return out;
      };
    });
    const step = (sec, o) => S(([sec, o]) => { const r = window.__step(sec, o); return r; }, [sec, o || {}]);
    const dbg = () => S(() => window.__gt.bikes.debug());
    // updateContext runs every 0.25 s of game time: at a software-GL frame rate (~2 fps) that is seconds of wall time,
    // so wait for the visible prompt to match (up to 15 s) instead of a fixed pause
    const promptNow = async (re) => { await p.waitForFunction((src) => { const e = document.querySelector(".gt-prompt"); return !!e && !e.hidden && new RegExp(src, "i").test(e.textContent); }, re.source, { timeout: 15000, polling: 250 }).catch(() => {}); return S(() => { const e = document.querySelector(".gt-prompt"); return e && !e.hidden ? e.textContent : ""; }); };

    // ── docks ──
    const d0 = await dbg();
    ok("≥ 10 bike-share docks on real racks", d0.docks.length >= 10, `${d0.docks.length} docks: ${d0.docks.map((d) => d.name).slice(0, 6).join(", ")}…`);
    ok("docks hold bikes", d0.docks.every((d) => d.n >= 2));

    // ── call your bike (B) at the Arts Quad ──
    const start = await S(() => { const g = window.__gt, B = g.world.buildings; const pts = ["2013", "2003", "2004", "2002", "2001", "2007", "2008"].map((f) => B.byFac.get(f)?.[0]).filter(Boolean); return { x: pts.reduce((s, q) => s + q.cx, 0) / pts.length, z: pts.reduce((s, q) => s + q.cz, 0) / pts.length }; });
    await S((s) => { const g = window.__gt; g.tp(s.x + 8, s.z + 18); g.player.face(0, 0.3); g.world.resetSweep(); }, start);
    // move the parked bike far away first so it has to come
    await S(() => { const bk = window.__gt.bikes, o = bk.own; if (o) { o.x += 300; o.rig.group.position.x += 300; } });
    await p.keyboard.press("KeyB");
    const roll = await S(() => {
      const g = window.__gt, bk = g.bikes, W = g.world, path = [];
      let shotAt = null;
      for (let i = 0; i < 60 * 5; i++) {
        g.player.tick(1 / 60); bk.update(1 / 60);
        const o = bk.own; if (!o) continue;
        path.push([o.x, o.y, o.z]);
        if (i === 60 * 1.4) shotAt = [o.x, o.z];
      }
      const inside = path.filter(([x, y, z]) => { const v = new g.player.pos.constructor(x, y, z); W.collideAt(v, 0.25); return Math.hypot(v.x - x, v.z - z) > 0.08; }).length;
      const o = bk.own, P = g.player.pos;
      return { n: path.length, inside, dist: o ? Math.hypot(o.x - P.x, o.z - P.z) : 99, travelled: path.length > 1 ? Math.hypot(path[path.length - 1][0] - path[0][0], path[path.length - 1][2] - path[0][2]) : 0, rolling: bk.debug().own?.rolling };
    });
    ok("B: your bike rolls in and parks beside you", roll.dist < 3 && !roll.rolling, `${roll.dist.toFixed(2)} m away after rolling ${roll.travelled.toFixed(1)} m`);
    ok("the called bike never passes through solids", roll.inside === 0, `${roll.inside} of ${roll.n} samples inside`);
    // a mid-roll picture: call again from a little further and shoot during the roll
    await S(() => { const bk = window.__gt.bikes, o = bk.own; o.x += 9; o.z -= 4; o.rig.group.position.x += 9; o.rig.group.position.z -= 4; });
    await S(() => { const g = window.__gt; g.player.face(g.player.ry + 0.6, 0.28); });
    await p.keyboard.press("KeyB");
    await S(() => { const g = window.__gt; for (let i = 0; i < 60 * 1.3; i++) { g.player.tick(1 / 60); g.bikes.update(1 / 60); } });
    await shot("called");
    await S(() => { const g = window.__gt; for (let i = 0; i < 60 * 4; i++) { g.player.tick(1 / 60); g.bikes.update(1 / 60); } });

    // ── mount with the real E prompt ──
    const prompt = await promptNow(/ride your bike/);
    ok("prompt: Ride your bike", /ride your bike/i.test(prompt), prompt.trim());
    await p.keyboard.press("KeyE");
    await step(0.75);
    await shot("mount", { a: Math.PI / 2 + 0.5, d: 3.4, h: 1.2 });
    await step(1.2);
    const m1 = await dbg();
    ok("mounted: riding", m1.mode === "ride", m1.mode);

    // ── ride across the Arts Quad (autopilot through waypoints) ──
    const quad = await S((s) => {
      const bk = window.__gt.bikes, P = window.__gt.player.pos, y = P.y;
      // pick open lines across the quad (from where we are toward the far side), clear for a bike
      const pts = []; let cx = P.x, cz = P.z;
      for (const [dx, dz] of [[-20, -40], [-40, -70], [-10, -110], [30, -80], [40, -30]]) {
        const tx = s.x + dx, tz = s.z + dz + 40;
        if (bk.qaLineClear(cx, cz, tx, tz, y)) { pts.push([tx, tz]); cx = tx; cz = tz; }
      }
      return pts;
    }, start);
    const q = await step(30, { wps: quad, reach: 5 });
    const qs = q.samples, qv = Math.max(...qs.map((s) => s.v));
    ok("ride across the Arts Quad", q.reached >= Math.max(1, quad.length - 1), `${q.reached}/${quad.length} waypoints, top ${qv.toFixed(1)} m/s`);
    await shot("ride", { a: -Math.PI / 2, d: 3.0, h: 1.1 });
    // sync: wheel and crank vs distance (pedalling stretch)
    const sync = (ss) => {
      let dist = 0, wheel = 0, crankErr = 0, crankN = 0;
      for (let i = 1; i < ss.length; i++) {
        const a = ss[i - 1], c = ss[i]; const dd = Math.hypot(c.x - a.x, c.z - a.z) * Math.sign(c.v || 1);
        dist += Math.abs(c.v) / 60; wheel += c.wheel - a.wheel;
        if (a.ped && c.ped && a.gear === c.gear && c.v > 1.5) { const devm = [3.0, 4.4, 6.2][c.gear]; const exp = (Math.abs(c.v) / 60) / devm * Math.PI * 2; crankErr += Math.abs((c.crank - a.crank) - exp) / exp; crankN++; }
        void dd;
      }
      return { wheelErr: Math.abs(wheel * 0.34 - dist) / Math.max(1, dist), crank: crankN ? crankErr / crankN : 0, n: crankN };
    };
    const sy = sync(qs);
    ok("wheels turn with the speed (v / r)", sy.wheelErr < 0.01, `${(sy.wheelErr * 100).toFixed(2)} %`);
    ok("pedals turn with the wheels through the gear", sy.n > 30 && sy.crank < 0.03, `${(sy.crank * 100).toFixed(2)} % over ${sy.n} frames`);

    // ── lean: a hard turn at speed ──
    const ln = await step(3.5, { joy: [-1, 1] });
    const leans = ln.samples.map((s) => s.lean), maxLean = Math.max(...leans.map(Math.abs));
    const fast = ln.samples.filter((s) => s.v > 4);
    const leanOk = fast.every((s) => Math.abs(s.lean) <= 25.5);
    const expect = fast.length ? fast[fast.length - 1] : null;
    ok("lean from speed × turn rate, within ±25°", maxLean > 8 && leanOk, `max ${maxLean.toFixed(1)}°` + (expect ? `, at ${expect.v.toFixed(1)} m/s ω ${expect.yr.toFixed(2)}: ${expect.lean.toFixed(1)}° vs atan(vω/g) ${(Math.atan(expect.v * expect.yr / 9.81) * 180 / Math.PI).toFixed(1)}°` : ""));
    await shot("lean", { a: 0.25, d: 4.2, h: 1.3 });
    // coasting: pedals settle level
    const co = await step(1.5, { joy: [0, 0] });
    const last = co.samples[co.samples.length - 1];
    ok("coasting: pedals stop level", !last.ped && Math.abs(Math.sin(last.crank)) < 0.05, `sin(crank) ${Math.sin(last.crank).toFixed(3)}`);

    // ── IK: feet on pedals, hands on grips ──
    const all = [...qs, ...ln.samples].filter((s) => s.mode === "ride");
    const feet = all.map((s) => s.foot).sort((a, b) => a - b), p95 = feet[Math.floor(feet.length * 0.95)] ?? 1;
    const hands = all.map((s) => s.hand).sort((a, b) => a - b), h95 = hands[Math.floor(hands.length * 0.95)] ?? 1;
    ok("IK: feet on the pedals ≤ 2 cm (95 %)", p95 <= 0.02, `p95 ${(p95 * 100).toFixed(2)} cm`);
    ok("IK: hands on the grips ≤ 2 cm (95 %)", h95 <= 0.02, `p95 ${(h95 * 100).toFixed(2)} cm`);
    const sink = all.filter((s) => s.y < s.floor - 0.03).length;
    ok("wheels never below the ground", sink === 0, `${sink} samples`);

    // ── hop + bell ──
    await step(1.5, { joy: [0, 1] });
    const hp = await step(0.9, { joy: [0, 0.6], hop: true, at: 1 });
    const hTop = Math.max(...hp.samples.map((s) => s.h));
    ok("Space: bunny hop", hTop >= 0.2, `${hTop.toFixed(2)} m`);
    await step(0.2, { joy: [0, 0.6], hop: true, at: 1 });
    await shot("hop", { a: -Math.PI / 2, d: 3.4, h: 0.9 });
    await p.keyboard.press("KeyH");
    const bell = await S(() => ({ bells: window.__gt.bikes.stats.bells, s: window.__gt.player.avatar.netOverride?.s ?? 0, code: window.__gt.player.avatar.netCode }));
    ok("H: bell (state bit for other players)", bell.bells >= 1, `bells ${bell.bells}`);
    await step(0.1, { joy: [0, 0.3] });
    const ns = await S(() => ({ s: window.__gt.player.avatar.netOverride?.s ?? 0, code: window.__gt.player.avatar.netCode }));
    ok("riding sends bike state 7 (+ bell bit)", (ns.code & 0x0f) === 7 && (ns.s & 0x40) !== 0, `s=0x${ns.s.toString(16)}`);

    // ── Libe Slope: climb east, then coast down west ──
    const libeZ = -130;
    await S(([z]) => { const g = window.__gt, bk = g.bikes; bk.getOff(); for (let i = 0; i < 60 * 3; i++) { g.player.tick(1 / 60); bk.update(1 / 60); } }, [libeZ]);
    await S(([z]) => { const g = window.__gt; g.tp(-262, z); g.player.face(Math.PI / 2 * -1, 0.3); g.world.resetSweep(); }, [libeZ]);
    await S(() => { const bk = window.__gt.bikes; bk.call(); const g = window.__gt; for (let i = 0; i < 60 * 5; i++) { g.player.tick(1 / 60); bk.update(1 / 60); } const o = bk.own; if (o) bk.getOn(o); for (let i = 0; i < 60 * 3; i++) { g.player.tick(1 / 60); bk.update(1 / 60); } });
    const up = await step(40, { wps: [[-200, libeZ], [-160, libeZ], [-128, libeZ]], reach: 4 });
    const flatV = qv;
    const climb = up.samples.filter((s, i) => i > 60 && s.x > -230 && s.x < -150 && s.mode === "ride");
    const climbV = climb.length ? climb.reduce((a, s) => a + s.v, 0) / climb.length : 0;
    const rise = up.samples.length ? up.samples[up.samples.length - 1].y - up.samples[0].y : 0;
    ok("climb Libe Slope: slower than the flat", climbV > 1.5 && climbV < flatV - 1, `climb avg ${climbV.toFixed(2)} m/s vs flat top ${flatV.toFixed(2)} m/s, rose ${rise.toFixed(1)} m, ${up.reached}/3 waypoints`);
    const gears = new Set(climb.map((s) => s.gear));
    ok("climbing stands on the pedals / low gears", climb.some((s) => s.gear <= 1), `gears ${[...gears].map((g) => g + 1).join(",")}`);
    await step(0.8, { joy: [0, 1], keys: ["ShiftLeft"] }); // Shift: standing on the pedals
    await shot("stand", { a: Math.PI / 2, d: 3.0, h: 1.0 });
    // turn round and coast down
    await step(4, { joy: [1, 0.4] });
    const down = await step(14, { wps: [[-170, libeZ], [-240, libeZ], [-275, libeZ]], reach: 4, coast: true });
    const dv = Math.max(...down.samples.map((s) => s.v));
    ok("coasting down Libe Slope is fast (gravity)", dv > flatV + 0.5, `top ${dv.toFixed(2)} m/s coasting (flat pedalling top ${flatV.toFixed(2)})`);
    const sink2 = [...up.samples, ...down.samples].filter((s) => s.mode === "ride" && s.y < s.floor - 0.03).length;
    ok("wheels on the ground on the slope", sink2 === 0, `${sink2} samples below`);

    // ── collision: ride into a wall (no door near) ──
    const wall = await S(() => {
      const g = window.__gt, B = g.world.buildings, bk = g.bikes;
      for (const fac of ["2013", "2001", "2003", "2004", "2008", "2002"]) {
        const b = B.byFac.get(fac)?.[0]; if (!b) continue;
        // aim at the centre from 8 directions; the wall is where the building line test first hits
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2, nx = Math.sin(a), nz = Math.cos(a);
          const sx = b.cx + nx * 60, sz = b.cz + nz * 60, y = g.world.floorAt(sx, sz, 999);
          const t = B.segmentHit(sx, sz, b.cx, b.cz, y + 0.3); if (t >= 1) continue;
          const mx = sx + (b.cx - sx) * t, mz = sz + (b.cz - sz) * t;
          const s2x = mx + nx * 18, s2z = mz + nz * 18;
          if (B.doorNear(mx + nx * 1.5, mz + nz * 1.5, 7)) continue;
          if (!bk.qaLineClear(s2x, s2z, mx + nx * 2.5, mz + nz * 2.5, y)) continue;
          return { sx: s2x, sz: s2z, mx: b.cx, mz: b.cz, wx: mx, wz: mz, nx, nz, fac };
        }
      }
      return null;
    });
    if (wall) {
      await S((w) => { const g = window.__gt, bk = g.bikes; bk.getOff(); for (let i = 0; i < 60 * 3; i++) { g.player.tick(1 / 60); bk.update(1 / 60); } g.tp(w.sx, w.sz); g.world.resetSweep(); const ry = Math.atan2(w.nx, w.nz); g.player.face(ry, 0.3); bk.call(); for (let i = 0; i < 60 * 5; i++) { g.player.tick(1 / 60); bk.update(1 / 60); } if (bk.own) bk.getOn(bk.own); for (let i = 0; i < 60 * 3; i++) { g.player.tick(1 / 60); bk.update(1 / 60); } }, wall);
      const b0 = (await dbg()).stats.bumps;
      const hit = await step(9, { wps: [[wall.mx, wall.mz]], reach: 0.1 });
      const st = await dbg();
      const inside = await S((w) => { const g = window.__gt, P = g.player.pos, v = P.clone(); g.world.collideAt(v, 0.3); return { push: Math.hypot(v.x - P.x, v.z - P.z), dWall: (P.x - w.wx) * w.nx + (P.z - w.wz) * w.nz, side: (P.x - w.mx) * w.nx + (P.z - w.mz) * w.nz, front: (() => { const f = P.clone(), ry = g.player.ry; f.x -= Math.sin(ry) * 0.87; f.z -= Math.cos(ry) * 0.87; const v2 = f.clone(); g.world.collideAt(v2, 0.03); return Math.hypot(v2.x - f.x, v2.z - f.z); })() }; }, wall);
      const vmax = Math.max(...hit.samples.map((s) => s.v));
      ok("collision with a building: bumped, never inside", st.stats.bumps > b0 && inside.push < 0.05 && inside.front < 0.05 && inside.side > 0, `bumps +${st.stats.bumps - b0} at up to ${vmax.toFixed(1)} m/s; rider clear of solids (push ${inside.push.toFixed(3)} m), front tyre clear (${inside.front.toFixed(3)} m), on the outside (${inside.dWall.toFixed(2)} m from the footprint line) (${wall.fac})`);
    } else ok("collision with a building: found a wall to test", false);

    // ── door: ride at a real door → off, bike parked outside ──
    const door = await S(() => {
      const g = window.__gt, B = g.world.buildings, bk = g.bikes;
      for (const fac of ["2013", "2010", "2047", "2001", "2003", "2020", "2026"]) {
        const b = B.byFac.get(fac)?.[0]; if (!b) continue;
        for (const d of B.doorsOf(b)) {
          const sx = d.x + d.nx * 16, sz = d.z + d.nz * 16, y = g.world.floorAt(sx, sz, 999);
          if (Math.abs(y - d.y) > 2) continue;
          if (!bk.qaLineClear(sx, sz, d.x + d.nx * 3, d.z + d.nz * 3, y)) continue;
          return { sx, sz, x: d.x, z: d.z, nx: d.nx, nz: d.nz, fac };
        }
      }
      return null;
    });
    if (door) {
      await S((d) => { const g = window.__gt, bk = g.bikes; bk.getOff(); for (let i = 0; i < 60 * 3; i++) { g.player.tick(1 / 60); bk.update(1 / 60); } g.tp(d.sx, d.sz); g.world.resetSweep(); g.player.face(Math.atan2(d.nx, d.nz), 0.3); bk.call(); for (let i = 0; i < 60 * 5; i++) { g.player.tick(1 / 60); bk.update(1 / 60); } if (bk.own) bk.getOn(bk.own); for (let i = 0; i < 60 * 3; i++) { g.player.tick(1 / 60); bk.update(1 / 60); } }, door);
      await step(6, { wps: [[door.x, door.z]], reach: 0.1 });
      await step(1.5);
      const st = await dbg();
      const pos = await S((d) => { const g = window.__gt, P = g.player.pos, o = g.bikes.own; return { player: (P.x - d.x) * d.nx + (P.z - d.z) * d.nz, bike: o ? (o.x - d.x) * d.nx + (o.z - d.z) * d.nz : -1, indoor: g.player.indoor }; }, door);
      ok("door: you get off outside, bike parked by the door", st.stats.doorStops >= 1 && st.mode === "none" && pos.bike > 0.5 && pos.player > 0 && !pos.indoor, `doorStops ${st.stats.doorStops}, bike ${pos.bike.toFixed(1)} m out, you ${pos.player.toFixed(1)} m out (${door.fac})`);
      await shot("door", { a: 2.4, d: 6, h: 2.2 });
    } else ok("door: found a door to test", false);

    // ── bike share: take a bike from a dock, ride, dock it ──
    const dk = (await dbg()).docks.find((d) => d.n >= 2);
    await S((d) => { const g = window.__gt, fx = -Math.sin(d.ry), fz = -Math.cos(d.ry); g.tp(d.x - fx * 2.8, d.z - fz * 2.8); g.world.resetSweep(); g.player.face(d.ry, 0.35); }, dk);
    const dp = await promptNow(/take a big red bike/);
    await shot("dock");
    ok("dock prompt: Take a Big Red Bike", /take a big red bike/i.test(dp), dp.trim());
    await p.keyboard.press("KeyE");
    await step(3);
    const u = await dbg();
    const dNow = u.docks.find((d) => d.name === dk.name);
    ok("undock: riding a share bike, dock count −1", u.mode === "ride" && u.share && dNow.n === dk.n - 1, `${u.mode}, ${dk.name} ${dk.n} → ${dNow.n}`);
    await step(2.0, { joy: [0.5, 0.8] });
    // ride back to the dock: out behind the row, then in towards it, and stop there (as a player rides up to a dock)
    const [out, front] = await S((d) => { const fx = -Math.sin(d.ry), fz = -Math.cos(d.ry); return [[d.x - fx * 10, d.z - fz * 10], [d.x - fx * 3.4, d.z - fz * 3.4]]; }, dk);
    await step(12, { wps: [out, front], reach: 1.6, pedal: 0.5, release: true });
    await step(1);
    const rp = await promptNow(/dock the bike/);
    await p.keyboard.press("KeyE");
    await step(4);
    const back = await dbg();
    const dBack = back.docks.find((d) => d.name === dk.name);
    ok("dock it: prompt, bike back in the dock", /dock the bike/i.test(rp) && !back.share && back.mode === "none" && dBack.n === dk.n, `"${rp.trim()}", ${dk.name} now ${dBack.n}`);

    // ── remote player riding (net.ts remote path, fed fake states) ──
    const rem = await S(() => {
      const g = window.__gt, P = g.player.pos, ry = g.player.ry, r = g.net.debugRemote();
      window.__rem = r;
      const fx = -Math.sin(ry), fz = -Math.cos(ry);
      let x = P.x + fx * 4 + Math.cos(ry) * 1.5, z = P.z + fz * 4 - Math.sin(ry) * 1.5; const hd = ry + Math.PI / 2;
      const out = [];
      for (let i = 0; i < 120; i++) {
        x += -Math.sin(hd) * 5 / 60; z += -Math.cos(hd) * 5 / 60;
        r.feed({ x, y: g.world.floorAt(x, z, 999), z, ry: hd, a: 4, s: 7 | 0x10, v: 14 * 4 });
        g.net.tick(1 / 60);
        const a = r.avatar; out.push({ riding: a.riding, bike: !!a.root.getObjectByName("bike"), lean: a.root.rotation.z * 180 / Math.PI, crank: a.root.getObjectByName("bike-crank")?.parent.rotation.x ?? 0 });
      }
      const a = r.avatar;
      return { riding: out[out.length - 1].riding, bike: out[out.length - 1].bike, lean: out[out.length - 1].lean, crank: Math.abs(out[out.length - 1].crank - out[20].crank), scooter: a.root.children.some((c) => c.type === "Group" && c.name !== "bike" && c.visible && c.children.length === 6) };
    });
    ok("remote rider: bike shown, rider posed, leans", rem.riding && rem.bike && Math.abs(rem.lean - 14) < 3 && rem.crank > 1, `lean ${rem.lean.toFixed(1)}°, cranks turned ${rem.crank.toFixed(2)} rad`);
    await shot("remote", { who: "remote", a: -Math.PI / 2 + 0.3, d: 3.4, h: 1.2 });
    const off = await S(() => { const g = window.__gt, r = window.__rem; for (let i = 0; i < 30; i++) { r.feed({ x: r.avatar.root.position.x, y: r.avatar.root.position.y, z: r.avatar.root.position.z, ry: 0, a: 0, s: 1, v: 0 }); g.net.tick(1 / 60); } const a = r.avatar; const res = { riding: a.riding, bike: !!a.root.getObjectByName("bike") }; r.drop(); return res; });
    ok("remote got off: bike gone, walking again", !off.riding && !off.bike);

    ok("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  } catch (e) { console.error(e); ok("script ran", false, String(e).slice(0, 200)); }
  finally { await b.close(); }
  const fails = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(fails.length ? `\n${fails.length} FAILED: ${fails.join("; ")}` : "\nall bike checks passed");
  process.exit(fails.length ? 1 : 0);
})();

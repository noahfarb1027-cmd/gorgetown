#!/usr/bin/env node
/**
 * Small-interior camera check: enters small rooms in the real game (dorm rooms of every template, a residential
 * corridor, a cramped bathroom spot), walks in a step, and measures the third-person view: ceiling height, avatar
 * height, camera distance / height / pitch / FOV, the avatar's share of the screen height, whether it hides the screen
 * centre, and its opacity. Writes docs/screens/cam-<room>-<tag>.png and prints a table (JSON with --json=path).
 * Fails if the camera ends up inside a wall (a ray from the head to the camera is blocked) or inside the head.
 *
 * Usage: node scripts/qa/cam_rooms.cjs [base=http://localhost:4530] [--tag=after] [--json=out.json] [--noshots]
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4530").replace(/\/$/, "");
const TAG = opt("tag", "after"), JSON_OUT = opt("json", null), SHOTS = !args.includes("--noshots");
const DOCS = require("./lib/docs.cjs").shotsDir("cam_rooms");

// [name, fac, room, spot]: spot "spawn" walks in from the room's spawn; "bath" finds the tightest tiled spot on the floor
const ROOMS = [
  ["lowrise-double", "3206", "dorm:@lowrise_double", "spawn"],   // 3.4 × 4.1 m, 2.45 m ceiling
  ["townhouse-double", "3030A", "dorm:@townhouse_double", "spawn"], // 3.5 × 4.0 m, 2.4 m ceiling
  ["gothic-single", "3009", "dorm:@gothic", "spawn"],             // 3.2 × 3.6 m, 3.1 m ceiling
  ["sheldon-single", "3009", "dorm:@sheldon_single", "spawn"],    // 2.9 × 4.0 m, 2.9 m ceiling
  ["highrise-double", "3205", "dorm:@highrise_double", "spawn"],  // 3.5 × 4.3 m, 2.45 m ceiling
  ["lowrise-corridor", "3206", "floor", "spawn"],
  ["lowrise-bathroom", "3206", "floor", "bath"],
  ["lowrise-backtowall", "3206", "dorm:@lowrise_double", "wall"], // back 0.5 m from a wall: the camera has no room
  ["townhouse-backtowall", "3030A", "dorm:@townhouse_double", "wall"],
];

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const p = await browser.newPage({ viewport: { width: 1000, height: 640 } });
  p.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 200)));
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&story=0", { timeout: 120000 });
  await p.evaluate(() => { localStorage.setItem("gt_look_set", "1"); });
  await p.waitForSelector("button#no", { timeout: 60000 }); await p.click("button#no"); // landing "Are you at Cornell?" → No = open world
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.hasInteriors(), null, { timeout: 200000 });
  await p.waitForTimeout(2000);
  const rows = []; let bad = 0;
  for (const [name, fac, room, spot] of ROOMS) {
    const ok = await p.evaluate(async ([fac, room]) => { try { await window.__gt.room(fac, room); return !!window.__gt.inside(); } catch (e) { return String(e); } }, [fac, room]);
    if (ok !== true) { console.log(`SKIP ${name}: could not enter (${ok})`); continue; }
    await p.waitForTimeout(800);
    if (spot === "bath") {
      // the tiled floor patch whose free space around the head is smallest (a stall / the bathroom), still walkable
      await p.evaluate(() => {
        const g = window.__gt, sc = g.player.avatar.root.parent, rc = g.roomCam(), P = g.player.pos;
        let box = null; sc.traverse((o) => { if (o.isMesh && o.name === "tile") { o.geometry.computeBoundingBox(); box = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld); } });
        if (!box) return;
        const V = P.constructor; let best = null, bs = Infinity;
        for (let x = box.min.x + 0.4; x < box.max.x - 0.4; x += 0.35) for (let z = box.min.z + 0.4; z < box.max.z - 0.4; z += 0.35) {
          if (g.player.space.has && !g.player.space.has(x, z)) continue;
          const y = g.player.space.floorAt(x, z, 2); if (Math.abs(y) > 0.3) continue;
          const q = new V(x, y, z); g.player.space.collide(q, 0.32); if (Math.hypot(q.x - x, q.z - z) > 0.01) continue;
          const h = new V(x, y + 1.35, z); let s = 0, mn = 9;
          for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, d = rc.cast(h, new V(Math.sin(a), 0, Math.cos(a)), 6); s += d; mn = Math.min(mn, d); }
          if (mn > 0.45 && s < bs) { bs = s; best = q; }
        }
        if (best) { P.copy(best); g.player.vel.set(0, 0, 0); g.player.snapCamera(); }
      });
      await p.waitForTimeout(600);
    } else if (spot === "wall") {
      // the nearest wall around the spawn: stand 0.5 m from it, facing away (the camera wants to be behind, in the wall)
      await p.evaluate(() => {
        const g = window.__gt, rc = g.roomCam(), P = g.player.pos, V = P.constructor, h = new V(P.x, P.y + 1.35, P.z);
        let best = 0, bd = 99;
        for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, d = rc.cast(h, new V(Math.sin(a), 0, Math.cos(a)), 8); if (d < bd) { bd = d; best = a; } }
        const m = Math.max(0, bd - 0.5); P.x += Math.sin(best) * m; P.z += Math.cos(best) * m; g.player.vel.set(0, 0, 0);
        if (g.player.face) g.player.face(best); else { g.player.ry = best; g.player.input.yaw = best; g.player.snapCamera(); } // heading best = facing -(sin, cos): away from the wall
      });
      await p.waitForTimeout(1200);
    } else {
      await p.keyboard.down("KeyW"); await p.waitForTimeout(900); await p.keyboard.up("KeyW"); await p.waitForTimeout(900);
    }
    const m = await p.evaluate(() => {
      const g = window.__gt, cam = g.camera, pl = g.player, av = pl.avatar.root, rc = g.roomCam();
      const V = pl.pos.constructor, head = new V(pl.pos.x, pl.pos.y + 1.35, pl.pos.z);
      // avatar extent: the skinned mesh's posed box (feet to hair)
      const mesh = av.getObjectByName("avatar"); mesh.computeBoundingBox(); const bb = mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      const hgt = bb.max.y - bb.min.y;
      let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
      for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) { const s = new V(x, y, z).project(cam); x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); }
      const frac = (Math.min(1, y1) - Math.max(-1, y0)) / 2, wfrac = (Math.min(1, x1) - Math.max(-1, x0)) / 2;
      const centre = av.visible && x0 < 0 && x1 > 0 && y0 < 0 && y1 > 0;
      const d = cam.position.distanceTo(head), dir = cam.position.clone().sub(head).normalize();
      const blocked = rc ? rc.cast(head, dir, d) < d - 0.05 : false;
      const mat = mesh.material; const op = av.visible ? (mat.transparent ? mat.opacity : 1) : 0;
      return { ceil: +(rc?.height ?? 0).toFixed(2), avatarH: +hgt.toFixed(2), camDist: +d.toFixed(2), camY: +(cam.position.y - pl.pos.y).toFixed(2), pitch: +Math.asin((cam.position.y - head.y) / Math.max(d, 1e-3)).toFixed(2),
        fov: +cam.fov.toFixed(1), screenH: +frac.toFixed(2), screenW: +wfrac.toFixed(2), coversCentre: centre, opacity: +op.toFixed(2), wallBetween: blocked };
    });
    if (SHOTS) await p.screenshot({ path: path.join(DOCS, `cam-${name}-${TAG}.png`) });
    // a wall between head and camera, or a visible avatar with the camera inside its head
    const fail = m.wallBetween || (m.camDist < 0.45 && m.opacity > 0);
    if (fail) bad++;
    rows.push({ name, ...m });
    console.log(`${fail ? "FAIL" : "ok  "} ${name.padEnd(18)} ceil ${m.ceil} avatar ${m.avatarH} m | cam ${m.camDist} m back, ${m.camY} m up, pitch ${m.pitch}, fov ${m.fov} | avatar ${Math.round(m.screenH * 100)}% of screen height${m.coversCentre ? ", covers centre" : ""}, opacity ${m.opacity}${m.wallBetween ? " | WALL BETWEEN" : ""}`);
  }
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(rows, null, 1));
  await browser.close();
  process.exit(bad ? 1 : 0);
})();

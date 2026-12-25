#!/usr/bin/env node
/**
 * World edges QA ("Scootering kinda broken, lets you go in gorges"; "Johnson Museum 5th floor broken. You can
 * jump/scooter off it and it looks like you're floating in the air"). Two parts, both in the real game:
 *
 *   gorges   For each gorge rim below (Fall Creek by Thurston Ave and by the Suspension Bridge, Cascadilla by College
 *            Ave and by Stewart Ave, Beebe Lake) the player is put on good ground ~30 m back from the rim and driven
 *            straight at it at full speed (Player.tick at a fixed 60 Hz, simulated keys): walk,
 *            sprint, scooter, scooter at 40° to the rim (sliding along it), scooter jumping at the rim. The rim is found
 *            from the bare terrain on the line (first point steeper than 35°, or gorge water: water.json creek /
 *            lake), independently of the game's own rule. FAILS when the feet ever drop > 1 m below the rim, or the
 *            player ever stands in gorge water; the 40° run (the rim rises and falls along the gorge) fails when it
 *            stands on the gorge wall itself (bare terrain steeper than 0.8, off the paths) for over half a second. Gorge mode: a jump + glide out over the gorge must never come down
 *            in the water or below the rim (and G must not fold the wing over the gorge).
 *   johnson  Johnson Museum (2086) fifth-floor gallery (interiors/rooms/landmarks.ts johnsonView): from the middle
 *            the player walks, runs, jumps and tries the scooter off every side (8 headings, 7 s each). FAILS when
 *            the player falls (> 0.3 m below the floor), leaves the floor plan, or floats: the feet must stay within
 *            5 cm of a visible floor mesh (a downward ray cast against the room's meshes).
 *   plates   (--plates) the sweep: walkable surfaces not backed by visible geometry. Every room of the museum (and
 *            --rooms=fac:room,…) sampled on a 0.5 m grid over its floor patches: a patch point with no mesh within
 *            5 cm under it is a floating plate. Outdoors: every near building around the five rims and the Johnson
 *            Museum — each walkable surface (stair tread, landing, platform top) sampled the same way against the
 *            building's own meshes (stair ramps, which ride the tread nosings, get a riser's tolerance: 0.2 m). Roof
 *            plates campus-wide: a spawn from above (y 999, as travel does) inside every solid footprint must not
 *            stand on a roof more than a step over the building's ground (rec.top is one plate over the whole
 *            footprint, not the drawn roof).
 *   johnson outdoors: travel to the museum's pin (its footprint centre) must land on the ground, and walking /
 *            jumping / the scooter from there never lifts the feet off drawn geometry.
 *
 * Build + serve first:  (cd client && npx vite build -c vite.qa.config.ts --mode qa --outDir /var/tmp/edges-after) &&
 *                       python3 -m http.server 4890 --directory /var/tmp/edges-after
 * Usage: node scripts/qa/edges.cjs [base=http://localhost:4890] [--only=gorges|johnson|plates] [--plates]
 *        [--shots] [--tag=before|after] [--json=out.json]
 * --shots saves docs/screens/edges-<rim>-<tag>.png (the scooter run's end) and docs/screens/johnson-<tag>.png.
 * Exit code 0 only when every check passed.
 */
let chromium; try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const flag = (n) => args.includes(`--${n}`);
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4890").replace(/\/$/, "");
const ONLY = opt("only", ""), TAG = opt("tag", "after"), SHOTS = flag("shots"), PLATES = flag("plates") || ONLY === "plates";
const OUT = require("./lib/docs.cjs").shotsDir("edges");

/** Rims: a start on the near bank and the heading at the gorge (x east, z south). */
const RIMS = [
  { id: "fallcreek-thurston-n", name: "Fall Creek by Thurston Ave (north bank)", x: 240, z: -585, dx: 0, dz: 1 },
  { id: "fallcreek-thurston-s", name: "Fall Creek by Thurston Ave (south bank)", x: 240, z: -425, dx: 0, dz: -1 },
  { id: "fallcreek-suspension-n", name: "Fall Creek by the Suspension Bridge (north bank)", x: -128, z: -640, dx: 0, dz: 1 },
  { id: "cascadilla-collegeave", name: "Cascadilla by College Ave (north bank)", x: -78, z: 366, dx: 0, dz: 1 },
  { id: "cascadilla-stewart-n", name: "Cascadilla by Stewart Ave (north bank)", x: -430, z: 338, dx: 0, dz: 1 },
  { id: "cascadilla-stewart-s", name: "Cascadilla by Stewart Ave (south bank)", x: -430, z: 470, dx: 0, dz: -1 },
  { id: "beebe", name: "Beebe Lake (south shore)", x: 640, z: -300, dx: 0, dz: -1 },
];
const MODES = ["walk", "sprint", "scooter", "scooter40", "scooterjump"]; // (the bike mode retired with the bikes)

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  let failed = 0; const report = { tag: TAG, gorges: [], glide: [], johnson: null, plates: null };
  const bad = (m) => { failed++; console.log("✗ " + m); }, good = (m) => console.log("✓ " + m);
  try {
    const p = await b.newPage({ viewport: { width: 960, height: 540 } });
    p.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 200)));
    const S = (f, a) => p.evaluate(f, a);
    await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0", { timeout: 120000 });
    await S(() => { localStorage.setItem("gt_look_set", "1"); });
    await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
    if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
    const loaded = await p.waitForFunction(() => window.__gt && window.__gt.world && window.__gt.world.bridges && window.__gt.hasInteriors(), null, { timeout: 240000 }).then(() => true).catch(() => false);
    if (!loaded) throw new Error("world did not load");
    await p.waitForTimeout(3000);
    if (await p.locator(".gt-creator-card").waitFor({ timeout: 8000 }).then(() => true).catch(() => false)) await p.locator('.gt-creator-card [data-a="done"]').click();
    await p.waitForTimeout(1000);

    // ── the in-page driver ──
    await S(async () => {
      const water = (await (await fetch("/campus/water.json")).json()).filter((w) => (w.kind === "creek" || w.kind === "lake") && w.ring && w.ring.length > 2);
      const pir = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
      const inWater = (x, z) => water.some((w) => { let c = pir(x, z, w.ring); for (const h of w.holes || []) if (pir(x, z, h)) c = !c; return c; });
      const g = window.__gt, W = g.world, T = W.terrain, pl = g.player, I = pl.input;
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      const grade = (x, z) => { const e = 1.5; return Math.hypot((T.heightAt(x + e, z) - T.heightAt(x - e, z)) / (2 * e), (T.heightAt(x, z + e) - T.heightAt(x, z - e)) / (2 * e)); };
      const onWay = (x, z) => (W.paths ? W.paths.profiles : []).some((p) => { const w = p.way; if (w.tunnel) return false; for (let i = 0; i + 1 < w.pts.length; i++) { const [ax, az] = w.pts[i], [bx, bz] = w.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); if (Math.hypot(ax + dx * t - x, az + dz * t - z) < Math.max(0.8, w.width / 2) + 0.7) return true; } return false; });
      /** A gorge wall: bare ground steeper than 35°. */
      const wall = (x, z) => grade(x, z) > 0.7;
      /** The rim on the line: the last point before bare ground steeper than 35° or gorge water. */
      const rimOf = (R) => {
        for (let s = 0; s < 160; s += 0.5) {
          const x = R.x + R.dx * s, z = R.z + R.dz * s, fl = W.floorAt(x, z, T.heightAt(x, z) + 0.3), deck = fl > T.heightAt(x, z) + 0.25;
          if (!deck && (wall(x, z) || inWater(x, z))) { const q = Math.max(0, s - 0.5); return { s: q, y: T.heightAt(R.x + R.dx * q, R.z + R.dz * q), water: inWater(x, z) }; }
        }
        return null;
      };
      const clearKeys = () => { I.keys.clear(); I.joy.set(0, 0); I.sprintLatch = false; I.jumpPressed = false; if (I.scooter) I.setScooter(false); };
      const place = (x, z, ry) => {
        if (g.inside()) g.travelTo(x, z); // back outdoors (arrive() leaves the interior at once)
        if (g.bikes && g.bikes.riding) g.bikes.dropNow();
        clearKeys(); pl.sit = null;
        pl.pos.set(x, W.floorAt(x, z, T.heightAt(x, z) + 0.6), z); pl.vel.set(0, 0, 0); pl.grounded = true; W.resetSweep();
        pl.face(ry); I.yaw = ry;
      };
      /** One run at the rim. mode: walk | sprint | scooter | scooter40 | scooterjump. */
      const run = async (R, rim, mode) => {
        const ang = mode === "scooter40" ? (40 * Math.PI) / 180 : 0, ca = Math.cos(ang), sa = Math.sin(ang);
        const dx = R.dx * ca - R.dz * sa, dz = R.dx * sa + R.dz * ca, ry = Math.atan2(-dx, -dz);
        // start 30 m back from the rim along the approach line (on the 40° line: 30 m from the rim point)
        const back = Math.min(30, Math.max(rim.s, 12)), rx = R.x + R.dx * rim.s, rz = R.z + R.dz * rim.s, sx = rx - dx * back, sz = rz - dz * back;
        await W.qa.ensureNear(sx, sz); await W.qa.ensureNear(rx, rz);
        place(sx, sz, ry);
        const res = { mode, wall: 0, minRel: ang ? 0 : 1e9, wet: false, past: -1e9, rescues: pl.rescues ?? 0, held: 0, maxV: 0, end: null, why: "" };
        if (mode === "bike") {
          const bk = g.bikes; if (!bk || !bk.own) { res.why = "no bike"; return res; }
          const bx = sx + dx * 1.2, bz = sz + dz * 1.2;
          bk.place(bk.own, bx, W.floorAt(bx, bz, pl.pos.y + 0.5), bz, ry, 0); bk.getOn(bk.own);
          for (let i = 0; i < 240 && bk.mode !== "ride"; i++) { pl.tick(1 / 60); bk.update(1 / 60); }
          if (bk.mode !== "ride") { res.why = "could not mount (" + bk.mode + ")"; return res; }
          bk.ride.yaw = ry;
        }
        if (mode.startsWith("scooter")) I.setScooter(true);
        if (mode === "sprint") { pl.stamina = 1; I.keys.add("ShiftLeft"); I.sprintLatch = true; }
        const secs = mode === "walk" ? 16 : 9;
        for (let i = 0; i < secs * 60; i++) {
          if (mode === "bike") { const err = wrap(ry - g.bikes.ride.yaw); I.joy.set(Math.max(-1, Math.min(1, -err * 2.2)), 1); pl.tick(1 / 60); g.bikes.update(1 / 60); }
          else {
            I.yaw = ry; I.keys.add("KeyW"); if (mode === "sprint") pl.stamina = 1;
            if (mode === "scooterjump" && i % 24 === 0) I.jumpPressed = true;
            pl.tick(1 / 60);
          }
          const x = pl.pos.x, z = pl.pos.z, y = pl.pos.y;
          // straight at the rim: never below it. At 40° the run slides along the rim, which rises and falls along the
          // gorge, so there: never standing on the gorge wall itself (bare terrain steeper than 0.8, off the paths)
          if (!ang) { res.minRel = Math.min(res.minRel, y - rim.y); res.past = Math.max(res.past, (x - rx) * R.dx + (z - rz) * R.dz); }
          else if (pl.grounded && Math.abs(y - T.heightAt(x, z)) < 0.1 && grade(x, z) > 0.8 && wall(x, z) && !onWay(x, z)) res.wall++;
          res.maxV = Math.max(res.maxV, pl.speed);
          if (y < T.heightAt(x, z) + 1.0 && inWater(x, z) && W.floorAt(x, z, y + 0.3) < T.heightAt(x, z) + 0.25) res.wet = true;
          if (pl.edgeT > 0.29) res.held++;
          if (g.inside() || pl.indoor) { res.why = "walked into a building door"; break; }
        }
        res.rescues = (pl.rescues ?? 0) - res.rescues;
        res.end = [+pl.pos.x.toFixed(1), +pl.pos.y.toFixed(1), +pl.pos.z.toFixed(1)];
        if (mode === "bike") { g.bikes.dropNow(); }
        clearKeys();
        return res;
      };
      /** Gorge mode: jump off the rim, open the glider, fly straight out over the gorge for 14 s, try to fold over it. */
      const glide = async (R, rim) => {
        const G = g.gorge; G.settings.on = true; for (const k in G.settings.moves) G.settings.moves[k] = true;
        const ry = Math.atan2(-R.dx, -R.dz), rx = R.x + R.dx * (rim.s - 1.5), rz = R.z + R.dz * (rim.s - 1.5);
        await W.qa.ensureNear(rx, rz); place(rx, rz, ry);
        const res = { minRel: 1e9, wet: false, glided: false, foldRefused: null, end: null, endGround: null, rescues: pl.rescues ?? 0 };
        for (let i = 0; i < 30; i++) pl.tick(1 / 60);
        I.jumpPressed = true;
        let folded = false;
        for (let i = 0; i < 14 * 60; i++) {
          I.yaw = ry; I.keys.add("KeyW");
          if (i === 14) I.jumpPressed = true; // double jump
          if (i === 30) G.wantGlide = true; // G at the apex
          if (G.gliding) res.glided = true;
          // try folding the wing once well out over the gorge
          if (!folded && G.gliding && ((pl.pos.x - R.x) * R.dx + (pl.pos.z - R.z) * R.dz) > rim.s + 12) { folded = true; G.wantGlide = true; pl.tick(1 / 60); res.foldRefused = G.gliding; continue; }
          pl.tick(1 / 60);
          const x = pl.pos.x, z = pl.pos.z, y = pl.pos.y;
          res.minRel = Math.min(res.minRel, y - rim.y);
          if (y < T.heightAt(x, z) + 1.0 && inWater(x, z) && W.floorAt(x, z, y + 0.3) < T.heightAt(x, z) + 0.25) res.wet = true;
          if (pl.grounded && !G.gliding && i > 120) break;
        }
        res.end = [+pl.pos.x.toFixed(1), +pl.pos.y.toFixed(1), +pl.pos.z.toFixed(1)];
        res.rescues = (pl.rescues ?? 0) - res.rescues;
        G.stop(); G.settings.on = false; clearKeys();
        return res;
      };
      /** The highest visible triangle top under (x, z) between y - 3 and y + 0.6, over `meshes` (a vertical ray, in
       *  world space; -Infinity when nothing is there). */
      const belowIn = (meshes, x, z, y) => {
        let best = -Infinity;
        for (const m of meshes) {
          m.updateMatrixWorld(true); if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          const bb = m.geometry.boundingBox, e = m.matrixWorld.elements;
          const pos = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : pos.count;
          let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (const cx of [bb.min.x, bb.max.x]) for (const cy of [bb.min.y, bb.max.y]) for (const cz of [bb.min.z, bb.max.z]) {
            const wx = e[0] * cx + e[4] * cy + e[8] * cz + e[12], wy = e[1] * cx + e[5] * cy + e[9] * cz + e[13], wz = e[2] * cx + e[6] * cy + e[10] * cz + e[14];
            x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); y0 = Math.min(y0, wy); y1 = Math.max(y1, wy); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
          }
          if (x < x0 || x > x1 || z < z0 || z > z1 || y0 > y + 0.6 || y1 < y - 3) continue;
          const P = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
          for (let t = 0; t + 2 < n; t += 3) {
            for (let k = 0; k < 3; k++) { const v = ix ? ix.getX(t + k) : t + k, ax = pos.getX(v), ay = pos.getY(v), az = pos.getZ(v); P[k][0] = e[0] * ax + e[4] * ay + e[8] * az + e[12]; P[k][1] = e[1] * ax + e[5] * ay + e[9] * az + e[13]; P[k][2] = e[2] * ax + e[6] * ay + e[10] * az + e[14]; }
            const [A, B, C] = P;
            const d = (B[2] - C[2]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[2] - C[2]); if (Math.abs(d) < 1e-9) continue;
            const l1 = ((B[2] - C[2]) * (x - C[0]) + (C[0] - B[0]) * (z - C[2])) / d, l2 = ((C[2] - A[2]) * (x - C[0]) + (A[0] - C[0]) * (z - C[2])) / d, l3 = 1 - l1 - l2;
            if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
            const hy = l1 * A[1] + l2 * B[1] + l3 * C[1];
            if (hy <= y + 0.6 && hy > best) best = hy;
          }
        }
        return best;
      };
      window.__edges = { rimOf, run, glide, place, inWater, clearKeys, belowIn };
    });

    // ── gorges ──
    if (!ONLY || ONLY === "gorges") {
      for (const R of RIMS) {
        const rim = await S((R) => window.__edges.rimOf(R), R);
        if (!rim) { bad(`${R.name}: no rim found on the line`); continue; }
        console.log(`\n${R.name}: rim ${rim.s.toFixed(1)} m out, at y ${rim.y.toFixed(1)}${rim.water ? " (water's edge)" : ""}`);
        for (const mode of MODES) {
          const r = await S(([R, rim, mode]) => window.__edges.run(R, rim, mode), [R, rim, mode]);
          const pass = !r.why && r.minRel > -1 && !r.wet && r.wall < 30;
          const line = `${mode.padEnd(11)} ${mode === "scooter40" ? `${r.wall} frames on the gorge wall,` : ""} lowest ${r.minRel >= 0 ? "+" : ""}${r.minRel.toFixed(2)} m vs rim, furthest ${r.past < -1e8 ? "n/a" : `${r.past >= 0 ? "+" : ""}${r.past.toFixed(1)} m`} past it, top ${r.maxV.toFixed(1)} m/s${r.wet ? ", IN THE WATER" : ""}${r.rescues ? `, put back ×${r.rescues}` : ""}${r.why ? ", " + r.why : ""} → end ${r.end}`;
          if (pass) good(line); else bad(`${R.id} ${line}`);
          report.gorges.push({ rim: R.id, rimS: rim.s, rimY: rim.y, ...r, pass });
          if (SHOTS && mode === "scooter") {
            await S(() => { const pl = window.__gt.player; pl.snapCamera(); });
            await p.waitForTimeout(1500);
            await p.screenshot({ path: path.join(OUT, `edges-${R.id}-${TAG}.png`) });
          }
        }
        if (R.id === "fallcreek-thurston-n" || R.id === "cascadilla-stewart-n" || R.id === "beebe") {
          const r = await S(([R, rim]) => window.__edges.glide(R, rim), [R, rim]);
          const pass = r.glided && r.minRel > -1 && !r.wet && r.foldRefused !== false;
          const line = `gorge glide: ${r.glided ? "glided" : "never glided"}, lowest ${r.minRel.toFixed(2)} m vs rim, fold over the gorge ${r.foldRefused === null ? "not tried" : r.foldRefused ? "refused" : "ALLOWED"}${r.wet ? ", IN THE WATER" : ""}${r.rescues ? `, put back ×${r.rescues}` : ""} → end ${r.end}`;
          if (pass) good(line); else bad(`${R.id} ${line}`);
          report.glide.push({ rim: R.id, ...r, pass });
        }
      }
    }

    // ── Johnson Museum fifth floor ──
    if (!ONLY || ONLY === "johnson") {
      await S(async () => { const g = window.__gt; g.player.input.setScooter?.(false); await g.room("2086", "view"); });
      await p.waitForFunction(() => { const i = window.__gt.inside(); return i && /view/.test(i.id); }, null, { timeout: 90000 });
      await p.waitForTimeout(2500);
      if (SHOTS) { await S(() => window.__gt.player.snapCamera()); await p.waitForTimeout(1200); await p.screenshot({ path: path.join(OUT, `johnson-${TAG}.png`) }); }
      const jm = await p.evaluate(async () => {
        const g = window.__gt, pl = g.player, I = pl.input, sp = pl.space, scene = pl.avatar.root.parent;
        const meshes = []; scene.traverse((o) => { if (o.isMesh && o.visible && !o.name.startsWith("decal:")) { let a = o, av = false; while (a) { if (a === pl.avatar.root) { av = true; break; } a = a.parent; } if (!av) meshes.push(o); } });
        const below = (x, z, y) => window.__edges.belowIn(meshes, x, z, y);
        const sx = pl.pos.x, sy = pl.pos.y, sz = pl.pos.z, out = { spawn: [sx, sy, sz], runs: [], meshes: meshes.length };
        for (let k = 0; k < 8; k++) {
          const ry = (k / 8) * Math.PI * 2;
          for (const mode of ["walk", "jump", "scooter"]) {
            pl.pos.set(sx, sy, sz); pl.vel.set(0, 0, 0); pl.grounded = true; pl.face(ry); I.keys.clear(); I.sprintLatch = false;
            if (mode === "scooter") I.setScooter(true);
            const r = { ry: +ry.toFixed(2), mode, minY: 1e9, maxFloat: 0, worstAt: null, off: 0, scoot: false };
            for (let i = 0; i < 7 * 60; i++) {
              I.yaw = ry; I.keys.add("KeyW"); I.keys.add("ShiftLeft");
              if (mode !== "walk" && i % 30 === 0) I.jumpPressed = true;
              pl.tick(1 / 60);
              if (pl.avatar.anim === 4) r.scoot = true;
              r.minY = Math.min(r.minY, pl.pos.y - sy);
              if (sp.has && !sp.has(pl.pos.x, pl.pos.z)) r.off++;
              if (pl.grounded && i % 3 === 0) {
                const f = below(pl.pos.x, pl.pos.z, pl.pos.y), gap = pl.pos.y - f;
                if (!(gap < 0.05)) { if (!(gap <= r.maxFloat)) { r.maxFloat = Number.isFinite(gap) ? +gap.toFixed(2) : 99; r.worstAt = [+pl.pos.x.toFixed(2), +pl.pos.y.toFixed(2), +pl.pos.z.toFixed(2)]; } }
              }
            }
            I.keys.clear(); I.setScooter(false);
            r.end = [+pl.pos.x.toFixed(2), +pl.pos.y.toFixed(2), +pl.pos.z.toFixed(2)];
            out.runs.push(r);
          }
        }
        pl.pos.set(sx, sy, sz); pl.vel.set(0, 0, 0);
        return out;
      });
      report.johnson = jm;
      console.log(`\nJohnson Museum fifth floor (${jm.meshes} meshes, spawn ${jm.spawn.map((v) => v.toFixed(1))})`);
      let jfail = 0;
      for (const r of jm.runs) {
        const pass = r.minY > -0.3 && r.maxFloat < 0.05 && r.off === 0 && !r.scoot;
        if (!pass) { jfail++; bad(`johnson ${r.mode} heading ${r.ry}: lowest ${r.minY.toFixed(2)} m, floating up to ${r.maxFloat} m${r.worstAt ? " at " + r.worstAt : ""}, ${r.off} frames off the floor plan${r.scoot ? ", SCOOTER RODE" : ""} → end ${r.end}`); }
      }
      if (!jfail) good(`johnson: ${jm.runs.length} runs (walk / jump / scooter × 8 headings): no fall, no floating, never off the floor, no scooter`);
      // outdoors: travel to the museum (its map pin is the footprint's centre) — where do you land? Then walk, jump
      // and scooter about there: never higher than a step above the ground, feet always on something drawn.
      await S(async () => { const g = window.__gt, W = g.world, b = W.buildings.byFac.get("2086")[0]; await W.qa.ensureNear(b.cx, b.cz); g.travelTo(b.cx, b.cz); W.resetSweep(); window.__jland = [g.player.pos.x, g.player.pos.y, g.player.pos.z]; });
      if (SHOTS) { await p.waitForTimeout(2500); await p.screenshot({ path: path.join(OUT, `johnson-outside-${TAG}.png`) }); }
      const jo = await S(async () => {
        const g = window.__gt, W = g.world, T = W.terrain, pl = g.player, I = pl.input, b = W.buildings.byFac.get("2086")[0];
        pl.pos.set(...window.__jland); pl.vel.set(0, 0, 0); W.resetSweep();
        const land = [+pl.pos.x.toFixed(1), +pl.pos.y.toFixed(2), +pl.pos.z.toFixed(1)], landRel = pl.pos.y - T.heightAt(pl.pos.x, pl.pos.z);
        const meshes = []; b.near.group.traverse((o) => { if (o.isMesh && o.visible && o.name !== "shadow" && o.name !== "shadow-far") meshes.push(o); });
        const sx = pl.pos.x, sz = pl.pos.z; let maxRel = landRel, maxFloat = 0, at = null;
        for (let k = 0; k < 8; k++) for (const mode of ["jump", "scooter"]) {
          window.__edges.place(sx, sz, (k / 8) * Math.PI * 2); if (mode === "scooter") I.setScooter(true);
          for (let i = 0; i < 4 * 60; i++) {
            I.yaw = (k / 8) * Math.PI * 2; I.keys.add("KeyW"); if (i % 30 === 0) I.jumpPressed = true; pl.tick(1 / 60);
            if (g.inside()) break;
            const t = T.heightAt(pl.pos.x, pl.pos.z); maxRel = Math.max(maxRel, pl.pos.y - t);
            if (pl.grounded && pl.pos.y > t + 0.05) {
              // on the museum, or on whatever building the run has carried you to (a neighbour's steps / plinth)
              let f = window.__edges.belowIn(meshes, pl.pos.x, pl.pos.z, pl.pos.y);
              if (!(pl.pos.y - f < 0.05)) { const ms = []; for (const bb of W.buildings.around(pl.pos.x, pl.pos.z)) bb.near?.group.traverse((o) => { if (o.isMesh && o.visible && o.name !== "shadow" && o.name !== "shadow-far") ms.push(o); }); f = Math.max(f, window.__edges.belowIn(ms, pl.pos.x, pl.pos.z, pl.pos.y)); }
              const gap = pl.pos.y - f;
              if (!(gap < 0.05)) { const gg = Number.isFinite(gap) ? gap : 99; if (gg > maxFloat) { maxFloat = +gg.toFixed(2); at = [+pl.pos.x.toFixed(1), +pl.pos.y.toFixed(2), +pl.pos.z.toFixed(1)]; } } }
          }
          window.__edges.clearKeys();
        }
        return { land, landRel: +landRel.toFixed(2), maxRel: +maxRel.toFixed(2), maxFloat, at, roof: +b.rec.top.toFixed(1) };
      });
      report.johnsonOutside = jo;
      const jop = jo.landRel < 1.5 && jo.maxRel < 3 && jo.maxFloat < 0.05;
      (jop ? good : bad)(`johnson outdoors: travel lands at ${jo.land} (${jo.landRel} m above the ground; roof plate ${jo.roof}), highest ${jo.maxRel} m above ground while jumping / scootering, floating ${jo.maxFloat} m${jo.at ? " at " + jo.at : ""}`);
    }

    if (PLATES) {
      const pr = await S(async ([extra, spots]) => {
        const g = window.__gt, out = { rooms: [], outdoor: [] };
        // interiors: every room of the museum (+ extra) — floor patches vs the drawn floor
        const rooms = [["2086", "galleries"], ["2086", "view"], ...extra.map((s) => s.split(":"))];
        for (const [fac, room] of rooms) {
          await g.room(fac, room);
          for (let i = 0; i < 200 && !(g.inside() && g.inside().id.includes(room)); i++) await new Promise((r) => setTimeout(r, 200));
          await new Promise((r) => setTimeout(r, 800));
          const pl = g.player, sp = pl.space;
          const meshes = []; pl.avatar.root.parent.traverse((o) => { if (o.isMesh && o.visible && !o.name.startsWith("decal:")) { let a = o, av = false; while (a) { if (a === pl.avatar.root) { av = true; break; } a = a.parent; } if (!av) meshes.push(o); } });
          const below = (x, z, y) => window.__edges.belowIn(meshes, x, z, y);
          let n = 0, bad = 0, worst = null;
          for (const f of sp.floors ?? []) for (let x = f.x0 + 0.25; x < f.x1; x += 0.5) for (let z = f.z0 + 0.25; z < f.z1; z += 0.5) {
            if (f.inside && !f.inside(x, z)) continue;
            const y = f.h(x, z); n++;
            // a stair ramp (its height varies) rides the tread nosings: up to a riser's worth over the tread between
            const ramp = Math.abs(f.h(f.x0, f.z0) - f.h(f.x1, f.z1)) > 0.05 || Math.abs(f.h(f.x0, f.z1) - f.h(f.x1, f.z0)) > 0.05;
            const t = below(x, z, y + 0.02);
            if (!(y - t < (ramp ? 0.2 : 0.05))) { bad++; if (!worst) worst = [+x.toFixed(2), +y.toFixed(2), +z.toFixed(2), Number.isFinite(t) ? +(y - t).toFixed(2) : "none"]; }
          }
          out.rooms.push({ room: `${fac}:${room}`, samples: n, floating: bad, worst });
        }
        // outdoors: walkable surfaces (stair treads, landings, platform tops) and walkable roofs of the near buildings
        // around the rims and the museum, against each building's own meshes (or the ground right there)
        if (g.inside()) { g.exit(); for (let i = 0; i < 100 && g.inside(); i++) await new Promise((r) => setTimeout(r, 200)); await new Promise((r) => setTimeout(r, 1500)); }
        const W = g.world, T = W.terrain, seen = new Set();
        for (const [cx, cz] of spots) {
          await W.qa.ensureNear(cx, cz);
          for (const b of W.buildings.list) {
            if (!b.near || seen.has(b) || Math.hypot(b.cx - cx, b.cz - cz) - b.radius > 120) continue;
            seen.add(b);
            const meshes = []; b.near.group.traverse((o) => { if (o.isMesh && o.visible && o.name !== "shadow" && o.name !== "shadow-far") meshes.push(o); });
            let n = 0, bad = 0, worst = null;
            const test = (x, z, y, what) => {
              n++;
              if (Math.abs(T.heightAt(x, z) - y) < 0.05) return; // the ground itself is right there
              const t = window.__edges.belowIn(meshes, x, z, y + 0.02);
              if (!(y - t < 0.05)) { bad++; if (!worst || (Number.isFinite(t) ? y - t : 99) > worst[4]) worst = [what, +x.toFixed(1), +y.toFixed(2), +z.toFixed(1), Number.isFinite(t) ? +(y - t).toFixed(2) : 99]; }
            };
            for (const sf of b.near.surfaces ?? []) {
              const co = Math.cos(sf.rot ?? 0), si = Math.sin(sf.rot ?? 0);
              // inset 0.15 m: a tread's nosing may overhang the riser below by a few cm
              for (let lx = -sf.hx + 0.15; lx <= sf.hx - 0.15 + 1e-6; lx += Math.max(0.3, (sf.hx * 2 - 0.3) / 6))
                for (let lz = -sf.hz + 0.15; lz <= sf.hz - 0.15 + 1e-6; lz += Math.max(0.3, (sf.hz * 2 - 0.3) / 6)) {
                  const top = sf.y2 === undefined ? sf.y : sf.y + (sf.y2 - sf.y) * Math.max(0, Math.min(1, (lz + sf.hz) / (2 * sf.hz)));
                  test(sf.x + lx * co - lz * si, sf.z + lx * si + lz * co, top, sf.flight !== undefined ? "tread" : "platform");
                }
            }
            if (bad) out.outdoor.push({ fac: b.rec.fac ?? b.rec.id, name: (b.facts && b.facts.name) || b.rec.name, samples: n, floating: bad, worst });
          }
        }
        out.buildings = seen.size;
        // roof plates, campus-wide: arriving from above (a teleport spawns at y 999) at a point inside each solid
        // footprint — where does the floor put you? Over a building taller than a step above its ground, its roof plate
        // (rec.top over the whole footprint) is not what is drawn there: that is the Johnson Museum "floating" case.
        const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
        out.roofs = { checked: 0, plates: [] };
        for (const b of W.buildings.list) {
          if (!b.solid || b.walkTop !== null || b.rec.kind === "bridge" || !b.rec.ring || b.rec.ring.length < 3) continue;
          let x = b.cx, z = b.cz;
          if (!inRing(x, z, b.rec.ring)) { const r = b.rec.ring; x = (r[0][0] + r[1][0] + r[2][0]) / 3; z = (r[0][1] + r[1][1] + r[2][1]) / 3; if (!inRing(x, z, r)) continue; }
          out.roofs.checked++;
          let rg = -Infinity; for (const [rx, rz] of b.rec.ring) rg = Math.max(rg, T.heightAt(rx, rz));
          const f = W.floorAt(x, z, 999);
          if (f > rg + 1.2 && f > T.heightAt(x, z) + 1.2) out.roofs.plates.push([b.rec.fac ?? b.rec.id, (b.facts && b.facts.name) || b.rec.name, +f.toFixed(1), +(f - rg).toFixed(1)]);
        }
        return out;
      }, [(opt("rooms", "") || "").split(",").filter(Boolean), [[-180, -430], [240, -500], [-140, -560], [-90, 410], [-440, 400], [620, -330]]]);
      report.plates = pr;
      for (const r of pr.rooms) { if (r.floating) bad(`plates ${r.room}: ${r.floating}/${r.samples} floor samples with no visible floor under them (first ${r.worst})`); else good(`plates ${r.room}: ${r.samples} floor samples all on a visible floor`); }
      console.log(`plates outdoors: ${pr.buildings} near buildings around the rims and the museum`);
      for (const r of pr.outdoor) bad(`plates ${r.fac} ${r.name}: ${r.floating}/${r.samples} surface samples with no visible geometry under them (worst ${r.worst})`);
      if (!pr.outdoor.length) good("plates outdoors: every walkable surface sample sits on visible geometry");
      if (pr.roofs.plates.length) bad(`roof plates: ${pr.roofs.plates.length} of ${pr.roofs.checked} buildings put an arrival from above on a roof more than a step over their ground (${pr.roofs.plates.slice(0, 12).map((q) => `${q[0]} ${q[1]} +${q[3]} m`).join("; ")}${pr.roofs.plates.length > 12 ? "; …" : ""})`);
      else good(`roof plates: none of ${pr.roofs.checked} solid buildings stands an arrival from above on its roof plate`);
    }
  } catch (e) { failed++; console.log("✗ error:", e.message); }
  finally { await b.close(); }
  if (opt("json", "")) fs.writeFileSync(opt("json", ""), JSON.stringify(report, null, 1));
  console.log(failed ? `\n${failed} FAILED` : "\nall passed");
  process.exit(failed ? 1 : 0);
})();

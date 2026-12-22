// Street life: buses don't drive through cars, cars don't run people over, nothing gridlocks, people stay out of buildings.
// Runs pedestrians + traffic headless at full density for 4 sim-minutes around the start and four busy junctions (the sim
// "player" stands off the carriageway, since cars always stop for it), plus 4 sim-minutes riding along 20 m beside each
// bus, and checks bus routes never U-turn in place. Counts
//   (a) bus crash events: a bus footprint starts to overlap a car's or another bus's (oriented boxes),
//   (b) run-over events: a vehicle footprint starts to overlap a pedestrian (0.3 m circle) while the vehicle is moving,
//       and separately people walking into a standing vehicle,
//   (c) vehicles (cars or buses) stopped ≥ 40 s,
//   (d) walkers (not on a door leg) standing > 1 m inside a solid building's ground floor (sampled once a sim-second):
//       its footprint, less the open ground the collision leaves under a cantilever / through an arch passage,
//   (e) footway graph edges through a solid ground floor (same rule, sampled every metre, within 320 m of the spots).
//       OSM has indoor corridors and ways under overhangs (Milstein Hall's ground floor) that walkers once walked.
// Fails on: bus U-turns, > 3 run-overs per car-hour, walkers in buildings (d > 0.02 % of samples, any e), slow traffic,
// page errors. (a) and (c) are printed as ⚠ (known open issues, see the examples it prints) — the sim is random, run it
// a few times.
// Usage: node scripts/qa/street_life.cjs [base=http://localhost:4840]   (a `vite build -c vite.qa.config.ts --mode qa` build)
const { chromium } = require("playwright");
const base = (process.argv[2] || "http://localhost:4840").replace(/\/$/, "");
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 640, height: 400 } });
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  let fails = 0; const ok = (k, v, info = "") => { if (!v) fails++; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&enc=0&story=0&nodisc", { timeout: 120000 });
  await p.evaluate(() => localStorage.clear()); await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no");
  const up = await p.waitForFunction(() => window.__gt?.extras?.life?.traffic?.road && window.__gt.extras.life.peds?.active > 0, null, { timeout: 300000, polling: 2000 }).then(() => true).catch(() => false);
  ok("traffic + pedestrians built", up);
  if (up) {
    // borrow the live weather object the game passes to pedestrians (one real frame)
    await p.evaluate(() => new Promise((res) => { const P = window.__gt.extras.life.peds, f = P.update; P.update = function (...a) { window.__wx = a[5]; P.update = f; res(); return f.apply(this, a); }; }));
    // the sim spots: the start and four busy junctions, each moved off the carriageway
    const fixed = await p.evaluate(() => {
      const T = window.__gt.extras.life.traffic, g = T.road, P = window.__gt.player;
      const js = [];
      for (let n = 0; n < g.n && js.length < 4; n++) {
        const s0 = g.start[n], s1 = g.start[n + 1]; if (s1 - s0 < 3) continue;
        let c = 0; for (let k = s0; k < s1; k++) c += g.cls[k] >= 10 ? 1 : 0; if (c < 3) continue;
        if (js.every(([x, z]) => (x - g.x[n]) ** 2 + (z - g.z[n]) ** 2 > 150 * 150)) js.push([g.x[n], g.z[n]]);
      }
      const roadDist = (x, z) => { let m = 1e9; for (let n = 0; n < g.n; n++) { if ((g.x[n] - x) ** 2 + (g.z[n] - z) ** 2 > 90 * 90) continue; for (let k = g.start[n]; k < g.start[n + 1]; k++) { const b = g.adj[k], ux = g.x[b] - g.x[n], uz = g.z[b] - g.z[n], L2 = ux * ux + uz * uz || 1, t = Math.max(0, Math.min(1, ((x - g.x[n]) * ux + (z - g.z[n]) * uz) / L2)); m = Math.min(m, Math.hypot(g.x[n] + ux * t - x, g.z[n] + uz * t - z)); } } return m; };
      const offRoad = ([x, z]) => { for (let r = 15; r <= 60; r += 5) for (let a = 0; a < 16; a++) { const qx = x + Math.cos(a * 0.3927) * r, qz = z + Math.sin(a * 0.3927) * r; if (roadDist(qx, qz) > 12) return [qx, qz]; } return [x, z]; };
      return (window.__spots = [[P.pos.x, P.pos.z], ...js].map(offRoad));
    });
    // stand at each spot until the buildings around it are built near: their passages (the open ground under a
    // cantilever / through an arch, as the collision has it) tell an enclosed ground floor from an overhang
    for (const [x, z] of fixed) {
      await p.evaluate(([x, z]) => window.__gt.tp(x, z), [x, z]);
      await p.waitForFunction(() => window.__gt.world.buildings.pendingNear === 0, null, { timeout: 120000, polling: 1000 }).catch(() => {});
      await p.evaluate(() => { const o = (window.__pass ??= {}); for (const b of window.__gt.world.buildings.list) if (b.near && !(b.rec.id in o)) o[b.rec.id] = b.near.passages ?? []; });
    }
    const r = await p.evaluate(() => {
      const L = window.__gt.extras.life, T = L.traffic, PD = L.peds, wx = window.__wx;
      const B = window.__gt.world.buildings.list;
      const spots = window.__spots.slice();
      // plus one ride-along per bus: the sim player keeps 20 m to the kerb side of it (buses are few and far between)
      const buses = T.V.filter((v) => v.bus);
      for (const bv of buses) spots.push(bv);
      const box = (v) => { const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw); return { x: v.x, z: v.z, fx, fz, hw: v.bus ? 1.3 : 0.92 * v.sx, hl: v.bus ? 6.0 : 2.18 * v.sz }; };
      const sep = (A, B, ax, az) => { const pr = (o) => Math.abs(o.fx * ax + o.fz * az) * o.hl + Math.abs(-o.fz * ax + o.fx * az) * o.hw; return Math.abs((B.x - A.x) * ax + (B.z - A.z) * az) > pr(A) + pr(B); };
      const hit = (A, B) => !(sep(A, B, A.fx, A.fz) || sep(A, B, -A.fz, A.fx) || sep(A, B, B.fx, B.fz) || sep(A, B, -B.fz, B.fx));
      const pedHit = (A, x, z, r) => { const dx = x - A.x, dz = z - A.z, lf = dx * A.fx + dz * A.fz, lr = dx * A.fz - dz * A.fx; return Math.abs(lf) < A.hl + r && Math.abs(lr) < A.hw + r; };
      const inRing = (x, z, ring) => { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
      // a solid building's enclosed ground floor: its footprint, less what its collision opens below the upper storeys
      // (the near builds' passages: cantilever overhangs, arch passages). A building with such a feature that was
      // never built near can't be told, and is skipped (counted as unsure).
      const W = window.__gt.world, PASS = window.__pass ?? {};
      const openFeat = (b) => (b.style?.features ?? []).some((f) => f.type === "cantilever" || f.type === "passage");
      const inPass = (b, x, z) => { const y = W.terrain.heightAt(x, z) + 0.5; return (PASS[b.rec.id] ?? []).some((q) => { if (y < q.y0 || y > q.y1) return false; const co = Math.cos(q.rot ?? 0), si = Math.sin(q.rot ?? 0), rx = x - q.x, rz = z - q.z; return Math.abs(rx * co + rz * si) <= (q.hx ?? 0) && Math.abs(-rx * si + rz * co) <= (q.hz ?? 0); }); };
      const unknown = (b) => openFeat(b) && !(b.rec.id in PASS);
      const enclosed = (b, x, z) => b.solid && !unknown(b) && inRing(x, z, b.rec.ring) && !inPass(b, x, z);
      const ringDist = (x, z, ring) => { let m = 1e9; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[j], [bx, bz] = ring[i], ux = bx - ax, uz = bz - az, L2 = ux * ux + uz * uz || 1, t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / L2)); m = Math.min(m, Math.hypot(ax + ux * t - x, az + uz * t - z)); } return m; };
      // bus routes never reverse in place (a U-turn spins the 12 m bus across the other lane), including at the loop's seam
      const reversals = [];
      for (const rt of T.routes) {
        const n = rt.x.length - 1, d = (i) => { i = ((i % n) + n) % n; const dx = rt.x[i + 1] - rt.x[i], dz = rt.z[i + 1] - rt.z[i], L = Math.hypot(dx, dz); return L > 0.05 ? [dx / L, dz / L] : null; };
        for (let i = 0; i < n; i++) { let j = i - 1, a = d(j); while (!a && j > i - n) a = d(--j); const b = d(i); if (a && b && a[0] * b[0] + a[1] * b[1] < -0.9) reversals.push(`${rt.x[i].toFixed(0)},${rt.z[i].toFixed(0)}`); }
      }
      // (e) the footway graph itself, around every spot (the near buildings there carry their passages)
      const F = L.foot, edgeHits = [], seenE = new Set(); let edgesChecked = 0, unsure = 0;
      for (const [sx, sz] of spots.filter(Array.isArray)) for (let n = 0; n < F.n; n++) {
        if ((F.x[n] - sx) ** 2 + (F.z[n] - sz) ** 2 > 320 * 320) continue;
        for (let k = F.start[n]; k < F.start[n + 1]; k++) {
          const m = F.adj[k], id = Math.min(n, m) * 1e6 + Math.max(n, m); if (seenE.has(id)) continue; seenE.add(id); edgesChecked++;
          const ax = F.x[n], az = F.z[n], bx = F.x[m], bz = F.z[m], steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
          let hit = null;
          for (let s = 0; s <= steps && !hit; s++) {
            const x = ax + ((bx - ax) * s) / steps, z = az + ((bz - az) * s) / steps;
            for (const bd of W.buildings.around(x, z)) {
              if (bd.solid && unknown(bd) && inRing(x, z, bd.rec.ring)) { unsure++; continue; }
              if (!enclosed(bd, x, z) || ringDist(x, z, bd.rec.ring) <= 0.5) continue;
              hit = `${x.toFixed(0)},${z.toFixed(0)} in ${bd.rec.name ?? bd.rec.id}`; break;
            }
          }
          if (hit) edgeHits.push(hit);
        }
      }
      const out = { edgesChecked, edgeHits: edgeHits.length, egEdge: edgeHits.slice(0, 8), unsure, reversals, spots: spots.map((s) => (Array.isArray(s) ? `${s[0].toFixed(0)},${s[1].toFixed(0)}` : "bus")), busCrash: 0, runOver: 0, walkInto: 0, stuck: 0, inBldg: 0, pedSamples: 0, busSec: 0, carSec: 0, distSum: 0, maxPeds: 0, eg: { bus: [], ped: [], stuck: [], bldg: [] } };
      const dt = 1 / 30, steps = 240 * 30, V = T.V;
      for (const spot of spots) {
        const follow = !Array.isArray(spot) ? spot : null;
        const side = () => [follow.x + Math.cos(follow.yaw) * 20, follow.z - Math.sin(follow.yaw) * 20];
        let [px, pz] = follow ? side() : spot;
        for (const v of V) if (!v.bus && v.on) { v.on = false; T.active--; }
        const near = follow ? [] : B.filter((b) => b.rec.ring && b.rec.ring.length > 2 && b.rec.ring.some(([x, z]) => (x - px) ** 2 + (z - pz) ** 2 < 320 * 320));
        const touching = new Set(), pedTouch = new Set(), still = new Map(), bldgSeen = new Set();
        for (let i = 0; i < steps; i++) {
          if (follow && i % 30 === 0) [px, pz] = side();
          PD.update(dt, px, pz, 1, 0, wx);
          T.update(dt, px, pz, 1, PD);
          const on = V.filter((v) => v.on && (v.x - px) ** 2 + (v.z - pz) ** 2 < 220 * 220);
          const bx = on.map(box);
          for (let a = 0; a < on.length; a++) {
            const v = on[a], k = V.indexOf(v);
            if (v.bus) out.busSec += dt; else { out.carSec += dt; out.distSum += v.speed * dt; }
            const st = v.speed < 0.1 ? (still.get(k) ?? 0) + dt : 0; still.set(k, st);
            if (st >= 40 && st - dt < 40) {
              out.stuck++;
              if (out.eg.stuck.length < 6) {
                // what it is waiting for: crosswalks within 22 m ahead with people on them, vehicles within 15 m
                const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), why = [];
                T.crossX.forEach((cx, ci) => { const cz = T.crossZ[ci], f = (cx - v.x) * fx + (cz - v.z) * fz; if (f > -1 && f < 22 && Math.abs((cx - v.x) * fz - (cz - v.z) * fx) < 5) why.push(`xwalk ${f.toFixed(0)}m ppl ${PD.peds.filter((q) => q.m && (q.x - cx) ** 2 + (q.z - cz) ** 2 < 4.5 * 4.5).map((q) => `m${q.m}w${q.wait.toFixed(0)}`).join("/")}`); });
                for (const o of on) if (o !== v && (o.x - v.x) ** 2 + (o.z - v.z) ** 2 < 15 * 15) why.push(`${o.bus ? "bus" : "car"} fwd ${((o.x - v.x) * fx + (o.z - v.z) * fz).toFixed(0)} v${o.speed.toFixed(1)}`);
                out.eg.stuck.push(`${v.bus ? "bus" : "car"}@${v.x.toFixed(0)},${v.z.toFixed(0)} [${why.join("; ")}]`);
              }
            }
            // (a) buses vs anything
            for (let c = a + 1; c < on.length; c++) {
              if (!v.bus && !on[c].bus) continue;
              const id = k * 1000 + V.indexOf(on[c]);
              if ((bx[a].x - bx[c].x) ** 2 + (bx[a].z - bx[c].z) ** 2 > 16 * 16) { touching.delete(id); continue; }
              if (hit(bx[a], bx[c])) { if (!touching.has(id)) { touching.add(id); out.busCrash++; if (out.eg.bus.length < 6) { const [A, O] = v.bus ? [bx[a], bx[c]] : [bx[c], bx[a]], [vb, vo] = v.bus ? [v, on[c]] : [on[c], v], dx = O.x - A.x, dz = O.z - A.z; out.eg.bus.push(`${A.x.toFixed(0)},${A.z.toFixed(0)} ${vo.bus ? "bus-bus" : "bus-car"} other at fwd ${(dx * A.fx + dz * A.fz).toFixed(1)} right ${(dx * A.fz - dz * A.fx).toFixed(1)} heading·${(A.fx * O.fx + A.fz * O.fz).toFixed(2)} v ${vb.speed.toFixed(1)}/${vo.speed.toFixed(1)}`); } } }
              else touching.delete(id);
            }
            // (b) vehicles vs pedestrians
            PD.grid.each(v.x, v.z, 8, (pi) => {
              const q = PD.peds[pi]; if (q.m === 0) return;
              const id = k * 100000 + pi;
              if (pedHit(bx[a], q.x, q.z, 0.3)) {
                if (!pedTouch.has(id)) {
                  pedTouch.add(id);
                  if (v.speed > 0.3) { out.runOver++; if (out.eg.ped.length < 8) out.eg.ped.push(`${v.bus ? "bus" : "car"}@${v.x.toFixed(0)},${v.z.toFixed(0)} v=${v.speed.toFixed(1)} ped m${q.m}`); }
                  else out.walkInto++;
                }
              } else pedTouch.delete(id);
            });
          }
          // (d) walkers inside building footprints, once a sim-second
          if (i % 30 === 0) for (let pi = 0; pi < PD.peds.length; pi++) {
            const q = PD.peds[pi]; if (q.m !== 1) continue; out.pedSamples++;
            for (const bd of near) if (enclosed(bd, q.x, q.z) && ringDist(q.x, q.z, bd.rec.ring) > 1.0) {
              out.inBldg++;
              const key = `${bd.rec.id}:${q.a}-${q.b}`; if (!bldgSeen.has(key) && out.eg.bldg.length < 8) { bldgSeen.add(key); out.eg.bldg.push(`${q.x.toFixed(0)},${q.z.toFixed(0)} in ${bd.rec.name ?? bd.rec.id}`); }
              break;
            }
          }
          out.maxPeds = Math.max(out.maxPeds, PD.active);
        }
      }
      out.meanSpeed = out.distSum / Math.max(1, out.carSec);
      return out;
    });
    console.log(JSON.stringify(r));
    ok("bus routes never U-turn in place", r.reversals.length === 0, r.reversals.join(" | "));
    // known open issues (reported, not failing): a bus turning at a junction can still clip a car waiting on the cross
    // street, and a junction near a bus route can still lock up now and then (see the examples printed)
    const warn = (k, v, info) => console.log(`${v ? "✓" : "⚠"} ${k}${info ? `  (${info})` : ""}`);
    warn("buses don't overlap cars or buses", r.busCrash === 0, `${r.busCrash} in ${r.spots.length}×4 sim-min, ${r.busSec.toFixed(0)} bus-s ${r.eg.bus.join(" | ")}`);
    // people used to step into moving cars (~4–6 per car-hour at full density); now ~0.3–2, a rare graze at a turn remains
    ok("cars/buses hardly ever run into people (≤ 3 per car-hour)", r.runOver <= 3 * r.carSec / 3600, `${r.runOver} in ${(r.carSec / 3600).toFixed(1)} car-h`)
    warn("no moving vehicle overlaps a pedestrian", r.runOver === 0, `${r.runOver} (+${r.walkInto} walked into a standing vehicle) ${r.eg.ped.join(" | ")}`);
    warn("no vehicle stopped ≥ 40 s", r.stuck === 0, `${r.stuck} ${r.eg.stuck.join(" | ")}`);
    ok("no footway edge runs through a building's enclosed ground floor", r.edgeHits === 0, `${r.edgeHits} of ${r.edgesChecked} edges ${r.egEdge.join(" | ")}`);
    ok("walkers stay out of enclosed ground floors (≤ 0.02% of samples, > 1 m in)", r.inBldg <= r.pedSamples * 0.0002, `${r.inBldg}/${r.pedSamples} ${r.eg.bldg.join(" | ")}`);
    ok("traffic still flows (mean car speed ≥ 4 m/s)", r.meanSpeed >= 4, `${r.meanSpeed.toFixed(1)} m/s, up to ${r.maxPeds} people`);
  }
  ok("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await b.close(); console.log(fails ? `FAIL ${fails}` : "ALL PASS"); process.exit(fails ? 1 : 0);
})();

// Cars don't drive through each other (owner report: "car crashes also happening"). Cars used to follow only same-direction
// traffic, so cross traffic at junctions went straight through. Runs the traffic sim headless at full density for 4 sim-minutes
// around the start and four busy junctions; counts crash events (two vehicle footprints, as oriented boxes, start to overlap),
// gridlock (a car stopped ≥ 40 s) and mean speed (traffic must still flow).
// Usage: node scripts/qa/cars_crash.cjs [base=http://localhost:4840]   (a `vite build -c vite.qa.config.ts --mode qa` build)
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
  const up = await p.waitForFunction(() => window.__gt?.extras?.life?.traffic?.road && window.__gt.extras.life.peds, null, { timeout: 300000, polling: 2000 }).then(() => true).catch(() => false);
  ok("traffic built", up);
  if (up) {
    const r = await p.evaluate(() => {
      const L = window.__gt.extras.life, T = L.traffic, g = T.road, P = window.__gt.player;
      // busiest junctions: degree ≥ 3 on through roads, spread ≥ 150 m apart
      const js = [];
      for (let n = 0; n < g.n && js.length < 4; n++) {
        const s0 = g.start[n], s1 = g.start[n + 1]; if (s1 - s0 < 3) continue;
        let c = 0; for (let k = s0; k < s1; k++) c += g.cls[k] >= 10 ? 1 : 0; if (c < 3) continue;
        if (js.every(([x, z]) => (x - g.x[n]) ** 2 + (z - g.z[n]) ** 2 > 150 * 150)) js.push([g.x[n], g.z[n]]);
      }
      // the sim's "player" (cars always stop for it) must stand off the carriageway, or it blocks the junction it watches
      const roadDist = (x, z) => { let m = 1e9; for (let n = 0; n < g.n; n++) { if ((g.x[n] - x) ** 2 + (g.z[n] - z) ** 2 > 90 * 90) continue; for (let k = g.start[n]; k < g.start[n + 1]; k++) { const b = g.adj[k], ux = g.x[b] - g.x[n], uz = g.z[b] - g.z[n], L2 = ux * ux + uz * uz || 1, t = Math.max(0, Math.min(1, ((x - g.x[n]) * ux + (z - g.z[n]) * uz) / L2)); m = Math.min(m, Math.hypot(g.x[n] + ux * t - x, g.z[n] + uz * t - z)); } } return m; };
      const offRoad = ([x, z]) => { for (let r = 15; r <= 60; r += 5) for (let a = 0; a < 16; a++) { const qx = x + Math.cos(a * 0.3927) * r, qz = z + Math.sin(a * 0.3927) * r; if (roadDist(qx, qz) > 12) return [qx, qz]; } return [x, z]; };
      const spots = [[P.pos.x, P.pos.z], ...js].map(offRoad);
      const box = (v) => { const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw); return { x: v.x, z: v.z, fx, fz, hw: v.bus ? 1.3 : 0.92 * v.sx, hl: v.bus ? 6.0 : 2.18 * v.sz }; };
      const sep = (A, B, ax, az) => { const pr = (o) => Math.abs(o.fx * ax + o.fz * az) * o.hl + Math.abs(-o.fz * ax + o.fx * az) * o.hw; return Math.abs((B.x - A.x) * ax + (B.z - A.z) * az) > pr(A) + pr(B); };
      const hit = (A, B) => !(sep(A, B, A.fx, A.fz) || sep(A, B, -A.fz, A.fx) || sep(A, B, B.fx, B.fz) || sep(A, B, -B.fz, B.fx));
      const out = { spots: spots.map(([x, z]) => `${x.toFixed(0)},${z.toFixed(0)}`), crashes: 0, gridlock: 0, carSec: 0, distSum: 0, maxActive: 0, eg: [] };
      const dt = 1 / 30, steps = 240 * 30;
      for (const [px, pz] of spots) {
        for (const v of T.V) if (!v.bus && v.on) { v.on = false; T.active--; }
        const touching = new Set(), still = new Map();
        for (let i = 0; i < steps; i++) {
          T.update(dt, px, pz, 1, L.peds);
          const on = T.V.filter((v) => v.on && (v.x - px) ** 2 + (v.z - pz) ** 2 < 220 * 220);
          out.maxActive = Math.max(out.maxActive, on.length);
          const bx = on.map(box);
          for (let a = 0; a < on.length; a++) {
            const v = on[a]; if (!v.bus) { out.carSec += dt; out.distSum += v.speed * dt; }
            const k = T.V.indexOf(v), st = v.speed < 0.1 ? (still.get(k) ?? 0) + dt : 0; still.set(k, st);
            if (st >= 40 && st < 40 + dt * 1.5) out.gridlock++;
            for (let c = a + 1; c < on.length; c++) {
              const id = k * 1000 + T.V.indexOf(on[c]);
              if ((bx[a].x - bx[c].x) ** 2 + (bx[a].z - bx[c].z) ** 2 > 14 * 14) { touching.delete(id); continue; }
              if (hit(bx[a], bx[c])) { if (!touching.has(id)) { touching.add(id); out.crashes++; if (out.eg.length < 6) out.eg.push(`${v.x.toFixed(0)},${v.z.toFixed(0)}${v.bus || on[c].bus ? " bus" : ""}`); } }
              else touching.delete(id);
            }
          }
        }
      }
      out.meanSpeed = out.distSum / Math.max(1, out.carSec);
      return out;
    });
    console.log(JSON.stringify(r));
    ok("no crash events (vehicle footprints overlapping)", r.crashes === 0, `${r.crashes} in ${r.spots.length}×4 sim-min ${r.eg.join(" | ")}`);
    ok("no gridlock (car stopped ≥ 40 s)", r.gridlock === 0, `${r.gridlock}`);
    ok("traffic still flows (mean car speed ≥ 4 m/s)", r.meanSpeed >= 4, `${r.meanSpeed.toFixed(1)} m/s, up to ${r.maxActive} vehicles`);
  }
  ok("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await b.close(); console.log(fails ? `FAIL ${fails}` : "ALL PASS"); process.exit(fails ? 1 : 0);
})();

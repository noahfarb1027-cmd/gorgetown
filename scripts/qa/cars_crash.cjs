// Cars don't drive through each other (owner report: "car crashes also happening"). Cars used to follow only same-direction
// traffic, so cross traffic at junctions went straight through. Runs the traffic sim headless at full density for 4 sim-minutes
// around the start and four busy junctions; counts crash events (two vehicle footprints, as oriented boxes, start to overlap),
// gridlock (a car stopped ≥ 40 s), the longest people at a crosswalk hold a car (they and cars take turns: a stream of
// walkers must not hold a car for ever; the longest standstill of any kind is printed too), pedestrian hits (a walker's
// drawn body inside a moving vehicle's footprint) and mean speed (traffic must still flow).
// Usage: node scripts/qa/cars_crash.cjs [base=http://localhost:4840] [seeds=1,2,3,4,5,6] [dt=1/30] [spots=all, e.g. 1 = j0] [secs=240]
//   (a `vite build -c vite.qa.config.ts --mode qa` build; spot 0 is the start, 1-4 the busy junctions j0-j3)
const { chromium } = require("playwright");
const base = (process.argv[2] || "http://localhost:4840").replace(/\/$/, "");
// RNG seeds. Each (seed, spot) run starts from the same state: cars cleared, junction claims cleared, buses placed by
// the seed, pedestrians respawned from their own seeded RNG (the buses and walkers used to carry over from however long
// the page had been running, so a seed's result changed with the machine's frame rate: CI failed 6 runs in 19)
const seeds = (process.argv[3] || "1,2,3,4,5,6").split(",").map(Number);
const DT = process.argv[4] ? Number(process.argv[4]) : 1 / 30;
const ONLY = process.argv[5] ? process.argv[5].split(",").map(Number) : null;
const SECS = Number(process.argv[6] || 240); // sim-seconds per (seed, spot)
const MAX_PED_WAIT = 25; // s: longest people at a crosswalk may hold a car (they and cars take turns)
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
    const r = await p.evaluate(([seeds, DT, ONLY, SECS]) => {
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
      const spots = [[P.pos.x, P.pos.z], ...js].map(offRoad).filter((_, i) => !ONLY || ONLY.includes(i));
      const box = (v) => { const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw); return { x: v.x, z: v.z, fx, fz, hw: v.bus ? 1.3 : 0.92 * v.sx, hl: v.bus ? 6.0 : 2.18 * v.sz }; };
      const sep = (A, B, ax, az) => { const pr = (o) => Math.abs(o.fx * ax + o.fz * az) * o.hl + Math.abs(-o.fz * ax + o.fx * az) * o.hw; return Math.abs((B.x - A.x) * ax + (B.z - A.z) * az) > pr(A) + pr(B); };
      const hit = (A, B) => !(sep(A, B, A.fx, A.fz) || sep(A, B, -A.fz, A.fx) || sep(A, B, B.fx, B.fz) || sep(A, B, -B.fz, B.fx));
      const out = { spots: spots.map(([x, z]) => `${x.toFixed(0)},${z.toFixed(0)}`), crashes: 0, gridlock: 0, carSec: 0, distSum: 0, maxActive: 0, eg: [], st: [], maxStill: 0, maxStillAt: "", maxPedWait: 0, maxPedAt: "", pedHits: 0, pedEg: [] };
      const WX = { raining: false, snowing: false, tempC: 15, snow: 0, night: 0, season: 1 };
      const dt = DT, steps = Math.round(SECS / dt);
      const rng = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const desc = (v) => `${T.V.indexOf(v)}${v.bus ? "B" : ""} e${v.a}>${v.b} nx${v.next} s${v.s.toFixed(1)}/${v.len.toFixed(1)} v${v.speed.toFixed(1)} yaw${v.yaw.toFixed(2)} h${Math.atan2(v.hx, v.hz).toFixed(2)}`;
      for (const seed of seeds) for (const [px, pz] of spots) {
        T.rand = rng(seed * 7919 + Math.round(px) * 31 + Math.round(pz)); Math.random = rng(seed * 104729 + Math.round(px));
        for (const v of T.V) if (!v.bus && v.on) { v.on = false; T.active--; }
        for (const q of T.J) { q.hold.length = 0; q.cor.length = 0; q.wv.length = 0; q.wc.length = 0; q.wt.length = 0; }
        for (const v of T.V) { v.hj.length = 0; v.jw = 0; v.idle = 0; v.held = 0; v.yc = false; v.ycool = -1e9; }
        const br = rng(seed * 31337 + Math.round(px));
        for (const v of T.V) if (v.bus) { const r = T.routes[v.route]; v.rs = br() * r.total; v.dwell = 0; v.speed = 0; v.nextStop = r.stops.findIndex((s) => s > v.rs); if (v.nextStop < 0) v.nextStop = 0; }
        L.peds.rand = rng(seed * 4241 + Math.round(px) * 17); L.peds.lastPX = 1e9; L.peds.lastPZ = 1e9; L.peds.candT = 0; // (a "jump": all respawn)
        const touching = new Set(), still = new Map(), hist = new Map(), pedTouch = new Set(), born = new Map(), pedSeen = new Map();
        for (let i = 0; i < steps; i++) {
          // pedestrians move too (frozen walkers would stand in a lane for ever and read as gridlock)
          L.peds.update(dt, px, pz, 1, 0, WX); T.update(dt, px, pz, 1, L.peds);
          const on = T.V.filter((v) => v.on && (v.x - px) ** 2 + (v.z - pz) ** 2 < 220 * 220);
          out.maxActive = Math.max(out.maxActive, on.length);
          const bx = on.map(box);
          // pedestrians hit: a walker's body (r 0.25 round where it is drawn: its path position plus its lane offset)
          // inside a moving vehicle's footprint (one standing still can't hit anyone; walkers pass close by a parked one)
          for (const q of L.peds.peds) if (q.m) { if (!born.has(q) || pedSeen.get(q) !== i - 1) born.set(q, i); pedSeen.set(q, i); }
          for (const v of on) { if (!born.has(v) || pedSeen.get(v) !== i - 1) born.set(v, i); pedSeen.set(v, i); }
          for (let a = 0; a < on.length; a++) {
            const v = on[a], B = bx[a]; if (v.speed < 0.3) continue;
            L.peds.grid.each(v.x, v.z, 8, (k) => {
              const q = L.peds.peds[k]; if (!q.m || q.m === 3) return;
              const off = q.m === 2 ? q.avoid : q.m === 4 ? 0 : q.lane + q.avoid, qx = q.x + Math.cos(q.yaw) * off, qz = q.z - Math.sin(q.yaw) * off;
              const rx = qx - B.x, rz = qz - B.z, lf = rx * B.fx + rz * B.fz, lr = rx * B.fz - rz * B.fx, id = T.V.indexOf(v) * 10000 + k;
              if (Math.abs(lf) < B.hl + 0.25 && Math.abs(lr) < B.hw + 0.25) { if (!pedTouch.has(id)) { pedTouch.add(id); out.pedHits++; if (out.pedEg.length < 6) out.pedEg.push(`seed${seed} t${(i * dt).toFixed(1)} @${qx.toFixed(1)},${qz.toFixed(1)} [${desc(v)} why:${v.why}] ped m${q.m} lf${lf.toFixed(1)} lr${lr.toFixed(1)} w${q.wait.toFixed(1)} ph${(q.hx * B.fx + q.hz * B.fz).toFixed(1)},${(q.hx * B.fz - q.hz * B.fx).toFixed(1)} yc${v.yc ? 1 : 0} age car${((i - born.get(v)) * dt).toFixed(1)} ped${((i - born.get(q)) * dt).toFixed(1)}`); } }
              else pedTouch.delete(id);
            });
          }
          // short history per vehicle (every 0.5 s): why it was limited, who owns the junction box at its centre
          if (i % 15 === 0) for (const v of on) { const j = T.junctionAt ? T.junctionAt(v.x, v.z) : -1, o = j >= 0 ? T.J[j].hold : []; const h = (hist.get(v) ?? []); h.push(`${(i * dt).toFixed(1)}:${v.why || "-"}/j${j}o${o.length ? o.map((x) => T.V.indexOf(x)).join("+") : "_"}/v${v.speed.toFixed(1)}`); if (h.length > 6) h.shift(); hist.set(v, h); }
          for (let a = 0; a < on.length; a++) {
            const v = on[a]; if (!v.bus) { out.carSec += dt; out.distSum += v.speed * dt; }
            const k = T.V.indexOf(v), st = v.speed < 0.1 ? (still.get(k) ?? 0) + dt : 0; still.set(k, st);
            if ((v.why === "ped" || v.why === "crosswalk") && st > out.maxPedWait && !v.bus) { out.maxPedWait = st; out.maxPedAt = `seed${seed} spot${px.toFixed(0)},${pz.toFixed(0)} t${(i * dt).toFixed(1)} @${v.x.toFixed(0)},${v.z.toFixed(0)} [${desc(v)}] yc${v.yc ? 1 : 0}${v.yc ? ` since${(T.time - v.yt).toFixed(1)}` : ""} peds:` + L.peds.peds.filter((q) => q.m && (q.rx - v.x) ** 2 + (q.rz - v.z) ** 2 < 12 * 12).map((q) => { const rx = q.rx - v.x, rz = q.rz - v.z, fx = Math.sin(v.yaw), fz = Math.cos(v.yaw); return `lf${(rx * fx + rz * fz).toFixed(1)}/lr${(rx * fz - rz * fx).toFixed(1)} m${q.m} w${q.wait.toFixed(1)} sp${q.speed.toFixed(1)} h${(q.hx * fx + q.hz * fz).toFixed(1)}`; }).join(";"); }
            if (st > out.maxStill && !v.bus) { out.maxStill = st; out.maxStillAt = `seed${seed} spot${px.toFixed(0)},${pz.toFixed(0)} t${(i * dt).toFixed(1)} @${v.x.toFixed(0)},${v.z.toFixed(0)} why:${v.why}${v.jwhy ? "/" + v.jwhy : ""}`; }
            if (st >= 40 && st - dt < 40) { out.gridlock++; if (out.st.length < 10) { out.st.push(`STUCK seed${seed} @${v.x.toFixed(0)},${v.z.toFixed(0)} [${desc(v)}] jw${(v.jw ?? 0).toFixed(0)} why:${v.why}${v.jwhy ? "/" + v.jwhy : ""}${v.jwhy === "clash" && v.jblk ? ` on j${v.jbox} by ${T.V.indexOf(v.jblk)} (jw${v.jblk.jw.toFixed(0)} why:${v.jblk.why}/${v.jblk.jwhy})` : ""}${v.why === "junction" ? " boxes:" + T.J.map((q, j) => [q, j]).filter(([q]) => (q.x - v.x) ** 2 + (q.z - v.z) ** 2 < (q.r + 14) ** 2).map(([q, j]) => `j${j}@${q.x.toFixed(0)},${q.z.toFixed(0)}r${q.r.toFixed(0)} own:${q.hold.length ? q.hold.map((o) => desc(o) + " why:" + o.why + " idle" + o.idle.toFixed(0)).join("|") : "-"} waiting:${q.wv.map((o) => T.V.indexOf(o) + " jw" + o.jw.toFixed(0)).join(",") || "-"}`).join(";") : ""}${v.why === "ped" ? " peds:" + L.peds.peds.filter((q) => q.m && (q.x - v.x) ** 2 + (q.z - v.z) ** 2 < 18 * 18).map((q) => `${q.x.toFixed(1)},${q.z.toFixed(1)} m${q.m} sit${q.sit} t${q.timer.toFixed(0)} w${q.wait.toFixed(0)} sp${q.speed.toFixed(1)}`).join(";") : ""} lead:[${(() => { const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw); const o = T.V.find((o) => o.on && o !== v && Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz >= 0.3 && (() => { const rx = o.x - v.x, rz = o.z - v.z, f = rx * fx + rz * fz; return f > 0 && f < 35 && Math.abs(rx * fz - rz * fx) < 1.6; })()); return o ? desc(o) + " still" + (still.get(T.V.indexOf(o)) ?? 0).toFixed(0) + " why:" + o.why : "none"; })()}]`); } }
            for (let c = a + 1; c < on.length; c++) {
              const id = k * 1000 + T.V.indexOf(on[c]);
              if ((bx[a].x - bx[c].x) ** 2 + (bx[a].z - bx[c].z) ** 2 > 14 * 14) { touching.delete(id); continue; }
              if (hit(bx[a], bx[c])) { if (!touching.has(id)) { touching.add(id); out.crashes++; if (out.eg.length < 6) out.eg.push(`seed${seed} t${(i * dt).toFixed(1)} @${v.x.toFixed(0)},${v.z.toFixed(0)} [${desc(v)}] [${desc(on[c])}]\n     A ${(hist.get(v) ?? []).join(" ")}\n     B ${(hist.get(on[c]) ?? []).join(" ")}`); } }
              else touching.delete(id);
            }
          }
        }
      }
      out.meanSpeed = out.distSum / Math.max(1, out.carSec);
      return out;
    }, [seeds, DT, ONLY, SECS]);
    console.log(JSON.stringify(r));
    ok("no crash events (vehicle footprints overlapping)", r.crashes === 0, `${r.crashes} in ${seeds.length}×${r.spots.length}×${SECS / 60} sim-min\n   ${r.eg.join("\n   ")}`);
    ok("no gridlock (car stopped ≥ 40 s)", r.gridlock === 0, `${r.gridlock}${r.st.length ? "\n   " + r.st.join("\n   ") : ""}`);
    ok(`people at a crosswalk never hold a car > ${MAX_PED_WAIT} s`, r.maxPedWait <= MAX_PED_WAIT, `longest ${r.maxPedWait.toFixed(1)} s ${r.maxPedAt}; longest standstill of any kind ${r.maxStill.toFixed(1)} s, ${r.maxStillAt}`);
    ok("no pedestrian hit by a moving vehicle", r.pedHits === 0, `${r.pedHits}${r.pedEg.length ? "\n   " + r.pedEg.join("\n   ") : ""}`);
    ok("traffic still flows (mean car speed ≥ 4 m/s)", r.meanSpeed >= 4, `${r.meanSpeed.toFixed(1)} m/s, up to ${r.maxActive} vehicles`);
  }
  ok("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await b.close(); console.log(fails ? `FAIL ${fails}` : "ALL PASS"); process.exit(fails ? 1 : 0);
})();

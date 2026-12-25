#!/usr/bin/env node
// A7 route-aware wayfinding (ui/route.ts), deterministic: no frames, just the planner on the loaded world.
// 1. Seeded random pairs of open-ground points across campus; for every pair whose straight line meets gorge water,
//    plan a route and sample every leg at 2 m with World.groundAt:
//      water  — samples in gorge water (must be 0 on every route)
//      rim    — stretches of ≥ 2 consecutive samples on a gorge wall, outside the first/last 14 m (must be 0;
//               isolated single samples — a leg clipping a bridge approach's corner — are counted and printed)
//      ends   — route hops (bridge ends) on a wall or in water (must be 0)
// 2. ?straight returns the old straight line.
// Usage: node scripts/qa/routes.cjs [base=http://localhost:4840]   (a `vite build -c vite.qa.config.ts --mode qa` build)
const { chromium } = require("playwright");
const base = (process.argv[2] || "http://localhost:4840").replace(/\/$/, "");
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  let p = await b.newPage({ viewport: { width: 800, height: 500 } });
  const res = {}; const ok = (k, v, info = "") => { res[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const load = async (q) => {
    await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0&nodisc" + q, { timeout: 120000 });
    await p.evaluate(() => localStorage.clear()); await p.reload({ timeout: 120000 });
    await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no");
    return p.waitForFunction(() => window.__gt && window.__gt.world.edges && window.__gtNav, null, { timeout: 240000 }).then(() => true).catch(() => false);
  };
  ok("world loads", await load(""));
  const r = await p.evaluate(() => {
    const W = window.__gt.world, N = window.__gtNav, m = W.terrain.meta; N.buildRoutes();
    const kind = (x, z) => W.groundAt(x, z, W.floorAt(x, z, 999));
    let s = 12345; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
    // campus box (the gorges and the three sides of them)
    const X0 = Math.max(m.minX, -900), X1 = Math.min(m.minX + m.cols * m.cellSize, 1300), Z0 = Math.max(m.minZ, -1200), Z1 = Math.min(m.minZ + m.rows * m.cellSize, 900);
    const pt = () => { for (;;) { const x = X0 + rnd() * (X1 - X0), z = Z0 + rnd() * (Z1 - Z0); if (kind(x, z) === 0 && !W.edges.zone(x, z)) return { x, z }; } };
    const audit = (route) => {
      let water = 0, rim = 0, runs = 0, ends = 0, run = 0, streak = 0; const L = route.len;
      route.pts.forEach((q, i) => { if (i > 0 && i < route.pts.length - 1 && kind(q.x, q.z) !== 0) ends++; });
      for (let i = 0; i + 1 < route.pts.length; i++) {
        const a = route.pts[i], c = route.pts[i + 1], l = Math.hypot(c.x - a.x, c.z - a.z), n = Math.max(1, Math.ceil(l / 2));
        for (let k = 0; k <= n; k++) {
          const x = a.x + (c.x - a.x) * k / n, z = a.z + (c.z - a.z) * k / n, at = run + l * k / n, g = kind(x, z);
          if (g === 2) water++; if (g === 1 && at > 14 && at < L - 14) { rim++; if (++streak === 2) runs++; } else streak = 0;
        }
        run += l;
      }
      return { water, rim, runs, ends };
    };
    const straightWet = (a, c) => { const n = Math.ceil(Math.hypot(c.x - a.x, c.z - a.z) / 2); for (let k = 0; k <= n; k++) if (kind(a.x + (c.x - a.x) * k / n, a.z + (c.z - a.z) * k / n) === 2) return true; return false; };
    // warm the planner up once (first call JITs the search and allocates its scratch grids) so the timing below is
    // steady-state planning, not one-off start-up
    { const s0 = s, a = pt(), c = pt(); N.planRoute(a, c); s = s0; }
    const out = { pairs: 0, crossing: 0, routed: 0, fallbackStraight: 0, relaxed: 0, water: 0, rim: 0, runs: 0, ends: 0, bad: [], ratio: [], ms: [] };
    for (let i = 0; i < 160; i++) {
      const a = pt(), c = pt(); out.pairs++;
      if (!straightWet(a, c)) continue;
      out.crossing++;
      const t0 = performance.now(), R = N.planRoute(a, c); out.ms.push(performance.now() - t0);
      if (R.straight) { out.fallbackStraight++; out.bad.push({ a, c, why: "straight" }); continue; }
      if (R.relaxed) out.relaxed++;
      out.routed++; if (!out.sample) out.sample = { a, c, via: R.via };
      const A = audit(R); out.water += A.water; out.rim += A.rim; out.runs += A.runs; out.ends += A.ends;
      if (A.water || A.runs || A.ends) out.bad.push({ a, c, ...A, via: R.via, relaxed: !!R.relaxed, n: R.pts.length });
      out.ratio.push(R.len / Math.hypot(c.x - a.x, c.z - a.z));
    }
    out.ms.sort((x, y) => x - y); out.ratio.sort((x, y) => x - y);
    out.msP50 = +out.ms[out.ms.length >> 1]?.toFixed(1); out.msP90 = +out.ms[Math.floor(out.ms.length * 0.9)]?.toFixed(1); out.msMax = +out.ms[out.ms.length - 1]?.toFixed(1); delete out.ms;
    out.ratioP50 = +out.ratio[out.ratio.length >> 1]?.toFixed(2); out.ratioMax = +out.ratio[out.ratio.length - 1]?.toFixed(2); delete out.ratio;
    out.bad = out.bad.slice(0, 6); out.stats = { ...N.routeStats };
    return out;
  });
  console.log(JSON.stringify(r));
  ok("crossing pairs found", r.crossing >= 20, `${r.crossing}/${r.pairs} random pairs cross gorge water`);
  ok("every crossing gets a route", r.fallbackStraight === 0, `${r.routed} routed, ${r.fallbackStraight} left straight`);
  ok("no route runs through gorge water", r.water === 0, `${r.water} wet samples`);
  ok("no route runs over a gorge rim", r.runs === 0, `${r.runs} stretches ≥ 2 m on a wall; ${r.rim} isolated 2 m wall samples in ${r.routed} routes`);
  ok("no hop ends at a rim", r.ends === 0, `${r.ends} bad hops`);
  // typical plans must be cheap (p50 / p90 hold the line against a real regression); the single worst plan only has to
  // stay well under a visible hitch, since one GC pause on a slow CI runner can land inside any one timing
  ok("planning is cheap", r.msP50 < 20 && r.msP90 < 80 && r.msMax < 250, `p50 ${r.msP50} ms, p90 ${r.msP90} ms, max ${r.msMax} ms, grid ${r.stats.cells} cells, ${r.stats.bridges} bridges, built in ${r.stats.buildMs} ms`);
  const xing = r.sample;
  // live: stand at one end of a crossing pair with a waypoint at the other; the minimap guide and the pin name the bridge
  const live = await p.evaluate(async (x) => {
    window.__gt.tp(x.a.x, x.a.z); window.__gtNav.nav.set({ x: x.c.x, z: x.c.z, label: "QA" });
    await new Promise((f) => setTimeout(f, 4000));
    const A = window.__gtNav.arrow.state, gd = document.querySelector(".gt-mm-guide span")?.textContent ?? "";
    return { guide: gd, pin: document.querySelector(".gt-wp-pin b")?.textContent ?? "", shown: A.shown, route: window.__gtNav.minimap.state.route };
  }, xing);
  console.log(JSON.stringify(live));
  ok("guide + pin name the bridge", /via /.test(live.guide) && /via /.test(live.pin) && live.route > 2, `guide "${live.guide}", pin "${live.pin}", minimap line ${live.route} points`);
  await p.close(); p = await b.newPage({ viewport: { width: 800, height: 500 } });
  ok("?straight restores straight lines", xing && await load("&straight") && await p.evaluate((x) => { const R = window.__gtNav.planRoute(x.a, x.c); return R.straight && R.pts.length === 2; }, xing));
  await b.close();
  const fail = Object.entries(res).filter(([, v]) => !v).map(([k]) => k);
  console.log(fail.length ? `FAIL: ${fail.join(", ")}` : "ALL PASS");
  process.exit(fail.length ? 1 : 0);
})();

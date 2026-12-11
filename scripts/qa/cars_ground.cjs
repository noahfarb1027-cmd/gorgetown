// Cars stay on the ground (owner report: "some of the cars fly, always on Hoy Rd"). OSM tags all 615 m of Hoy Road as a
// bridge; the road graph used to draw a straight line between its two ends, so cars floated over every dip.
// Checks every car-road node: on land it must sit within 1 m of the ground, unless it is a real bridge span (water within
// 40 m: the creek / gorge bridges, Hoy Road's own short span over Cascadilla Creek included).
// Usage: node scripts/qa/cars_ground.cjs [base=http://localhost:4840]   (a `vite build -c vite.qa.config.ts --mode qa` build)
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
  const up = await p.waitForFunction(() => window.__gt?.extras?.life?.traffic?.road, null, { timeout: 300000, polling: 2000 }).then(() => true).catch(() => false);
  ok("traffic road graph built", up);
  if (up) {
    const r = await p.evaluate(() => {
      const W = window.__gt.world, g = window.__gt.extras.life.traffic.road, T = W.terrain;
      const kind = (x, z) => W.groundAt(x, z, W.floorAt(x, z, 999));
      const nearWater = (x, z) => { for (let a = 0; a < 8; a++) for (let r = 4; r <= 40; r += 4) if (W.groundAt(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r, 0) === 2) return true; return false; };
      const hoy = (x, z) => x > 180 && x < 645 && z > 185 && z < 445;
      const out = { n: g.n, landFloat: 0, landMax: 0, hoyFloat: 0, hoyMax: 0, hoySpanMax: 0, spans: 0, sunk: 0, worst: [], underDeck: 0, ud: [] };
      for (let i = 0; i < g.n; i++) {
        const x = g.x[i], z = g.z[i], d = g.y[i] - W.floorAt(x, z, T.heightAt(x, z) + 0.6), k = kind(x, z);
        if (d < -0.5) out.sunk++;
        const deck = W.floorAt(x, z, g.y[i] + 3) - g.y[i]; if (deck > 0.5) { out.underDeck++; if (out.ud.length < 6) out.ud.push(`${x.toFixed(0)},${z.toFixed(0)} -${deck.toFixed(1)}m`); }
        if (k === 0 && !(d > 1 && nearWater(x, z))) {
          if (d > 1) { out.landFloat++; if (out.worst.length < 6) out.worst.push(`${x.toFixed(0)},${z.toFixed(0)} +${d.toFixed(1)}m`); }
          out.landMax = Math.max(out.landMax, d);
          if (hoy(x, z)) { out.hoyMax = Math.max(out.hoyMax, d); if (d > 1) out.hoyFloat++; }
        } else if (d > 1) { out.spans++; if (hoy(x, z)) out.hoySpanMax = Math.max(out.hoySpanMax, d); }
      }
      return out;
    });
    console.log(JSON.stringify(r));
    ok("Hoy Road: no car node floats over land", r.hoyFloat === 0, `${r.hoyFloat} nodes, max +${r.hoyMax.toFixed(1)} m`);
    ok("whole map: no car node floats > 1 m over land", r.landFloat === 0, `${r.landFloat} of ${r.n}, max +${r.landMax.toFixed(1)} m ${r.worst.join(" | ")}`);
    ok("bridge spans still raised (Hoy Road over Cascadilla Creek)", r.hoySpanMax > 3, `${r.spans} span nodes map-wide, Hoy +${r.hoySpanMax.toFixed(1)} m`);
    ok("no car node sunk below the ground", r.sunk === 0, `${r.sunk}`);
    ok("no car node buried under a bridge deck (owner report: the bus sinks into the bridge)", r.underDeck === 0, `${r.underDeck} ${r.ud.join(" | ")}`);
  }
  ok("no page errors", errs.length === 0, errs.slice(0, 2).join(" | "));
  await b.close(); process.exit(fails ? 1 : 0);
})();

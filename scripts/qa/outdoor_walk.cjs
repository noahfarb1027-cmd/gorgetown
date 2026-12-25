#!/usr/bin/env node
// Outdoor walk test: simulated bots (the world's own collide/floorAt, player radius and physics) push into every facade
// of every near building around the main spawns at several angles and speeds (up to 16 m/s), climb every step flight,
// charge every prop and bridge railing, and report each penetration of what is drawn (see client/src/world/walkqa.ts).
// Usage: node scripts/qa/outdoor_walk.cjs [baseUrl=http://localhost:4173] [--before] [--only=Goldwin] [--radius=400]
//        [--zones=ARTS QUAD,HO PLAZA] [--shots=6] [--skip=props,bridges,flights]
//   --before  measures the old collision (surfaces, mesh solids, swept collide, prop shapes, bridge rails all off)
const { chromium } = require("playwright");
const fs = require("fs");
const args = process.argv.slice(2);
const base = args.find((a) => !a.startsWith("--")) || "http://localhost:4173";
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const before = args.includes("--before"), only = opt("only", ""), radius = +opt("radius", "400"), shots = +opt("shots", "6");
const skip = new Set(opt("skip", "").split(",").filter(Boolean));
const zoneNames = opt("zones", "ARTS QUAD,HO PLAZA,LIBE SLOPE,ENGINEERING QUAD,AG QUAD,NORTH CAMPUS").split(",");
const out = "/tmp/claude-0/qa"; fs.mkdirSync(out, { recursive: true });
const tag = before ? "before" : "after";
const ZONES = { "ARTS QUAD": ["2013", "2003", "2004", "2002", "2001", "2007", "2008"], "LIBE SLOPE": ["2010T", "2010", "2047"], "HO PLAZA": ["2020", "2005", "2009", "3002"],
  "ENGINEERING QUAD": ["2000", "2045", "2051", "2039H"], "AG QUAD": ["1027", "1026", "1080S", "1022"], "NORTH CAMPUS": ["3009", "3003", "3212", "3221", "3204"] };
const pad = (s, n) => String(s).slice(0, n).padEnd(n);

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  // tiny viewport while testing: the render loop shares the thread with the bots
  const p = await b.newPage({ viewport: { width: 320, height: 200 } });
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") console.log("[console.error]", m.text().slice(0, 160)); });
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0", { timeout: 120000 });
  await p.evaluate(() => localStorage.setItem("gt_look_set", "1"));
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no"); // "Are you at Cornell?" No → the open world
  await p.waitForFunction(() => window.__gt && window.__gt.world && window.__gt.world.qa && window.__gt.extras, null, { timeout: 240000 });
  await p.evaluate((bf) => { const f = window.__gt.world.qa.flags; for (const k of Object.keys(f)) f[k] = !bf; window.__gt.player.frozen = true; }, before);
  const zones = await p.evaluate((Z) => Object.entries(Z).map(([name, facs]) => {
    const bs = facs.map((f) => window.__gt.world.buildings.byFac.get(f)?.[0]).filter(Boolean);
    return { name, x: bs.reduce((s, q) => s + q.cx, 0) / bs.length, z: bs.reduce((s, q) => s + q.cz, 0) / bs.length };
  }), ZONES);
  const targets = new Map();
  for (const z of zones.filter((q) => zoneNames.includes(q.name)))
    for (const t of await p.evaluate(([x, zz, r]) => window.__gt.world.qa.around(x, zz, r), [z.x, z.z, radius])) if (!targets.has(t.i)) targets.set(t.i, { ...t, zone: z.name });
  let list = [...targets.values()].sort((a, c) => a.zone.localeCompare(c.zone) || a.cx - c.cx);
  if (only) list = list.filter((t) => t.name.toLowerCase().includes(only.toLowerCase()) || t.fac === only);
  console.log(`${tag}: ${list.length} buildings around ${zoneNames.join(", ")} (r=${radius} m)`);
  const tp = (x, z) => p.evaluate(([x, z]) => { const g = window.__gt; g.player.pos.set(x, g.world.floorAt(x, z, 999), z); g.player.vel.set(0, 0, 0); }, [x, z]);

  const facades = [], flights = [];
  const t0 = Date.now();
  for (const [k, t] of list.entries()) {
    await tp(t.cx + t.r + 6, t.cz);
    const r = await p.evaluate((i) => window.__gt.world.qa.facadeTest(i), t.i);
    r.zone = t.zone; facades.push(r);
    if (!skip.has("flights") && r.flights) { const f = await p.evaluate((i) => window.__gt.world.qa.flightTest(i), t.i); flights.push(f); }
    if (k % 10 === 0 || r.hitBots) console.log(`  [${k + 1}/${list.length}] ${pad(r.name, 34)} bots ${r.bots} hit ${r.hitBots}${r.worst ? ` worst ${r.worst.kind} ${r.worst.depth.toFixed(2)} m @${r.worst.speed}` : ""} (${((Date.now() - t0) / 1000) | 0}s)`);
  }
  const props = {}, bridges = [];
  for (const z of zones.filter((q) => zoneNames.includes(q.name))) {
    if (only) break;
    await tp(z.x, z.z);
    if (!skip.has("props")) { const rows = await p.evaluate(([x, zz]) => window.__gt.world.qa.propTest(x, zz, 150), [z.x, z.z]); for (const [k, v] of Object.entries(rows)) { const a = (props[k] ??= { n: 0, bots: 0, hit: 0, worst: null }); a.n += v.n; a.bots += v.bots; a.hit += v.hit; if (v.worst && (!a.worst || v.worst.depth > a.worst.depth)) a.worst = v.worst; } }
    if (!skip.has("bridges")) for (const r of await p.evaluate(([x, zz]) => window.__gt.world.qa.bridgeTest(x, zz, 600), [z.x, z.z])) if (!bridges.some((q) => q.fac === r.fac && Math.abs(q.len - r.len) < 0.1)) bridges.push(r);
  }

  // ── table ──
  const hit = facades.filter((r) => r.hitBots).sort((a, c) => (c.worst?.depth ?? 0) - (a.worst?.depth ?? 0));
  const lines = [];
  lines.push(`OUTDOOR WALK (${tag}) — ${facades.length} buildings, ${facades.reduce((s, r) => s + r.bots, 0)} facade bots, ${hit.length} buildings penetrated, ${facades.reduce((s, r) => s + r.hitBots, 0)} penetrating bots`);
  lines.push(`${pad("building", 34)} ${pad("zone", 12)} ${pad("bots", 5)} ${pad("hit", 5)} ${pad("kinds", 26)} worst`);
  for (const r of hit) lines.push(`${pad(r.name, 34)} ${pad(r.zone, 12)} ${pad(r.bots, 5)} ${pad(r.hitBots, 5)} ${pad(r.kinds.join(","), 26)} ${r.worst.kind} ${r.worst.depth.toFixed(2)} m @ ${r.worst.speed} m/s (${r.worst.x.toFixed(1)}, ${r.worst.z.toFixed(1)})`);
  const gaps = facades.filter((r) => r.gapMax > 0.5).sort((a, c) => c.gapMax - a.gapMax);
  lines.push(`\nSTOP-SHORT (ring wall > 0.5 m in front of the drawn facade): ${gaps.length}`);
  for (const r of gaps.slice(0, 15)) lines.push(`  ${pad(r.name, 34)} gap ${r.gapMax.toFixed(2)} m at (${r.gapAt[0].toFixed(1)}, ${r.gapAt[1].toFixed(1)})`);
  const fl = flights.flatMap((f) => f.flights.map((q) => ({ ...q, name: f.name })));
  const flBad = fl.filter((q) => !q.reached || q.pens || q.maxRise > 1.0);
  lines.push(`\nSTEP FLIGHTS: ${new Set(fl.map((q) => q.name + q.flight)).size} flights in ${flights.length} buildings, ${fl.length} climbs; reached top ${fl.filter((q) => q.reached).length}/${fl.length}; with penetration ${fl.filter((q) => q.pens).length}; max per-frame rise ${Math.max(0, ...fl.map((q) => q.maxRise)).toFixed(2)} m`);
  const hung = fl.filter((q) => !q.reached && q.first > 1.15);
  lines.push(`  not reached: ${fl.length - fl.filter((q) => q.reached).length}, of which first riser > 1.15 m above the real terrain (flight drawn to the door's grade, hangs in the air): ${hung.length}`);
  for (const q of flBad.filter((q) => !(q.first > 1.15)).slice(0, 20)) lines.push(`  ${pad(q.name, 30)} flight ${q.flight} (${q.treads} boxes, rise ${q.rise.toFixed(2)} m) @${q.speed}: first riser ${(q.first ?? 0).toFixed(2)} reached ${q.reached} maxRise ${q.maxRise.toFixed(2)} pens ${q.pens}${q.worst ? ` (${q.worst.kind} ${q.worst.depth.toFixed(2)})` : ""}`);
  lines.push(`\nPROPS`); for (const [k, v] of Object.entries(props)) lines.push(`  ${pad(k, 10)} n ${pad(v.n, 6)} bots ${pad(v.bots, 6)} penetrating ${pad(v.hit, 5)}${v.worst ? ` worst ${v.worst.depth.toFixed(2)} m @${v.worst.speed} (${v.worst.x.toFixed(1)}, ${v.worst.z.toFixed(1)})` : ""}`);
  lines.push(`\nBRIDGES`); for (const r of bridges) lines.push(`  ${pad(r.fac || "?", 8)} len ${r.len.toFixed(0).padStart(4)} m bots ${pad(r.bots, 4)} rail-cross ${pad(r.rail, 3)} fall ${pad(r.fall, 3)} ${r.worst}`);
  const txt = lines.join("\n"); console.log("\n" + txt);
  fs.writeFileSync(`${out}/outdoor_walk_${tag}.txt`, txt);
  fs.writeFileSync(`${out}/outdoor_walk_${tag}.json`, JSON.stringify({ facades, flights, props, bridges }, null, 1));

  // ── screenshots of the worst offenders ──
  if (shots > 0) {
    await p.setViewportSize({ width: 960, height: 600 });
    // keep the player frozen (the camera still follows): unfrozen, the game may walk or re-spawn the avatar elsewhere
    const worst = [...hit.map((r) => r.worst), ...Object.values(props).map((v) => v.worst).filter(Boolean)].sort((a, c) => c.depth - a.depth).slice(0, shots);
    for (const [k, w] of worst.entries()) {
      await p.evaluate((w) => { const g = window.__gt; g.tp(w.x, w.z); g.player.pos.set(w.x, w.y, w.z); g.player.vel.set(0, 0, 0); g.player.input.yaw = Math.atan2(-(w.nx ?? 0), -(w.nz ?? 1)); g.player.input.pitch = 0.35; g.player.input.dist = 6; }, w);
      await p.waitForTimeout(2500);
      await p.evaluate((w) => { const g = window.__gt; g.player.pos.set(w.x, w.y, w.z); }, w);
      await p.waitForTimeout(800);
      const f = `${out}/walk_${tag}_${k + 1}.png`; await p.screenshot({ path: f }); console.log("shot", f, w.b ?? w.kind, w.kind, w.depth.toFixed(2));
    }
  }
  console.log(`page errors: ${errors.length}`); if (errors.length) console.log(errors.slice(0, 5).join("\n"));
  await b.close();
})();

#!/usr/bin/env node
/**
 * Road smoothness QA ("there's a lot of points in the road where there's weird dips"; client/src/world/paths.ts,
 * scripts/path_profiles.py): along the centre line of every vehicle road in ground/roads.json (tunnels left out) the
 * floor the player, the bike and cars use (World.floorAt, following the surface like a walker: each sample within a
 * step of the last) is sampled every 0.5 m and compared with a local straight-line fit over ±6 m. A "dip" is a run of
 * samples more than 0.08 m off that fit (a dip or a bump; real grades and vertical curves fit). Also: the traffic
 * routes' heights (world/life: what cars and buses drive on) the same way, and the bike ridden over the worst spots.
 *
 * Runs each base given (one browser at a time) and prints totals, the roads with the most dips, and before / after
 * per road when two bases are given. --shots=N saves docs/screens/road-<k>-<tag>.png at the N worst spots of the first
 * base (the same spots in every base; tag = before / after for the first / second base).
 *
 * Build + serve first, e.g. the committed tree (before) and the working tree (after):
 *   (cd client && npx vite build --mode qa --outDir /var/tmp/bridge-dist) && (cd /var/tmp/bridge-dist && python3 -m http.server 4730)
 * Usage: node scripts/qa/road_smooth.cjs [before=http://localhost:4731] [after=http://localhost:4730] [--shots=4] [--json=FILE]
 */
let chromium; try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const bases = args.filter((a) => !a.startsWith("--")).map((b) => b.replace(/\/$/, ""));
if (!bases.length) bases.push("http://localhost:4730");
const SHOTS = +opt("shots", "0");
const OUT = path.join(__dirname, "..", "..", "docs", "screens");

async function measure(base) {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const p = await b.newPage({ viewport: { width: 960, height: 540 } });
    const errors = []; p.on("pageerror", (e) => errors.push(e.message));
    const S = (f, a) => p.evaluate(f, a);
    await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&story=0", { timeout: 120000 });
    await S(() => localStorage.setItem("gt_look_set", "1"));
    // the landing card: "Are you at Cornell?" → No = the open world, one tap (a reload / a returning player goes straight in)
    await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
    if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
    await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.world && window.__gt.world.bridges, null, { timeout: 240000 });
    await p.waitForTimeout(4000);
    if (await p.locator(".gt-creator-card").waitFor({ timeout: 6000 }).then(() => true).catch(() => false)) await p.locator('.gt-creator-card [data-a="done"]').click();
    const res = await S(async () => {
      const g = window.__gt, W = g.world;
      const VEH = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street|unknown)/;
      const ways = (await (await fetch("/campus/ground/roads.json")).json()).filter((w) => VEH.test(w.kind) && !w.tunnel);
      const HALF = 12, TH = 0.08;
      /** Events (runs off a ±6 m local line fit by > TH) in y sampled every 0.5 m; worst |residual| and where. */
      const events = (y) => {
        const n = y.length; let ev = 0, worst = 0, at = -1, inRun = false;
        for (let i = 0; i < n; i++) {
          const a = Math.max(0, i - HALF), b = Math.min(n - 1, i + HALF);
          let S0 = 0, S1 = 0, S2 = 0, T0 = 0, T1 = 0;
          for (let k = a; k <= b; k++) { const x = k - i; S0++; S1 += x; S2 += x * x; T0 += y[k]; T1 += x * y[k]; }
          const det = S0 * S2 - S1 * S1, c = det ? (T0 * S2 - T1 * S1) / det : T0 / S0, r = y[i] - c;
          const bad = Math.abs(r) > TH;
          if (bad && !inRun) ev++;
          inRun = bad;
          if (Math.abs(r) > worst) { worst = Math.abs(r); at = i; }
        }
        return { ev, worst, at };
      };
      const rows = []; let samples = 0;
      for (const w of ways) {
        const P = w.pts; let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
        if (L < 8) continue;
        const xs = [], zs = [], ys = [];
        let seg = 0, s0 = 0, sl = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), y = W.terrain.heightAt(P[0][0], P[0][1]) + 0.3;
        for (let s = 0; s <= L; s += 0.5) {
          while (seg < P.length - 2 && s > s0 + sl) { s0 += sl; seg++; sl = Math.hypot(P[seg + 1][0] - P[seg][0], P[seg + 1][1] - P[seg][1]); }
          const t = sl ? Math.min(1, (s - s0) / sl) : 0, x = P[seg][0] + (P[seg + 1][0] - P[seg][0]) * t, z = P[seg][1] + (P[seg + 1][1] - P[seg][1]) * t;
          y = W.floorAt(x, z, y + 0.5); xs.push(x); zs.push(z); ys.push(y);
        }
        samples += ys.length;
        const e = events(ys);
        rows.push({ name: w.name ?? `(${w.kind})`, kind: w.kind, bridge: !!w.bridge, L: Math.round(L), ev: e.ev, worst: +e.worst.toFixed(2), x: e.at >= 0 ? +xs[e.at].toFixed(1) : 0, z: e.at >= 0 ? +zs[e.at].toFixed(1) : 0, y: e.at >= 0 ? +ys[e.at].toFixed(2) : 0, fx: xs.length > 2 ? +(xs[Math.min(xs.length - 1, e.at + 4)] - xs[Math.max(0, e.at - 4)]).toFixed(2) : 1, fz: xs.length > 2 ? +(zs[Math.min(zs.length - 1, e.at + 4)] - zs[Math.max(0, e.at - 4)]).toFixed(2) : 0 });
      }
      // traffic routes (what cars and buses drive on): their heights resampled every 0.5 m
      let tr = null;
      const T = g.extras && g.extras.life && g.extras.life.traffic;
      if (T && T.routes) {
        let ev = 0, worst = 0, n = 0;
        for (const r of T.routes) {
          const ys = []; let k = 0;
          for (let s = 0; s <= r.total; s += 0.5) { while (k < r.s.length - 2 && r.s[k + 1] < s) k++; const t = (s - r.s[k]) / ((r.s[k + 1] - r.s[k]) || 1); ys.push(r.y[k] + (r.y[k + 1] - r.y[k]) * Math.max(0, Math.min(1, t))); }
          const e = events(ys); ev += e.ev; worst = Math.max(worst, e.worst); n++;
        }
        tr = { routes: n, ev, worst: +worst.toFixed(2) };
      }
      return { rows, samples, graded: W.graded, tr };
    });
    return { ...res, errors, p, b };
  } catch (e) { await b.close(); throw e; }
}

/** The bike ridden over each spot (20 m before to 25 m past it): stops, worst vertical jolt. */
async function ride(p, spots) {
  const S = (f, a) => p.evaluate(f, a);
  // the bike over the spots (riding the road through each, 20 m each side): stops, pitch jolts
  const bike = [];
    for (const s of spots) {
      const r = await S((s) => {
        const g = window.__gt, W = g.world, bk = g.bikes, pl = g.player, I = pl.input;
        if (!bk || !bk.own) return null;
        const l = Math.hypot(s.fx, s.fz) || 1, dx = s.fx / l, dz = s.fz / l, sx = s.x - dx * 20, sz = s.z - dz * 20;
        if (bk.riding) bk.dropNow();
        pl.vel.set(0, 0, 0); pl.pos.set(sx, W.floorAt(sx, sz, W.terrain.heightAt(sx, sz) + 0.5), sz); W.resetSweep();
        const yaw = Math.atan2(-dx, -dz);
        bk.place(bk.own, sx + dx * 1.2, W.floorAt(sx + dx * 1.2, sz + dz * 1.2, pl.pos.y + 0.5), sz + dz * 1.2, yaw, 0); bk.getOn(bk.own);
        for (let i = 0; i < 240 && bk.mode !== "ride"; i++) { pl.tick(1 / 60); bk.update(1 / 60); }
        if (bk.mode !== "ride") return { ok: false, why: "mount " + bk.mode };
        bk.ride.yaw = yaw;
        let maxJ = 0, prevVy = 0, stops = 0, prevY = pl.pos.y, travelled = 0, lx = pl.pos.x, lz = pl.pos.z;
        for (let i = 0; i < 60 * 8; i++) {
          const tx = s.x + dx * 25 - pl.pos.x, tz = s.z + dz * 25 - pl.pos.z, want = Math.atan2(-tx, -tz), err = Math.atan2(Math.sin(want - bk.ride.yaw), Math.cos(want - bk.ride.yaw));
          I.joy.set(Math.max(-1, Math.min(1, -err * 2.2)), 1); pl.tick(1 / 60); bk.update(1 / 60);
          const vy = (pl.pos.y - prevY) * 60; if (i > 30) maxJ = Math.max(maxJ, Math.abs(vy - prevVy)); prevVy = vy; prevY = pl.pos.y;
          if (bk.blocked) stops++;
          travelled += Math.hypot(pl.pos.x - lx, pl.pos.z - lz); lx = pl.pos.x; lz = pl.pos.z;
          if (Math.hypot(pl.pos.x - s.x - dx * 25, pl.pos.z - s.z - dz * 25) < 3) break;
        }
        I.joy.set(0, 0); if (bk.riding) bk.dropNow();
        return { ok: true, jolt: +maxJ.toFixed(2), stops, travelled: +travelled.toFixed(1) };
      }, s);
      bike.push(r);
    }
  return bike;
}

async function shot(p, s, file) {
  const data = await p.evaluate(async (s) => {
    const g = window.__gt, W = g.world, c = g.camera;
    const l = Math.hypot(s.fx, s.fz) || 1, dx = s.fx / l, dz = s.fz / l;
    g.tp(s.x - dx * 14 + dz * 3, s.z - dz * 14 - dx * 3); W.resetSweep();
    await new Promise((r) => setTimeout(r, 4000));
    const cx = s.x - dx * 16 + dz * 2.5, cz = s.z - dz * 16 - dx * 2.5;
    c.position.set(cx, W.floorAt(cx, cz, 1e4) + 1.6, cz); c.lookAt(s.x + dx * 6, s.y + 0.2, s.z + dz * 6); c.updateMatrixWorld();
    const bl = await g.host.photograph(); const buf = new Uint8Array(await bl.arrayBuffer()); let str = ""; for (let i = 0; i < buf.length; i += 0x8000) str += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(str);
  }, s);
  const png = await p.evaluate(async (b64) => { const img = new Image(); img.src = "data:image/jpeg;base64," + b64; await img.decode(); const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; c.getContext("2d").drawImage(img, 0, 0); return c.toDataURL("image/png").split(",")[1]; }, data);
  fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(file, Buffer.from(png, "base64")); console.log("  shot", path.relative(process.cwd(), file));
}

(async () => {
  const all = []; let spots = [];
  for (const [k, base] of bases.entries()) {
    const r = await measure(base);
    try {
      // the worst spots of the first base: one per road, worst first (ridden by bike and shot in every base)
      if (k === 0) spots = r.rows.filter((q) => q.ev > 0).sort((a, c) => c.worst - a.worst).slice(0, Math.max(SHOTS, 6)).map((q) => ({ x: q.x, z: q.z, y: q.y, fx: q.fx, fz: q.fz, name: q.name }));
      r.bike = await ride(r.p, spots);
      const tag = bases.length > 1 ? (k === 0 ? "before" : "after") : "now";
      for (let i = 0; i < Math.min(SHOTS, spots.length); i++) await shot(r.p, spots[i], path.join(OUT, `road-${i + 1}-${tag}.png`));
    } finally { await r.b.close(); }
    const ev = r.rows.reduce((a, q) => a + q.ev, 0), withEv = r.rows.filter((q) => q.ev).length;
    console.log(`\n== ${base}: ${r.rows.length} roads, ${r.samples} samples; ${ev} dips/bumps > 0.08 m on ${withEv} roads; worst ${Math.max(...r.rows.map((q) => q.worst)).toFixed(2)} m` +
      (r.graded ? `; graded ${r.graded.moved} terrain vertices (largest move ${r.graded.most.toFixed(2)} m)` : "; no grading") + (r.errors.length ? `; ${r.errors.length} page errors` : ""));
    if (r.tr) console.log(`   traffic routes: ${r.tr.routes}, ${r.tr.ev} dips/bumps, worst ${r.tr.worst} m`);
    r.bike.forEach((q, i) => console.log(`   bike at spot ${i + 1} (${spots[i] ? spots[i].name : "?"}): ${q ? (q.ok ? `travelled ${q.travelled} m, stops ${q.stops}, worst vertical jolt ${q.jolt} m/s` : q.why) : "-"}`));
    all.push(r);
  }
  // per road: most dips in the first base
  const key = (q) => `${q.name}|${q.kind}|${q.L}`;
  const later = all.slice(1).map((r) => new Map(r.rows.map((q) => [key(q), q])));
  console.log("\nroad                              kind          len   " + all.map((_, k) => (k ? "after" : bases.length > 1 ? "before" : "dips").padStart(14)).join(""));
  for (const q of [...all[0].rows].sort((a, c) => c.ev - a.ev).slice(0, 25)) {
    console.log(`${q.name.slice(0, 32).padEnd(34)}${q.kind.slice(0, 13).padEnd(14)}${String(q.L).padStart(5)}   ` + [q, ...later.map((m) => m.get(key(q)))].map((r) => (r ? `${r.ev} (${r.worst.toFixed(2)})` : "-").padStart(14)).join(""));
  }
  const jf = opt("json", ""); if (jf) fs.writeFileSync(jf, JSON.stringify(all.map((r) => ({ rows: r.rows, tr: r.tr, bike: r.bike, graded: r.graded })), null, 1));
  const errs = all.reduce((a, r) => a + r.errors.length, 0);
  process.exit(errs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

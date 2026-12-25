#!/usr/bin/env node
/**
 * Tour Guide solidity QA (client/src/activities/games/tour_guide.ts) in the REAL game: launches the minigame on the
 * campus (window.__gt.play), then with real key presses:
 *  1. sweep  — holds D, A, then S from the start marker and samples the guide: every sample is checked against the
 *              campus's own collision (world.collideAt moves a body that stands inside something solid) and against
 *              the tour group (guide ↔ guest distance). Works on old builds too (finds the guide in the scene).
 *  2. probes — (needs window.__tourQA, QA builds after the fix) for each nearby prop type (trees, lamp posts, benches,
 *              statue plinths, racks, bus stops, …) and several building walls: puts the guide a few metres away,
 *              raycasts the VISIBLE geometry along the walk, holds the key that walks straight at it and asserts the
 *              guide stops at that visible surface (gap ≤ 0.15 m) and never enters it (penetration ≤ 0.05 m).
 *  3. group  — walks backwards into the tour group: the guide must be eased aside, never through a guest.
 * Usage: node scripts/qa/tour_solid.cjs [base=http://localhost:4910] [--tag=after] [--shots=docs/screens]
 * Exit 0 only if every check passed.
 */
const { chromium } = require("playwright");
const fps = require("./lib/fps.cjs");
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4910").replace(/\/$/, "");
const TAG = opt("tag", "after"), SHOTS = opt("shots", null), HARNESS = args.includes("--harness");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  // a small viewport while driving (software GL renders on the bots' thread), full size for the screenshots
  const SMALL = { width: 400, height: 250 }, BIG = { width: 800, height: 500 };
  const page = await b.newPage({ viewport: SMALL });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name) => {
    if (!SHOTS) return;
    const f = path.join(SHOTS, `tourguide-${TAG}-${name}.png`);
    await page.setViewportSize(BIG); await sleep(1500); await page.screenshot({ path: f }); await page.setViewportSize(SMALL);
    console.log(`   · ${f}`);
  };
  const fails = [];
  const check = (ok, label) => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) fails.push(label); };
  /** 0. every leg a route can walk, simulated in-page at 30 Hz (no rendering, so a loaded box can't time it out): the
   *  guide must reach the stop ring, and not much slower than the straight walk (no sticking on trunks / posts). */
  const legCheck = async () => {
    const r = await page.evaluate(() => { const Q = window.__tourQA; // both ways: a loop can be walked either way round
      return Q.legs().flatMap(([a, b]) => [[a, b], [b, a]]).map(([a, b]) => ({ a: a.name ?? "start", b: b.name, L: Math.hypot(b.x - a.x, b.z - a.z), ...Q.leg(a.x, a.z, b.x, b.z) })); });
    if (opt("legs-out", null)) fs.writeFileSync(opt("legs-out"), JSON.stringify(r.map(({ path, ...q }) => q)));
    const bad = r.filter((q) => !q.ok), slow = r.filter((q) => q.ok && q.t > (q.L - 3.6) / 4.6 * 1.25 + 2);
    for (const q of bad) {
      const near = await page.evaluate(([x, z]) => window.__gt?.world ? window.__gt.world.obstacles.list.filter((o) => Math.hypot(o.x - x, o.z - z) < 2.5).map((o) => `${o.kind}@${o.x.toFixed(1)},${o.z.toFixed(1)}`) : [], [q.x, q.z]);
      console.log(`   · ${q.a} → ${q.b} path: ${q.path.filter((_, i) => i % 6 === 0).slice(0, 40).map((p) => p.slice(0, 2).join(",")).join(" ")} | obstacles by the hold: ${near.join(" ") || "none"}`);
    }
    for (const q of [...bad, ...slow].slice(0, 12)) console.log(`   · ${q.ok ? "slow" : "STUCK"} ${q.a} → ${q.b}: ${q.t.toFixed(1)} s for ${q.L.toFixed(0)} m${q.ok ? "" : ` (held at ${q.x.toFixed(1)}, ${q.z.toFixed(1)})`}`);
    check(bad.length === 0, `legs: the guide reaches the next stop on all ${r.length} route legs (both ways) (${bad.length} stuck, ${slow.length} > 25% slower than a straight walk)`);
  };
  try {
    if (HARNESS) {
      // the dev harness (no campus that collides): the stand-in stage of real footprints + trunks
      await page.goto(base + "/dev/activity.html?key=tour_guide&q=low", { timeout: 120000 });
      await page.waitForSelector(".ga-intro", { timeout: 120000 }); await page.locator('.ga-intro [data-a="play"]').click();
      await page.waitForFunction(() => document.querySelector(".ga")?.dataset.state === "play" && window.__tourQA, null, { timeout: 180000 });
      console.log(`── legs (dev harness, own stage: ${await page.evaluate(() => window.__tourQA.own)}) ──`);
      await legCheck();
      throw null;
    }
    await page.goto(base + "/?hour=14&wx=clear&q=low&intro=0&story=0&life=0", { timeout: 120000 });
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); });
    await page.reload({ timeout: 120000 });
    // the landing (current builds): "Are you at Cornell?" → No = the open world; older builds: one-tap "Open World" / a name field
    await page.waitForFunction(() => document.querySelector("button#no, button#open, input") || window.__gt, null, { timeout: 90000 });
    if (await page.locator("button#no").count()) await page.click("button#no");
    else if (await page.locator("button#open").count()) await page.click("button#open");
    else if (await page.locator("input").count()) { await page.fill("input", "TourBot"); await page.keyboard.press("Enter"); }
    await page.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.world, null, { timeout: 300000 });
    await sleep(3000);
    await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /free roam/i.test(x.textContent)); b?.click(); });
    await sleep(1500);
    // launch the game on the campus, remembering what the world scene held before (old builds: find the guide by diff)
    // as a player does: stand on the Tour Guide marker (the world streams its detail around you), then start the game
    await page.evaluate(() => window.__gt.tp(15, -203)); await sleep(5000);
    // the trees (deferred: they build after "Campus ready") must be drawn before trunks are judged against them
    const veg = await page.waitForFunction(() => !!window.__gt.world.veg, null, { timeout: 240000 }).then(() => true).catch(() => false);
    console.log(`   · trees drawn: ${veg}`);
    await page.evaluate(() => { window.__kids0 = new Set(window.__gt.world.scene.children); window.__gt.play("tour_guide"); });
    await page.waitForSelector(".ga-intro", { timeout: 60000 });
    await page.locator('.ga-intro [data-a="play"]').click();
    await page.waitForFunction(() => document.querySelector(".ga")?.dataset.state === "play", null, { timeout: 120000 });
    await sleep(1500);
    // in-page probe: guide + guests (from __tourQA, else the first 7 Groups the game added), and a 60 fps sampler
    const hasQA = await page.evaluate(() => {
      const W = window.__gt.world, Q = window.__tourQA;
      let guide, guests;
      if (Q) { guide = Q.pos; guests = Q.group; }
      else {
        // the guide starts on the marker (15, −205) with the group in formation right behind: the 7 new groups nearest it
        const d = (o) => Math.hypot(o.position.x - 15, o.position.z + 205);
        const add = W.scene.children.filter((o) => !window.__kids0.has(o) && o.type === "Group" && o.name !== "activity-root" && o.children.length && d(o) < 12);
        const g0 = add.find((o) => d(o) < 0.5); // the guide stands exactly on the marker
        guide = g0?.position; guests = add.filter((o) => o !== g0).sort((a, b) => d(a) - d(b)).slice(0, 6).map((o) => o.position);
      }
      window.__tg = { guide, guests };
      window.__samp = null;
      const tick = () => {
        if (window.__samp && guide) {
          // a body ~the guide's size standing inside something solid is pushed out; roof: height above the ground-level
          // floor (old builds stood the guide on the ROOF of a building it walked into: floorAt(x, z, 999))
          const fl = W.floorAt(guide.x, guide.z, W.terrain.heightAt(guide.x, guide.z) + 0.5), q = guide.clone(); W.collideAt(q, 0.28);
          let gd = Infinity; for (const g of guests) gd = Math.min(gd, Math.hypot(g.x - guide.x, g.z - guide.z));
          window.__samp.push({ x: guide.x, y: guide.y, z: guide.z, pen: Math.hypot(q.x - guide.x, q.z - guide.z), roof: guide.y - fl, gd });
        }
        requestAnimationFrame(tick);
      };
      tick();
      return { qa: !!Q, guide: !!guide, guests: guests.length };
    }).then((r) => { if (!r.guide || r.guests < 6) throw new Error(`tour guide / group not found in the scene (${JSON.stringify(r)})`); return r.qa; });
    /** Hold a key (sampling every frame) until the guide has stood still for `still` ms after moving, or `cap` ms. */
    // "stood still" counts frames as well as time: a software-GL box can draw a frame every few seconds while it streams
    // (no frame drawn = the guide can't have moved), and up to 60 fps otherwise (stillness over 20+ frames is real)
    const STILL_FRAMES = 20;
    const hold = async (key, cap = 20000, still = 1500, keepDown = false) => {
      await page.evaluate(() => { window.__samp = []; }); await page.keyboard.down(key);
      const t0 = Date.now(); let last = null, lastT = Date.now(), lastN = 0;
      while (Date.now() - t0 < cap || (Date.now() - t0 < cap * 4 && lastN < STILL_FRAMES * 2)) {
        await sleep(250);
        const [q, n] = await page.evaluate(() => [window.__samp.at(-1), window.__samp.length]);
        if (q && (!last || Math.hypot(q.x - last.x, q.z - last.z) > 0.02)) { last = q; lastT = Date.now(); lastN = n; }
        else if (Date.now() - lastT > still && n - lastN >= STILL_FRAMES && Date.now() - t0 > still + 800) break;
      }
      if (!keepDown) { await page.keyboard.up(key); await sleep(250); }
      return page.evaluate(() => { const s = window.__samp; window.__samp = null; return s; });
    };

    if (hasQA) { console.log("── legs (campus) ──"); await legCheck(); }
    // ── 1. sweep (any build) ──
    console.log(`── sweep (${TAG}, ${hasQA ? "__tourQA" : "scene diff"}) ──`);
    let inside = 0, deepest = 0, n = 0, minGuest = Infinity, shotDone = false;
    // (a) the key combo (strafe / diagonal) whose walk from the marker meets a building footprint soonest: hold it until
    //     5 m past that wall (or blocked for good); (b) S: backwards 12 m, straight into the tour group
    const POOL = [...fs.readFileSync(path.join(__dirname, "../../client/src/activities/games/tour_guide.ts"), "utf8").matchAll(/fac: "([^"]+)", name: "[^"]+", x: (-?[\d.]+), z: (-?[\d.]+)/g)].reduce((m, r) => m.set(r[1], [+r[2], +r[3]]), new Map());
    const aim = await page.evaluate((pool) => {
      const W = window.__gt.world, G = window.__tg.guide, T = pool[window.__act.route[window.__act.stop]];
      const L = Math.hypot(T[0] - G.x, T[1] - G.z), dx = (T[0] - G.x) / L, dz = (T[1] - G.z) / L, sx = -dz, sz = dx;
      const combos = [[["KeyD"], 0, 1], [["KeyA"], 0, -1], [["KeyW", "KeyD"], 1, 1], [["KeyW", "KeyA"], 1, -1], [["KeyS", "KeyD"], -1, 1], [["KeyS", "KeyA"], -1, -1]];
      let best = null;
      for (const [keys, f, r] of combos) {
        let ux = dx * f + sx * r, uz = dz * f + sz * r; const l = Math.hypot(ux, uz); ux /= l; uz /= l;
        const t = W.buildings.segmentHit(G.x, G.z, G.x + ux * 80, G.z + uz * 80, G.y + 1);
        if (t < 1 && (!best || t * 80 < best.d)) best = { keys, d: t * 80 };
      }
      return best;
    }, Object.fromEntries(POOL));
    const legs = [...(aim ? [[aim.keys, aim.d + 5, "a building"]] : []), [["KeyS"], 12, "the group"]];
    for (const [keys, want, what] of legs) {
      await page.evaluate(() => { window.__samp = []; }); for (const k of keys) await page.keyboard.down(k);
      const t0 = Date.now(); let lastMove = Date.now(), prev = null, moveN = 0, sn = 0;
      while (Date.now() - t0 < 120000) {
        await sleep(300);
        const [a, s, n] = await page.evaluate(() => [window.__samp[0], window.__samp.at(-1), window.__samp.length]); sn = n;
        if (!a || !s) continue;
        if (!prev || Math.hypot(s.x - prev.x, s.z - prev.z) > 0.02) { prev = s; lastMove = Date.now(); moveN = n; }
        const far = Math.hypot(s.x - a.x, s.z - a.z);
        // well inside the building (old builds) or pressed against its wall (fixed builds): screenshot
        if (!shotDone && what === "a building" && (s.pen > 1.2 || (prev && Date.now() - lastMove > 1500 && Math.hypot(s.x - a.x, s.z - a.z) > aim.d - 2))) { shotDone = true; await shot("sweep"); }
        if (far >= want || (Date.now() - lastMove > 4000 && sn - moveN >= STILL_FRAMES)) break;
      }
      if (!shotDone && what === "a building") { shotDone = true; await shot("sweep"); }
      for (const k of keys) await page.keyboard.up(k); await sleep(250);
      const ss = await page.evaluate(() => { const s = window.__samp; window.__samp = null; return s; });
      const ins = ss.filter((q) => q.pen > 0.05 || q.roof > 2.5);
      const dp = ss.reduce((m, q) => (q.pen > (m?.pen ?? 0) ? q : m), null);
      if (dp) console.log(`   · deepest at (${dp.x.toFixed(1)}, ${dp.z.toFixed(1)}): ${dp.pen.toFixed(2)} m inside`);
      inside += ins.length; n += ss.length; deepest = Math.max(deepest, ...ss.map((q) => q.pen), 0);
      if (what === "the group") minGuest = Math.min(minGuest, ...ss.map((q) => q.gd));
      const a = ss[0], z = ss.at(-1);
      console.log(`   · ${keys.join("+")} toward ${what}${what === "a building" ? ` (wall ${aim.d.toFixed(1)} m away)` : ""}: ${ss.length} samples, moved ${a && z ? Math.hypot(z.x - a.x, z.z - a.z).toFixed(1) : "?"} m, inside a solid in ${ins.length} (on a roof in ${ss.filter((q) => q.roof > 2.5).length}, highest ${Math.max(0, ...ss.map((q) => q.roof)).toFixed(1)} m; deepest ${Math.max(0, ...ss.map((q) => q.pen)).toFixed(2)} m)`);
    }
    console.log(`   · walking backwards into the group: closest guest ${minGuest.toFixed(2)} m (bodies touch at 0.62 m)`);
    check(inside === 0, `sweep: the guide never stands inside a building / trunk / prop (${inside} of ${n} samples inside, deepest ${deepest.toFixed(2)} m)`);
    check(minGuest > 0.45, `sweep: the guide never walks through a guest (closest ${minGuest.toFixed(2)} m)`);

    if (hasQA) {
      // ── 2. probes ──
      console.log("── probes: walk straight at each visible obstacle ──");
      const targets = await page.evaluate(() => {
        const W = window.__gt.world, Q = window.__tourQA, T = Q.stop(), G = window.__tg.guide;
        const byKind = new Map();
        for (const o of W.obstacles.list) {
          if (o.legacy) continue;
          const k = o.kind ?? "?", e = o.r ?? Math.hypot(o.hx, o.hz), dG = Math.hypot(o.x - G.x, o.z - G.z), dT = Math.hypot(o.x - T.x, o.z - T.z);
          if (dG > 400 || dT < 12) continue;
          (byKind.get(k) ?? byKind.set(k, []).get(k)).push({ kind: k, x: o.x, z: o.z, e, d: dG, r: o.r, hx: o.hx, hz: o.hz, rot: o.rot });
        }
        const out = [];
        for (const [, l] of byKind) out.push(...l.sort((a, b) => a.d - b.d).slice(0, 6));
        return { T: { x: T.x, z: T.z, name: T.name }, list: out };
      });
      console.log(`   · next stop ${targets.T.name}; candidates: ${[...new Set(targets.list.map((t) => t.kind))].join(", ")}`);
      /** Distance from (x, z) to an obstacle's collider (circle r, or box hx × hz turned by rot as world/obstacles.ts). */
      const colliderDist = (o, x, z) => {
        if (o.r !== undefined) return Math.hypot(x - o.x, z - o.z) - o.r;
        const co = Math.cos(o.rot), si = Math.sin(o.rot), rx = x - o.x, rz = z - o.z, lx = rx * co + rz * si, lz = -rx * si + rz * co;
        return Math.hypot(Math.max(0, Math.abs(lx) - o.hx), Math.max(0, Math.abs(lz) - o.hz));
      };
      /** Strafe (D / A: a plain walk with the same collision; W walks the way round buildings) straight at (ox, oz) from
       *  `back` metres away; with a wall normal, the strafe key most head-on to it. */
      /** Walk the guide straight at (ox, oz) from `back` metres away and hold it there: the heading is fixed for the
       *  probe (__tourQA.fixHeading) so the strafe (D) walks one straight line, the same walk and collision as play.
       *  Walls: head-on to the wall normal, turned by `ang`. Props: the first of 8 directions whose start spot is free
       *  and whose line meets nothing visible before the prop. */
      const probe = async (label, ox, oz, back, nrm = null, obst = null, ang = 0) => {
        const st = await page.evaluate(([ox, oz, back, nrm, ang, e]) => {
          const Q = window.__tourQA;
          const dirs = nrm ? [[-nrm[0] * Math.cos(ang) + nrm[1] * Math.sin(ang), -nrm[1] * Math.cos(ang) - nrm[0] * Math.sin(ang)]] : Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
          let why = "start spot not free";
          for (let [ux, uz] of dirs) {
            const l = Math.hypot(ux, uz); ux /= l; uz /= l;
            Q.fixHeading(uz, -ux); // D walks along (−hz, hx) = (ux, uz)
            const gx = ox - ux * back, gz = oz - uz * back;
            Q.place(gx, gz);
            const p = Q.pos;
            if (Math.hypot(p.x - gx, p.z - gz) > 0.05) continue;
            // the frontmost visible surface; of the heights that see it (within 0.15 m), the highest: the body's main
            // volume meets that, not a 7 cm base course or plinth trim at the ankles
            const hits = [0.15, 0.35, 0.6, 1.0, 1.4].map((h) => { const r = Q.ray(p.x, p.y + h, p.z, ux, uz, 12); return r && { ...r, h }; }).filter(Boolean);
            const dMin = Math.min(...hits.map((r) => r.d));
            let hit = null; for (const r of hits) if (r.d <= dMin + 0.15) hit = r;
            if (!nrm && hit && hit.d < back - e - 0.4) { why = "something else stands in the way"; continue; }
            return { x: p.x, z: p.z, u: [ux, uz], hit, R: Q.BODY, key: "KeyD", dot: nrm ? Math.cos(ang) : 1 };
          }
          Q.fixHeading(null);
          return { skip: why };
        }, [ox, oz, back, nrm, ang, obst ? obst.e : 0]);
        if (st.skip) return st;
        const key = st.key;
        // a visible mesh the raycaster can't see (trees: GPU-placed trunks; racks: thin tubes the rays pass between):
        // judge against the collider and say so (the screenshot shows the trunk / rack)
        const viaCollider = obst && (obst.kind === "rack" || !st.hit || st.hit.d > colliderDist(obst, st.x, st.z) + 0.4); // racks: open hoops on 5 cm legs
        if (!st.hit && !viaCollider) return { skip: "nothing visible ahead" };
        await sleep(200);
        const ss = await hold(key, 20000, 1500);
        if (viaCollider) {
          const gaps = ss.map((q) => colliderDist(obst, q.x, q.z) - st.R);
          return { hit: { name: `${obst.kind} collider (mesh not raycastable)`, d: colliderDist(obst, st.x, st.z), h: "-" }, minGap: Math.min(...gaps), maxPen: Math.max(0, ...ss.map((q) => q.pen)), near: ss.length, key };
        }
        const H = st.hit, ux = st.u[0], uz = st.u[1];
        // posts (round colliders) are drawn as a few flat facets: the face the ray meets can turn 70° from the walk
        // (lamp at 27.2, −188.0), and its plane then reads a guide stopped at the pole as 0.18 m inside it. Walked at
        // through the centre, the gap to a post is measured along the walk.
        const round = obst?.r !== undefined, nl = Math.hypot(H.nx, H.nz), nx = round ? -ux : H.nx / nl, nz = round ? -uz : H.nz / nl;
        const sign = (H.x - st.x) * nx + (H.z - st.z) * nz < 0 ? 1 : -1; // normal pointing back toward the guide
        let minGap = Infinity, maxPen = 0, near = 0;
        for (const q of ss) {
          const lat = Math.abs(-(q.x - st.x) * uz + (q.z - st.z) * ux);
          if (lat > (obst?.r !== undefined ? 0.05 : 0.25)) continue; // slid off along the surface: the tangent-plane check no longer applies (posts: at once)
          near++;
          const gap = sign * ((q.x - H.x) * nx + (q.z - H.z) * nz) - st.R;
          minGap = Math.min(minGap, gap); maxPen = Math.max(maxPen, q.pen);
        }
        const along = Math.max(0, ...ss.map((q) => (q.x - st.x) * ux + (q.z - st.z) * uz));
        const end = ss.at(-1);
        return { hit: H, minGap, maxPen, near, along, samples: ss.length, key, dot: st.dot, info: `${ss.length} samples, walked ${along.toFixed(2)} m, ended at (${end?.x.toFixed(2)}, ${end?.z.toFixed(2)}), ${near} on the line` };
      };
      console.log(`   · ${await fps(page)} fps`);
      const done = new Map();
      for (const t of targets.list) {
        if ((done.get(t.kind) ?? 0) >= 2) continue;
        const r = await probe(t.kind, t.x, t.z, t.e + 2.2, null, t);
        if (r.skip) { console.log(`   · skip ${t.kind} at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}): ${r.skip}`); continue; }
        done.set(t.kind, (done.get(t.kind) ?? 0) + 1);
        const ok = r.near > 0 && r.minGap >= -0.05 && r.minGap <= 0.15 && r.maxPen <= 0.05;
        check(ok, `${t.kind.padEnd(8)} at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}): "${r.hit.name}" ${r.hit.d.toFixed(2)} m ahead (ray at ${r.hit.h} m) → stopped ${r.minGap.toFixed(3)} m from it, penetration ${r.maxPen.toFixed(3)} m${ok ? "" : ` [${r.info ?? `${r.near} samples`}]`}`);
        if ((done.get(t.kind) ?? 0) === 1 && ["tree", "lamp", "bench", "statue"].includes(t.kind)) { await page.keyboard.down(r.key); await shot(t.kind); await page.keyboard.up(r.key); }
      }
      // buildings: from route stop points (each ~5 m outside its building), find the wall and walk into it
      const walls = await page.evaluate(() => {
        const Q = window.__tourQA, T = Q.stop(), out = [];
        const P = [[29.3, -205.2, "Goldwin Smith Hall"], [27.7, -116.5, "Olin Library"], [-91.6, -172.3, "Morrill Hall"], [69.9, -67.8, "Stimson Hall"], [-93.6, -263.6, "McGraw Hall"], [20.6, -373.6, "Lincoln Hall"], [155.5, -208.6, "Rockefeller Hall"]];
        for (const [x, z, name] of P) {
          if (Math.hypot(T.x - x, T.z - z) < 12) continue;
          Q.place(x, z); const p = Q.pos; let best = null;
          for (let a = 0; a < 32; a++) { const ux = Math.cos(a * Math.PI / 16), uz = Math.sin(a * Math.PI / 16), r = Q.ray(p.x, p.y + 1.0, p.z, ux, uz, 12); if (r && r.d > 2 && (!best || r.d < best.d)) best = { ...r, ux, uz }; }
          if (best) out.push({ name, x: p.x, z: p.z, best });
        }
        return out;
      });
      let nb = 0;
      for (const w of walls) {
        // starting 2.4 m in front of the wall: head-on, then 29° off (sliding along it once it meets it)
        const H = w.best; let met = false;
        for (const ang of [0, 0.5]) {
          const r = await probe("building", H.x, H.z, 2.4 + 0.32, [H.nx, H.nz], null, ang);
          if (r.skip) { console.log(`   · skip wall by ${w.name} (${(ang * 180 / Math.PI).toFixed(0)}°): ${r.skip}`); continue; }
          if (!met) { met = true; nb++; }
          const ok = r.near > 0 && r.minGap >= -0.05 && r.minGap <= 0.15 && r.maxPen <= 0.05;
          check(ok, `building wall by ${w.name.padEnd(17)} (${(Math.acos(Math.min(1, r.dot)) * 180 / Math.PI).toFixed(0).padStart(2)}° off head-on): visible "${r.hit.name}" ${r.hit.d.toFixed(2)} m ahead → stopped ${r.minGap.toFixed(3)} m from it, penetration ${r.maxPen.toFixed(3)} m${ok ? "" : ` [${r.info}]`}`);
          if (nb === 1 && ang === 0) { await page.keyboard.down(r.key); await shot("building"); await page.keyboard.up(r.key); }
        }
      }
      await page.evaluate(() => window.__tourQA.fixHeading(null)); // the group check walks the real way again
      check(nb >= 3, `walked into ${nb} building walls`);
      for (const k of ["tree", "lamp", "bench"]) check(done.has(k), `probed at least one ${k}`);

      // ── 3. the group ──
      console.log("── group: walk backwards into the tour group ──");
      const g = await page.evaluate(() => { const Q = window.__tourQA; Q.place(15, -205); return { x: Q.pos.x, z: Q.pos.z }; });
      await sleep(600);
      const ss = await hold("KeyS", 12000, 99999);
      const mg = Math.min(...ss.map((q) => q.gd)), mv = Math.hypot(ss.at(-1).x - g.x, ss.at(-1).z - g.z);
      check(mg >= 0.62 - 0.12, `group: closest guest ${mg.toFixed(2)} m (bodies touch at 0.62 m; soft push allows ≤ 0.12 m)`);
      check(mv > 1, `group: the guide is eased aside and keeps moving (${mv.toFixed(1)} m, no sticking)`);
      await page.evaluate(() => window.__tourQA.place(15, -205)); await sleep(600);
      await page.keyboard.down("KeyS"); await sleep(2500); await shot("group"); await page.keyboard.up("KeyS");
    } else console.log("(no window.__tourQA in this build: probes skipped)");
    check(errors.length === 0, `no page errors${errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""}`);
  } catch (e) { if (e !== null) check(false, `harness: ${String(e.message).slice(0, 300)}`); }
  await b.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : "\nall passed");
  process.exit(fails.length ? 1 : 0);
})();

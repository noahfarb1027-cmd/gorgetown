#!/usr/bin/env node
/**
 * TCAT Catch: lawns are runnable, only visible things block, and the bridge can't be left.
 *
 * 1. GRID — drives the player across the TCAT stage (the College Ave play box) in a grid of straight lines, both
 *    ways, with the game's own movement + collision (window.__tcatQA.move, the function update() calls each frame),
 *    in frame-sized steps. Every time the player is stopped, the blocker must be something you can SEE:
 *      building / tree / rail / bus → a horizontal ray from the player's body (knee, waist, head height) hits a
 *        visible mesh other than the ground within reach of the body;
 *      cliff → a ray down just ahead lands on visible ground ≥ 0.7 m above or below the feet (the gorge, a wall).
 *    Any stop without a visible cause is an invisible wall → FAIL. Also reports how much of the line length was run.
 * 2. RAILS — on every railed deck in the stage (the College Ave stone-arch bridge over Cascadilla Gorge), at three
 *    places along it and on both sides: walk (1.6 m/s), jog (5.7) and sprint (8.4, the coffee speed) straight into
 *    the parapet at 0° and at 35°, with Space held the whole time (real key), in real time through the live game loop.
 *    Asserts the player never gets past the parapet's inner face nor below the deck, and does reach the parapet.
 *
 * 3. EDGES — sprints off the sides of the deck where the parapets end (span ends, approaches, just past them): the
 *    player must never get down into the gorge (more than 6 m below the deck; the bed is 15–30 m down).
 *
 * Usage: node scripts/qa/tcat_grass.cjs [base=http://localhost:4900] [--shots=docs/screens] [--step=8]
 *   base must serve the QA build (client/vite.qa.config.ts → dev/activity.html). Exit 0 only if everything passed.
 */
const { chromium } = require("playwright");
const path = require("path");

const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4900").replace(/\/$/, "");
const SHOTS = opt("shots", null), GRID = +opt("step", 8), DUMP = opt("dump", null); // --dump=file.json: every stop
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BOX = { x0: -136, x1: -66, z0: 186, z1: 612 }; // tcat_catch.ts BOX: the play area around College Ave

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let ok = true;
  const fail = (m) => { ok = false; console.log("FAIL  " + m); };
  try {
    await page.goto(`${base}/dev/activity.html?key=tcat_catch&q=low`, { timeout: 90000 });
    await page.waitForSelector(".ga-intro", { timeout: 60000 });
    await page.locator('.ga-intro [data-a="play"]').click();
    await page.waitForFunction(() => document.querySelector(".ga")?.dataset.state === "play" && window.__tcatQA, null, { timeout: 90000 });
    // hold the clock and the player still while we drive the movement directly
    await page.evaluate(() => { const Q = window.__tcatQA; Q.knobs.freeze = true; Q.knobs.speed = 0; });
    await sleep(500);

    // ── 1. grid ──
    const lines = [];
    for (let z = BOX.z0 + 4; z <= BOX.z1 - 4; z += GRID) lines.push([BOX.x0, z, BOX.x1, z], [BOX.x1, z, BOX.x0, z]);
    for (let x = BOX.x0 + 2; x <= BOX.x1 - 2; x += GRID) lines.push([x, BOX.z0, x, BOX.z1], [x, BOX.z1, x, BOX.z0]);
    if (opt("line", null)) { const [a, b, c, d] = opt("line").split(",").map(Number); lines.length = 0; lines.push([a, b, c, d]); } // --line=x0,z0,x1,z1 (debug)
    const tot = { len: 0, run: 0, stops: 0, bad: 0, kinds: {} };
    const bad = [], all = [];
    for (const L of lines) {
      const r = await page.evaluate((L) => {
        const Q = window.__tcatQA, pl = Q.pl, STEP = 0.1; // ~ one 60 fps frame at the 5.7 m/s jog
        const [x0, z0, x1, z1] = L, len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len;
        const out = { len, run: 0, stops: [] };
        const at = (s) => [x0 + ux * s, z0 + uz * s];
        // a free spot to (re)start from: nothing solid pushes us, and not in the gorge below the street level
        const free = (s) => { const [x, z] = at(s); pl.x = x; pl.z = z; pl.y = Q.floor(x, z, 99); const k = Q.move(0, 0); return !k && Math.hypot(pl.x - x, pl.z - z) < 1e-4; };
        let s = 0;
        while (s < len && !free(s)) s += 0.25;
        while (s < len - STEP) {
          const bx = pl.x, bz = pl.z;
          const kind = Q.move(ux * STEP, uz * STEP);
          const prog = (pl.x - bx) * ux + (pl.z - bz) * uz;
          const off = Math.abs(-(pl.x - x0) * uz + (pl.z - z0) * ux);
          if (prog > STEP * 0.5 && off < 0.6) { s += prog; out.run += prog; continue; }
          // stopped (or deflected off the line): what by, and can you see it?
          const ev = { x: +pl.x.toFixed(2), z: +pl.z.toFixed(2), y: +pl.y.toFixed(2), kind: kind ?? "none", seen: null };
          if (kind === "cliff") {
            // the drawn ground just ahead (or just aside, when sliding along a rim) falls / rises steeper than ~40°
            // (0.8; the game's limit is ~50°, minus slack for the drawn 4 m terrain triangles vs the height field)
            outer: for (const a of [0, 0.6, -0.6, 1.2, -1.2]) for (const k of [0.3, 0.6, 0.9, 1.2, 1.6]) {
              const c = Math.cos(a), sn = Math.sin(a), ax = pl.x + (ux * c - uz * sn) * k, az = pl.z + (ux * sn + uz * c) * k;
              const h = Q.raycast([ax, pl.y + 40, az], [0, -1, 0], 120, ["stage-crowns", "stage-trunks"]); // the ground itself
              if (h && Math.abs(h.y - pl.y) / k >= 0.8) { ev.seen = `${h.name} ${(h.y - pl.y).toFixed(1)} m in ${k} m`; break outer; }
            }
          } else if (kind === "gorge") {
            // the gorge guard (no step down Cascadilla Gorge's wall): the drawn ground around visibly falls away
            // steeply — ≥ 1.5 m below the feet within 3 m in some direction (the game's own test, less slack for the drawn 4 m terrain triangles)
            outer: for (let a = 0; a < 8; a++) for (const k of [3]) {
              const ax = pl.x + Math.cos((a * Math.PI) / 4) * k, az = pl.z + Math.sin((a * Math.PI) / 4) * k;
              const h = Q.raycast([ax, pl.y + 40, az], [0, -1, 0], 120, ["stage-crowns", "stage-trunks"]);
              if (h && pl.y - h.y >= 1.35) { ev.seen = `gorge wall ${h.name} ${(h.y - pl.y).toFixed(1)} m in ${k} m`; break outer; }
            }
          } else if (kind) {
            outer: for (const hgt of [0.25, 0.9, 1.5, 1.75]) for (const a of [0, 0.5, -0.5, 1.0, -1.0, 1.4, -1.4]) {
              const c = Math.cos(a), sn = Math.sin(a), dx = ux * c - uz * sn, dz = ux * sn + uz * c;
              const h = Q.raycast([pl.x, pl.y + hgt, pl.z], [dx, 0, dz], Q.RAD + 0.35);
              if (h && h.name !== "stage-ground") { ev.seen = `${h.name} @${h.d.toFixed(2)} m`; break outer; }
            }
          }
          if (!ev.seen) ev.probe = Q.raycast([pl.x, pl.y + 0.9, pl.z], [ux, 0, uz], 3);
          out.stops.push(ev);
          // hop past it along the line to the next free spot
          s += 0.25; while (s < len && !free(s)) s += 0.25;
        }
        return out;
      }, L);
      tot.len += r.len; tot.run += r.run; tot.stops += r.stops.length;
      all.push(...r.stops.map((e) => ({ line: L, ...e })));
      for (const e of r.stops) { tot.kinds[e.kind] = (tot.kinds[e.kind] ?? 0) + 1; if (!e.seen) { tot.bad++; bad.push({ line: L, ...e }); } }
    }
    console.log(`grid: ${lines.length} lines every ${GRID} m, ${(tot.len / 1000).toFixed(1)} km, ran ${(tot.run / 1000).toFixed(1)} km (${((100 * tot.run) / tot.len).toFixed(1)}%), ${tot.stops} stops: ${JSON.stringify(tot.kinds)}`);
    if (DUMP) require("fs").writeFileSync(DUMP, JSON.stringify(all));
    if (tot.bad) { fail(`grid: ${tot.bad} stops with no visible obstacle (invisible walls)`); for (const b of bad.slice(0, 15)) console.log("   ", JSON.stringify(b)); }
    else console.log("PASS  grid: every stop is at a visible obstacle (mesh in reach) or a visible drop");

    // ── 2. rails ──
    const decks = args.includes("--grid-only") ? [] : await page.evaluate((B) => window.__tcatQA.stage.bridges.filter((b) => b.rails.length && b.cx > B.x0 - 20 && b.cx < B.x1 + 20 && b.cz > B.z0 && b.cz < B.z1)
      .map((b) => ({ cx: b.cx, cz: b.cz, ux: b.ux, uz: b.uz, u0: b.u0, u1: b.u1, hw: b.hw, deck: b.deck, rails: b.rails.length })), BOX);
    if (!decks.length && !args.includes("--grid-only")) fail("rails: no railed bridge deck found in the TCAT stage");
    const SPEEDS = { walk: 1.6, jog: 5.7, sprint: 8.4 };
    // cars stop for you in the road and pedestrians bump you (both visible, both solid): keep them out of the way here
    await page.evaluate(() => { window.__tcatQA.knobs.noTraffic = true; });
    let runs = 0, breaches = 0, reached = 0;
    for (const [bi, D] of decks.entries()) {
      console.log(`bridge ${bi}: centre (${D.cx.toFixed(1)}, ${D.cz.toFixed(1)}), deck ${D.deck}, ${(D.u1 - D.u0).toFixed(1)} m incl. approaches, half-width ${D.hw.toFixed(2)} m, ${D.rails} parapet boxes`);
      const span = (D.u1 - D.u0);
      for (const u of [(D.u0 + D.u1) / 2 - span * 0.3, (D.u0 + D.u1) / 2, (D.u0 + D.u1) / 2 + span * 0.3]) for (const sd of [-1, 1]) for (const deg of [0, 35]) for (const [sp, v] of Object.entries(SPEEDS)) {
        runs++;
        await page.evaluate(({ D, u, sd, deg, v }) => {
          const Q = window.__tcatQA, pl = Q.pl, a = (deg * Math.PI) / 180;
          const vx = -D.uz, vz = D.ux; // across the deck
          pl.x = D.cx + D.ux * u; pl.z = D.cz + D.uz * u; pl.y = Q.floor(pl.x, pl.z, 99);
          const dx = Math.cos(a) * sd * vx + Math.sin(a) * D.ux, dz = Math.cos(a) * sd * vz + Math.sin(a) * D.uz;
          pl.yaw = Math.atan2(dz, dx); pl.speed = v; pl.stun = 0; pl.boost = 0; Q.knobs.speed = v;
        }, { D, u, sd, deg, v });
        await page.keyboard.down("Space");
        // run until the player has been stopped for a while (pressed against the parapet) or 20 s
        const t0 = Date.now(); let worst = -1e9, low = 1e9, still = 0, last = null, blk = new Set();
        while (Date.now() - t0 < 25000 && still < 30) { // (30 samples ≈ 2 s: a software-GL frame hitch is not a stop)
          const s = await page.evaluate((D) => { const Q = window.__tcatQA, pl = Q.pl, rx = pl.x - D.cx, rz = pl.z - D.cz, u = rx * D.ux + rz * D.uz, vv = -rx * D.uz + rz * D.ux;
            const b = Q.stage.bridges.find((b) => Math.abs(b.cx - D.cx) < 1e-6 && Math.abs(b.cz - D.cz) < 1e-6); return { x: pl.x, z: pl.z, y: pl.y, u, v: vv, dy: pl.y - b.yAt(u), blk: window.__act?.blk, done: pl.done }; }, D);
          if (s.done) { fail("rails: the run ended during the test"); break; }
          // on the deck or its approaches (past an end you are on the street / lawn: walking off the END is fine)
          if (s.u >= D.u0 && s.u <= D.u1) { worst = Math.max(worst, Math.abs(s.v)); low = Math.min(low, s.dy); }
          if (last && s.y < last.y - 1.2) { low = Math.min(low, -99); } // a fall anywhere (e.g. past an end) also counts
          if (s.blk) blk.add(s.blk);
          still = last && Math.hypot(s.x - last.x, s.z - last.z) < 0.02 ? still + 1 : 0; last = s;
          await sleep(60);
        }
        await page.keyboard.up("Space");
        await page.evaluate(() => { window.__tcatQA.knobs.speed = 0; });
        const breach = worst > D.hw + 1e-3 || low < -0.3, touch = worst > D.hw - 0.32 - 0.15;
        if (breach) { breaches++; fail(`rails: bridge ${bi} u=${u.toFixed(1)} side ${sd > 0 ? "+" : "-"} ${deg}° ${sp}: |v| max ${worst.toFixed(2)} (inner face ${D.hw.toFixed(2)}), lowest ${low.toFixed(2)} m vs deck`); }
        if (touch) reached++; else console.log(`  note: ${sp} ${deg}° side ${sd} at u=${u.toFixed(1)} did not reach the parapet (|v| max ${worst.toFixed(2)}; blocked by ${[...blk].join(",") || "-"})`);
        if (SHOTS && bi === 0 && sd > 0 && deg === 35 && sp === "sprint" && Math.abs(u - (D.u0 + D.u1) / 2) < 1e-6) await page.screenshot({ path: path.join(SHOTS, "tcat-after-rail.png") });
      }
    }
    if (decks.length && !breaches) console.log(`PASS  rails: ${runs} runs (walk / jog / sprint × 0° / 35° × both sides × 3 places, Space held): no breach, ${reached}/${runs} pressed against the parapet`);
    if (runs && reached < runs) fail(`rails: only ${reached}/${runs} runs reached the parapet`);
    // ── 3. edges — off the side of the deck where the parapets end: from the span ends, the approaches and just past
    //    them, both sides, sprint (Space held) straight out and at 35° / 60° toward each end. The player must stay on
    //    the route: never more than 6 m below the deck (its gentle upper banks are fine; the bed is 15–30 m down), i.e. never down into Cascadilla Gorge. ──
    if (decks.length) {
      let eruns = 0, ebad = 0;
      for (const [bi, D] of decks.entries()) {
        const us = [D.u0 - 3, D.u0, D.u0 + 2, D.u0 + 6, D.u1 - 6, D.u1 - 2, D.u1, D.u1 + 3];
        for (const u of us) for (const sd of [-1, 1]) for (const deg of [0, 35, 60, -35, -60]) {
          eruns++;
          await page.evaluate(({ D, u, sd, deg }) => {
            const Q = window.__tcatQA, pl = Q.pl, a = (deg * Math.PI) / 180, vx = -D.uz, vz = D.ux;
            pl.x = D.cx + D.ux * u; pl.z = D.cz + D.uz * u; pl.y = Q.floor(pl.x, pl.z, 99);
            const dx = Math.cos(a) * sd * vx + Math.sin(a) * D.ux, dz = Math.cos(a) * sd * vz + Math.sin(a) * D.uz;
            pl.yaw = Math.atan2(dz, dx); pl.speed = 8.4; pl.stun = 0; pl.boost = 0; Q.knobs.speed = 8.4;
          }, { D, u, sd, deg });
          await page.keyboard.down("Space");
          const t0 = Date.now(); let low = 1e9, y0 = null;
          while (Date.now() - t0 < 6000) { // ~ 12 software-GL frames of sprint, plus a fast-forward below
            const s = await page.evaluate(() => { const pl = window.__tcatQA.pl; return { y: pl.y, done: pl.done }; });
            if (y0 === null) y0 = s.y; low = Math.min(low, s.y); if (s.done) break; await sleep(100);
          }
          await page.keyboard.up("Space");
          // fast-forward the same heading through the game's own movement (≤ 60 m in frame-sized steps, inside the play box)
          const ff = await page.evaluate((B) => { const Q = window.__tcatQA, pl = Q.pl; Q.knobs.speed = 0; let low = pl.y;
            for (let i = 0; i < 600 && pl.x > B.x0 && pl.x < B.x1 && pl.z > B.z0 && pl.z < B.z1; i++) { const py = pl.y, px = pl.x, pz = pl.z; Q.move(Math.cos(pl.yaw) * 0.1, Math.sin(pl.yaw) * 0.1); if (pl.y < py - 1.2) { pl.x = px; pl.z = pz; pl.y = py; } low = Math.min(low, pl.y); }
            return { low, x: pl.x, z: pl.z }; }, BOX); // (within the play box: past it is not the route)
          low = Math.min(low, ff.low);
          if (low < Math.min(D.deck, y0) - 6) { ebad++; fail(`edges: bridge ${bi} u=${u.toFixed(1)} side ${sd > 0 ? "+" : "-"} ${deg}°: got down to ${low.toFixed(1)} m (deck ${D.deck}) at (${ff.x.toFixed(1)}, ${ff.z.toFixed(1)})`); }
        }
      }
      if (!ebad) console.log(`PASS  edges: ${eruns} sprints off the deck ends / approaches (both sides × 5 headings, Space held): never down into the gorge`);
    }
    if (errors.length) fail("page errors: " + errors.slice(0, 3).join(" | "));
  } catch (e) { fail("exception: " + (e.message || e)); }
  await browser.close();
  console.log(ok ? "ALL PASS" : "FAILED");
  process.exit(ok ? 0 : 1);
})();

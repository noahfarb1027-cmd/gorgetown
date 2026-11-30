#!/usr/bin/env node
/**
 * Bridges QA ("bridges don't always connect and you can fall in them"; client/src/world/bridges.ts):
 * for EVERY bridge record (kind "bridge" in buildings2.json, 21 of them) in the real game:
 *   static    the bridge floor the player physics uses (Bridges.deckAt over the terrain, as World.floorAt combines
 *             them) followed along the centre line from before one end to beyond the other: largest step up / down
 *             (and where, u along the footprint axis), the gap between the deck and the terrain just past each
 *             footprint end ("end gaps": what the old flat deck left), how each end now meets the world ("ends", see
 *             statics()), and whether World.floorAt covers the drawn deck across its width (just inside the rails)
 *   walk      the player (Player.tick at a fixed 60 Hz, simulated W key, camera yaw steered along the centre line)
 *             walks from ~4 m before one end's landing to beyond the other end, both directions; then sprints
 *             (Shift double-tap latch) and rides the bike (__gt.bikes: getOn, joystick autopilot) the same way.
 *             Fails when the player ever drops > 0.5 m below the deck path over the span, falls (ungrounded drop
 *             > 0.5 m) anywhere, ends up in the gorge (> 2 m below both landings), or does not reach the far side.
 *   rails     from points along the span and along each approach standing ≥ 0.6 m proud of the ground the player
 *             sprints / rides sideways into each railing (straight and at 35°): fails if it crosses the rail line
 *             where the ground beyond is ≥ 0.5 m down, or drops > 0.5 m below the deck it stood on.
 *   network   for 4408 / 4409 / 4413 / 4401 (--network=fac,…): from the deck out along every surveyed way
 *             (ground/roads.json) passing within 6 m of each end, 15 m away from the bridge — on foot always; by bike
 *             where the way's surveyed profile is rideable (else the bike must stop with "Stairs ahead" / "Too high",
 *             not fall).
 * Prints a per-bridge table; --json=FILE writes the rows. --shots=fac,fac saves docs/screens/bridge-<fac>-<tag>.png
 * (a canvas render of each listed bridge's worst end, --tag=before|after).
 *
 * Build + serve first (a frozen QA build):
 *   (cd client && npx vite build --mode qa --outDir /var/tmp/bridge-dist) && (cd /var/tmp/bridge-dist && python3 -m http.server 4730)
 * Usage: node scripts/qa/bridges.cjs [base=http://localhost:4730] [--only=4411,4409] [--no-bike] [--shots=4411] [--tag=after]
 *        [--network=4408,4409] [--trace]   (--trace: where a network route stopped, and the bike's last positions)
 */
let chromium; try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const flag = (n) => args.includes(`--${n}`);
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4730").replace(/\/$/, "");
const ONLY = opt("only", "") ? opt("only", "").split(",") : null;
const SHOTS = opt("shots", "") ? opt("shots", "").split(",") : [];
const TAG = opt("tag", "after");
const OUT = path.join(__dirname, "..", "..", "docs", "screens");

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  let failed = 0;
  try {
    const p = await b.newPage({ viewport: { width: 960, height: 540 } });
    const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
    const S = (f, a) => p.evaluate(f, a);
    await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&story=0", { timeout: 120000 });
    await S(() => { localStorage.setItem("gt_look_set", "1"); });
    // the landing card: "Are you at Cornell?" → No = the open world, one tap (a reload / a returning player goes straight in)
    await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
    if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
    const loaded = await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.world && window.__gt.world.bridges, null, { timeout: 240000 }).then(() => true).catch(() => false);
    if (!loaded) throw new Error("world did not load");
    await p.waitForTimeout(3000);
    if (await p.locator(".gt-creator-card").waitFor({ timeout: 8000 }).then(() => true).catch(() => false)) await p.locator('.gt-creator-card [data-a="done"]').click();
    await p.waitForTimeout(1000);
    if (flag("trace")) await S(() => { window.__brTrace = true; });

    // ── the in-page driver ──
    await S(() => {
      const g = window.__gt, W = g.world, T = W.terrain, pl = g.player, I = pl.input;
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      // bridges from the records (independent of how bridges.ts draws them)
      const list = [];
      for (const bd of W.buildings.list) {
        const r = bd.rec; if (r.kind !== "bridge" || r.deck === undefined || r.ring.length < 3) continue;
        const ring = r.ring; let cx = 0, cz = 0; for (const [x, z] of ring) { cx += x; cz += z; } cx /= ring.length; cz /= ring.length;
        let sxx = 0, szz = 0, sxz = 0; for (const [x, z] of ring) { const dx = x - cx, dz = z - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
        const a = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
        let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
        for (const [x, z] of ring) { const u = (x - cx) * ux + (z - cz) * uz, v = (x - cx) * vx + (z - cz) * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
        const D = (W.bridges.decks || []).find((d) => d.fac === (r.fac ?? "") && Math.hypot(d.x - (cx + ux * mu + vx * mv), d.z - (cz + uz * mu + vz * mv)) < 2);
        list.push({ fac: r.fac ?? r.id, name: (r.name ?? "").replace(/^Bridge /, ""), X: cx + ux * mu + vx * mv, Z: cz + uz * mu + vz * mv, ux, uz, vx, vz, hx: (u1 - u0) / 2, hz: (v1 - v0) / 2, deck: D ? D.y : r.deck, D });
      }
      const P = (B, u, v) => [B.X + B.ux * u + B.vx * v, B.Z + B.uz * u + B.vz * v];
      /** Where the walk starts / ends beyond end s: past the first point a 1:6.7 line down from the deck meets the terrain. */
      const reachOf = (B, s) => {
        for (let t = 0; t <= 30; t += 0.5) { const [x, z] = P(B, s * (B.hx + t), 0); if (T.heightAt(x, z) >= B.deck - 0.15 * t - 0.1) return { E: Math.max(6, t + 4), land: Math.max(1, t + 0.5) }; }
        return { E: 30, land: 26 };
      };
      const isBuilding = (x, z, y) => W.buildings.around(x, z).some((q) => q.solid && q.rec.kind !== "bridge" && q.rec.top > y + 2 && (() => { let c = false; const R = q.rec.ring; for (let i = 0, j = R.length - 1; i < R.length; j = i++) if ((R[i][1] > z) !== (R[j][1] > z) && x < (R[j][0] - R[i][0]) * (z - R[i][1]) / (R[j][1] - R[i][1]) + R[i][0]) c = !c; return c; })());
      const prep = async (B) => { for (const u of [-B.hx - 10, 0, B.hx + 10]) { const [x, z] = P(B, u, 0); await W.qa.ensureNear(x, z); } };

      /** Static: follow the floor along the centre line; deck coverage across the width; end gaps. */
      const statics = (B) => {
        const RE = [reachOf(B, -1), reachOf(B, 1)], E = RE.map((r) => r.E);
        const out = { up: 0, down: 0, cover: 1, gaps: [], ends: [] };
        // the bridge's own floor and the terrain (World.floorAt without the buildings' stairs / roofs along the line)
        const bf = (x, z, y) => Math.max(T.heightAt(x, z), W.bridges.deckAt(x, z, y));
        let [x, z] = P(B, -B.hx - E[0], 0), y = bf(x, z, T.heightAt(x, z) + 0.3), n = 0, ok = 0;
        for (let u = -B.hx - E[0] + 0.25; u <= B.hx + E[1]; u += 0.25) {
          [x, z] = P(B, u, 0); const f = bf(x, z, y);
          if (f - y > out.up) { out.up = f - y; out.upAt = u; } if (y - f > out.down) { out.down = y - f; out.downAt = u; }
          y = f;
          // covered: the floor at the deck's edges (just inside the rails) is the deck on the centre line here
          if (Math.abs(u) < B.hx - 0.3) { const dl = deckLine(B, u), ref = Number.isFinite(dl) ? dl : B.deck; for (const v of [-(B.hz - 0.4), B.hz - 0.4]) { const [a, c] = P(B, u, v); n++; if (W.floorAt(a, c, ref + 0.2) >= ref - 0.05) ok++; } }
        }
        out.cover = n ? ok / n : 1;
        for (const s of [-1, 1]) {
          const [a, c] = P(B, s * (B.hx + 0.4), 0);
          out.gaps.push(+(B.deck - T.heightAt(a, c)).toFixed(2));
          const e = B.D && B.D.ends ? B.D.ends[(s + 1) / 2] : null;
          // e.g. "g+9.8m@-15%": lands on the ground 9.8 m past the footprint end, approach falling 15 %; "g-6+3m@+12%":
          // a climb starting 6 m inside the footprint; "b": stops at a building wall; "g": ground already there
          out.ends.push(e ? `${e.kind[0]}${e.inset ? `-${e.inset.toFixed(0)}` : ""}${e.ext ? `+${e.ext.toFixed(1)}m` : ""}${e.slope ? `@${e.slope > 0 ? "+" : ""}${(e.slope * 100).toFixed(0)}%` : ""}` : (isBuilding(a, c, B.deck) ? "bldg" : "—"));
        }
        // start / finish past the approach this build gives the end (if it reports one)
        const ends = B.D && B.D.ends;
        out.E = E.map((e, k) => (ends && ends[k] && ends[k].land !== undefined ? Math.max(6, ends[k].land + 2.5, ends[k].ext + 0.5) : e)); out.land = RE.map((r) => r.land);
        // the structure reaches this far past each footprint end (falls that start further out are the terrain's)
        out.reach = [0, 1].map((k) => (ends && ends[k] ? ends[k].ext + 0.5 : RE[k].land));
        out.bldg = [-1, 1].map((s) => { const [a, c] = P(B, s * (B.hx + 0.6), 0); return isBuilding(a, c, B.deck); });
        return out;
      };

      const clearKeys = () => { I.keys.clear(); I.joy.set(0, 0); I.sprintLatch = false; };
      const startAt = (x, z) => {
        if (g.bikes && g.bikes.riding) g.bikes.dropNow();
        pl.vel.set(0, 0, 0); pl.pos.set(x, W.floorAt(x, z, T.heightAt(x, z) + 0.6), z); pl.grounded = true; W.resetSweep();
      };
      /** One crossing from end s0 to the other: mode walk | sprint | bike. */
      const cross = (B, st, s0, mode) => {
        // an end that runs into a building (skybridge) starts / finishes on the deck by its wall
        const E = st.E, endU = (s) => s * (st.bldg[(s + 1) / 2] ? B.hx - 1 : B.hx + E[(s + 1) / 2]);
        const uA = endU(s0), uB = endU(-s0), dir = -s0;
        const [sx, sz] = P(B, uA, 0); startAt(sx, sz); clearKeys();
        if (st.bldg[(s0 + 1) / 2]) { pl.pos.y = W.floorAt(sx, sz, B.deck + 0.3); W.resetSweep(); }
        const res = { reached: false, minRel: 1e9, fall: 0, gorge: false, pop: 0, maxV: 0, stuck: false, y0: pl.pos.y, why: "" };
        const groundA = T.heightAt(sx, sz), [fx, fz] = P(B, uB, 0), groundB = T.heightAt(fx, fz);
        if (mode === "bike") {
          const bk = g.bikes; if (!bk || !bk.own) { res.why = "no bike"; return res; }
          const yaw = Math.atan2(-B.ux * dir, -B.uz * dir);
          // the bike parked on the centre line 1.2 m on (the player walks up to it and gets on)
          const bx = sx + B.ux * dir * 1.2, bz = sz + B.uz * dir * 1.2;
          bk.place(bk.own, bx, W.floorAt(bx, bz, pl.pos.y + 0.5), bz, yaw, 0);
          bk.getOn(bk.own);
          for (let i = 0; i < 60 * 4 && bk.mode !== "ride"; i++) { pl.tick(1 / 60); bk.update(1 / 60); }
          if (bk.mode !== "ride") { res.why = "could not mount (" + bk.mode + ")"; return res; }
          bk.ride.yaw = yaw;
        }
        if (mode === "sprint") { pl.stamina = 1; I.keys.add("ShiftLeft"); I.sprintLatch = true; }
        const total = Math.abs(uB - uA), speed = mode === "walk" ? 1.7 : mode === "sprint" ? 6 : 6;
        const n = Math.ceil((total / speed + 6) * 60);
        let fallY = null, fallOn = false, prevY = pl.pos.y, prevFloor = pl.pos.y, prevTerr = T.heightAt(pl.pos.x, pl.pos.z), still = 0, lastU = uA;
        if (window.__brTrace) res.trace = [];
        for (let i = 0; i < n; i++) {
          const rx = pl.pos.x - B.X, rz = pl.pos.z - B.Z, u = rx * B.ux + rz * B.uz, v = rx * B.vx + rz * B.vz;
          // across: past where the far end meets the ground (on the deck by the wall for a skybridge)
          // (or ≥ 1 m past the far footprint end standing on the terrain itself: off the structure, onto the ground)
          if (!res.reached && (u - (st.bldg[(1 - s0) / 2] ? uB : -s0 * (B.hx + st.land[(1 - s0) / 2]))) * dir >= 0) res.reached = true;
          if (!res.reached && !st.bldg[(1 - s0) / 2] && (u + s0 * (B.hx + 1)) * dir >= 0 && Math.abs(pl.pos.y - T.heightAt(pl.pos.x, pl.pos.z)) < 0.08) res.reached = true;
          if ((u - uB) * dir >= 0) break;
          const [tx, tz] = P(B, u + dir * 4, 0), dx = tx - pl.pos.x, dz = tz - pl.pos.z, want = Math.atan2(-dx, -dz);
          if (mode === "bike") {
            const err = wrap(want - g.bikes.ride.yaw); I.joy.set(Math.max(-1, Math.min(1, -err * 2.2)), 1);
            pl.tick(1 / 60); g.bikes.update(1 / 60);
          } else { I.yaw = want; I.keys.add("KeyW"); if (mode === "sprint") pl.stamina = 1; pl.tick(1 / 60); }
          const y = pl.pos.y, grounded = mode === "bike" ? g.bikes.ride.h <= 0 : pl.grounded;
          if (res.trace && i % 6 === 0) res.trace.push([+u.toFixed(2), +v.toFixed(2), +y.toFixed(2), +W.floorAt(pl.pos.x, pl.pos.z, y).toFixed(2), mode === "bike" ? +g.bikes.ride.v.toFixed(1) : +Math.hypot(pl.vel.x, pl.vel.z).toFixed(1), mode === "bike" ? g.bikes.blocked : ""]);
          res.maxV = Math.max(res.maxV, Math.abs(v));
          // below the deck path: the bridge's own floor on the centre line here (a deck that rises bank to bank is
          // not flat), else the footprint's deck height (a pre-fix build)
          if (Math.abs(u) <= B.hx - 0.5 && Math.abs(v) <= B.hz) { const dl = deckLine(B, u); res.minRel = Math.min(res.minRel, y - (Number.isFinite(dl) ? Math.min(dl, B.deck + 2) : B.deck)); }
          // falls that start on the bridge or its approaches (not off a bank further out)
          if (!grounded) {
            // (on the deck's footprint, or on an approach: standing above the bare terrain — not off a bank past it)
            if (fallY === null) { fallY = prevY; fallOn = Math.abs(u) <= B.hx || (Math.abs(u) <= B.hx + st.reach[u < 0 ? 0 : 1] + 0.5 && prevFloor > prevTerr + 0.05); }
            if (fallOn && fallY - y > res.fall) { res.fall = fallY - y; res.fallAt = `u=${u.toFixed(1)} v=${v.toFixed(1)}`; }
          } else fallY = null;
          if (y - prevY > 0.45 && grounded) res.pop = Math.max(res.pop, y - prevY);
          if (y < Math.min(groundA, groundB, B.deck) - 2) res.gorge = true;
          prevY = y; prevFloor = W.floorAt(pl.pos.x, pl.pos.z, y + 0.05); prevTerr = T.heightAt(pl.pos.x, pl.pos.z);
          if (Math.abs(u - lastU) < 0.002) {
            // a bike stopped by the terrain itself ("Too high to ride up" with the ground under the wheels and ahead
            // both bare terrain: a bank steeper than a bike rides, not the bridge) past the far end has made it across
            if (mode === "bike") {
              const fx = -Math.sin(g.bikes.ride.yaw), fz = -Math.cos(g.bikes.ride.yaw), ax = pl.pos.x + fx * 0.9, az = pl.pos.z + fz * 0.9;
              // the floor ahead is bare terrain and the terrain itself climbs > 0.18 m over the bike's look-ahead
              // (a seam — an approach ending below the ground — would show as a step with level terrain: not this)
              const bare = Math.abs(W.floorAt(ax, az, y + 0.6) - T.heightAt(ax, az)) < 0.03 && Math.abs(y - T.heightAt(pl.pos.x, pl.pos.z)) < 0.05 && T.heightAt(ax, az) - T.heightAt(pl.pos.x, pl.pos.z) > 0.18;
              res.bank = bare;
              if (bare && (u + s0 * (B.hx + 0.5)) * dir >= 0 && !st.bldg[(1 - s0) / 2]) res.reached = true;
              // a bank on the way in, before the near end (the axis runs into it; the way on is the path along it):
              // the bike never reached the bridge — the terrain's, reported as such
              if (bare && (u - s0 * (B.hx + 0.5)) * dir <= 0) { res.reached = true; res.startBank = true; }
              // real outdoor steps past the far end (the path network climbs a bank by a flight of steps): get off
              // (or before the near end: the axis runs up those steps, the bike's way on is the path along the bank)
              if (g.bikes.blocked === "Stairs ahead" && Math.abs(u) > B.hx - 0.5) { res.reached = true; res.stairs = true; }
            }
            // a skybridge's far end: stopped by the building's wall (its footprint reaches over the deck's end)
            if (still === 0 && st.bldg[(1 - s0) / 2] && (u + s0 * (B.hx - 6)) * dir >= 0) {
              for (const d of [0.8, 1.6, 2.4, 3.2]) { const [ax, az] = P(B, u + dir * d, v); if (isBuilding(ax, az, B.deck)) res.reached = true; }
            }
            if (++still > 90) { res.stuck = true; res.why = `stuck at u=${u.toFixed(1)} v=${v.toFixed(1)} y=${y.toFixed(1)}${mode === "bike" ? ` (${g.bikes.blocked || "?"}${res.bank ? ", bare terrain bank" : ""})` : ""}`; break; } } else still = 0;
          lastU = u;
        }
        if (res.reached) res.why = ""; // stopped after the landing (a tree, a wall): it got across
        if (!res.reached && !res.why) { const rx = pl.pos.x - B.X, rz = pl.pos.z - B.Z; res.why = `ended at u=${(rx * B.ux + rz * B.uz).toFixed(1)} y=${pl.pos.y.toFixed(1)}`; }
        if (mode === "bike" && g.bikes.riding) g.bikes.dropNow();
        clearKeys();
        return res;
      };
      /** Sideways into each rail from the deck at points along the span (sprint, then bike), straight and at 35°. */
      /** Top of the bridge's own floor on the centre line at u (the deck, or an approach), or -Infinity. */
      const deckLine = (B, u) => { const [x, z] = P(B, u, 0); return W.bridges.deckAt(x, z, 1e4); };
      /** Sideways into each rail (sprint, then bike), straight and at 35°, from points along the span and along
       *  each approach that stands ≥ 0.6 m proud of the ground beside it (a railed approach). */
      const rails = (B, bike) => {
        const out = { bots: 0, crossed: 0, dropped: 0, why: "" };
        const pts = [];
        for (let q = 1; q < 6; q++) pts.push({ u: -B.hx + (2 * B.hx * q) / 6, lo: -B.hx + 0.5, hi: B.hx - 0.5 });
        const ends = B.D && B.D.ends;
        if (ends) for (const [k, e] of ends.entries()) {
          const s = k ? 1 : -1;
          if (!(e.ext >= 3)) continue;
          for (const f of [0.3, 0.6]) {
            const u = s * (B.hx + e.ext * f), [a, c] = P(B, u, B.hz - 0.3), [a2, c2] = P(B, u, -(B.hz - 0.3)), y = deckLine(B, u);
            if (y - Math.max(T.heightAt(a, c), T.heightAt(a2, c2)) < 0.6) continue;
            pts.push({ u, lo: Math.min(s * (B.hx + 0.5), s * (B.hx + e.ext - 0.5)), hi: Math.max(s * (B.hx + 0.5), s * (B.hx + e.ext - 0.5)), approach: true });
          }
        }
        for (const pt of pts) {
          const u = pt.u;
          for (const side of [-1, 1]) for (const ang of [0, 0.6]) for (const mode of bike && g.bikes ? ["sprint", "bike"] : ["sprint"]) {
            const [sx, sz] = P(B, u, 0), y0 = deckLine(B, u);
            if (g.bikes && g.bikes.riding) g.bikes.dropNow();
            pl.vel.set(0, 0, 0); pl.pos.set(sx, W.floorAt(sx, sz, (Number.isFinite(y0) ? y0 : B.deck) + 0.3), sz); pl.grounded = true; W.resetSweep(); clearKeys();
            if (!Number.isFinite(y0) || pl.pos.y < y0 - 0.3) continue; // no deck here (a pre-fix build's gap): the walk rows cover it
            const dxw = B.vx * side * Math.cos(ang) + B.ux * Math.sin(ang), dzw = B.vz * side * Math.cos(ang) + B.uz * Math.sin(ang), want = Math.atan2(-dxw, -dzw);
            out.bots++;
            if (mode === "bike") {
              const bk = g.bikes; if (!bk.own) continue;
              bk.place(bk.own, sx, pl.pos.y, sz, want, 0); bk.getOn(bk.own);
              for (let i = 0; i < 60 * 4 && bk.mode !== "ride"; i++) { pl.tick(1 / 60); bk.update(1 / 60); }
              if (bk.mode !== "ride") { out.bots--; continue; }
              bk.ride.yaw = want; bk.ride.v = 6;
              // re-centre (the mount walk-up may have moved us) and ride at the rail
              pl.pos.set(sx, W.floorAt(sx, sz, y0 + 0.3), sz); W.resetSweep();
            } else { pl.stamina = 1; I.keys.add("ShiftLeft"); I.sprintLatch = true; }
            let minRel = 0, maxV = 0, overGap = false;
            for (let i = 0; i < 90; i++) {
              if (mode === "bike") { I.joy.set(0, 1); pl.tick(1 / 60); g.bikes.update(1 / 60); } else { I.yaw = want; I.keys.add("KeyW"); pl.tick(1 / 60); }
              const rx = pl.pos.x - B.X, rz = pl.pos.z - B.Z, v = rx * B.vx + rz * B.vz, uu = rx * B.ux + rz * B.uz;
              if (uu > pt.lo && uu < pt.hi) {
                const yl = deckLine(B, uu);
                maxV = Math.max(maxV, Math.abs(v));
                if (Math.abs(v) <= B.hz) minRel = Math.min(minRel, pl.pos.y - yl);
                // past the rail line where the ground beyond is ≥ 0.5 m below the deck (not where the terrain has
                // come up over the deck, e.g. the Botanic Gardens underpass: that is walking onto the ground)
                if (Math.abs(v) > B.hz + 0.05 && T.heightAt(pl.pos.x, pl.pos.z) < yl - 0.5) overGap = true;
              }
            }
            if (g.bikes && g.bikes.riding) g.bikes.dropNow();
            clearKeys();
            const where = `${pt.approach ? "approach " : ""}u=${u.toFixed(1)}`;
            if (overGap) { out.crossed++; out.why ||= `${mode} crossed at ${where} side ${side} ang ${ang} (|v| ${maxV.toFixed(2)} > ${B.hz.toFixed(2)})`; }
            if (minRel < -0.5) { out.dropped++; out.why ||= `${mode} dropped ${(-minRel).toFixed(1)} m below the deck at ${where}`; }
          }
        }
        return out;
      };
      /**
       * From the deck out onto the path network at each end: the surveyed ways (ground/roads.json) passing within
       * 6 m of the deck's end, followed 15 m away from the bridge (each direction that leads away). On foot every
       * such route must be reached; by bike those whose surveyed profile is rideable (no steps, nothing steeper
       * than 15 % over 2 m) must, and the others must stop the bike with "Stairs ahead" / "Too high" (not a fall).
       */
      const network = async (B) => {
        const ways = window.__brWays ??= await (await fetch("/campus/ground/roads.json")).json();
        const prof = W.paths ? W.paths.profiles : null, out = [];
        for (const s0 of [-1, 1]) {
          // off the bridge where its approach (if any) lands
          const e0 = B.D && B.D.ends ? B.D.ends[(s0 + 1) / 2] : null, [ex, ez] = P(B, s0 * (B.hx + Math.max(0, e0 && e0.kind === "ground" ? e0.ext - 0.3 : 0)), 0);
          const seen = new Set();
          for (const [wi, w] of ways.entries()) {
            const Q = w.pts; let best = 1e9, bs = 0, acc = 0;
            const cum = [0]; for (let i = 1; i < Q.length; i++) cum.push(cum[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1]));
            for (let i = 0; i + 1 < Q.length; i++) {
              const ax = Q[i][0], az = Q[i][1], dx = Q[i + 1][0] - ax, dz = Q[i + 1][1] - az, L2 = dx * dx + dz * dz || 1;
              const t = Math.max(0, Math.min(1, ((ex - ax) * dx + (ez - az) * dz) / L2)), d = Math.hypot(ax + dx * t - ex, az + dz * t - ez);
              if (d < best) { best = d; bs = cum[i] + t * Math.sqrt(L2); }
            }
            void acc;
            if (best > 6) continue;
            const at = (s) => { s = Math.max(0, Math.min(cum[cum.length - 1], s)); let i = 0; while (i < Q.length - 2 && cum[i + 1] < s) i++; const t = (s - cum[i]) / ((cum[i + 1] - cum[i]) || 1); return [Q[i][0] + (Q[i + 1][0] - Q[i][0]) * t, Q[i][1] + (Q[i + 1][1] - Q[i][1]) * t]; };
            for (const dir of [-1, 1]) {
              const sEnd = bs + dir * 15; if (sEnd < -0.5 || sEnd > cum[cum.length - 1] + 0.5) continue;
              const [tx, tz] = at(sEnd);
              // away from the bridge: the target is off the footprint (+2 m) and further from the centre than the end
              const tu = (tx - B.X) * B.ux + (tz - B.Z) * B.uz, tv = (tx - B.X) * B.vx + (tz - B.Z) * B.vz;
              if ((Math.abs(tu) < B.hx + 2 && Math.abs(tv) < B.hz + 2) || Math.hypot(tx - B.X, tz - B.Z) < B.hx) continue;
              const key = `${Math.round(tx)},${Math.round(tz)}`; if (seen.has(key)) continue; seen.add(key);
              // rideable? (the surveyed profile: steps, or > 1:5 over 2 m anywhere on the route)
              let ride = w.kind !== "steps";
              if (prof && prof[wi]) { const pr = prof[wi], a = Math.floor(Math.min(bs, sEnd) / 2), b = Math.ceil(Math.max(bs, sEnd) / 2); for (let i = Math.max(0, a); i < Math.min(pr.h.length - 1, b); i++) if (Math.abs(pr.h[i + 1] - pr.h[i]) > 0.3) ride = false; }
              const wps = []; for (let s = bs; dir > 0 ? s <= sEnd : s >= sEnd; s += dir * 2) wps.push(at(s)); wps.push([tx, tz]);
              // a route over the foot of a flight of steps is not rideable either
              if (W.paths && wps.some(([x, z]) => W.paths.stepAt(x, z))) ride = false;
              const row = { end: s0, way: w.name ?? "(" + w.kind + ")", kind: w.kind, rideable: ride };
              for (const mode of ["walk", "bike"]) {
                const [sx, sz] = P(B, s0 * (B.hx - 2), 0); startAt(sx, sz); clearKeys();
                pl.pos.y = W.floorAt(sx, sz, deckLine(B, s0 * (B.hx - 2)) + 0.3); W.resetSweep();
                const path = [[ex, ez], ...wps];
                if (mode === "bike") {
                  const bk = g.bikes; if (!bk || !bk.own) { row.bike = "no bike"; continue; }
                  const yaw = Math.atan2(-(ex - sx), -(ez - sz)), bx = sx - (ex - sx) / 2 * 0.6, bz = sz - (ez - sz) / 2 * 0.6;
                  bk.place(bk.own, sx, pl.pos.y, sz, yaw, 0); bk.getOn(bk.own);
                  for (let i = 0; i < 240 && bk.mode !== "ride"; i++) { pl.tick(1 / 60); bk.update(1 / 60); }
                  if (bk.mode !== "ride") { row.bike = "mount " + bk.mode; continue; } bk.ride.yaw = yaw; void bx; void bz;
                }
                let k = 0, fall = 0, fallY = null, prevY = pl.pos.y, blocked = "", stuck = 0, lx = pl.pos.x, lz = pl.pos.z;
                for (let i = 0; i < 60 * 40 && k < path.length; i++) {
                  const [wx, wz] = path[k], dx = wx - pl.pos.x, dz = wz - pl.pos.z;
                  if (Math.hypot(dx, dz) < (k === path.length - 1 ? 1.5 : 2.5)) { k++; continue; }
                  const want = Math.atan2(-dx, -dz);
                  if (mode === "bike") { const err = wrap(want - g.bikes.ride.yaw); I.joy.set(Math.max(-1, Math.min(1, -err * 2.2)), 1); pl.tick(1 / 60); g.bikes.update(1 / 60); if (g.bikes.blocked) blocked = g.bikes.blocked; }
                  else { I.yaw = want; I.keys.add("KeyW"); I.keys.add("ShiftLeft"); pl.tick(1 / 60); }
                  const grounded = mode === "bike" ? g.bikes.ride.h <= 0 : pl.grounded;
                  if (!grounded) { if (fallY === null) fallY = prevY; fall = Math.max(fall, fallY - pl.pos.y); } else fallY = null;
                  prevY = pl.pos.y;
                  if (window.__brTrace && mode === "bike" && i % 10 === 0) { (row.tr ??= []).push(`${pl.pos.x.toFixed(1)},${pl.pos.z.toFixed(1)},${pl.pos.y.toFixed(2)} f${W.floorAt(pl.pos.x - Math.sin(g.bikes.ride.yaw) * 0.9, pl.pos.z - Math.cos(g.bikes.ride.yaw) * 0.9, pl.pos.y + 0.6).toFixed(2)} t${W.terrain.heightAt(pl.pos.x, pl.pos.z).toFixed(2)} d${W.bridges.deckAt(pl.pos.x, pl.pos.z, pl.pos.y + 0.5).toFixed(2)} v${g.bikes.ride.v.toFixed(2)} yaw${g.bikes.ride.yaw.toFixed(2)} b${g.bikes.blocked} m${g.bikes.mode} st${W.stepAt(pl.pos.x - Math.sin(g.bikes.ride.yaw) * 0.9, pl.pos.z - Math.cos(g.bikes.ride.yaw) * 0.9, W.floorAt(pl.pos.x - Math.sin(g.bikes.ride.yaw) * 0.9, pl.pos.z - Math.cos(g.bikes.ride.yaw) * 0.9, pl.pos.y + 0.6))}`); if (row.tr.length > 14) row.tr.shift(); }
                  if (Math.hypot(pl.pos.x - lx, pl.pos.z - lz) < 0.003) { if (++stuck > 120) break; } else stuck = 0;
                  lx = pl.pos.x; lz = pl.pos.z;
                }
                const reached = k >= path.length, left = Math.hypot(pl.pos.x - tx, pl.pos.z - tz);
                if (!reached && window.__brTrace) {
                  // what holds it there: a railing, a building, a prop / tree, or the slope
                  const P0 = pl.pos.clone(), probe = P0.clone(); W.collideAt(probe, 0.32);
                  const rail = W.bridges.decks.some((D) => D.rails.some((r) => { const co = Math.cos(r.rot), si = Math.sin(r.rot), rx = P0.x - r.x, rz = P0.z - r.z; return Math.abs(rx * co + rz * si) < r.hx + 0.5 && Math.abs(-rx * si + rz * co) < r.hz + 0.5 && P0.y < r.y1 && P0.y + 1.7 > r.y0; }));
                  row[mode + "At"] = `stop ${P0.x.toFixed(1)},${P0.z.toFixed(1)},${P0.y.toFixed(1)} next wp ${path[Math.min(k, path.length - 1)].map((n) => n.toFixed(1))} rail ${rail} obst ${W.obstacles.at(P0.x, P0.z).filter((o) => Math.hypot(o.x - P0.x, o.z - P0.z) < 1.5).map((o) => o.kind).join("/")} terr-ahead ${(() => { const [wx, wz] = path[Math.min(k, path.length - 1)], d = Math.hypot(wx - P0.x, wz - P0.z) || 1; return (W.terrain.heightAt(P0.x + (wx - P0.x) / d, P0.z + (wz - P0.z) / d) - W.terrain.heightAt(P0.x, P0.z)).toFixed(2); })()}`;
                }
                if (mode === "bike" && g.bikes.riding) g.bikes.dropNow();
                clearKeys();
                row[mode] = reached && fall <= 0.5 ? "ok" : `${reached ? "reached" : `stopped ${left.toFixed(1)} m short`}${blocked && !reached ? ` (${blocked})` : ""}${fall > 0.5 ? `, fell ${fall.toFixed(1)} m` : ""}`;
                row[mode + "Pass"] = mode === "walk" ? reached && fall <= 0.5 : (ride ? reached && fall <= 0.5 : fall <= 0.5 && (reached || /Stairs|Too high/.test(blocked)));
              }
              out.push(row);
            }
          }
        }
        return out;
      };
      window.__br = { list, statics, cross, rails, prep, P, clearKeys, network };
    });

    const bridges = await S(() => window.__br.list.map((B) => ({ fac: B.fac, name: B.name, deck: B.deck, len: 2 * B.hx, wid: 2 * B.hz })));
    const rows = [];
    const modes = flag("no-bike") ? ["walk", "sprint"] : ["walk", "sprint", "bike"];
    for (const br of bridges) {
      if (ONLY && !ONLY.includes(br.fac)) continue;
      const row = await S(async ({ fac, modes }) => {
        const R = window.__br, B = R.list.find((q) => q.fac === fac);
        await R.prep(B);
        const st = R.statics(B), cr = {};
        for (const m of modes) cr[m] = [-1, 1].map((s0) => R.cross(B, st, s0, m));
        const rl = R.rails(B, modes.includes("bike"));
        return { st, cr, rl };
      }, { fac: br.fac, modes });
      const { st, cr, rl } = row;
      // a bridge whose end runs into a building wall (skybridge) cannot be crossed end to end on foot: it is judged
      // on the span (no drops, rails) — the walk rows still print
      const sky = st.bldg.some(Boolean);
      const walkFail = []; let worstDrop = 0;
      for (const m of modes) for (const [k, r] of cr[m].entries()) {
        const tag = `${m}${k ? "←" : "→"}`;
        const rel = r.minRel === 1e9 ? 0 : -r.minRel;
        worstDrop = Math.max(worstDrop, rel, r.fall);
        const bad = [];
        if (!sky && !r.reached) bad.push(r.why || "not reached");
        if (rel > 0.5) bad.push(`${rel.toFixed(1)} m below deck`);
        if (r.fall > 0.5) bad.push(`fell ${r.fall.toFixed(1)} m at ${r.fallAt}`);
        if (r.gorge) bad.push("in the gorge");
        if (bad.length) walkFail.push(`${tag}: ${bad.join(", ")}`);
      }
      const ok = !walkFail.length && !rl.crossed && !rl.dropped && st.cover > 0.98;
      if (!ok) failed++;
      rows.push({ ...br, sky, st, cr, rl, ok, walkFail, worstDrop });
      const crossOk = modes.map((m) => `${m[0]}${cr[m].filter((r) => r.reached && !r.gorge && r.fall <= 0.5 && (r.minRel === 1e9 || r.minRel >= -0.5)).length}/2`).join(" ");
      console.log(`${ok ? "✓" : "✗"} ${br.fac.padEnd(5)} ${br.name.slice(0, 24).padEnd(24)} deck ${br.deck.toFixed(1).padStart(6)} L${br.len.toFixed(0).padStart(3)} | end gaps ${st.gaps.map((x) => x.toFixed(1).padStart(5)).join(" ")} | ends ${st.ends.join(" ").padEnd(22)} | step up ${st.up.toFixed(2)}${st.up > 0.5 ? `@${st.upAt.toFixed(0)}` : ""} down ${st.down.toFixed(2)}${st.down > 0.5 ? `@${st.downAt.toFixed(0)}` : ""} | cover ${(st.cover * 100).toFixed(0)}% | cross ${crossOk} | worst drop ${worstDrop.toFixed(1)} | rails ${rl.crossed + rl.dropped}/${rl.bots}${sky ? " | skybridge" : ""}`);
      for (const f of walkFail) console.log("      " + f);
      if (rl.why) console.log("      rails: " + rl.why);
    }
    // ── onto the path network at both ends (the bridges whose ends meet banks / steps / gorge trails) ──
    const NET = (opt("network", "4408,4409,4413,4401")).split(",").filter((f) => !ONLY || ONLY.includes(f));
    for (const fac of NET) {
      const net = await S(async (fac) => { const R = window.__br, B = R.list.find((q) => q.fac === fac); if (!B) return null; await R.prep(B); return R.network(B); }, fac);
      if (!net) continue;
      const bad = net.filter((r) => !r.walkPass || !r.bikePass);
      if (bad.length || !net.length) failed++;
      const name = bridges.find((q) => q.fac === fac)?.name ?? fac;
      console.log(`${bad.length || !net.length ? "✗" : "✓"} network ${fac} ${name}: ${net.length} routes from its ends onto the path network`);
      for (const r of net) console.log(`      end ${r.end > 0 ? "+" : "-"} → ${r.way} [${r.kind}${r.rideable ? "" : ", not rideable"}]: walk ${r.walk}, bike ${r.bike}${r.walkPass && r.bikePass ? "" : "  ✗"}${r.walkAt ? `\n          walk ${r.walkAt}` : ""}${r.bikeAt ? `\n          bike ${r.bikeAt}` : ""}${r.bikeAt && r.tr ? `\n            ${r.tr.join("\n            ")}` : ""}`);
      const row = rows.find((q) => q.fac === fac); if (row) row.network = net;
    }
    const jf = opt("json", ""); if (jf) fs.writeFileSync(jf, JSON.stringify(rows, null, 1));

    // ── screenshots: each listed bridge from the side of its worse end ──
    for (const fac of SHOTS) {
      const r = rows.find((q) => q.fac === fac); if (!r) continue;
      const end = Math.abs(r.st.gaps[0]) >= Math.abs(r.st.gaps[1]) ? -1 : 1;
      await S(({ fac, end }) => { const R = window.__br, B = R.list.find((q) => q.fac === fac), [x, z] = R.P(B, end * (B.hx + 3), 0); window.__gt.tp(x, z); window.__gt.world.resetSweep(); }, { fac, end });
      await p.waitForTimeout(6000); // the main loop streams the near buildings and ground around the new spot
      const data = await S(async ({ fac, end }) => {
        const g = window.__gt, R = window.__br, B = R.list.find((q) => q.fac === fac), c = g.camera;
        const [ex, ez] = R.P(B, end * (B.hx + 2), 0), side = B.hz + 16;
        const [cx, cz] = R.P(B, end * (B.hx - 4), side);
        c.position.set(cx, B.deck + 7, cz); c.lookAt(ex, B.deck - 1.5, ez); c.updateMatrixWorld();
        // trees hidden for the picture (they stand in front of most bridge ends); the player stands at the end
        const veg = g.world.veg && g.world.veg.group, vis = veg ? veg.visible : false; if (veg) veg.visible = false;
        const bl = await g.host.photograph(); if (veg) veg.visible = vis; const buf = new Uint8Array(await bl.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s);
      }, { fac, end });
      const png = await S(async (b64) => { const img = new Image(); img.src = "data:image/jpeg;base64," + b64; await img.decode(); const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; c.getContext("2d").drawImage(img, 0, 0); return c.toDataURL("image/png").split(",")[1]; }, data);
      fs.mkdirSync(OUT, { recursive: true });
      const f = path.join(OUT, `bridge-${fac}-${TAG}.png`); fs.writeFileSync(f, Buffer.from(png, "base64")); console.log("  shot", path.relative(process.cwd(), f));
    }
    console.log(`\n${rows.length - failed}/${rows.length} bridges pass${errors.length ? `; ${errors.length} page errors` : ""}`);
    if (errors.length) failed++;
  } finally { await b.close(); }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

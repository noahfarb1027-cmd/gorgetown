#!/usr/bin/env node
/**
 * Waterfall Run QA (client/src/activities/waterfall/, docs/WATERFALL_RUN.md), in the open world of the real game:
 *   marker      the start marker exists at the College Ave Bridge and E there opens the intro card
 *   run         Start → 3-2-1-Go → timer HUD ticking, mode tag "On foot", next checkpoint as the nav waypoint
 *   tagging     calling the kick scooter mid-run upgrades the tag to "On wheels"; a Gorge move (double jump) to "Gorge
 *               mode" (Gorge mode merely being switched on, the A8 default, never does)
 *   give up     holding L for a second ends the run (nothing recorded)
 *   void        fast travel (map / Phone travel → main.ts arrive) voids the run; so does a raw position jump
 *               (__gt.tp) and standing in gorge water
 *   complete    on the scooter, the DEV autopilot (QA build only) carries the avatar along the course at 16 m/s
 *               (under the wheels ceiling of 22): 7 splits, increasing; results card with the splits table; personal
 *               best saved per mode (gt_wfr_v1); payout through the preview wallet (gt.preview.v1, +80 for wheels)
 *   rules       plausibility floor rejects a too-fast run; the open world has Gorge mode (no account needed)
 * Screenshots: docs/screens/waterfall-{intro,hud,run,results}.png
 *
 * Build + serve first (a frozen QA build, any free port):
 *   (cd client && npx vite build --mode qa --outDir /tmp/wfr-dist) && (cd /tmp/wfr-dist && python3 -m http.server 4720)
 * Usage: node scripts/qa/waterfall_run.cjs [base=http://localhost:4720]
 */
const { chromium } = require("playwright");
const fps = require("./lib/fps.cjs");
const path = require("path"), fs = require("fs");
const base = (process.argv[2] || "http://localhost:4720").replace(/\/$/, "");
const shots = require("./lib/docs.cjs").shotsDir("waterfall_run"); fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1000, height: 640 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  const results = {}; const ok = (k, v, extra = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${extra ? ` (${extra})` : ""}`); };
  const W = (f, arg) => p.evaluate(f, arg);
  const wfr = () => W(() => { const w = window.__gt.wfr; return { state: w.state, mode: w.mode, next: w.next, splits: w.splits.slice(), lastVoid: w.lastVoid, stats: { ...w.stats } }; });
  const waitState = (s, ms = 15000) => p.waitForFunction((s) => window.__gt.wfr.state === s, s, { timeout: ms }).then(() => true).catch(() => false);
  const toStart = async () => { await W(() => { const s = { x: -112, z: 399 }; window.__gt.tp(s.x, s.z); window.__gt.player.faceToward(-112, 430, 0.3); }); await sleep(1500); };
  /** E at the marker → intro → Enter → wait for the run. */
  const startRun = async () => {
    await toStart();
    await p.waitForFunction(() => /Waterfall Run/.test(document.querySelector(".gt-prompt:not([hidden]) span")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
    await p.keyboard.press("KeyE");
    const intro = await p.waitForSelector(".wfr-layer .wfr-card", { timeout: 8000 }).then(() => true).catch(() => false);
    if (!intro) await W(() => window.__gt.play("waterfall_run")); // prompt raced the bot: same path as the marker
    await p.waitForSelector(".wfr-layer .wfr-card", { timeout: 8000 });
    await p.keyboard.press("Enter");
    return waitState("run", 10000);
  };

  await p.goto(base + "/?hour=15&wx=clear&q=low&intro=0", { timeout: 120000 });
  await W(() => { localStorage.setItem("gt_look_set", "1"); localStorage.removeItem("gt_wfr_v1"); });
  // the landing card (any build): "Are you at Cornell?" → No = the open world
  await p.waitForSelector("button#no", { timeout: 120000 }); await p.click("button#no");
  console.log("entered the open world");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.wfr, null, { timeout: 200000 }).then(() => true).catch(() => false));
  await sleep(3000);
  if (await p.locator(".gt-creator-card").waitFor({ timeout: 8000 }).then(() => true).catch(() => false)) await p.locator('.gt-creator-card [data-a="done"]').click();
  await sleep(1000);

  // ── marker + intro ──
  await p.waitForFunction(() => window.__gt.markerSpots().some((m) => m.key === "waterfall_run"), null, { timeout: 30000 }).catch(() => {});
  ok("start marker registered", await W(() => window.__gt.markerSpots().some((m) => m.key === "waterfall_run")));
  await toStart();
  const prompt = await p.waitForFunction(() => /Waterfall Run/.test(document.querySelector(".gt-prompt:not([hidden]) span")?.textContent ?? ""), null, { timeout: 10000 }).then(() => true).catch(() => false);
  ok("marker prompt 'Play: Waterfall Run'", prompt);
  await p.keyboard.press("KeyE");
  const intro = await p.waitForSelector(".wfr-layer .wfr-card", { timeout: 8000 }).then(() => true).catch(() => false);
  ok("E opens the intro card", intro && (await W(() => /Seven Overlooks/.test(document.querySelector(".wfr-card")?.textContent ?? ""))));
  ok("intro lists 7 checkpoints + 3 mode bests", await W(() => document.querySelectorAll(".wfr-course li").length === 7 && document.querySelectorAll(".wfr-bests > div").length === 3));
  await sleep(600); await p.screenshot({ path: `${shots}/waterfall-intro.png` });
  await p.keyboard.press("Escape"); await sleep(400);
  ok("Esc closes the intro (idle, player free)", await W(() => window.__gt.wfr.state === "idle" && !document.querySelector(".wfr-layer") && !window.__gt.player.frozen));

  // ── run on foot: HUD, waypoint, tagging, give up ──
  ok("Start → countdown → run", await startRun());
  let s = await wfr();
  { const tag = await W(() => document.querySelector(".wfr-hud [data-mode]")?.textContent ?? ""); ok("mode tag on foot", s.mode === "foot" && /On foot/.test(tag), `${s.mode} / ${tag}`); }
  await p.keyboard.down("KeyW"); await sleep(2200); await p.keyboard.up("KeyW");
  const clock = await W(() => document.querySelector(".wfr-hud [data-clock]")?.textContent ?? "");
  ok("timer HUD ticking", /^0:0[1-9]\.\d$/.test(clock), clock);
  ok("next checkpoint is the nav waypoint", await W(() => { const n = window.__gtNav?.nav.get(); return !!n && Math.abs(n.x - -468) < 1 && Math.abs(n.z - 399) < 1 && /Stewart/.test(n.label); }));
  await p.screenshot({ path: `${shots}/waterfall-hud.png` });
  await p.keyboard.press("KeyB"); await sleep(1200); // the scooter (B)
  s = await wfr();
  ok("scooter mid-run → tagged On wheels", s.mode === "bike" && /On wheels/.test(await W(() => document.querySelector(".wfr-hud [data-mode]")?.textContent ?? "")));
  await p.keyboard.press("KeyB"); await sleep(300);
  // Gorge mode is on by default (A8), but only a Gorge move made mid-run tags it: a double jump (Space, Space in the air)
  ok("Gorge mode on but unused → not tagged Gorge mode", (await wfr()).mode === "bike");
  // the second Space must land while airborne, in a later frame than the take-off: on a box drawing a few frames a
  // second a fixed 60 ms gap can fall inside one frame (no double jump), so wait for the air, and a frame, between them
  const frame = () => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await W(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); // off the scooter
  await p.keyboard.down("Space");
  await p.waitForFunction(() => !window.__gt.player.grounded, null, { timeout: 5000, polling: "raf" }).catch(() => {});
  await sleep(160); await p.keyboard.up("Space"); await frame(); await sleep(60);
  if (!(await W(() => window.__gt.player.grounded))) await p.keyboard.press("Space");
  await p.waitForFunction(() => (window.__gt.gorge?.stats?.doubles ?? 0) > 0, null, { timeout: 4000, polling: "raf" }).catch(() => {});
  await sleep(1200);
  s = await wfr();
  ok("a Gorge move mid-run (double jump) → tagged Gorge mode", s.mode === "gorge" && /Gorge mode/.test(await W(() => document.querySelector(".wfr-hud [data-mode]")?.textContent ?? "")), `mode ${s.mode}, doubles ${await W(() => window.__gt.gorge?.stats?.doubles)}`);
  console.log(`  · ${await fps(p)} fps; before the hold: ${JSON.stringify(await wfr())}`);
  // hold L for the 1 s it takes: the hold counts real time per frame, capped at 0.5 s a frame (one hitch can't give
  // up for you), so on a box drawing under a frame a second it needs a few frames' worth, not 1.4 s flat
  const tL = Date.now(); await p.keyboard.down("KeyL"); await sleep(1400);
  await p.waitForFunction(() => window.__gt.wfr.state !== "run", null, { timeout: 12000, polling: 100 }).catch(() => {});
  await p.keyboard.up("KeyL"); const heldMs = Date.now() - tL; await sleep(300);
  console.log(`  · L held ${heldMs} ms`);
  s = await wfr();
  ok("hold L gives up", s.state === "idle" && s.stats.giveUps === 1 && !(await W(() => !!document.querySelector(".wfr-hud"))), JSON.stringify(s));
  ok("give up restores the waypoint (none)", await W(() => !window.__gtNav?.nav.get()), JSON.stringify(await W(() => window.__gtNav?.nav.get() ?? null)));

  // ── void: fast travel (main.ts arrive) ──
  await startRun();
  await W(() => window.__gt.travelTo(-162, -564));
  await sleep(800); s = await wfr();
  ok("fast travel voids the run", s.state === "idle" && s.lastVoid === "teleport" && s.stats.voids === 1);
  // ── void: raw position jump (no arrive) ──
  await startRun();
  await W(() => { const pl = window.__gt.player; pl.pos.set(339, window.__gt.world.floorAt(339, -520, 999), -520); });
  await sleep(600); s = await wfr();
  ok("position jump voids the run", s.state === "idle" && s.lastVoid === "teleport" && s.stats.voids === 2);
  // ── void: gorge water (walk the avatar in small steps to a creek spot at water level) ──
  await startRun();
  const wet = await W(async () => {
    const w = window.__gt.wfr, world = window.__gt.world, P = window.__gt.player.pos;
    let best = null;
    for (let x = -260; x <= 40; x += 2) for (let z = 380; z <= 470; z += 2) if (w.rules.inWater(x, z)) { const d = Math.hypot(x - P.x, z - P.z); if (!best || d < best.d) best = { x, z, d }; }
    if (!best) return null;
    // steps of 3 m, at most one per drawn frame and ≥ 60 ms apart (the run's teleport cut is per frame: 6 m plus what
    // the fastest mode covers in that frame; two steps landing in one frame, as timers alone allow when a frame is
    // slow, would read as a 6 m jump)
    const n = Math.ceil(best.d / 3), x0 = P.x, z0 = P.z;
    for (let i = 1; i <= n; i++) { const k = i / n, x = x0 + (best.x - x0) * k, z = z0 + (best.z - z0) * k; P.set(x, world.terrain.heightAt(x, z), z); window.__gt.player.vel.set(0, 0, 0); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); await new Promise((r) => setTimeout(r, 60)); if (w.state !== "run") break; }
    for (let i = 0; i < 40 && w.state === "run"; i++) { P.set(best.x, world.terrain.heightAt(best.x, best.z), best.z); await new Promise((r) => setTimeout(r, 60)); }
    return { ...best, state: w.state, why: w.lastVoid };
  });
  ok("standing in gorge water voids the run", wet && wet.state === "idle" && wet.why === "water", JSON.stringify(wet));

  // ── rules ──
  const rules = await W(() => {
    const r = window.__gt.wfr.rules;
    const fast = r.implausible("bike", [1000, 2000, 3000, 4000, 5000, 6000, 7000]);
    const okRun = r.implausible("foot", [120000, 400000, 450000, 520000, 650000, 670000, 800000]);
    return { fast, okRun, minFoot: r.minRunMs("foot"), minBike: r.minRunMs("bike"), gorgeOpen: window.__gt.mode === "open_world" && window.__gt.gorgeGate().allowed };
  });
  ok("plausibility floor rejects a 7 s run, accepts a 13 min one", !!rules.fast && rules.okRun === null, `foot ≥ ${Math.round(rules.minFoot / 1000)} s, wheels ≥ ${Math.round(rules.minBike / 1000)} s`);
  ok("the open world has Gorge mode (no sign-in needed)", rules.gorgeOpen === true);

  // ── a complete run on wheels (DEV autopilot at 16 m/s) ──
  await toStart();
  await p.keyboard.press("KeyB"); await sleep(800);
  const bux0 = await W(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? '{"bux":0}').bux ?? 0);
  ok("complete run: started", await startRun());
  await W(() => { window.__gt.wfr.dev.autopilot = 16; });
  ok("complete run: tagged On wheels at Go", (await wfr()).mode === "bike");
  let shot = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 300000) {
    s = await wfr();
    if (s.state !== "run") break;
    if (!shot && s.next === 4) { // on the way to the Triphammer Footbridge: the beam ahead
      await sleep(4000); await W(() => { const pl = window.__gt.player, c = { x: 339, z: -520 }; pl.faceToward(c.x, c.z, 0.22); });
      await sleep(300); await p.screenshot({ path: `${shots}/waterfall-run.png` }); shot = true;
    }
    await sleep(1000);
  }
  await W(() => { window.__gt.wfr.dev.autopilot = 0; });
  console.log(`  · course ended: ${JSON.stringify(await wfr())} after ${Math.round((Date.now() - t0) / 1000)} s`);
  const done = await waitState("results", 10000);
  const last = await W(() => { const l = window.__gt.wfr.last; return l && { mode: l.mode, ms: l.ms, splits: l.splits, pb: l.pb, why: l.why, payout: l.outcome?.payout ?? null, preview: l.outcome?.preview ?? null, rejected: l.outcome?.rejected ?? null }; });
  ok("complete run: results card", done && (await p.waitForSelector(".wfr-layer .ga-results", { timeout: 5000 }).then(() => true).catch(() => false)), last && `${(last.ms / 1000).toFixed(1)} s`);
  ok("complete run: 7 increasing splits", !!last && last.splits.length === 7 && last.splits.every((t, i) => i === 0 || t > last.splits[i - 1]));
  ok("complete run: plausible + mode On wheels", !!last && last.why === null && last.mode === "bike");
  ok("complete run: personal best saved for wheels", !!last && last.pb && (await W(() => { const v = JSON.parse(localStorage.getItem("gt_wfr_v1") ?? "null"); return !!v?.best?.bike && !v.best.foot && v.best.bike.splits.length === 7; })));
  await sleep(1200);
  const bux1 = await W(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? '{"bux":0}').bux ?? 0);
  ok("complete run: paid 80 preview Bux", !!last && last.payout === 80 && last.preview === true && bux1 - bux0 === 80, `payout ${last?.payout}, wallet +${bux1 - bux0}, rejected ${last?.rejected}`);
  ok("results card shows splits + time", await W(() => document.querySelectorAll(".wfr-splits tbody tr").length === 7 && /\d:\d\d\.\d/.test(document.querySelector("[data-time]")?.textContent ?? "") && /Personal best/.test(document.querySelector(".wfr-card")?.textContent ?? "")));
  await sleep(600); await p.screenshot({ path: `${shots}/waterfall-results.png` });
  await p.keyboard.press("Escape"); await sleep(400);
  ok("Done releases the player", await W(() => window.__gt.wfr.state === "idle" && !window.__gt.player.frozen && !document.querySelector(".wfr-layer")));
  ok(`no page errors (${errors.length})`, errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 5).join("\n"));
  await b.close();
  const bad = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(bad.length ? `\nFAILED: ${bad.join("; ")}` : `\nAll ${Object.keys(results).length} checks passed.`);
  process.exit(bad.length ? 1 : 0);
})();

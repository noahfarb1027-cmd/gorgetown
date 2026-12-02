#!/usr/bin/env node
// World-audio bot (client/src/audio/**):
//   1. game: no page errors; no AudioContext before a gesture, running after a click; footsteps fire while walking;
//      surface detection at known spots (ground SDF classes, snow, an interior floor vs a brute-force scan);
//      mute / volume in Phone → Settings; suspended while document.hidden; the hourly chime queues and its level
//      falls off with distance from McGraw Tower
//   2. no WebAudio at all (constructors removed): the game still runs with no errors
//   3. offline renders (needs a Vite dev server of client/ for /src/audio/synth.ts): every bed, footstep set, the
//      birds, the hourly chime and the UI blips into WAVs; each must be non-silent and unclipped. The beds are gated
//      (ambient.ts bedMix): on a calm clear day every bed's gain is 0; wind needs real wind, rain needs rain
// Usage: [ONLY=game|snow|time|noworker|noaudio|render] node scripts/qa/audio.cjs [gameUrl=http://localhost:4401] [devUrl=http://localhost:4402] [outDir=/tmp/claude-0/qa/audio]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const base = process.argv[2] || "http://localhost:4401";
const dev = process.argv[3] || "http://localhost:4402";
const out = process.argv[4] || "/tmp/claude-0/qa/audio"; fs.mkdirSync(out, { recursive: true });
const ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=user-gesture-required"];
const results = {}; const ok = (k, v, extra = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (extra ? "  " + extra : "")); };

// spots picked from the ground SDF tiles (client/public/campus/ground, ≥3 m inside a class, same class 3 m around)
const SPOTS = { grass: [18.3, 8.1], asphalt: [-2.0, 56.0], concrete: [-62.1, 27.7], gravel: [189.0, -280.2], turf: [-330.7, 94.8], pavers: [307.0, -191.8] };

async function boot(b, query, opts = {}) {
  const p = await b.newPage({ viewport: { width: 1000, height: 640 } });
  const errors = [];
  p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR|WebSocket|ws:\/\//.test(m.text())) console.log("[console.error]", m.text().slice(0, 200)); });
  if (opts.noBankWorker) await p.addInitScript(() => { const W = window.Worker; window.Worker = function (u, o) { if (String(u).includes("bank")) throw new Error("blocked for QA"); return new W(u, o); }; });
  if (opts.noAudio) await p.addInitScript(() => { delete window.AudioContext; delete window.webkitAudioContext; delete window.OfflineAudioContext; });
  await p.goto(base + "/" + query, { timeout: 120000 });
  await p.evaluate(() => { localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); localStorage.setItem("gt_story_mode", "free"); });
  await p.waitForSelector("#no", { timeout: 60000 });
  await p.evaluate(() => document.querySelector("#no").click()); // "Are you at Cornell?" No, by a synthetic click: not a user gesture
  const loaded = await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 200000 }).then(() => true).catch(() => false);
  await p.waitForTimeout(2500);
  // a mode chooser / creator may be open for a fresh profile: close it without a trusted gesture
  await p.evaluate(() => { for (const el of document.querySelectorAll("button")) if (/free roam|explore|skip|later/i.test(el.textContent || "")) { el.click(); break; } });
  return { p, errors, loaded };
}
const st = (p) => p.evaluate(() => window.__gt.extras.audio.state());
const tp = async (p, x, z, wait = 3500) => { await p.evaluate(([x, z]) => window.__gt.tp(x, z), [x, z]); await p.waitForTimeout(wait); };

(async () => {
  const b = await chromium.launch({ args: ARGS });
  // ───────────── 1. the game ─────────────
  if (!process.env.ONLY || process.env.ONLY === "game") {
    const { p, errors, loaded } = await boot(b, "?hour=14&wx=clear&q=low&intro=0&life=0");
    ok("world loads", loaded);
    const s0 = await st(p);
    ok(`no AudioContext before a gesture (ctx=${s0.ctx})`, s0.ctx === null);
    await p.mouse.click(500, 330);
    // the sound bank is generated in small jobs over the next frames
    await p.waitForFunction(() => window.__gt.extras.audio.state().ready, null, { timeout: 30000 }).catch(() => {});
    const s1 = await st(p);
    ok(`AudioContext running after a click (ctx=${s1.ctx}, bank ready=${s1.ready})`, s1.ctx === "running" && s1.ready);
    // surfaces at known spots (give the SDF tiles time to stream in after each teleport)
    for (const [want, [x, z]] of Object.entries(SPOTS)) {
      await tp(p, x, z, 2500);
      let got = null; for (let i = 0; i < 12 && got !== want; i++) { got = await p.evaluate(() => window.__gt.extras.surfaceHere()); if (got !== want) await p.waitForTimeout(700); }
      ok(`surface at ${want} spot (${x}, ${z}) → ${got}`, got === want);
    }
    // footsteps while walking (W held 2.5 s on grass)
    await tp(p, SPOTS.grass[0], SPOTS.grass[1], 1500);
    const before = (await st(p)).steps.grass ?? 0;
    // (software GL runs at a few fps and the game clamps dt to 50 ms, so game time crawls: poll up to 20 s)
    await p.keyboard.down("KeyW");
    await p.waitForFunction((n) => (window.__gt.extras.audio.state().steps.grass ?? 0) >= n + 3, before, { timeout: 20000, polling: 250 }).catch(() => {});
    await p.keyboard.up("KeyW");
    const after = (await st(p)).steps.grass ?? 0;
    ok(`footsteps fire while walking (${after - before} grass steps)`, after - before >= 3);
    // ambient levels: Ho Plaza vs a gorge
    await tp(p, -88, 25, 1500); const plaza = (await st(p)).levels;
    await tp(p, 323, -508 + 25, 1500); const gorge = (await st(p)).levels;
    console.log("  levels @Ho Plaza", JSON.stringify(plaza)); console.log("  levels @Triphammer", JSON.stringify(gorge));
    ok("waterfall bed loud at Triphammer, quiet at Ho Plaza", gorge.falls > 0.2 && plaza.falls < 0.05);
    ok("birds by day outdoors (birdRate > 0)", plaza.birdRate > 0);
    // the beds are gated: a calm, dry day away from the falls and busy places has no bed at all (no noise floor);
    // wind only when it is actually windy, rain only while raining
    const wx = (o) => p.evaluate((o) => window.__gt.world.env.setWeatherOverride({ tempC: 20, code: 0, windMs: 1.5, windDir: 0, cloud: 0, snowDepth: 0, snowing: false, raining: false, label: "Clear", ...o }), o);
    await wx({}); await tp(p, -35, -260, 1500); const calm = (await st(p)).levels;
    ok(`calm clear day on the Arts Quad: no wind / rain / falls bed (${JSON.stringify({ wind: calm.wind, rain: calm.rain, falls: calm.falls })})`, calm.wind === 0 && calm.rain === 0 && calm.falls === 0);
    await wx({ windMs: 12, label: "Windy" }); await p.waitForTimeout(800); const windy = (await st(p)).levels;
    ok(`12 m/s wind: wind bed off (${windy.wind.toFixed(3)})`, windy.wind === 0); // wind bed off at the owner's request // quiet since the owner found the wind bed odd
    // (building the rain particles can stall a software-GL frame or two: poll for the next audio tick)
    await wx({ code: 61, raining: true, label: "Rain" });
    await p.waitForFunction(() => window.__gt.extras.audio.state().levels.rain > 0, null, { timeout: 15000, polling: 250 }).catch(() => {});
    const wet = (await st(p)).levels;
    ok(`rain: rain bed on (${wet.rain.toFixed(3)}), calm wind still silent (${wet.wind})`, wet.rain > 0.05 && wet.wind === 0);
    await p.evaluate(() => window.__gt.world.env.setWeatherOverride(null));
    // tower: bell level falls off with distance
    const tower = await p.evaluate(() => { const t = window.__gt.world.buildings.byFac.get("2010T")?.[0]; return t ? [t.cx, t.cz] : null; });
    await tp(p, tower[0] + 25, tower[1] + 25, 1500); const nearBell = (await st(p)).levels.bell;
    await tp(p, tower[0] + 700, tower[1] - 500, 1500); const farBell = (await st(p)).levels.bell;
    ok(`bell level falls off with distance (near ${nearBell.toFixed(3)} > far ${farBell.toFixed(3)})`, nearBell > 3 * farBell);
    const q0 = await p.evaluate(() => window.__gt.extras.chimeHour(15));
    const qa = (await st(p)).queued; await p.waitForTimeout(3000); const qb = (await st(p)).queued;
    ok(`hourly chime queued (${q0.toFixed(1)} s, ${qa} → ${qb} notes left after 3 s)`, q0 > 5 && qa > 10 && qb < qa);
    // document.hidden → suspended → back
    await p.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
    await p.waitForTimeout(600); const hid = (await st(p)).ctx;
    await p.evaluate(() => { Object.defineProperty(document, "hidden", { value: false, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
    await p.waitForTimeout(600); const vis = (await st(p)).ctx;
    ok(`suspended while hidden (${hid}), running when visible (${vis})`, hid === "suspended" && vis === "running");
    // Phone → Settings: volume slider + mute
    await p.keyboard.press("Tab"); await p.waitForTimeout(500);
    await p.click('.gt-phone [data-tab="Settings"]'); await p.waitForTimeout(300);
    const hasSlider = await p.$(".gt-phone [data-vol]");
    ok("volume slider in Settings", !!hasSlider);
    await p.$eval(".gt-phone [data-vol]", (el) => { el.value = "35"; el.dispatchEvent(new Event("input", { bubbles: true })); });
    const vol = (await st(p)).volume;
    ok(`volume set to 0.35 (${vol}) and remembered`, Math.abs(vol - 0.35) < 1e-6 && (await p.evaluate(() => localStorage.getItem("gt_volume"))) === "0.35");
    await p.click('.gt-phone [data-m="1"]'); await p.waitForTimeout(500);
    const mutedS = await st(p), offOn = await p.$eval('.gt-phone [data-m="1"]', (e) => e.classList.contains("on"));
    ok(`mute: muted=${mutedS.muted}, ctx ${mutedS.ctx}, Off button lit=${offOn}`, mutedS.muted && mutedS.ctx === "suspended" && offOn);
    await p.click('.gt-phone [data-m="0"]'); await p.waitForTimeout(500);
    ok(`unmute: ctx ${(await st(p)).ctx}`, (await st(p)).ctx === "running");
    await p.keyboard.press("Escape"); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(out, "game.png") });
    // indoors: the FloorMap answer vs a brute-force scan of the room's up-facing triangles under the feet
    for (const fac of ["2020", "3221"]) {
      await p.evaluate((f) => { window.__gt.enter(f); }, fac);
      await p.waitForFunction(() => window.__gt.inside(), null, { timeout: 60000 }).catch(() => {});
      await p.waitForTimeout(3500);
      const r = await p.evaluate(() => {
        const MAT = { planks: "wood", chevron: "wood", grain: "wood", slats: "wood", carpet: "carpet", weave: "carpet", turf: "turf", tile: "tile", tileBig: "tile", terrazzo: "tile", marble: "tile", checker: "tile", encaustic: "tile", glazed: "tile", polish: "tile", ice: "tile", flags: "stone", concrete: "stone", boardform: "stone", limestone: "stone", sandstone: "stone", llenroc: "stone", brick: "stone", cmu: "stone", flat: "stone", flatDS: "stone" };
        const P = window.__gt.player.pos, sc = window.__gt.player.avatar.root.parent;
        let best = -1e9, name = null;
        sc.traverse((m) => {
          if (!m.isMesh || !MAT[m.name]) return; const g = m.geometry, pos = g.attributes.position, idx = g.index, e = m.matrixWorld.elements;
          const n = idx ? idx.count : pos.count, v = [];
          const w = (i) => { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
          for (let t = 0; t < n; t += 3) {
            const a = w(idx ? idx.getX(t) : t), b = w(idx ? idx.getX(t + 1) : t + 1), c = w(idx ? idx.getX(t + 2) : t + 2);
            const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-9) continue;
            const l1 = ((b[2] - c[2]) * (P.x - c[0]) + (c[0] - b[0]) * (P.z - c[2])) / d, l2 = ((c[2] - a[2]) * (P.x - c[0]) + (a[0] - c[0]) * (P.z - c[2])) / d, l3 = 1 - l1 - l2;
            if (l1 < 0 || l2 < 0 || l3 < 0) continue;
            const y = l1 * a[1] + l2 * b[1] + l3 * c[1]; if (y > P.y + 0.3 || y < P.y - 1.2 || y <= best) continue;
            const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
            const ny = uz * vx - ux * vz, len = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx); if (Math.abs(ny) / len < 0.85) continue;
            best = y; name = m.name;
          }
        });
        let fm = null; for (let i = 0; i < 40; i++) fm = window.__gt.extras.surfaceHere();
        return { mesh: name, expect: name ? MAT[name] : null, got: fm, inside: window.__gt.inside() };
      });
      ok(`indoor surface in ${fac} (${r.inside?.title}): floor mesh "${r.mesh}" → ${r.expect}, detected ${r.got}`, r.expect && r.got === r.expect);
      await p.evaluate(() => window.__gt.exit()); await p.waitForTimeout(2500);
    }
    ok(`game: no page errors (${errors.length})`, errors.length === 0);
    await p.close();
  }
  // ───────────── snow: grass under snow cover reads as snow ─────────────
  if (!process.env.ONLY || process.env.ONLY === "snow") {
    // (?wx=snow needs the live weather fetch; offline, set the weather the way Story Mode does and let it fade in)
    const { p, errors } = await boot(b, "?hour=14&q=low&intro=0&life=0");
    await p.evaluate(() => window.__gt.world.env.setWeatherOverride({ tempC: -6, code: 73, windMs: 3, windDir: 0, cloud: 1, snowDepth: 0.1, snowing: true, raining: false, label: "Snow" }));
    await p.waitForFunction(() => window.__gt.world.look.snow > 0.9, null, { timeout: 60000, polling: 500 }).catch(() => {});
    await tp(p, SPOTS.grass[0], SPOTS.grass[1], 3000);
    let snowS = null; for (let i = 0; i < 10; i++) { snowS = await p.evaluate(() => ({ s: window.__gt.extras.surfaceHere(), snow: window.__gt.world.look.snow })); if (snowS.s === "snow") break; await p.waitForTimeout(700); }
    ok(`snow cover: grass spot → ${snowS.s} (look.snow ${snowS.snow.toFixed(2)})`, snowS.s === "snow");
    await tp(p, SPOTS.asphalt[0], SPOTS.asphalt[1], 2500);
    let road = null; for (let i = 0; i < 12 && road !== "asphalt"; i++) { road = await p.evaluate(() => window.__gt.extras.surfaceHere()); if (road !== "asphalt") await p.waitForTimeout(700); } // tiles stream in
    ok(`snow cover: plowed road stays ${road}`, road === "asphalt");
    await tp(p, SPOTS.pavers[0], SPOTS.pavers[1], 2500);
    const pav = await p.evaluate(() => window.__gt.extras.surfaceHere());
    ok(`deep snow: pavers → ${pav}`, pav === "snow");
    ok(`snow: no page errors (${errors.length})`, errors.length === 0);
    await p.close();
  }
  // ───────────── place & time: summer night crickets, a dining hall at lunch ─────────────
  if (!process.env.ONLY || process.env.ONLY === "time") {
    const { p, errors } = await boot(b, "?date=2026-07-15&hour=23.5&wx=clear&q=low&intro=0&life=0");
    await p.mouse.click(500, 330);
    await p.waitForFunction(() => window.__gt.extras.audio.state().ready, null, { timeout: 30000 }).catch(() => {});
    await p.evaluate(() => window.__gt.world.env.setWeatherOverride({ tempC: 21, code: 0, windMs: 1, windDir: 0, cloud: 0.1, snowDepth: 0, snowing: false, raining: false, label: "Clear" }));
    await tp(p, SPOTS.grass[0], SPOTS.grass[1], 2500);
    const L = (await st(p)).levels;
    ok(`summer night: crickets ${L.crickets?.toFixed(3)}, birds ${L.birdRate}`, L.crickets > 0.05 && L.birdRate === 0);
    await p.close();
    const q = await boot(b, "?date=2026-10-14&hour=12.25&wx=clear&q=low&intro=0&life=0");
    await q.p.mouse.click(500, 330);
    await q.p.waitForFunction(() => window.__gt.extras.audio.state().ready, null, { timeout: 30000 }).catch(() => {});
    await q.p.evaluate(() => window.__gt.extras.audio.state()); await tp(q.p, -88, 25, 2000);
    const plazaNoon = (await st(q.p)).levels.crowd;
    await q.p.evaluate(() => { window.__gt.enter("3221"); });
    await q.p.waitForFunction(() => window.__gt.inside(), null, { timeout: 60000 }).catch(() => {});
    await q.p.waitForTimeout(2500);
    const hall = (await st(q.p)).levels;
    ok(`Wednesday lunch: Ho Plaza crowd ${plazaNoon.toFixed(3)}, inside Morrison Dining crowd ${hall.crowd.toFixed(3)} (wind ${hall.wind})`, plazaNoon < 0.02 && hall.crowd === 0 && hall.wind < 0.02);
    ok(`place & time: no page errors (${errors.length + q.errors.length})`, errors.length + q.errors.length === 0);
    await q.p.close();
  }
  // ───────────── worker refused: the bank is generated on the main thread, one item per frame ─────────────
  if (!process.env.ONLY || process.env.ONLY === "noworker") {
    const { p, errors } = await boot(b, "?hour=14&wx=clear&q=low&intro=0&life=0", { noBankWorker: true });
    await p.mouse.click(500, 330);
    const ready = await p.waitForFunction(() => window.__gt.extras.audio.state().ready, null, { timeout: 60000 }).then(() => true).catch(() => false);
    ok(`no bank worker: bank still generated (${(await st(p)).ctx})`, ready);
    ok(`no bank worker: no page errors (${errors.length})`, errors.length === 0);
    await p.close();
  }
  // ───────────── 2. no WebAudio ─────────────
  if (!process.env.ONLY || process.env.ONLY === "noaudio") {
    const { p, errors, loaded } = await boot(b, "?hour=21&wx=clear&q=low&intro=0&life=0", { noAudio: true });
    ok("no-audio: world loads", loaded);
    await p.mouse.click(500, 330); await p.keyboard.down("KeyW"); await p.waitForTimeout(1500); await p.keyboard.up("KeyW");
    await p.evaluate(() => window.__gt.extras.chimeHour(9));
    await p.keyboard.press("Tab"); await p.waitForTimeout(300); await p.keyboard.press("Escape");
    const s = await st(p);
    ok(`no-audio: engine inert (ctx=${s.ctx}, failed=${s.failed})`, s.ctx === null && s.failed);
    ok(`no-audio: no page errors (${errors.length})`, errors.length === 0);
    await p.close();
  }
  // ───────────── 3. offline renders ─────────────
  if (!process.env.ONLY || process.env.ONLY === "render") {
    const p = await b.newPage();
    const errors = []; p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(dev + "/privacy.html", { timeout: 120000 }).catch(() => {});
    const renders = await p.evaluate(async () => {
      const S = await import("/src/audio/synth.ts"), C = await import("/src/audio/chimes.ts");
      const SR = 48000;
      const render = async (sec, build) => {
        const ctx = new OfflineAudioContext(2, Math.ceil(SR * sec), SR);
        build(ctx, ctx.destination);
        const buf = await ctx.startRendering();
        return [Array.from(buf.getChannelData(0)), Array.from(buf.getChannelData(1))];
      };
      const out = {};
      for (const bed of S.BEDS) out["bed_" + bed] = await render(4, (ctx, dst) => { const s = ctx.createBufferSource(); s.buffer = S.makeBed(ctx, bed); s.loop = true; s.connect(dst); s.start(0); });
      for (const surf of S.SURFACES) out["steps_" + surf] = await render(3, (ctx, dst) => { const v = S.makeSteps(ctx, surf); for (let i = 0; i < 6; i++) { const s = ctx.createBufferSource(); s.buffer = v[i % 4]; s.connect(dst); s.start(0.1 + i * 0.48); } });
      out.birds = await render(6, (ctx, dst) => { const v = S.makeBirds(ctx); let t = 0.1; for (const b of v) { const s = ctx.createBufferSource(); s.buffer = b; const g = ctx.createGain(); g.gain.value = 0.6; s.connect(g).connect(dst); s.start(t); t += b.duration + 0.15; } });
      out.chimes_hour = await render(22, (ctx, dst) => { for (const [t, m, v] of C.hourTune(2)) S.bellStrike(ctx, dst, m, 0.1 + t, v); });
      // the calm-day bed mix (audio/ambient.ts bedMix): every bed at 0 on a calm clear afternoon on the Arts Quad
      const A = await import("/src/audio/ambient.ts");
      const calmScene = { x: -35, z: -260, heading: 0, surface: "grass", look: { night: 0, season: 2, snow: 0 }, windMs: 2, raining: false, indoors: false, indoorCrowd: 0, nearPlayers: 0, lampDist: 99, clock: { h: 14.5, dow: 2 }, tower: { dist: 300, dir: 0 } };
      out.__calm = Object.values(A.bedMix(calmScene, 30)).map((v) => v.gain);
      out.ui = await render(3, (ctx, dst) => { ["click", "open", "close", "toast"].forEach((k, i) => S.uiBlip(ctx, dst, k, 0.1 + i * 0.6)); });
      return out;
    });
    ok(`offline renders: no page errors (${errors.length})`, errors.length === 0);
    const wav = (file, chs, sr = 48000) => {
      const n = chs[0].length, buf = Buffer.alloc(44 + n * 4);
      buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write("WAVE", 8); buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
      buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 4, 40);
      for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(chs[c][i] * 32767))), 44 + i * 4 + c * 2);
      fs.writeFileSync(file, buf);
    };
    const calmGains = renders.__calm; delete renders.__calm;
    ok(`calm-day bed mix is silent (gains ${JSON.stringify(calmGains)})`, calmGains.every((g) => g === 0));
    for (const [name, chs] of Object.entries(renders)) {
      let peak = 0, sum = 0, clip = 0, n = 0;
      for (const c of chs) for (const v of c) { const a = Math.abs(v); if (a > peak) peak = a; if (a >= 0.999) clip++; sum += v * v; n++; }
      const rms = Math.sqrt(sum / n), f = path.join(out, name + ".wav");
      wav(f, chs);
      ok(`render ${name}: peak ${peak.toFixed(3)}, rms ${rms.toFixed(4)}, clipped ${clip}`, rms > 0.002 && peak > 0.02 && clip === 0 && peak < 0.999);
    }
    await p.close();
  }
  await b.close();
  const fails = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(fails.length ? `\n${fails.length} FAILED:\n  ` + fails.join("\n  ") : "\nALL PASS");
  process.exit(fails.length ? 1 : 0);
})();

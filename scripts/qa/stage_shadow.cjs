#!/usr/bin/env node
/**
 * Minigame STAGE shadow check ("in a lot of the minigames the shadow issue exists").
 * Screen-space AO (post.ts, N8AO; q=high only) used the campus profile (2.2 m radius, intensity 2.4) on every minigame
 * stage, which drew big blotchy dark halos round the player and props on floors and walls of small / indoor stages.
 * Stages now declare `scene.userData.ao` (runner.ts STAGE_AO default: "interior" contact profile; big open stages
 * "outdoor" = moderate; stargazing "off").
 *
 * For every game (dev harness, real runner): Play → wait for gameplay → render the SAME frame (one JS task, no update
 * in between) three ways and diff luminance against AO off:
 *   old  = the campus profile every stage had before (AO_OUTDOOR)
 *   new  = the stage's own profile (what ships)
 * and report the darkened area (> 12 luminance) and the strongly darkened area (> 30) as % of the frame, plus the
 * shadow-casting lights (bias / normalBias / map size) for acne / peter-panning review.
 * Asserts: new strong darkening ≤ --max-strong % (default 1.5) on every stage, and never more than the old profile.
 * Usage: node scripts/qa/stage_shadow.cjs [base=http://localhost:4850] [--only=a,b] [--shots=docs/screens] [--worst=4]
 *   shots: stage-shadow-<key>.png = [old | new | old darkening (magenta) | new darkening] for the worst N stages (old).
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4850").replace(/\/$/, "");
const SHOTS = opt("shots", null), WORST = +opt("worst", 4), MAX_STRONG = +opt("max-strong", 1.5);
const PARAMS = { slope_sled: "&snow=1", dragon_build: "&dragon=1" };
const ALL = ["chimes", "dairy_scoop", "dragon_build", "field_goal", "fish_toss", "lynah_shootout", "prelim", "run_400", "shelver", "slope_sled", "slope_sprint", "stargazing", "stir_fry", "swim_test", "tcat_catch", "tour_guide"];
const AO_OUTDOOR = { aoRadius: 2.2, distanceFalloff: 1.0, intensity: 2.4, denoiseRadius: 10 }; // = post.ts AO_OUTDOOR

async function stage(browser, key) {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`${base}/dev/activity.html?key=${key}&q=high${PARAMS[key] ?? ""}`, { timeout: 90000 });
    await page.waitForSelector(".ga-intro", { timeout: 90000 });
    await page.waitForTimeout(2500);
    await page.locator('.ga-intro [data-a="play"]').click();
    await page.evaluate(() => { window.__mgEntryHold = 1; }); // land on the gameplay pose at once
    await page.waitForFunction(() => document.querySelector(".ga")?.dataset.state === "play", null, { timeout: 120000 });
    await page.waitForTimeout(2000);
    const r = await page.evaluate(({ OLD }) => {
      const { scene, camera } = window.__mgEntry.stage, pipe = window.__harness.pipe, ao = pipe.ao;
      if (!ao) return { err: "no AO pass (q=high?)" };
      const gl = document.getElementById("game"), w = gl.width, h = gl.height;
      const c2 = document.createElement("canvas"); c2.width = w; c2.height = h; const x = c2.getContext("2d", { willReadFrequently: true });
      const grab = () => { pipe.render(scene, camera, 0); pipe.render(scene, camera, 0); x.drawImage(gl, 0, 0); return x.getImageData(0, 0, w, h); };
      const cfg = ao.configuration, keep = {}; for (const k of Object.keys(OLD)) keep[k] = cfg[k];
      const enabled0 = ao.enabled;
      ao.enabled = false; const OFF = grab();
      ao.enabled = true; Object.assign(cfg, OLD); const A = grab();
      Object.assign(cfg, keep); ao.enabled = enabled0; const B = grab();
      const lum = (D, i) => 0.3 * D.data[i * 4] + 0.59 * D.data[i * 4 + 1] + 0.11 * D.data[i * 4 + 2];
      const stat = (D) => { let dk = 0, strong = 0, sum = 0; for (let i = 0; i < w * h; i++) { const d = lum(OFF, i) - lum(D, i); if (d > 12) { dk++; sum += d; } if (d > 30) strong++; } return { dark: +(100 * dk / (w * h)).toFixed(2), strong: +(100 * strong / (w * h)).toFixed(2), mean: dk ? +(sum / dk).toFixed(1) : 0 }; };
      const map = (D) => { const v = new ImageData(new Uint8ClampedArray(D.data), w, h); for (let i = 0; i < w * h; i++) { const d = lum(OFF, i) - lum(D, i); if (d > 12) { const k = Math.min(1, d / 50); v.data[i * 4] = 255 * k + v.data[i * 4] * (1 - k); v.data[i * 4 + 1] *= 1 - k; v.data[i * 4 + 2] = 255 * k + v.data[i * 4 + 2] * (1 - k); } } return v; };
      // 2×2 sheet: old | new / old darkening | new darkening
      const sheet = document.createElement("canvas"); sheet.width = w * 2 + 6; sheet.height = h * 2 + 6; const s = sheet.getContext("2d"); s.fillStyle = "#111"; s.fillRect(0, 0, sheet.width, sheet.height);
      s.putImageData(A, 0, 0); s.putImageData(B, w + 6, 0); s.putImageData(map(A), 0, h + 6); s.putImageData(map(B), w + 6, h + 6);
      s.font = "bold 18px sans-serif"; s.fillStyle = "#fff"; [["before: campus AO", 0, 0], ["after: stage AO (" + (scene.userData.ao ?? "-") + ")", w + 6, 0], ["before: darkened by AO", 0, h + 6], ["after: darkened by AO", w + 6, h + 6]].forEach(([t, x0, y0]) => { s.fillStyle = "rgba(0,0,0,.6)"; s.fillRect(x0, y0, s.measureText(t).width + 16, 28); s.fillStyle = "#fff"; s.fillText(t, x0 + 8, y0 + 20); });
      const lights = []; scene.traverse((o) => { if (o.isLight && o.castShadow) lights.push({ type: o.type, bias: o.shadow.bias, normalBias: o.shadow.normalBias, map: o.shadow.mapSize.x, frustum: o.shadow.camera.isOrthographicCamera ? +(o.shadow.camera.right - o.shadow.camera.left).toFixed(1) : null }); });
      return { profile: scene.userData.ao ?? null, old: stat(A), now: stat(B), lights, png: sheet.toDataURL("image/png").split(",")[1] };
    }, { OLD: AO_OUTDOOR });
    r.errors = errors;
    return r;
  } catch (e) { return { err: String(e.message || e).slice(0, 200), errors }; }
  finally { await page.close().catch(() => {}); }
}

(async () => {
  const keys = opt("only", null)?.split(",") ?? ALL;
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
  const rows = [];
  for (const k of keys) {
    const r = await stage(browser, k); r.key = k; rows.push(r);
    const fails = [];
    if (r.err) fails.push(r.err);
    else {
      if (r.now.strong > MAX_STRONG) fails.push(`strong AO darkening ${r.now.strong}% > ${MAX_STRONG}%`);
      if (r.now.dark > r.old.dark + 0.5) fails.push("more AO darkening than the old campus profile");
    }
    if (r.errors?.length) fails.push(`page errors: ${r.errors.slice(0, 2).join(" | ")}`);
    r.pass = !fails.length;
    console.log(`${r.pass ? "PASS" : "FAIL"}  ${k.padEnd(15)} ${r.err ? "" : `ao ${String(r.profile).padEnd(8)} darkened ${r.old.dark}% → ${r.now.dark}% · strong ${r.old.strong}% → ${r.now.strong}% · shadow lights ${r.lights.map((l) => `${l.type} bias ${l.bias} nb ${l.normalBias} map ${l.map}${l.frustum ? ` frustum ${l.frustum} m` : ""}`).join("; ") || "none"}`}${fails.length ? `\n      failed: ${fails.join("; ")}` : ""}`);
  }
  await browser.close();
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const r of rows.filter((q) => !q.err).sort((a, b) => b.old.strong - a.old.strong).slice(0, WORST)) {
      const f = path.join(SHOTS, `stage-shadow-${r.key}.png`); fs.writeFileSync(f, Buffer.from(r.png, "base64")); console.log("wrote", f);
    }
  }
  console.log(`\n${rows.filter((r) => r.pass).length}/${rows.length} stages passed.`);
  process.exit(rows.every((r) => r.pass) ? 0 : 1);
})();

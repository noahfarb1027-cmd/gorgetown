#!/usr/bin/env node
/**
 * Promo clips for social (docs/clips/, gitignored): offline, deterministic renders of real gameplay.
 *
 *   node scripts/qa/clips/render.cjs <scene> <16x9|9x16> [--base=http://127.0.0.1:4791] [--keep] [--frames=dir]
 *
 * Needs a frozen QA build with the dev clip hook (main.ts ?clip=1 → client/src/dev/clipdrive.ts), served statically:
 *   (cd client && npx vite build --mode qa --outDir /tmp/clip-dist) && (cd /tmp/clip-dist && python3 -m http.server 4791)
 * The page clock is faked (Playwright page.clock); every recorded frame advances it by exactly 1/30 s and runs the
 * game loop once with that dt, so software GL at ~0.5 fps still yields smooth 30 fps video. Each scene
 * (scripts/qa/clips/scenes/<n>-<slug>.cjs) scripts its own setup, input and camera; this file adds the captions, the
 * 1.5 s end card, a per-frame check that the Haunted House (fac 4716) is never on screen, the poster and the encode.
 * One browser at a time; it refuses to start with < 7 GB available.
 */
const fs = require("fs");
const path = require("path");
const L = require("./lib.cjs");

const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const [sceneName, fmt = "16x9"] = args.filter((a) => !a.startsWith("--"));
const base = opt("base", "http://127.0.0.1:4791");
const ROOT = path.join(__dirname, "../../..");
const OUT = path.join(ROOT, "docs/clips");
const SCRATCH = opt("frames", path.join(require("os").tmpdir(), "gt-clip-frames"));
if (!sceneName || !L.SIZES[fmt]) { console.error("usage: render.cjs <scene> <16x9|9x16>"); process.exit(1); }
const file = fs.readdirSync(path.join(__dirname, "scenes")).find((f) => f.startsWith(sceneName) || f.includes(`-${sceneName}.`));
if (!file) { console.error(`no scene ${sceneName}`); process.exit(1); }
const scene = require(path.join(__dirname, "scenes", file));
const slug = file.replace(/\.cjs$/, "");
const V = fmt === "9x16";
const DRY = +opt("dry", 0); // preview: draw and keep only every DRY-th frame (simulate the rest), no encode

const CSS = `
  .clip-hide-ui #ui > *:not(.clip-keep) { visibility: hidden !important; }
  body.clip-hide-ui > *:not(#game):not(#ui):not(.clip-cap):not(.clip-dim):not(.clip-end):not(.clip-keep):not(script):not(style) { visibility: hidden !important; }
  .clip-hide-ui .clip-only, .clip-hide-ui .clip-only * { visibility: hidden !important; }
  .clip-hide-ui .clip-only .clip-exact, .clip-hide-ui .clip-only .clip-exact *, .clip-hide-ui .clip-exact.clip-only, .clip-hide-ui .clip-exact.clip-only * { visibility: visible !important; }
  .clip-hide-ui .gt-foot, .clip-hide-ui .joy, .clip-hide-ui .gt-fly, .clip-hide-ui .gt-fly-veil { display: none !important; }
  .clip-cap { position: fixed; z-index: 80; pointer-events: none; color: #fff; opacity: 0; ${V ? "left: 72px; right: 190px; bottom: 430px;" : "left: 96px; bottom: 104px; max-width: 900px;"} }
  .clip-cap .k { margin: 0; font: 600 ${V ? 25 : 21}px/1.2 var(--sans); letter-spacing: .2em; text-transform: uppercase; text-shadow: 0 1px 3px rgba(0,0,0,.6), 0 0 18px rgba(0,0,0,.4); }
  .clip-cap .k i { font-style: normal; margin: 0 .5em; opacity: .8; }
  .clip-cap .t { margin: 8px 0 0; font: 400 ${V ? 96 : 80}px/1.0 var(--serif); letter-spacing: -.015em; text-shadow: 0 2px 3px rgba(0,0,0,.45), 0 2px 30px rgba(0,0,0,.45); text-wrap: balance; }
  .clip-cap .s { margin: 14px 0 0; padding-top: 12px; border-top: 1.5px solid rgba(255,255,255,.6); font: 500 ${V ? 32 : 27}px/1.35 var(--sans); max-width: ${V ? 24 : 40}ch; text-shadow: 0 1px 3px rgba(0,0,0,.65), 0 0 16px rgba(0,0,0,.4); }
  .clip-cap .s:empty { display: none; }
  .clip-dim { position: fixed; inset: 0; z-index: 90; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at 50% 50%, rgba(7,9,13,.55), rgba(7,9,13,.82)); }
  .clip-end { position: fixed; inset: 0; z-index: 91; display: grid; place-items: center; pointer-events: none; opacity: 0; color: #f3efe7; text-align: center; }
  .clip-end > div { width: ${V ? 900 : 760}px; }
  .clip-end .k { font: 600 ${V ? 24 : 17}px/1 var(--sans); letter-spacing: .24em; text-transform: uppercase; opacity: .85; }
  .clip-end .rule { height: 0; border-top: 1px solid rgba(243,239,231,.7); margin: ${V ? 30 : 22}px 0 0; }
  .clip-end .rule2 { height: 4px; border-top: 1px solid rgba(243,239,231,.7); border-bottom: 1px solid rgba(243,239,231,.7); margin: 0 0 ${V ? 28 : 20}px; }
  .clip-end h1 { font: 400 ${V ? 190 : 168}px/1 var(--serif); letter-spacing: -.022em; margin: ${V ? 24 : 18}px 0 ${V ? 28 : 22}px; text-shadow: 0 2px 30px rgba(0,0,0,.35); }
  .clip-end .tag { font: 600 ${V ? 24 : 17}px/1 var(--sans); letter-spacing: .2em; text-transform: uppercase; }
  .clip-end .url { margin-top: ${V ? 48 : 34}px; font: 500 ${V ? 42 : 30}px/1 var(--sans); letter-spacing: .01em; }
`;

(async () => {
  const frames = path.join(SCRATCH, `${slug}-${fmt}`);
  fs.rmSync(frames, { recursive: true, force: true }); fs.mkdirSync(frames, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  const { browser, ctx } = await L.launch(fmt);
  const t0 = Date.now();
  let n = 0, hh = [];
  try {
    const page = await L.enter(ctx, { base, date: scene.date ?? "2026-10-15", hour: scene.hour ?? 17, query: scene.query ?? "", ls: scene.ls ?? {} });
    console.log(`entered in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await page.waitForTimeout(4000); // trees, interiors module, fonts
    await page.evaluate(() => document.fonts.ready);
    // the clock stops here: from now on time moves only a frame at a time
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 500));
    await page.addStyleTag({ content: CSS });
    await page.evaluate(() => {
      document.body.classList.add("clip-hide-ui");
      const cap = document.createElement("div"); cap.className = "clip-cap"; cap.innerHTML = `<p class="k"></p><h2 class="t"></h2><p class="s"></p>`; document.body.appendChild(cap);
      const dim = document.createElement("div"); dim.className = "clip-dim"; document.body.appendChild(dim);
      const end = document.createElement("div"); end.className = "clip-end";
      end.innerHTML = `<div><div class="k">Ithaca, N.Y.</div><div class="rule"></div><h1>Gorge Town</h1><div class="rule2"></div><div class="tag">The whole campus, online</div><div class="url">gorgetowncornellsim.vercel.app</div></div>`;
      document.body.appendChild(end);
      // the clip overlay on the clip clock: captions [{a, b, k, t, s}] (seconds), end card from `endAt`
      window.__clipOv = (t, cfg) => {
        const ease = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
        const c = (cfg.caps || []).find((q) => t >= q.a - 0.5 && t < q.b + 0.5);
        if (c && cap.dataset.id !== c.t) { cap.dataset.id = c.t; cap.querySelector(".k").innerHTML = (c.k || "").split("/").map((s) => s.trim()).join("<i>/</i>"); cap.querySelector(".t").textContent = c.t; cap.querySelector(".s").textContent = c.s || ""; }
        const a = c ? ease(Math.min((t - c.a + 0.5) / 0.5, (c.b + 0.5 - t) / 0.5)) : 0;
        cap.style.opacity = a.toFixed(3); cap.style.transform = `translateY(${((1 - a) * 8).toFixed(1)}px)`;
        const e = ease((t - cfg.endAt) / 0.5), e2 = ease((t - cfg.endAt - 0.12) / 0.5);
        dim.style.opacity = e.toFixed(3); end.style.opacity = e2.toFixed(3); end.style.transform = `translateY(${((1 - e2) * 10).toFixed(1)}px)`;
        document.body.classList.toggle("clip-ending", e > 0);
      };
    });

    const cfg = { caps: (typeof scene.caps === "function" ? scene.caps(fmt) : scene.caps) || [], endAt: 0 };
    let tClip = 0;
    const K = {
      page, fmt, V, L, slug,
      /** Evaluate in the page with the clip API as G. */
      ev: (fn, arg) => page.evaluate(fn, arg),
      /** Unrecorded game time (sub-steps of 1/30 s; every `every`-th one drawn so streaming and GPU uploads keep up). */
      async sim(sec, { every = 4, before = null } = {}) { const n = Math.round(sec * L.FPS); for (let i = 0; i < n; i++) await L.frame(page, 1 / L.FPS, { render: i % every === every - 1 || i === n - 1, before }); },
      /** Wait for near-detail streaming to settle (drawing as it goes). */
      async settle(max = 240) { for (let i = 0; i < max; i++) { const p = await page.evaluate(() => window.__gtClip.game.pending()); if (!p && i > 20) break; await L.frame(page, 1 / L.FPS, { render: i % 2 === 1 }); } },
      /** One recorded frame: `speed` game seconds per clip frame (sub-stepped at 1/30), `before` runs ahead of each sub-step. */
      async rec({ speed = 1, before = null } = {}) {
        const subs = Math.max(1, Math.round(speed)), skip = DRY && n % DRY !== 0;
        for (let s = 0; s < subs; s++) await L.frame(page, (speed / subs) / L.FPS, { render: !skip && s === subs - 1, before });
        if (skip) { n++; tClip = n / L.FPS; return; }
        const v = await page.evaluate(([t, cfg, HH]) => { window.__clipOv(t, cfg); return window.__gtClip.game.inView(HH); }, [tClip, cfg, L.HH]);
        if (v.visible && !scene.indoor) hh.push({ n, dist: Math.round(v.dist), ndc: v.ndc });
        await L.shot(page, frames, n);
        if (scene.poster != null && Math.abs(tClip - scene.poster) < 0.5 / L.FPS) await page.screenshot({ path: path.join(OUT, `${slug}-${fmt}.png`) });
        if (n % 30 === 0) console.log(`  frame ${n} ${tClip.toFixed(2)} s · ${((Date.now() - t0) / 60000).toFixed(1)} min${v.visible ? ` · fac 4716 in frustum (${Math.round(v.dist)} m)` : ""}`);
        n++; tClip = n / L.FPS;
      },
      get t() { return tClip; },
      key: (code, down = true) => (down ? page.keyboard.down(code) : page.keyboard.up(code)),
      async press(code) { await page.keyboard.down(code); await L.frame(page); await page.keyboard.up(code); },
      /** Keep exactly these elements (and their contents): the rest of a shared HUD container stays hidden. */
      keepExact: (sel) => page.evaluate((sel) => { for (const e of document.querySelectorAll(sel)) { e.classList.add("clip-exact"); let x = e; while (x && x.parentElement && x.parentElement.id !== "ui" && x.parentElement !== document.body) x = x.parentElement; if (x) x.classList.add("clip-keep", "clip-only"); } }, sel),
      keep: (sel) => page.evaluate((sel) => { for (const e of document.querySelectorAll(sel)) { let x = e; while (x && x.parentElement && x.parentElement.id !== "ui" && x.parentElement !== document.body) x = x.parentElement; if (x) x.classList.add("clip-keep"); } }, sel),
    };
    await scene.setup(K);
    // vertical: the same shot through a taller lens (a scene's `vfov`, vertical degrees), so the subject keeps its
    // place and the frame gains sky and ground instead of losing the sides
    if (V && scene.vfov) await page.evaluate((f) => { const G = window.__gtClip.game, cam = G.cam; if (cam) G.cam = (c, t) => { cam(c, t); if (c.fov !== f) { c.fov = f; c.updateProjectionMatrix(); } }; }, scene.vfov);
    const total = Math.round(scene.seconds * L.FPS), endFrames = Math.round(1.5 * L.FPS);
    cfg.endAt = (total - endFrames) / L.FPS;
    console.log(`recording ${total} frames (${scene.seconds} s, end card from ${cfg.endAt.toFixed(2)} s)`);
    await scene.record(K, total);
    while (n < total) await K.rec(scene.tail ? { before: scene.tail } : {}); // the scene ran short: hold under the end card
  } finally { await browser.close(); }
  if (DRY) { console.log(`preview frames in ${frames}`); if (hh.length) console.log(`✗ fac 4716 in the frustum: ${JSON.stringify(hh.slice(0, 8))}`); return; }
  const out = path.join(OUT, `${slug}-${fmt}.mp4`);
  let size = L.encode(frames, out, { maxrate: opt("maxrate", "7M") });
  if (size > 14.5e6) size = L.encode(frames, out, { maxrate: "5M" });
  console.log(`✓ ${path.relative(ROOT, out)} · ${n} frames · ${(size / 1e6).toFixed(1)} MB · ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  if (hh.length) console.log(`✗ fac 4716 in the frustum on ${hh.length} frames: ${JSON.stringify(hh.slice(0, 8))}`);
  else console.log("✓ fac 4716 never in the frustum");
  if (!args.includes("--keep")) fs.rmSync(frames, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });

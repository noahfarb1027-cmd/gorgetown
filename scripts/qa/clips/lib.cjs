// Shared kit for the promo clip renders (scripts/qa/clips/render.cjs): one headless Chromium on software GL, the page's
// clock faked (Playwright page.clock) and the game stepped by exactly one frame at a time through the dev-only
// __gtClip.game hook (client/src/dev/clipdrive.ts), each frame screenshotted, then encoded with ffmpeg.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const FPS = 30;
const SIZES = { "16x9": { width: 1920, height: 1080 }, "9x16": { width: 1080, height: 1920 } };
const HH = "4716"; // never on screen

function memAvailGB() { const m = /MemAvailable:\s+(\d+)/.exec(fs.readFileSync("/proc/meminfo", "utf8")); return m ? +m[1] / 1048576 : os.freemem() / 2 ** 30; }

async function launch(fmt, { minGB = 7 } = {}) {
  const avail = memAvailGB();
  if (avail < minGB) throw new Error(`only ${avail.toFixed(1)} GB available (< ${minGB}): not launching a browser`);
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--js-flags=--max-old-space-size=3072"] });
  const ctx = await browser.newContext({ viewport: SIZES[fmt], deviceScaleFactor: 1 });
  return { browser, ctx };
}

/** Into the open world with the clip hook: fake clock from the first script, settings via localStorage. */
async function enter(ctx, { base, date = "2026-10-15", hour = 17, query = "", ls = {}, clockStart } = {}) {
  const t0 = clockStart ?? new Date(`${date}T${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.round((hour % 1) * 60)).padStart(2, "0")}:00-04:00`);
  await ctx.clock.install({ time: t0 });
  await ctx.addInitScript((ls) => {
    try {
      for (const [k, v] of Object.entries({ gt_look_set: "1", gt_story_hint: "1", gt_onboard: "done", gt_muted: "1", gt_ow_name: "Big Red", ...ls })) localStorage.setItem(k, v);
    } catch { /* ignore */ }
  }, ls);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 240)));
  page.on("console", (m) => { if (m.type() === "error") console.log("[console]", m.text().slice(0, 200)); });
  const q = `play=open&clip=1&intro=0&q=high&wx=clear&date=${date}&hour=${hour}${query ? "&" + query : ""}`;
  await page.goto(`${base}/?${q}`, { timeout: 180000 });
  await page.waitForFunction(() => window.__gtClip && window.__gtClip.game, null, { timeout: 900000, polling: 1000 });
  return page;
}

/** One frame of clip time: fake clock forward (timers, rAF users), the game loop once, CSS animations on the same clock. */
let carry = 0;
async function frame(page, dt = 1 / FPS, { render = true, before = null, after = null } = {}) {
  carry += dt * 1000; const ms = Math.floor(carry); carry -= ms;
  if (ms > 0) await page.clock.runFor(ms);
  return page.evaluate(([dt, render, before, after]) => {
    const G = window.__gtClip.game;
    if (before) (0, eval)(before)(G, dt);
    G.step(dt, { render });
    G.stepAnims(dt * 1000);
    return after ? (0, eval)(after)(G, dt) : null;
  }, [dt, render, before, after]);
}

async function settle(page, n = 30, dt = 1 / FPS) { for (let i = 0; i < n; i++) await frame(page, dt, { render: i % 3 === 2 }); }

async function shot(page, dir, i) {
  const f = path.join(dir, `f${String(i).padStart(4, "0")}.jpg`);
  await page.screenshot({ path: f, type: "jpeg", quality: 94 });
  return f;
}

function encode(dir, out, { maxrate = "7M" } = {}) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  execFileSync("/usr/bin/ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(dir, "f%04d.jpg"),
    "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-maxrate", maxrate, "-bufsize", "14M", "-pix_fmt", "yuv420p", "-profile:v", "high",
    "-movflags", "+faststart", "-an", out], { stdio: "inherit" });
  return fs.statSync(out).size;
}

module.exports = { FPS, SIZES, HH, memAvailGB, launch, enter, frame, settle, shot, encode };

#!/usr/bin/env node
// Offline render of the title flyover (client/src/title/flyover.ts) to PNG frames, for a social video clip.
// Needs a dev / QA build (the ?clip=1 hook, main.ts __gtClip): every frame advances the title clocks by exactly 1/FPS
// and draws once, so software GL at ~2 fps still yields smooth 30 fps motion. The sign-in card is hidden; the shot list,
// durations and an end card are set here at runtime only (shipped timing is untouched).
// Usage: node scripts/qa/clip.cjs <framesDir> [base=http://127.0.0.1:4760] [query]
// Then:  ffmpeg -framerate 30 -i <framesDir>/f%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 -preset slow -movflags +faststart out.mp4
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const [dir, base = "http://127.0.0.1:4760", query = "flyover=1&clip=1&intro=0&q=high&wx=clear&date=2026-10-15&hour=17.2"] = process.argv.slice(2);
if (!dir) { console.error("usage: clip.cjs <framesDir> [base] [query]"); process.exit(1); }
fs.mkdirSync(dir, { recursive: true });
const FPS = 30, TOTAL = 450;
// [title (as captioned in flyover.ts), seconds shown (excluding fades), where in the shipped dolly to start (0–1)]
const PLAN = (process.env.CLIP_PLAN || "Sage Chapel:2.5:0.35,Arts Quad:2.1:0.3,Suspension Bridge:2.1:0.35,Libe Slope:6:0.2").split(",").map((s) => { const [t, d, a] = s.split(":"); return { title: t, dur: +d, at: +a }; });
const END_AT = +(process.env.CLIP_END_AT || 12.6); // seconds: the end card fades in over the last shot (which keeps no caption of its own)

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 200)));
  await p.goto(`${base}/?${query}`, { timeout: 180000 });
  await p.addStyleTag({ content: `
    .landing-card { display: none !important; }
    .gt-fly { transition: none !important; zoom: 1.4; }
    .gt-clip-dim { position: fixed; inset: 0; z-index: 5; pointer-events: none; opacity: 0;
      background: radial-gradient(ellipse at 50% 50%, rgba(7,9,13,.5), rgba(7,9,13,.78)); }
    .gt-clip-end { position: fixed; inset: 0; z-index: 6; display: grid; place-items: center; pointer-events: none; opacity: 0; color: #f3efe7; text-align: center; }
    .gt-clip-end > div { width: 760px; }
    .gt-clip-end .k { font: 600 17px/1 var(--sans); letter-spacing: .24em; text-transform: uppercase; opacity: .85; }
    .gt-clip-end .rule { height: 0; border-top: 1px solid rgba(243,239,231,.7); margin: 22px 0 0; }
    .gt-clip-end .rule2 { height: 4px; border-top: 1px solid rgba(243,239,231,.7); border-bottom: 1px solid rgba(243,239,231,.7); margin: 0 0 20px; }
    .gt-clip-end h1 { font: 400 168px/1 var(--serif); letter-spacing: -.022em; margin: 18px 0 22px; text-shadow: 0 2px 30px rgba(0,0,0,.35); }
    .gt-clip-end .tag { font: 600 17px/1 var(--sans); letter-spacing: .2em; text-transform: uppercase; }
    .gt-clip-end .url { margin-top: 34px; font: 500 30px/1 var(--sans); letter-spacing: .01em; }
  ` });
  await p.waitForFunction(() => document.body.classList.contains("gt-live"), null, { timeout: 900000, polling: 1000 });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(2500); // the backdrop photo's cross-fade to the live view

  // the clip's shot list: the shipped shots, re-timed; each shows a slice of its dolly at the shipped camera speed
  const ok = await p.evaluate((PLAN) => {
    const T = window.__gtTitle, all = T.shots, FADES = 0.9 + 0.7;
    const list = PLAN.map((q) => {
      const s = all.find((x) => x.title === q.title);
      if (!s || !s.pose) return null;
      const span = s.dur + FADES, k = (q.dur + FADES) / span;
      return { ...s, dur: q.dur, pose: (u, pos, look) => s.pose(Math.min(1, q.at + u * k), pos, look) };
    });
    if (list.some((x) => !x)) return false;
    T.shots = list; T.i = 0; T.phase = "show"; T.t = 0; T.capFor = -1;
    const dim = document.createElement("div"); dim.className = "gt-clip-dim"; document.body.appendChild(dim);
    const end = document.createElement("div"); end.className = "gt-clip-end";
    end.innerHTML = `<div><div class="k">Ithaca, N.Y.</div><div class="rule"></div><h1>Gorge Town</h1><div class="rule2"></div><div class="tag">The whole campus, online</div><div class="url">gorgetowncornellsim.vercel.app</div></div>`;
    document.body.appendChild(end);
    window.__clipA = 0;
    return true;
  }, PLAN);
  if (!ok) throw new Error("a planned shot was not found");

  // stream every shot in before the first captured frame: visit each one's start and end, settle the world there
  const settle = (n) => p.evaluate((n) => { for (let k = 0; k < n; k++) window.__gtClip.step(0); return window.__gtClip.world.buildings.pendingNear; }, n);
  // and keep fac 4716 out of every shot (it must not be featured): where it lands on screen, if at all
  for (let i = 0; i < PLAN.length; i++) for (const u of [0.02, 0.5, 0.98]) {
    await p.evaluate(([i, u]) => { const T = window.__gtTitle; T.i = i; T.phase = "show"; T.t = T.shots[i].dur * u; }, [i, u]);
    let pend = 1, n = 0; while ((pend = await settle(6)) > 0 && n++ < 3);
    const avoid = await p.evaluate(() => {
      const C = window.__gtClip, b = C.world.buildings.byFac.get("4716")?.[0];
      if (!b) return "not found";
      const v = C.camera.position.clone().set(b.cx, C.world.terrain.heightAt(b.cx, b.cz) + 8, b.cz), d = v.distanceTo(C.camera.position);
      v.project(C.camera);
      return Math.abs(v.x) <= 1.1 && Math.abs(v.y) <= 1.1 && v.z < 1 ? `IN VIEW at ndc ${v.x.toFixed(2)},${v.y.toFixed(2)}, ${d.toFixed(0)} m` : `out of view (${d.toFixed(0)} m)`;
    });
    console.log(`warm ${PLAN[i].title} u=${u}: pendingNear ${pend}; fac 4716 ${avoid}`);
  }
  await p.evaluate(() => { const T = window.__gtTitle; T.i = 0; T.phase = "show"; T.t = 0; T.capFor = -1; T.veilTo(0); });
  await settle(10);

  const t0 = Date.now();
  for (let f = 0; f < TOTAL; f++) {
    const info = await p.evaluate(([f, FPS, END_AT]) => {
      const T = window.__gtTitle, C = window.__gtClip, dt = f === 0 ? 0 : 1 / FPS, time = f / FPS;
      const was = T.i;
      C.step(dt);
      // a new shot under the black: settle its streaming before the veil lifts
      if (T.i !== was) for (let k = 0; k < 8; k++) C.step(0);
      // caption: in when the flyover says so (its CSS transition is real-time, so fade it on the clip clock instead)
      const cap = document.querySelector(".gt-fly");
      const ease = (u) => u * u * (3 - 2 * u);
      let want = cap && !cap.classList.contains("is-out") ? 1 : 0;
      if (time < 0.35 || time >= END_AT || T.i === T.shots.length - 1) want = 0;
      window.__clipA += Math.sign(want - window.__clipA) * Math.min(Math.abs(want - window.__clipA), dt / 0.5);
      if (cap) { const a = ease(window.__clipA); cap.style.opacity = a.toFixed(3); cap.style.transform = `translateY(${((1 - a) * 6).toFixed(2)}px)`; }
      // end card over the last shot
      const e = Math.min(1, Math.max(0, (time - END_AT) / 0.6)), e2 = Math.min(1, Math.max(0, (time - END_AT - 0.15) / 0.6));
      document.querySelector(".gt-clip-dim").style.opacity = ease(e).toFixed(3);
      const end = document.querySelector(".gt-clip-end"); end.style.opacity = ease(e2).toFixed(3); end.style.transform = `translateY(${((1 - ease(e2)) * 10).toFixed(2)}px)`;
      return { shot: T.shots[T.i].title, phase: T.phase, veil: +(document.querySelector(".gt-fly-veil")?.style.opacity ?? 0) };
    }, [f, FPS, END_AT]);
    await p.screenshot({ path: path.join(dir, `f${String(f).padStart(4, "0")}.png`) });
    if (f % 15 === 0) console.log(`frame ${f} ${(f / FPS).toFixed(2)}s ${info.shot} ${info.phase} veil ${info.veil} · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

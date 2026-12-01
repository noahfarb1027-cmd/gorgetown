#!/usr/bin/env node
/**
 * Interior light check ("walking into Klarman Hall everything is dark"): the mean screen luminance of every interior at
 * noon, measured twice — before and after a visit to The Haunted House (fac 4716, whose shader patch darkens its own
 * room) — and fails on a room that is too dark or whose light changed after the Haunted House.
 *
 *   dev mode (default): the QA build's dev page (client/dev/interior.html, src/dev/interior.ts __goto / __lum) through
 *     the game's "high" frame pipeline (?post=1: N8AO → ACES → SMAA), camera at each room's spawn, facing its spawn
 *     heading. Rooms: every bespoke room and every enterable building's entrance room (or --list).
 *   --game: the real game (one page, open world at ?hour=12): __gt.enter() each building of a short list, a screenshot
 *     of the canvas only (HUD hidden), luminance of that; then The Haunted House; then the list again. Covers the host's
 *     own state (main.ts / post.ts: AO profile, avatar, backdrop) that the dev page does not.
 *
 * Usage: node scripts/qa/interior_light.cjs [base=http://localhost:4870] [--game] [--list=2013A,2013:kaufmann,3009]
 *          [--min=60] [--diff=0.12] [--q=high|low] [--json=out.json] [--limit=N]
 *   base serves the QA build: cd client && npx vite build -c vite.qa.config.ts --mode qa --outDir <dir> &&
 *     npx vite preview -c vite.qa.config.ts --outDir <dir> --port 4870 --strictPort
 *   --min   fail a room whose mean luma (0-255, sRGB, Rec.709 weights) is below this (default 20: the darkest real room at noon, A.D. White Library from its spawn, reads ~26; the Haunted House ~3)
 *   --diff  fail a room whose luma after the Haunted House differs from before by more than this fraction (default 0.12)
 * Exit code 0 only if every room passed.
 */
const { chromium } = require("playwright");
const fs = require("fs");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4870").replace(/\/$/, "");
const GAME = args.includes("--game"), HOUR = opt("hour", "12"), MIN = +opt("min", 20), DIFF = +opt("diff", 0.12), Q = opt("q", "high"), LIMIT = +opt("limit", 0);
const LIST = opt("list", GAME ? "2013A,2013,2002,3009,2005,2047" : null);
const HAUNT = "4716";

async function devRun(page) {
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/dev/interior.html?fac=2016&hour=${HOUR}&clean=1${Q === "high" ? "&post=1" : ""}`, { timeout: 180000 });
  await page.waitForFunction(() => window.__ready && window.__goto, null, { timeout: 300000 });
  const jobs = LIST ? LIST.split(",").map((s) => s.split(":")) : await page.evaluate(async () => {
    const d = await fetch("/campus/buildings2.json").then((r) => r.json()).catch(() => fetch("/campus/buildings.json").then((r) => r.json()));
    const list = Array.isArray(d) ? d : d.buildings, seen = new Set(), out = [];
    for (const b of list) { const f = b.fac ?? b.code; if (!f || seen.has(f) || b.kind === "bridge") continue; seen.add(f); out.push([f]); }
    return out;
  });
  // bespoke rooms beyond each building's first (dev page exports none of BESPOKE: the known extra rooms)
  if (!LIST) for (const j of ["2010T:playing", "2010T:belfry", "2020:memorial", "2013:kaufmann", "2047:stacks", "2086:view", "2009:auditorium", "3009:room", "3003:lounge", "2002:lounge", "2003:lecture"]) jobs.push(j.split(":"));
  const run = LIMIT ? jobs.filter((j) => j[0] !== HAUNT).slice(0, LIMIT) : jobs.filter((j) => j[0] !== HAUNT);
  const measure = async ([fac, room]) => {
    try {
      const r = await page.evaluate(async ([f, rm]) => { const h = await window.__goto(f, rm); await new Promise((res) => setTimeout(res, 50)); const sc = window.__handle().scene.userData.mood?.scale; return { ...h, lum: window.__lum(), clamp: !!sc && (sc.day >= 4 || sc.night >= 4) }; }, [fac, room]);
      return r;
    } catch (e) { return { error: String(e).slice(0, 160) }; }
  };
  const res = {};
  const t0 = Date.now();
  for (const [i, j] of run.entries()) {
    res[j.join(":")] = { before: await measure(j) };
    if (i % 25 === 24) console.log(`  before: ${i + 1}/${run.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
  }
  const hh = await measure([HAUNT]);
  // let the house run a while (its per-frame light, scares)
  await page.evaluate(async () => { for (let i = 0; i < 20; i++) { window.__lum(); await new Promise((r) => setTimeout(r, 50)); } });
  console.log(`  The Haunted House: ${hh.lum?.toFixed(1) ?? hh.error}`);
  for (const [i, j] of run.entries()) {
    res[j.join(":")].after = await measure(j);
    if (i % 25 === 24) console.log(`  after: ${i + 1}/${run.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
  }
  return { res, errors, haunted: hh.lum };
}

async function gameRun(page) {
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/?hour=${HOUR}&wx=clear&q=${Q}&intro=0`, { timeout: 120000 });
  await page.evaluate(() => localStorage.setItem("gt_look_set", "1"));
  await page.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
  if (await page.locator("button#no").count()) await page.click("button#no"); else if (await page.locator("button#open").count()) await page.click("button#open");
  await page.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 200000 });
  await page.waitForTimeout(3000);
  if (await page.locator(".gt-creator-card").waitFor({ timeout: 15000 }).then(() => true).catch(() => false)) await page.locator('.gt-creator-card [data-a="done"]').click();
  const lum = async () => {
    await page.addStyleTag({ content: "*{visibility:hidden!important} canvas{visibility:visible!important}" });
    await page.waitForTimeout(400);
    const buf = await page.screenshot();
    const v = await page.evaluate(async (b64) => {
      const img = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
      const c = new OffscreenCanvas(img.width, img.height), g = c.getContext("2d"); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data; let s = 0, n = 0;
      for (let i = 0; i < d.length; i += 16) { s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
      for (const st of document.querySelectorAll("style")) if (st.textContent.startsWith("*{visibility:hidden")) st.remove();
      return s / n;
    }, buf.toString("base64"));
    return v;
  };
  const measure = async ([fac, room]) => {
    try {
      if (room) await page.evaluate(([f, r]) => window.__gt.room(f, r), [fac, room]); else await page.evaluate((f) => { window.__gt.enter(f); }, fac);
      await page.waitForFunction(() => window.__gt.inside() && !window.__gt.doors().transit, null, { timeout: 120000 });
      await page.waitForTimeout(3000);
      const ins = await page.evaluate(() => window.__gt.inside());
      const v = await lum();
      await page.evaluate(() => window.__gt.exit());
      await page.waitForFunction(() => !window.__gt.inside() && !window.__gt.doors().transit, null, { timeout: 30000 });
      await page.waitForTimeout(1200);
      return { id: ins.id, title: ins.title, lum: v };
    } catch (e) { return { error: String(e).slice(0, 160) }; }
  };
  const run = LIST.split(",").map((s) => s.split(":")).filter((j) => j[0] !== HAUNT), res = {};
  for (const j of run) res[j.join(":")] = { before: await measure(j) };
  const hh = await measure([HAUNT]);
  console.log(`  The Haunted House: ${hh.lum?.toFixed(1) ?? hh.error}`);
  for (const j of run) res[j.join(":")].after = await measure(j);
  return { res, errors, haunted: hh.lum };
}

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await b.newPage({ viewport: GAME ? { width: 960, height: 600 } : { width: 480, height: 300 } });
  console.log(`interior light (${GAME ? "game" : "dev page"}, q=${Q}, hour ${HOUR}): min luma ${MIN}, max change after the Haunted House ${Math.round(DIFF * 100)}%`);
  const { res, errors, haunted } = GAME ? await gameRun(page) : await devRun(page);
  await b.close();
  let bad = 0; const rows = [];
  for (const [k, r] of Object.entries(res)) {
    const a = r.before?.lum, c = r.after?.lum, why = [];
    if (r.before?.error || r.after?.error) why.push(`error ${r.before?.error ?? r.after?.error}`);
    else {
      if (a < MIN) why.push(`dark (${a.toFixed(1)} < ${MIN})`);
      if (Math.abs(c - a) > DIFF * Math.max(a, 1)) why.push(`changed after the Haunted House (${a.toFixed(1)} → ${c.toFixed(1)})`);
    }
    rows.push({ room: k, id: r.before?.id, title: r.before?.title, before: a && +a.toFixed(1), after: c && +c.toFixed(1), clamp: r.before?.clamp, fail: why });
    if (why.length) { bad++; console.log(`✗ ${k.padEnd(16)} ${String(r.before?.title ?? "").slice(0, 34).padEnd(34)} ${why.join("; ")}`); }
  }
  rows.sort((p, q) => (p.before ?? 0) - (q.before ?? 0));
  console.log("darkest rooms (before / after the Haunted House):");
  for (const r of rows.slice(0, 12)) console.log(`  ${r.room.padEnd(16)} ${String(r.title ?? "").slice(0, 34).padEnd(34)} ${r.before} / ${r.after}${r.clamp ? "  (bake too dim for its mood: light normalisation clamped)" : ""}`);
  const sel = rows.filter((r) => /^(2013A|2013|2002|3009)(:|$)/.test(r.room));
  if (sel.length) { console.log("reference rooms:"); for (const r of sel) console.log(`  ${r.room.padEnd(16)} ${String(r.title ?? "").slice(0, 34).padEnd(34)} ${r.before} / ${r.after}`); }
  console.log(`The Haunted House: ${haunted?.toFixed?.(1)}   page errors: ${errors.length}${errors.length ? " — " + errors.slice(0, 3).join(" | ").slice(0, 300) : ""}`);
  if (opt("json", null)) fs.writeFileSync(opt("json"), JSON.stringify(rows, null, 1));
  console.log(bad ? `FAIL: ${bad}/${rows.length} rooms` : `PASS: ${rows.length} rooms`);
  process.exit(bad || errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

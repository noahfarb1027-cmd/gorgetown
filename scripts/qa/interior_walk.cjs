#!/usr/bin/env node
/**
 * Interior walk test: drives the dev page's walk test (client/dev/interior.html, client/src/dev/interior.ts walkTest)
 * in both modes and fails on any room with a problem:
 *   ?walktest=spec  every room of every spec'd building (data/interiors → /campus/interiors.json: entry + r<i>; bespoke + s<i>)
 *   ?walktest=1     the default list (bespoke rooms, default facilities, templates, kinds, dorm templates)
 * Per room the page runs random-walk bots with the player's own collision and a flood fill from the spawn; a room FAILS if
 * it threw while building, or a bot stood inside furniture (inside), under low geometry (under), off the floor plan
 * (outside) or over a void (void), or an exit can't be reached from the spawn.
 *
 * Usage: node scripts/qa/interior_walk.cjs [base=http://localhost:4174] [--modes=spec,1] [--list=2013,kind:lab] [--parts=1] [--timeout=S] [--json=out.json] [--verbose]
 *   base must serve the QA build (client/vite.qa.config.ts → dev/interior.html), e.g.
 *     cd client && npx vite build -c vite.qa.config.ts --outDir /tmp/gt-qa && npx vite preview -c vite.qa.config.ts --outDir /tmp/gt-qa --port 4391 --strictPort &
 *   --modes    which walk tests to run: spec (or a slice spec:<from>-<to>) and/or 1 (default spec,1)
 *   --list     instead: one dev-page room list (e.g. 2013,2047:stacks,kind:lab,dorm:gothic)
 *   --parts=N  split each mode over N pages in parallel (the dev page's ?parts=&part=; default 1, software GL is slow)
 *   --timeout  give up on a page after S seconds (default 5400)
 *   --json     write every room's raw result
 *   --verbose  print every room, not only the failing ones
 * Exit code 0 only if every room passed and every page finished.
 */
const { chromium } = require("playwright");
const fs = require("fs");

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4174").replace(/\/$/, "");
const MODES = opt("list", null) ? [opt("list")] : opt("modes", "spec,1").split(",").filter(Boolean);
const PARTS = Math.max(1, +opt("parts", 1)), TIMEOUT = +opt("timeout", 5400) * 1000, JSON_OUT = opt("json", null), VERBOSE = flag("verbose");
const NAME = { spec: "spec", 1: "default", all: "default" };

/** Why a room failed ([] = passed). */
function problems(r) {
  if (r.error) return [`error: ${r.error.slice(0, 200)}`];
  const p = [];
  for (const k of ["inside", "under", "outside", "void"]) if (r[k]) p.push(`${k} ${r[k]}`);
  const lost = (r.exits || []).filter((e) => !e.reach);
  if (lost.length) p.push(`unreachable exit${lost.length > 1 ? "s" : ""} ${lost.map((e) => `${e.to}@${e.at.join(",")}`).join(" ")}`);
  return p;
}

async function runPage(browser, mode, part) {
  const page = await browser.newPage({ viewport: { width: 320, height: 200 } }); // the walk test only needs the collision space
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const q = new URLSearchParams({ walktest: mode });
  if (PARTS > 1) { q.set("parts", String(PARTS)); q.set("part", String(part)); }
  const tag = `${NAME[mode] ?? mode}${PARTS > 1 ? ` ${part + 1}/${PARTS}` : ""}`;
  const t0 = Date.now();
  let rooms = [], finished = false, note = "";
  try {
    await page.goto(`${base}/dev/interior.html?${q}`, { timeout: 180000 });
    let lastLog = 0;
    while (Date.now() - t0 < TIMEOUT) {
      const s = await page.evaluate(() => ({ n: Array.isArray(window.__walk) ? window.__walk.length : 0, done: !!window.__walkDone }));
      if (s.done) { finished = true; break; }
      if (Date.now() - lastLog > 60000) { lastLog = Date.now(); console.log(`  [${tag}] ${s.n} rooms walked (${Math.round((Date.now() - t0) / 1000)}s)`); }
      await new Promise((r) => setTimeout(r, 2000));
    }
    rooms = await page.evaluate(() => (Array.isArray(window.__walk) ? window.__walk : []));
    if (!finished) note = `timed out after ${Math.round(TIMEOUT / 1000)}s`;
  } catch (e) { note = String(e.message || e).split("\n")[0]; try { rooms = await page.evaluate(() => (Array.isArray(window.__walk) ? window.__walk : [])); } catch { /* page gone */ } }
  await page.close().catch(() => {});
  return { mode, part, tag, rooms, finished, note, errors, secs: Math.round((Date.now() - t0) / 1000) };
}

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  console.log(`interior walk test @ ${base}: ${MODES.map((m) => NAME[m] ?? m).join(" + ")}${PARTS > 1 ? `, ${PARTS} pages per mode` : ""}`);
  const summary = [], raw = {};
  let ok = true;
  for (const mode of MODES) {
    const pages = await Promise.all(Array.from({ length: PARTS }, (_, k) => runPage(browser, mode, k)));
    const rooms = pages.flatMap((p) => p.rooms), failed = [];
    for (const r of rooms) {
      const why = problems(r);
      if (why.length) failed.push({ r, why });
      if (VERBOSE || why.length) console.log(`${why.length ? "FAIL" : "PASS"}  ${(NAME[mode] ?? mode).padEnd(7)} ${String(r.room).padEnd(22)} ${String(r.title ?? "").slice(0, 34).padEnd(34)} ${why.length ? why.join("; ") : `cells ${r.cells} tris ${r.tris}`}`);
      if (why.length) for (const v of (r.sample || []).slice(0, 3)) console.log(`        ${v.kind} at ${v.at.join(",")}${v.what ? ` (${v.what})` : ""}`);
    }
    for (const p of pages) {
      if (!p.finished) { ok = false; console.log(`FAIL  ${p.tag}: page did not finish (${p.note || "?"}) after ${p.rooms.length} rooms`); }
      for (const e of p.errors.slice(0, 3)) { ok = false; console.log(`FAIL  ${p.tag}: page error ${e.slice(0, 200)}`); }
    }
    if (failed.length) ok = false;
    const secs = Math.max(...pages.map((p) => p.secs));
    summary.push({ mode: NAME[mode] ?? mode, rooms: rooms.length, failing: failed.length, secs });
    raw[mode] = rooms;
    console.log(`${failed.length ? "FAIL" : "PASS"}  ${NAME[mode] ?? mode}: ${rooms.length - failed.length}/${rooms.length} rooms clean (${secs}s)`);
  }
  await browser.close();
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(raw, null, 1));
  const total = summary.reduce((s, m) => s + m.rooms, 0), failing = summary.reduce((s, m) => s + m.failing, 0);
  console.log(`\n${summary.map((m) => `${m.rooms} ${m.mode} rooms`).join(" + ")} = ${total} rooms, ${failing} failing.`);
  process.exit(ok && failing === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

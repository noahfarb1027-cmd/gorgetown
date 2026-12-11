// One-pass bug hunt in the real game (QA build): launch every activity with __gt.play(key) next to its marker, Play,
// let it run ~15 s, pause → leave, and record page errors, console errors, a runner that never releases (runner.busy
// stuck), NaN in the activity's QA snapshot (window.__act) and NaN / moved player positions afterwards.
// Usage: node scripts/qa/play_all_world.cjs [base=http://localhost:4840] [--only=a,b]   (a `vite build -c vite.qa.config.ts --mode qa` build)
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4840").replace(/\/$/, "");
const only = (args.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const ALL = ["chimes", "dairy_scoop", "dragon_build", "field_goal", "fish_toss", "lynah_shootout", "prelim", "run_400", "shelver", "slope_sled", "slope_sprint", "stargazing", "stir_fry", "swim_test", "tcat_catch", "tour_guide"];
const IGNORE = /Failed to load resource|WebSocket|ERR_CONNECTION|net::|favicon/i;
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 900, height: 560 } });
  p.setDefaultTimeout(120000);
  let errs = []; p.on("pageerror", (e) => errs.push("pageerror: " + e.message)); p.on("console", (m) => { if (m.type() === "error" && !IGNORE.test(m.text())) errs.push("console: " + m.text().slice(0, 300)); });
  let fails = 0; const ok = (k, v, info = "") => { if (!v) fails++; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&enc=0&story=0&nodisc&life=0", { timeout: 120000 });
  await p.evaluate(() => localStorage.clear()); await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no");
  ok("world up", await p.waitForFunction(() => window.__gt?.runner && window.__gt.markerSpots().length > 0, null, { timeout: 300000, polling: 2000 }).then(() => true).catch(() => false));
  ok("no errors while loading", errs.length === 0, errs.slice(0, 3).join(" | ")); errs = [];
  const spots = Object.fromEntries((await p.evaluate(() => window.__gt.markerSpots())).map((s) => [s.key, s]));
  const keys = (only.length ? only : [...new Set([...ALL, ...Object.keys(spots)])]).filter((k) => k !== "waterfall_run");
  const state = () => p.evaluate(() => document.querySelector(".ga")?.dataset.state ?? "none");
  const waitState = (re, ms) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector(".ga")?.dataset.state ?? "none"), re, { timeout: ms, polling: 500 }).then(() => true).catch(() => false);
  for (const k of keys) {
    errs = [];
    const s = spots[k];
    if (s) await p.evaluate(([x, z]) => window.__gt.tp(x + 3, z + 3), [s.x, s.z]);
    const before = await p.evaluate(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
    await p.evaluate((key) => { window.__playDone = false; window.__gt.play(key).then(() => (window.__playDone = true), (e) => { window.__playDone = true; console.error("play rejected", e?.message ?? e); }); }, k);
    const intro = await waitState("intro|count|play|enter", 90000);
    const why = intro ? "" : await p.evaluate(() => document.querySelector(".ga")?.innerText?.slice(0, 120) ?? document.querySelector(".toast,.hud-toast")?.textContent ?? "");
    let played = false, nan = [];
    if (intro) {
      await p.keyboard.press("Enter");
      played = await waitState("^(play|count|enter)$", 120000);
      await p.waitForTimeout(15000);
      nan = await p.evaluate(() => { const bad = []; const walk = (o, path, d) => { if (d > 3 || !o || typeof o !== "object") return; for (const [kk, v] of Object.entries(o)) { if (typeof v === "number" && !Number.isFinite(v)) bad.push(path + kk); else if (typeof v === "object") walk(v, path + kk + ".", d + 1); } }; walk(window.__act, "", 0); return bad.slice(0, 5); });
    }
    const st = await state();
    const off = intro && !played && st === "intro" ? await p.evaluate(() => document.querySelector(".ga")?.innerText ?? "") : "";
    // leave: Escape pauses (play/count/enter) → Escape cancels; Escape on an intro/results card leaves
    for (let i = 0; i < 4 && (await p.evaluate(() => window.__gt.runner.busy)); i++) { await p.keyboard.press("Escape"); await p.waitForTimeout(2500); }
    const released = await p.waitForFunction(() => !window.__gt.runner.busy && window.__playDone, null, { timeout: 60000, polling: 500 }).then(() => true).catch(() => false);
    const after = await p.evaluate(() => ({ x: window.__gt.player.pos.x, y: window.__gt.player.pos.y, z: window.__gt.player.pos.z }));
    const posOk = [after.x, after.y, after.z].every(Number.isFinite) && Math.hypot(after.x - before.x, after.z - before.z) < 30;
    const unavailable = /next |only |come back|tonight|after dark|week before|snow/i.test(off) && released && !errs.length;
    if (unavailable) { console.log(`– ${k}: not playable now (by design): ${off.replace(/\s+/g, " ").slice(0, 140)}`); continue; }
    ok(`${k}: intro → play → leave`, intro && played && released && posOk && !nan.length && !errs.length,
      `${!intro ? `no intro: ${why}` : !played ? `never reached play (state ${st})` : `state@15s ${st}`}${released ? "" : " RUNNER STUCK"}${posOk ? "" : ` player ${JSON.stringify(after)}`}${nan.length ? ` NaN ${nan.join(",")}` : ""}${errs.length ? " " + errs.slice(0, 3).join(" | ") : ""}`);
    if (!released) { await p.evaluate(() => window.__gt.runner.cancel?.()); await p.waitForTimeout(3000); }
  }
  await b.close(); console.log(fails ? `FAIL ${fails}` : "ALL PASS"); process.exit(fails ? 1 : 0);
})();

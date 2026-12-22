#!/usr/bin/env node
/**
 * Scooter stations QA (client/src/scooter/): Story Mode e-scooters from stations, Open World's free kick scooter.
 *   story         a Story Mode session (?story=0: the story engine paused, the mode still Story) has stations on real
 *                 racks, 3 scooters each; B / the scooter button never give a free scooter (the button is hidden)
 *   take          E at a station (the real prompt) → riding an e-scooter, the station count drops, the gauge shows
 *   battery       riding drains it by distance (RANGE_M); under 20 % the gauge says low and the top speed drops; at 0
 *                 it rolls to a stop and you step off, the scooter stays there
 *   dock          ride a second scooter to another station: E docks it, the count rises, the ride ends, it charges
 *   return        a scooter left away from a station goes back home after the timeout (test hook: the fleet clock)
 *   persist       the station contents survive a reload
 *   open world    B toggles the kick scooter freely, no stations, no gauge
 *   ?nobattery    no drain
 *   remote        an older client's bike state (MoveMsg.s 7) shows as the scooter, no page error
 *   phone         iPhone-sized screenshots: a station with its take prompt, the battery gauge while riding
 * Usage: node scripts/qa/scooter_stations.cjs [base=http://localhost:4874] [--out=/tmp/...]
 * The game is stepped from the page at 60 Hz (software GL draws ~2 fps: too few frames to drive by wall clock).
 */
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4874").replace(/\/$/, "");
const OUT = opt("out", process.env.GT_QA_OUT || "/tmp/claude-0/qa/scooter"); fs.mkdirSync(OUT, { recursive: true });
const results = {}; const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
const GL = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

/** Into the game on a fresh profile: Story (`story`) or the open world; returns the page. */
async function enter(b, mode, q, ctxOpt = { viewport: { width: 1000, height: 620 } }, keepStorage = null) {
  const ctx = await b.newContext(ctxOpt);
  const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 300)); });
  p.errors = errors;
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0" + q, { timeout: 120000 });
  await p.evaluate((ks) => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); if (ks) for (const [k, v] of Object.entries(ks)) localStorage.setItem(k, v); }, keepStorage);
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#yes, button#no", { timeout: 90000 });
  if (mode === "story") { await p.click("button#yes"); await p.click("button#story"); } else await p.click("button#no");
  await p.waitForFunction(() => window.__gt && window.__gt.scooters && window.__gt.extras, null, { timeout: 240000 });
  // Story: the creator, once
  if (mode === "story") {
    const c = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 30000 }).catch(() => null);
    if (c) await p.evaluate(() => document.querySelector(".gt-creator [data-a=done]")?.click());
    await p.evaluate(() => { window.__qaPop ||= setInterval(() => { document.querySelector(".sy-intro [data-a=go]")?.click(); document.querySelector(".sy-popwrap [data-a=ok]")?.click(); }, 400); });
  }
  await p.waitForTimeout(2500);
  await p.evaluate(() => {
    const g = window.__gt, pl = g.player, I = pl.input, sc = g.scooters;
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    // step the game at 60 Hz; optional autopilot to (x, z) with the joystick (camera-relative: keep the camera behind)
    window.__step = (sec, o = {}) => {
      const n = Math.round(sec * 60); let reached = false, minV = 1e9, maxV = 0;
      for (let i = 0; i < n; i++) {
        if (o.to) {
          const dx = o.to[0] - pl.pos.x, dz = o.to[1] - pl.pos.z, d = Math.hypot(dx, dz);
          if (d < (o.reach ?? 2.5)) { reached = true; I.joy.set(0, 0); if (o.stop) { /* let it roll out */ } else break; }
          else { I.yaw = Math.atan2(dx, dz) + Math.PI; I.joy.set(0, 1); }
        } else if (o.joy) I.joy.set(o.joy[0], o.joy[1]);
        if (o.drainTo != null) sc.qa.drain(Math.max(o.drainTo, (sc.qa.state().bat ?? 0)));
        pl.tick(1 / 60); sc.update(1 / 60);
        const v = Math.hypot(pl.vel.x, pl.vel.z); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
        if (o.until && o.until()) break;
      }
      I.joy.set(0, 0);
      g.net.teleport(pl.pos.x, pl.pos.y, pl.pos.z);
      return { reached, x: pl.pos.x, z: pl.pos.z, v: Math.hypot(pl.vel.x, pl.vel.z), maxV, minV };
    };
    // behind station s (where you take one), facing it
    window.__behind = (s, d = 1.6) => { if (g.inside()) g.travelTo(s.x, s.z); const fx = -Math.sin(s.ry), fz = -Math.cos(s.ry); g.tp(s.x - fx * d, s.z - fz * d); pl.faceToward(s.x, s.z, 0.35); };
    void wrap;
  });
  return p;
}
// two animation frames: the HUD prompt (and its E action) reflects where the last evaluate() put you, not the spot before
const frames = (p) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const promptNow = async (p, re) => {
  await frames(p);
  await p.waitForFunction((src) => { const e = document.querySelector(".gt-prompt"); return !!e && !e.hidden && new RegExp(src, "i").test(e.textContent); }, re.source, { timeout: 20000, polling: 250 }).catch(() => {});
  return p.evaluate(() => { const e = document.querySelector(".gt-prompt"); return e && !e.hidden ? e.textContent : ""; });
};
const st = (p) => p.evaluate(() => window.__gt.scooters.qa.state());

(async () => {
  const b = await chromium.launch({ args: GL });
  try {
    // ───────────── Story Mode ─────────────
    const p = await enter(b, "story", "&story=0");
    await p.waitForFunction(() => window.__gt.scooters.qa.state().ready, null, { timeout: 60000 }).catch(() => {});
    let s = await st(p);
    ok("Story session: stations placed on real racks", s.story && s.stations.length >= 10, `${s.stations.length}: ${s.stations.map((q) => q.name).slice(0, 5).join(", ")}…`);
    ok("3 scooters at every station, 2 free docks", s.stations.every((q) => q.here === 3 && q.free === 2));
    // no free toggle
    await p.mouse.click(500, 300);
    await p.evaluate(() => window.__gt.tp(window.__gt.player.pos.x + 30, window.__gt.player.pos.z + 30)); // away from any station
    await p.keyboard.press("KeyB"); await p.waitForTimeout(300);
    s = await st(p);
    const btnHidden = await p.evaluate(() => { const e = document.querySelector(".scoot-btn"); return !e || getComputedStyle(e).display === "none"; });
    ok("B gives no free scooter in Story Mode", !s.scooter && !s.riding);
    ok("the scooter button is hidden while walking", btnHidden);
    // take one at station A (the real E prompt)
    const A = s.stations[0], Bst = s.stations.reduce((best, q) => { const d = Math.hypot(q.x - A.x, q.z - A.z); return d > 120 && d < 900 && (!best || d < best.d) ? { ...q, d } : best; }, null) || s.stations[1];
    await p.evaluate((a) => window.__behind(a), A);
    await p.evaluate(() => window.__step(0.3));
    const tp = await promptNow(p, /Take a scooter/);
    ok("station prompt: Take a scooter (count · charge)", /Take a scooter \(3 here · \d+%\)/.test(tp), tp);
    // phone-style tap on the prompt (the same button E presses)
    await p.click(".gt-prompt"); await p.waitForTimeout(300);
    s = await st(p);
    const sA1 = s.stations.find((q) => q.id === A.id);
    ok("taking one: riding an e-scooter", s.riding && s.scooter && s.electric, `bat ${s.bat?.toFixed(2)}`);
    ok("station count drops (3 → 2)", sA1.here === 2 && sA1.free === 3);
    // the gauge and the avatar's scooter look update on the next drawn frame (seconds on a GPU-less CI runner): wait for them
    await p.waitForFunction(() => { const a = window.__gt.player.avatar; return /%/.test(window.__gt.scooters.qa.state().gauge ?? "") && a.electric; }, null, { timeout: 20000, polling: 200 }).catch(() => {});
    s = await st(p);
    ok("battery gauge shows while riding", s.gauge && /%/.test(s.gauge), s.gauge);
    const kick = await p.evaluate(() => { const a = window.__gt.player.avatar; return { el: a.electric, net: a.netCode }; });
    ok("rides as an e-scooter (no kick; net state scooter + electric bit)", kick.el && (kick.net & 0x0f) === 3 && (kick.net & 0x20) !== 0, JSON.stringify(kick));
    // ride 200 m: drains ~10 %
    const before = s.bat;
    // a straight open run across the Arts Quad (teleported there while riding; rebase = no "pulled away")
    const quad = () => p.evaluate(() => { const g = window.__gt, B = g.world.buildings, pts = ["2013", "2003", "2004", "2002", "2001", "2007", "2008"].map((f) => B.byFac.get(f)?.[0]).filter(Boolean);
      const cx = pts.reduce((s, q) => s + q.cx, 0) / pts.length, cz = pts.reduce((s, q) => s + q.cz, 0) / pts.length; if (g.inside()) g.travelTo(cx, cz + 40); g.tp(cx, cz + 40); g.player.vel.set(0, 0, 0); g.player.input.yaw = 0; g.scooters.qa.rebase(); });
    await quad();
    const r1 = await p.evaluate(() => window.__step(4.5, { joy: [0, 1] }));
    s = await st(p);
    const usedPct = (before - s.bat) * 100, rode = s.stats.metres;
    ok("battery drains by distance (~5 % per 100 m)", rode > 40 && Math.abs(usedPct - rode / 20) < 1.5, `${rode.toFixed(0)} m → −${usedPct.toFixed(1)} %`);
    ok("top speed on a full battery is the scooter's (≈ 20 m/s)", r1.maxV > 17, `max ${r1.maxV.toFixed(1)} m/s`);
    // low battery: amber gauge, slower
    await quad(); await p.evaluate(() => window.__gt.scooters.qa.drain(0.1));
    const r2 = await p.evaluate(() => window.__step(3, { joy: [0, 1] }));
    s = await st(p);
    ok("under 20 %: gauge warns (low) and the scooter is slower", /low/.test(s.gauge || "") && s.scootK < 0.85 && r2.v < 17, `${s.gauge} · k ${s.scootK.toFixed(2)} · ${r2.v.toFixed(1)} m/s`);
    await p.waitForTimeout(400);
    // phone shot of the gauge later (phone context); here a desktop shot
    await p.screenshot({ path: `${OUT}/desk_battery_low.png` });
    // flat: rolls to a stop, you step off, it stays
    await quad(); await p.evaluate(() => window.__step(1.5, { joy: [0, 1] }));
    await p.evaluate(() => window.__gt.scooters.qa.drain(0.002));
    const r3 = await p.evaluate(() => window.__step(6, { joy: [0, 1], until: () => !window.__gt.scooters.qa.state().riding }));
    s = await st(p);
    const flatOut = s.out.find(() => true);
    ok("at 0 it rolls to a stop and you step off", !s.riding && !s.scooter && s.stats.flat === 1, `speed ${r3.v.toFixed(2)} m/s`);
    ok("the flat scooter stays where it stopped", !!flatOut && Math.hypot(flatOut.x - r3.x, flatOut.z - r3.z) < 2 && flatOut.bat <= 0.01);
    // walk to B, take a fresh one at B and dock it at A? simpler: take at B, ride a little, dock back at B
    await p.evaluate((B) => window.__behind(B), Bst);
    await p.evaluate(() => window.__step(0.3));
    const sB0 = (await st(p)).stations.find((q) => q.id === Bst.id);
    await promptNow(p, /Take a scooter/); await p.keyboard.press("KeyE"); await p.waitForTimeout(300);
    s = await st(p); const sB1 = s.stations.find((q) => q.id === Bst.id);
    ok("E takes one at a second station", s.riding && sB1.here === sB0.here - 1, `${Bst.name}: ${sB0.here} → ${sB1.here}`);
    // ride away 40 m and back to A? Dock at station A (the first one) – it has 3 free docks
    const noDockAtStart = await p.evaluate(() => window.__gt.scooters.prompt() === null);
    ok("no \"Dock\" offer at the station you just took it from", noDockAtStart);
    await p.evaluate((A) => { const g = window.__gt, fx = -Math.sin(A.ry), fz = -Math.cos(A.ry); g.tp(A.x - fx * 2.5, A.z - fz * 2.5); g.scooters.qa.rebase(); }, A);
    await p.evaluate(() => window.__step(0.3));
    const dp = await promptNow(p, /Dock the scooter/);
    ok("riding up to a station: Dock the scooter prompt", /Dock the scooter at/.test(dp), dp);
    const sA2 = (await st(p)).stations.find((q) => q.id === A.id);
    await p.keyboard.press("KeyE"); await p.waitForTimeout(300);
    s = await st(p); const sA3 = s.stations.find((q) => q.id === A.id);
    ok("docking: count rises and the ride ends", !s.riding && !s.scooter && sA3.here === sA2.here + 1, `${A.name}: ${sA2.here} → ${sA3.here}`);
    // the gauge repaints on the next drawn frame; on a GPU-less CI runner one frame can take seconds, so wait for it
    const gaugeOff = await p.waitForFunction(() => !window.__gt.scooters.qa.state().gauge, null, { timeout: 20000, polling: 200 }).then(() => true).catch(() => false);
    ok("gauge hidden after docking", gaugeOff);
    // charging: skip 3 min, the docked scooter is full
    await p.evaluate(() => window.__gt.scooters.qa.skip(3 * 60_000 + 1000));
    s = await st(p);
    ok("docked scooters charge (full after 3 min)", s.stations.find((q) => q.id === A.id).best >= 0.999);
    // the flat one left out: back home after 5 min (already 3 min skipped; skip 2 more)
    const outBefore = s.out.length;
    const homeId = flatOut ? flatOut.home : -1, homeBefore = s.stations.find((q) => q.id === homeId)?.here;
    await p.evaluate(() => window.__gt.scooters.qa.skip(2 * 60_000 + 1000));
    s = await st(p);
    ok("an abandoned scooter returns to its home station after 5 min", outBefore === 1 && s.out.length === 0 && s.stations.find((q) => q.id === homeId)?.here === homeBefore + 1 && s.stats.returned === 1, `out ${outBefore} → ${s.out.length}`);
    // step off anywhere with B: it stays there
    await p.evaluate((B) => window.__behind(B), Bst); await p.evaluate(() => window.__step(0.3));
    await promptNow(p, /Take a scooter/); await p.keyboard.press("KeyE");
    await p.waitForFunction(() => window.__gt.scooters.qa.state().riding, null, { timeout: 20000 }).catch(() => {});
    // ride straight away from the station (an explicit heading: "forward" is camera-relative, and how far the camera has
    // turned after the teleport depends on how many real frames ran), and make sure no dock is in reach before B
    const away = await p.evaluate((B) => {
      const g = window.__gt, fx = -Math.sin(B.ry), fz = -Math.cos(B.ry), P = g.player.pos;
      let r = null;
      for (let k = 0; k < 4; k++) {
        const a = Math.atan2(-fx, -fz) + k * Math.PI / 2, tx = P.x + Math.sin(a) * 40, tz = P.z + Math.cos(a) * 40;
        r = window.__step(2.5, { to: [tx, tz] });
        if (g.scooters.prompt() === null) break;
      }
      return { r, dock: g.scooters.prompt()?.text ?? null };
    }, Bst);
    await p.keyboard.press("KeyB");
    await p.waitForFunction(() => !window.__gt.scooters.qa.state().riding, null, { timeout: 20000 }).catch(() => {});
    s = await st(p);
    ok("B while riding steps off; the scooter stays (out)", !s.riding && s.out.length === 1, `out ${s.out.length}${away.dock ? `, dock in reach: ${away.dock}` : ""}`);
    // persisted across a reload
    await p.evaluate(() => window.__gt.scooters.qa.save());
    const snap = JSON.stringify(s.stations.map((q) => q.here)) + "|" + s.out.length;
    await p.reload({ timeout: 120000 });
    // a reload in the same tab resumes Story Mode (no landing card); older builds ask again
    await p.waitForFunction(() => document.querySelector("button#yes") || (window.__gt && window.__gt.scooters), null, { timeout: 240000 });
    if (await p.locator("button#yes").count()) { await p.click("button#yes"); await p.click("button#story"); }
    await p.waitForFunction(() => window.__gt && window.__gt.scooters && window.__gt.scooters.qa.state().ready, null, { timeout: 240000 }).catch(() => {});
    s = await st(p);
    const snap2 = JSON.stringify(s.stations.map((q) => q.here)) + "|" + s.out.length;
    ok("station contents persist across a reload", snap === snap2, snap2);
    ok("Story: no page errors", p.errors.length === 0, p.errors.slice(0, 2).join(" | "));
    await p.context().close();

    // ───────────── Story Mode orientation: scooters locked until travel opens ─────────────
    // (story_tutorial.cjs plays the orientation; here only the lock reason)
    // ───────────── ?nobattery ─────────────
    const n = await enter(b, "story", "&story=0&nobattery");
    await n.waitForFunction(() => window.__gt.scooters.qa.state().ready, null, { timeout: 60000 }).catch(() => {});
    const sn = await st(n); const N0 = sn.stations[0];
    await n.evaluate((a) => window.__behind(a), N0); await n.evaluate(() => window.__step(0.3));
    await n.evaluate((id) => window.__gt.scooters.qa.takeAt(id), N0.id);
    const nb0 = (await st(n)).bat;
    await n.evaluate(() => window.__step(15, { joy: [0, 1] }));
    const nb = await st(n);
    ok("?nobattery: no drain", nb.nobattery && nb.riding && nb.bat === nb0 && nb.stats.metres === 0, `bat ${nb0} → ${nb.bat}, gauge ${nb.gauge}`);
    await n.context().close();

    // ───────────── Open World ─────────────
    const o = await enter(b, "open", "");
    const so = await st(o);
    ok("Open World: no stations", !so.story && !so.ready && so.stations.length === 0);
    await o.mouse.click(500, 300);
    await o.keyboard.press("KeyB"); await o.waitForTimeout(300);
    const on = await o.evaluate(() => window.__gt.player.input.scooter);
    const r = await o.evaluate(() => window.__step(4, { joy: [0, 1] }));
    await o.keyboard.press("KeyB"); await o.waitForTimeout(300);
    const off = await o.evaluate(() => window.__gt.player.input.scooter);
    const og = await st(o);
    ok("Open World: B toggles the kick scooter freely (no battery)", on && !off && r.maxV > 17 && !og.gauge, `max ${r.maxV.toFixed(1)} m/s`);
    const btn = await o.evaluate(() => { const e = document.querySelector(".scoot-btn"); return !!e && getComputedStyle(e).display !== "none"; });
    ok("Open World: the scooter button is shown", btn);
    // an older client's bike state from a remote: the scooter, no crash
    const rem = await o.evaluate(async () => {
      const g = window.__gt, P = g.player.pos, R = g.net.debugRemote();
      const feed = (s) => R.feed({ x: P.x + 3, y: P.y, z: P.z + 3, ry: 0, a: 4, s, v: 40 });
      feed(7 | 0x20 | 0x40); for (let i = 0; i < 10; i++) { g.net.tick(1 / 60); }
      const a1 = R.avatar ?? [...g.net.remotes.values()].find((q) => q.fake)?.avatar;
      const st1 = a1 ? a1.netState : -1, an1 = a1 ? a1.anim : -1;
      feed(9); for (let i = 0; i < 10; i++) g.net.tick(1 / 60);
      const st2 = a1 ? a1.netState : -1;
      return { st1, an1, st2 };
    }).catch((e) => ({ err: String(e) }));
    ok("remote bike state from an older client: shown as the scooter / standing", rem.st1 === 3 && rem.an1 === 4 && rem.st2 === 1, JSON.stringify(rem));
    ok("Open World: no page errors", o.errors.length === 0, o.errors.slice(0, 2).join(" | "));
    await o.context().close();

    // ───────────── phone screenshots ─────────────
    const ph = await enter(b, "story", "&story=0", { ...devices["iPhone 13"] });
    await ph.waitForFunction(() => window.__gt.scooters.qa.state().ready, null, { timeout: 60000 }).catch(() => {});
    const sp = await st(ph); const P0 = sp.stations.find((q) => /Willard|Uris|Olin/.test(q.name)) || sp.stations[0];
    await ph.evaluate((a) => { window.__behind(a, 3.2); const g = window.__gt; g.player.input.dist = 5; g.player.input.pitch = 0.35; }, P0);
    await ph.evaluate(() => window.__step(0.5));
    const pp = await promptNow(ph, /Take a scooter/);
    await ph.waitForTimeout(1500);
    await ph.screenshot({ path: `${OUT}/phone_station_prompt.png` });
    ok("phone: station take prompt shows", /Take a scooter/.test(pp), pp);
    await ph.evaluate(() => { const e = document.querySelector(".gt-prompt"); e?.click(); });
    await ph.evaluate(() => window.__step(2.5, { joy: [0, 1] }));
    await ph.evaluate(() => window.__gt.scooters.qa.drain(0.62));
    await ph.evaluate(() => window.__step(0.3, { joy: [0, 1] }));
    await ph.waitForTimeout(1500);
    await ph.screenshot({ path: `${OUT}/phone_battery_riding.png` });
    await ph.evaluate(() => window.__gt.scooters.qa.drain(0.12));
    await ph.evaluate(() => window.__step(0.3, { joy: [0, 1] }));
    await ph.waitForTimeout(1500);
    await ph.screenshot({ path: `${OUT}/phone_battery_low.png` });
    const pg = await st(ph);
    ok("phone: gauge shows while riding", !!pg.gauge, pg.gauge);
    const btnOn = await ph.evaluate(() => { const e = document.querySelector(".scoot-btn"); return !!e && getComputedStyle(e).display !== "none"; });
    ok("phone: the scooter button shows while riding (tap = step off)", btnOn);
    ok("phone: no page errors", ph.errors.length === 0, ph.errors.slice(0, 2).join(" | "));
    await ph.context().close();
  } catch (e) { console.log("FAILED:", e); results.crash = false; }
  await b.close();
  const bad = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(`\n${Object.keys(results).length - bad.length}/${Object.keys(results).length} passed${bad.length ? " — failed: " + bad.join("; ") : ""}`);
  console.log("shots:", OUT);
  process.exit(bad.length ? 1 : 0);
})();

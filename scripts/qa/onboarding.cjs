#!/usr/bin/env node
// First-session onboarding bot (client/src/ui/onboarding.ts): fresh storage → "Play open world" (one tap) → creator →
// "Quick Tour" trail appears with pin + card + controls hint → follow it with real keys (W toward the pin, E at the
// minigame marker, Enter to start, Esc out; walk to the landmark; M for the map; B for the scooter) → trail done and
// every control chip gone → reload: no trail → fresh Story Mode player: no trail → phone viewport (390×844, touch):
// trail + touch hint. No page errors anywhere. Screenshots: onboard-*.png (docs/screens only with GT_QA_DOCS=1 — lib/docs.cjs).
// Usage: node scripts/qa/onboarding.cjs [baseUrl=http://127.0.0.1:4431]
const { chromium } = require("playwright");
// screenshots are evidence, not checks: on a GPU-less CI runner one frame can take > 30 s, so allow longer and never fail on it
const shot = (pg, o) => pg.screenshot({ timeout: 90000, ...o }).catch((e) => console.log(`   (screenshot ${o.path} skipped: ${String(e.message).split("\n")[0]})`));
const path = require("path");
const base = process.argv[2] || "http://127.0.0.1:4431";
const shots = require("./lib/docs.cjs").shotsDir("onboarding"); require("fs").mkdirSync(shots, { recursive: true });
const Q = "/?hour=14&wx=clear&q=low&intro=0";
const results = {}; const ok = (k, v) => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k); };
const errors = [];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function newPage(b, opts) {
  const ctx = await b.newContext(opts);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  p.on("console", (m) => { if (m.type() === "error") console.log("[console.error]", m.text().slice(0, 160)); });
  return { ctx, p };
}
/** Landing → open world (or Story Mode) → world. fresh: clear storage first (a brand-new player). A reload in the same
 *  tab goes straight back into the mode it was in (client/src/mode.ts). */
async function enter(p, { fresh, url = Q, mode = "free" }) {
  await p.goto(base + url, { timeout: 180000 });
  if (fresh) { await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await p.reload({ timeout: 180000 }); }
  await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 180000 });
  if (await p.locator("button#no").count()) { if (mode === "story") { await p.click("button#yes"); await p.click("button#story"); } else await p.click("button#no"); } // "Are you at Cornell?" (Yes → Story Mode)
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.onboard, null, { timeout: 400000 });
  log("in world");
}
/** The creator: Story Mode makes one (once); the open world goes straight in (a random look, no creator). */
async function creatorAndMode(p, mode) {
  if (mode !== "story") { log("open world: no creator"); return; }
  await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 120000 });
  await p.waitForTimeout(1500);
  await p.click(".gt-creator [data-a=done]");
  log("creator done", mode);
}
const st = (p) => p.evaluate(() => window.__gt.onboard.state());
const pos = (p) => p.evaluate(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));

/** Walk toward the current goal's pin with W (+Shift) until `until()` or stuck; then a teleport nudge. */
async function walkTo(p, until, { tpOffset = 5, maxMs = 150000 } = {}) {
  const t0 = Date.now(); let best = Infinity, bestAt = Date.now(), walked = 0;
  await p.keyboard.down("ShiftLeft"); await p.keyboard.down("KeyW");
  try {
    while (Date.now() - t0 < maxMs) {
      if (await until()) return { walked: true, ms: Date.now() - t0 };
      const s = await st(p); if (!s.target) break;
      const d = await p.evaluate((t) => { const g = window.__gt, P = g.player.pos, dx = t.x - P.x, dz = t.z - P.z; g.player.input.yaw = Math.atan2(-dx, -dz); return Math.hypot(dx, dz); }, s.target);
      if (d < best - 1) { best = d; bestAt = Date.now(); walked++; }
      if (Date.now() - bestAt > 12000) { log(`stuck at ${Math.round(d)} m — nudging`); break; }
      await p.waitForTimeout(400);
    }
  } finally { await p.keyboard.up("KeyW"); await p.keyboard.up("ShiftLeft"); }
  if (await until()) return { walked: true, ms: Date.now() - t0 };
  const s = await st(p);
  await p.evaluate(({ t, o }) => { const g = window.__gt, P = g.player.pos, dx = P.x - t.x, dz = P.z - t.z, l = Math.hypot(dx, dz) || 1; g.tp(t.x + (dx / l) * o, t.z + (dz / l) * o); }, { t: s.target, o: tpOffset });
  await p.waitForTimeout(4000);
  return { walked: false, ms: Date.now() - t0 };
}

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  // ───────── 1. brand-new desktop player, open world ─────────
  {
    const { ctx, p } = await newPage(b, { viewport: { width: 1280, height: 800 } });
    await enter(p, { fresh: true });
    await creatorAndMode(p, "free");
    ok("trail starts in the open world (no creator: straight in)", await p.waitForFunction(() => window.__gt.onboard.state().trail === "active", null, { timeout: 60000 }).then(() => true).catch(() => false));
    await p.waitForTimeout(2500);
    let s = await st(p);
    ok(`step 1 goal "${s.goal}" with a pin (${s.target?.label})`, s.step === 0 && s.target);
    const spawn = await pos(p);
    const d0 = Math.hypot(s.target.x - spawn.x, s.target.z - spawn.z);
    ok(`nearest minigame marker ${Math.round(d0)} m from spawn (≤ 420 m = 60 s jog)`, d0 <= 420);
    // the controls hint waits for a calm moment (~2.5 s with nothing else up, ui/onboarding.ts CALM) before it shows
    await p.waitForFunction(() => { const k = document.querySelector(".ob-keys"); return k && !k.hidden; }, null, { timeout: 10000, polling: 200 }).catch(() => {});
    const ui = await p.evaluate(() => ({
      card: !document.querySelector(".ob-trail").hidden ? document.querySelector(".ob-trail").innerText : "",
      pin: !document.querySelector(".ob-pin").hidden ? document.querySelector(".ob-pin").innerText : "",
      keys: document.querySelector(".ob-keys") && !document.querySelector(".ob-keys").hidden ? [...document.querySelectorAll(".ob-key:not(.used)")].map((k) => k.innerText.replace(/\s+/g, " ")) : [],
      skip: !!document.querySelector(".ob-trail [data-a=skip]"),
    }));
    log("card:", ui.card.replace(/\s+/g, " "), "| pin:", ui.pin.replace(/\s+/g, " "), "| keys:", ui.keys.join(" · "));
    ok("trail card visible with distance + Skip", /Quick Tour/i.test(ui.card) && / m\b|here/.test(ui.card) && ui.skip);
    ok("on-screen pin visible with distance", /\d+ m|km/.test(ui.pin));
    const ar = await p.evaluate(() => { const a = document.querySelector(".ob-trail .sy-arrow"), pin = document.querySelector(".ob-pin"), m = /rotate\((-?[\d.e-]+)rad\)/.exec(a?.style.transform ?? ""); const r = pin.getBoundingClientRect(); return { rad: m ? +m[1] : null, px: r.left + r.width / 2 - innerWidth / 2, edge: pin.classList.contains("edge") }; });
    log("arrow", ar);
    ok("card arrow points the same side as the pin", ar.rad != null && (Math.abs(ar.px) < 80 || Math.sign(ar.rad) === Math.sign(ar.px)));
    ok("controls hint shows WASD, E, B, M", ui.keys.length === 4 && /W.*A.*S.*D/.test(ui.keys[0]));
    await shot(p, { path: path.join(shots, "onboard-desktop.png") });

    // step 1: walk to the marker, press E at its prompt, Enter to play, then leave
    const w1 = await walkTo(p, async () => p.evaluate(() => /^\s*E?\s*Play:/i.test(document.querySelector(".gt-prompt:not([hidden])")?.innerText ?? "")), { tpOffset: 1.5 });
    log("step 1 walk", w1);
    ok("move chip fades after walking", await p.evaluate(() => !window.__gt.onboard.state().hint?.includes("move")));
    await p.waitForFunction(() => /Play:/i.test(document.querySelector(".gt-prompt:not([hidden])")?.innerText ?? ""), null, { timeout: 30000 }).catch(() => {});
    await p.keyboard.press("KeyE");
    await p.waitForFunction(() => window.__gt.runner.busy, null, { timeout: 60000 }).catch(() => {});
    ok("E chip fades after using E", await p.evaluate(() => !window.__gt.onboard.state().hint?.includes("e")));
    await p.waitForTimeout(2500);
    await p.keyboard.press("Enter");
    ok("step 1 done once the minigame starts", await p.waitForFunction(() => window.__gt.onboard.state().step === 1, null, { timeout: 90000 }).then(() => true).catch(() => false));
    await p.waitForTimeout(3000);
    for (let i = 0; i < 4 && (await p.evaluate(() => window.__gt.runner.busy)); i++) { await p.keyboard.press("Escape"); await p.waitForTimeout(1800); }
    ok("runner released", await p.evaluate(() => !window.__gt.runner.busy));
    await p.waitForTimeout(2000);

    // step 2: the landmark
    s = await st(p); log("step 2:", s.goal, s.target);
    ok(`step 2 goal "${s.goal}" with a pin`, s.step === 1 && s.target);
    await p.waitForTimeout(800);
    await shot(p, { path: path.join(shots, "onboard-desktop-landmark.png") });
    const w2 = await walkTo(p, async () => (await st(p)).step >= 2, { tpOffset: 30 });
    log("step 2 walk", w2);
    ok("step 2 done at the landmark", await p.waitForFunction(() => window.__gt.onboard.state().step >= 2, null, { timeout: 30000 }).then(() => true).catch(() => false));
    await p.waitForTimeout(1500);
    s = await st(p); log("step 3:", s.goal, s.target);
    ok(`step 3 goal "${s.goal}"`, s.step === 2);
    await shot(p, { path: path.join(shots, "onboard-desktop-step3.png") });
    // M: the map (its chip fades), Esc closes it
    await p.keyboard.press("KeyM"); await p.waitForTimeout(2500);
    ok("M chip fades after opening the map", await p.evaluate(() => !window.__gt.onboard.state().hint?.includes("m")));
    await p.keyboard.press("Escape"); await p.waitForTimeout(1500);
    // step 3: B for the scooter
    await p.keyboard.press("KeyB");
    ok("trail done after the scooter", await p.waitForFunction(() => window.__gt.onboard.state().trail === "done", null, { timeout: 30000 }).then(() => true).catch(() => false));
    s = await st(p);
    ok("all control chips used: hint gone", s.hint === null && (await p.evaluate(() => !document.querySelector(".ob-keys") || document.querySelector(".ob-keys").classList.contains("out"))));
    ok("card + pin hidden after the trail", await p.evaluate(() => document.querySelector(".ob-trail").hidden && document.querySelector(".ob-pin").hidden));
    ok("done flag saved", (await p.evaluate(() => localStorage.getItem("gt_onboard"))) === "done");
    await p.keyboard.press("KeyB");
    await p.waitForTimeout(2500);
    await shot(p, { path: path.join(shots, "onboard-desktop-done.png") });

    // reload: no trail, no hint
    await enter(p, { fresh: false });
    await p.waitForTimeout(12000);
    const r = await st(p);
    ok("reload: trail does not come back", r.trail === "done" && (await p.evaluate(() => document.querySelector(".ob-trail").hidden)));
    ok("reload: controls hint does not come back", r.hint === null && (await p.evaluate(() => !document.querySelector(".ob-keys") || document.querySelector(".ob-keys").hidden)));
    ok("reload: no creator / story card", await p.evaluate(() => !document.querySelector(".gt-creator, .sy-scrim")));
    await ctx.close();
  }
  // ───────── 2. brand-new player who picks Story Mode ─────────
  {
    const { ctx, p } = await newPage(b, { viewport: { width: 1280, height: 800 } });
    await enter(p, { fresh: true, mode: "story" });
    await creatorAndMode(p, "story");
    let seen = false;
    for (let i = 0; i < 25; i++) { await p.waitForTimeout(1000); const s = await st(p); if (s.trail === "active" || !(await p.evaluate(() => document.querySelector(".ob-trail").hidden))) seen = true; }
    const s = await st(p);
    ok(`story mode: no Quick Tour trail (trail=${s.trail})`, !seen && s.trail !== "active");
    await shot(p, { path: path.join(shots, "onboard-story-none.png") });
    await ctx.close();
  }
  // ───────── 3. phone viewport, touch ─────────
  {
    const { ctx, p } = await newPage(b, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await enter(p, { fresh: true });
    await creatorAndMode(p, "free");
    ok("phone: trail starts", await p.waitForFunction(() => window.__gt.onboard.state().trail === "active", null, { timeout: 60000 }).then(() => true).catch(() => false));
    await p.waitForTimeout(3000);
    const t = await p.evaluate(() => ({ keys: [...document.querySelectorAll(".ob-key:not(.used)")].map((k) => k.innerText), card: document.querySelector(".ob-trail").getBoundingClientRect().toJSON(), keysBox: document.querySelector(".ob-keys")?.getBoundingClientRect().toJSON(), sw: document.documentElement.scrollWidth }));
    log("phone keys:", t.keys.join(" · "));
    ok("phone: touch hint (joystick / tap / scooter / map)", /joystick/i.test(t.keys.join(" ")) && /scooter/i.test(t.keys.join(" ")) && t.keys.length === 4);
    ok("phone: card and hint fit the screen", t.card.right <= 390 && t.keysBox && t.keysBox.left >= 0 && t.keysBox.right <= 390 && t.sw <= 390);
    await shot(p, { path: path.join(shots, "onboard-phone.png") });
    // skip works
    await p.tap(".ob-trail [data-a=skip]");
    await p.waitForTimeout(1000);
    ok("phone: Skip tour hides the trail and saves it", (await st(p)).trail === "skipped" && (await p.evaluate(() => document.querySelector(".ob-trail").hidden && localStorage.getItem("gt_onboard") === "skipped")));
    await ctx.close();
  }
  ok(`no page errors (${errors.length})`, errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 5).join("\n"));
  await b.close();
  const pass = Object.values(results).every(Boolean);
  console.log(pass ? "PASS" : "FAIL", `${Object.values(results).filter(Boolean).length}/${Object.keys(results).length}`);
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

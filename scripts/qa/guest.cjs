#!/usr/bin/env node
/**
 * Guest-mode QA against a PRODUCTION build (real sign-in card, real Supabase config, real game-server URL):
 *   sign-in card → "Explore as a guest" → world → walk (real keys) → enter a building by its door → fast travel
 *   (Connections "Go", Phone → Activities "Go") → play two single-player minigames to their results card (The Prelim,
 *   Library Shelver; real key presses / clicks) → Trivia Night in Willard Straight and a snowball fight on the Arts
 *   Quad say "Sign in with a Cornell email to play with others" → no Story Mode anywhere → reload: straight back in as a
 *   guest with the same local progress.
 * Throughout: no websocket opened (no game server), no Supabase REST/RPC/auth requests, no page errors.
 *
 * Usage: node scripts/qa/guest.cjs [base=http://localhost:4550] [--shots=docs/screens]
 *   Build: cd client && npx vite build --outDir /var/tmp/guest-dist   (NOT --mode qa)
 *   Serve: npx vite preview --outDir /var/tmp/guest-dist --port 4550 --strictPort --bypass-lock
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4550").replace(/\/$/, "");
const SHOTS = (args.find((a) => a.startsWith("--shots=")) || "--shots=docs/screens").slice(8);
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const results = []; const ok = (k, v, extra = "") => { results.push([k, !!v]); console.log(`${v ? "✓" : "✗"} ${k}${extra ? "  " + extra : ""}  [${Math.round((Date.now() - T0) / 1000)} s]`); };
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `guest-${name}.png`) }).catch((e) => console.log("shot failed", name, e.message));

// hosts that are part of the deploy but not of this local preview / sandbox (not guest traffic): weather, fonts,
// the /api/menu Vercel function. Reported, never counted as guest failures.
const ENV_NOISE = /open-meteo\.com|fonts\.(googleapis|gstatic)\.com|\/api\/menu|favicon/;

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
  let closing = false;
  browser.on("disconnected", () => { if (!closing) console.log("!! browser disconnected (killed from outside, e.g. the OOM killer?)"); });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 560 } });
  // every toast, collected in-page (they fade out)
  await ctx.addInitScript(() => {
    window.__toasts = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.closest?.(".gt-toasts")) window.__toasts.push(n.textContent || ""); })
      .observe(document, { childList: true, subtree: true });
  });
  const page = await ctx.newPage();
  const errors = [], consoleErrs = [], sockets = [], supa = [], failed = [];
  page.on("pageerror", (e) => errors.push(String(e.message || e)));
  page.on("crash", () => { console.log("!! renderer crashed"); errors.push("renderer crashed"); });
  page.on("close", () => { if (!closing) console.log("!! page closed"); });
  page.on("console", (m) => { if (m.type() === "error") consoleErrs.push(m.text().slice(0, 200)); });
  page.on("websocket", (ws) => sockets.push(ws.url()));
  page.on("request", (r) => { if (/supabase\.co/.test(r.url())) supa.push(`${r.method()} ${r.url().replace(/\?.*/, "")}`); });
  page.on("requestfailed", (r) => failed.push(`${r.url().slice(0, 120)} (${r.failure()?.errorText})`));
  page.on("response", (r) => { if (r.status() >= 400) failed.push(`${r.url().slice(0, 120)} (HTTP ${r.status()})`); });
  const gt = (fn, arg) => page.evaluate(fn, arg);
  const toasts = () => gt(() => window.__toasts.join("\n"));
  const promptText = () => gt(() => document.querySelector(".gt-prompt:not([hidden]) span")?.textContent ?? "");

  // ── 1. sign-in card → Explore as a guest ──
  await page.goto(`${base}/?q=low&hour=14&intro=0`, { timeout: 120000 });
  const guestBtn = page.locator("button#guest");
  ok("sign-in card shows Cornell email + 'Explore as a guest'", await guestBtn.waitFor({ timeout: 120000 }).then(() => true).catch(() => false) && await page.locator("#email").isVisible());
  const blurb = await page.evaluate(() => document.querySelector("#guest + .hint")?.textContent ?? "");
  ok(`one-line guest explanation ("${blurb.slice(0, 60)}…")`, /campus/i.test(blurb) && /other players/i.test(blurb) && /Story Mode/.test(blurb));
  await shot(page, "card");
  await guestBtn.click();
  const t0 = Date.now();
  ok("reached the world", await page.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 300000 }).then(() => true).catch(() => false), `(${Math.round((Date.now() - t0) / 1000)} s)`);
  // first run: the avatar creator (local look), then NO Story Mode chooser
  if (await page.locator(".gt-creator-card").waitFor({ timeout: 20000 }).then(() => true).catch(() => false)) {
    await shot(page, "creator");
    await page.locator('.gt-creator-card [data-a="done"]').click();
  }
  await sleep(2500);
  ok("no Story Mode chooser / story cards", !(await page.locator(".sy-mode, .sy-intro, .sy-scrim").count()));
  ok("guest HUD: Guest chip, no emote / chat button", await gt(() => /Guest/.test(document.querySelector(".gt-on")?.textContent ?? "") && getComputedStyle(document.querySelector(".gt-say")).display === "none"));
  ok("story inactive", await gt(() => window.__gt.extras.story.active === false));
  await shot(page, "world");

  // ── 2. walk (real keys) ──
  const p0 = await gt(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  await page.mouse.click(450, 300); // focus the canvas
  const fps = await gt(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => (++n < 20 ? requestAnimationFrame(f) : r(Math.round(20000 / (performance.now() - t)))); requestAnimationFrame(f); }));
  console.log(`  (${fps} fps)`);
  // Avatar v3 walks at 1.7 m/s: at a software-GL frame rate (~2 fps, dt clamped to 50 ms) 5 s of W is well under a
  // metre, so hold W until 1.5 m is covered (up to 40 s)
  await page.keyboard.down("KeyW");
  const t0w = Date.now();
  await page.waitForFunction((p) => Math.hypot(window.__gt.player.pos.x - p.x, window.__gt.player.pos.z - p.z) > 1.5, p0, { timeout: 40000, polling: 250 }).catch(() => {});
  await page.keyboard.up("KeyW");
  const p1 = await gt(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  const walked = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  ok(`walked with W (${walked.toFixed(1)} m in ${Math.round((Date.now() - t0w) / 1000)} s)`, walked > 1.5);

  // ── 3. fast travel (Connections → Go) ──
  await page.locator('[data-a="connections"]').click(); await sleep(800);
  const goBtn = page.locator(".gt-conn [data-go]").nth(2);
  const goName = await goBtn.getAttribute("aria-label");
  const before = await gt(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  await goBtn.click(); await sleep(3000);
  const after = await gt(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  ok(`fast travel: ${goName} (${Math.hypot(after.x - before.x, after.z - before.z).toFixed(0)} m)`, Math.hypot(after.x - before.x, after.z - before.z) > 10);
  // map opens
  await page.keyboard.press("Escape"); await sleep(500);
  await page.keyboard.press("KeyM"); await sleep(1500);
  ok("campus map opens", await page.locator(".gt-sheet[aria-hidden=false]").count() > 0);
  await shot(page, "map");
  await page.keyboard.press("Escape"); await sleep(800);

  // ── 4. enter a building by its door, then leave ──
  await gt(() => window.__gt.enterDoor("2004"));
  const inside = await page.waitForFunction(() => !!window.__gt.inside(), null, { timeout: 60000 }).then(() => true).catch(() => false);
  await sleep(2500);
  ok(`entered a building (${await gt(() => window.__gt.inside()?.title ?? "—")})`, inside);
  await shot(page, "interior");
  await gt(() => window.__gt.exit()); await sleep(2500);
  ok("left the building", await gt(() => !window.__gt.inside()));

  // ── 5. Phone: tabs, Friends / Market messages, no Story tab ──
  await page.keyboard.press("Tab"); await sleep(800);
  const tabs = await gt(() => [...document.querySelectorAll(".ph-tabs [data-tab]")].map((b) => b.dataset.tab));
  ok(`phone has no Story tab (${tabs.join(", ")})`, !tabs.includes("Story") && tabs.includes("Activities"));
  await page.locator('.ph-tabs [data-tab="Friends"]').click(); await sleep(400);
  ok("Friends tab: sign-in message", /Sign in with a Cornell email to play with others/.test(await page.locator(".ph-body").innerText()));
  await page.locator('.ph-tabs [data-tab="Market"]').click(); await sleep(400);
  ok("Market tab: sign-in message", /Sign in with a Cornell email to play with others/.test(await page.locator(".ph-body").innerText()));
  await shot(page, "phone-market");
  await page.locator('.ph-tabs [data-tab="Settings"]').click(); await sleep(400);
  ok("Settings: Sign in with Cornell email (upgrade)", await page.locator("[data-signin]").isVisible());
  ok("Settings: no Story / Free roam switch", !(await page.locator("[data-sm]").count()));
  await shot(page, "phone-settings");
  await page.locator('.ph-tabs [data-tab="Store"]').click(); await sleep(600);
  await shot(page, "phone-store");

  // ── 6. reload (snowing): straight back in as a guest; a snowball fight on the Arts Quad says "sign in" ──
  const local0 = await gt(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? "null"));
  const look0 = await gt(() => localStorage.getItem("gt_look"));
  await page.goto(`${base}/?q=low&hour=14&intro=0&wx=snow`, { timeout: 120000 });
  const back = await page.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 300000 }).then(() => true).catch(() => false);
  ok("reload: back in the world as a guest without the sign-in card", back && !(await page.locator("#email").count()) && /Guest/.test(await gt(() => document.querySelector(".gt-on")?.textContent ?? "")));
  ok("reload: same local look + Bux, no creator / chooser again", (await gt(() => localStorage.getItem("gt_look"))) === look0 && JSON.stringify(await gt(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? "null"))) === JSON.stringify(local0) && !(await page.locator(".gt-creator-card, .sy-mode").count()));
  await gt(() => window.__gt.tp(-40, -260)); // Arts Quad
  await page.waitForFunction(() => /Snowball/.test(window.__toasts.join("\n")), null, { timeout: 30000 }).catch(() => {});
  await shot(page, "snowball");
  ok("snowball fight (Arts Quad, snowing): sign-in message", /Snowball fight.*Sign in with a Cornell email to play with others/.test(await toasts()));
  // ── 7. multiplayer events say "sign in": Trivia Night (Willard Straight) ──
  await gt(() => window.__gt.enterDoor("2020"));
  await page.waitForFunction(() => window.__gt.inside()?.fac === "2020", null, { timeout: 60000 }).catch(() => {});
  await page.waitForFunction(() => /Trivia Night/.test(window.__toasts.join("\n")), null, { timeout: 30000 }).catch(() => {});
  await shot(page, "trivia");
  ok("Trivia Night (Willard Straight): sign-in message", /Trivia Night.*Sign in with a Cornell email to play with others/.test(await toasts()));
  await gt(() => window.__gt.exit()); await sleep(2000);

  // ── 8. no story content anywhere ──
  await page.keyboard.press("Tab"); await sleep(500);
  await page.locator('.ph-tabs [data-tab="Inbox"]').click(); await sleep(500);
  const inboxTxt = await page.locator(".ph-body").innerText();
  const senders = await gt(() => [...document.querySelectorAll(".ph-body .ph-from > span:first-child")].map((e) => e.textContent));
  ok(`inbox: only campus senders (${[...new Set(senders)].join(", ") || "empty"})`, senders.every((s) => /^(Campus Guide|Campus alert|Dragon Day)$/.test(s)));
  ok("no story cast in the UI", !/Riley|your RA|roommate|Move-in Day|freshman|Story Mode/i.test(inboxTxt + (await gt(() => document.querySelector("#ui")?.innerText ?? ""))));
  await shot(page, "phone-inbox");
  await page.keyboard.press("Escape"); await sleep(400);

  // ── 9. reload again (clear weather, fresh memory for the software renderer) → two single-player minigames ──
  await page.goto(`${base}/?q=low&hour=14&intro=0`, { timeout: 120000 });
  ok("reload: back in as a guest again", await page.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 300000 }).then(() => true).catch(() => false) && !(await page.locator("#email").count()));
  await sleep(2000);
  // ── 10. two single-player minigames: Phone → Activities → Go (fast travel) → E at the marker → play → results ──
  const BOTS = {
    async prelim() {
      let lastI = -1;
      while (await playing()) {
        const s = await gt(() => window.__act ?? null); if (!s || s.locked || s.i === lastI || s.i < 0) { await sleep(100); continue; }
        await sleep(700); await page.keyboard.press(`Digit${s.answer + 1}`); lastI = s.i;
      }
    },
    async shelver() {
      while (await playing()) {
        const s = await gt(() => window.__act ?? null); if (!s || s.lock) { await sleep(80); continue; }
        await page.locator(`.ga-hud .sh-gap[data-gap="${s.want}"]`).first().click({ timeout: 2000 }).catch(() => {});
        await sleep(450);
      }
    },
  };
  const playing = () => gt(() => document.querySelector(".ga")?.dataset.state === "play");
  const LABEL = { prelim: "The Prelim", shelver: "Library Shelver" };
  for (const key of ["prelim", "shelver"]) {
    if (!(await page.locator(".gt-phone:not([hidden])").count())) { await page.keyboard.press("Tab"); await sleep(600); }
    await page.locator('.ph-tabs [data-tab="Activities"]').click(); await sleep(500);
    await page.locator(`.ph-body [data-go$=",${LABEL[key]}"]`).first().click(); await sleep(3500);
    const want = `Play: ${LABEL[key]}`, hasPrompt = () => page.evaluate((w) => (document.querySelector(".gt-prompt:not([hidden]) span")?.textContent ?? "") === w, want);
    // "Go" lands a few metres off the marker, facing it: step forward (real W) until its prompt shows
    let prompted = await hasPrompt();
    for (let i = 0; i < 12 && !prompted; i++) { await page.keyboard.down("KeyW"); await sleep(700); await page.keyboard.up("KeyW"); await sleep(1500); prompted = await hasPrompt(); }
    ok(`${LABEL[key]}: travelled to its marker, prompt shown`, prompted, prompted ? "" : `(prompt "${await promptText()}")`);
    if (!prompted) await gt((k) => window.__gt.play(k), key); else await page.keyboard.press("KeyE");
    await page.waitForSelector(".ga-intro", { timeout: 30000 });
    await page.locator('.ga-intro [data-a="play"]').click();
    await page.waitForFunction(() => document.querySelector(".ga")?.dataset.state === "play", null, { timeout: 60000 });
    setTimeout(() => shot(page, `game-${key}`), 9000);
    await Promise.race([BOTS[key](), sleep(300000)]);
    const res = await page.waitForSelector(".ga-results", { timeout: 30000 }).then(() => true).catch(() => false);
    await sleep(2800);
    const r = await gt(() => ({ h: document.querySelector(".ga-results .ga-h")?.textContent ?? "", score: document.querySelector(".ga-results [data-score]")?.textContent ?? "", bux: document.querySelector(".ga-results [data-bux] b")?.textContent ?? "", note: document.querySelector(".ga-results [data-note]")?.textContent ?? "" }));
    await shot(page, `results-${key}`);
    ok(`${LABEL[key]}: finished → results (${r.h}, score ${r.score}, ${r.bux} Bux${r.note ? ", " + r.note.slice(0, 50) : ""})`, res && r.score !== "");
    await page.locator('.ga-results [data-a="back"]').click(); await sleep(1500);
    ok(`${LABEL[key]}: back in the world`, await gt(() => !window.__gt.runner.busy && !document.querySelector(".ga")));
  }
  const local = await gt(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? "null"));
  ok(`local progress saved (${local?.bux ?? 0} preview Bux, runs: ${Object.keys(local?.runs ?? {}).join(", ")})`, local && local.runs?.prelim?.length && local.runs?.shelver?.length);
  // ── 11. reload: the minigame results are still there (this device only) ──
  await page.goto(`${base}/?q=low&hour=14&intro=0`, { timeout: 120000 });
  await page.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 300000 }).catch(() => {});
  const local3 = await gt(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? "null"));
  ok(`reload: minigame bests + Bux kept (${local3?.bux} Bux)`, local3 && local3.runs?.prelim?.length && local3.runs?.shelver?.length && local3.bux >= local.bux && !(await page.locator("#email").count()));
  await page.keyboard.press("Tab"); await sleep(800);
  ok("reload: Phone → Activities shows your bests", /Your best/.test(await page.locator(".ph-body").innerText().catch(() => "")));
  await shot(page, "phone-activities");
  // ── 12. upgrade: Phone → Settings → Sign in with Cornell email → the real sign-in card ──
  await page.locator('.ph-tabs [data-tab="Settings"]').click(); await sleep(500);
  await page.locator("[data-signin]").click();
  ok("upgrade: Settings → Sign in shows the Cornell email card", await page.locator("#email").waitFor({ timeout: 120000 }).then(() => true).catch(() => false) && !(await gt(() => localStorage.getItem("gt_guest_v1"))));

  // ── network + errors ──
  ok(`no websocket opened${sockets.length ? ": " + sockets.join(", ") : ""}`, sockets.length === 0);
  ok(`no Supabase requests${supa.length ? ": " + [...new Set(supa)].join(", ") : ""}`, supa.length === 0);
  const guestFails = failed.filter((f) => !ENV_NOISE.test(f));
  ok(`no failing requests${guestFails.length ? ": " + guestFails.slice(0, 4).join(", ") : ""}`, guestFails.length === 0);
  const envFails = [...new Set(failed.filter((f) => ENV_NOISE.test(f)).map((f) => f.replace(/\?.*?(?= \()/, "")))];
  if (envFails.length) console.log("  (environment only, not guest traffic:", envFails.join(" · ") + ")");
  const consoleReal = consoleErrs.filter((t) => !/Failed to load resource/.test(t));
  ok(`no console errors${consoleReal.length ? ": " + consoleReal.slice(0, 3).join(" | ") : ""}`, consoleReal.length === 0);
  ok(`no page errors${errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""}`, errors.length === 0);
  closing = true; await browser.close();
  const bad = results.filter(([, v]) => !v);
  console.log(bad.length ? `\n${bad.length} check(s) failed` : `\nall ${results.length} checks passed`);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

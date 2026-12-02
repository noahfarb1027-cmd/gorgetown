#!/usr/bin/env node
// Story Mode orientation bot (client/src/story/tutorial.ts, quests/tutorial.ts): a brand-new player plays the locked
// opening step by step through the real controls, on desktop (keys + mouse) and on a phone viewport (touch: joystick,
// boost and jump buttons, taps), asserting each gated feature is locked before its step and unlocked after:
//   controls (walk → look → run → jump) → follow the pin → talk to Maya (E / tap) → walk through RPCC's door →
//   Maya's text pops up and holds the game until answered → Phone on Story → Inbox → campus map → Travel to the
//   Dairy Bar → the first minigame → choose a hall (from the text) → unpack → "Campus is open".
// Also: the soft boundary walks a wanderer back, texts in the first 2 minutes are few and spaced, the text pop-up
// blocks movement until acknowledged, a finished player isn't re-locked after reload (nor on "Start over"), and
// "Skip tutorial" unlocks everything at once. The open world gets none of it.
// Screenshots: docs/screens/tut-*.png (GT_QA_DOCS=0 to skip). Usage: node scripts/qa/story_tutorial.cjs [base=http://127.0.0.1:4540]
//   GT_QA_VIEW=desktop,phone,skip,free (default: all)
const { chromium } = require("playwright");
const path = require("path");
const base = process.argv[2] || "http://127.0.0.1:4540";
const docsDir = path.join(__dirname, "../../docs/screens"); require("fs").mkdirSync(docsDir, { recursive: true });
const Q = "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0";
const results = {}; const ok = (k, v, extra = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (extra && !v ? `  — ${extra}` : "")); };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const docs = process.env.GT_QA_DOCS !== "0";

async function boot(b, opts, name) {
  const ctx = await b.newContext(opts);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => { errors.push(e.message); console.log(`[${name} pageerror]`, e.message.slice(0, 200)); });
  p.on("crash", () => console.log(`[${name}] page crashed (renderer out of memory?)`));
  await p.addInitScript(() => {
    window.__toasts = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList?.contains("gt-toast")) window.__toasts.push({ t: performance.now(), text: n.textContent }); }).observe(document, { subtree: true, childList: true });
  });
  return { ctx, p, errors };
}
/** Landing card → Story Mode (a QA build has no Supabase: Story runs without sign-in) or the open world. */
async function enterWorld(p, fresh, mode = "story") {
  await p.goto(base + Q, { timeout: 180000 });
  if (fresh) { await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await p.reload({ timeout: 180000 }); }
  await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 180000 });
  if (await p.locator("button#no").count()) { if (mode === "story") { await p.click("button#yes"); await p.click("button#story"); } else await p.click("button#no"); } // "Are you at Cornell?" (Yes → Story Mode)
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 400000 });
}
const T = (p) => p.evaluate(() => window.__gt.extras.story.dev.tut());
const tap = async (p, sel, touch) => { const e = await p.waitForSelector(sel, { timeout: 15000 }); if (touch) { const r = await e.boundingBox(); await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); } else await e.click(); };
const waitStep = (p, o, ms = 60000) => p.waitForFunction((n) => window.__gt.extras.story.dev.tut().o >= n || window.__gt.extras.story.dev.tut().stage !== "orient", o, { timeout: ms, polling: 250 }).then(() => true).catch(() => false);
const shot = async (p, name) => { if (docs) await p.screenshot({ path: path.join(docsDir, `tut-${name}.png`) }); };

/** Into Story Mode on a fresh profile: creator (once) → intro → cinematic → title card. Returns the story start time. */
async function startStory(p, touch) {
  const cr = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 120000 }); await p.waitForTimeout(800); await cr.click();
  await p.waitForSelector(".sy-intro [data-a=go]", { timeout: 20000 }); await p.evaluate(() => document.querySelector(".sy-intro [data-a=go]").scrollIntoView()); await p.click(".sy-intro [data-a=go]");
  const t0 = await p.evaluate(() => performance.now());
  await p.waitForSelector(".sy-cine-skip", { timeout: 20000 }).then((e) => e.click()).catch(() => {});
  await p.waitForSelector(".sy-title", { timeout: 20000 }).then((e) => e.click()).catch(() => {});
  return t0;
}

/** Touch helpers (CDP): hold points down across calls (joystick + boost at once). */
async function touchApi(p) {
  const c = await p.context().newCDPSession(p);
  let pts = [];
  const send = (type) => c.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((q) => ({ x: q.x, y: q.y, id: q.id, radiusX: 4, radiusY: 4 })) });
  return {
    async down(id, x, y) { pts = pts.filter((q) => q.id !== id); pts.push({ id, x, y }); await send(pts.length === 1 ? "touchStart" : "touchStart"); },
    async move(id, x, y) { const q = pts.find((r) => r.id === id); if (q) { q.x = x; q.y = y; await send("touchMove"); } },
    async up(id) { const q = pts.find((r) => r.id === id); if (!q) return; pts = pts.filter((r) => r.id !== id); await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: pts.map((r) => ({ x: r.x, y: r.y, id: r.id })) }); },
    async all() { pts = []; await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); },
  };
}
const center = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);

/** Steer toward x/z while "forward" is held (desktop W, touch joystick up): set the camera yaw each poll. */
async function steer(p, to, until, ms = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await until()) return true;
    await p.evaluate((t) => { const g = window.__gt, P = g.player.pos; g.player.input.yaw = Math.atan2(-(t.x - P.x), -(t.z - P.z)); }, to);
    await p.waitForTimeout(300);
  }
  return until();
}

async function play(b, name, opts, touch) {
  const { ctx, p, errors } = await boot(b, opts, name);
  const tch = touch ? await touchApi(p) : null;
  await enterWorld(p, true);
  const t0 = await startStory(p, touch);
  ok(`[${name}] orientation card appears after the title card`, await p.waitForSelector(".sy-tut:not([hidden])", { timeout: 30000 }).then(() => true).catch(() => false));
  await p.waitForTimeout(1200);
  let s = await T(p);
  ok(`[${name}] stage orient, step 1 "${s.step}"`, s.stage === "orient" && s.o === 0 && s.on);
  ok(`[${name}] before its steps: phone, map, travel, store, other tabs, activities, events and mission toasts all locked (${JSON.stringify(s.locks)})`, Object.values(s.locks).every(Boolean) && s.otherAct && s.tutAct);
  const card0 = s.card ?? "";
  ok(`[${name}] step 1 card shows the real controls (${card0.replace(/\s+/g, " ").slice(0, 80)})`, touch ? /joystick/i.test(card0) && /Skip tutorial/.test(card0) : /W\s*A\s*S\s*D/.test(card0) && /Skip tutorial/.test(card0));
  ok(`[${name}] control hint from free-roam onboarding stays hidden (the orientation teaches it)`, await p.evaluate(() => { const h = document.querySelector(".ob-keys"); return !h || h.hidden; }));
  if (touch) ok(`[${name}] the joystick is highlighted`, await p.evaluate(() => !!document.querySelector(".joy.sy-hl")));
  // locked: the phone, the map, another minigame
  if (!touch) { await p.keyboard.press("Tab"); await p.keyboard.press("KeyM"); }
  else { await tap(p, ".gt-phone-btn", true); await tap(p, '#ui [data-a="map"]', true); }
  await p.waitForTimeout(700);
  const lk = await p.evaluate(() => ({ phone: window.__gt.extras.phone.isOpen, map: !!document.querySelector('.gt-sheet[data-kind="map"][aria-hidden="false"]'), dim: document.body.classList.contains("sy-lock-phone") }));
  ok(`[${name}] ${touch ? "tapping the phone / map buttons" : "Tab / M"} does nothing yet (dimmed, with a toast)`, !lk.phone && !lk.map && lk.dim);
  await p.evaluate(() => window.__gt.play("prelim")); await p.waitForTimeout(1500);
  ok(`[${name}] another minigame (The Prelim) won't start during orientation`, await p.evaluate(() => !window.__gt.runner.active && !window.__gt.runner.busy));
  await shot(p, `1-move-${name}`);

  // 1. walk
  if (!touch) await p.keyboard.down("KeyW");
  else { const j = await center(p, ".joy"); await tch.down(1, j.x, j.y); await tch.move(1, j.x, j.y - 50); }
  ok(`[${name}] walking ${touch ? "(joystick)" : "(W)"} completes "Walk a few steps"`, await waitStep(p, 1, 150000)); // ~5 m at the v3 walk: slow at a software-GL frame rate
  if (!touch) await p.keyboard.up("KeyW"); else await tch.up(1);
  await p.waitForTimeout(500); await shot(p, `2-look-${name}`);
  // 2. look: drag the camera
  const W = opts.viewport.width, H = opts.viewport.height;
  for (let i = 0; i < 12 && (await T(p)).o < 2; i++) {
    if (!touch) { await p.mouse.move(W * 0.6, H * 0.45); await p.mouse.down(); for (let k = 1; k <= 12; k++) { await p.mouse.move(W * 0.6 + k * 25, H * 0.45 + k * 2); await p.waitForTimeout(60); } await p.mouse.up(); }
    else { await tch.down(2, W * 0.8, H * 0.55); for (let k = 1; k <= 12; k++) { await tch.move(2, W * 0.8 - k * 18, H * 0.55); await p.waitForTimeout(60); } await tch.up(2); }
    await p.waitForTimeout(800);
  }
  ok(`[${name}] dragging ${touch ? "a finger" : "the mouse"} completes "Look around"`, await waitStep(p, 2, 30000));
  await shot(p, `3-run-${name}`);
  // 3. run: Shift+W / joystick + » button
  if (touch) ok(`[${name}] the » boost button is highlighted`, await p.waitForFunction(() => !!document.querySelector(".boost-btn.sy-hl"), null, { timeout: 10000 }).then(() => true).catch(() => false));
  if (!touch) { await p.keyboard.down("ShiftLeft"); await p.keyboard.down("KeyW"); }
  else { const j = await center(p, ".joy"), bb = await center(p, ".boost-btn"); await tch.down(1, j.x, j.y); await tch.move(1, j.x, j.y - 55); await tch.down(3, bb.x, bb.y); }
  const ran = await steer(p, (await T(p)).spot, async () => (await T(p)).o >= 3, 60000);
  if (!touch) { await p.keyboard.up("KeyW"); await p.keyboard.up("ShiftLeft"); } else await tch.all();
  ok(`[${name}] holding ${touch ? "» with the joystick" : "Shift + W"} completes "Hustle: run"`, ran);
  // 4. jump
  await p.waitForTimeout(800);
  for (let i = 0; i < 10 && (await T(p)).o < 4; i++) { if (!touch) await p.keyboard.press("Space"); else await tap(p, ".jump-btn", true); await p.waitForTimeout(2500); }
  ok(`[${name}] ${touch ? "the ⤒ button" : "Space"} completes "Jump"`, await waitStep(p, 4, 20000));
  s = await T(p);
  ok(`[${name}] each control step measured a real action (${s.log.map((l) => `${l.id}:${l.v}`).join(" ")})`, ["move", "look", "run", "jump"].every((id) => s.log.some((l) => l.id === id && l.v >= 1)));
  ok(`[${name}] phone + map still locked at "Follow the pin"`, s.locks.phone && s.locks.map && s.locks.travel);
  // 5. follow the pin — first wander off: the soft boundary walks you back
  await p.waitForTimeout(600); await shot(p, `4-follow-${name}`);
  await p.evaluate((a) => window.__gt.tp(a.x + a.r + 80, a.z), s.area);
  await p.waitForTimeout(2500);
  const back = await p.evaluate((a) => { const P = window.__gt.player.pos; return Math.hypot(P.x - a.x, P.z - a.z); }, s.area);
  const bt = await p.evaluate(() => window.__toasts.map((t) => t.text).filter((t) => /volunteer waves you back/.test(t)).length);
  ok(`[${name}] soft boundary: wandering ${s.area.r + 80} m out brings you back inside (${Math.round(back)} m) with a gentle message`, back < s.area.r && bt > 0);
  // the boundary leaves you ~100 m out; at the v3 walk (1.7 m/s) and a software-GL frame rate that is minutes of walking,
  // so start the follow 15 m from the carts and hustle (Shift / » held) to the pin
  await p.evaluate((t) => window.__gt.tp(t.x + 15, t.z), s.spot); await p.waitForTimeout(1500);
  if (!touch) { await p.keyboard.down("ShiftLeft"); await p.keyboard.down("KeyW"); } else { const j = await center(p, ".joy"), bb = await center(p, ".boost-btn"); await tch.down(1, j.x, j.y); await tch.move(1, j.x, j.y - 50); if (bb) await tch.down(3, bb.x, bb.y); }
  const there = await steer(p, s.spot, async () => (await T(p)).o >= 5, 180000);
  if (!touch) { await p.keyboard.up("KeyW"); await p.keyboard.up("ShiftLeft"); } else await tch.all();
  ok(`[${name}] walking to the pin completes "Follow the pin"`, there);
  // 6. talk to Maya (E / tap the prompt)
  const npc = await p.evaluate(() => window.__gt.extras.story.dev.npcs().find((n) => n.id === "maya"));
  ok(`[${name}] Maya waits at the carts`, !!npc);
  if (npc) await p.evaluate((n) => window.__gt.tp(n.x + 2, n.z + 0.5), npc);
  const pr = await p.waitForFunction(() => /Talk to Maya/.test(document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? ""), null, { timeout: 15000 }).then(() => true).catch(() => false);
  await shot(p, `5-talk-${name}`);
  if (!touch) await p.keyboard.press("KeyE"); else if (pr) await tap(p, ".gt-prompt", true);
  const dlg = await p.waitForSelector(".sy-dlg", { timeout: 10000 }).then(() => true).catch(() => false);
  ok(`[${name}] ${touch ? "tapping" : "E on"} “Talk to Maya” opens her dialogue`, pr && dlg);
  for (let i = 0; i < 6 && (await p.$(".sy-dlg")); i++) { if (!touch) await p.keyboard.press("Enter"); else await tap(p, ".sy-dlg .sy-more button", true).catch(() => {}); await p.waitForTimeout(500); }
  ok(`[${name}] finishing the dialogue completes "Say hi to Maya"`, await waitStep(p, 6, 10000));
  // 7. the door: walk to RPCC's door and through it
  const ap = await p.evaluate(() => window.__gt.extras.story.dev.guide()?.approach);
  if (ap) { await p.evaluate((a) => { window.__gt.tp(a.x, a.z); window.__gt.player.faceToward?.(a.fx, a.fz); }, ap); }
  await p.waitForTimeout(2500);
  await shot(p, `6-door-${name}`);
  const doorPrompt = await p.waitForFunction(() => /Enter/.test(document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? ""), null, { timeout: 15000 }).then(() => true).catch(() => false);
  if (!touch) await p.keyboard.press("KeyE"); else if (doorPrompt) await tap(p, ".gt-prompt", true);
  ok(`[${name}] ${touch ? "tapping" : "E at"} “Enter …” walks you into RPCC (step done)`, await waitStep(p, 7, 60000) && (await p.evaluate(() => window.__gt.inside()?.fac)) === s.door);
  // 8. Maya's text pops up and holds the game
  const pop = await p.waitForSelector(".sy-popwrap .sy-pop", { timeout: 20000 }).then(() => true).catch(() => false);
  ok(`[${name}] Maya's text pops up (phone-style, with replies)`, pop && (await p.evaluate(() => document.querySelectorAll(".sy-popwrap .sy-pop-rep").length)) >= 2);
  await p.waitForTimeout(600); await shot(p, `7-text-${name}`);
  const before = await p.evaluate(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  if (!touch) { await p.keyboard.down("KeyW"); await p.waitForTimeout(2500); await p.keyboard.up("KeyW"); }
  else { const j = await center(p, ".joy"); if (j) { await tch.down(1, j.x, j.y); await tch.move(1, j.x, j.y - 50); await p.waitForTimeout(2500); await tch.all(); } }
  await p.mouse.click(10, H / 2).catch(() => {}); // a click on the dimmed game behind does nothing
  const after = await p.evaluate(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z, pop: !!document.querySelector(".sy-popwrap"), frozen: window.__gt.player.frozen }));
  ok(`[${name}] the pop-up blocks: still up after 3 s, movement held (moved ${Math.hypot(after.x - before.x, after.z - before.z).toFixed(2)} m)`, after.pop && after.frozen && Math.hypot(after.x - before.x, after.z - before.z) < 0.3);
  if (!touch) await p.keyboard.press("Digit1"); else await tap(p, ".sy-pop-rep", true);
  ok(`[${name}] replying dismisses it and completes "Answer Maya's text"`, await waitStep(p, 8, 10000) && !(await p.$(".sy-popwrap")));
  s = await T(p);
  ok(`[${name}] the Phone unlocks now (map, travel still locked)`, !s.locks.phone && s.locks.map && s.locks.travel);
  // 9–11. Phone (Story tab) → Inbox → campus map
  await p.waitForTimeout(800);
  if (!touch) await p.keyboard.press("Tab"); else await tap(p, ".gt-phone-btn", true);
  ok(`[${name}] opening the Phone lands on Story (step done)`, await waitStep(p, 9, 10000));
  const tabs = await p.evaluate(() => [...document.querySelectorAll(".gt-phone [data-tab]")].map((b) => b.dataset.tab));
  // PHONE (ui/phone/): Home carries the story objective (phone.tab reports "Story" there); Activities / Collection wait
  ok(`[${name}] during orientation the Phone shows only Home, Inbox, Settings (${tabs.join(", ")})`, tabs.join(",") === "Home,Inbox,Settings");
  await p.waitForTimeout(500); await shot(p, `8-phone-${name}`);
  await tap(p, '.gt-phone [data-tab="Inbox"]', touch);
  ok(`[${name}] opening the Inbox tab completes "Check your Inbox"`, await waitStep(p, 10, 10000));
  const inboxTxt = await p.evaluate(() => document.querySelector(".gt-phone .ph-body")?.innerText ?? "");
  ok(`[${name}] the Inbox has Maya's texts`, /Maya/.test(inboxTxt));
  if (!touch) await p.keyboard.press("Tab"); else await tap(p, ".gt-phone .ph-x", true);
  await p.waitForTimeout(500);
  if (!touch) await p.keyboard.press("KeyM"); else await tap(p, '#ui [data-a="map"]', true);
  ok(`[${name}] opening the campus map completes "Open the campus map"`, await waitStep(p, 11, 10000));
  await p.waitForTimeout(800); await shot(p, `9-map-${name}`);
  s = await T(p);
  ok(`[${name}] Travel unlocks; other minigames still locked; the Dairy Bar is allowed`, !s.locks.travel && s.otherAct && !s.tutAct);
  if (!touch) await p.keyboard.press("KeyM"); else await tap(p, ".gt-sheet .gt-x", true).catch(() => {});
  await p.waitForTimeout(800);
  // 12. Travel (the tracker button)
  ok(`[${name}] the tracker shows Travel (highlighted)`, await p.waitForFunction(() => !!document.querySelector('.sy-tracker [data-b="travel"].sy-hl'), null, { timeout: 10000 }).then(() => true).catch(() => false));
  await shot(p, `10-travel-${name}`);
  await tap(p, '.sy-tracker [data-b="travel"]', touch);
  ok(`[${name}] pressing Travel takes you to the Dairy Bar (step done)`, await waitStep(p, 12, 30000) && (await p.evaluate(() => { const P = window.__gt.player.pos; return Math.hypot(P.x - 1092, P.z + 24) < 30; })));
  // 13. the first minigame: E / tap at the marker opens it; finishing it (the runner's result path) completes it
  await p.waitForTimeout(2500); await shot(p, `11-play-${name}`);
  const mk = await p.waitForFunction(() => /Play: Dairy/.test(document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? ""), null, { timeout: 15000 }).then(() => true).catch(() => false);
  if (!touch) await p.keyboard.press("KeyE"); else if (mk) await tap(p, ".gt-prompt", true);
  ok(`[${name}] the Dairy Bar ring's prompt starts the minigame`, mk && (await p.waitForFunction(() => window.__gt.runner.active || window.__gt.runner.busy, null, { timeout: 20000 }).then(() => true).catch(() => false)));
  await p.waitForTimeout(2500);
  await p.keyboard.press("Escape"); await p.waitForTimeout(1200); await p.keyboard.press("Escape"); await p.waitForTimeout(1200);
  await p.waitForFunction(() => !window.__gt.runner.busy, null, { timeout: 20000 }).catch(() => {});
  await p.evaluate(() => window.__gt.extras.story.dev.activity("dairy_scoop", true, 900));
  s = await p.evaluate(() => window.__gt.extras.story.dev.tut());
  ok(`[${name}] a finished shift ends the orientation steps → move-in (stage "${s.stage}")`, s.stage === "home");
  ok(`[${name}] at move-in: the Store unlocks, the rest still waits for your room (${JSON.stringify(s.locks)})`, !s.locks.store && s.locks.tabs && s.locks.events && s.otherAct);
  // 14. move-in: the text pops up with the reply button that opens the dorm picker
  const mv = await p.waitForSelector(".sy-popwrap [data-a=ok]", { timeout: 30000 }).catch(() => null);
  const mvTxt = mv ? await p.evaluate(() => document.querySelector(".sy-pop")?.innerText ?? "") : "";
  ok(`[${name}] Maya's move-in text pops up with "Choose your hall" (${mvTxt.replace(/\s+/g, " ").slice(0, 60)})`, mv && /Choose your hall/.test(mvTxt));
  await shot(p, `12-movein-${name}`);
  if (mv) await tap(p, ".sy-popwrap [data-a=ok]", touch);
  const inp = await p.waitForSelector('.sy-card input[aria-label="Residence hall"]', { timeout: 15000 }).catch(() => null);
  ok(`[${name}] replying opens the dorm picker right there`, !!inp);
  if (inp) { await inp.fill("dickson"); await p.waitForTimeout(300); await inp.press("Enter"); }
  await p.waitForSelector(".sy-sweep", { timeout: 20000 }).then(() => p.click(".sy-cine-skip").catch(() => {})).catch(() => {});
  await p.waitForFunction(() => !document.querySelector(".sy-sweep") && window.__gt.inside()?.fac === "3018", null, { timeout: 90000, polling: 400 }).catch(() => {});
  // unpack: the family's text pops up; Got it; place two things
  const up = await p.waitForSelector(".sy-popwrap [data-a=ok]", { timeout: 30000 }).catch(() => null);
  ok(`[${name}] in your room: the next quest's text (Unpack) pops up`, !!up);
  await shot(p, `13-unpack-${name}`);
  if (up) await tap(p, ".sy-popwrap [data-a=ok]", touch);
  ok(`[${name}] Unpack asks to decorate`, await p.waitForFunction(() => window.__gt.extras.story.dev.current()?.obj?.k === "decorate", null, { timeout: 30000 }).then(() => true).catch(() => false));
  await p.waitForTimeout(1500); await shot(p, `14-decorate-${name}`);
  await p.evaluate(() => window.__gt.extras.story.dev.place(2));
  const open = await p.waitForFunction(() => /Campus is open/.test(document.querySelector(".sy-scrim .sy-card")?.innerText ?? ""), null, { timeout: 30000 }).then(() => true).catch(() => false);
  ok(`[${name}] unpacking ends orientation: "Campus is open" card`, open);
  await p.waitForTimeout(500); await shot(p, `15-open-${name}`);
  await tap(p, ".sy-scrim .sy-btn.go", touch).catch(() => {});
  await p.waitForTimeout(1000);
  s = await T(p);
  ok(`[${name}] everything unlocked (${JSON.stringify(s.locks)})`, s.stage === "done" && !s.on && Object.values(s.locks).every((v) => !v) && !s.otherAct && !(await p.$(".sy-tut:not([hidden])")));
  const tabs2 = await p.evaluate(() => { window.__gt.extras.phone.open("Story"); const t = [...document.querySelectorAll(".gt-phone [data-tab]")].map((b) => b.dataset.tab); window.__gt.extras.phone.close(); return t; });
  ok(`[${name}] the whole Phone is back (${tabs2.length} tabs)`, tabs2.join(",") === "Home,Inbox,Activities,Collection,Settings" && (await p.evaluate(() => { window.__gt.extras.phone.open(); const s = !!document.querySelector('.gt-phone [data-page="Store"]'); window.__gt.extras.phone.close(); return s; })));
  // texts: few in the first 2 minutes, never two on top of each other
  const tx = await p.evaluate(() => window.__gt.extras.story.dev.texts());
  const first = tx.log.filter((l) => l.at - 0 < tx.log[0]?.at + 120000);
  const in2 = tx.log.filter((l) => l.at <= (tx.log[0]?.at ?? 0) + 120000);
  const gaps = tx.log.slice(1).map((l, i) => l.at - tx.log[i].at);
  const phoneToasts = await p.evaluate((t0) => window.__toasts.filter((t) => /📱/.test(t.text) && t.t - t0 < 120000).length, t0);
  ok(`[${name}] texts in the first 2 minutes: ${in2.length} story texts (${in2.map((l) => (l.major ? "POP " : "") + l.from).join(", ")}), ${phoneToasts} 📱 toasts — one at a time (min gap ${Math.round(Math.min(...gaps, 99999) / 100) / 10} s)`, in2.length <= 4 && phoneToasts <= 4 && gaps.every((g) => g >= 2400));
  void first;
  // reload: never re-locked
  await p.reload({ timeout: 180000 });
  // (same tab: straight back into Story Mode, no landing card — client/src/mode.ts)
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 400000 });
  await p.waitForTimeout(4000);
  s = await T(p);
  ok(`[${name}] after reload: still done, nothing locked, no orientation card`, s.stage === "done" && Object.values(s.locks).every((v) => !v) && !(await p.$(".sy-tut:not([hidden])")));
  // a new story on this device ("Start over") doesn't repeat the orientation either
  const again = await p.evaluate(() => { const S = window.__gt.extras.story; S.dev.reset(); return { tut: S.s.tut, flag: localStorage.getItem("gt_tut_done") }; });
  ok(`[${name}] Start over on this device: no second orientation (tut=${again.tut})`, again.tut === "done" && again.flag === "1");
  ok(`[${name}] no page errors (${errors.length})`, errors.length === 0, errors.slice(0, 3).join(" | "));
  await ctx.close();
}

async function skip(b) {
  const name = "skip";
  const { ctx, p, errors } = await boot(b, { viewport: { width: 1280, height: 800 } }, name);
  await enterWorld(p, true);
  await startStory(p, false);
  await p.waitForSelector(".sy-tut:not([hidden]) [data-skiptut]", { timeout: 30000 });
  ok(`[skip] "Skip tutorial" is visible on the orientation card and the tracker`, !!(await p.$(".sy-tut [data-skiptut]")) && !!(await p.$('.sy-tracker [data-b="skiptut"]')));
  await p.click(".sy-tut [data-skiptut]");
  const conf = await p.waitForSelector(".sy-scrim .sy-card [data-a=yes]", { timeout: 10000 }).catch(() => null);
  ok(`[skip] it asks to confirm`, !!conf);
  await shot(p, "skip-confirm");
  if (conf) await conf.click();
  await p.waitForTimeout(1000);
  const s = await T(p);
  ok(`[skip] skipping unlocks everything at once (${JSON.stringify(s.locks)})`, s.stage === "done" && s.skipped && Object.values(s.locks).every((v) => !v) && !s.otherAct);
  ok(`[skip] move-in starts: Maya's text pops up with "Choose your hall"`, await p.waitForFunction(() => /Choose your hall/.test(document.querySelector(".sy-popwrap")?.innerText ?? ""), null, { timeout: 20000 }).then(() => true).catch(() => false));
  await p.keyboard.press("Tab"); await p.waitForTimeout(300);
  ok(`[skip] the pop-up swallows Tab (the Phone doesn't open behind it)`, await p.evaluate(() => !window.__gt.extras.phone.isOpen));
  await p.click(".sy-popwrap [data-a=later]");
  await p.waitForTimeout(500);
  await p.keyboard.press("KeyM"); await p.waitForTimeout(600);
  ok(`[skip] the map opens (M)`, await p.evaluate(() => !!document.querySelector('.gt-sheet[data-kind="map"][aria-hidden="false"]')));
  await p.reload({ timeout: 180000 });
  // (same tab: straight back into Story Mode, no landing card — client/src/mode.ts)
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 400000 });
  await p.waitForTimeout(3000);
  const r = await T(p);
  ok(`[skip] after reload: still skipped, nothing locked`, r.stage === "done" && Object.values(r.locks).every((v) => !v));
  ok(`[skip] no page errors (${errors.length})`, errors.length === 0, errors.slice(0, 3).join(" | "));
  await ctx.close();
}

async function free(b) {
  const { ctx, p, errors } = await boot(b, { viewport: { width: 1280, height: 800 } }, "free");
  await enterWorld(p, true, "open"); // the open world (no creator: straight in)
  await p.waitForTimeout(5000);
  const s = await T(p);
  const ui = await p.evaluate(() => ({ card: !!document.querySelector(".sy-tut:not([hidden])"), pop: !!document.querySelector(".sy-popwrap"), dim: document.body.classList.contains("sy-lock-phone") }));
  ok(`[free] open world: no orientation, nothing locked, no story pop-ups (${JSON.stringify(s.locks)})`, !s.on && Object.values(s.locks).every((v) => !v) && !ui.card && !ui.pop && !ui.dim);
  await p.keyboard.press("Tab"); await p.waitForTimeout(500);
  const tabs = await p.evaluate(() => [...document.querySelectorAll(".gt-phone [data-tab]")].map((b) => b.dataset.tab));
  ok(`[free] the Phone opens with every tab (${tabs.length})`, tabs.join(",") === "Home,Inbox,Activities,Collection,Settings");
  await p.keyboard.press("Tab");
  const tx = await p.evaluate(() => window.__toasts.filter((t) => /📱/.test(t.text)).map((t) => t.text));
  ok(`[free] no story cast texts (${tx.length} texts: ${tx.join(" | ").slice(0, 100)})`, !tx.some((t) => /Maya|Riley|RA\b/.test(t)) && tx.length <= 1);
  ok(`[free] no page errors (${errors.length})`, errors.length === 0, errors.slice(0, 3).join(" | "));
  await ctx.close();
}

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const which = (process.env.GT_QA_VIEW || "desktop,phone,skip,free").split(",");
  try {
    if (which.includes("desktop")) await play(b, "desktop", { viewport: { width: 1280, height: 800 } }, false);
    if (which.includes("phone")) await play(b, "phone", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }, true); // dsf 1: SwiftShader memory
    if (which.includes("skip")) await skip(b);
    if (which.includes("free")) await free(b);
  } catch (e) { console.error(e); results.crashed = false; }
  await b.close();
  const pass = Object.values(results).every(Boolean);
  console.log(pass ? "STORY TUTORIAL: PASS" : "STORY TUTORIAL: FAIL");
  process.exit(pass ? 0 : 1);
})();

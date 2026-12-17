#!/usr/bin/env node
// Settings sheet + key rebinding (client/src/ui/settings.ts, client/src/input/keymap.ts):
//   Esc opens it when nothing else is open; input is paused while it is open (the world keeps running);
//   rebind Jump → J and Run → K (Shift cleared), conflicts (Photo → M clashes with the map: swap), the new keys work in
//   play and the old ones don't, the help sheet shows the new keys, the map key closes the sheet and opens the map,
//   Phone → Settings → Open, persistence across a reload, Reset all keys.
// Usage: node scripts/qa/settings.cjs [baseUrl=http://127.0.0.1:4740]
const { chromium } = require("playwright");
const path = require("path");
const base = process.argv[2] || "http://127.0.0.1:4740";
const shots = require("./lib/docs.cjs").shotsDir("settings");
const results = {}; const ok = (k, v, d = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (d ? `  (${d})` : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1100, height: 720 } });
  const p = await ctx.newPage();
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  const gt = (f, a) => p.evaluate(f, a);

  const enter = async () => {
    await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0", { timeout: 120000 });
    await p.evaluate(() => { localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); });
    // the landing card: "Are you at Cornell?" → No = the open world, one tap (a reload / a returning player goes straight in)
    await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
    if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
    await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.settings, null, { timeout: 240000 });
    await sleep(3000);
    if (await p.locator(".gt-creator-card").isVisible().catch(() => false)) await p.locator('.gt-creator-card [data-a="done"]').click();
    // a quiet, flat spot on the Arts Quad lawn, facing north
    await gt(() => { window.__gt.tp(-30, -230); window.__gt.player.face(Math.PI); });
    await sleep(2500);
    await p.mouse.click(550, 500); // focus the page (no element)
  };
  /**
   * Highest rise (m) above the start after pressing key and holding it through the rise (a full jump, ~0.77 m; a bare
   * tap is a hop of ~0.38 m by design: player.ts A2). Follows the jump until it lands, not a fixed wall-clock window:
   * headless runs at ~2 fps, where a whole jump takes several seconds.
   */
  /** Rendered frames so far (a page-side rAF counter): waits are in game frames as well as wall time, so a loaded
   * machine (a few fps) and a 60 fps runner both give the game enough ticks. */
  const frames = () => gt(() => { if (!window.__qaF) { window.__qaF = 1; const f = () => { window.__qaF++; requestAnimationFrame(f); }; requestAnimationFrame(f); } return window.__qaF; });
  const jumpWith = async (key) => {
    await sleep(600);
    const y0 = await gt(() => window.__gt.player.pos.y);
    const f0 = await frames();
    await p.keyboard.down(key);
    let top = 0, held = true; const t0 = Date.now();
    while (Date.now() < t0 + 30000) {
      const s = await gt(() => ({ y: window.__gt.player.pos.y, g: window.__gt.player.grounded, f: window.__qaF }));
      const rise = s.y - y0;
      if (held && top > 0.05 && rise < top - 0.01) { await p.keyboard.up(key); held = false; } // past the apex
      top = Math.max(top, rise);
      if (Date.now() > t0 + 1800 && s.f - f0 >= 12 && (top < 0.05 || (s.g && !held))) break; // no jump (after ≥ 12 frames), or landed
      await sleep(60);
    }
    if (held) await p.keyboard.up(key);
    await sleep(300);
    return top;
  };
  /** Top speed (m/s) while holding the keys. */
  const holdSpeed = async (keys, ms = 3500) => {
    for (const k of keys) await p.keyboard.down(k);
    let top = 0; const end = Date.now() + ms, f0 = await frames();
    // ≥ 40 rendered frames as well: up to speed even at a few fps
    while (Date.now() < end || (await frames()) - f0 < 40) { top = Math.max(top, await gt(() => window.__gt.player.speed)); await sleep(80); }
    for (const k of [...keys].reverse()) await p.keyboard.up(k);
    await sleep(1200);
    return top;
  };
  const binds = (id) => gt((i) => window.__gt.settings.keymap.binds(i), id);
  const isOpen = () => gt(() => window.__gt.settings.isOpen);

  await enter();
  await gt(() => window.__gt.settings.keymap.reset());
  ok("defaults before: Space jumps", (await jumpWith("Space")) > 0.4);

  // ── Esc opens the sheet; input paused, world running ──
  await p.keyboard.press("Escape"); await sleep(800);
  ok("Esc (nothing open) opens Settings", await isOpen());
  await p.screenshot({ path: path.join(shots, "settings-controls.png") });
  const pos0 = await gt(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  await p.keyboard.down("KeyW"); await sleep(2000); await p.keyboard.up("KeyW");
  const pos1 = await gt(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  ok("W while Settings is open: the player stays put", Math.hypot(pos1.x - pos0.x, pos1.z - pos0.z) < 0.05);
  const ticking = await gt(async () => { let n = 0; await new Promise((r) => { const f = () => { if (++n < 5) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }); return n; });
  ok("the world keeps rendering under the sheet", ticking === 5);

  // ── rebind Jump → J ──
  await p.click('[data-bind="jump"][data-slot="0"]'); await sleep(300);
  ok("click a key: waits for a new one", (await gt(() => window.__gt.settings.debug().capture?.id)) === "jump");
  await p.keyboard.press("KeyJ"); await sleep(400);
  ok("Jump → J", JSON.stringify(await binds("jump")) === '["KeyJ"]', JSON.stringify(await binds("jump")));

  // ── rebind Run (sprint) → K, clear the second Shift ──
  await p.click('[data-bind="run"][data-slot="0"]'); await sleep(200); await p.keyboard.press("KeyK"); await sleep(300);
  await p.click('[data-bind="run"][data-slot="1"]'); await sleep(200); await p.keyboard.press("Backspace"); await sleep(300);
  ok("Run → K only (Shift keys cleared)", JSON.stringify(await binds("run")) === '["KeyK"]', JSON.stringify(await binds("run")));

  // ── a reserved key is refused ──
  await p.click('[data-bind="sit"][data-slot="0"]'); await sleep(200); await p.keyboard.press("Digit2"); await sleep(300);
  ok("reserved key (2) refused with a note", JSON.stringify(await binds("sit")) === '["KeyC"]' && /reserved/i.test(await p.locator(".gt-kb-note").innerText().catch(() => "")));
  await p.keyboard.press("Escape"); await sleep(300); // cancel the capture (sheet stays open)
  ok("Esc while waiting for a key cancels the capture, sheet stays open", (await isOpen()) && !(await gt(() => window.__gt.settings.debug().capture)));

  // ── conflict: Photo → M (the map's key) ──
  await p.click('[data-bind="photo"][data-slot="0"]'); await sleep(200); await p.keyboard.press("KeyM"); await sleep(500);
  const conf = await p.locator(".gt-kb-conf").innerText().catch(() => "");
  ok("conflict shown (M already opens the map)", /Campus map/.test(conf), conf.replace(/\s+/g, " ").slice(0, 90));
  ok("nothing changed until you choose", JSON.stringify(await binds("photo")) === '["KeyP"]' && JSON.stringify(await binds("map")) === '["KeyM"]');
  await p.locator(".gt-kb-conf").scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(shots, "settings-conflict.png") });
  await p.click(".gt-kb-conf [data-swap]"); await sleep(400);
  ok("Swap: Photo = M, Campus map = P", JSON.stringify(await binds("photo")) === '["KeyM"]' && JSON.stringify(await binds("map")) === '["KeyP"]');
  // and back (cancel path first)
  await p.click('[data-bind="map"][data-slot="0"]'); await sleep(200); await p.keyboard.press("KeyM"); await sleep(400);
  await p.click(".gt-kb-conf [data-cancel]"); await sleep(300);
  ok("Cancel leaves both as they were", JSON.stringify(await binds("map")) === '["KeyP"]' && !(await p.locator(".gt-kb-conf").count()));
  await p.click('[data-reset="photo"]'); await sleep(200); await p.click('[data-reset="map"]'); await sleep(300);
  ok("per-action reset (↺): Photo = P, Campus map = M", JSON.stringify(await binds("photo")) === '["KeyP"]' && JSON.stringify(await binds("map")) === '["KeyM"]');
  // one key, one meaning: the snowball throw has its own key, and taking F for it would collide with the camera views
  ok("snowball throw (Z) and camera view (F) are separate; F for the throw is a conflict", JSON.stringify(await gt(() => window.__gt.settings.keymap.conflicts("throw", "KeyF"))) === '["view"]' && (await gt(() => window.__gt.settings.keymap.duplicates())).length === 0);
  await p.locator(".gt-set-body").evaluate((e) => { e.scrollTop = 0; });
  await p.screenshot({ path: path.join(shots, "settings-rebound.png") });
  await p.keyboard.press("Escape"); await sleep(600);
  ok("Esc closes Settings", !(await isOpen()));

  // ── in play: the new keys work, the old ones don't ──
  const jSpace = await jumpWith("Space"), jJ = await jumpWith("KeyJ");
  ok(`Space no longer jumps (rise ${jSpace.toFixed(2)} m)`, jSpace < 0.15);
  ok(`J jumps (rise ${jJ.toFixed(2)} m)`, jJ > 0.4);
  const walk = await holdSpeed(["KeyW"]);
  const shiftRun = await holdSpeed(["Shift", "KeyW"]);
  const zRun = await holdSpeed(["KeyK", "KeyW"]);
  ok(`Shift+W only walks now (${shiftRun.toFixed(1)} m/s; walk ${walk.toFixed(1)})`, shiftRun < 3.3); // walking is 2.8 m/s since d957578, running ≥ 4
  ok(`K+W runs (${zRun.toFixed(1)} m/s)`, zRun > 3.4);

  // ── the help sheet shows the current keys ──
  await p.keyboard.press("Shift+Slash"); await sleep(1200);
  const help = await gt(() => Object.fromEntries([...document.querySelectorAll(".gt-keys > div")].map((d) => [d.querySelector("dd")?.textContent.trim(), d.querySelector("dt")?.textContent.trim()])));
  const row = (label) => help[label] ?? "";
  ok(`help: Jump shows J ("${row("Jump")}")`, /^J$/.test(row("Jump").trim()));
  ok(`help: Run shows K ("${row("Run · double-tap to sprint")}")`, /K/.test(row("Run · double-tap to sprint")) && !/Shift/.test(row("Run · double-tap to sprint")));
  await p.screenshot({ path: path.join(shots, "settings-help.png") });
  // help → "Change keys and settings"
  await p.click("[data-keys]"); await sleep(700);
  ok("help sheet link opens Settings (and closes help)", (await isOpen()) && !(await gt(() => !!document.querySelector(".gt-hud.has-sheet"))));
  // the map key closes Settings and opens the map
  await p.keyboard.press("KeyM"); await sleep(1200);
  ok("M with Settings open: Settings closes, the map opens", !(await isOpen()) && (await gt(() => !!document.querySelector('.gt-sheet[aria-hidden="false"]'))));
  await p.keyboard.press("Escape"); await sleep(800);
  ok("Esc closes the map without opening Settings", !(await isOpen()) && !(await gt(() => !!document.querySelector('.gt-sheet[aria-hidden="false"]'))));
  // Phone → Settings → Open
  await p.keyboard.press("Tab"); await sleep(800);
  await p.click('.ph-tabs [data-tab="Settings"]'); await sleep(500);
  await p.screenshot({ path: path.join(shots, "settings-phone.png") });
  await p.click("[data-allset]"); await sleep(700);
  ok("Phone → Settings → Open: the sheet, phone closed", (await isOpen()) && !(await gt(() => window.__gt.extras.phone.isOpen)));
  for (const t of ["Camera", "Display & sound", "Play", "Character"]) {
    await p.click(`.gt-set-tabs [data-tab="${t}"]`); await sleep(400);
    const slug = t.toLowerCase().replace(/[^a-z]+/g, "-");
    await p.screenshot({ path: path.join(shots, `settings-${slug}.png`) });
  }
  await p.click('.gt-set-tabs [data-tab="Camera"]'); await sleep(300);
  ok("Camera tab: the view picker", await p.locator(".gt-set .gt-cam-sel").count() === 1);
  await p.click('.gt-set-tabs [data-tab="Play"]'); await sleep(300);
  ok("Play tab: Gorge mode switch", await p.locator(".gt-set .gt-gorge [data-g]").count() === 2);
  ok("Play tab (open world): 'Play Story Mode', no Story / Free roam switch", /Play Story Mode/.test(await p.locator(".gt-set [data-sw]").innerText().catch(() => "")) && !(await p.locator(".gt-set [data-sm]").count()));
  await p.click('.gt-set-tabs [data-tab="Character"]'); await sleep(300);
  ok("Character tab (open world): Edit look", await p.locator(".gt-set [data-avatar]").isVisible());
  await p.click(".gt-set-resume"); await sleep(500);
  ok("Resume closes it, sections leave no duplicate controls behind", !(await isOpen()) && (await p.locator(".gt-set .gt-cam-sel").count()) === 0);

  // ── persistence across a reload ──
  await enter();
  ok("after reload: Jump is still J, Run still K", JSON.stringify(await binds("jump")) === '["KeyJ"]' && JSON.stringify(await binds("run")) === '["KeyK"]');
  ok("after reload: J jumps", (await jumpWith("KeyJ")) > 0.4);
  ok("after reload: Space doesn't", (await jumpWith("Space")) < 0.15);

  // ── Reset all keys ──
  await p.keyboard.press("Escape"); await sleep(800);
  await p.click("[data-resetall]"); await sleep(400);
  ok("Reset all keys: defaults back, nothing stored", (await gt(() => window.__gt.settings.keymap.isDefault())) && (await gt(() => localStorage.getItem("gt_keys"))) === null);
  await p.keyboard.press("Escape"); await sleep(600);
  ok("after reset: Space jumps", (await jumpWith("Space")) > 0.4);
  ok("after reset: J doesn't", (await jumpWith("KeyJ")) < 0.15);
  ok(`after reset: Shift+W runs (${(await holdSpeed(["Shift", "KeyW"])).toFixed(1)} m/s)`, (await holdSpeed(["Shift", "KeyW"])) > 3.4);

  ok(`no page errors (${errors.length})`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await b.close();
  const all = Object.values(results).every(Boolean);
  console.log(all ? "ALL OK" : "FAILURES");
  process.exit(all ? 0 : 1);
})();

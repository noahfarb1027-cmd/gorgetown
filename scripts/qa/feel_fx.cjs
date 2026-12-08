#!/usr/bin/env node
// Movement feel QA (docs/GAME-AUDIT.md A3 + A4; client/src/feel/): on a QA build (vite build --mode qa, for __gt.feel)
//   A3  a real Space jump and a 4 m drop fire Player.onJump / onLand; the whoosh + thud nodes are made on the world
//       audio's context; navigator.vibrate (stubbed) is called on the hard landing; the dip + dust run;
//       ?nojuice turns every one of these off
//   A11 the air rush follows speed on the scooter only (not on foot), one build on the same context; ?norush
//   A4  sensitivity 2 doubles the turn per dragged pixel; invert flips the vertical look; settings persist;
//       mouselook is off by default (a click does not lock); the Settings rows render
// Usage: node scripts/qa/feel_fx.cjs [url=http://localhost:4824]
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:4824";
const ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=user-gesture-required"];
const results = {}; const ok = (k, v, d = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (d ? `  (${d})` : "")); };

async function boot(b, query) {
  const p = await b.newPage({ viewport: { width: 1000, height: 640 } });
  p.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 200)));
  await p.addInitScript(() => {
    window.__ctxs = 0; const AC = window.AudioContext; window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__ctxs++; } };
    window.__vib = []; navigator.vibrate = (ms) => { window.__vib.push(ms); return true; };
    const W2 = WebGL2RenderingContext.prototype, cws = W2.clientWaitSync; // skip draws (main.ts gpuBusy) to keep frames quick
    W2.clientWaitSync = function (...a) { return window.__noDraw ? this.TIMEOUT_EXPIRED : cws.apply(this, a); };
  });
  await p.goto(base + "/" + query, { timeout: 120000 });
  await p.evaluate(() => { localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); localStorage.setItem("gt_story_mode", "free"); localStorage.setItem("gt_onboard", "done"); });
  await p.waitForSelector("#no", { timeout: 60000 });
  await p.evaluate(() => document.querySelector("#no").click());
  await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 200000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { for (const el of document.querySelectorAll("button")) if (/free roam|explore|skip|later|open world/i.test(el.textContent || "")) { el.click(); break; } });
  if (await p.locator(".gt-creator-card").count()) await p.locator('.gt-creator-card [data-a="done"]').click().catch(() => {});
  await p.waitForTimeout(500);
  await p.mouse.click(500, 330); // a trusted gesture: the world audio context starts
  await p.waitForFunction(() => window.__gt.extras.audio.state().ctx === "running", null, { timeout: 30000 }).catch(() => {});
  await p.evaluate(() => { window.__noDraw = true; window.__gt.tp(18.3, 8.1); });
  await p.waitForFunction(() => window.__gt.player.grounded, null, { timeout: 30000 }).catch(() => {});
  return p;
}
const F = (p) => p.evaluate(() => ({ ...window.__gt.feel(), vib: window.__vib.slice(), ctxs: window.__ctxs }));

async function juice(p, tag) {
  await p.keyboard.press("Space");
  await p.waitForFunction(() => window.__gt.feel().lands > 0 || !window.__gt.feel().on, null, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(400);
  const j = await F(p);
  await p.evaluate(() => { const P = window.__gt.player; P.pos.y += 4; P.vel.set(0, 0, 0); });
  await p.waitForFunction(() => window.__gt.feel().hard > 0, null, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(300);
  const h = await F(p);
  console.log(`  [${tag}] after jump`, JSON.stringify(j), "\n  after drop", JSON.stringify(h));
  return { j, h };
}

(async () => {
  const b = await chromium.launch({ args: ARGS });
  // ── A3 on ──
  let p = await boot(b, "?hour=14&wx=clear&q=low&intro=0&life=0");
  const on = await juice(p, "juice");
  ok("onJump hook ran on a Space jump", on.j.jumps >= 1, `jumps=${on.j.jumps}`);
  ok("onLand hook ran on touch-down", on.j.lands >= 1, `lands=${on.j.lands}`);
  ok("whoosh + thud nodes made on the world AudioContext", on.h.nodes >= 8, `nodes=${on.h.nodes}`);
  ok("no extra AudioContext (the world audio's one is reused)", on.h.ctxs === 1, `contexts=${on.h.ctxs}`);
  ok("hard landing: dust puff + camera dip", on.h.hard >= 1 && on.h.dust >= 1 && on.h.dips >= 1, `hard=${on.h.hard} dust=${on.h.dust} dips=${on.h.dips}`);
  ok("hard landing: navigator.vibrate(15–30)", on.h.vibes >= 1 && on.h.vib.length >= 1 && on.h.vib.every((m) => m >= 15 && m <= 30), `vib=${JSON.stringify(on.h.vib)}`);
  ok("plain jump landing does not buzz", on.j.vib.length === 0);

  // ── A11 air rush (feel/rush.ts): by speed, only on the scooter / a bike / the glider, on the same context ──
  const R = (p) => p.evaluate(() => window.__gt.rush());
  const ride = async (scoot, v) => {
    await p.evaluate(([scoot, v]) => { const P = window.__gt.player; if (P.input.scooter !== scoot) P.input.setScooter(scoot); window.__rushV = v; }, [scoot, v]);
    // hold the speed each frame (no keys at ~2 fps); the rush samples at 20 Hz of game time
    await p.evaluate(() => new Promise((res) => { let n = 0; const f = () => { const P = window.__gt.player, a = P.ry; P.vel.set(-Math.sin(a) * window.__rushV, P.vel.y, -Math.cos(a) * window.__rushV); if (++n < 14) requestAnimationFrame(f); else res(); }; f(); }));
    return R(p);
  };
  const walk = await ride(false, 7), slow = await ride(true, 8), fast = await ride(true, 17);
  ok("air rush: silent on foot even at a sprint's speed", walk.level === 0 && walk.speed === 0, JSON.stringify(walk));
  ok("air rush: scooter at 17 m/s louder and brighter than at 8 m/s", fast.level > slow.level + 0.3 && slow.level > 0 && fast.freq > slow.freq && fast.live, `level ${slow.level.toFixed(2)} → ${fast.level.toFixed(2)}, band ${slow.freq} → ${fast.freq} Hz`);
  ok("air rush: built once on the world AudioContext (no second context)", fast.builds === 1 && (await p.evaluate(() => window.__ctxs)) === 1, `builds=${fast.builds}`);
  await p.evaluate(() => window.__gt.player.input.setScooter(false));

  // ── A4 look ──
  const drag = async (dx, dy) => {
    const before = await p.evaluate(() => { const I = window.__gt.player.input; I.pitch = 0.5; return { yaw: I.yaw, pitch: I.pitch }; });
    await p.mouse.move(500, 300); await p.mouse.down(); await p.mouse.move(500 + dx, 300 + dy, { steps: 4 }); await p.mouse.up();
    const after = await p.evaluate(() => { const I = window.__gt.player.input; return { yaw: I.yaw, pitch: I.pitch }; });
    return { dyaw: after.yaw - before.yaw, dpitch: after.pitch - before.pitch };
  };
  await p.evaluate(() => { window.__gt.look.setSens(1); window.__gt.look.setInvert(false); });
  const s1 = await drag(100, 40);
  await p.evaluate(() => window.__gt.look.setSens(2));
  const s2 = await drag(100, 40);
  const r = s2.dyaw / s1.dyaw, rp = s2.dpitch / s1.dpitch;
  ok("sensitivity 2 doubles the turn per pixel", Math.abs(r - 2) < 0.05 && Math.abs(rp - 2) < 0.05, `yaw/px ${(s1.dyaw / 100).toFixed(4)} → ${(s2.dyaw / 100).toFixed(4)} (×${r.toFixed(3)}), pitch ×${rp.toFixed(3)}`);
  await p.evaluate(() => { window.__gt.look.setSens(1); window.__gt.look.setInvert(true); });
  const inv = await drag(0, 40);
  ok("invert flips the vertical look", s1.dpitch > 0 && inv.dpitch < 0 && Math.abs(inv.dpitch + s1.dpitch) < 1e-3, `pitch ${s1.dpitch.toFixed(3)} → ${inv.dpitch.toFixed(3)}`);
  ok("inverted drag leaves yaw alone", Math.abs(inv.dyaw) < 1e-6);
  const ls = await p.evaluate(() => [localStorage.getItem("gt_look_sens"), localStorage.getItem("gt_look_invert"), localStorage.getItem("gt_mouselock")]);
  ok("look settings persist (gt_look_sens / gt_look_invert)", ls[0] === "1" && ls[1] === "1", JSON.stringify(ls));
  // mouselook: off by default → a click on the view never locks
  await p.mouse.click(500, 300); await p.waitForTimeout(300);
  ok("mouselook off by default: a click does not lock the pointer", (await p.evaluate(() => document.pointerLockElement)) === null && ls[2] === null);
  const center = await p.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return e?.tagName + "." + (e?.className || ""); });
  ok("the view's centre is the canvas (a lock would not self-release)", /^CANVAS/.test(center), center);
  // Settings rows
  await p.evaluate(() => window.__gt.settings.open());
  await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('[data-tab="Camera"]')?.click());
  const cam = await p.evaluate(() => ({ sens: !!document.querySelector(".gt-set [data-sens]"), inv: !!document.querySelector(".gt-set [data-inv]"), ml: !!document.querySelector(".gt-set [data-ml]") }));
  ok("Settings → Camera: sensitivity, invert, mouselook rows", cam.sens && cam.inv && cam.ml, JSON.stringify(cam));
  await p.evaluate(() => document.querySelector('[data-tab="Display & sound"]')?.click());
  ok("Settings → Display & sound: Vibration row", await p.evaluate(() => !!document.querySelector(".gt-set [data-vib]")));
  // Vibration Off (the Settings button) → the next hard landing does not buzz
  await p.evaluate(() => document.querySelector('.gt-set [data-vib="0"]')?.click());
  const vset = await p.evaluate(() => localStorage.getItem("gt_vibrate"));
  await p.evaluate(() => window.__gt.settings.close?.());
  await p.keyboard.press("Escape").catch(() => {});
  await p.waitForTimeout(300);
  const h0 = (await F(p)).hard;
  await p.evaluate(() => { const P = window.__gt.player; P.pos.y += 4; P.vel.set(0, 0, 0); });
  await p.waitForFunction((h) => window.__gt.feel().hard > h, h0, { timeout: 60000 }).catch(() => {});
  const vo = await F(p);
  ok("Vibration Off (saved gt_vibrate=0): a hard landing does not buzz", vset === "0" && vo.hard > h0 && vo.vib.length === on.h.vib.length, `hard ${h0}→${vo.hard} vib=${JSON.stringify(vo.vib)}`);
  await p.evaluate(() => window.__gt.look.setInvert(false));
  await p.close();

  // ── ?nojuice ──
  p = await boot(b, "?hour=14&wx=clear&q=low&intro=0&life=0&nojuice&norush");
  const nj = await juice(p, "nojuice");
  const landed = await p.evaluate(() => window.__gt.player.grounded);
  ok("?nojuice: no hooks, sounds, buzz, dust or dip", !nj.h.on && nj.h.jumps === 0 && nj.h.lands === 0 && nj.h.nodes === 0 && nj.h.vib.length === 0 && nj.h.dust === 0 && nj.h.dips === 0 && landed, JSON.stringify(nj.h));
  await p.evaluate(() => window.__gt.player.input.setScooter(true));
  await p.evaluate(() => new Promise((res) => { let n = 0; const f = () => { window.__gt.player.vel.set(0, 0, -17); if (++n < 14) requestAnimationFrame(f); else res(); }; f(); }));
  const nr = await p.evaluate(() => window.__gt.rush());
  ok("?norush: no air rush on a fast scooter", !nr.on && nr.builds === 0 && nr.level === 0, JSON.stringify(nr));
  await p.close();
  await b.close();
  const n = Object.keys(results).length, pass = Object.values(results).filter(Boolean).length;
  console.log(`\n${pass}/${n} passed`);
  process.exit(pass === n ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });

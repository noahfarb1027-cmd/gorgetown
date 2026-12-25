#!/usr/bin/env node
/**
 * Mini-game QA: plays every activity end-to-end through the real runner (client/dev/activity.html) with REAL inputs
 * (keyboard / mouse / touch taps on the on-screen controls), and asserts
 *   intro card (headline, goal, controls) → Play → countdown → play → results card (score, best, Play again, Done)
 *   → Done → runner released (no .ga layer, body not .ga-on, harness says "Back on campus.") with no page errors.
 * Bots read a small read-only snapshot each game publishes on window.__act (client/src/activities/fx.ts `qa()`)
 * only to TIME their inputs; every action is a real key press / click / tap.
 *
 * Usage: node scripts/qa/games.cjs [base=http://localhost:4174] [--only=a,b] [--touch] [--lose] [--par=3] [--shots=docs/screens] [--world]
 *   base must serve the QA build (client/vite.qa.config.ts → dev/activity.html).
 *   --par=N  games in parallel (default 1; software-GL boxes slow down sharply with more)
 *   --timeout=S  give up on a bot after S seconds (default 900)
 *   --touch  phone viewport (390×844, hasTouch) using the on-screen buttons / taps.
 *   --lose   bots play badly / idle and the run must end NOT passed (and still release cleanly).
 *   --again  after the results card, test Play again (fresh HUD) → pause → Leave run instead of Done.
 *   --world  instead: in the real game, launch every activity from its world marker / interior hotspot (press E → intro → Esc).
 *   --shots  write one mid-play screenshot per game: <dir>/game-<key>.png (desktop) or game-<key>-touch.png.
 *   --repeat=N  play each game N times (pass rates). Chimes only: --jitter=MS [--slip=P] [--drop=P] [--chimes=easy|normal]
 *            plays like a person (timing error σ = MS) instead of perfectly; e.g. --only=chimes --jitter=80 --repeat=5.
 * Exit code 0 only if every game passed every check.
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4174").replace(/\/$/, "");
const TOUCH = flag("touch"), LOSE = flag("lose"), PAR = +opt("par", 1), SHOTS = opt("shots", null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────── input helpers (real events only) ─────────────────────────
function api(page) {
  const vp = () => page.viewportSize();
  const a = {
    page,
    act: () => page.evaluate(() => window.__act ?? null),
    state: () => page.evaluate(() => document.querySelector(".ga")?.dataset.state ?? null),
    playing: async () => (await a.state()) === "play",
    press: (k) => page.keyboard.press(k),
    down: (k) => page.keyboard.down(k),
    up: (k) => page.keyboard.up(k),
    /** tap/click at a viewport fraction (0..1) of the stage */
    tapAt: async (fx, fy) => { const { width, height } = vp(); const x = fx * width, y = fy * height; if (TOUCH) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); },
    /** on-screen runner button (ctx.button id) — tapped on touch, clicked on desktop */
    btn: async (id) => {
      const b = page.locator(`.ga-btn[data-id="${id}"]`);
      if (!TOUCH) return b.click({ timeout: 2000 });
      // a real finger tap at the button's centre (CDP touch events; locator.tap waits for "stable" on pulsing buttons)
      const bx = (a._boxes ??= new Map()); const r = bx.get(id) ?? (await b.boundingBox({ timeout: 2000 }).catch(() => null)); if (!r) return; bx.set(id, r);
      const s = await session(page), pt = { x: r.x + r.width / 2, y: r.y + r.height / 2, id: 99 };
      await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pt] });
      await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    },
    /** press-and-hold an on-screen button (pointer down … up) */
    holdBtn: async (id, ms) => {
      const box = await page.locator(`.ga-btn[data-id="${id}"]`).boundingBox(); if (!box) return;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      if (TOUCH) await touchHold(page, x, y, ms); else { await page.mouse.move(x, y); await page.mouse.down(); await sleep(ms); await page.mouse.up(); }
    },
    /** click / finger-tap the n-th element matching sel (CDP touch on phones) */
    hit: async (sel, n = 0) => {
      const l = page.locator(sel).nth(n);
      if (!TOUCH) return l.click({ timeout: 2000 }).catch(() => {});
      const r = await l.boundingBox({ timeout: 2000 }).catch(() => null); if (!r) return; // gone (run just ended)
      const s = await session(page), pt = { x: r.x + r.width / 2, y: r.y + r.height / 2, id: 98 };
      await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pt] });
      await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    },
    /** click/tap any element in the activity HUD */
    el: async (sel) => { const l = page.locator(`.ga-hud ${sel}`).first(); if (TOUCH) await a.hit(`.ga-hud ${sel}`); else await l.click({ timeout: 2000 }).catch(() => {}); }, // HUDs re-render: a miss just retries
    /** drag on the stage (joystick on touch / mouse drag) from (fx,fy) by (dx,dy) px over ms */
    drag: async (fx, fy, dx, dy, ms = 300) => {
      const { width, height } = vp(); const x = fx * width, y = fy * height;
      if (TOUCH) await touchDrag(page, x, y, dx, dy, ms);
      else { await page.mouse.move(x, y); await page.mouse.down(); const n = Math.max(2, Math.round(ms / 30)); for (let i = 1; i <= n; i++) { await page.mouse.move(x + (dx * i) / n, y + (dy * i) / n); await sleep(ms / n); } await page.mouse.up(); }
    },
    sleep,
  };
  return a;
}
let cdp = new WeakMap();
async function session(page) { if (!cdp.has(page)) cdp.set(page, await page.context().newCDPSession(page)); return cdp.get(page); }
async function touchHold(page, x, y, ms) {
  const s = await session(page);
  await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
  await sleep(ms);
  await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
async function touchDrag(page, x, y, dx, dy, ms) {
  const s = await session(page), n = Math.max(3, Math.round(ms / 30));
  await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 2 }] });
  for (let i = 1; i <= n; i++) { await s.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / n, y: y + (dy * i) / n, id: 2 }] }); await sleep(ms / n); }
  await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
/** Hold a touch joystick at (x,y)+(dx,dy) until `until()` resolves truthy or ms elapse. Desktop: hold keys instead. */
async function stickWhile(a, dir, untilFn, ms) {
  const page = a.page, t0 = Date.now();
  if (!TOUCH) {
    const keys = []; if (dir.y > 0.3) keys.push("KeyW"); if (dir.y < -0.3) keys.push("KeyS"); if (dir.x > 0.3) keys.push("KeyD"); if (dir.x < -0.3) keys.push("KeyA");
    for (const k of keys) await page.keyboard.down(k);
    while (Date.now() - t0 < ms && !(await untilFn())) await sleep(60);
    for (const k of keys) await page.keyboard.up(k);
    return;
  }
  const s = await session(page), { width, height } = page.viewportSize(), x = width * 0.25, y = height * 0.72;
  await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 3 }] });
  await s.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dir.x * 50, y: y - dir.y * 50, id: 3 }] });
  while (Date.now() - t0 < ms && !(await untilFn())) await sleep(60);
  await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** Multi-finger touch over CDP: named fingers that can be down at the same time (e.g. SPRINT + ▶). */
class Fingers {
  constructor(page) { this.page = page; this.down = new Map(); this.n = 10; }
  async pts() { return [...this.down.values()]; }
  async press(name, sel) {
    if (this.down.has(name)) return;
    const b = (this.boxes ??= new Map()).get(sel) ?? (await this.page.locator(sel).boundingBox()); if (!b) return; this.boxes.set(sel, b);
    const s = await session(this.page);
    this.down.set(name, { x: b.x + b.width / 2, y: b.y + b.height / 2, id: this.n++ });
    await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [...this.down.values()] });
  }
  async release(name) {
    if (!this.down.has(name)) return;
    this.down.delete(name);
    const s = await session(this.page);
    // CDP: a touchEnd carries no points; lifting one finger while others stay down is a touchMove without it
    if (this.down.size) await s.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [...this.down.values()] });
    else await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  /** Put a finger at (x,y) or move it there (touchMove for every finger, as on a real screen). */
  async at(name, x, y) {
    const s = await session(this.page);
    if (!this.down.has(name)) { this.down.set(name, { x, y, id: this.n++ }); await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [...this.down.values()] }); return; }
    const p = this.down.get(name); p.x = x; p.y = y;
    await s.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [...this.down.values()] });
  }
  async all() { for (const k of [...this.down.keys()]) await this.release(k); }
}
/** Hold a "button": key on desktop, on-screen ctx.button finger on touch. */
async function hold(a, f, on, key, btnId) {
  if (TOUCH) { if (on) await f.press(btnId, `.ga-btn[data-id="${btnId}"]`); else await f.release(btnId); }
  else { if (on && !f.keys?.has(key)) { (f.keys ??= new Set()).add(key); await a.page.keyboard.down(key); } else if (!on && f.keys?.has(key)) { f.keys.delete(key); await a.page.keyboard.up(key); } }
}
/** Hold left/right (keys A/D on desktop, the on-screen ◀ ▶ buttons on touch) according to steer(s) ∈ [-1, 1], until done(s).
 *  `extra(s, f)` can hold more buttons each tick (sprint, spin…). */
async function steerLoop(a, steer, done, extra, opts = {}) {
  const f = new Fingers(a.page);
  while (await a.playing()) {
    const s = await a.act(); if (!s) { await sleep(50); continue; }
    if (await done(s)) break;
    if (process.env.GT_DEBUG && Date.now() % 2000 < 60) console.log("   ·", JSON.stringify(s).slice(0, 160));
    const v = steer(s), dir = v > 0.12 ? 1 : v < -0.12 ? -1 : 0;
    if (extra) await extra(s, f);
    if (TOUCH && opts.stick) { // analog: the runner's floating thumb-stick (drag on the left half of the screen)
      const { width, height } = a.page.viewportSize(), cx = width * 0.3, cy = height * 0.55;
      if (!f.down.has("stick")) { await f.at("stick", cx, cy); await sleep(20); }
      await f.at("stick", cx + Math.max(-1, Math.min(1, v)) * 56, cy - (opts.stickY ?? 0) * 56);
      await sleep(30); continue;
    }
    await hold(a, f, dir < 0, "KeyA", "left"); await hold(a, f, dir > 0, "KeyD", "right");
    // small corrections are short taps (a held key overshoots at bot latency); big ones stay held
    if (dir && Math.abs(v) < 0.7) { await sleep(Math.abs(v) * 140); await hold(a, f, false, "KeyA", "left"); await hold(a, f, false, "KeyD", "right"); }
    await sleep(30);
  }
  await f.all(); for (const k of [...(f.keys ?? [])]) await a.page.keyboard.up(k);
}
const wrapA = (x) => Math.atan2(Math.sin(x), Math.cos(x));

// ───────────────────────── per-game bots ─────────────────────────
// Each bot plays until the runner leaves "play" (results), or gives up. `lose` = play badly / idle.
const until = async (a, fn, ms = 60000, step = 25) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!(await a.playing())) return false; const v = await fn(); if (v) return v; await sleep(step); } return false; };
const idle = async (a, ms = 400000) => { await until(a, async () => false, ms, 300); };

/**
 * Shelver regression ("after you get one right, every Enter / move pops it out again"): shelve a book correctly, press
 * Enter at once, then move the marker 10 times. Every placement may drop ONE book in and show ONE score pop; moving
 * must never replay a drop-in (same book animating twice), add a pop, or change the tally.
 */
async function shelverRepop(a, s) {
  const page = a.page;
  await page.evaluate(() => {
    const w = window; w.__shAnim = []; w.__shPops = 0;
    document.addEventListener("animationstart", (e) => { if (e.animationName === "sh-in") w.__shAnim.push(e.target.textContent.trim()); });
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains("fx-pop")) w.__shPops++; }).observe(document.querySelector(".ga-hud"), { childList: true, subtree: true });
  });
  const probe = () => page.evaluate(() => ({ anim: [...window.__shAnim], pops: window.__shPops, act: window.__act }));
  await a.el(`.sh-gap[data-gap="${s.want}"]`);
  await a.press("Enter");
  await sleep(700);
  const m0 = await probe();
  for (let i = 0; i < 10; i++) { await a.press(i % 2 ? "ArrowRight" : "ArrowLeft"); await sleep(120); }
  await sleep(500);
  const m1 = await probe(), fail = [];
  const placedNow = m1.act.placed - s.placed, rightNow = m1.act.right - s.right;
  if (m1.act.right <= s.right) fail.push("the correct placement did not count");
  if (new Set(m1.anim).size !== m1.anim.length) fail.push(`a shelved book dropped in again (${m1.anim.join(" | ")})`);
  if (m1.pops !== placedNow) fail.push(`${m1.pops} score pops for ${placedNow} placements`);
  if (rightNow > placedNow) fail.push("duplicate success");
  // (a drop-in during the moves is fine only for a NEW book: a miss slides the book into its right gap after 1.6 s)
  if (m1.act.placed === m0.act.placed && m1.pops !== m0.pops) fail.push(`10 moves added ${m1.pops - m0.pops} score pops`);
  if (fail.length) throw new Error("shelver re-pop regression: " + fail.join("; "));
  console.log(`      shelver re-pop check ok: ${placedNow} placement(s), ${m1.anim.length} drop-in(s), ${m1.pops} pop(s), no replays on 10 moves`);
}

const BOTS = {
  async dairy_scoop(a, lose) {
    // ticket steps: holder (Q W E / [data-c]) → scoops (1–6 / [data-f], then Space / Drop over the cone) → topping
    // (A S D / [data-t]) → Serve (Enter / [data-a=serve]); a wrong item is tossed (X / [data-a=toss]).
    // lose: grabs the wrong cup or cone and serves it at once, every order ("Wrong order").
    const CK = ["KeyQ", "KeyW", "KeyE"], TK = ["KeyA", "KeyS", "KeyD"];
    let last = "";
    while (await a.playing()) {
      const s = await a.act(); if (!s) { await sleep(50); continue; }
      if (lose) {
        if (s.step === "cont" && s.order !== last) { last = s.order; const c = (s.want + 1) % 3; if (TOUCH) await a.el(`[data-c="${c}"]`); else await a.press(CK[c]); await sleep(150); await a.press("Enter"); }
        await sleep(200); continue;
      }
      if (s.step === "cont") { if (TOUCH) await a.el(`[data-c="${s.want}"]`); else await a.press(CK[s.want]); await sleep(80); continue; }
      if (s.step === "top") { if (TOUCH) await a.el(`[data-t="${s.want}"]`); else await a.press(TK[s.want]); await sleep(80); continue; }
      if (s.step === "fix") { if (TOUCH) await a.el(`[data-a="toss"]`); else await a.press("KeyX"); await sleep(80); continue; }
      if (s.step === "serve") { if (TOUCH) await a.el(`[data-a="serve"]`); else await a.press("Enter"); await sleep(150); continue; }
      if (s.hold !== s.want) { if (TOUCH) await a.el(`[data-f="${s.want}"]`); else await a.press(`Digit${s.want + 1}`); await sleep(60); continue; }
      if (Math.abs(s.x - s.lean) < s.tol * 0.45) { if (TOUCH) await a.btn("drop"); else await a.press("Space"); await sleep(120); }
      else await sleep(8);
    }
  },
  async fish_toss(a, lose) {
    while (await a.playing()) {
      const s = await a.act(); if (!s || s.left <= 0) { await sleep(100); continue; }
      // best-value circle on screen
      const tg = s.targets.filter((q) => q.sx > 0.05 && q.sx < 0.95 && q.sy > 0.15 && q.sy < 0.85).sort((p, q) => q.pts - p.pts)[0] ?? s.targets[0];
      // time the click to land on the next beat (lose: click mid-beat at empty ice)
      // wait in-page, frame by frame, for the ring to close (game time, so it holds at any frame rate); lose: mid-beat
      await a.page.waitForFunction((lose) => { const q = window.__act; return !q || (lose ? Math.abs(q.phase - 0.5) < 0.12 : q.phase > 0.96 || q.phase < 0.04); }, lose, { polling: "raf", timeout: 5000 }).catch(() => {});
      if (lose) await a.tapAt(0.5, 0.9); else await a.tapAt(tg.sx, tg.sy);
      await a.page.waitForFunction(() => { const q = window.__act; return !q || (q.phase > 0.3 && q.phase < 0.7); }, null, { polling: "raf", timeout: 5000 }).catch(() => {});
    }
  },
  async field_goal(a, lose) {
    // Two separate controls: AIM = hold ←/→ (touch: ◀ ▶ buttons), KICK = hold Space (touch: KICK), let go in the green.
    // lose: never aims, taps KICK (a dribble: far too soft).
    const f = new Fingers(a.page);
    const kickDown = (on) => hold(a, f, on, "Space", "kick");
    while (await a.playing()) {
      const s = await a.act(); if (!s) { await sleep(50); continue; }
      if (s.phase !== "aim") { await sleep(40); continue; }
      if (!lose && Math.abs(s.aimX - s.zoneC) > 0.3) { // steer the ring to the middle of the green zone (held key, short taps when close)
        const right = s.aimX < s.zoneC, key = right ? "ArrowRight" : "ArrowLeft", btn = right ? "aimR" : "aimL";
        await hold(a, f, true, key, btn);
        await a.page.waitForFunction(([r]) => { const q = window.__act; return !q || q.phase !== "aim" || (r ? q.aimX >= q.zoneC - 0.25 : q.aimX <= q.zoneC + 0.25); }, [right], { polling: "raf", timeout: 8000 }).catch(() => {});
        await hold(a, f, false, key, btn); await sleep(80); continue;
      }
      await sleep(lose ? 300 : 120);
      await kickDown(true);
      if (lose) await sleep(60);
      // let go a little after the green starts (the needle keeps moving while the key-up travels)
      else await a.page.waitForFunction(() => { const q = window.__act; return !q || q.phase === "flight" || q.phase === "result" || (q.phase === "charge" && q.power >= q.need + Math.min(0.03, (q.top - q.need) * 0.3)); }, null, { polling: "raf", timeout: 8000 }).catch(() => {});
      await kickDown(false);
      await until(a, async () => { const q = await a.act(); return q && q.phase !== "charge" && q.phase !== "aim"; }, 4000, 30);
    }
    await f.all(); for (const k of [...(f.keys ?? [])]) await a.page.keyboard.up(k);
  },
  async prelim(a, lose) {
    let lastI = -1, qs = null;
    while (await a.playing()) {
      const s = await a.act(); if (!s || s.locked || s.i === lastI || s.i < 0) { await sleep(100); continue; }
      if (!qs && s.qs) { // the run's question list: no architect / designer / style questions, none repeated
        qs = s.qs; const arch = qs.filter((q) => /architect|designed|architectural style/i.test(q));
        console.log(`   · prelim: ${qs.length} questions, ${new Set(qs).size} distinct, ${new Set(s.cats).size} categories, ${arch.length} architect`);
        if (arch.length || new Set(qs).size !== qs.length) throw new Error(`prelim question pool: ${arch.length ? `architect question "${arch[0]}"` : "repeated question"}`);
      }
      await sleep(700); // read the question
      const k = lose ? (s.answer + 1) % 4 : s.answer;
      if (TOUCH) await a.el(`.pr-opts button[data-k="${k}"]`); else await a.press(`Digit${k + 1}`);
      lastI = s.i;
    }
  },
  async run_400(a, lose) {
    const stepL = () => (TOUCH ? a.tapAt(0.22, 0.5) : a.press("ArrowLeft")), stepR = () => (TOUCH ? a.tapAt(0.78, 0.5) : a.press("ArrowRight"));
    let n = 0;
    while (await a.playing()) {
      const s = await a.act(); if (!s) { await sleep(50); continue; }
      if (lose) { if (n++ % 6 === 0) await stepL(); else await sleep(150); continue; } // shuffling: same foot, off-beat
      if (s.kickable) { if (TOUCH) await a.btn("kick"); else await a.press("Space"); }
      if (s.side < 0.12 && s.lastFoot !== "L") await stepL();
      else if (s.side > 0.88 && s.lastFoot !== "R") await stepR();
      else await sleep(10);
    }
  },
  async shelver(a, lose) {
    let repop = lose || TOUCH; // regression check runs once, on desktop, on the first scored book
    while (await a.playing()) {
      const s = await a.act(); if (!s || s.lock) { await sleep(80); continue; }
      if (!repop && !s.practice && s.t > 20) { repop = true; await shelverRepop(a, s); continue; }
      const g = lose ? (s.want + 1) % (s.n + 1) : s.want;
      // keyboard on every other book, but never in the last seconds: a stray Enter on the results card means "Play again"
      if (TOUCH || s.placed % 2 || s.t < 5) await a.el(`.sh-gap[data-gap="${g}"]`);
      else { // keyboard: walk the selection to the gap, then Enter
        for (let i = 0; i < 8; i++) await a.press("ArrowLeft");
        for (let i = 0; i < g; i++) await a.press("ArrowRight");
        await a.press("Enter");
      }
      await sleep(450);
    }
  },
  async stargazing(a, lose) {
    if (lose) return idle(a);
    const t0 = Date.now();
    while (await a.playing()) {
      const s = await a.act(); if (!s || !s.vis) { await sleep(150); continue; }
      await sleep(250); // let the view settle
      const q = await a.act(); if (!q || !q.vis) continue;
      // how many constellations are up depends on the real sky (time of day): with few, even a human-paced bot ends
      // before minDurationMs (30 s, wall clock) and the payout is refused as implausible. Hold the last constellation's
      // stars until 33 s have passed, like a player taking their time.
      if (q.ci >= q.n - 1) { const left = 33000 - (Date.now() - t0); if (left > 0) await sleep(left); const r = await a.act(); if (!r || !r.vis) continue; await a.tapAt(r.sx, r.sy); await sleep(1700); continue; }
      await a.tapAt(q.sx, q.sy); await sleep(1700); // human pace (a perfect bot would beat minDurationMs)
    }
  },
  async tour_guide(a, lose) {
    let shown = false;
    while (await a.playing()) {
      const s = await a.act(); if (!s) { await sleep(100); continue; }
      if (!shown && s.route) { shown = true; console.log(`   · route ${s.route.join(" → ")} (${s.walk} m, limit ${s.limit} s)`); } // a new route every run
      if (s.asking) {
        await sleep(600);
        const k = lose ? (s.answer + 1) % 4 : s.answer;
        if (TOUCH) await a.el(`.tg-q [data-k="${k}"]`); else await a.press(`Digit${k + 1}`);
        await sleep(2200); continue;
      }
      await stickWhile(a, { x: 0, y: 1 }, async () => { const q = await a.act(); return !q || q.asking || q.dist < 3.4; }, 30000);
      await sleep(200);
    }
  },
  /**
   * --jitter=MS: a human-like player instead of a perfect one: every press lands at the note's time + N(0, MS) (σ = MS,
   * so a third of the presses are more than MS off), --slip=P of them on a neighbouring lever, --drop=P not at all.
   * --chimes=easy|normal picks the part (default: whatever a first-timer gets by pressing Enter / tapping the first option).
   * Prints the run's accuracy and judgements (window.__act) so pass rates can be compared before / after tuning.
   */
  async chimes(a, lose) {
    const KEYS = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK"];
    const J = +opt("jitter", 0) / 1000, SLIP = +opt("slip", J ? 0.05 : 0), DROP = +opt("drop", J ? 0.03 : 0), part = opt("chimes", null);
    const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };
    await sleep(800);
    if (part === "easy") { if (TOUCH) await a.btn("easy"); else await a.press("Digit1"); }
    else if (part === "normal") { if (TOUCH) await a.btn("normal"); else await a.press("Digit2"); }
    else if (TOUCH) await a.btn("normal"); else await a.press("Enter"); // the default pick
    if (lose) return idle(a);
    const done = new Set(), errs = new Map();
    let last = null;
    while (await a.playing()) {
      const s = await a.act(); if (!s || !s.up) { await sleep(30); continue; }
      last = s;
      const n = s.up.find(([l, t]) => !done.has(`${l}:${t}`) && t > s.songT - 0.05);
      if (!n) { await sleep(30); continue; }
      const id = `${n[0]}:${n[1]}`;
      if (!errs.has(id)) errs.set(id, J ? Math.max(-2.5 * J, Math.min(2.5 * J, J * gauss())) : 0); // one draw per note
      const err = errs.get(id);
      const at = n[1] + err;
      const wait = at - s.songT;
      if (wait > 0.3) { await sleep(Math.min(300, (wait - 0.25) * 400)); continue; }
      done.add(`${n[0]}:${n[1]}`);
      if (J && Math.random() < DROP) continue;
      // (a finger tap takes a little longer to land than a key press: lead it slightly)
      await a.page.waitForFunction(([t, lead]) => { const q = window.__act; return !q || q.songT >= t - lead; }, [at, TOUCH ? 0.09 : 0.015], { polling: "raf", timeout: 3000 }).catch(() => {});
      const lane = J && Math.random() < SLIP ? Math.max(0, Math.min(7, n[0] + (Math.random() < 0.5 ? -1 : 1))) : n[0];
      if (TOUCH) await a.tapAt(s.screen[lane] * 0.5 + 0.5, 0.78); else await a.press(KEYS[lane]);
    }
    const fin = await a.act().catch(() => null) ?? last;
    if (fin) console.log(`   · chimes${J ? ` (jitter σ ${J * 1000} ms, slip ${SLIP}, drop ${DROP})` : ""}: ${fin.part ?? "?"} acc ${Math.round((fin.acc ?? 0) * 100)}%${fin.judge ? ` · ${JSON.stringify(fin.judge)}` : ""}`);
  },
  async lynah_shootout(a, lose) {
    const page = a.page; let lastShot = -1;
    while (await a.playing()) {
      const s = await a.act(); if (!s || s.phase !== "skate" || s.shot === lastShot) { await sleep(60); continue; }
      lastShot = s.shot;
      const c = lose ? [(s.corners[0][0] + s.corners[1][0]) / 2, (s.corners[0][1] + s.corners[2][1]) / 2] : s.corners[s.shot % 4], tx = lose ? 0 : [-0.62, 0.62, -0.62, 0.62][s.shot % 4], ty = lose ? 0.6 : [0.95, 0.95, 0.2, 0.2][s.shot % 4];
      if (TOUCH) { const { width, height } = page.viewportSize(), k = 2.4 / Math.max(320, width); await a.drag(0.5, 0.35, (tx - s.aimX) / k, -(ty - s.aimY) / k, 250); }
      else { const { width, height } = page.viewportSize(); await page.mouse.move(c[0] * width, c[1] * height, { steps: 4 }); }
      await until(a, async () => { const q = await a.act(); return q && q.z < 9.5; }, 15000, 40);
      if (!TOUCH) { const q = await a.act(); const c2 = lose ? [(q.corners[0][0] + q.corners[1][0]) / 2, (q.corners[0][1] + q.corners[2][1]) / 2] : q.corners[q.shot % 4], { width, height } = page.viewportSize(); await page.mouse.move(c2[0] * width, c2[1] * height, { steps: 2 }); } // lose: straight at the goalie
      // hold SHOOT, let go in the green (lose: let go straight away)
      let box = null;
      if (TOUCH) { box = await page.locator(".ls-shoot").boundingBox(); const sess = await page.context().newCDPSession(page); await sess.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 9 }] }); box.sess = sess; }
      else await page.keyboard.down("Space");
      await page.waitForFunction((th) => { const q = window.__act; return !q || q.phase !== "skate" || q.power >= (th ?? q.sweet[0] + 0.05); }, lose ? 0.15 : null, { polling: "raf", timeout: 4000 }).catch(() => {});
      if (TOUCH) await box.sess.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); else await page.keyboard.up("Space");
    }
  },
  async slope_sled(a, lose) {
    if (lose) { // steer hard into the trees / off the gates
      await steerLoop(a, (s) => (s.run % 2 ? 1 : -1), async () => false); return;
    }
    await steerLoop(a, (s) => {
      if (s.crash) return 0;
      let tz = s.gate ? s.gate[1] : -134, tx = s.gate ? s.gate[0] : s.xfin;
      for (const [x, z] of s.trees) tz += z > s.z ? -3 : 3;
      return Math.max(-1, Math.min(1, wrapA(Math.atan2(tz - s.z, tx - s.x) - s.yaw) * 2.2));
    }, async () => false);
  },
  async slope_sprint(a, lose) {
    let sprint = true;
    await steerLoop(a, (s) => {
      if (lose) return 0;
      let sx = (s.zc - s.z) * 0.08;
      for (const [x, z] of s.obs) { const az = z - s.z; sx += (az > 0 ? -1 : 1) * (1.4 - Math.abs(az) / 2.6); }
      return sx;
    }, async (s) => s.done, async (s, f) => {
      if (lose) return; // stroll: never sprint
      if (s.stam < 12) sprint = false; else if (s.stam > 85) sprint = true;
      await hold(a, f, sprint && !s.tired, "Space", "sprint");
    });
    await until(a, async () => false, 15000, 200);
  },
  async tcat_catch(a, lose) {
    const WP = [[-106.6, 570], [-107.6, 530], [-108, 510], [-109.8, 499.8], [-108.8, 488.5], [-105.6, 477.1], [-102.6, 470.8], [-102.8, 467.3], [-102, 455.9], [-102.7, 447.5], [-106.7, 420.6], [-108.8, 410.9], [-110.5, 396.1], [-123, 391.3], [-125.2, 384], [-125, 373.8], [-124, 366.7], [-120, 347.1], [-109.4, 318.7], [-105.8, 304.9], [-102.8, 290.1], [-101.1, 273.1], [-100, 251.5], [-98.8, 209.3], [-101.2, 204.5]];
    let i = 0;
    await steerLoop(a, (s) => {
      if (lose) return 0.6; // jog in circles
      const W = [...WP, s.stop]; let [wx, wz] = W[Math.min(i, W.length - 1)];
      if (Math.hypot(wx - s.x, wz - s.z) < 2.5 && i < W.length - 1) i++;
      for (const [qx, qz] of s.peds) { const ax = qx - s.x, az = qz - s.z, fwd = ax * Math.cos(s.yaw) + az * Math.sin(s.yaw), lat = -ax * Math.sin(s.yaw) + az * Math.cos(s.yaw); if (fwd > 0 && fwd < 4 && Math.abs(lat) < 1) { wx += -Math.sin(s.yaw) * (lat > 0 ? -1.5 : 1.5); wz += Math.cos(s.yaw) * (lat > 0 ? -1.5 : 1.5); } }
      return Math.max(-1, Math.min(1, wrapA(Math.atan2(wz - s.z, wx - s.x) - s.yaw) * 3));
    }, async (s) => s.done, null, { stick: true });
    await until(a, async () => false, 20000, 200);
  },
  async swim_test(a, lose) {
    const arm = (side) => (TOUCH ? a.btn(side) : a.press(side === "L" ? "ArrowLeft" : "ArrowRight"));
    let side = "L", last = 0;
    while (await a.playing()) {
      const s = await a.act(); if (!s) { await sleep(50); continue; }
      const now = Date.now();
      if (process.env.GT_DEBUG && now % 3000 < 40) console.log("   ·", JSON.stringify(s).slice(0, 200));
      if (s.phase === "ready") { if (s.whistle > 0.8) await arm("L"); await sleep(100); continue; }
      if (lose) { if (s.phase === "swim" && now - last > 1500) { last = now; await arm("L"); } await sleep(100); continue; } // sink: never tread
      if (s.phase === "tread") { if (s.treadH < s.bandC - 0.02 && s.treadV < 0.25 && now - last > 180) { last = now; await arm("R"); } await sleep(15); continue; }
      if (s.phase === "swim") {
        if (s.lengthNo < s.lengths && !s.turnPressed && s.dist < 0.6) { await arm("L"); last = now; await sleep(100); continue; }
        if (s.lengthNo < s.lengths && !s.turnPressed && s.dist < 1.7 && s.v > 0.45) { await sleep(10); continue; } // glide in to the turn
        if (s.sinceStroke > 0.5 && s.stamina > 5) { side = side === "L" ? "R" : "L"; await arm(side); }
      }
      await sleep(15);
    }
  },
  async stir_fry(a, lose) {
    if (lose) return idle(a);
    const KEYS = "QWERT";
    while (await a.playing()) {
      const s = await a.act(); if (!s || s.over) { await sleep(80); continue; }
      const t = [...s.tickets].sort((p, q) => p.left - q.left)[0]; if (!t) { await sleep(80); continue; }
      const miss = t.items.find((i) => !s.wok.includes(i));
      if (miss) { const i = s.bins.indexOf(miss); if (TOUCH) await a.hit(".sf-bin", i); else await a.press(`Digit${i + 1}`); await sleep(320); continue; }
      if (s.sauce !== t.sauce) { const i = Math.max(0, s.sauces.indexOf(t.sauce)); if (TOUCH) await a.hit(".sf-sauce", i); else await a.press(`Key${KEYS[i]}`); await sleep(300); continue; }
      if (process.env.GT_DEBUG && Date.now() % 3000 < 90) console.log("   ·", JSON.stringify(s).slice(0, 220));
      if (s.pips < 2) { if (s.heat > 0.68) { if (TOUCH) await a.hit(".sf-toss"); else await a.press("Space"); await sleep(200); } else await sleep(20); continue; }
      if (TOUCH) await a.hit(".sf-serve"); else await a.press("Enter");
      await sleep(600);
    }
  },
  async dragon_build(a, lose) {
    await sleep(1200);
    if (TOUCH) { await a.hit(".db-pat", 2); await a.hit(".db-sw", 4); await a.btn("go"); } else { await a.press("Digit3"); await a.press("KeyQ"); await a.press("Enter"); }
    while (await a.playing()) {
      const s = await a.act(); if (!s || s.phase !== "build" || s.off === null || !s.ready) { await sleep(40); continue; }
      if (lose) { if (Math.abs(s.off) > 0.8) { if (TOUCH) await a.btn("drop"); else await a.press("Space"); await sleep(600); } else await sleep(8); continue; }
      // wait in-page (per frame) for the piece to swing into line, then drop at once
      const ok = await a.page.waitForFunction(() => { const q = window.__act; return !q || q.off === null || Math.abs(q.off) < 0.1; }, null, { polling: "raf", timeout: 6000 }).then(() => true).catch(() => false);
      if (ok) { if (TOUCH) await a.btn("drop"); else await a.press("Space"); await sleep(600); }
    }
  },
};
// games whose activity is gated by date / weather: harness params that make them available
const PARAMS = { slope_sled: "&snow=1", dragon_build: "&dragon=1" };
const MIDSHOT_MS = { default: 9000 };


// ───────────────────────── --world: launch each game from where it lives ─────────────────────────
// Exterior markers: teleport onto the ring, wait for the "Play: …" prompt, press E → intro card → Esc → released.
// Interior hotspots: walk in (enter the building), step onto the hotspot (climbing to its room if needed), press E.
// mirrors each activity's venue.marker (client/src/activities/games/*.ts)
const MARKERS = {
  dairy_scoop: { x: 1092, z: -24, label: "Dairy Bar Scoop" }, dragon_build: { x: 88.6, z: -447.5, label: "Dragon Build" }, field_goal: { x: 440.3, z: 300.8, label: "Field Goal" },
  fish_toss: { x: 488, z: 148, label: "Fish Toss" }, prelim: { x: 200.8, z: 126.5, label: "The Prelim" }, shelver: { x: 603, z: -186, label: "Library Shelver" },
  slope_sled: { x: -146, z: -134, label: "Libe Slope Sledding" }, slope_sprint: { x: -286, z: -128, label: "Libe Slope Sprint" }, stargazing: { x: 792, z: -618, label: "Stargazing" },
  tcat_catch: { x: -105, z: 580, label: "TCAT Catch" }, tour_guide: { x: 15, z: -205, label: "Tour Guide" },
};
// interior hotspot games: the prompt says "Play: <title>"
const TITLES = { run_400: "Barton 400", lynah_shootout: "Lynah Rink Shootout", swim_test: "The Swim Test", stir_fry: "Morrison Stir-Fry", chimes: "The Chimes" };
const INTERIOR = { run_400: ["1001", "run400"], lynah_shootout: ["2613", "shootout"], swim_test: ["2616", "swimtest"], stir_fry: ["3221", "stirfry"], chimes: ["2010T", "chimes"] };
async function worldCheck(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  const page = await ctx.newPage(); const errors = [], cons = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => cons.push(`${m.type()}: ${m.text().slice(0, 160)}`));
  await page.goto(base + "/?hour=14&wx=clear&q=low&intro=0", { timeout: 120000 });
  await page.evaluate(() => { localStorage.setItem("gt_look_set", "1"); });
  await page.waitForSelector("button#no", { timeout: 90000 }); await page.click("button#no"); // landing "Are you at Cornell?" → No = open world
  await page.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 240000 });
  await sleep(4000);
  // free roam if the story mode chooser is up
  await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /free roam/i.test(x.textContent)); b?.click(); });
  await sleep(1500);
  const acts = ["chimes", "dairy_scoop", "dragon_build", "field_goal", "fish_toss", "lynah_shootout", "prelim", "run_400", "shelver", "slope_sled", "slope_sprint", "stargazing", "stir_fry", "swim_test", "tcat_catch", "tour_guide"];
  const out = [];
  const keys = opt("only", null)?.split(",") ?? acts;
  for (const key of keys) {
    let how = "", ok = false, title = "";
    try {
      if (INTERIOR[key]) {
        const [fac, hs] = INTERIOR[key]; how = `inside ${fac} → hotspot ${hs}`;
        // (the interiors module loads lazily after the world: until then enter() is a no-op, so retry)
        for (let i = 0; i < 18 && !(await page.evaluate(() => !!window.__gt.inside())); i++) { await page.evaluate((f) => window.__gt.enter(f), fac); await page.waitForFunction(() => window.__gt.inside(), null, { timeout: 10000 }).catch(() => {}); }
        await page.waitForFunction(() => window.__gt.inside(), null, { timeout: 5000 });
        await sleep(2500);
        for (let hop = 0; hop < 4; hop++) {
          const spot = await page.evaluate((id) => window.__gt.hotspots().find((h) => h.id === id), hs);
          if (spot) {
            // stand on it (props near a hotspot can push you off the exact point: try a few spots within its radius)
            for (const [dx, dz] of [[0, 0], [0, 0.7], [0.7, 0], [-0.7, 0], [0, -0.7], [0, 1.1]]) {
              await page.evaluate(([p, dx, dz]) => { const pl = window.__gt.player; pl.pos.set(p.x + dx, p.y, p.z + dz); pl.vel.set(0, 0, 0); }, [spot.pos, dx, dz]);
              if (await page.waitForFunction(() => /^Play: /.test(document.querySelector(".gt-prompt:not([hidden]) span")?.textContent ?? ""), null, { timeout: 2500 }).then(() => true).catch(() => false)) break;
            }
            break;
          }
          // climb: step onto an exit that leads deeper (not outside) and take it
          const ex = await page.evaluate(() => window.__gt.exits().filter((e) => e.to !== "outside").map((e) => ({ pos: e.pos, to: e.to })));
          if (!ex.length) break;
          const room = await page.evaluate(() => window.__gt.inside()?.id);
          if (process.env.GT_DEBUG) console.log("   · room", room, JSON.stringify(ex.map((e) => e.to)));
          await page.evaluate((p) => { const pl = window.__gt.player; pl.pos.set(p.x, p.y, p.z); pl.vel.set(0, 0, 0); }, ex[hop % ex.length].pos);
          await sleep(900); await page.keyboard.press("KeyE");
          await page.waitForFunction((r) => window.__gt.inside()?.id !== r, room, { timeout: 15000 }).catch(() => {});
          await sleep(2000);
        }
      } else {
        const m = MARKERS[key];
        how = m ? `marker (${m.x}, ${m.z})` : "no marker";
        if (m) await page.evaluate((q) => window.__gt.tp(q.x, q.z), m);
      }
      // exterior: the prompt must name THIS marker (not a stale one from the previous spot); interior: any "Play: …" at the hotspot
      const want = MARKERS[key] && !INTERIOR[key] ? `Play: ${MARKERS[key].label}` : null;
      const prompted = await page.waitForFunction((w) => { const t = document.querySelector(".gt-prompt:not([hidden]) span")?.textContent ?? ""; return w ? t === w : /^Play: /.test(t); }, want, { timeout: 20000 }).then(() => true).catch(() => false);
      if (prompted) {
        await page.keyboard.press("KeyE");
        ok = await page.waitForSelector(".ga-intro", { timeout: 20000 }).then(() => true).catch(() => false);
        title = await page.evaluate(() => document.querySelector(".ga-intro .ga-h")?.textContent ?? "");
        const tt = await page.evaluate(() => document.querySelector(".ga-intro")?.getAttribute("aria-label") ?? "");
        if (TITLES[key] && tt !== TITLES[key]) ok = false;
        await page.keyboard.press("Escape"); await sleep(1200);
        ok = ok && (await page.evaluate(() => !window.__gt.runner.busy && !document.querySelector(".ga")));
      }
      if (INTERIOR[key]) { await page.evaluate(() => window.__gt.exit()); await sleep(2500); }
      out.push({ key, how, ok, prompted, title });
    } catch (e) { out.push({ key, how, ok: false, err: String(e.message).slice(0, 160) }); }
    const r = out.at(-1);
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${key.padEnd(15)} ${r.how}${r.title ? ` → "${r.title}"` : ""}${r.err ? `  (${r.err})` : r.prompted === false ? "  (no Play prompt)" : ""}`);
  }
  if (errors.length) console.log("page errors:", errors.slice(0, 5).join(" | "));
  if (process.env.GT_DEBUG) console.log(cons.slice(-15).join("\n"));
  await ctx.close();
  return out.every((r) => r.ok);
}

// ───────────────────────── runner ─────────────────────────
async function runGame(browser, key) {
  const ctx = await browser.newContext(TOUCH ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { viewport: { width: 960, height: 600 } });
  const page = await ctx.newPage();
  const errors = [], outcomes = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("crash", () => errors.push("page crashed (renderer)"));
  page.on("console", (m) => { const t = m.text(); if (m.type() === "error" && !/favicon|fonts\.g|ERR_|Failed to load resource|posthog|supabase/i.test(t)) errors.push("console: " + t.slice(0, 200)); if (t.startsWith("[harness] outcome")) outcomes.push(t); });
  const checks = {}; const ok = (k, v) => { checks[k] = !!v; };
  const a = api(page);
  const t0 = Date.now();
  try {
    await page.goto(`${base}/dev/activity.html?key=${key}&q=low${TOUCH ? "&touch=1" : ""}${PARAMS[key] ?? ""}`, { timeout: 90000 });
    await page.waitForSelector(".ga-intro", { timeout: 60000 });
    const intro = await page.evaluate(() => ({ h: document.querySelector(".ga-intro .ga-h")?.textContent ?? "", rows: document.querySelectorAll(".ga-intro .ga-controls tr").length, goal: document.querySelector(".ga-intro .ga-goal")?.textContent ?? "", disabled: document.querySelector('.ga-intro [data-a="play"]')?.disabled }));
    ok("intro: headline + controls + goal", intro.h && intro.rows > 0 && intro.goal.length > 8);
    ok("intro: playable", !intro.disabled);
    const play = page.locator('.ga-intro [data-a="play"]');
    if (TOUCH) await play.tap(); else await play.click();
    ok("countdown → play", await page.waitForFunction(() => document.querySelector(".ga")?.dataset.state === "play", null, { timeout: 60000 }).then(() => true).catch(() => false));
    // mid-play screenshot
    let shot = null;
    if (SHOTS) shot = setTimeout(() => page.screenshot({ path: path.join(SHOTS, `game-${key}${TOUCH ? "-touch" : ""}.png`) }).catch(() => {}), MIDSHOT_MS[key] ?? MIDSHOT_MS.default);
    const bot = BOTS[key];
    if (!bot) throw new Error(`no bot for ${key}`);
    let to; const BOT_MS = +opt("timeout", 900) * 1000;
    await Promise.race([bot(a, LOSE), new Promise((_, rej) => { to = setTimeout(() => rej(new Error(`bot gave up after ${BOT_MS / 1000}s (state ${"?"})`)), BOT_MS); })]).finally(() => clearTimeout(to));
    clearTimeout(shot);
    ok("run finished → results", await page.waitForSelector(".ga-results", { timeout: 20000 }).then(() => true).catch(() => false));
    await sleep(2600); // score count-up + Bux
    const res = await page.evaluate(() => ({
      status: document.querySelector(".ga-results .ga-h")?.textContent ?? "",
      score: document.querySelector(".ga-results [data-score]")?.textContent ?? "",
      best: document.querySelector(".ga-results [data-bestline]")?.textContent ?? "",
      bux: document.querySelector(".ga-results [data-bux] b")?.textContent ?? "",
      note: document.querySelector(".ga-results [data-note]")?.textContent ?? "",
      again: !!document.querySelector('.ga-results [data-a="again"]'), done: document.querySelector('.ga-results [data-a="back"]')?.textContent ?? "",
    }));
    const out = outcomes.at(-1) ?? "";
    const passed = /passed: true/.test(out) || /"passed":true/.test(out);
    const quickFail = LOSE && /too quickly/i.test(res.note); // an early fail (sank, crashed out) pays nothing, by design
    ok("results: score + best + reward", res.score !== "" && (/best/i.test(res.best) || quickFail) && /^\+\d+/.test(res.bux));
    ok("results: Play again + Done", res.again && /done/i.test(res.done));
    ok(LOSE ? "lost (not passed)" : "won (passed)", LOSE ? !passed : passed);
    ok("wallet credited", quickFail || !/didn't|wasn't|off the charts|limit/i.test(res.note) || /limit/i.test(res.note));
    if (flag("again")) {
      // "Play again" → a fresh run with its own, non-empty HUD (the old run's dispose must not wipe it) → pause → Leave run
      const again = page.locator('.ga-results [data-a="again"]');
      if (TOUCH) await again.tap(); else await again.click();
      ok("play again → play", await page.waitForFunction(() => document.querySelector(".ga")?.dataset.state === "play", null, { timeout: 90000 }).then(() => true).catch(() => false));
      await sleep(2500);
      ok("play again: HUD rendered", await page.evaluate(() => { const r = document.querySelectorAll(".ga-hud > .ga-run"); return r.length === 1 && r[0].childElementCount > 0 && r[0].textContent.trim().length > 0; }));
      await page.keyboard.press("Escape");
      const quit = page.locator('.ga-pause [data-a="quit"]'); await quit.waitFor({ timeout: 5000 }); if (TOUCH) await quit.tap(); else await quit.click();
      await sleep(900);
      ok("left run → released", await page.evaluate(() => !document.querySelector(".ga") && window.__harness?.runner?.busy === false));
      ok("no page errors", errors.length === 0);
      return { key, checks, res, out: out.replace("[harness] outcome ", "").slice(0, 160), errors, secs: Math.round((Date.now() - t0) / 1000) };
    }
    const done = page.locator('.ga-results [data-a="back"]');
    if (TOUCH) await done.tap(); else await done.click();
    await sleep(900);
    const rel = await page.evaluate(() => ({ ga: !!document.querySelector(".ga"), on: document.body.classList.contains("ga-on"), busy: window.__harness?.runner?.busy, back: document.body.innerText.includes("Back on campus.") }));
    ok("released: no layer, not busy, harness back", !rel.ga && !rel.on && rel.busy === false && rel.back);
    ok("no page errors", errors.length === 0);
    return { key, checks, res, out: out.replace("[harness] outcome ", "").slice(0, 160), errors, secs: Math.round((Date.now() - t0) / 1000) };
  } catch (e) {
    ok("exception", false);
    return { key, checks, errors: [...errors, String(e.message || e).slice(0, 300)], secs: Math.round((Date.now() - t0) / 1000) };
  } finally { await ctx.close().catch(() => {}); }
}

(async () => {
  const all = Object.keys(BOTS);
  const only = opt("only", null);
  const keys = (only ? only.split(",") : all).flatMap((k) => Array(Math.max(1, +opt("repeat", 1))).fill(k)); // --repeat=N: each game N times (pass rates)
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
  if (flag("world")) { const good = await worldCheck(browser); await browser.close(); process.exit(good ? 0 : 1); }
  const results = []; let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, PAR) }, async () => {
    while (i < keys.length) {
      const k = keys[i++];
      const r = await runGame(browser, k);
      results.push(r);
      const bad = Object.entries(r.checks).filter(([, v]) => !v).map(([n]) => n);
      console.log(`${bad.length ? "FAIL" : "PASS"}  ${k.padEnd(15)} ${String(r.secs).padStart(4)}s  ${r.res ? `${r.res.status.replace(/\s+/g, " ")} · ${r.res.score} · ${r.res.bux}` : ""}${bad.length ? `\n      failed: ${bad.join("; ")}\n      outcome: ${r.out ?? ""}\n      note: ${r.res?.note ?? ""}` : ""}`);
      for (const e of r.errors.slice(0, 3)) console.log(`      error: ${e.slice(0, 220)}`);
    }
  }));
  await browser.close();
  const failed = results.filter((r) => Object.values(r.checks).some((v) => !v));
  console.log(`\n${results.length - failed.length}/${results.length} games passed${TOUCH ? " (touch)" : ""}${LOSE ? " (lose mode)" : ""}.`);
  process.exit(failed.length ? 1 : 0);
})();

#!/usr/bin/env node
// Story Mode: every objective has a completion path a SOLO player can reach (online or offline).
// 1. Static: every objective of every quest (chapters, sides, variants, campus encounters) — dumped from the running
//    game (story.dev.quests / encounterQuests) — is checked against what can complete it:
//      engine kinds (go/enter/room/decorate/collect/reqs/time/talk/choice/dorm/move/ceremony) → their engine.ts handler;
//      places → a real facility in places.json (and enterable for "enter");
//      play → an activity module that exists; one with an `unavailable` gate (season / Dragon week) only inside an
//             any() that has an always-available alternative;
//      event → a story hook that brings the event to the player (never another real player, the server, the weather
//             or a random roll): trivia / free food / lost visitor through wantsEvent() in extras.ts, the snowball
//             fight through the sparring partners (events/snowball.ts), staged even without snow;
//      time → a window that is reachable and a "Skip to …" button.
// 2. Dynamic: a save jumped to each step that used to be stuck (story.dev.jump — the same state an old save holds, no
//    migration) completes solo, offline, on a snowless day:
//      y2f_s_snow / y3s_s_snow (snowball: used to need snow on the ground, and before that a real player's KO),
//      y3f_s_tourist (lost visitor: used to need a random roll).
// Usage: node scripts/qa/story_completable.cjs [baseUrl=http://localhost:4897]   (a frozen QA build)
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const base = process.argv[2] || "http://localhost:4897";
const ROOT = path.join(__dirname, "..", "..");
const src = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const results = {}; const ok = (k, v, extra) => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (extra && !v ? `  — ${extra}` : "")); };
const QUAD = { x: -40, z: -265 };

async function boot(b) {
  const ctx = await b.newContext({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.setDefaultTimeout(120000);
  p.on("pageerror", (e) => { console.log("[pageerror]", e.message.slice(0, 200)); results.__errors = (results.__errors || 0) + 1; });
  // a clear (snowless) day: the snowball step must not wait for weather
  await p.goto(base + "/?hour=13&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#yes", { timeout: 90000 }); await p.click("button#yes"); await p.click("button#story");
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 });
  const creator = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 60000 }).catch(() => null);
  if (creator) await p.evaluate(() => document.querySelector(".gt-creator [data-a=done]")?.click());
  await p.waitForSelector(".sy-intro", { timeout: 60000 }).catch(() => null);
  await p.evaluate(() => document.querySelector(".sy-intro [data-a=go]")?.click());
  await p.waitForSelector(".sy-cine-skip", { timeout: 30000 }).then((e) => e.click()).catch(() => {});
  for (let i = 0; i < 60; i++) {
    const t = await p.evaluate(() => { const d = window.__gt.extras.story.dev; document.querySelector(".sy-cine-skip")?.click(); if (d.tut().stage === "orient") d.skipTut(); return d.tut().stage; });
    if (t !== "orient" && !(await p.$(".sy-cine"))) break;
    await p.waitForTimeout(1000);
  }
  // a long choice's text while another quest is tracked asks "Decide now" / "Later": Later (its card would sit open)
  await p.evaluate(() => { window.__qaPop ||= setInterval(() => { const ok = document.querySelector(".sy-popwrap [data-a=ok]"); (/Decide now/.test(ok?.textContent ?? "") ? document.querySelector(".sy-popwrap [data-a=later]") : ok)?.click(); document.querySelector(".sy-scrim [data-a=rand]")?.click(); document.querySelector(".sy-scrim .sy-card .sy-btn.go")?.click(); document.querySelector(".sy-chapter [data-a=go]")?.click(); }, 400); });
  await settle(p);
  return { ctx, p };
}
/** Let pop-ups / pickers / cinematics (a jumped year's Moving Day, its hall pick) finish. */
async function settle(p) {
  for (let i = 0, quiet = 0; i < 90 && quiet < 3; i++) {
    const busy = await p.evaluate(() => {
      const sc = document.querySelector(".sy-scrim");
      (sc?.querySelector("[data-a=rand]") ?? (/Decide now/.test(sc?.querySelector(".sy-btn.go")?.textContent ?? "") ? sc?.querySelector("[data-a=later]") : sc?.querySelector(".sy-btn.go")))?.click(); // "Decide now" pop-up: Later
      document.querySelector(".sy-cine-skip")?.click();
      return !!document.querySelector(".sy-scrim, .sy-cine");
    });
    quiet = busy ? 0 : quiet + 1;
    await p.waitForTimeout(700);
  }
  for (let i = 0; i < 30 && (await p.evaluate(() => !!window.__gt.inside())); i++) { await p.evaluate(() => window.__gt.exit()); await p.waitForTimeout(1500); }
}
/** A save at quest `id`, objective 0 — what a player stuck there before the fix has. */
async function at(p, id) {
  const j = await p.evaluate((q) => window.__gt.extras.story.dev.jump(q, 0), id);
  await p.waitForTimeout(1500);
  await settle(p); // a jumped year leaves its Moving Day open: its housing pick (random) and moving-day card go by
  return j;
}
const done = (p, id) => p.evaluate((q) => !!window.__gt.extras.story.dev.state().done[q], id);

/** The snowball step on a clear day: walk onto the quad, Dev and Omar spar, three hits complete it. */
async function snowStep(p, id) {
  ok(`${id}: jump a save to the snowball step`, await at(p, id));
  const snowy = await p.evaluate(() => ({ look: window.__gt.world.look.snow, snowy: window.__gt.extras.snowball.snowy }));
  // y2f (sophomore fall) jumps to a snowless October day; y3s lands in February, often snowy — either way it completes
  if (id === "y2f_s_snow") ok(`${id}: no snow on the ground (look.snow ${snowy.look?.toFixed?.(2)})`, !snowy.snowy);
  else console.log(`  (${id}: snow on the ground: ${snowy.snowy})`);
  const g = await p.evaluate(() => window.__gt.extras.story.dev.guide());
  ok(`${id}: the guide pins the Arts Quad, no "waiting for snow" (${(g?.how ?? "").slice(0, 70)}…)`, !!g?.target && !g?.wait && /Arts Quad/.test(g?.how ?? ""));
  await p.evaluate((q) => window.__gt.tp(q.x, q.z), QUAD);
  const on = await p.waitForFunction(() => { const s = window.__gt.extras.snowball.qa(); return s.active && s.spar && s.pals.length === 2; }, null, { timeout: 60000, polling: 250 }).then(() => true).catch(() => false);
  if (!on) console.log("   diag:", JSON.stringify(await p.evaluate(() => ({ qa: window.__gt.extras.snowball.qa(), cur: window.__gt.extras.story.dev.current(), want: window.__gt.extras.story.wantsEvent("snowball") }))));
  ok(`${id}: sparring partners on the quad`, on);
  // a pop-up still finishing (the jumped year's moving-day card) freezes the player: throws wait for it
  await p.waitForFunction(() => !window.__gt.player.frozen && !document.querySelector(".sy-scrim, .sy-cine, .sy-popwrap"), null, { timeout: 60000 }).catch(() => {});
  let landed = 0;
  for (let i = 0; on && i < 40 && landed < 3 && !(await done(p, id)); i++) {
    // the jumped year's moving day can finish after the partners showed up and move you off the quad (fast CI runners): walk back on
    if (!(await p.evaluate(() => window.__gt.extras.snowball.qa().spar))) {
      await p.evaluate((q) => window.__gt.tp(q.x, q.z), QUAD);
      await p.waitForFunction(() => window.__gt.extras.snowball.qa().spar && window.__gt.extras.snowball.qa().pals.length > 0, null, { timeout: 30000, polling: 250 }).catch(() => {});
      await p.waitForTimeout(800);
    }
    await p.evaluate(() => {
      const s = window.__gt.extras.snowball.qa(), P = window.__gt.player.pos;
      const t = s.pals.filter((x) => !x.out).sort((a, c) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(c.x - P.x, c.z - P.z))[0];
      if (!t) return;
      const yaw = Math.atan2(-(t.x - P.x), -(t.z - P.z)); window.__gt.player.ry = yaw; if (window.__gt.player.input) window.__gt.player.input.yaw = yaw;
    });
    await p.keyboard.down("KeyZ"); await p.waitForTimeout(1500); await p.keyboard.up("KeyZ");
    await p.waitForTimeout(1600);
    landed = (await p.evaluate(() => window.__gt.extras.snowball.qa())).landed;
  }
  if (landed < 3) console.log("   diag:", JSON.stringify(await p.evaluate(() => ({ qa: window.__gt.extras.snowball.qa(), frozen: window.__gt.player.frozen, modal: !!document.querySelector(".sy-scrim, .sy-cine, .sy-popwrap"), cur: window.__gt.extras.story.dev.current() }))).slice(0, 600));
  ok(`${id}: three hits complete the step (landed ${landed})`, await p.waitForFunction((q) => !!window.__gt.extras.story.dev.state().done[q], id, { timeout: 20000 }).then(() => true).catch(() => false));
  await p.evaluate((q) => window.__gt.tp(q.x + 150, q.z), QUAD); await p.waitForTimeout(1500); // off the quad: the partners leave
}

/** The lost-visitor step: a visitor comes within seconds (no random roll), you lead them there, the step completes. */
async function touristStep(p) {
  const id = "y3f_s_tourist";
  ok(`${id}: jump a save to the lost-visitor step`, await at(p, id));
  // Ho Plaza, outdoors; a random event already running (free food at lunch) would hold the visitor until it ends: end it
  await p.evaluate(() => { window.__gt.tp(-75, 25); window.__gt.extras.events.stop(); });
  const t0 = Date.now();
  // this jumped save also has freshman fall's free-food side quest open: the two story events take turns (never the same
  // one twice running), so free food may come first (it would go when you grab it or it runs out) — end it here
  const came = await p.waitForFunction(() => { const ev = window.__gt.extras.events; if (ev.active?.id === "food") ev.stop(); return !!window.__visitor; }, null, { timeout: 180000, polling: 500 }).then(() => true).catch(() => false); // a loaded box runs game time slowly
  ok(`${id}: a lost visitor comes to you (${((Date.now() - t0) / 1000).toFixed(0)} s wall clock, headless)`, came);
  if (!came) console.log("   diag:", JSON.stringify(await p.evaluate(() => { const ev = window.__gt.extras.events, st = window.__gt.extras.story; return { active: ev.active?.id ?? null, forced: ev.forced, wait: ev.wait, called: ev.called, want: st.wantsEvent("tourist"), cur: st.dev.current(), inside: window.__gt.inside(), locks: st.dev.tut().locks, pos: window.__gt.player.pos }; })));
  if (!came) return;
  // accept: walk up to them, press the prompt
  await p.evaluate(() => { const v = window.__visitor.pos; window.__gt.tp(v.x + 1.6, v.z); });
  const asked = await p.waitForFunction(() => /Show them to/.test(document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? ""), null, { timeout: 30000 }).then(() => true).catch(() => false);
  if (asked) await p.evaluate(() => document.querySelector(".gt-prompt")?.click());
  const guiding = await p.waitForFunction(() => window.__visitor?.phase() === "guide", null, { timeout: 15000 }).then(() => true).catch(() => false);
  ok(`${id}: "Show them to …" accepted`, asked && guiding);
  const tgt = await p.evaluate(() => window.__visitor?.target ?? null);
  if (tgt) await p.evaluate((t) => new Promise((res) => { // lead them (scripts/qa/visitor.cjs): 10 m per GAME TICK (hooked on world.update, so the
    // step doesn't depend on how many frames a runner draws per tick; > 18 m a tick counts as travelling off), the visitor carried 2.5 m behind
    const g = window.__gt, W = g.world, b = W.buildings.byFac.get(t.fac)[0], ds = W.buildings.doorsOf(b), e = ds.find((q) => q.main) ?? ds[0];
    const gx = e ? e.x + e.nx * 4 : t.x, gz = e ? e.z + e.nz * 4 : t.z, seen = []; let n = 0;
    const orig = W.update;
    W.update = function (...a) {
      const r = orig.apply(this, a);
      const P = g.player.pos, dx = gx - P.x, dz = gz - P.z, d = Math.hypot(dx, dz) || 1e-6, st = Math.min(d, 8), a0 = Math.atan2(dx, dz);
      // steer round buildings: the first heading (straight, then ±25°, ±50° … ±150°) whose landing spot is clear and not
      // one we stood on lately (a straight line can end against a wall and get pushed back every tick on a fast runner)
      let ux = dx / d, uz = dz / d;
      for (const k of [0, 25, -25, 50, -50, 75, -75, 100, -100, 125, -125, 150, -150]) {
        const a = a0 + (k * Math.PI) / 180, sx = Math.sin(a), sz = Math.cos(a), q = P.clone(); q.x += sx * st; q.z += sz * st;
        const qx = q.x, qz = q.z; W.buildings.collide(q, 0.4);
        if (Math.hypot(q.x - qx, q.z - qz) > 0.05 || seen.some((s) => Math.hypot(s[0] - qx, s[1] - qz) < 3)) continue;
        ux = sx; uz = sz; break;
      }
      seen.push([P.x, P.z]); if (seen.length > 40) seen.shift();
      g.tp(P.x + ux * st, P.z + uz * st);
      const v = window.__visitor?.pos; if (v) { v.set(g.player.pos.x - ux * 2.5, v.y, g.player.pos.z - uz * 2.5); v.y = W.floorAt(v.x, v.z, 999); }
      if (d < 1 || ++n > 1500) { W.update = orig; res(); }
      return r;
    };
  }), tgt);
  const led = await p.waitForFunction((q) => !!window.__gt.extras.story.dev.state().done[q], id, { timeout: 60000 }).then(() => true).catch(() => false);
  if (!led) console.log("   diag:", JSON.stringify(await p.evaluate(() => { const v = window.__visitor, P = window.__gt.player.pos; return { phase: v?.phase(), v: v && { x: v.pos.x, z: v.pos.z }, me: { x: P.x, z: P.z }, target: v?.target, toasts: [...document.querySelectorAll(".gt-toast, [class*=toast]")].map((e) => e.textContent).slice(-6) }; })));
  ok(`${id}: leading the visitor there completes the step`, led);
}

/** Static: every objective's completion path (see the header). */
function audit(quests) {
  const places = JSON.parse(src("client/public/campus/places.json"));
  const engine = src("client/src/story/engine.ts"), extras = src("client/src/extras.ts"), snow = src("client/src/events/snowball.ts"), director = src("client/src/events/director.ts");
  const actFile = (k) => ["client/src/activities/games/" + k + ".ts"].find((f) => fs.existsSync(path.join(ROOT, f)));
  const gated = (k) => { const f = actFile(k); return !!f && /\bunavailable\s*:/.test(src(f)); };
  const metCase = (k) => new RegExp(`case "${k}":`).test(engine.slice(engine.indexOf("private met("), engine.indexOf("private advance(")));
  const actCase = (k) => new RegExp(`o\\.k === "${k}"\\) \\{? ?(const|await)`).test(engine.slice(engine.indexOf("private async act("), engine.indexOf("private async talk(")));
  /** extras.ts asks the director for free food / a lost visitor whenever an open quest waits on one */
  const storyEvents = () => /\(\["food", "tourist"\] as const\)\.filter\(\(k\) => storyRef!\.wantsEvent\(k === "food" \? "free_food" : k\)\)/.test(extras) && /events\.request\(want\.find\(\(k\) => k !== events\.last\)/.test(extras) && /this\.last = this\.active\.id/.test(director);
  /** event id → the solo path (never another player, the server, the weather or a random roll) */
  const EVENTS = {
    trivia: () => /wantsEvent\("trivia"\)\) trivia\.storyRound\(\)/.test(extras),
    free_food: () => storyEvents() && /request\(kind: "food"/.test(director),
    tourist: () => storyEvents() && /request\(kind:[^)]*"tourist"/.test(director),
    snowball: () => /wantsEvent\("snowball"\), done: \(\) => storyRef\?\.onEvent\("snowball"\)/.test(extras) && /const staged = !snowy &&/.test(snow) && /snowy \|\| staged \? snowZoneAt/.test(snow),
  };
  const kinds = {}, bad = [];
  const placeOk = (pl) => !pl || pl === "home" || ("x" in pl) || !!places[pl.fac];
  const check = (qid, o, parent) => {
    const key = o.k + (o.id ? ":" + o.id : o.key ? ":" + o.key : ""); kinds[key] = (kinds[key] ?? 0) + 1;
    const fail = (why) => bad.push(`${qid} · ${o.k}${o.id ? ":" + o.id : o.key ? ":" + o.key : ""} "${o.t}": ${why}`);
    switch (o.k) {
      case "go": case "room": case "decorate": case "collect": case "reqs": if (!metCase(o.k)) fail("no engine handler"); if (!placeOk(o.at)) fail(`no place ${o.at?.fac}`); break;
      case "enter": if (!metCase("enter")) fail("no engine handler"); for (const f of o.fac) if (!places[f]?.enterable) fail(`${f} not an enterable facility`); break;
      case "time": if (!metCase("time") || !/id === "wait" && o\.k === "time"/.test(engine)) fail("no handler / Skip button"); if (!(o.from >= 0 && o.from < 24 && o.to > 0 && o.to <= 24)) fail("bad window"); if (!placeOk(o.at)) fail("bad place"); break;
      case "talk": if (!/private async talk\(/.test(engine) || !/Talk to \$\{cast\(near\.id\)\.name\}/.test(engine)) fail("no talk prompt"); if (!placeOk(o.at)) fail(`no place ${o.at?.fac}`); break;
      case "choice": case "dorm": case "move": case "ceremony": if (!actCase(o.k)) fail("no engine act()"); break;
      case "play": if (!actFile(o.key)) fail("activity removed"); else if (gated(o.key) && !(parent && parent.of.some((x) => x !== o && (x.k !== "play" || (actFile(x.key) && !gated(x.key)))))) fail("gated activity with no always-available alternative"); break;
      case "event": if (!EVENTS[o.id]) fail("no solo path for this event"); else if (!EVENTS[o.id]()) fail("solo hook missing"); break;
      case "any": if (!o.of.length) fail("empty"); for (const x of o.of) check(qid, x, o); break;
      default: fail("unknown objective kind");
    }
  };
  for (const q of quests) for (const o of q.objs) check(q.id, o, null);
  return { kinds, bad };
}

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const { p } = await boot(b);
  const quests = await p.evaluate(() => [...window.__gt.extras.story.dev.quests(), ...window.__gt.extras.story.dev.encounterQuests()]);
  const { kinds, bad } = audit(quests);
  const n = Object.values(kinds).reduce((a, c) => a + c, 0);
  console.log(`  ${quests.length} quests, ${n} objectives:`, Object.entries(kinds).sort().map(([k, v]) => `${k}×${v}`).join(" "));
  ok(`every objective has a solo completion path (${n} checked)`, !bad.length, "\n    " + bad.join("\n    "));

  const only = process.env.GT_QA_ONLY; // e.g. "tourist" or "y3s_s_snow"
  for (const id of ["y2f_s_snow", "y3s_s_snow"]) if (!only || id.includes(only)) await snowStep(p, id);
  if (!only || "y3f_s_tourist".includes(only)) await touristStep(p);

  await b.close();
  const fails = Object.entries(results).filter(([k, v]) => k !== "__errors" && !v);
  console.log(fails.length || results.__errors ? `\n${fails.length} check(s) failed${results.__errors ? `, ${results.__errors} page error(s)` : ""}` : `\nall ${Object.keys(results).length} story completability checks passed`);
  process.exit(fails.length || results.__errors ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

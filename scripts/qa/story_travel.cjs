#!/usr/bin/env node
// Story Travel needs a first visit (P0.4, owner decision 1; client/src/story/reach.ts): on a phone viewport (390×844,
// touch) a fresh Story save sent to a far "enter" / "play" objective has NO Travel button, just one tracker line ("First time:
// walk there — follow the arrow"); teleporting onto the spot (a dev hop, like a Travel landing) does not count; walking
// there (small steps, like a walk / scooter ride) does, and back 200 m away the tracker offers Travel, which lands you
// at the door. The landing card's mode chooser etc. are skipped (a preset save, as story_guide.cjs does).
// Screenshots: $GT_QA_OUT/travel_{walk,travel}_phone.png (the tracker without and with Travel).
// Usage: node scripts/qa/story_travel.cjs [baseUrl=http://localhost:4173]
const { chromium } = require("playwright");
const fps = require("./lib/fps.cjs");
const base = process.argv[2] || "http://localhost:4173";
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/story"; require("fs").mkdirSync(out, { recursive: true });
const results = {}; const ok = (k, v, extra = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (extra ? "  " + extra : "")); };

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  const S = (f, a) => p.evaluate(f, a);
  const Q = "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&tut=0"; // tut=0: the orientation counts as skipped
  await p.goto(base + Q, { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); localStorage.setItem("gt_dorm", "3018"); localStorage.setItem("gt_story_v1", JSON.stringify({ v: 1, mode: "story", intro: true, ch: 0, chShown: 0, startedAt: Date.UTC(2026, 7, 1) })); });
  await p.goto(base + Q + "&story=1", { timeout: 120000 });
  // whatever stands between the page and the world on a fresh phone profile: the landing card, a name box, the creator
  for (let i = 0; i < 120; i++) {
    const st = await S(() => {
      if (window.__gt && window.__gt.extras && window.__gt.extras.story && !document.querySelector(".gt-creator")) return "in";
      const c = (q) => { const e = document.querySelector(q); if (e) e.click(); return !!e; };
      if (c(".gt-creator [data-a=done]")) return "creator";
      if (document.querySelector("button#story")) return c("button#story") && "story";
      if (c("button#yes")) return "yes";
      const inp = document.querySelector("input[type=text], input:not([type])");
      if (inp && inp.offsetParent) return "name";
      return "";
    }).catch(() => "");
    if (st === "in") break;
    if (st === "name") { await p.fill("input", "Travel Bot"); await p.keyboard.press("Enter"); }
    await p.waitForTimeout(2000);
  }
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 });
  await p.waitForTimeout(3000);
  // answer whatever card is up (intro, title, the housing picker a skipped orientation opens, a choice, a text pop-up)
  const clear = async () => {
    for (let i = 0; i < 6; i++) {
      const did = await S(() => {
        const c = (q) => { const e = document.querySelector(q); if (e) e.click(); return !!e; };
        if (c(".sy-intro [data-a=go]") || c(".sy-title") || c(".sy-cine-skip") || c(".sy-popwrap [data-a=ok]")) return true;
        if (document.querySelector('.sy-card input[aria-label="Residence hall"]')) return c(".sy-card [data-a=rand]");
        if (document.querySelector(".sy-dlg")) return c(".sy-dlg [data-o]") || c(".sy-dlg .sy-more button");
        return c(".sy-scrim .sy-opt") || c(".sy-scrim .sy-btn.go");
      });
      if (!did) break; await p.waitForTimeout(500);
    }
    await p.waitForFunction(() => { const c = window.__gt.extras.story.dev.current(); return !c || (!c.busy && !c.overlays); }, null, { timeout: 30000, polling: 300 }).catch(() => {});
  };
  for (let i = 0; i < 6; i++) { await clear(); await p.waitForTimeout(1500); }
  if (process.env.GT_QA_DEBUG) { await p.screenshot({ path: `${out}/travel_dbg.png` }); console.log(await S(() => [...document.querySelectorAll(".sy-scrim, .sy-card, .sy-intro, .sy-title")].map((e) => e.className + ": " + e.innerText.slice(0, 120)).join(" || "))); }
  // a fresh profile that came in through the landing card starts the orientation: skip it (Skip tutorial)
  await S(() => window.__gt.extras.story.dev.skipTut()); await p.waitForTimeout(1500); await clear();
  const D = (f, a) => S(f, a);
  ok(`a fresh save has covered no ground yet (${(await D(() => window.__gt.extras.story.dev.reach())).cells} cells, walked=${JSON.stringify((await D(() => window.__gt.extras.story.dev.state())).walked).slice(0, 30)})`, (await D(() => window.__gt.extras.story.dev.state())).walked.length <= 1);

  // a required "enter" objective (walking up to the door doesn't finish it)
  const quests = (await S(() => window.__gt.extras.story.dev.quests())).filter((q) => !q.side && q.ch <= 1);
  // the first one whose spot is known (activities with a marker, a building door)
  let pick = null, tgt = null;
  const cands = [];
  for (const k of ["enter", "play"]) for (const q of quests) q.objs.forEach((x, o) => { if (x.k === k) cands.push({ id: q.id, o, k }); });
  for (const c of cands) {
    await D((x) => window.__gt.extras.story.dev.jump(x.id, x.o), c); await p.waitForTimeout(400);
    const t = await D(() => { const d = window.__gt.extras.story.dev, c = d.current(); return c && c.obj && c.obj.k !== "any" ? d.target() : null; });
    if (t) { pick = c; tgt = t; break; }
    if (process.env.GT_QA_DEBUG) console.log("  candidate", JSON.stringify(c), JSON.stringify(await D(() => ({ cur: window.__gt.extras.story.dev.current(), t: window.__gt.extras.story.dev.target(), mode: window.__gt.extras.story.mode, acts: window.__gt.extras.story.dev.guide() }))).slice(0, 400));
  }
  await clear(); if (pick) { await D((x) => window.__gt.extras.story.dev.jump(x.id, x.o), pick); await clear(); }
  ok(`found an objective that walking up to doesn't finish (${pick && pick.k}: ${pick && pick.id} #${pick && pick.o} → ${tgt && tgt.name})`, !!pick);
  // start 260 m off, out of any interior; forget everything this save has covered
  // a way in over good ground only: a line across a gorge wall or gorge water would have the rim's safety net
  // (Player.keepOut) put the bot back on the rim mid-walk, which reads as a teleport (and isn't a walk anyone can make)
  const dir = await D((t) => {
    const W = window.__gt.world, kind = (x, z) => W.groundAt(x, z, W.floorAt(x, z, 999));
    for (let i = 0; i < 24; i++) {
      const a = Math.atan2(0.6, 0.8) + i * Math.PI / 12, d = { x: Math.cos(a), z: Math.sin(a) };
      let good = true; for (let r = 6; r <= 264 && good; r += 2) if (kind(t.x + d.x * r, t.z + d.z * r) !== 0) good = false;
      if (good) return d;
    }
    return { x: 0.8, z: 0.6 };
  }, tgt);
  const far = { x: tgt.x + dir.x * 260, z: tgt.z + dir.z * 260 };
  await D((f) => window.__gt.extras.story.dev.tp(f.x, f.z), far); await p.waitForTimeout(1500);
  await D(() => window.__gt.extras.story.dev.forgetReach()); await clear();
  const travelBtn = () => S(() => !!document.querySelector('.sy-tracker [data-b="travel"]'));
  const walkLine = () => S(() => document.querySelector(".sy-tracker .sy-tk-walk")?.textContent ?? "");
  await p.waitForFunction(() => !!document.querySelector(".sy-tracker .sy-tk-walk"), null, { timeout: 15000, polling: 250 }).catch(() => {});
  const r0 = await D(() => window.__gt.extras.story.dev.reach());
  ok(`unvisited objective (${tgt.name}, 260 m off): no Travel button`, !(await travelBtn()) && r0.reached === false);
  const line = await walkLine();
  ok(`… one tracker line instead: "${line}"`, /First time/.test(line) && /walk there/.test(line) && /arrow/.test(line));
  const scrim = await S(() => document.querySelector(".sy-scrim")?.innerText.slice(0, 160) ?? "");
  ok("… and no new pop-up card for it", !scrim, scrim);
  await p.screenshot({ path: `${out}/travel_walk_phone.png` });

  // a teleport onto the spot doesn't count (like a Travel landing)
  await D((t) => window.__gt.extras.story.dev.tp(t.x, t.z), tgt); await p.waitForTimeout(2500);
  await D((f) => window.__gt.extras.story.dev.tp(f.x, f.z), far); await p.waitForTimeout(2500); await clear();
  const r1 = await D(() => window.__gt.extras.story.dev.reach());
  ok(`teleporting there and back doesn't count as a visit (reached=${r1.reached})`, r1.reached === false && !(await travelBtn()));

  // walk there, then back out: 2 m steps, ≥ 100 ms apart (≤ 20 m/s, a scooter's pace). Small steps: with a game server
  // up (localhost:2567) every position the client sends must be one a scooter could make since the last (NET.maxSpeed
  // 26 m/s + 2 m, server/src/guard.ts), or the server corrects you back
  const frames = (n) => p.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n).catch(() => {});
  const trace = [];
  const walk = async (from, to) => {
    const d = Math.hypot(to.x - from.x, to.z - from.z), n = Math.ceil(d / 2);
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      const tr = await D((q) => {
        const g = window.__gt, P = g.player.pos, was = [+P.x.toFixed(1), +P.z.toFixed(1)], r = g.extras.story.dev.reach();
        P.x = q.x; P.z = q.z; P.y = g.world.floorAt(q.x, q.z, 999);
        return `${was}→${r.cells}c${r.landing ? "L" + Math.round(r.landing.x) + "," + Math.round(r.landing.z) : ""}${g.inside() ? "I" : ""}@${Math.round(performance.now() / 100) / 10}`;
      }, { x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k });
      if (i % 5 === 0 || i === n) trace.push(tr);
      // ≥ 100 ms and ≥ 2 drawn frames a step: the story samples where you stand every 0.16 s of game time and the loop
      // caps a frame at 50 ms of it, so on a box drawing ~1 frame a second a timed step alone could go unseen
      await Promise.all([p.waitForTimeout(100), frames(2)]);
    }
  };
  const near = { x: tgt.x + dir.x * 8, z: tgt.z + dir.z * 8 };
  console.log(`  · ${await fps(p)} fps before the walk`);
  const dbg = () => D(() => { const d = window.__gt.extras.story.dev, c = d.current(), r = d.reach(), P = window.__gt.player.pos; return JSON.stringify({ cells: r.cells, reached: r.reached, landing: r.landing, busy: c?.busy, overlays: c?.overlays, inside: !!window.__gt.inside?.(), P: [+P.x.toFixed(1), +P.z.toFixed(1)] }); });
  await walk(far, near); console.log(`  · after the walk: ${await dbg()}`); await Promise.all([p.waitForTimeout(1200), frames(5)]);
  const r2 = await D(() => window.__gt.extras.story.dev.reach());
  if (!r2.reached) console.log(`  · not reached: ${await dbg()}\n  · walk trace (player before every 5th step → cells, landing, inside, page time s): ${trace.join(" | ")}`);
  ok(`walking up to ${tgt.name} marks it reached (${r2.cells} cells covered)`, r2.reached === true);
  const back = { x: tgt.x + dir.x * 200, z: tgt.z + dir.z * 200 };
  await walk(near, back); await clear();
  const shown = await p.waitForFunction(() => !!document.querySelector('.sy-tracker [data-b="travel"]'), null, { timeout: 15000, polling: 250 }).then(() => true).catch(() => false);
  ok("200 m back out: the tracker offers Travel now", shown && !(await walkLine()));
  await p.screenshot({ path: `${out}/travel_travel_phone.png` });
  // the tracker's real Travel button (a tap)
  const bb = await (await p.$('.sy-tracker [data-b="travel"]'))?.boundingBox();
  if (bb) await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2);
  // (Travel fades out and in: on a slow box that outlasts a fixed wait)
  await p.waitForFunction((t) => Math.hypot(window.__gt.player.pos.x - t.x, window.__gt.player.pos.z - t.z) < 40, tgt, { timeout: 30000, polling: 250 }).catch(() => {});
  await p.waitForTimeout(1000);
  const P = await S(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  const dd = Math.hypot(P.x - tgt.x, P.z - tgt.z);
  ok(`Travel takes you to ${tgt.name} (${dd.toFixed(1)} m from its spot)`, dd < 40);
  ok(`still in Story Mode, Travel not locked (lockReason("travel") null)`, await S(() => !window.__gt.extras.story.dev.tut().locks.travel));
  // the walked ground is in the save (so it survives a reload / follows the account save)
  const saved = await S(() => JSON.parse(localStorage.getItem("gt_story_v1") || "{}").walked?.length ?? 0);
  ok(`walked ground saved with the story (${saved} cells in gt_story_v1)`, saved > 5);
  ok(`no page errors (${errors.length})`, errors.length === 0);
  await b.close();
  const bad = Object.entries(results).filter(([, v]) => !v);
  console.log(bad.length ? `\n${bad.length} FAILED` : "\nALL OK");
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

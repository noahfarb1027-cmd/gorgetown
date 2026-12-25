#!/usr/bin/env node
/**
 * Destinations bot: every place the game sends a player must take them to the thing itself, and they must see it.
 * For each Year 1 story step (every quest, side quest and college variant, deduplicated by where it points) and each
 * outdoor minigame marker, start far away, travel the way a player does (the tracker's Travel button for story steps;
 * the phone Activities / map "Go" path — main.ts approach() + arrive() — for minigames), then measure:
 *   land   — distance from where you land to the interactable (the minigame marker, the NPC as placed, the door for an
 *            indoor-only minigame): ≤ 6 m
 *   seen   — the interactable is in the camera frustum (≤ 25 m) and no building footprint blocks the camera ray to it
 *   prompt — the prompt the step needs ("Play: …", "Talk to …", "Enter …") shows, standing still or within a few steps
 * plus the Convocation clean-up: after Prof. Alvarez's talk at Schoellkopf and the college choice, nothing story-related
 * (NPC, beacon) is left at Schoellkopf Field.
 * Writes $GT_QA_OUT/destinations-<tag>.json; when destinations-before.json is there too, prints a before/after table.
 * GT_QA_SHOTS=dir saves dest-<tag>-<row>.png for the rows matching GT_QA_SHOT_ROWS (comma-separated substrings).
 * Named places: the Barton prelim lands at Barton's Garden Ave front (its main doors), Convocation's Alvarez stands on
 * Schoellkopf's turf (not up on the lot behind the Crescent), the Field Goal marker is on the field.
 * GT_QA_CH=n covers chapters 0..n for the travel pass (default 1: Year 1). GT_QA_STATIC=1 first runs a quick static pass
 * over EVERY chapter's steps (no travel: the landing spot Travel would use, checked against footprints, colliders,
 * water, the height step and the sight line) and writes destinations-static-<tag>.json.
 * Usage: node scripts/qa/destinations.cjs [baseUrl=http://localhost:4815] [tag=after]   (a frozen QA build)
 */
const { chromium } = require("playwright");
const fps = require("./lib/fps.cjs");
const fs = require("fs");
const base = (process.argv[2] || "http://localhost:4815").replace(/\/$/, "");
const tag = process.argv[3] || "after";
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/destinations"; fs.mkdirSync(out, { recursive: true });
const shotDir = process.env.GT_QA_SHOTS || null;
const shotRows = (process.env.GT_QA_SHOT_ROWS || "prelim.eng,convo,act:field_goal,act:prelim,y1f_swim,y1s_pe1,y1s_s_stars,y1f_floor,course.humec,prelim.aap,y1s_dragon,y1s_snow").split(",").filter(Boolean);
const LAND = 6, SEEN = 25;
const MAXCH = +(process.env.GT_QA_CH ?? 1);
/** GT_QA_ONLY=id,id…: only story steps whose quest id contains one of these. GT_QA_PARTS=story,acts,convo (default all three): which travel passes to run. */
const PARTS = new Set((process.env.GT_QA_PARTS || "story,acts,convo").split(","));
/** Schoellkopf's turf (world/venues/schoellkopf.ts: end lines z 275.5 / 385.2, sidelines x ≈ 414–465) with the north apron to the gate. */
const onField = (x, z) => x > 408 && x < 472 && z > 258 && z < 392;
/** Barton Hall's Garden Ave front (main doors at x ≈ 206, z 100–134): west of the facade. */
const bartonFront = (x, z) => x < 205.5 && x > 180 && z > 92 && z < 145;

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  const S = (f, a) => p.evaluate(f, a);
  const wait = (ms) => p.waitForTimeout(ms);
  /** n more frames drawn (the game loop is requestAnimationFrame-driven): after a Travel the first frames that stream the
   *  new area in can each take seconds on a software-GL box, and the camera follows the player on the next frame */
  const frames = (n = 4) => p.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n).catch(() => {});

  // ── into Story Mode on a fresh device save, through whatever the landing / intro offers ──
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); });
  await p.reload({ timeout: 120000 });
  const click = (q) => S((q) => { const e = [...document.querySelectorAll(q)].find((e) => e.getClientRects().length); if (e) e.click(); return !!e; }, q).catch(() => false);
  let lastSt = null, tutTries = 0;
  for (let i = 0; i < 160; i++) {
    const st = await S(() => {
      const D = window.__gt?.extras?.story?.dev;
      const vis = (q) => [...document.querySelectorAll(q)].some((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
      if (D && D.state().tut === "done" && !vis(".sy-scrim, .sy-cine, .sy-sweep, .sy-title, .sy-intro, .gt-creator, .sy-card input")) return "in";
      if (vis(".sy-card input")) return "dorm";
      for (const q of ["button#yes", "button#story", ".gt-creator [data-a=done]", ".sy-intro [data-a=go]", ".sy-cine-skip", ".sy-scrim [data-a=yes]", ".sy-title", ".sy-tut [data-skiptut]", ".sy-popwrap [data-a=ok]", ".sy-dlg .sy-more button", ".sy-dlg [data-o]"])
        if (vis(q)) return q;
      return D ? `(tut ${D.state().tut})` : "";
    }).catch(() => "");
    if (st === "in") break;
    const real = st && !st.startsWith("(");
    if (st !== lastSt) { console.log(`  entry: ${st || "(waiting)"}`); lastSt = st; }
    // the orientation only skips while nothing else is open: after a few tries, skip it through the dev hook
    if (st === ".sy-tut [data-skiptut]" && ++tutTries > 3) { await S(async () => { const D = window.__gt.extras.story.dev; if (D.state().tut !== "done") await D.skipTut(); }).catch(() => {}); await wait(1500); continue; }
    if (st === "dorm") { await p.fill(".sy-card input", "dickson").catch(() => {}); await wait(300); await p.press(".sy-card input", "Enter").catch(() => {}); }
    else if (real) await click(st);
    await wait(real ? 700 : 1500);
  }
  const inStory = await p.waitForFunction(() => window.__gt?.extras?.story?.dev?.state().tut === "done" && window.__gt.hasInteriors(), null, { timeout: 120000 }).then(() => true).catch(() => false);
  console.log(`${inStory ? "✓" : "✗"} story loads (orientation skipped; ${await fps(p)} fps)`);
  if (!inStory) { await p.screenshot({ path: `${out}/dest-entry-fail.png` }); await b.close(); process.exit(1); }
  // texts / pop-ups that arrive later: answer them as they come
  await S(() => { window.__qaPop ||= setInterval(() => { document.querySelector(".sy-popwrap [data-a=later]")?.click(); document.querySelector(".sy-popwrap [data-a=ok]")?.click(); }, 400); });
  const clearCards = async () => {
    for (let i = 0; i < 10; i++) {
      const did = await S(() => {
        const c = (q) => { const e = document.querySelector(q); if (e) e.click(); return !!e; };
        return c(".sy-title") || c(".sy-cine-skip") || c(".sy-popwrap [data-a=later]") || c(".sy-popwrap [data-a=ok]") || c(".gt-creator [data-a=done]");
      }).catch(() => false);
      // the move-in dorm picker can still be coming up (a slow box draws it seconds after the story says it's in):
      // answer it as the entry did
      if (!did && (await S(() => [...document.querySelectorAll(".sy-card input")].some((e) => e.getClientRects().length)).catch(() => false))) {
        console.log("  · the dorm picker came up late: answering it");
        await p.fill(".sy-card input", "dickson").catch(() => {}); await wait(300); await p.press(".sy-card input", "Enter").catch(() => {}); await wait(1200); continue;
      }
      if (!did) break; await wait(400);
    }
    await p.waitForFunction(() => { const c = window.__gt.extras.story.dev.current(); return !c || (!c.busy && !c.overlays); }, null, { timeout: 15000, polling: 300 }).catch(() => {});
  };
  await clearCards();

  /** Interactable in view? Frustum (≤ 25 m) + a camera ray no building footprint blocks (the target's own wall excepted in its last 1.2 m). */
  const view = (I) => S((I) => {
    const g = window.__gt, c = g.camera, P = g.player.pos, B = g.world.buildings;
    c.updateMatrixWorld(); const y = g.world.floorAt(I.x, I.z, 999) + (I.h ?? 1.2);
    const v = c.position.clone().set(I.x, y, I.z), d = c.position.distanceTo(v);
    const ndc = v.clone().project(c), dir = c.getWorldDirection(c.position.clone());
    const front = (I.x - c.position.x) * dir.x + (y - c.position.y) * dir.y + (I.z - c.position.z) * dir.z > 0;
    const inFrustum = front && Math.abs(ndc.x) <= 0.95 && Math.abs(ndc.y) <= 0.95;
    const ptIn = (x, z, r) => { let o = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) o = !o; } return o; };
    let block = null; const n = Math.max(8, Math.ceil(d * 3));
    for (let k = 1; k < n && !block; k++) {
      const t = k / n, x = c.position.x + (v.x - c.position.x) * t, z = c.position.z + (v.z - c.position.z) * t, yy = c.position.y + (v.y - c.position.y) * t;
      if (d * (1 - t) < 1.2) break;
      for (const bb of B.around(x, z)) {
        const r = bb.rec; if (!r?.ring || r.kind === "bridge" || r.kind === "outline" || r.kind === "underground" || r.top < yy || (r.base ?? -1e9) > yy) continue;
        if (Math.hypot(bb.cx - x, bb.cz - z) > bb.radius + 2) continue;
        if (ptIn(x, z, r.ring)) { block = bb.facts?.short ?? bb.facts?.name ?? r.fac; break; }
      }
    }
    // the side of the building you land on: is the player inside any solid footprint?
    let inside = null; for (const bb of B.around(P.x, P.z)) { const r = bb.rec; if (bb.solid && r.kind !== "bridge" && bb.walkTop === null && ptIn(P.x, P.z, r.ring)) inside = bb.facts?.short ?? r.fac; }
    const ry = g.player.ry, a = Math.atan2(-(I.x - P.x), -(I.z - P.z)) - ry, face = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    return { cam: { x: +c.position.x.toFixed(1), z: +c.position.z.toFixed(1) }, camDist: +d.toFixed(1), inFrustum, block, inFootprint: inside, faceDeg: Math.round(face * 57.3), land: +Math.hypot(P.x - I.x, P.z - I.z).toFixed(1), P: { x: +P.x.toFixed(1), z: +P.z.toFixed(1) } };
  }, I);
  const promptNow = () => S(() => { const e = document.querySelector(".gt-prompt"); return e && !e.hidden && getComputedStyle(e).display !== "none" ? e.textContent.trim() : ""; });
  /** The prompt the step needs: standing still first, then a few steps toward the interactable. */
  const promptFor = async (I, re) => {
    await wait(1200); // the prompt gate's dwell / hysteresis: a prompt left over from before the trip must not count
    const until = Date.now() + 3500; let pr = "";
    while (Date.now() < until) { pr = await promptNow(); if (re.test(pr)) return { pr, steps: 0 }; await wait(250); }
    for (let s = 1; s <= 4; s++) {
      await S((I) => { const pl = window.__gt.player; const dx = I.x - pl.pos.x, dz = I.z - pl.pos.z, m = Math.hypot(dx, dz); if (m > 0.8) pl.auto = pl.vel.clone().set(dx / m * 2.5, 0, dz / m * 2.5); }, I);
      await wait(400); await S(() => { window.__gt.player.auto = null; });
      await wait(700); pr = await promptNow(); if (re.test(pr)) return { pr, steps: s };
    }
    return { pr, steps: -1 };
  };
  let shotN = 0;
  const snap = async (name) => { if (!shotDir) return; fs.mkdirSync(shotDir, { recursive: true }); await wait(300); await p.screenshot({ path: `${shotDir}/dest-${tag}-${name}.png` }); shotN++; };
  const far = (x, z) => (Math.hypot(x - 0, z - 0) < 300 ? { x: 500, z: -905 } : { x: -40, z: -265 });

  /** Every chapter's steps without travelling: where Travel would land (engine.approach) against the interactable (the pin). */
  async function staticPass(qs) {
    await S(async () => { if (!window.__water) window.__water = await (await fetch("/campus/water.json")).json(); });
    const srows = [], seen = new Set();
    for (const q of qs) for (let o = 0; o < q.objs.length; o++) {
      if (!["go", "talk", "play", "any", "time"].includes(q.objs[o].k)) continue;
      await S(([id, o]) => window.__gt.extras.story.dev.jump(id, o), [q.id, o]); await wait(700);
      const r = await S(([id, o]) => {
        const g = window.__gt, D = g.extras.story.dev, B = g.world.buildings, W = g.world;
        const G = D.guide(); if (!G || G.id !== id) return null;
        const ptIn = (x, z, r) => { let o = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) o = !o; } return o; };
        const solid = (b) => b.solid && b.rec.kind !== "bridge" && b.rec.kind !== "outline" && b.rec.kind !== "underground" && b.walkTop === null && b.rec.ring;
        const foot = (x, z) => { for (const b of B.around(x, z)) if (solid(b) && ptIn(x, z, b.rec.ring)) return b.facts?.short ?? b.rec.fac ?? b.rec.id; return null; };
        const water = (x, z) => (window.__water || []).some((w) => w.ring && ptIn(x, z, w.ring));
        const V = g.player.pos.clone(), fl = (x, z) => W.floorAt(x, z, 999);
        const clear = (x, z) => { V.set(x, fl(x, z), z); W.collide(V, 0.4); return Math.hypot(V.x - x, V.z - z) < 0.05; };
        const block = (a, b) => { const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(6, Math.ceil(d * 2.5)); for (let k = 1; k < n; k++) { const t = k / n; if (d * (1 - t) < 1.2) break; const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t; for (const bb of B.around(x, z)) if (solid(bb) && bb.rec.top >= y && ptIn(x, z, bb.rec.ring)) return bb.facts?.short ?? bb.rec.fac; } return null; };
        const A = G.approach, P = G.point, how = G.how || "";
        const L = /Walk up to (.+?) \(pinned\)/.test(how) ? "talk" : /marker/.test(how) ? "play" : / · door/.test(P?.label || "") ? "door" : "go";
        const f = (v) => Math.round(v * 10) / 10;
        const I = P && !P.indoor ? { x: P.x, z: P.z, label: L === "talk" ? /Walk up to (.+?) \(pinned\)/.exec(how)[1] : P.label } : null;
        const out = { id, o, L, label: I?.label ?? null, I: I && { x: f(I.x), z: f(I.z) }, A: A && { x: f(A.x), z: f(A.z) }, issues: [] };
        if (!I) return out;
        if (!A) { out.issues.push("no Travel spot"); return out; }
        const yI = fl(I.x, I.z), yA = fl(A.x, A.z), d = Math.hypot(A.x - I.x, A.z - I.z);
        out.land = f(d); out.dy = f(yA - yI);
        if (L !== "go" && L !== "door" && foot(I.x, I.z)) out.issues.push(`${L === "talk" ? "NPC" : "marker"} inside ${foot(I.x, I.z)}`);
        if (L === "talk" && !clear(I.x, I.z)) out.issues.push("NPC in a collider");
        if (L !== "go" && water(I.x, I.z)) out.issues.push("in water");
        if (foot(A.x, A.z)) out.issues.push(`lands inside ${foot(A.x, A.z)}`);
        if (!clear(A.x, A.z)) out.issues.push("lands in a collider");
        if (water(A.x, A.z)) out.issues.push("lands in water");
        if (d > (L === "go" ? 12 : 6)) out.issues.push(`lands ${f(d)} m from it`);
        if (Math.abs(yA - yI) > 1.6) out.issues.push(`height step ${f(yA - yI)} m`);
        const bl = L === "door" ? null : block({ x: A.x, y: yA + 1.6, z: A.z }, { x: I.x, y: yI + 1, z: I.z }); if (bl) out.issues.push(`view blocked by ${bl}`);
        return out;
      }, [q.id, o]);
      if (!r) continue;
      const key = `${r.L}|${r.label}|${Math.round(r.I?.x)}|${Math.round(r.I?.z)}`; if (seen.has(key)) continue; seen.add(key);
      srows.push(r);
      console.log(`${r.issues.length ? "✗" : "✓"} static ${r.id} o${r.o + 1} [${r.L}] ${r.label}: land ${r.land} m, dy ${r.dy}${r.issues.length ? "  ← " + r.issues.join("; ") : ""}`);
    }
    fs.writeFileSync(`${out}/destinations-static-${tag}.json`, JSON.stringify(srows, null, 1));
    const n = srows.filter((r) => r.issues.length).length;
    console.log(`static pass: ${srows.length} distinct destinations (all chapters), ${n} with issues`);
    return n;
  }

  // ── the Year 1 story steps (chapters 0–1), deduplicated by where they point ──
  const allQuests = await S(() => window.__gt.extras.story.dev.quests());
  const quests = allQuests.filter((q) => q.ch <= MAXCH);
  let staticBad = 0;
  if (process.env.GT_QA_STATIC) staticBad = await staticPass(allQuests);
  const steps = [], sig = new Set();
  for (const q of quests) for (let o = 0; o < q.objs.length; o++) {
    if (!["go", "talk", "play", "any", "time"].includes(q.objs[o].k)) continue;
    if (process.env.GT_QA_ONLY && !process.env.GT_QA_ONLY.split(",").some((x) => q.id.includes(x))) continue;
    const s0 = await S(([id, o]) => { const D = window.__gt.extras.story.dev; D.jump(id, o); const g = D.guide(); return g ? { k: g.k, point: g.point ?? null, how: g.how } : null; }, [q.id, o]);
    if (!s0 || !s0.point || s0.point.indoor) continue;
    const key = `${Math.round(s0.point.x)}|${Math.round(s0.point.z)}|${s0.point.label}`;
    if (sig.has(key)) continue; sig.add(key);
    steps.push({ id: q.id, o, t: q.objs[o].t, ...s0 });
  }
  console.log(`${steps.length} distinct destinations (chapters 0–${MAXCH})`);

  const rows = [];
  for (const st of PARTS.has("story") ? steps : []) {
    await clearCards();
    const f = far(st.point.x, st.point.z);
    await S((t) => window.__gt.extras.story.dev.tp(t.x, t.z), f); await wait(500);
    await S(([id, o]) => window.__gt.extras.story.dev.jump(id, o), [st.id, st.o]); await wait(500);
    await clearCards();
    // Travel only goes where you've been (story/reach.ts, P0.4): count the spot as visited, as a walk there would. After
    // the cards: an "any" step's Travel point is the guide's pin, which the tracker only works out once it has rendered
    // (on a box drawing a frame every second or two the tracker can take a while: wait on it, then mark the spot again
    // if the pin moved meanwhile)
    let via = false;
    for (let tries = 0; tries < 3 && !via; tries++) {
      await p.waitForFunction(() => { const D = window.__gt.extras.story.dev, a = D.reach().point, g = D.guide(), b = g?.target ?? g?.point; return a && b && Math.hypot(a.x - b.x, a.z - b.z) < 1; }, null, { timeout: 20000, polling: 200 }).catch(() => {});
      await S(() => window.__gt.extras.story.dev.markReached());
      await p.waitForFunction(() => !!document.querySelector('.sy-tracker [data-b="travel"]'), null, { timeout: 20000, polling: 200 }).catch(() => {});
      via = await S(() => { const t = document.querySelector('.sy-tracker [data-b="travel"]'); if (t) { t.click(); return true; } return false; });
    }
    if (!via) {
      const why = await S(() => { const D = window.__gt.extras.story.dev, g = D.guide(); return JSON.stringify({ reach: D.reach(), guide: g && { id: g.id, o: g.o, k: g.k, point: g.point, target: g.target }, cur: D.current(), tracker: document.querySelector(".sy-tracker")?.innerText.slice(0, 160) ?? null }); });
      rows.push({ id: st.id, o: st.o, k: st.k, label: st.point.label, issues: ["no Travel button"] }); console.log(`✗ ${st.id} o${st.o + 1}: no Travel button  [${why}]`); continue;
    }
    const atClick = await S(() => { const Y = window.__gt.extras.story, P = window.__gt.player.pos; return { P: [+P.x.toFixed(1), +P.z.toFixed(1)], clock: Y.clock.now().toISOString() }; });
    await frames(); await wait(1800); await clearCards(); await frames(2);
    if (st.k === "any") console.log(`  · ${st.id} o${st.o + 1} (any) at the Travel click: ${JSON.stringify(atClick)}`);
    const moved = await S((f) => Math.hypot(window.__gt.player.pos.x - f.x, window.__gt.player.pos.z - f.z), f);
    if (moved < 30) console.log(`  · ${st.id} o${st.o + 1}: still ${moved.toFixed(0)} m from the start after Travel: ${await S(() => { const D = window.__gt.extras.story.dev, g = D.guide(); return JSON.stringify({ reach: D.reach(), guide: g && { id: g.id, o: g.o, k: g.k, point: g.point, how: g.how }, cur: D.current(), lock: window.__gt.extras.story.lockReason?.("travel") ?? null, tracker: document.querySelector(".sy-tracker")?.innerText.slice(0, 200) ?? null, toast: [...document.querySelectorAll(".gt-toast, .toast")].map((e) => e.textContent).join(" | ").slice(0, 200) }); })}`);
    const g = await S(() => window.__gt.extras.story.dev.guide());
    if (st.k === "any") console.log(`  · ${st.id} o${st.o + 1} (any) after Travel: ${await S(() => { const Y = window.__gt.extras.story, g = Y.dev.guide(), P = window.__gt.player.pos; let un = null; try { const o = Y.dev.current()?.obj; un = o?.of?.map((l) => (l.k === "play" ? [l.key, Y.unavailable(l.key)] : [l.k, null])); } catch (e) { un = String(e); } return JSON.stringify({ P: [+P.x.toFixed(1), +P.z.toFixed(1)], clock: Y.clock.now().toISOString(), anim: Y.clock.animating, how: g?.how?.slice(0, 120), point: g?.point && [Math.round(g.point.x), Math.round(g.point.z), g.point.label], un }); })}`);
    const advanced = !g || g.id !== st.id || g.o !== st.o;
    // the interactable: a talk step → the NPC as placed in the world; a play step → its marker / the door; go → the ring
    const how = !advanced && g?.how ? g.how : st.how;
    if (!advanced && g?.point && !g.point.indoor) st.point = g.point;
    const L = st.k === "any" ? (/marker/.test(how) ? "play" : /Walk up to/.test(how) ? "talk" : /door|Walk into/.test(how) ? "door" : "go") : st.k === "play" && / · door$/.test(st.point.label) ? "door" : st.k;
    let I = { x: st.point.x, z: st.point.z, label: st.point.label, h: L === "play" ? 0.6 : 1.2 };
    if (L === "talk") {
      const who = (how.match(/Walk up to (.+?) \(pinned\)/) || [])[1];
      const n = (await S(() => window.__gt.extras.story.dev.npcs())).sort((a, b) => Math.hypot(a.x - I.x, a.z - I.z) - Math.hypot(b.x - I.x, b.z - I.z))[0];
      if (n) I = { x: n.x, z: n.z, label: who ?? n.id, h: 1.0 };
    }
    // what the game pins now that you're here (a door's near model may have streamed in): that is what you must reach
    if (!advanced && g?.point && !g.point.indoor && L !== "talk") I = { ...I, x: g.point.x, z: g.point.z, label: g.point.label };
    const v = await view(I);
    const row = { id: st.id, o: st.o, k: L, t: st.t, label: I.label, I: { x: +I.x.toFixed(1), z: +I.z.toFixed(1) }, ...v, advanced, issues: [] };
    if (L === "go" || L === "time") { if (!advanced && L === "go") row.issues.push(`go step did not complete on arrival`); }
    else {
      if (v.land > LAND) row.issues.push(`lands ${v.land} m from the ${L === "play" ? "marker" : L === "talk" ? "NPC" : "door"}`);
      if (!v.inFrustum || v.camDist > SEEN) row.issues.push(`not on screen`);
      if (v.block) row.issues.push(`hidden behind ${v.block}`);
      if (v.inFootprint) row.issues.push(`landed inside ${v.inFootprint}`);
      if (/prelim/.test(row.id) && L === "play" && !bartonFront(v.P.x, v.P.z)) row.issues.push(`prelim: not at Barton's Garden Ave front (${v.P.x}, ${v.P.z})`);
      if (/^Prof\. Alvarez|alvarez/i.test(I.label) && /convo|grad_walk/.test(row.id) && !onField(I.x, I.z)) row.issues.push(`Alvarez not on Schoellkopf's field (${row.I.x}, ${row.I.z})`);
      if (shotRows.some((s) => row.id.includes(s))) await snap(`${row.id.replace(/[^a-z0-9]+/gi, "_")}-o${row.o + 1}`);
      const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = L === "play" ? new RegExp(`Play: ${esc(I.label)}`, "i") : L === "talk" ? new RegExp(`Talk to ${esc(I.label)}`, "i") : /Enter/i;
      const pr = await promptFor(I, re);
      row.prompt = pr.pr; row.promptSteps = pr.steps;
      if (pr.steps < 0) row.issues.push(`no ${L === "play" ? "Play" : L === "talk" ? "Talk" : "Enter"} prompt (got "${pr.pr}")`);
    }
    rows.push(row);
    console.log(`${row.issues.length ? "✗" : "✓"} ${row.id} o${row.o + 1} [${L}] ${row.label}: land ${v.land} m, cam ${v.camDist} m, frustum ${v.inFrustum}, block ${v.block ?? "-"}${row.prompt != null ? `, prompt "${row.prompt}"` : ""}${advanced ? ", done on arrival" : ""}${row.issues.length ? "  ← " + row.issues.join("; ") + ` [player ${JSON.stringify(v.P)} cam ${JSON.stringify(v.cam)} ${await fps(p, 1000)} fps]` : ""}`);
  }

  // ── outdoor minigames: the phone Activities / map "Go" path (main.ts approach + arrive) to each marker ──
  const marks = await S(() => window.__gt.markerSpots());
  await S(() => window.__gt.extras.story.dev.jump("y1f_s_dairy", 0)); // the focused step is elsewhere: arrival must still face this marker
  for (const m of PARTS.has("acts") ? marks : []) {
    await clearCards();
    await S((t) => window.__gt.extras.story.dev.tp(t.x, t.z), far(m.x, m.z)); await wait(500);
    await S((m) => window.__gt.travelTo(m.x, m.z), m); await frames(); await wait(1800); await frames(2);
    const I = { x: m.x, z: m.z, label: m.key, h: 0.6 };
    const v = await view(I);
    const row = { id: `act:${m.key}`, o: 0, k: "play", t: `Activities → Go: ${m.key}`, label: m.key, I: { x: m.x, z: m.z }, ...v, issues: [] };
    if (v.land > LAND) row.issues.push(`lands ${v.land} m from the marker`);
    if (!v.inFrustum || v.camDist > SEEN) row.issues.push(`not on screen`);
    if (v.block) row.issues.push(`hidden behind ${v.block}`);
    if (v.inFootprint) row.issues.push(`landed inside ${v.inFootprint}`);
    if (m.key === "field_goal" && !onField(m.x, m.z)) row.issues.push(`Field Goal marker is not on the field (${m.x}, ${m.z})`);
    if (m.key === "prelim" && !bartonFront(v.P.x, v.P.z)) row.issues.push(`prelim: not at Barton's Garden Ave front (${v.P.x}, ${v.P.z})`);
    if (shotRows.some((s) => row.id.includes(s))) await snap(row.id.replace(/[^a-z0-9]+/gi, "_"));
    const pr = await promptFor(I, /Play: /i); row.prompt = pr.pr; row.promptSteps = pr.steps;
    if (pr.steps >= 0 && (await S(() => window.__gt.markerNear(3.4))) !== m.key) { pr.steps = -1; row.prompt += " (another marker)"; }
    if (pr.steps < 0) row.issues.push(`no Play prompt (got "${pr.pr}")`);
    rows.push(row);
    console.log(`${row.issues.length ? "✗" : "✓"} ${row.id}: land ${v.land} m, cam ${v.camDist} m, frustum ${v.inFrustum}, block ${v.block ?? "-"}, prompt "${row.prompt}"${row.issues.length ? "  ← " + row.issues.join("; ") + ` [player ${JSON.stringify(v.P)} cam ${JSON.stringify(v.cam)} ${await fps(p, 1000)} fps]` : ""}`);
  }

  // ── Convocation clean-up: Alvarez + beacon at Schoellkopf during, nothing story-related after ──
  const SK = { x: 440, z: 331 };
  const leftovers = () => S((SK) => {
    const g = window.__gt; let scene = g.camera; while (scene.parent) scene = scene.parent;
    const found = [];
    scene.traverse((o) => {
      if (!/^story-npc:|^story-beacon$|^waypoint-beam$/.test(o.name)) return;
      let vis = true; for (let q = o; q; q = q.parent) if (!q.visible) vis = false;
      const w = o.getWorldPosition(o.position.clone());
      if (vis && Math.hypot(w.x - SK.x, w.z - SK.z) < 140) found.push(o.name);
    });
    const npcs = g.extras.story.dev.npcs().filter((n) => Math.hypot(n.x - SK.x, n.z - SK.z) < 140).map((n) => n.id);
    const o = g.objective(); const obj = o && !o.indoor && Math.hypot(o.x - SK.x, o.z - SK.z) < 140 ? o : null;
    return { found, npcs, objective: obj };
  }, SK);
  await clearCards();
  await S(() => window.__gt.extras.story.dev.jump("y1f_convo", 0)); await wait(600);
  await S(() => window.__gt.extras.story.dev.markReached()); // Travel only goes where you've been (story/reach.ts)
  await S(() => window.__gt.extras.story.dev.tp(0, 0)); await wait(500);
  await S(() => document.querySelector('.sy-tracker [data-b="travel"]')?.click()); await wait(2200);
  const during = await leftovers();
  const tk = await S(() => window.__gt.extras.story.dev.npcs().find((n) => n.id === "alvarez") ?? null);
  await snap("convo-alvarez");
  await S(() => { void window.__gt.extras.story.dev.talk(); }); await wait(600); // (talk() resolves when the dialogue closes: don't await it here)
  for (let i = 0; i < 30; i++) {
    const did = await S(() => {
      const c = (q) => { const e = document.querySelector(q); if (e) e.click(); return !!e; };
      if (document.querySelector(".sy-dlg")) return c(".sy-dlg [data-o]") || c(".sy-dlg .sy-more button");
      if (document.querySelector(".sy-scrim .sy-opt")) return c(".sy-scrim .sy-opt");
      if (document.querySelector(".sy-scrim .sy-btn.go")) return c(".sy-scrim .sy-btn.go");
      if (document.querySelector(".sy-scrim [data-a=go]")) return c(".sy-scrim [data-a=go]");
      if (document.querySelector('.sy-tracker [data-b="act"]') && !document.querySelector(".sy-scrim")) return c('.sy-tracker [data-b="act"]');
      return false;
    });
    if (!did) { const c = await S(() => window.__gt.extras.story.dev.current()?.id); if (c !== "y1f_convo") break; }
    await wait(500);
  }
  await clearCards(); await wait(2500); await clearCards();
  // (back at the field after the photo / cards: the player stands where the talk was)
  const st = await S(() => ({ done: !!window.__gt.extras.story.dev.state().done.y1f_convo, cur: window.__gt.extras.story.dev.current()?.id, college: window.__gt.extras.story.dev.state().choices.college }));
  const after = await leftovers();
  await snap("convo-after");
  const convo = { during, alvarezAt: tk, done: st.done, next: st.cur, college: st.college, after };
  const convoOk = !!tk && onField(tk.x, tk.z) && st.done && !after.found.length && !after.npcs.length && !after.objective;
  console.log(`${convoOk ? "✓" : "✗"} Convocation: Alvarez ${tk ? `at ${Math.round(tk.x)},${Math.round(tk.z)}` : "NOT placed"}; done ${st.done} (college ${st.college}, next ${st.cur}); left at Schoellkopf after: ${JSON.stringify(after)}`);

  const bad = rows.filter((r) => r.issues.length);
  fs.writeFileSync(`${out}/destinations-${tag}.json`, JSON.stringify({ tag, rows, convo, errors }, null, 1));
  console.log(`\n${rows.length} destinations, ${bad.length} with issues; convocation (on the field, clean-up) ${convoOk ? "ok" : "FAILED"}; page errors ${errors.length}${process.env.GT_QA_STATIC ? `; static pass: ${staticBad} with issues` : ""}`);
  // before/after table (when a "before" run is on disk)
  const prevF = `${out}/destinations-before.json`;
  const prev = tag !== "before" && fs.existsSync(prevF) ? JSON.parse(fs.readFileSync(prevF, "utf8")) : null;
  const key = (r) => `${r.id} o${r.o + 1}`;
  const pm = new Map((prev?.rows ?? []).map((r) => [key(r), r]));
  const cell = (r) => (r ? `${r.land ?? "?"} m · ${r.inFrustum ? "seen" : "off-screen"}${r.block ? ` · behind ${r.block}` : ""}${r.inFootprint ? ` · inside ${r.inFootprint}` : ""} · ${r.advanced ? "done" : r.prompt ? `“${r.prompt}”` : "no prompt"}` : "—");
  console.log(prev ? `\n| target | kind | before | after | after issues |\n|---|---|---|---|---|` : `\n| target | kind | land m | cam m | on screen | blocked by | prompt | issues |\n|---|---|---|---|---|---|---|---|`);
  for (const r of rows) {
    if (prev) console.log(`| ${key(r)} ${r.label} | ${r.k} | ${cell(pm.get(key(r)))} | ${cell(r)} | ${r.issues.join("; ")} |`);
    else console.log(`| ${key(r)} ${r.label} | ${r.k} | ${r.land} | ${r.camDist} | ${r.inFrustum ? "yes" : "no"} | ${r.block ?? ""} | ${r.advanced ? "(done on arrival)" : (r.prompt ?? "")} | ${r.issues.join("; ")} |`);
  }
  if (prev) console.log(`| Schoellkopf after Convocation | cleanup | ${JSON.stringify(prev.convo?.after)} | ${JSON.stringify(after)} | ${convoOk ? "" : "leftovers"} |`);
  await b.close();
  process.exit(bad.length || staticBad || !convoOk || errors.length ? 1 : 0);
})();

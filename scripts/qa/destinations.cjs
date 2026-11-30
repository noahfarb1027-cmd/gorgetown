#!/usr/bin/env node
/**
 * Destinations bot: every place the game sends a player must take them to the thing itself, and they must see it.
 * For each Year 1 story step (every quest, side quest and college variant, deduplicated by where it points) and each
 * outdoor minigame marker, start far away, travel the way a player does (the tracker's Travel button; the phone
 * Activities "Go" path for minigames), then measure:
 *   land   — distance from where you land to the interactable (the activity marker, the door you must use, the NPC
 *            standing there; a "go" ring counts as reached when the step completes on arrival): ≤ 6 m
 *   seen   — the interactable is in the camera frustum within 25 m and no building footprint blocks the camera ray to it
 *   prompt — the prompt the step needs ("Play: …", "Enter …", "Talk to …") shows within a few steps of the landing
 * plus the Convocation clean-up: after Prof. Alvarez's talk and the college choice, nothing story-related (NPC,
 * beacon, waypoint) is left at Schoellkopf Field.
 * Writes $GT_QA_OUT/destinations.json (rows) and prints a table. GT_QA_SHOTS=dir saves dest-<tag>-<row>.png there for
 * the rows named in GT_QA_SHOT_ROWS (comma-separated substrings; default the prelim + Schoellkopf rows).
 * Usage: node scripts/qa/destinations.cjs [baseUrl=http://localhost:4810] [tag=after]
 */
const { chromium } = require("playwright");
const fs = require("fs");
const base = (process.argv[2] || "http://localhost:4810").replace(/\/$/, "");
const tag = process.argv[3] || "after";
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/destinations"; fs.mkdirSync(out, { recursive: true });
const shotDir = process.env.GT_QA_SHOTS || null;
const shotRows = (process.env.GT_QA_SHOT_ROWS || "prelim,convo,y1f_swim,field_goal,y1s_pe1").split(",");
const LAND = 6, SEEN = 25;

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  const S = (f, a) => p.evaluate(f, a);
  const wait = (ms) => p.waitForTimeout(ms);

  // ── into Story Mode on a fresh device save (whatever the landing offers) ──
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); localStorage.setItem("gt_dorm", "3018");
    localStorage.setItem("gt_story_v1", JSON.stringify({ v: 1, mode: "story", intro: true, ch: 0, chShown: 0, startedAt: Date.UTC(2026, 7, 1), tut: "done" })); });
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=1", { timeout: 120000 });
  for (let i = 0; i < 40; i++) {
    const st = await S(() => (window.__gt?.extras?.story ? "in" : document.querySelector("#gname") ? "gname" : document.querySelector("button#story") ? "story" : document.querySelector("button#yes") ? "yes" : document.querySelector("button#guest") ? "guest" : document.querySelector(".gt-landing input, input[type=text]") ? "input" : "")).catch(() => "");
    if (st === "in") break;
    if (st === "gname") { await p.fill("#gname", "Dest Bot"); await p.keyboard.press("Enter"); }
    else if (st === "story") await p.click("button#story").catch(() => {});
    else if (st === "yes") await p.click("button#yes").catch(() => {});
    else if (st === "guest") await p.click("button#guest").catch(() => {});
    else if (st === "input") { await p.fill(".gt-landing input, input[type=text]", "Dest Bot").catch(() => {}); await p.keyboard.press("Enter"); }
    await wait(1500);
  }
  const inStory = await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story && window.__gt.hasInteriors(), null, { timeout: 240000 }).then(() => true).catch(() => false);
  console.log(`${inStory ? "✓" : "✗"} story loads`);
  if (!inStory) { await b.close(); process.exit(1); }
  await wait(3000);
  const clearCards = async () => {
    for (let i = 0; i < 8; i++) {
      const did = await S(() => {
        const c = (q) => { const e = document.querySelector(q); if (e) e.click(); return !!e; };
        if (document.querySelector(".sy-title")) return c(".sy-title");
        if (document.querySelector(".sy-tut [data-skiptut]")) return c(".sy-tut [data-skiptut]");
        if (document.querySelector(".sy-scrim [data-a=yes]")) return c(".sy-scrim [data-a=yes]");
        if (document.querySelector('.sy-card input[aria-label="Residence hall"]')) return c(".sy-card [data-a=rand]");
        if (document.querySelector(".sy-dlg")) return c(".sy-dlg [data-o]") || c(".sy-dlg .sy-more button");
        if (document.querySelector(".sy-scrim .sy-opt")) return c(".sy-scrim .sy-opt");
        if (document.querySelector(".sy-scrim .sy-btn.go")) return c(".sy-scrim .sy-btn.go");
        if (document.querySelector(".sy-cine-skip")) return c(".sy-cine-skip");
        if (document.querySelector(".sy-popwrap [data-a=later]")) return c(".sy-popwrap [data-a=later]");
        if (document.querySelector(".sy-popwrap [data-a=ok]")) return c(".sy-popwrap [data-a=ok]");
        if (document.querySelector("[class*=creator] [data-a=done]")) return c("[class*=creator] [data-a=done]");
        return false;
      }).catch(() => false);
      if (!did) break; await wait(400);
    }
    await p.waitForFunction(() => { const c = window.__gt.extras.story.dev.current(); return !c || (!c.busy && !c.overlays); }, null, { timeout: 20000, polling: 300 }).catch(() => {});
  };
  // the story intro, the chapter card, the creator, then skip the orientation (it only skips while nothing is open)
  for (let i = 0; i < 12; i++) {
    await clearCards();
    const tut = await S(async () => { const D = window.__gt.extras.story.dev; if (D.state().tut !== "done") await D.skipTut(); return D.state().tut; });
    if (tut === "done") break;
    await wait(1500);
  }
  await clearCards();
  console.log(`orientation: ${await S(() => window.__gt.extras.story.dev.state().tut)}`);

  /** Interactable in view? Frustum (≤ 25 m) + a camera ray that no building footprint blocks (walls of the target's own building excepted in its last metre). */
  const view = (I) => S((I) => {
    const g = window.__gt, c = g.camera, P = g.player.pos, B = g.world.buildings;
    c.updateMatrixWorld(); const y = g.world.floorAt(I.x, I.z, 999) + (I.h ?? 1.2);
    const v = c.position.clone().set(I.x, y, I.z), d = c.position.distanceTo(v);
    const ndc = v.clone().project(c), front = c.position.clone().set(I.x - c.position.x, y - c.position.y, I.z - c.position.z).dot(c.getWorldDirection(c.position.clone())) > 0;
    const inFrustum = front && Math.abs(ndc.x) <= 0.97 && Math.abs(ndc.y) <= 0.97;
    const ptIn = (x, z, r) => { let o = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) o = !o; } return o; };
    let block = null; const n = Math.max(8, Math.ceil(d * 3));
    for (let k = 1; k < n && !block; k++) {
      const t = k / n, x = c.position.x + (v.x - c.position.x) * t, z = c.position.z + (v.z - c.position.z) * t, yy = c.position.y + (v.y - c.position.y) * t;
      if (d * (1 - t) < 1.2) break; // the last metre: the door's own wall
      for (const bb of B.around(x, z)) {
        const r = bb.rec; if (!r?.ring || r.top < yy || (r.base ?? -1e9) > yy) continue;
        if (Math.hypot(bb.cx - x, bb.cz - z) > bb.radius + 2) continue;
        if (ptIn(x, z, r.ring)) { block = bb.facts?.short ?? bb.facts?.name ?? r.fac; break; }
      }
    }
    return { camDist: +d.toFixed(1), inFrustum, block, land: +Math.hypot(P.x - I.x, P.z - I.z).toFixed(1), P: { x: +P.x.toFixed(1), z: +P.z.toFixed(1) } };
  }, I);
  const promptNow = () => S(() => { const e = document.querySelector(".gt-prompt:not([hidden])"); return e && getComputedStyle(e).display !== "none" ? e.textContent.trim() : ""; });
  /** The prompt the step needs, standing still, then a few steps toward the interactable. */
  const promptFor = async (I, re) => {
    const until = Date.now() + 4000; let pr = "";
    while (Date.now() < until) { pr = await promptNow(); if (re.test(pr)) return { pr, steps: 0 }; await wait(250); }
    for (let s = 1; s <= 4; s++) {
      await S((I) => { const pl = window.__gt.player; const dx = I.x - pl.pos.x, dz = I.z - pl.pos.z, m = Math.hypot(dx, dz); if (m > 0.8) { pl.auto = pl.vel.clone().set(dx / m * 2.5, 0, dz / m * 2.5); } }, I);
      await wait(400); await S(() => { window.__gt.player.auto = null; });
      await wait(500); pr = await promptNow(); if (re.test(pr)) return { pr, steps: s };
    }
    return { pr, steps: -1 };
  };

  // ── the Year 1 story steps (chapters 0–1), deduplicated by where they point ──
  const quests = (await S(() => window.__gt.extras.story.dev.quests())).filter((q) => q.ch <= 1);
  const steps = [];
  const sig = new Set();
  for (const q of quests) for (let o = 0; o < q.objs.length; o++) {
    const k = q.objs[o].k; if (!["go", "enter", "talk", "play", "any", "time"].includes(k)) continue;
    const s0 = await S(([id, o]) => { const D = window.__gt.extras.story.dev; D.jump(id, o); const g = D.guide(); return g ? { k: g.k, point: g.point ?? null, approach: g.approach, target: g.target, how: g.how } : null; }, [q.id, o]);
    if (!s0 || !s0.point || s0.point.indoor) continue;
    const key = `${s0.k}|${Math.round(s0.point.x)}|${Math.round(s0.point.z)}|${s0.point.label}`;
    if (sig.has(key)) continue; sig.add(key);
    steps.push({ id: q.id, o, t: q.objs[o].t, ...s0 });
  }
  console.log(`${steps.length} distinct Year 1 destinations`);

  const rows = [];
  let shotN = 0;
  const snap = async (name) => { if (!shotDir) return; fs.mkdirSync(shotDir, { recursive: true }); await p.screenshot({ path: `${shotDir}/dest-${tag}-${name}.png` }); shotN++; };
  for (const st of steps) {
    await clearCards();
    const far = Math.hypot(st.point.x - 0, st.point.z - 0) < 300 ? { x: 500, z: -905 } : { x: 0, z: 0 };
    await S((t) => window.__gt.extras.story.dev.tp(t.x, t.z), far); await wait(600);
    await S(([id, o]) => window.__gt.extras.story.dev.jump(id, o), [st.id, st.o]); await wait(400);
    await clearCards();
    await p.waitForFunction(() => !!document.querySelector('.sy-tracker [data-b="travel"]'), null, { timeout: 6000, polling: 200 }).catch(() => {});
    let via = "";
    for (let tries = 0; tries < 3; tries++) {
      const P0 = await S(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
      via = await S(() => { const t = document.querySelector('.sy-tracker [data-b="travel"]'); if (t) { t.click(); return "Travel"; } return ""; });
      await wait(1800);
      const moved = await S((P0) => Math.hypot(window.__gt.player.pos.x - P0.x, window.__gt.player.pos.z - P0.z) > 5, P0);
      if (moved) break;
      await clearCards();
    }
    if (!via) { rows.push({ ...st, issues: ["no Travel button"] }); console.log(`✗ ${st.id} o${st.o + 1}: no Travel button`); continue; }
    await clearCards();
    const g = await S(() => window.__gt.extras.story.dev.guide());
    const advanced = !g || g.id !== st.id || g.o !== st.o;
    // the interactable: talk → the NPC as placed; else the step's pin point (marker / door / ring centre)
    let I = { x: st.point.x, z: st.point.z, label: st.point.label };
    const L = st.k === "any" ? (/marker/.test(st.how) ? "play" : /Walk up to/.test(st.how) ? "talk" : /door|Enter/.test(st.how) ? "enter" : "go") : st.k;
    if (L === "talk") { const who = (st.how.match(/Walk up to (.+?) \(pinned\)/) || [])[1]; const npcs = await S(() => window.__gt.extras.story.dev.npcs()); const n = npcs.sort((a, b) => Math.hypot(a.x - I.x, a.z - I.z) - Math.hypot(b.x - I.x, b.z - I.z))[0]; if (n) I = { x: n.x, z: n.z, label: who ?? n.id, h: 1.0 }; }
    if (!advanced && g?.point && !g.point.indoor && L !== "talk") I = { x: g.point.x, z: g.point.z, label: g.point.label };
    const v = await view(I);
    const row = { id: st.id, o: st.o, k: L, t: st.t, label: I.label, I: { x: +I.x.toFixed(1), z: +I.z.toFixed(1) }, ...v, advanced, issues: [] };
    if (L === "go" || L === "time") {
      if (!advanced && L === "go") row.issues.push(`go step did not complete on arrival (${v.land} m from the ring centre)`);
    } else {
      if (v.land > LAND) row.issues.push(`lands ${v.land} m from the ${L === "play" ? "marker" : L === "talk" ? "NPC" : "door"}`);
      if (!v.inFrustum || v.camDist > SEEN) row.issues.push(`not on screen (cam ${v.camDist} m, in frustum ${v.inFrustum})`);
      if (v.block) row.issues.push(`hidden behind ${v.block}`);
      const re = L === "play" && /marker/.test(g?.how ?? st.how) ? /Play/i : L === "talk" ? /Talk to/i : /Enter/i;
      const pr = await promptFor(I, re);
      row.prompt = pr.pr; row.promptSteps = pr.steps;
      if (pr.steps < 0) row.issues.push(`no ${re.source} prompt within 4 steps (got "${pr.pr}")`);
    }
    if (shotRows.some((s) => s && row.id.includes(s))) await snap(`${row.id.replace(/[^a-z0-9]+/gi, "_")}-o${row.o + 1}`);
    rows.push(row);
    console.log(`${row.issues.length ? "✗" : "✓"} ${row.id} o${row.o + 1} [${L}] ${row.label}: land ${v.land} m, cam ${v.camDist} m, frustum ${v.inFrustum}, block ${v.block ?? "-"}${row.prompt != null ? `, prompt "${row.prompt}"` : ""}${row.advanced ? ", done on arrival" : ""}${row.issues.length ? "  ← " + row.issues.join("; ") : ""}`);
  }

  // ── outdoor minigames: the phone Activities "Go" path (main.ts approach + arrive) to each marker ──
  const marks = await S(() => window.__gt.markerSpots());
  await S(() => window.__gt.extras.story.dev.jump("y1f_s_food", 0)); // a step with no fixed place: arrival faces the marker
  for (const m of marks) {
    await clearCards();
    await S((t) => window.__gt.extras.story.dev.tp(t.x, t.z), Math.hypot(m.x, m.z) < 300 ? { x: 500, z: -905 } : { x: 0, z: 0 }); await wait(500);
    await S((m) => window.__gt.travelTo(m.x, m.z), m); await wait(1500);
    const I = { x: m.x, z: m.z, label: m.key, h: 0.6 };
    const v = await view(I);
    const row = { id: `act:${m.key}`, o: 0, k: "play", t: `Activities → Go: ${m.key}`, label: m.key, I: { x: m.x, z: m.z }, ...v, issues: [] };
    if (v.land > LAND) row.issues.push(`lands ${v.land} m from the marker`);
    if (!v.inFrustum || v.camDist > SEEN) row.issues.push(`not on screen (cam ${v.camDist} m)`);
    if (v.block) row.issues.push(`hidden behind ${v.block}`);
    const pr = await promptFor(I, /Play/i); row.prompt = pr.pr; row.promptSteps = pr.steps;
    if (pr.steps < 0) row.issues.push(`no Play prompt (got "${pr.pr}")`);
    if (shotRows.some((s) => s && row.id.includes(s))) await snap(row.id.replace(/[^a-z0-9]+/gi, "_"));
    rows.push(row);
    console.log(`${row.issues.length ? "✗" : "✓"} ${row.id}: land ${v.land} m, cam ${v.camDist} m, frustum ${v.inFrustum}, block ${v.block ?? "-"}, prompt "${row.prompt}"${row.issues.length ? "  ← " + row.issues.join("; ") : ""}`);
  }

  // ── Convocation clean-up: Alvarez + beacon at Schoellkopf during, nothing story-related after ──
  const SK = await S(() => { const b = window.__gt.world.buildings.byFac.get("2603B")?.[0]; return b ? { x: b.cx, z: b.cz } : { x: 440, z: 331 }; });
  const leftovers = () => S((SK) => {
    const g = window.__gt, sc = g.world.scene ?? g.camera.parent, near = (o) => { const w = o.getWorldPosition(o.position.clone()); return Math.hypot(w.x - SK.x, w.z - SK.z) < 140; };
    const found = [];
    const root = g.extras?.scene ?? null; void root;
    let scene = g.camera; while (scene.parent) scene = scene.parent;
    scene.traverse((o) => { if (!o.visible) return; if (/^story-npc:|^story-beacon$|^waypoint-beam$/.test(o.name) && near(o)) { let vis = true; for (let q = o; q; q = q.parent) if (!q.visible) vis = false; if (vis) found.push(o.name); } });
    const npcs = g.extras.story.dev.npcs().filter((n) => Math.hypot(n.x - SK.x, n.z - SK.z) < 140).map((n) => n.id);
    return { found, npcs, wp: g.extras.nav?.get?.() ?? null };
  }, SK);
  await clearCards();
  await S(() => window.__gt.extras.story.dev.jump("y1f_convo", 1)); await wait(600);
  await S((t) => window.__gt.extras.story.dev.tp(t.x, t.z), { x: 0, z: 0 }); await wait(500);
  await S(() => document.querySelector('.sy-tracker [data-b="travel"]')?.click()); await wait(2000);
  const during = await leftovers();
  const tk = await S(() => window.__gt.extras.story.dev.npcs().find((n) => n.id === "alvarez") ?? null);
  await snap("convo-alvarez");
  // talk + choose the college through the real dialogue / choice card
  await S(() => window.__gt.extras.story.dev.talk()); await wait(500);
  for (let i = 0; i < 16; i++) {
    const did = await S(() => { const c = (q) => { const e = document.querySelector(q); if (e) e.click(); return !!e; };
      if (document.querySelector(".sy-dlg")) return c(".sy-dlg [data-o]") || c(".sy-dlg .sy-more button");
      if (document.querySelector('.sy-tracker [data-b="act"]') && !document.querySelector(".sy-scrim")) return c('.sy-tracker [data-b="act"]');
      if (document.querySelector(".sy-scrim .sy-opt")) return c(".sy-scrim .sy-opt");
      if (document.querySelector(".sy-scrim .sy-btn.go")) return c(".sy-scrim .sy-btn.go");
      return false; });
    if (!did) { const c = await S(() => window.__gt.extras.story.dev.current()?.id); if (c !== "y1f_convo") break; }
    await wait(450);
  }
  await clearCards(); await wait(2500); await clearCards();
  const st = await S(() => ({ done: !!window.__gt.extras.story.dev.state().done.y1f_convo, cur: window.__gt.extras.story.dev.current()?.id, college: window.__gt.extras.story.dev.state().choices.college }));
  const after = await leftovers();
  await snap("convo-after");
  const convo = { during, alvarezAt: tk, SK, done: st.done, next: st.cur, college: st.college, after };
  const convoOk = !!tk && st.done && !after.found.length && !after.npcs.length;
  console.log(`${convoOk ? "✓" : "✗"} Convocation: Alvarez placed ${tk ? `${Math.round(Math.hypot(tk.x - SK.x, tk.z - SK.z))} m from the field centre` : "NO"}; done ${st.done} (college ${st.college}, next ${st.cur}); left at Schoellkopf after: ${JSON.stringify(after)}`);

  const bad = rows.filter((r) => r.issues.length);
  fs.writeFileSync(`${out}/destinations-${tag}.json`, JSON.stringify({ tag, rows, convo, errors }, null, 1));
  console.log(`\n${rows.length} destinations, ${bad.length} with issues; convocation clean-up ${convoOk ? "ok" : "FAILED"}; page errors ${errors.length}`);
  console.log(`| target | kind | land m | cam m | on screen | blocked by | prompt | issues |\n|---|---|---|---|---|---|---|---|`);
  for (const r of rows) console.log(`| ${r.id} o${r.o + 1} ${r.label} | ${r.k} | ${r.land} | ${r.camDist} | ${r.inFrustum ? "yes" : "no"} | ${r.block ?? ""} | ${r.advanced ? "(done on arrival)" : (r.prompt ?? "")} | ${r.issues.join("; ")} |`);
  await b.close();
  process.exit(bad.length || !convoOk || errors.length ? 1 : 0);
})();

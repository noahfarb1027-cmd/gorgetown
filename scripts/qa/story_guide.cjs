#!/usr/bin/env node
// Story Mode objective-guidance audit (docs/STORY.md §15): "after Travel, can the player finish the step by following
// only the on-screen hint?" For every required quest y1–y4 (every college / club variant):
//   static  — jump to each objective (dev hook), read the guidance: an exact action line, a pin on the precise
//             interaction point, a Travel landing next to it, and for gated steps a stated reason (+ a skip).
//   live    — for one full path (GT_QA_PATH=college,club; default arts,band) plus every other variant's distinct place,
//             press the tracker's real Travel button, then check what the player sees: the arrival banner, the pin,
//             the prompt the hint names ("Enter …", "Talk to …", "Play: …"), and press it where cheap (go, enter for
//             indoor activities: the indoor pin must reach the activity's hotspot).
//   routes  — branches (docs/STORY.md §5b): two divergent story paths end to end (GT_QA_ROUTES, default A and B below):
//             the required quests each path actually gets, chapter by chapter (dev.route), every objective of each
//             statically clean, and the two paths differing in at least 5 slots plus their own side quests.
// The live pass follows GT_QA_PATH=college,club and GT_QA_BRANCH (e.g. riley=apart,focus=scene,summer=research).
// Prints a per-quest table (markdown with --md) and writes JSON to $GT_QA_OUT/story_guide.json.
// Usage: node scripts/qa/story_guide.cjs [baseUrl=http://localhost:4173] [--md]
const { chromium } = require("playwright");
const fs = require("fs");
const base = process.argv.find((a, i) => i >= 2 && /^http/.test(a)) || "http://localhost:4173";
const md = process.argv.includes("--md");
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/story"; fs.mkdirSync(out, { recursive: true });
const [PC, PK] = (process.env.GT_QA_PATH || "arts,band").split(",");
const parseBr = (t) => Object.fromEntries(t.split(",").filter(Boolean).map((kv) => kv.split("=")));
const PB = parseBr(process.env.GT_QA_BRANCH || "riley=close,focus=books,summer=intern,advice=swim");
const ROUTES = (process.env.GT_QA_ROUTES || "arts,band,riley=close,focus=books,summer=intern,advice=swim;eng,dragon,riley=apart,focus=scene,summer=research,advice=gorge")
  .split(";").map((r) => { const [college, club, ...b] = r.split(","); return { college, club, ...parseBr(b.join(",")) }; });
const budget = +(process.env.GT_QA_MINUTES || 30) * 60000;
const LOCATED = new Set(["go", "enter", "talk", "play", "collect", "time", "any"]);

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  const S = (f, a) => p.evaluate(f, a);
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); localStorage.setItem("gt_dorm", "3018"); localStorage.setItem("gt_story_v1", JSON.stringify({ v: 1, mode: "story", intro: true, ch: 0, chShown: 0, startedAt: Date.UTC(2026, 7, 1) })); });
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&tut=0&story=1", { timeout: 120000 }); // tut=0: the orientation counts as skipped (else every dev jump is refused)
  // whatever stands between the page and the world (as story_travel.cjs): the landing card ("Are you at Cornell?" Yes →
  // Story Mode), the avatar creator
  for (let i = 0; i < 120; i++) {
    const st = await S(() => {
      if (window.__gt && window.__gt.extras && window.__gt.extras.story && !document.querySelector(".gt-creator")) return "in";
      const c = (q) => { const e = document.querySelector(q); if (e) e.click(); return !!e; };
      if (c(".gt-creator [data-a=done]")) return "creator";
      if (document.querySelector("button#story")) return c("button#story") && "story";
      if (c("button#yes")) return "yes";
      return "";
    }).catch(() => "");
    if (st === "in") break;
    await p.waitForTimeout(2000);
  }
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 });
  await p.waitForTimeout(3000);
  await S(() => document.querySelectorAll(".sy-title").forEach((e) => e.click()));
  // a fresh Story save (the landing card's "Story Mode" starts one under the local account key, so the preset above is
  // not what loads) opens on the intro card, then the orientation, which owns the tracker (focus) and would answer
  // every jump below: take the intro, skip the orientation (Skip tutorial, as story_travel.cjs does), answer what that
  // opens (the housing picker, a title card, a text pop-up)
  const clear = async () => {
    for (let i = 0; i < 8; i++) {
      const did = await S(() => {
        const c = (q) => { const e = document.querySelector(q); if (e) e.click(); return !!e; };
        if (c(".sy-intro [data-a=go]") || c(".sy-title") || c(".sy-cine-skip") || c(".sy-popwrap [data-a=ok]")) return true;
        if (document.querySelector('.sy-card input[aria-label="Residence hall"]')) return c(".sy-card [data-a=rand]");
        if (document.querySelector(".sy-dlg")) return c(".sy-dlg [data-o]") || c(".sy-dlg .sy-more button");
        return c(".sy-scrim .sy-opt") || c(".sy-scrim .sy-btn.go");
      });
      if (!did) break; await p.waitForTimeout(600);
    }
    await p.waitForFunction(() => { const c = window.__gt.extras.story.dev.current(); return !c || (!c.busy && !c.overlays); }, null, { timeout: 30000, polling: 300 }).catch(() => {});
  };
  await clear();
  await S(() => window.__gt.extras.story.dev.skipTut()); await p.waitForTimeout(1500);
  // skipping opens move-in day's housing picker (maybe after a text): answer cards until a hall is chosen, so steps
  // that point at "home" (Maya outside your hall) have a place to pin
  for (let i = 0; i < 30 && !(await S(() => !!window.__gt.extras.story.h?.home?.())); i++) { await clear(); await p.waitForTimeout(1000); }
  await clear();
  if (!(await S(() => !!window.__gt.extras.story.h?.home?.()))) console.log("  (warning: no residence hall chosen yet)");
  if (await S(() => window.__gt.extras.story.s.tut !== "done")) console.log("  (warning: the orientation is still on: tut =", await S(() => window.__gt.extras.story.s.tut), ")");
  const quests = (await S(() => window.__gt.extras.story.dev.quests())).filter((q) => !q.side && q.ch < 8);
  const rows = []; // { id, o, k, t, how, wait, issues[], live }
  const g = () => S(() => window.__gt.extras.story.dev.guide());
  const settle = async (ms = 350) => { await p.waitForTimeout(ms); await S(() => document.querySelectorAll(".sy-title").forEach((e) => e.click())); };

  // ── static: every objective of every required quest variant ──
  // one in-page pass (no frame waits): jump → guidance → approach, for every objective
  const st = await S((list) => {
    const D = window.__gt.extras.story.dev, res = [];
    // (inside: move-in day can leave the player in the dorm room, where a collect step has no outdoor pin by design)
    const inside = !!window.__gt.extras.story.h?.inside?.();
    for (const q of list) for (let o = 0; o < q.objs.length; o++) { D.jump(q.id, o); res.push({ id: q.id, o, x: D.guide(), inside }); }
    return res;
  }, quests);
  for (const { id, o, x, inside } of st) {
    const q = quests.find((y) => y.id === id), issues = [];
    if (!x || x.id !== id) { rows.push({ id, o, k: q.objs[o].k, t: q.objs[o].t, issues: ["jump failed: " + (x?.id ?? "none")] }); continue; }
    const k = x.k;
    if (!x.how || x.how.length < 18) issues.push("vague instruction");
    if (LOCATED.has(k) && !(k === "time" && !x.target)) {
      if (!x.point && k !== "event" && !(k === "collect" && inside)) issues.push("no pin point"); // (the live pass checks the collect pin outdoors)
      if (!x.approach) issues.push("no Travel landing");
      if (x.approach && x.point && k !== "time") {
        const d = Math.hypot(x.approach.x - x.point.x, x.approach.z - x.point.z);
        const lim = k === "go" ? Math.max(4, (x.target?.r ?? 12) - 1) : 4.2; // door/marker/NPC within reach of their prompts (doors settle onto the real door)
        if (d > lim) issues.push(`Travel lands ${d.toFixed(1)} m from the point`);
      }
    }
    if (k === "event" && !x.wait) issues.push("waits on a live event with no reason");
    rows.push({ id, o, k, t: x.t, how: x.how, wait: x.wait ?? "", point: x.point?.label ?? "", pt: x.point ? { x: x.point.x, z: x.point.z } : null, issues });
  }
  console.log(`static: ${rows.length} objectives in ${quests.length} required quests, ${rows.filter((r) => r.issues.length).length} with issues`);

  // ── routes: two divergent story paths, end to end (static) ──
  const routeIssues = [], routes = [];
  for (const R of ROUTES) {
    const rt = await S((o) => window.__gt.extras.story.dev.route(o), R);
    const req = rt.filter((c) => c.ch < 8).flatMap((c) => c.req), sides = rt.flatMap((c) => c.sides);
    const objs = rows.filter((r) => req.includes(r.id)), bad = objs.filter((r) => r.issues.length);
    const missing = req.filter((id) => !rows.some((r) => r.id === id));
    routes.push({ R, req, sides, objs: objs.length, bad: bad.length });
    console.log(`route ${R.college}/${R.club} riley=${R.riley} focus=${R.focus} summer=${R.summer} advice=${R.advice}: ${req.length} required quests, ${objs.length} objectives, ${bad.length} with issues${missing.length ? `, MISSING ${missing.join(",")}` : ""}`);
    if (bad.length) routeIssues.push(...bad.map((r) => `${r.id} o${r.o + 1}: ${r.issues.join("; ")}`));
    if (missing.length) routeIssues.push(`route quests without objectives: ${missing.join(", ")}`);
    // one per slot (a slot = a quest id before its ".variant"), y1f → y4s; counted from the quest list, not hard-coded
    const nSlots = new Set(quests.filter((q) => q.id !== "tut_orient").map((q) => q.id.split(".")[0])).size;
    const reqSlots = new Set(req.filter((id) => id !== "tut_orient").map((id) => id.split(".")[0])).size;
    if (reqSlots !== nSlots || req.filter((id) => id !== "tut_orient").length !== nSlots) routeIssues.push(`route has ${req.length} required quests in ${reqSlots} slots (want ${nSlots}: one per slot, y1f → y4s)`);
  }
  if (routes.length >= 2) {
    const [a, b2] = routes, base = (id) => id.split(".")[0];
    const brSlot = (r) => r.req.filter((id) => !(a.R.college !== b2.R.college && /_(prelim|course|research|cap)\./.test(id) && id.split(".")[1] === r.R.college) && !/_club\./.test(id));
    const diff = brSlot(a).filter((id) => !brSlot(b2).includes(id));
    const sideDiff = a.sides.filter((id) => !b2.sides.includes(id) && id.includes("."));
    console.log(`routes diverge in ${diff.length} branch slots beyond college/club: ${diff.map((id) => `${id} ↔ ${b2.req.find((x) => base(x) === base(id)) ?? "—"}`).join(", ")}`);
    console.log(`  and side quests: ${sideDiff.join(", ")} ↔ ${b2.sides.filter((id) => !a.sides.includes(id) && id.includes(".")).join(", ")}`);
    if (diff.length < 5) routeIssues.push(`routes differ in only ${diff.length} branch slots (want ≥ 5)`);
  }
  if (routeIssues.length) console.log("route issues:\n  " + routeIssues.join("\n  "));

  // ── live: Travel + follow the hint ──
  const t0 = Date.now(), seen = new Set();
  const brFits = (q) => !q.only?.branch || Object.entries(q.only.branch).every(([k, v]) => v.includes(PB[k] ?? "none"));
  const pathQ = quests.filter((q) => (!q.only?.college || q.only.college.includes(PC)) && (!q.only?.club || q.only.club.includes(PK)) && (!q.only?.mate || q.only.mate.includes("owl")) && brFits(q));
  const others = quests.filter((q) => !pathQ.includes(q));
  // a card a previous step opened (dorm picker, choice) would block the tracker: answer it and move on
  const clearCards = async () => {
    for (let i = 0; i < 6; i++) {
      const did = await S(() => {
        const c = (q) => { const e = document.querySelector(q); if (e) e.click(); return !!e; };
        if (document.querySelector(".sy-title")) return c(".sy-title");
        if (document.querySelector('.sy-card input[aria-label="Residence hall"]')) return c(".sy-card [data-a=rand]");
        if (document.querySelector(".sy-dlg")) return c(".sy-dlg [data-o]") || c(".sy-dlg .sy-more button");
        if (document.querySelector(".sy-scrim .sy-opt")) return c(".sy-scrim .sy-opt");
        if (document.querySelector(".sy-scrim .sy-btn.go")) return c(".sy-scrim .sy-btn.go");
        if (document.querySelector(".sy-cine-skip")) return c(".sy-cine-skip");
        return false;
      });
      if (!did) break; await p.waitForTimeout(400);
    }
    // whatever those answers started (a move-in sweep, a moving-day card) must finish before the next jump
    await p.waitForFunction(() => { const c = window.__gt.extras.story.dev.current(); return !c || (!c.busy && !c.overlays); }, null, { timeout: 30000, polling: 300 }).catch(() => {});
  };
  const live = async (q, o) => {
    const r = rows.find((x) => x.id === q.id && x.o === o); if (!r) return;
    await clearCards();
    // start far from the target (Central or North campus), outside any interior
    const tgt = rows.find((x) => x.id === q.id && x.o === o)?.pt;
    const st = tgt && Math.hypot(tgt.x, tgt.z) < 300 ? { x: 500, z: -905 } : { x: 0, z: 0 };
    await S((t) => window.__gt.extras.story.dev.tp(t.x, t.z), st); await settle(800);
    await S(([id, i]) => window.__gt.extras.story.dev.jump(id, i), [q.id, o]); await settle(500);
    // P0.4: Travel only goes where you've been (story/reach.ts): this audit is about what Travel does, so count the spot as visited
    await S(() => window.__gt.extras.story.dev.markReached?.());
    const k = r.k;
    if (["dorm", "move", "choice"].includes(k)) { // these open their own card (or the tracker's Decide button does)
      await clearCards(); await S(([id, i]) => window.__gt.extras.story.dev.jump(id, i), [q.id, o]); // a fresh start: no stale card holds the engine
      let card = await p.waitForSelector(".sy-scrim .sy-card", { timeout: 5000 }).then((e) => e.innerText()).catch(() => "");
      if (!card) { await S(() => document.querySelector('.sy-tracker [data-b="act"]')?.click()); card = await p.waitForSelector(".sy-scrim .sy-card", { timeout: 6000 }).then((e) => e.innerText()).catch(() => ""); }
      const btn = await S(() => [...document.querySelectorAll(".sy-tracker [data-b=act]")].map((b) => b.textContent).join("/"));
      r.live = { ok: card ? "card opens: " + card.split("\n")[1] : btn ? `tracker button "${btn}"` : "—" }; if (!card && !btn) r.issues.push("no decision card or button");
      await clearCards(); return;
    }
    // the tracker re-renders a few times a second: wait until it shows this quest (and its Travel, if far)
    await p.waitForFunction((t) => document.querySelector(".sy-tk-q")?.textContent === t && !!document.querySelector(".sy-tk-how"), q.title, { timeout: 8000, polling: 200 }).catch(() => {});
    await p.waitForFunction(() => !!document.querySelector('.sy-tracker [data-b="travel"]'), null, { timeout: 2500, polling: 200 }).catch(() => {});
    const hasTravel = await S(() => !!document.querySelector('.sy-tracker [data-b="travel"]'));
    if (LOCATED.has(k) && r.point && !hasTravel && k !== "collect") r.issues.push("no Travel button");
    let banner = "";
    if (hasTravel) {
      const n0 = await S(() => window.__gt.extras.story.dev.guide()?.banners ?? 0);
      await S(() => document.querySelector('.sy-tracker [data-b="travel"]').click());
      banner = await p.waitForFunction((n) => { const g = window.__gt.extras.story.dev.guide(); return !g ? "advanced" : g.banners > n ? g.lastBanner : ""; }, n0, { timeout: 45000, polling: 300 }).then((h) => h.jsonValue()).catch(() => "");
    }
    if (k === "go") await p.waitForFunction(([id, i]) => { const g = window.__gt.extras.story.dev.guide(); return !g || g.id !== id || g.o !== i; }, [q.id, o], { timeout: 8000, polling: 250 }).catch(() => {});
    // what the hint names should show up within a few seconds (streaming + door settle on a slow GPU)
    await p.waitForFunction(() => { const h = document.querySelector(".sy-tk-how")?.textContent ?? "", pr = document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? "";
      return /Walk into .*door|when it says “Enter/.test(h) ? /Enter /.test(pr) : /Walk up to/.test(h) ? /Talk to/.test(pr) : /marker \(pinned\)/.test(h) ? /Play:/.test(pr) : true; }, null, { timeout: 12000, polling: 300 }).catch(() => {});
    await p.waitForTimeout(400);
    const v = await S(() => ({ g: window.__gt.extras.story.dev.guide(), prompt: document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? "", banner: document.querySelector(".sy-arrive:not([hidden])")?.textContent ?? "", pin: !document.querySelector(".sy-pin")?.hidden, how: document.querySelector(".sy-tk-how")?.textContent ?? "", btns: [...document.querySelectorAll(".sy-tracker [data-b]")].map((b) => b.textContent), P: { x: window.__gt.player.pos.x, z: window.__gt.player.pos.z } }));
    v.banner = v.banner || banner;
    r.live = { banner: v.banner.slice(0, 90), prompt: v.prompt, pin: v.pin, btns: v.btns };
    const adv = !v.g || v.g.id !== q.id || v.g.o !== o;
    if (adv) { r.live.ok = "done on arrival"; return; }
    if (!v.how) r.issues.push("tracker shows no action line");
    // (engine.ts arrival(): while an activity card is up — the snowball scoreboard on the Arts Quad, a challenge — that
    // card is the guide and the banner is held back by design)
    const cardUp = await S(() => document.body.classList.contains("gt-activity"));
    if (hasTravel && !v.banner && !cardUp) r.issues.push("no arrival banner after Travel");
    if (hasTravel && !v.banner && cardUp) r.live.note = "banner held back: activity card up";
    if (LOCATED.has(k) && r.point && !v.pin && k !== "time") r.issues.push("pin not on screen after Travel");
    const L = v.g.how;
    if ((/door/.test(L) && /Walk into/.test(L)) || /when it says “Enter/.test(L)) { // enter (or an indoor activity's building): the door prompt must show
      const want = (v.g.point?.label ?? "").replace(/ · door$/, "").split(" ")[0];
      if (!/^E?\s*Enter /.test(v.prompt)) {
        // no E prompt from here (steps / a portico push you back): follow the hint literally — walk into the pinned door
        const fac = await S(() => { const g = window.__gt.extras.story.dev.guide(); return g?.target?.fac ?? null; });
        const inn = await p.evaluate(async () => {
          const pl = window.__gt.player, g = window.__gt.extras.story.dev.guide(), pt = g?.point; if (!pt) return null;
          for (let i = 0; i < 60 && !window.__gt.inside(); i++) {
            const v = pl.vel.clone().set(pt.x - pl.pos.x, 0, pt.z - pl.pos.z); if (v.length() > 0.2) pl.auto = v.setLength(3.5);
            await new Promise((r) => setTimeout(r, 250));
          }
          pl.auto = null; return window.__gt.inside()?.fac ?? null;
        });
        await p.waitForFunction(() => !!window.__gt.inside(), null, { timeout: 30000 }).catch(() => {});
        const got = await S(() => window.__gt.inside()?.fac ?? null);
        if (got) r.live.ok = `walked in (no E prompt at the landing; prompt was "${v.prompt}")`; else r.issues.push(`couldn't walk in through the pinned door (prompt: "${v.prompt}", inside ${inn})`);
        void fac;
      }
      else if (want && !v.prompt.includes(want)) r.issues.push(`the door prompt enters another building ("${v.prompt}", want ${want})`);
      else if (/the pin leads to/.test(L)) { // indoor activity: go in, the pin must find the hotspot (or the way to it)
        await S(() => document.querySelector(".gt-prompt")?.click());
        await p.waitForFunction(() => !!window.__gt.inside() && window.__gt.exits().length > 0, null, { timeout: 60000, polling: 500 }).catch(() => {});
        await settle(1500);
        const iv = await S(() => ({ g: window.__gt.extras.story.dev.guide(), hs: window.__gt.hotspots().map((h) => h.id), ex: window.__gt.exits().map((e) => e.label + "→" + e.to), pin: !document.querySelector(".sy-pin")?.hidden }));
        r.live.indoor = { how: iv.g?.how, hotspots: iv.hs, exits: iv.ex, pin: iv.pin };
        if (!iv.g?.point?.indoor) r.issues.push("inside: no indoor pin");
        if (/Find the .* spot in here/.test(iv.g?.how ?? "")) r.issues.push(`inside: hotspot not found (hotspots ${iv.hs.join(",")})`);
        if (iv.g?.point?.indoor) r.live.ok = /further in/.test(iv.g.how) ? "indoor pin → the way to the hotspot" : "indoor pin → hotspot";
      } else r.live.ok = "door prompt";
    } else if (/Walk up to (.+?) \(pinned\)/.test(L)) {
      const who = L.match(/Walk up to (.+?) \(pinned\)/)[1];
      if (!v.prompt.includes(`Talk to ${who}`)) r.issues.push(`no "Talk to ${who}" prompt (prompt: "${v.prompt}")`); else r.live.ok = "talk prompt";
    } else if (/marker \(pinned\)/.test(L)) {
      if (!/Play:/.test(v.prompt)) r.issues.push(`no "Play:" prompt at the marker (prompt: "${v.prompt}")`); else r.live.ok = "play prompt";
    } else if (k === "time") {
      if (v.g.wait && !v.btns.some((t) => /Skip to/.test(t))) r.issues.push("time gate without a Skip button at the spot"); else r.live.ok = v.g.wait ? "skip offered" : "in window";
    } else if (k === "collect") {
      const d = v.g.point ? Math.hypot(v.g.point.x - v.P.x, v.g.point.z - v.P.z) : 99;
      if (!hasTravel && d < 25) r.live.ok = `next find ${d.toFixed(0)} m away (no Travel needed)`;
      else if (d > 4) r.issues.push(`nearest find ${d.toFixed(1)} m away after Travel`); else r.live.ok = "next find in reach";
    } else if (k === "go") r.issues.push("go objective not completed on arrival");
    else r.live.ok = "button: " + v.btns.join("/");
  };
  await clearCards(); await p.waitForTimeout(4000); // warm-up: whatever the static pass left behind settles first
  const only = process.env.GT_QA_ONLY ? process.env.GT_QA_ONLY.split(",") : null;
  for (const q of pathQ) for (let o = 0; o < q.objs.length; o++) {
    if (only && !only.some((x) => (x.endsWith("*") ? q.id.startsWith(x.slice(0, -1)) : x === q.id))) continue; if (Date.now() - t0 > budget) break; await live(q, o); const r = rows.find((x) => x.id === q.id && x.o === o); if (r) seen.add(r.k + "|" + r.point); }
  if (process.env.GT_QA_ALL) for (const q of others) for (let o = 0; o < q.objs.length; o++) {
    if (Date.now() - t0 > budget) break;
    const r = rows.find((x) => x.id === q.id && x.o === o); if (!r || seen.has(r.k + "|" + r.point) || !LOCATED.has(r.k)) continue;
    seen.add(r.k + "|" + r.point); await live(q, o);
  }

  fs.writeFileSync(`${out}/story_guide.json`, JSON.stringify(rows, null, 1));
  // per-quest table
  const byQ = new Map(); for (const r of rows) (byQ.get(r.id) ?? byQ.set(r.id, []).get(r.id)).push(r);
  const lines = [];
  for (const [id, rs] of byQ) {
    const live = rs.filter((r) => r.live).map((r) => r.live.ok ?? "—").join(", ");
    const iss = rs.flatMap((r) => r.issues.map((i) => `o${r.o + 1}: ${i}`));
    lines.push([id, rs.map((r) => r.k).join(" → "), rs.some((r) => r.live) ? live : "static", iss.join("; ") || "OK"]);
  }
  if (md) { console.log("| quest | steps | live check | issues |\n| --- | --- | --- | --- |"); for (const l of lines) console.log(`| ${l.join(" | ")} |`); }
  else for (const l of lines) console.log(l.join("  ·  "));
  const bad = rows.filter((r) => r.issues.length);
  console.log(`\n${rows.length} objectives · live-checked ${rows.filter((r) => r.live).length} · issues ${bad.length} · routes ${routes.length} (${routeIssues.length} issues) · page errors ${errors.length} · ${Math.round((Date.now() - t0) / 1000)} s live`);
  if (errors.length) console.log(errors.slice(0, 5).join("\n"));
  const fail = bad.length || errors.length || routeIssues.length;
  console.log(fail ? "STORY GUIDE: FAIL" : "STORY GUIDE: PASS");
  await b.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

#!/usr/bin/env node
/**
 * Facing bot: every way the game places the player must land with the camera snapped straight behind them, looking
 * at something useful (client/src/player.ts Player.face, main.ts arrive / arrivalHeading / roomHeading):
 *   spawn                 → the objective (≤ 250 m), else McGraw Tower
 *   map travel (UI)       → the chosen building's main door (or an objective right at it)
 *   phone Activities "Go" → the activity's start marker
 *   enter by a door       → into the room (spawn heading / most open way / the objective's indoor pin), not a wall
 *   exit                  → out of the door (or the objective, when roughly ahead)
 *   activity start → end  → the camera back behind you (toward the next objective when close)
 *   story Travel (UI)     → the objective's pin;  story scripted teleport → the objective's pin  (a Story Mode page:
 *                           landing "Yes" → Story; the spot counted as visited, since Travel only goes where you've been)
 * Each check: the angle between the camera's horizontal forward and the direction from the camera to the expected
 * target must be ≤ 30°, and the camera must not be mid-turn (forward ≈ the avatar's facing, a snap not a lerp).
 * Usage: node scripts/qa/facing.cjs [base=http://localhost:4530]
 */
const { chromium } = require("playwright");
const fps = require("./lib/fps.cjs");
const base = (process.argv[2] || "http://localhost:4530").replace(/\/$/, "");
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/facing"; require("fs").mkdirSync(out, { recursive: true });
const LIMIT = 30;

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  let p = await b.newPage({ viewport: { width: 1000, height: 640 } }); // `let`: the Story part runs on a fresh page
  const errors = []; const onErr = (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); }; p.on("pageerror", onErr);
  const results = {}; let shots = 0;
  const ok = (k, v, info = "") => { results[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const S = (f, a) => p.evaluate(f, a);
  const settle = (ms = 700) => p.waitForTimeout(ms);
  /** n more frames drawn: the camera is placed by the game loop, and right after a teleport the frames that stream the
   *  new area in can each take seconds on a software-GL box (a fixed wait could still read the last spot's camera) */
  const frames = (n = 3) => p.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n).catch(() => {});
  /** Camera vs target: degrees off, plus camera-vs-avatar facing (behind the player?) and the time since the cut. */
  const aim = (t) => S((t) => {
    const g = window.__gt, c = g.camera, f = c.getWorldDirection(new c.position.constructor());
    const h = Math.hypot(f.x, f.z) || 1, fx = f.x / h, fz = f.z / h;
    const deg = (ax, az) => { const m = Math.hypot(ax, az) || 1; return Math.acos(Math.max(-1, Math.min(1, (fx * ax + fz * az) / m))) * 180 / Math.PI; };
    const ry = g.player.ry;
    return { off: t ? +deg(t.x - c.position.x, t.z - c.position.z).toFixed(1) : null, behind: +deg(-Math.sin(ry), -Math.cos(ry)).toFixed(1), dist: t ? Math.round(Math.hypot(t.x - g.player.pos.x, t.z - g.player.pos.z)) : null };
  }, t);
  const check = async (name, target, extra = "") => {
    await frames();
    const a = await aim(target);
    // indoors the camera sits over a shoulder, so its forward is off the avatar's by a few degrees
    ok(name, a.off != null && a.off <= LIMIT && a.behind <= LIMIT, `${a.off}° off target ${a.dist} m away, camera ${a.behind}° off the avatar's facing${extra ? `; ${extra}` : ""}`);
    if (shots < 12) await p.screenshot({ path: `${out}/${String(++shots).padStart(2, "0")}_${name.replace(/[^a-z0-9]+/gi, "_").slice(0, 40)}.png` });
    return a;
  };

  // ── free roam ──
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); });
  await p.reload({ timeout: 120000 });
  // the landing card: "Are you at Cornell?" → No = the open world, one tap
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.hasInteriors(), null, { timeout: 240000 }).then(() => true).catch(() => false));
  await settle(2500);
  // close any first-session card / chooser that might be up (free roam)
  await p.click(".sy-opt[data-m=free]", { timeout: 2000 }).catch(() => {});
  await settle(500);

  // 1. spawn
  const spawnT = await S(() => {
    const g = window.__gt, o = g.objective(), P = g.player.pos;
    if (o && !o.indoor && Math.hypot(o.x - P.x, o.z - P.z) < 250) return { x: o.x, z: o.z, why: "objective" };
    const t = g.world.buildings.byFac.get("2010T")?.[0]; return t ? { x: t.cx, z: t.cz, why: "McGraw Tower" } : null;
  });
  await check(`spawn faces ${spawnT?.why}`, spawnT);

  // 2. map travel through the UI: Campus map → a place → Go there
  const dest = await S(() => {
    const g = window.__gt, P = g.player.pos;
    const list = g.host.places().filter((q) => q.enterable && Math.hypot(q.x - P.x, q.z - P.z) > 400);
    const pick = list.find((q) => /barton hall/i.test(q.name)) ?? list.find((q) => /lynah/i.test(q.name)) ?? list[0];
    return pick ? { id: pick.id, name: pick.name } : null;
  });
  let mapUi = false;
  if (dest) {
    await p.click('[data-a="map"]').catch(() => {});
    await p.waitForSelector(".gt-list .gt-row", { timeout: 15000 }).catch(() => {});
    const search = await p.$(".gt-sheet input");
    if (search) { await search.fill(dest.name); await settle(600); }
    const row = await p.waitForSelector(`.gt-row[data-id="${dest.id}"]`, { timeout: 10000 }).catch(() => null);
    if (row) { await row.click(); const go = await p.waitForSelector(`.gt-pick [data-go="${dest.id}"]`, { timeout: 10000 }).catch(() => null); if (go) { await go.click(); mapUi = true; } }
    if (!mapUi) console.log(`  (map UI path unavailable: search ${!!search}, row ${!!row})`);
    if (!mapUi) { await p.keyboard.press("Escape").catch(() => {}); await S((id) => window.__gt.host.goTo(id), dest.id); }
    await settle(1200);
    const t = await S((id) => {
      const g = window.__gt, B = g.world.buildings, b = B.list.find((q) => q.rec.id === id), P = g.player.pos;
      const ds = B.doorsOf(b), d = ds.find((q) => q.main) ?? ds[0] ?? b.entrances.find((q) => q.main) ?? b.entrances[0];
      const o = g.objective();
      if (o && !o.indoor && Math.hypot(o.x - d.x, o.z - d.z) < 40 && Math.hypot(o.x - P.x, o.z - P.z) > 1.5) return { x: o.x, z: o.z, why: "objective at the destination" };
      return { x: d.x, z: d.z, why: "its main door" };
    }, dest.id);
    await check(`map travel${mapUi ? " (UI)" : " (host.goTo)"} to ${dest.name} faces ${t.why}`, t);
  }

  // 3. phone → Activities → a game → Go there: lands off the start marker, facing it
  await S(() => window.__gt.extras.phone.open("Activities"));
  await settle(800);
  // the list rows open a detail page with the "Go there" button: pick a far game that has a world marker
  const pick = await S(() => {
    const P = window.__gt.player.pos, spots = window.__gt.markerSpots();
    const rows = [...document.querySelectorAll('[data-page^="act:"]')].map((e) => e.dataset.page.slice(4));
    const far = rows.map((k) => spots.find((m) => m.key === k)).filter((m) => m && Math.hypot(m.x - P.x, m.z - P.z) > 300);
    return far[0]?.key ?? rows[0] ?? null;
  });
  if (pick) { await p.click(`[data-page="act:${pick}"]`).catch(() => {}); await settle(600); }
  const goBtn = await S(() => {
    const spots = window.__gt.markerSpots(), e = document.querySelector(".pn-btn[data-go]");
    if (!e) return null;
    const [x, z] = e.dataset.go.split(",").map(Number);
    return { i: 0, x, z, marker: spots.some((m) => Math.hypot(m.x - x, m.z - z) < 0.5) };
  });
  if (goBtn) {
    await p.locator(".pn-btn[data-go]").nth(goBtn.i).click();
    await settle(1200);
    await check("phone activity Go faces the activity marker", { x: goBtn.x, z: goBtn.z });
    if (goBtn.marker) {
      // landed inside the marker's 3.4 m prompt radius: "Play: …" shows without a step
      const t = await S(() => window.__gt.markerNear(3.4));
      await p.waitForFunction(() => /Play/i.test(document.querySelector(".gt-prompt")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
      const pr = await S(() => document.querySelector(".gt-prompt")?.textContent ?? "");
      const d = await S((m) => Math.round(Math.hypot(m.x - window.__gt.player.pos.x, m.z - window.__gt.player.pos.z) * 10) / 10, goBtn);
      ok("phone activity Go lands inside the marker's prompt radius (Play prompt up)", !!t && /Play/i.test(pr), `${d} m from the marker, prompt "${pr.trim().slice(0, 40)}"`);
    }
  } else ok("phone activity Go faces the activity marker", false, `no activity Go button (game ${pick})`);
  // (no Esc here: "Go there" already closed the phone, and Esc with nothing open opens Settings)
  await S(() => window.__gt.extras.phone.close());

  // 4. activity start → end (the marker's activity: E prompt → intro card → cancel)
  // walk onto the marker so the game's own "Play" prompt starts it, else start it directly
  await settle(500);
  const promptBtn = await p.$(".gt-prompt");
  const ptxt = promptBtn ? await promptBtn.innerText().catch(() => "") : "";
  if (/Play/i.test(ptxt)) await p.keyboard.press("KeyE"); else await S(() => { void window.__gt.play("prelim"); });
  const opened = await p.waitForFunction(() => window.__gt.runner.busy, null, { timeout: 20000 }).then(() => true).catch(() => false);
  ok(`activity starts (${/Play/i.test(ptxt) ? "marker prompt" : "dev play"})`, opened);
  if (opened) {
    await settle(800);
    await S(() => window.__gt.runner.cancel());
    await p.waitForFunction(() => !window.__gt.runner.busy, null, { timeout: 20000 }).catch(() => {});
    await settle(900);
    const t = await S(() => { const g = window.__gt, o = g.objective(), P = g.player.pos; if (o && !o.indoor && Math.hypot(o.x - P.x, o.z - P.z) < 250 && Math.hypot(o.x - P.x, o.z - P.z) > 0.2) return { x: o.x, z: o.z, why: "next objective" }; return { x: P.x - Math.sin(g.player.ry) * 10, z: P.z - Math.cos(g.player.ry) * 10, why: "ahead of the avatar" }; });
    await check(`activity end: camera behind you facing ${t.why}`, t);
  }

  // 5. enter a building by its door, then 6. exit
  const fac = await S(() => { const B = window.__gt.world.buildings; for (const f of ["3206", "2061", "3009", "2040"]) if (B.byFac.get(f)?.[0]) return f; return null; });
  if (fac) {
    await S((f) => window.__gt.enterDoor(f), fac);
    const inside = await p.waitForFunction(() => !!window.__gt.inside() && !window.__gt.doors().transit, null, { timeout: 90000 }).then(() => true).catch(() => false);
    ok(`entered ${fac} through its door`, inside);
    if (inside) {
      await settle(900);
      const t = await S(() => {
        const g = window.__gt, P = g.player.pos, o = g.objective(), rc = g.roomCam();
        if (o && o.indoor) return { x: o.x, z: o.z, why: "the objective's pin" };
        return { x: P.x - Math.sin(g.player.ry) * 5, z: P.z - Math.cos(g.player.ry) * 5, why: "into the room" };
      });
      const room = await S(() => {
        const g = window.__gt, P = g.player.pos, rc = g.roomCam(), V = P.constructor, ry = g.player.ry, sr = g.inside().spawnRy;
        const free = rc.cast(new V(P.x, P.y + 1.35, P.z), new V(-Math.sin(ry), 0, -Math.cos(ry)), 12);
        const d = Math.atan2(Math.sin(ry - sr), Math.cos(ry - sr)) * 180 / Math.PI;
        return { free: +free.toFixed(1), fromSpawn: Math.round(d) };
      });
      await check(`enter faces ${t.why}`, t, `${room.free} m clear ahead, ${room.fromSpawn}° from the room's spawn heading`);
      ok("enter: not facing a wall (≥ 1.6 m clear ahead)", room.free >= 1.6, `${room.free} m`);
      await S(() => window.__gt.exit());
      await p.waitForFunction(() => !window.__gt.inside() && !window.__gt.doors().transit, null, { timeout: 30000 }).catch(() => {});
      await settle(900);
      const e = await S(() => {
        const g = window.__gt, P = g.player.pos, d = g.world.buildings.doorNear(P.x, P.z, 4), o = g.objective();
        const out = d ? { x: P.x + d.nx * 10, z: P.z + d.nz * 10 } : null;
        if (o && !o.indoor && out) { const ho = Math.atan2(o.x - P.x, o.z - P.z), hd = Math.atan2(d.nx, d.nz), dd = Math.abs(Math.atan2(Math.sin(ho - hd), Math.cos(ho - hd))); if (dd < 1.6 && Math.hypot(o.x - P.x, o.z - P.z) > 3) return { x: o.x, z: o.z, why: "the objective (ahead of the door)" }; }
        return out ? { ...out, why: "out of the door" } : null;
      });
      await check(`exit faces ${e?.why ?? "?"}`, e);
    }
  }

  // ── Story Mode: Travel button + scripted teleport ──
  // Story is chosen on the landing card (the open world hides the story UI): a fresh page, "Are you at Cornell?" Yes → Story
  await p.close();
  p = await b.newPage({ viewport: { width: 1000, height: 640 } }); p.on("pageerror", onErr);
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&tut=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); });
  await p.reload({ timeout: 120000 });
  ok("story loads", await require("./lib/story_entry.cjs")(p));
  await S(() => { window.__qaPop ||= setInterval(() => { document.querySelector(".sy-popwrap [data-a=later]")?.click(); document.querySelector(".sy-popwrap [data-a=ok]")?.click(); }, 400); });
  const story = await S(async () => {
    const g = window.__gt, st = g.extras.story;
    // straight to a known outdoor walk (Convocation at Schoellkopf), else the first chapter-one one found
    const all = st.dev.quests().filter((q) => !q.side && q.ch === 0), qs = [...all.filter((q) => q.id === "y1f_convo"), ...all];
    for (const q of qs) for (let o = 0; o < 4; o++) {
      if (!st.dev.jump(q.id, o)) break;
      const gd = st.dev.guide();
      // Travel only goes where you've been (story/reach.ts): count this spot as visited, as a walk there would
      if (gd && gd.point && !gd.point.indoor && gd.approach && (gd.k === "go" || gd.k === "talk" || gd.k === "enter" || gd.k === "play")) { st.dev.markReached(); return { id: q.id, o, k: gd.k, point: gd.point }; }
    }
    return null;
  });
  if (!story) ok("story: an outdoor objective to travel to", false);
  else {
    // stand far away so the tracker offers Travel, then press it
    await S(() => window.__gt.tp(0, 0)); await settle(1500);
    // a card a jump may have opened (e.g. the dorm picker): take the default
    for (let i = 0; i < 3 && (await S(() => window.__gt.extras.story.dev.current()?.overlays ?? 0)); i++) { await p.click(".sy-card button, .sy-card [data-a]", { timeout: 2000 }).catch(() => {}); await settle(1500); }
    const tb = await p.waitForSelector('.sy-tracker [data-b="travel"]', { timeout: 15000 }).catch(() => null);
    if (tb) await tb.click().catch(() => {});
    const why = tb ? "" : await S(() => { const st = window.__gt.extras.story; return `busy=${st.busy} cur=${JSON.stringify(st.dev.current())} lock=${st.lockReason("travel")} tut=${st.tutorial} tracker=${(document.querySelector(".sy-tracker")?.outerHTML ?? "none").slice(0, 300)}`; });
    if (!tb) await p.screenshot({ path: `${out}/story_no_travel.png` });
    ok(`story tracker offers Travel (${story.id} · ${story.k})`, !!tb, why);
    await settle(1500);
    const pt = await S(() => { const g = window.__gt.extras.story.dev.guide(); return g?.point ? { x: g.point.x, z: g.point.z } : null; });
    await check(`story Travel faces the objective (${story.id})`, pt);
    // a scripted story teleport (StoryHost.teleport, e.g. move-in / moving day) near the objective faces it too
    const near = await S((q) => ({ x: q.x + 40, z: q.z + 25 }), pt ?? story.point);
    console.log(`  · ${await fps(p)} fps`);
    const st0 = () => S(() => { const g = window.__gt, P = g.player.pos, c = g.camera.position; return JSON.stringify({ P: [+P.x.toFixed(2), +P.z.toFixed(2)], ry: +g.player.ry.toFixed(2), cam: [+c.x.toFixed(1), +c.z.toFixed(1)], busy: g.extras.story.busy, cur: g.extras.story.dev.current()?.id }); });
    await S((q) => window.__gt.extras.story.dev.tp(q.x, q.z), near);
    console.log(`  · right after the scripted teleport to ${JSON.stringify(near)}: ${await st0()}`);
    await settle(1200);
    console.log(`  · 1.2 s later: ${await st0()}`);
    const pt2 = await S(() => { const g = window.__gt.extras.story.dev.guide(); return g?.point ? { x: g.point.x, z: g.point.z } : null; });
    await check("story scripted teleport faces the objective", pt2);
  }

  ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  const failed = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(failed.length ? `FAILED: ${failed.join("; ")}` : "ALL PASS");
  await b.close();
  process.exit(failed.length ? 1 : 0);
})();

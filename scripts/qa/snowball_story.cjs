#!/usr/bin/env node
// Story Mode snowball fight (events/snowball.ts sparring) + activity cards vs the minimap.
// A save sitting at the "Join a snowball fight" side quest (y2f_s_snow) — like a player stuck there before the fix —
// walks onto the snowy Arts Quad: Dev and Omar show up and throw, three hits on them complete the step (the story
// advances), with no other player on the quad. Also: the throw key is Z (its own key; F still cycles the camera), and
// the snowball card never overlaps the minimap (nor the Story tracker card) at desktop and phone sizes (and the same for the challenge cards),
// and on phones no screen-projected world label (objective pin, waypoint pin, challenge marker) draws over the card while
// the camera turns all the way round. The aim assist needs line of sight: a partner straight behind a building on the quad's
// edge gets no assist, no hit, your ball stops at the wall and they don't lob back through it. Phones: the scoreboard's
// header fits (no ellipsis, compact too), and toasts keep off your avatar mid-fight.
// Usage: node scripts/qa/snowball_story.cjs [baseUrl=http://localhost:4885]   (a frozen QA build; a game server on
// :2567 is optional — with it the throws go through the server, without it they fly locally)
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:4885";
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/snowball_story"; require("fs").mkdirSync(out, { recursive: true });
const results = {}; const ok = (k, v) => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k); };
const QUAD = { x: -40, z: -265 };
const overlap = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function boot(b, size, touch) {
  const ctx = await b.newContext({ viewport: size, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.setDefaultTimeout(120000);
  p.on("pageerror", (e) => { console.log("[pageerror]", e.message.slice(0, 200)); results.__errors = (results.__errors || 0) + 1; });
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|WebSocket|ERR_CONNECTION|net::|supabase/i.test(m.text())) console.log("[console.error]", m.text().slice(0, 200)); });
  await p.goto(base + "/?hour=13&wx=snow&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#yes", { timeout: 90000 }); await p.click("button#yes"); await p.click("button#story");
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 });
  const creator = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 60000 }).catch(() => null);
  if (creator) await p.evaluate(() => document.querySelector(".gt-creator [data-a=done]")?.click());
  await p.waitForSelector(".sy-intro", { timeout: 60000 }).catch(() => null);
  await p.evaluate(() => document.querySelector(".sy-intro [data-a=go]")?.click());
  // past the move-in cinematic, then skip the orientation (story_tutorial.cjs plays it)
  await p.waitForSelector(".sy-cine-skip", { timeout: 30000 }).then((e) => e.click()).catch(() => {});
  for (let i = 0; i < 60; i++) {
    const t = await p.evaluate(() => { const d = window.__gt.extras.story.dev; document.querySelector(".sy-cine-skip")?.click(); if (d.tut().stage === "orient") d.skipTut(); return d.tut().stage; });
    if (t !== "orient" && !(await p.$(".sy-cine"))) break;
    await p.waitForTimeout(1000);
  }
  // a long choice's text while another quest is tracked asks "Decide now" / "Later": Later (its card would sit open)
  await p.evaluate(() => { window.__qaPop ||= setInterval(() => { const ok = document.querySelector(".sy-popwrap [data-a=ok]"); (/Decide now/.test(ok?.textContent ?? "") ? document.querySelector(".sy-popwrap [data-a=later]") : ok)?.click(); document.querySelector(".sy-scrim [data-a=rand]")?.click(); document.querySelector(".sy-scrim .sy-card .sy-btn.go")?.click(); document.querySelector(".sy-chapter [data-a=go]")?.click(); }, 400); });
  // the first-year hall pick that follows the skipped orientation (random), and its move-in sweep
  for (let i = 0; i < 40; i++) {
    const busy = await p.evaluate(() => { document.querySelector(".sy-cine-skip")?.click(); return !!document.querySelector(".sy-scrim, .sy-cine"); });
    if (!busy && i > 2) break;
    await p.waitForTimeout(1000);
  }
  return { ctx, p };
}

/** The snowball step as a stuck player's save has it: the side quest open (and tracked), nothing else needed. */
async function atSnowStep(p) {
  const j = await p.evaluate(() => window.__gt.extras.story.dev.jump("y2f_s_snow", 0));
  // jumping a year ahead leaves that year's Moving Day open (y2f_move): it asks where you live (random hall here) and
  // plays its moving-day card, which walks you to the new hall. Let it finish before the fight (a real save is past it).
  for (let i = 0, quiet = 0; i < 90 && quiet < 3; i++) {
    const busy = await p.evaluate(() => {
      const sc = document.querySelector(".sy-scrim");
      (sc?.querySelector("[data-a=rand]") ?? (/Decide now/.test(sc?.querySelector(".sy-btn.go")?.textContent ?? "") ? sc?.querySelector("[data-a=later]") : sc?.querySelector(".sy-btn.go")))?.click(); // "Decide now" pop-up: Later
      document.querySelector(".sy-cine-skip")?.click();
      const moved = !!window.__gt.extras.story.dev.state().done?.y2f_move;
      return !moved || !!document.querySelector(".sy-scrim, .sy-cine");
    });
    quiet = busy ? 0 : quiet + 1;
    await p.waitForTimeout(700);
  }
  // the hall pick may have walked us into the new room: back outside first
  for (let i = 0; i < 30 && (await p.evaluate(() => !!window.__gt.inside())); i++) { await p.evaluate(() => window.__gt.exit()); await p.waitForTimeout(1500); }
  await p.evaluate((q) => window.__gt.tp(q.x + 110, q.z), QUAD); // just off the quad first
  await p.waitForTimeout(1500);
  return j;
}

const rects = (p) => p.evaluate(() => {
  const r = (el) => { if (!el) return null; const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || el.closest("[hidden]")) return null; const b = el.getBoundingClientRect(); return b.width && b.height ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom } : null; };
  const mm = document.querySelector(".gt-mm"), off = mm?.classList.contains("is-off");
  return { mm: off ? null : r(mm?.querySelector(".gt-mm-card")) ?? r(mm?.querySelector(".gt-mm-show")), mmGuide: off ? null : r(mm?.querySelector(".gt-mm-guide")),
    card: r(document.querySelector(".gt-snow")), tracker: r(document.querySelector(".sy-tracker")), w: innerWidth, h: innerHeight,
    ctrls: [...document.querySelectorAll(".gt-cam-btn, .jump-btn, .boost-btn, .gt-snow-btn")].map(r).filter(Boolean) };
});
/** The card shows, inside the screen, over none of: minimap (+ its guide line), Story tracker, camera chip, touch buttons. */
/** The first seconds on the quad: the arrival banner, control-hint chips and toasts sit over none of the snowball card,
 * the minimap or the touch controls (and toasts not over the tracker either), and the banner doesn't repeat the
 * tracker's guide text. Samples every 250 ms for ~3.2 s from the moment you arrive; a screenshot at ~1 s. */
async function clutter(p, shot) {
  const bad = []; let prevMm = true, shotDone = false, saw = { banner: 0, chips: 0, toast: 0 }, repeat = "";
  const t0 = Date.now();
  while (Date.now() - t0 < 3200) {
    const r = await p.evaluate(() => {
      const r = (el) => { if (!el) return null; const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity < 0.05 || el.closest("[hidden]")) return null; const b = el.getBoundingClientRect(); return b.width && b.height ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom } : null; };
      const mm = document.querySelector(".gt-mm"), off = mm?.classList.contains("is-off");
      const tk = document.querySelector(".sy-tracker");
      return { mm: off ? null : r(mm?.querySelector(".gt-mm-card")) ?? r(mm?.querySelector(".gt-mm-show")), card: r(document.querySelector(".gt-snow")), tracker: r(tk),
        how: r(tk) ? tk.querySelector(".sy-tk-how")?.textContent ?? "" : "",
        ctrls: [...document.querySelectorAll(".gt-cam-btn, .jump-btn, .boost-btn, .gt-snow-btn, .joy")].map(r).filter(Boolean),
        banner: r(document.querySelector(".sy-arrive")), bannerText: document.querySelector(".sy-arrive:not([hidden])")?.textContent ?? "",
        chips: [...document.querySelectorAll(".ob-keys .ob-key")].map(r).filter(Boolean),
        toasts: [...document.querySelectorAll(".gt-toast.is-in")].map(r).filter(Boolean) };
    });
    const items = [...(r.banner ? [["banner", r.banner]] : []), ...r.chips.map((c) => ["chip", c]), ...r.toasts.map((t) => ["toast", t])];
    if (r.banner) saw.banner++; if (r.chips.length) saw.chips++; if (r.toasts.length) saw.toast++;
    for (const [k, a] of items) {
      const hit = [["card", r.card], ["minimap", r.mm], ...r.ctrls.map((c) => ["control", c]), ...(k !== "chip" ? [["tracker", r.tracker]] : [])].find(([, b]) => overlap(a, b));
      const R = (q) => [q.left, q.top, q.right, q.bottom].map(Math.round).join(",");
      if (hit) bad.push(`${k} [${R(a)}] over ${hit[0]} [${R(hit[1])}] at ${Date.now() - t0}ms${hit[0] === "minimap" && !prevMm ? " (minimap just came back)" : ""}`);
    }
    prevMm = !!r.mm;
    if (r.bannerText && r.how && r.bannerText.includes(r.how.trim())) repeat = r.how.trim();
    if (!shotDone && Date.now() - t0 > 1000) { shotDone = true; await p.screenshot({ path: shot }); }
    await p.waitForTimeout(250);
  }
  return { bad: [...new Set(bad)], saw, repeat };
}
/**
 * Stand on the quad facing a building with a sparring partner straight behind it, and throw (aimed a little off the
 * partner, so an aim assist that ignored the wall would turn the throw onto them). Samples in the page, every frame, how
 * far along the line your balls get and whether a partner's ball reaches your side, until the throw is resolved.
 */
async function wallCase(p) {
  // the quad's buildings stand round its edge (McGraw, White, Lincoln, ...): you on the lawn, the partner just past
  // one of them, the straight line between you through it — with the wall a few metres in front of you, and the
  // throw's own line (a little off the partner) through it too
  const setup = await p.evaluate((OFF) => {
    const g = window.__gt, B = g.world.buildings, Z = { x0: -100, x1: 30, z0: -422, z1: -126 };
    const solid = B.list.filter((b) => b.solid && b.rec.ring?.length > 2 && b.rec.top - b.rec.base > 5 && b.cx > Z.x0 - 80 && b.cx < Z.x1 + 80 && b.cz > Z.z0 - 80 && b.cz < Z.z1 + 80);
    const pip = (x, z, r) => { let o = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) o = !o; } return o; };
    const inside = (x, z) => B.list.some((b) => b.rec.ring?.length > 2 && Math.hypot(b.cx - x, b.cz - z) < b.radius + 2 && pip(x, z, b.rec.ring));
    let best = null;
    for (let x = Z.x0 + 2; x <= Z.x1 - 2; x += 3) for (let z = Z.z0 + 2; z <= Z.z1 - 2; z += 3) {
      if (!solid.some((b) => Math.hypot(b.cx - x, b.cz - z) - b.radius < 12) || inside(x, z)) continue;
      const fm = g.world.floorAt(x, z, 999), y = fm + 1.2;
      for (let k = 0; k < 48; k++) {
        const th = (k / 48) * Math.PI * 2, dx = Math.cos(th), dz = Math.sin(th);
        for (let d = 10; d <= 20; d += 2) {
          const pal = { x: x + dx * d, z: z + dz * d };
          const tA = B.segmentHit(x, z, pal.x, pal.z, y);
          if (tA >= 1 || tA * d < 3 || tA * d > 8) continue;
          const tB = B.segmentHit(pal.x, pal.z, x, z, y), near = tA * d, far = tB * d, chord = d - near - far;
          if (far < 2.5 || chord < 3 || inside(pal.x, pal.z) || Math.abs(g.world.floorAt(pal.x, pal.z, 999) - fm) > 2) continue;
          // the throw's line (yaw OFF off the partner) hits the wall too, well before the partner's side
          const yaw = Math.atan2(-dx, -dz) + OFF, tx = -Math.sin(yaw), tz = -Math.cos(yaw);
          const tT = B.segmentHit(x, z, x + tx * 25, z + tz * 25, y);
          if (tT * 25 < 2.5 || tT * 25 > 9) continue;
          const score = Math.min(near - 3, far, chord) + (d <= 16 ? 1 : 0);
          if (!best || score > best.score) {
            const b = solid.find((q) => q.rec.top >= y && Math.hypot(q.cx - (x + dx * (near + chord / 2)), q.cz - (z + dz * (near + chord / 2))) < q.radius + 1);
            best = { name: b?.rec.name ?? "a building", me: { x, z }, pal, dx, dz, d, dA: near, tx, tz, dT: tT * 25, yaw, score };
          }
        }
      }
    }
    return best;
  }, 0.08);
  if (!setup) return { setup };
  await p.evaluate((S) => window.__gt.tp(S.me.x, S.me.z), setup);
  // stand both partners behind the wall, side by side on the spot, still (no sway)
  const placed = await p.waitForFunction((S) => {
    const sb = window.__gt.extras.snowball, P = window.__gt.player.pos;
    if (!sb.pals?.length || Math.hypot(P.x - S.me.x, P.z - S.me.z) > 0.6) { window.__gt.tp(S.me.x, S.me.z); return false; }
    sb.pals.forEach((q, i) => { q.hx = q.x = S.pal.x + (i ? -S.dz * 0.4 : 0); q.hz = q.z = S.pal.z + (i ? S.dx * 0.4 : 0); q.lx = q.lz = 0; q.outT = 0; });
    const s = sb.qa();
    return s.spar && !s.done && s.pals.every((q) => Math.hypot(q.x - S.pal.x, q.z - S.pal.z) < 1.5) && !s.ballsAt.some((b) => b.k !== "npc") ? JSON.stringify({ landed: s.landed, thrown: s.thrown }) : false;
  }, setup, { timeout: 30000, polling: 200 }).then((h) => h.jsonValue()).then(JSON.parse).catch(() => null);
  if (!placed) { console.log("   diag (partners not placed):", await fightDiag(p)); return { setup, landed0: null, res: null }; }
  // per-frame sampler: furthest a ball of yours gets along the line; a partner's ball on your side of the wall
  await p.evaluate((S) => {
    const s0 = window.__gt.extras.snowball.qa();
    const st = (window.__qaWall = { far: 0, samples: 0, stop: false, npc0: s0.thrown.npc, lastN: s0.thrown.npc, blind: 0, near: Infinity, prev: s0.pals.map((q) => q.next), chances: s0.pals.map(() => 0) });
    const tick = () => {
      if (st.stop) return;
      const s = window.__gt.extras.snowball.qa();
      // a partner's throw timer came round (reset upward): it had its chance to throw at you
      s.pals.forEach((q, i) => { if (q.next > st.prev[i] + 0.5) st.chances[i]++; st.prev[i] = q.next; });
      // a partner threw this frame: could any partner actually see you? (a glimpse round the corner is a fair throw)
      if (s.thrown.npc > st.lastN) { st.lastN = s.thrown.npc; const sb = window.__gt.extras.snowball, P = window.__gt.player.pos; if (!sb.pals.some((q) => sb.clearShot(q.av.root.position, P))) st.blind++; }
      for (const b of s.ballsAt) {
        const al = (b.x - S.me.x) * S.tx + (b.z - S.me.z) * S.tz; // along the line from you toward the partner
        if (b.k !== "npc") { st.far = Math.max(st.far, al); st.samples++; } else st.near = Math.min(st.near, al); // a partner's ball: how close to you it got
      }
      requestAnimationFrame(tick);
    };
    tick();
  }, setup);
  // face the partner, a little off (0.08 rad): an assist that ignored the wall would turn the throw onto them
  await p.evaluate((S) => { window.__gt.player.ry = S.yaw; if (window.__gt.player.input) window.__gt.player.input.yaw = S.yaw; }, setup);
  await p.keyboard.down("KeyZ"); await p.waitForTimeout(1500); await p.keyboard.up("KeyZ");
  // resolved: the throw was made, none of your balls is still in flight, and each partner's throw timer has come
  // round at least once (each had a chance to lob one back over the wall) — read in the same poll
  const res = await p.waitForFunction((n0) => {
    const s = window.__gt.extras.snowball.qa(), st = window.__qaWall;
    if (s.thrown.mine + s.thrown.net <= n0 || s.ballsAt.some((b) => b.k !== "npc") || st.chances.some((c) => c < 1)) return false;
    st.stop = true;
    return JSON.stringify({ landed: s.landed, lastAim: s.lastAim, thrown: s.thrown, far: st.far, npcThrown: s.thrown.npc - st.npc0, blind: st.blind, near: st.near, chances: st.chances, samples: st.samples });
  }, placed.thrown.mine + placed.thrown.net, { timeout: 90000, polling: 100 }).then((h) => h.jsonValue()).then(JSON.parse).catch(() => null);
  if (!res) console.log("   diag (throw not resolved):", await fightDiag(p), JSON.stringify(await p.evaluate(() => window.__qaWall)));
  return { setup, landed0: placed.landed, res };
}
const clearAll = (r) => !!r.card && !overlap(r.card, r.mm) && !overlap(r.card, r.mmGuide) && !overlap(r.card, r.tracker) && !r.ctrls.some((c) => overlap(r.card, c)) && r.card.bottom <= r.h && r.card.left >= 0;
/** What the fight and the story are doing (printed when a check that needs the fight can't get it). */
const fightDiag = (p) => p.evaluate(() => {
  const g = window.__gt, q = g.extras.snowball.qa(), d = g.extras.story.dev;
  return JSON.stringify({ active: q.active, zone: q.zone, spar: q.spar, done: q.done, landed: q.landed, pals: q.pals.length, card: !!q.card, frozen: q.frozen, me: q.me,
    step: d.current()?.id, wants: g.extras.story.wantsEvent?.("snowball"), inside: !!g.inside(), scrim: !!document.querySelector(".sy-scrim"), cine: !!document.querySelector(".sy-cine"),
    pop: document.querySelector(".sy-popwrap")?.textContent?.slice(0, 80) ?? null, toasts: [...document.querySelectorAll(".gt-toast")].map((e) => e.textContent.slice(0, 60)) });
});
/** Wait (≤ 60 s) until the fight is on with its card showing and no story card / cinematic over it — all read in one
 * poll; returns "up", or the diag of the last poll. (A story text arriving mid-fight hides the card while it's up.) */
async function fightUp(p) {
  const h = await p.waitForFunction(() => {
    const q = window.__gt.extras.snowball.qa(), c = document.querySelector(".gt-snow");
    return q.active && q.spar && !q.done && q.pals.length === 2 && !!c && !c.hidden && !window.__gt.player.frozen && !document.querySelector(".sy-scrim, .sy-cine, .sy-popwrap");
  }, null, { timeout: 60000, polling: 250 }).catch(() => null);
  return h ? "up" : "not up: " + (await fightDiag(p));
}
/** The card's layout settles (ui/clear.ts re-places it four times a second, after a resize too): poll ≤ 6 s for a
 * snapshot where it's clear; returns the last snapshot either way (the check reads that one). */
async function settledRects(p) {
  let r = null;
  for (const t0 = Date.now(); Date.now() - t0 < 6000;) { r = await rects(p); if (clearAll(r)) return r; await p.waitForTimeout(250); }
  console.log("   diag (card never clear):", await fightDiag(p));
  return r;
}

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

  // ── keymap: one key, one meaning ──
  {
    const { ctx, p } = await boot(b, { width: 1100, height: 700 });
    const km = await p.evaluate(() => { const k = window.__gt.settings?.keymap; return k ? { dup: k.duplicates(), throw: k.binds("throw"), view: k.binds("view") } : null; });
    ok(`keymap reachable (${!!km})`, !!km);
    ok(`no key bound to two actions (dups: ${JSON.stringify(km?.dup)})`, km && km.dup.length === 0);
    ok(`snowball throw has its own key (throw ${km?.throw}, view ${km?.view})`, km && !km.throw.some((k) => km.view.includes(k)));

    // ── the snowball step (desktop) ──
    ok("jump to the snowball step (y2f_s_snow)", await atSnowStep(p));
    const g0 = await p.evaluate(() => window.__gt.extras.story.dev.guide());
    console.log("   guide:", g0?.how, "|", g0?.wait ?? "");
    await p.evaluate((q) => window.__gt.tp(q.x, q.z), QUAD);
    // read the state in the same poll that saw the fight start (a second read could land mid-restart on a fast runner)
    const h1 = await p.waitForFunction(() => { const s = window.__gt.extras.snowball.qa(); return s.active && s.spar && s.pals.length === 2 && s.card ? JSON.stringify({ pals: s.pals, card: s.card }) : false; }, null, { timeout: 30000, polling: 250 }).catch(() => null);
    const on = !!h1, s1 = on ? JSON.parse(await h1.jsonValue()) : await p.evaluate(() => window.__gt.extras.snowball.qa());
    if (!on) console.log("   diag:", JSON.stringify(await p.evaluate(() => ({ qa: window.__gt.extras.snowball.qa(), inside: window.__gt.inside(), pos: window.__gt.player.pos, cur: window.__gt.extras.story.dev.current()?.id, tut: window.__gt.extras.story.dev.tut().stage, locks: window.__gt.extras.story.dev.tut().locks, active: window.__gt.extras.story.active, snow: window.__gt.world.look.snow, scrim: !!document.querySelector(".sy-scrim"), cine: !!document.querySelector(".sy-cine") }))));
    ok(`the fight starts on the quad with sparring partners (${JSON.stringify(s1.pals.map((x) => x.id))}), card up`, on && !!s1.card);
    ok(`the card says which key throws (${JSON.stringify(s1.card?.split("\n").slice(-1)[0])})`, /Hold Z to throw|Hold\s*Z/.test(s1.card ?? ""));
    // they throw back
    const thrown = await p.waitForFunction(() => window.__gt.extras.snowball.qa().balls > 0 || window.__gt.extras.snowball.qa().npcHits > 0, null, { timeout: 90000, polling: 100 }).then(() => true).catch(() => false);
    if (!thrown || process.env.GT_QA_DIAG) console.log("   diag:", JSON.stringify(await p.evaluate(() => window.__gt.extras.snowball.qa())));
    ok("the partners throw at you", thrown);
    if (process.env.GT_QA_DIAG) for (let i = 0; i < 25; i++) { console.log("   balls", JSON.stringify((await p.evaluate(() => window.__gt.extras.snowball.qa())).ballsAt)); await p.waitForTimeout(400); }
    let r = await rects(p);
    ok(`desktop ${r.w}×${r.h}: card ${JSON.stringify(r.card)} clear of minimap ${JSON.stringify(r.mm)}, tracker and controls`, clearAll(r));
    await p.screenshot({ path: `${out}/desktop_1100.png` });
    // F still cycles the camera (and throws nothing)
    const rig0 = await p.evaluate(() => window.__gt.rigs?.rig ?? null);
    const before = await p.evaluate(() => window.__gt.extras.snowball.qa().balls);
    // (F is ignored while the story holds the player — a card or text pop-up landing mid-fight: wait that out first)
    const held = () => p.evaluate(() => ({ frozen: window.__gt.player.frozen, runner: !!window.__gt.runner.active, cine: document.body.classList.contains("sy-cine-on") }));
    await p.waitForFunction(() => !window.__gt.player.frozen && !window.__gt.runner.active && !document.body.classList.contains("sy-cine-on"), null, { timeout: 20000, polling: 100 }).catch(() => {});
    const h0 = await held();
    await p.keyboard.press("KeyF");
    await p.waitForFunction((r0) => (window.__gt.rigs?.rig ?? null) !== r0, rig0, { timeout: 5000, polling: 100 }).catch(() => {});
    await p.waitForTimeout(300);
    const rig1 = await p.evaluate(() => window.__gt.rigs?.rig ?? null);
    if (rig0 === rig1) console.log(`   F diag: held at the press ${JSON.stringify(h0)}, now ${JSON.stringify(await held())}, keys blocked ${await p.evaluate(() => !!window.__gt.runner.busy)}`);
    ok(`F cycles the camera view (${rig0} → ${rig1}), not a throw`, rig0 !== rig1);
    await p.keyboard.press("KeyF"); await p.keyboard.press("KeyF"); await p.waitForTimeout(300);
    void before;
    // throw with Z at the partners (aim: face the nearest one) until three land
    let landed = 0;
    for (let i = 0; i < 40 && landed < 3; i++) {
      await p.evaluate(() => {
        const s = window.__gt.extras.snowball.qa(), P = window.__gt.player.pos;
        const t = s.pals.filter((x) => !x.out).sort((a, c) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(c.x - P.x, c.z - P.z))[0];
        if (!t) return;
        const yaw = Math.atan2(-(t.x - P.x), -(t.z - P.z)); window.__gt.player.ry = yaw; if (window.__gt.player.input) window.__gt.player.input.yaw = yaw;
      });
      await p.keyboard.down("KeyZ"); await p.waitForTimeout(1500); await p.keyboard.up("KeyZ"); // a full charge (the game clock runs slow headless)
      if (process.env.GT_QA_DIAG && i < 3) for (let k = 0; k < 6; k++) { await p.waitForTimeout(250); console.log("   mine", JSON.stringify(await p.evaluate(() => { const q = window.__gt.extras.snowball.qa(); return { b: q.ballsAt.filter((x) => x.k !== "npc"), me: q.me, pals: q.pals.map((x) => [x.x.toFixed(1), x.y.toFixed(2), x.z.toFixed(1)]), ry: window.__gt.player.ry, iy: window.__gt.player.input?.yaw }; }))); }
      await p.waitForTimeout(1600);
      const q = await p.evaluate(() => window.__gt.extras.snowball.qa()); landed = q.landed;
      if (process.env.GT_QA_DIAG) console.log("   throw", i, JSON.stringify({ landed: q.landed, thrown: q.thrown, balls: q.balls, me: q.me, pals: q.pals }));
    }
    const s2 = await p.evaluate(() => window.__gt.extras.snowball.qa());
    ok(`Z throws and three hits land on the partners (landed ${s2.landed})`, s2.landed >= 3 && s2.done);
    const done = await p.waitForFunction(() => !!window.__gt.extras.story.dev.state().done["y2f_s_snow"], null, { timeout: 15000, polling: 250 }).then(() => true).catch(() => false);
    ok("the story step completes (y2f_s_snow done)", done);
    await p.screenshot({ path: `${out}/desktop_done.png` });
    // …and the step that wants a fight comes round again in the same task the partners left in, before the game's next
    // frame (as on a fast runner, or when the story jumps straight on): it must still get a fresh fight below
    const gone = await p.waitForFunction(() => { if (window.__gt.extras.snowball.qa().pals.length) return false; window.__gt.extras.story.dev.jump("y2f_s_snow", 0); return true; }, null, { timeout: 90000, polling: 250 }).then(() => true).catch(() => false);
    ok("the partners leave after the truce", gone);

    // narrower desktop window (~700 px), the owner's case
    await p.evaluate(() => window.__gt.extras.story.dev.jump("y2f_s_snow", 0));
    await p.evaluate((q) => window.__gt.tp(q.x + 110, q.z), QUAD); await p.waitForTimeout(800);
    await p.setViewportSize({ width: 690, height: 700 });
    await p.waitForTimeout(600);
    await p.evaluate((q) => window.__gt.tp(q.x, q.z), QUAD);
    {
      const c = await clutter(p, `${out}/arrive_690x700.png`);
      ok(`desktop 690×700 arrival: banner / hint chips / toasts clear of the card, minimap and controls (${c.bad.join("; ") || "none"}; seen ${JSON.stringify(c.saw)})`, !c.bad.length);
      ok(`desktop 690×700 arrival: the banner doesn't repeat the tracker's guide (${JSON.stringify(c.repeat)})`, !c.repeat);
    }
    // the second fight (a fresh one for the step jumped to again) is on and its card is up — no story card over it
    { const up = await fightUp(p); ok(`desktop 690×700: a fresh fight starts for the step again (${up})`, up === "up"); }
    r = await settledRects(p);
    ok(`desktop ${r.w}×${r.h}: card ${JSON.stringify(r.card)} clear of minimap ${JSON.stringify(r.mm)}, tracker and controls`, clearAll(r));
    await p.screenshot({ path: `${out}/desktop_690.png` });
    for (const sz of [{ width: 800, height: 450 }, { width: 1440, height: 900 }]) {
      await p.setViewportSize(sz);
      r = await settledRects(p);
      ok(`desktop ${r.w}×${r.h}: card ${JSON.stringify(r.card)} clear of minimap ${JSON.stringify(r.mm)}`, clearAll(r));
    }
    // ── aim assist needs line of sight: a sparring partner straight behind a building (events/snowball.ts clearShot) ──
    {
      const w = await wallCase(p);
      ok(`a building on the quad with you on one side and a partner right behind it (${w.setup ? `${w.setup.name}: wall ${w.setup.dA.toFixed(1)} m ahead, partner at ${w.setup.d.toFixed(1)} m` : "none found"})`, !!w.setup);
      if (w.setup) {
        ok(`the throw happened (${JSON.stringify(w.res?.thrown)})`, !!w.res);
        ok(`the aim assist doesn't turn toward the partner behind the wall (assist: ${JSON.stringify(w.res?.lastAim)})`, !!w.res && w.res.lastAim !== "pal");
        ok(`no hit counts through the wall (landed ${w.landed0} → ${w.res?.landed})`, !!w.res && w.res.landed === w.landed0);
        ok(`your ball stops at the wall (furthest ${w.res?.far.toFixed(1)} m along the throw; wall at ${w.setup.dT.toFixed(1)} m; ${w.res?.samples} samples)`, !!w.res && w.res.far <= w.setup.dT + 0.6);
        // a partner may throw if it gets a glimpse round the corner; what matters is that no ball comes through the wall at you
        ok(`the partners don't lob through the wall at you either (${w.res ? `${w.res.npcThrown} thrown in ${w.res.chances.join(" + ")} turns, ${w.res.blind} with no line of sight; wall at ${w.setup.dT.toFixed(1)} m` : "?"})`, !!w.res && w.res.blind === 0);
      }
    }
    await ctx.close();
  }

  // ── phone ──
  if (!process.env.GT_QA_QUICK) for (const sz of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const { ctx, p } = await boot(b, sz, true);
    ok(`phone ${sz.width}×${sz.height}: jump to the snowball step`, await atSnowStep(p));
    await p.evaluate((q) => window.__gt.tp(q.x, q.z), QUAD);
    {
      const c = await clutter(p, `${out}/arrive_${sz.width}x${sz.height}.png`);
      ok(`phone ${sz.width}×${sz.height} arrival: banner / hint chips / toasts clear of the card, minimap, tracker and controls (${c.bad.join("; ") || "none"}; seen ${JSON.stringify(c.saw)})`, !c.bad.length);
      ok(`phone ${sz.width}×${sz.height} arrival: the banner doesn't repeat the tracker's guide (${JSON.stringify(c.repeat)})`, !c.repeat);
    }
    const on = await p.waitForFunction(() => window.__gt.extras.snowball.qa().spar, null, { timeout: 30000, polling: 250 }).then(() => true).catch(() => false);
    // the jumped year's moving-day pop-up can still be up on a fast runner (it freezes you and hides the card): wait it out
    await p.waitForFunction(() => !window.__gt.player.frozen && !document.querySelector(".sy-scrim, .sy-cine, .sy-popwrap") && !!document.querySelector(".gt-snow:not([hidden])"), null, { timeout: 60000, polling: 250 }).catch(() => {});
    await p.waitForTimeout(2000);
    // a story text arriving mid-fight hides the card + Throw button while it's up (by design): measure once both are back
    const back = await p.waitForFunction(() => { const c = document.querySelector(".gt-snow"), e = document.querySelector(".gt-snow-btn"); return !!c && !c.hidden && !!e && !e.hidden && !document.querySelector(".sy-scrim, .sy-cine, .sy-popwrap"); }, null, { timeout: 45000, polling: 250 }).then(() => true).catch(() => false);
    if (!back) console.log("   diag:", JSON.stringify(await p.evaluate(() => ({ qa: (({ active, spar, card }) => ({ active, spar, card }))(window.__gt.extras.snowball.qa()), frozen: window.__gt.player.frozen, pop: document.querySelector(".sy-popwrap")?.textContent?.slice(0, 120), scrim: !!document.querySelector(".sy-scrim"), cine: !!document.querySelector(".sy-cine"), btn: document.querySelector(".gt-snow-btn")?.hidden }))));
    const r = await rects(p);
    const btn = await p.evaluate(() => { const e = document.querySelector(".gt-snow-btn"); return e && !e.hidden; });
    ok(`phone ${r.w}×${r.h}: fight on (${on}), Throw button (${btn}), card ${JSON.stringify(r.card)} clear of minimap ${JSON.stringify(r.mm)}, tracker and controls`, on && btn && clearAll(r));
    await p.screenshot({ path: `${out}/phone_${sz.width}x${sz.height}.png` });
    // the card keeps off your own avatar: its body (feet + 1 m, and the head at + 1.7 m) projected through the game
    // camera lands outside the card's box, with a margin
    {
      const av = await p.evaluate(() => {
        const g = window.__gt, cam = g.camera ?? g.world?.camera, pt = (dy) => { const v = g.player.pos.clone(); v.y += dy; v.project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; };
        return cam ? [pt(1), pt(1.7)] : null;
      });
      const card = (await rects(p)).card, M = 12;
      const covers = (q) => !!card && q.x > card.left - M && q.x < card.right + M && q.y > card.top - M && q.y < card.bottom + M;
      ok(`phone ${r.w}×${r.h}: the card ${JSON.stringify(card && Object.fromEntries(Object.entries(card).map(([k, v]) => [k, Math.round(v)])))} keeps off the player's avatar (body ${JSON.stringify(av?.map((q) => [Math.round(q.x), Math.round(q.y)]))})`, !!av && !av.some(covers));
    }
    // the card's header (kicker) fits: no ellipsis, nothing cut off — at full size and compact (.is-tight)
    {
      const k = await p.evaluate(() => {
        const c = document.querySelector(".gt-snow"), e = c?.querySelector(".gt-snow-k");
        if (!e || c.hidden) return null;
        const m = (how) => {
          const cs = getComputedStyle(e), r = e.getBoundingClientRect(), cr = c.getBoundingClientRect();
          return { how, text: e.innerText.trim(), w: Math.round(cr.width), fits: /snowball fight/i.test(e.innerText) && e.scrollWidth <= e.clientWidth + 1 && r.left >= cr.left - 1 && r.right <= cr.right + 1, ellipsis: cs.textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth };
        };
        // as placed now, then compact (.is-tight) at its width and at the narrowest a card gets (ui/clear.ts MIN_FREE_W):
        // measured and put back in this one task (the 4 Hz placement pass can't run in between)
        const tight0 = c.classList.contains("is-tight"), w0 = c.style.width, out = [m(tight0 ? "tight (placed)" : "full (placed)")];
        c.classList.add("is-tight"); out.push(m("tight"));
        c.style.width = "140px"; out.push(m("tight 140px"));
        c.style.width = w0; c.classList.toggle("is-tight", tight0);
        return out;
      });
      ok(`phone ${sz.width}×${sz.height}: the scoreboard header fits, no ellipsis (${JSON.stringify(k)})`, !!k && k.every((q) => q.fits && !q.ellipsis));
    }
    // toasts keep off your avatar while the fight is on (ui/clear.ts placeAside), checked every frame while each shows
    {
      const t = await p.evaluate(() => new Promise((done) => {
        const g = window.__gt, cam = g.camera ?? g.world?.camera, M = 6, bad = [];
        let samples = 0, n = 0;
        const body = () => [0.2, 1, 1.7].map((dy) => { const v = g.player.pos.clone(); v.y += dy; v.project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; });
        const texts = ["❄ Direct hit on Omar", "❄ Hit by Dev · 1 of 3 — a longer toast line, to see where a long one lands"];
        const show = () => { g.hud.toast(texts[n], 1800, "critical"); n++; };
        show();
        const t0 = performance.now();
        const tick = () => {
          const el = [...document.querySelectorAll(".gt-toast.is-in")].filter((e) => +getComputedStyle(e).opacity > 0.05);
          if (el.length) {
            samples++;
            const pts = body();
            for (const e of el) { const r = e.getBoundingClientRect(); for (const q of pts) if (q.x > r.left - M && q.x < r.right + M && q.y > r.top - M && q.y < r.bottom + M) bad.push(`"${e.textContent.slice(0, 24)}" [${[r.left, r.top, r.right, r.bottom].map(Math.round)}] over the avatar at ${[q.x, q.y].map(Math.round)}`); }
          }
          const el2 = performance.now() - t0;
          if (n < texts.length && el2 > 2200) show();
          if (el2 > 4600) return done({ samples, bad: [...new Set(bad)].slice(0, 4) });
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }));
      ok(`phone ${sz.width}×${sz.height}: toasts keep off the player's avatar mid-fight (${t.samples} frames with a toast${t.bad.length ? "; " + t.bad.join("; ") : ""})`, t.samples > 0 && !t.bad.length);
    }
    // the camera turns full circle: a world label that projects onto the card fades out there (ui/clear.ts labelUnderCard)
    {
      const bad = []; let seen = 0, faded = 0, shot = false;
      // off the pinned spot (still on the quad), so the objective pin swings across the screen as the camera turns
      await p.evaluate((q) => window.__gt.tp(q.x + 16, q.z + 12), QUAD); await p.waitForTimeout(1200);
      for (let i = 0; i < 16; i++) {
        const L = await p.evaluate((i) => {
          const yaw = (i / 16) * Math.PI * 2; window.__gt.player.ry = yaw; if (window.__gt.player.input) window.__gt.player.input.yaw = yaw;
          const vis = (el) => { if (!el || el.closest("[hidden]")) return false; const cs = getComputedStyle(el); return cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity > 0.05; };
          const card = document.querySelector(".gt-snow"), cr = vis(card) ? card.getBoundingClientRect() : null;
          const out = [];
          for (const el of document.querySelectorAll(".gt-wp-pin, .sy-pin, .gt-ch-mk")) {
            if (el.closest("[hidden]") || el.hidden) continue;
            const under = el.classList.contains("is-under");
            // what draws: the label text, the distance, the arrow (the pin's own box is a fixed 120 px)
            const parts = [...el.children].filter((c) => { const cs = getComputedStyle(c); return cs.display !== "none" && c.getBoundingClientRect().width; }).map((c) => c.getBoundingClientRect());
            if (!parts.length) continue;
            const r = { left: Math.min(...parts.map((q) => q.left)), top: Math.min(...parts.map((q) => q.top)), right: Math.max(...parts.map((q) => q.right)), bottom: Math.max(...parts.map((q) => q.bottom)) };
            out.push({ cls: el.className, text: el.textContent.trim().slice(0, 40), r, under, shown: vis(el) && !under });
          }
          return { card: cr && { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom }, labels: out };
        }, i);
        await p.waitForTimeout(500);
        // read again after the fade (the label settles; .15 s transition)
        const L2 = await p.evaluate(() => {
          const vis = (el) => { if (!el || el.closest("[hidden]") || el.hidden) return false; const cs = getComputedStyle(el); return cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity > 0.05; };
          const card = document.querySelector(".gt-snow"), cr = vis(card) ? card.getBoundingClientRect() : null;
          return { card: cr && { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom }, labels: [...document.querySelectorAll(".gt-wp-pin, .sy-pin, .gt-ch-mk")].filter(vis).map((el) => {
            const parts = [...el.children].filter((c) => getComputedStyle(c).display !== "none" && c.getBoundingClientRect().width).map((c) => c.getBoundingClientRect());
            // is-under = the game has faded it (opacity 0 over a .15 s transition, which a slow runner may not have
            // drawn yet): only a label over the card WITHOUT it is a failure
            if (el.classList.contains("is-under")) return null;
            return parts.length ? { cls: el.className, text: el.textContent.trim().slice(0, 40), r: { left: Math.min(...parts.map((q) => q.left)), top: Math.min(...parts.map((q) => q.top)), right: Math.max(...parts.map((q) => q.right)), bottom: Math.max(...parts.map((q) => q.bottom)) } } : null;
          }).filter(Boolean) };
        });
        void L;
        seen += L2.labels.length; faded += L.labels.filter((x) => x.under).length;
        for (const l of L2.labels) if (overlap(l.r, L2.card)) bad.push(`${l.cls} "${l.text}" over the card at yaw ${i}/16`);
        if (!shot && L.labels.some((x) => x.under) && L2.labels.length) { shot = true; await p.screenshot({ path: `${out}/label_faded_${sz.width}x${sz.height}.png` }); }
      }
      ok(`phone ${sz.width}×${sz.height}: no world label over the snowball card, camera full circle (labels seen ${seen}, faded over the card ${faded}${bad.length ? "; " + [...new Set(bad)].join("; ") : ""})`, !bad.length);
    }
    await ctx.close();
  }
  await b.close();
  const fails = Object.entries(results).filter(([k, v]) => k !== "__errors" && !v);
  if (results.__errors) console.log(`page errors: ${results.__errors}`);
  console.log(fails.length || results.__errors ? `\n${fails.length} check(s) failed` : "\nall snowball story checks passed");
  process.exit(fails.length || results.__errors ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

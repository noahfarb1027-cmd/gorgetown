#!/usr/bin/env node
/**
 * The entry flow and the two modes end to end (client/src/mode.ts, ui/landing.ts, story/account.ts; docs/SPECS.md §0,
 * docs/STORY.md §0) against a LOCAL game server and the live Supabase project (QA accounts only). One headless
 * Chromium; a browser context = one device; the other players are Node SDK clients.
 *
 *   Server (fresh process — challenge payout caps are counted in memory):
 *     cd server && SUPABASE_URL=https://njnwdjligpigmzkamfgz.supabase.co ALLOW_GUESTS=1 CHALLENGE_FAST=1 NODE_USE_ENV_PROXY=1 PORT=2567 npx tsx src/index.ts
 *   Production build pointed at it + a preview server:
 *     cd client && VITE_GAME_SERVER_URL=ws://localhost:2567 npx vite build --outDir /var/tmp/modes-dist
 *     npx vite preview --outDir /var/tmp/modes-dist --port 4590 --strictPort --host 127.0.0.1
 *   NODE_USE_ENV_PROXY=1 node scripts/qa/modes.cjs [base=http://127.0.0.1:4590] [ws=ws://localhost:2567]
 *
 * No email is ever sent: the browser's two Supabase auth calls for the code (/auth/v1/otp, /auth/v1/verify) are
 * answered here, verify with a real session for QA account 6 (scripts/qa/test_account.py) — everything after that is the
 * real account. Until migration 0015 is applied to the live project, its story_saves table and save_story / restart_story
 * RPCs are stood in for here (an in-memory row, newest wins, like the SQL — which scripts/qa/db_test.sh checks); once
 * the table exists the real ones are used.
 *
 * Device A: "Are you at Cornell?" only → No → in the world with zero clicks (no creator, the intro tips once) →
 *   anonymous join, sees + is seen live, open-world challenge pays nothing, Story ↔ open world refused both ways, Gorge
 *   mode, local Bux → a returning open-world visit skips the question → Settings → Play Story Mode → email → code →
 *   the creator once → move-in day → progress + a spot on campus → reload: same story, same place, no code → back to
 *   the open world: its own look and Bux untouched.
 * Device B (a fresh browser profile): Yes → Story Mode → email (typed) → code → no creator, the same story, choices and
 *   place, restored from the account → the student can only change through Settings → Restart Story Mode (confirmation)
 *   → the creator again, the account's save gone, Bux untouched.
 * First, scripts/qa/stats.cjs (its own Chromium, closed before this one starts): /stats counts, the landing line, an
 *   endpoint failure hides it.
 * Screenshots: docs/screens/modes-*.png
 */
const { chromium } = require("playwright");
const { Client } = require("@colyseus/sdk");
const { execFileSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const base = (process.argv[2] || "http://127.0.0.1:4590").replace(/\/$/, "");
const WS = process.argv[3] || "ws://localhost:2567";
const REF = "njnwdjligpigmzkamfgz", PROJECT = `https://${REF}.supabase.co`;
const SHOTS = require("./lib/docs.cjs").shotsDir("modes");
const ANON = fs.readFileSync(path.join(__dirname, "../../client/.env.production"), "utf8").match(/VITE_SUPABASE_ANON_KEY=(.*)/)[1].trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const session = (n) => JSON.parse(execFileSync("python3", [path.join(__dirname, "test_account.py"), String(n)], { encoding: "utf8" }));
const T0 = Date.now();
let fails = 0;
const ok = (k, v, extra = "") => { console.log(`${v ? "✓" : "✗"} ${k}${extra ? "  — " + extra : ""}  [${Math.round((Date.now() - T0) / 1000)} s]`); if (!v) fails++; return v; };
const kill = setTimeout(() => { console.log("✗ TIMEOUT"); process.exit(2); }, 35 * 60_000);
const rest = (s, p, init = {}) => fetch(`${PROJECT}/rest/v1/${p}`, { ...init, headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, "content-type": "application/json", Prefer: "return=representation", ...(init.headers || {}) } });
const profile = (s) => rest(s, `profiles?id=eq.${s.user.id}&select=look,bux`).then((r) => r.json()).then((r) => r[0]);

(async () => {
  // ── the live player count first (its own browser, closed before this one opens): scripts/qa/stats.cjs ──
  //    /stats counts two anonymous clients, CORS + rate limit, the landing line shows, an endpoint failure hides it
  try { process.stdout.write(execFileSync(process.execPath, [path.join(__dirname, "stats.cjs"), base, WS], { encoding: "utf8", timeout: 6 * 60_000 })); ok("live count (stats.cjs)", true); }
  catch (e) { process.stdout.write(String(e.stdout ?? "")); ok("live count (stats.cjs)", false, e.message.split("\n")[0]); }
  await sleep(61_000); // stats.cjs spends this IP's /stats budget on its rate-limit check: let the minute pass

  const sa = session(6), ss = session(7); // the Story account under test, and a second Story player (SDK)
  const uid = sa.user.id, EMAIL = sa.user.email;
  // repeatable: the account starts without a student or a story
  const rr = await fetch(`${PROJECT}/rest/v1/rpc/restart_story`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${sa.access_token}`, "content-type": "application/json" }, body: "{}" });
  if (!rr.ok) await rest(sa, `profiles?id=eq.${uid}`, { method: "PATCH", body: JSON.stringify({ look: null }) });
  ok("QA account has no student yet", (await profile(sa))?.look == null);
  const live0015 = (await rest(sa, "story_saves?select=saved_at")).status === 200;
  console.log(live0015 ? "  (0015 is live: the real story_saves / save_story / restart_story)" : "  (0015 not applied: story_saves / save_story / restart_story stood in for here)");

  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--js-flags=--max-old-space-size=2048"] });
  const cloud = { row: null, pushes: 0 }; // the account's story_saves row (stand-in)
  const errors = [], supa = [];
  let phase = "landing";

  /** One device = one browser context: the code endpoints answered here; 0015 stood in for when it isn't live. */
  async function device(name) {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
    await ctx.addInitScript(() => { try { if (!localStorage.getItem("__qa")) { localStorage.setItem("__qa", "1"); localStorage.setItem("gt_muted", "1"); } } catch { /* ignore */ } });
    await ctx.route(`${PROJECT}/auth/v1/otp*`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
    await ctx.route(`${PROJECT}/auth/v1/verify*`, async (r) => {
      const body = JSON.parse(r.request().postData() || "{}");
      if (body.token !== "246810") return r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" }) });
      const fresh = session(6); Object.assign(sa, fresh);
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fresh) });
    });
    if (!live0015) {
      await ctx.route(`${PROJECT}/rest/v1/story_saves*`, (r) => {
        const one = /vnd\.pgrst\.object/.test(r.request().headers()["accept"] || "");
        if (!cloud.row) return one ? r.fulfill({ status: 406, contentType: "application/json", body: JSON.stringify({ code: "PGRST116", details: "The result contains 0 rows", message: "JSON object requested, multiple (or no) rows returned" }) }) : r.fulfill({ status: 200, contentType: "application/json", body: "[]" });
        r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(one ? cloud.row : [cloud.row]) });
      });
      await ctx.route(`${PROJECT}/rest/v1/rpc/save_story`, (r) => {
        const b = JSON.parse(r.request().postData() || "{}");
        if (!cloud.row || cloud.row.saved_at <= b.p_at) cloud.row = { save: b.p_save, saved_at: b.p_at };
        cloud.pushes++;
        r.fulfill({ status: 200, contentType: "application/json", body: String(cloud.row.saved_at) });
      });
      await ctx.route(`${PROJECT}/rest/v1/rpc/restart_story`, (r) => { cloud.row = null; r.continue(); }); // then the real 404 → the profiles.look fallback
    }
    const page = await ctx.newPage();
    page.on("pageerror", (e) => { errors.push(`${name}: ${e.message}`); console.log(`[${name} pageerror]`, e.message.slice(0, 200)); });
    page.on("request", (r) => { if (/supabase\.co/.test(r.url())) supa.push({ phase, u: `${r.method()} ${r.url().replace(/\?.*/, "")}` }); });
    const gt = (f, a) => page.evaluate(f, a);
    const D = {
      ctx, page, gt,
      shot: (n) => page.screenshot({ path: path.join(SHOTS, `modes-${n}.png`) }).catch((e) => console.log("shot", n, e.message)),
      world: () => page.waitForFunction(() => window.__gt?.extras && window.__gt?.net?.room, null, { timeout: 480000, polling: 1000 }).then(() => true).catch(() => false),
      creator: (ms = 60000) => page.locator(".gt-creator-card").waitFor({ timeout: ms }).then(() => true).catch(() => false),
      pickHoodie: async (c) => { await page.click(`.gt-creator [data-k="hoodie"] button[data-v="${c}"]`); await sleep(300); },
      ls: (k) => gt((k) => (Object.keys(localStorage).includes(k) ? localStorage[k] : null), k), // raw keys (bypasses the Story prefix)
      story: () => gt(() => { const s = window.__gt.extras.story.s; return { intro: s.intro, ch: s.ch, done: Object.keys(s.done).length, marker: s.choices.qa_marker ?? null, active: window.__gt.extras.story.active }; }),
      pos: () => gt(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z })),
      /** Settings → Play, as a player gets there: first answer whatever the story has up (a text pop-up, a title card). */
      async play() {
        const dismiss = () => gt(() => { for (const s of [".sy-popwrap [data-a]", ".sy-title", ".sy-cine-skip", ".sy-scrim .sy-btn.go", ".sy-scrim [data-a]:not([data-a=free])"]) { const e = document.querySelector(s); if (e) { e.click(); return s; } } return null; });
        for (let i = 0; i < 30; i++) {
          await dismiss(); await gt(() => window.__gt.settings.open("Play")); await sleep(1200);
          if (await gt(() => window.__gt.settings.isOpen)) { await gt(() => document.querySelector('.gt-set [data-tab="Play"]')?.click()); await sleep(400); if (await gt(() => window.__gt.settings.isOpen && !!document.querySelector(".gt-set [data-sw]"))) return; }
        }
        throw new Error("Settings → Play never stayed open");
      },
      /** Email → code, like a player: type the email (unless remembered), Send, a wrong code, then the right one pasted. */
      async signIn(label) {
        ok(`${label}: the Cornell email card`, await page.locator("#email").waitFor({ timeout: 60000 }).then(() => true).catch(() => false));
        const pre = await page.inputValue("#email");
        if (!pre) await page.fill("#email", EMAIL);
        await page.click("#send");
        ok(`${label}: code screen, focused, resend on a cooldown`, await page.locator("#code").waitFor({ timeout: 30000 }).then(() => true).catch(() => false)
          && await gt(() => document.activeElement?.id === "code") && await page.locator("#resend").isDisabled() && /\(\d+ s\)/.test(await page.locator("#resend").innerText()));
        await page.keyboard.type("111111"); await sleep(2500);
        ok(`${label}: a wrong code says so and stays on the code screen`, /invalid|expired|didn't work/i.test(await page.locator(".err").innerText().catch(() => "")) && await page.locator("#code").isVisible());
        await page.locator("#code").evaluate((el) => { el.value = "246 810"; el.dispatchEvent(new Event("input", { bubbles: true })); }); // a paste with a space: submits itself
        return pre;
      },
    };
    return D;
  }

  // ════════════════ device A ════════════════
  const A = await device("A");
  let { page, gt } = A;
  await page.goto(`${base}/?q=low&hour=14&wx=clear&intro=0&life=0&enc=0&tut=0`, { timeout: 120000 });
  await page.waitForSelector("#yes", { timeout: 120000 });
  const first = await gt(() => ({ q: document.querySelector(".gt-q")?.textContent, buttons: [...document.querySelectorAll(".gt-form button")].map((b) => b.textContent.trim()), inputs: document.querySelectorAll(".gt-form input").length }));
  ok("first screen: only \"Are you at Cornell?\" — Yes / No, no email field", first.q === "Are you at Cornell?" && first.buttons.join("|") === "Yes|No" && first.inputs === 0, JSON.stringify(first));
  await sleep(1500); await A.shot("landing");

  // ── No → straight in ──
  phase = "open";
  await page.click("#no");
  ok("No: in the world with no further clicks", await A.world());
  ok("No: open world, no creator in the way", (await gt(() => window.__gt.mode)) === "open_world" && !(await page.locator(".gt-creator-card").count()));
  ok("No: the intro tips show (non-blocking) with the controls hint", await page.locator(".gt-welcome:not([hidden])").waitFor({ timeout: 15000 }).then(() => true).catch(() => false)
    && await gt(() => !document.querySelector(".gt-welcome").closest(".sy-scrim") && !!document.querySelector(".ob-keys:not([hidden])")));
  await sleep(1000); await A.shot("open-intro");
  // the tips step on by themselves and fade once you walk
  const t0 = await gt(() => document.querySelector(".gt-welcome b")?.textContent);
  await page.mouse.click(500, 300); await page.keyboard.down("KeyW"); await sleep(9000);
  const t1 = await gt(() => document.querySelector(".gt-welcome b")?.textContent);
  ok(`intro tips advance on their own ("${t0}" → "${t1}")`, !!t0 && !!t1 && t0 !== t1);
  await page.waitForFunction(() => document.querySelector(".gt-welcome")?.hidden || document.querySelector(".gt-welcome")?.classList.contains("out"), null, { timeout: 60000 }).catch(() => {});
  await page.keyboard.up("KeyW");
  ok("intro tips fade away by themselves", await gt(() => { const w = document.querySelector(".gt-welcome"); return !w || w.hidden || w.classList.contains("out"); }));
  ok("open world: joined anonymously (no token, a generated name)", !(await gt(() => window.__gt.net.joinOpts?.token)) && /^[A-Za-z][A-Za-z .'-]+$/.test((await gt(() => window.__gt.net.joinOpts?.name)) ?? ""));
  ok("open world: Gorge mode available", (await gt(() => window.__gt.gorgeGate())).allowed === true);

  // ── live: an anonymous SDK player and a Story SDK player next to the page ──
  const P = await gt(() => { const p = window.__gt.player.pos, yaw = window.__gt.player.input.yaw; return { x: p.x, y: p.y, z: p.z, fx: -Math.sin(yaw), fz: -Math.cos(yaw), sid: window.__gt.net.sessionId, name: window.__gt.net.joinOpts.name }; });
  const near = (Q, k, side) => ({ x: Q.x + Q.fx * k - Q.fz * side, z: Q.z + Q.fz * k + Q.fx * side });
  const at = near(P, 4, 1.2), sAt = near(P, 5, -2.5);
  const b = await new Client(WS).joinOrCreate("campus", { name: "Anon Bee", x: at.x, z: at.z });
  const s = await new Client(WS).joinOrCreate("campus", { token: ss.access_token, x: sAt.x, z: sAt.z });
  const bLog = [], sLog = [];
  b.onMessage("ch", (m) => bLog.push({ ...m, _t: Date.now() })); s.onMessage("ch", (m) => sLog.push({ ...m, _t: Date.now() }));
  for (const c of [b, s]) { c.onMessage("correct", () => {}); for (const t of ["snow", "trivia", "say", "dragon", "market", "dorm"]) c.onMessage(t, () => {}); }
  const mv = (c, q, y) => c.send("move", { x: +q.x.toFixed(2), y: +y.toFixed(2), z: +q.z.toFixed(2), ry: 0, a: 0 });
  mv(b, at, P.y); mv(s, sAt, P.y);
  await page.waitForFunction(([bs, ss2]) => window.__gt.net.remotes.has(bs) && window.__gt.net.remotes.has(ss2), [b.sessionId, s.sessionId], { timeout: 15000 }).catch(() => {});
  await sleep(1000);
  const seen = await gt(([bs, ss2]) => { const r = window.__gt.net.remotes; return { b: r.get(bs) && { anon: r.get(bs).anon, name: r.get(bs).name }, s: r.get(ss2) && { anon: r.get(ss2).anon }, map: window.__gt.host.online().length }; }, [b.sessionId, s.sessionId]);
  ok("open world sees the anonymous player and the Story player live (and on the map)", seen.b?.anon === true && seen.b.name === "Anon Bee" && seen.s?.anon === false && seen.map >= 2, JSON.stringify({ ...seen, rooms: [b.roomId, s.roomId, await gt(() => window.__gt.net.room.roomId)] }));
  const pg = b.state.players.get(P.sid);
  ok("…and is seen by them (anonymous on the wire, no '(guest)')", !!pg && pg.guest === true && pg.name === P.name && !!s.state.players.get(P.sid));
  await A.shot("open-world");
  const A_ = () => gt(() => window.__gtChallenge.state());
  const waitA = async (pred, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { const st = await A_(); if (pred(st)) return st; await sleep(250); } return null; };
  const buxBefore = JSON.parse((await A.ls("gt.preview.v1")) ?? '{"bux":0}').bux ?? 0;
  let from = bLog.length;
  b.send("ch_ask", { to: P.sid, game: "rps" });
  ok("open world ↔ open world: the invite arrives", !!(await waitA((st) => !!st.invite)));
  await page.keyboard.press("t");
  const start = await (async () => { const t = Date.now(); while (Date.now() - t < 8000) { const m = bLog.slice(from).find((x) => x.k === "start"); if (m) return m; await sleep(100); } return null; })();
  let round = 0; const tg = Date.now();
  while (start && !bLog.slice(from).some((m) => m.k === "end") && Date.now() - tg < 40000) {
    const evs = bLog.slice(from).filter((m) => m.k === "event" && m.kind === "round").length;
    if (Date.now() > start.goAt + 300 && evs === round && (round === 0 || Date.now() > bLog.slice(from).filter((m) => m.kind === "round").pop()._t + 2300)) { b.send("ch_pick", { move: "rock" }); await page.keyboard.press("3"); round++; }
    await sleep(150);
  }
  const endB = bLog.slice(from).find((m) => m.k === "end");
  const resA = await waitA((st) => /for fun/i.test(st.results ?? ""), 6000);
  ok("open world challenge played to the end: nobody paid ('free'), the card says so", endB?.pay.status === "free" && endB.pay.bux === 0 && !!resA && resA.lastEnd?.pay?.status === "free", JSON.stringify(endB?.pay));
  ok("…no Bux moved", (JSON.parse((await A.ls("gt.preview.v1")) ?? '{"bux":0}').bux ?? 0) === buxBefore);
  await A.shot("open-challenge-free");
  await page.keyboard.press("Escape"); await sleep(5500);
  from = sLog.length; s.send("ch_ask", { to: P.sid, game: "tag" }); await sleep(900);
  ok("Story → open world: refused ('mode')", sLog.slice(from).some((m) => m.k === "refused" && m.reason === "mode"));
  b.leave(); await sleep(2500);
  const tgt = (await A_())?.target ?? null;
  ok("open world never targets the Story player", tgt === null || tgt.id !== s.sessionId, JSON.stringify(tgt));
  await gt((sid) => window.__gtChallenge.ask(sid, "tag"), s.sessionId); await sleep(900);
  ok("open world → Story (forced through the API): refused ('mode')", (await gt(() => window.__gtChallenge.log().filter((m) => m.k === "refused").pop()))?.reason === "mode");
  // local Bux
  const id = await gt(async () => (await fetch("/campus/collectibles.json").then((r) => r.json())).ids[3]);
  await gt((i) => window.__gt.tp(i.x, i.z), id); await sleep(6000);
  const owBux = JSON.parse((await A.ls("gt.preview.v1")) ?? '{"bux":0}').bux ?? 0;
  ok(`open world: a lost ID pays local Bux (${owBux})`, owBux - buxBefore >= 10);
  const owLook = JSON.parse((await A.ls("gt_look")) ?? "{}");
  ok("open world: a look of its own on this device", !!owLook.hoodie);
  ok("open world: nothing sent to Supabase", !supa.some((r) => r.phase === "open"), supa.filter((r) => r.phase === "open").slice(0, 3).map((r) => r.u).join(", "));

  // ── returning open-world player (a new visit: new tab session): no question, straight in, no intro again ──
  await gt(() => sessionStorage.clear());
  await page.reload({ timeout: 120000 });
  ok("returning open-world player: no question, straight in", await A.world() && (await gt(() => window.__gt.mode)) === "open_world");
  await sleep(4000);
  ok("…the intro tips don't come back, the same look", !(await page.locator(".gt-welcome:not([hidden])").count()) && (await gt(() => window.__gt.player.avatar.look.hoodie)) === owLook.hoodie);
  await A.play();
  ok("Settings → Play: 'Play Story Mode' and your name on the map", /Play Story Mode/.test(await gt(() => document.querySelector(".gt-set [data-sw]")?.textContent ?? "")) && await page.locator(".gt-set [data-owname]").isVisible());
  await A.shot("settings-open");

  // ── Story Mode from Settings: email → code → the creator once ──
  phase = "story";
  await page.click(".gt-set [data-sw]");
  await A.signIn("A");
  ok("A: signed in → Story Mode", await A.world() && (await gt(() => window.__gt.mode)) === "story" && !!(await gt(() => window.__gt.net.joinOpts?.token)));
  ok("A: the creator, once — no 'Later'", await A.creator() && !(await page.locator('.gt-creator [data-a="skip"]').count()));
  await A.pickHoodie("#1f2a44"); await A.shot("story-creator");
  await page.click('.gt-creator [data-a="done"]');
  const saved = async (hoodie) => { const t = Date.now(); let l = null; while (Date.now() - t < 25000) { l = (await profile(sa))?.look ?? null; if (l?.hoodie === hoodie) break; await sleep(1500); } return l; };
  ok("A: the student is saved to the account (navy)", (await saved("#1f2a44"))?.hoodie === "#1f2a44");
  if (await page.locator(".sy-intro").waitFor({ timeout: 30000 }).then(() => true).catch(() => false)) { await A.shot("story-intro"); await page.click(".sy-intro [data-a=go]"); }
  await page.waitForFunction(() => window.__gt.extras.story.s.intro, null, { timeout: 90000 }).catch(() => {});
  ok("A: the story runs; Gorge mode off", (await A.story()).active && (await gt(() => window.__gt.gorgeGate())).allowed === false);
  const server = await profile(sa);
  ok("A: HUD shows the account's Bux, not the open world's", (await gt(() => document.querySelector("[data-bux]")?.textContent ?? "")).replace(/\D/g, "") === String(server.bux), `${server.bux} vs open world ${owBux}`);
  ok("separation: Story keys under the account's prefix; open-world look and Bux untouched", !!(await A.ls(`gt@${uid}:gt_story_v1`)) && JSON.parse((await A.ls("gt_look")) ?? "{}").hoodie === owLook.hoodie && JSON.parse((await A.ls("gt.preview.v1")) ?? "{}").bux === owBux);
  // a Story player sees open-world players, can't challenge them
  const P2 = await gt(() => { const p = window.__gt.player.pos, yaw = window.__gt.player.input.yaw; return { x: p.x, y: p.y, z: p.z, fx: -Math.sin(yaw), fz: -Math.cos(yaw), sid: window.__gt.net.sessionId }; });
  const b2 = await new Client(WS).joinOrCreate("campus", { name: "Anon Bee", x: 0, z: 0 }); const b2Log = [];
  b2.onMessage("ch", (m) => b2Log.push(m)); b2.onMessage("correct", () => {}); for (const t of ["snow", "trivia", "say", "dragon", "market", "dorm"]) b2.onMessage(t, () => {});
  const b2At = near(P2, 4, 0); b2.send("tp", { x: b2At.x, y: P2.y, z: b2At.z }); await sleep(1500); mv(b2, b2At, P2.y); await sleep(2500);
  ok("Story sees the open-world player live, never targets them", (await gt((i) => window.__gt.net.remotes.get(i)?.anon, b2.sessionId)) === true && (await A_())?.target === null);
  b2.send("ch_ask", { to: P2.sid, game: "rps" }); await sleep(900);
  ok("open world → Story: refused ('mode')", b2Log.some((m) => m.k === "refused" && m.reason === "mode"));
  await A.shot("story-sees-open");
  // progress worth keeping: a choice and a place on campus (Libe Slope)
  const marker = "m" + Date.now();
  await gt((m) => { const st = window.__gt.extras.story; st.s.choices.qa_marker = m; st.trackQuest(null); }, marker);
  await gt(() => window.__gt.tp(-215, -118)); await sleep(4000);
  const spot = await A.pos();

  // ── reload: same story, same place, no code ──
  await page.reload({ timeout: 120000 });
  ok("A reload: straight back into Story Mode, no email or code", await A.world() && (await gt(() => window.__gt.mode)) === "story" && !(await page.locator("#email, #code").count()));
  await sleep(6000);
  const r1 = await A.story(), p1 = await A.pos();
  ok("A reload: no creator, same look, same progress", !(await page.locator(".gt-creator-card").count()) && (await gt(() => window.__gt.player.avatar.look.hoodie)) === "#1f2a44" && r1.marker === marker && r1.intro);
  ok(`A reload: back where they were (${Math.round(Math.hypot(p1.x - spot.x, p1.z - spot.z))} m from it)`, Math.hypot(p1.x - spot.x, p1.z - spot.z) < 15);
  // back to the open world (the save is pushed on the way out)
  await A.play(); await page.click(".gt-set [data-sw]");
  ok("A: Settings → Switch to open world → straight in, its own look and Bux", await A.world() && (await gt(() => window.__gt.mode)) === "open_world" && (await gt(() => window.__gt.player.avatar.look.hoodie)) === owLook.hoodie && JSON.parse((await A.ls("gt.preview.v1")) ?? "{}").bux === owBux);
  await sleep(1500);
  ok("A: the story save is on the account", live0015 ? (await rest(sa, `story_saves?user_id=eq.${uid}&select=save`).then((r) => r.json()))[0]?.save?.story?.choices?.qa_marker === marker : cloud.row?.save?.story?.choices?.qa_marker === marker, live0015 ? "" : `${cloud.pushes} pushes`);
  for (const c of [s, b2]) try { c.leave(); } catch { /* gone */ }
  await A.ctx.close();

  // ════════════════ device B: a fresh browser profile ════════════════
  phase = "B";
  const B = await device("B"); page = B.page; gt = B.gt;
  await page.goto(`${base}/?q=low&hour=14&wx=clear&intro=0&life=0&enc=0&tut=0`, { timeout: 120000 });
  await page.waitForSelector("#yes", { timeout: 120000 });
  await page.click("#yes");
  ok("Yes: \"Story Mode or Open World?\"", (await gt(() => document.querySelector(".gt-q")?.textContent)) === "Story Mode or Open World?" && await page.locator("#story").isVisible() && await page.locator("#open").isVisible());
  await B.shot("story-or-open");
  await page.click("#story");
  ok("B: the email isn't known on this browser", !(await B.signIn("B")));
  await B.shot("code");
  ok("B: in Story Mode", await B.world() && (await gt(() => window.__gt.mode)) === "story");
  await sleep(8000);
  const r2 = await B.story(), p2 = await B.pos();
  ok("B: no creator — the account's student", !(await page.locator(".gt-creator-card").count()) && (await gt(() => window.__gt.player.avatar.look.hoodie)) === "#1f2a44");
  ok("B: the same story, restored from the account", r2.marker === marker && r2.intro && r2.active, JSON.stringify(r2));
  ok(`B: the same place (${Math.round(Math.hypot(p2.x - spot.x, p2.z - spot.z))} m from it)`, Math.hypot(p2.x - spot.x, p2.z - spot.z) < 15);
  await B.shot("story-restored");
  ok("B: no 'Edit look' on the phone in Story Mode", await gt(() => { window.__gt.extras.phone.open("Settings"); const none = !document.querySelector(".gt-phone [data-avatar]"); window.__gt.extras.phone.close(); return none; }));
  await B.play();
  ok("Settings → Play (Story): Switch + Restart", /Switch to open world/.test(await gt(() => document.querySelector(".gt-set-body")?.textContent ?? "")) && await page.locator(".gt-set [data-restart]").isVisible());
  await B.shot("settings-story");
  await page.click('.gt-set [data-tab="Character"]'); await sleep(300);
  ok("Settings → Character (Story): no Edit look", !(await page.locator(".gt-set [data-avatar]").count()));
  await B.play(); await page.click(".gt-set [data-restart]");
  ok("restart: a clear confirmation, 'Erase' disabled until ticked", await page.locator(".sy-restart").isVisible() && await page.locator(".sy-restart [data-a=yes]").isDisabled());
  await page.click(".sy-restart [data-a=no]"); await sleep(400);
  ok("restart: 'Keep my story' changes nothing", !(await page.locator(".sy-restart").count()) && (await profile(sa))?.look?.hoodie === "#1f2a44" && (await B.story()).marker === marker);
  await B.play(); await page.click(".gt-set [data-restart]"); await page.check(".sy-restart [data-ok]");
  await B.shot("restart-confirm");
  const buxPre = (await profile(sa)).bux;
  await page.click(".sy-restart [data-a=yes]");
  await page.waitForEvent("load", { timeout: 60000 }).catch(() => {});
  ok("restart: back in Story Mode with the creator, a fresh story", await B.world() && await B.creator(90000) && !(await B.story()).intro && !(await B.story()).marker);
  const fresh = live0015 ? (await rest(sa, `story_saves?user_id=eq.${uid}&select=save`).then((r) => r.json()))[0]?.save : cloud.row?.save;
  ok("restart: the account's student and old story are gone (any save now is the fresh one)", (await profile(sa))?.look == null && (!fresh || (!fresh.story?.choices?.qa_marker && !fresh.story?.intro)), JSON.stringify(fresh?.story?.choices ?? null));
  ok("restart: Bux untouched", (await profile(sa)).bux === buxPre);
  await B.pickHoodie("#2f5d3a"); await page.click('.gt-creator [data-a="done"]');
  ok("restart: a new student saved (green)", (await saved("#2f5d3a"))?.hoodie === "#2f5d3a");
  ok("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));

  await browser.close(); clearTimeout(kill);
  console.log(fails ? `\n${fails} FAILED` : "\nall passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("✗ crashed:", e); process.exit(1); });

#!/usr/bin/env node
/**
 * Challenges end to end (docs/REFERENCE_SSIM.md §e) against a LOCAL game server: one headless browser (player A,
 * signed in as QA account 3, Story Mode) and one Node SDK client (player B, QA account 4), plus anonymous (open-world)
 * SDK clients. The open-world side (two anonymous players, played for fun) is in scripts/qa/modes.cjs.
 *
 *   Server (fresh process each run — payout caps are counted in memory):
 *     cd server && SUPABASE_URL=https://njnwdjligpigmzkamfgz.supabase.co ALLOW_GUESTS=1 CHALLENGE_FAST=1 PORT=2567 npx tsx src/index.ts
 *   Client build pointed at it, and a preview server:
 *     cd client && VITE_GAME_SERVER_URL=ws://localhost:2567 npx vite build --outDir /var/tmp/chal-dist
 *     npx vite preview --outDir /var/tmp/chal-dist --port 4580 --strictPort --host 127.0.0.1
 *   node scripts/qa/challenge.cjs [base=http://127.0.0.1:4580] [ws=ws://localhost:2567]
 *
 * Covers: Story ↔ open world refused ("mode"), open world ↔ open world invitable · B→A invite card on A's screen, "Not now" · busy (cutscene) auto-refusal · A→B by keys
 * (T, 1), decline → cooldown refusal · Tag played to the end (tag event, it-time results, same board on both sides) ·
 * Race to the Pin to the end · map travel mid-race = forfeit · rock-paper-scissors by keys, payout cap (3 per pair a
 * day) · block · disconnect mid-game. Without SUPABASE_SERVICE_ROLE_KEY the server decides and counts payouts but has
 * no wallet to credit ("off"); the RPC itself is checked by scripts/qa/db/challenge.sql (db_test.sh).
 */
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const path = require("path");
const { Client } = require("@colyseus/sdk");
const base = process.argv[2] || "http://127.0.0.1:4580";
const WS = process.argv[3] || "ws://localhost:2567";
const REF = "njnwdjligpigmzkamfgz";
const out = process.env.GT_QA_OUT || "/var/tmp/chal"; require("fs").mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const session = (n) => JSON.parse(execFileSync("python3", [path.join(__dirname, "test_account.py"), String(n)], { encoding: "utf8" }));
let fails = 0;
const ok = (name, v, extra = "") => { console.log(`${v ? "✓" : "✗"} ${name}${extra ? " — " + extra : ""}`); if (!v) fails++; return v; };
const kill = setTimeout(() => { console.log("✗ TIMEOUT"); process.exit(2); }, 15 * 60_000);

(async () => {
  const sa = session(3), sb = session(4);
  // ── player A: the browser ──
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--js-flags=--max-old-space-size=2048"] });
  const ctx = await browser.newContext({ viewport: { width: 860, height: 540 } });
  await ctx.addInitScript(([k, v]) => {
    try {
      localStorage.setItem(k, v);
      for (const [a, b] of [["gt_look_set", "1"], ["gt_story_hint", "1"], ["gt_onboard", "done"], ["gt_story_mode", "free"], ["gt_muted", "1"]]) localStorage.setItem(a, b);
    } catch { /* ignore */ }
  }, [`sb-${REF}-auth-token`, JSON.stringify(sa)]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  // the landing card → "Continue Story" (signed in); ?story=0 keeps the story itself paused for this test
  await page.goto(base + "/?q=low&intro=0&hour=14&wx=clear&life=0&story=0", { timeout: 120000 });
  await page.waitForSelector("button#story", { timeout: 120000 }); await page.click("button#story");
  ok("A reached the world and joined the local server", await page.waitForFunction(() => window.__gt?.net?.room && window.__gtChallenge, null, { timeout: 300000, polling: 1000 }).then(() => true).catch(() => false));
  await sleep(3000);
  const aSid = await page.evaluate(() => window.__gt.net.sessionId);
  const A = () => page.evaluate(() => window.__gtChallenge.state());
  const aPos = await page.evaluate(() => { const pl = window.__gt.player, p = pl.pos, yaw = pl.input.yaw; return { x: p.x, y: p.y, z: p.z, fx: -Math.sin(yaw), fz: -Math.cos(yaw) }; }); // camera forward
  const fl = Math.hypot(aPos.fx, aPos.fz) || 1;

  // ── player B: a Node SDK client standing in front of A's camera ──
  const bx0 = aPos.x + (aPos.fx / fl) * 5 - (aPos.fz / fl) * 1.6, bz0 = aPos.z + (aPos.fz / fl) * 5 + (aPos.fx / fl) * 1.6; // 5 m ahead, a step to the side
  const b = await new Client(WS).joinOrCreate("campus", { token: sb.access_token, x: bx0, z: bz0 });
  ok("B (SDK) joined the same room", b.roomId === (await page.evaluate(() => window.__gt.net.room.roomId)));
  const bLog = [];
  b.onMessage("ch", (m) => bLog.push({ ...m, _t: Date.now() }));
  b.onMessage("correct", (p) => { B.x = p.x; B.z = p.z; });
  const B = { x: bx0, y: aPos.y, z: bz0 };
  const moveB = () => b.send("move", { x: +B.x.toFixed(2), y: +B.y.toFixed(2), z: +B.z.toFixed(2), ry: 0, a: 1 });
  moveB();
  const waitB = async (pred, ms = 8000, from = 0) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = bLog.slice(from).find(pred); if (m) return m; await sleep(50); } return null; };
  const waitA = async (pred, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await A(); if (pred(s)) return s; await sleep(250); } return null; };
  // A's position from A's own page: the server sends players by interest (server/src/interest.ts), so B's state holds A
  // only while B is near (after a race B is hundreds of metres away)
  const aState = async () => b.state.players.get(aSid) ?? page.evaluate(() => { const p = window.__gt.player.pos; return { x: p.x, y: p.y, z: p.z }; });
  const aLog = () => page.evaluate(() => window.__gtChallenge.log());
  const aLast = async (k) => (await aLog()).filter((m) => m.k === k).pop() ?? null;

  // ── modes (client/src/mode.ts): an open-world (anonymous) player and a Story player can't challenge each other, both
  //    ways; two open-world players can (GUEST_WS: a server with ALLOW_GUESTS=1) ──
  {
    const GWS = process.env.GUEST_WS || WS;
    const sc = session(5);
    let g = null; try { g = await new Client(GWS).joinOrCreate("campus", { guestName: "Gus", x: 5, z: 5 }); } catch { /* rejected at auth */ }
    if (!g) ok("anonymous players can't join this server at all (no ALLOW_GUESTS) — so never invitable", true);
    else {
      const p = await new Client(GWS).joinOrCreate("campus", { token: sc.access_token, x: 6, z: 5 });
      const gLog = [], pLog = []; g.onMessage("ch", (m) => gLog.push(m)); p.onMessage("ch", (m) => pLog.push(m));
      await sleep(400);
      g.send("ch_ask", { to: p.sessionId, game: "tag" }); p.send("ch_ask", { to: g.sessionId, game: "tag" });
      await sleep(900);
      ok("open world → Story refused (mode)", gLog.some((m) => m.k === "refused" && m.reason === "mode"));
      ok("Story → open world refused (mode)", pLog.some((m) => m.k === "refused" && m.reason === "mode"));
      const g2 = await new Client(GWS).joinOrCreate("campus", { name: "Gwen", x: 6, z: 6 }); const g2Log = []; g2.onMessage("ch", (m) => g2Log.push(m));
      await sleep(5500); g.send("ch_ask", { to: g2.sessionId, game: "rps" }); await sleep(900);
      ok("open world → open world: the invite goes through", g2Log.some((m) => m.k === "invite" && m.from === g.sessionId && m.fromName === "Gus"));
      g.leave(); p.leave(); g2.leave();
    }
  }

  // ── B challenges A: invite card on A's screen, A presses Esc ("Not now") ──
  let n0 = bLog.length;
  b.send("ch_ask", { to: aSid, game: "rps" });
  const inv = await waitA((s) => !!s.invite, 15000);
  ok("A sees the invite card", !!inv && /challenges you to/.test(inv.invite) && /Accept/.test(inv.invite) && /Not now/.test(inv.invite), inv?.invite?.slice(0, 90));
  await page.screenshot({ path: out + "/challenge-invite.png" });
  await page.keyboard.press("Escape");
  ok("B is told A passed", !!(await waitB((m) => m.k === "declined" && m.why === "no", 8000, n0)));
  b.send("ch_ask", { to: aSid, game: "rps" });
  ok("asking again right away is refused (cooldown)", !!(await waitB((m) => m.k === "refused" && m.reason === "cooldown" && m.waitMs > 0, 4000, n0)));

  // ── A in a cutscene (player frozen) is auto-refused as busy ──
  await page.evaluate(() => { window.__gt.player.frozen = true; });
  await sleep(8500); // status reports twice a second; also clears the 5 s per-target gap + 8 s (fast) decline cooldown
  n0 = bLog.length;
  b.send("ch_ask", { to: aSid, game: "tag" });
  const busy = await waitB((m) => m.k === "refused", 4000, n0);
  ok("A in a cutscene → refused busy", busy?.reason === "busy" && busy.busy === "scene", JSON.stringify(busy));
  if (process.env.QA_DEBUG) console.log("  dbg", JSON.stringify(bLog.slice(n0)), await page.evaluate(() => [window.__gt.player.frozen, document.body.className]));
  await page.evaluate(() => { window.__gt.player.frozen = false; });
  await sleep(1200);

  // ── touch: B outside the look cone (no prompt), a tap on B's name tag selects them ──
  {
    // turn so B sits 31° off the camera's forward: still on screen, outside the 25° cone (forward bearing = yaw + π)
    const yaw0 = await page.evaluate((id) => { const pl = window.__gt.player, q = window.__gt.net.remotes.get(id).avatar.root.position, y0 = pl.input.yaw; pl.input.yaw = Math.atan2(q.x - pl.pos.x, q.z - pl.pos.z) - Math.PI + 0.54; return y0; }, b.sessionId);
    const off = await waitA((s) => !s.pill, 10000);
    ok("no prompt when B is outside the look cone", !!off);
    const at = await page.evaluate((id) => window.__gtChallenge.screenOf(id), b.sessionId);
    if (at) await page.mouse.click(at.x, at.y + 4);
    const tapped = await waitA((s) => !!s.pill, 10000);
    const under = at ? await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${e.className}` : null; }, [at.x, at.y + 4]) : null;
    ok("tapping B's name tag selects B (prompt shows)", !!at && !!tapped, JSON.stringify({ at, under }));
    await page.evaluate((y) => { window.__gt.player.input.yaw = y; }, yaw0);
  }

  // ── A challenges B with the keyboard: prompt pill → T → picker → 1 (Tag); B declines; A retries → cooldown ──
  const pill = await waitA((s) => !!s.pill, 15000);
  ok("A sees the \"T Challenge …\" prompt while looking at B", !!pill, pill?.pill);
  await page.screenshot({ path: out + "/challenge-prompt.png" });
  await page.keyboard.press("t");
  const pk = await waitA((s) => !!s.picker, 5000);
  ok("T opens the game picker", !!pk);
  n0 = bLog.length;
  await page.keyboard.press("1");
  const bInv = await waitB((m) => m.k === "invite" && m.from === aSid, 8000, n0);
  ok("B receives A's Tag invite", bInv?.game === "tag");
  b.send("ch_reply", { id: bInv?.id, yes: false });
  await sleep(800);
  ok("A is told B passed", !!(await waitA((s) => !s.outgoing, 5000)) && !!(await aLast("declined")));
  await page.keyboard.press("t"); await page.waitForTimeout(400); await page.keyboard.press("1");
  await sleep(1200);
  const cd = await aLast("refused");
  ok("A asking B again at once → cooldown", cd?.reason === "cooldown", JSON.stringify(cd));
  if (process.env.QA_DEBUG) console.log("  dbg", JSON.stringify(await A()), JSON.stringify((await aLog()).slice(-4)));

  // ── Tag, played to the end ──
  await sleep(8500);
  n0 = bLog.length;
  await page.evaluate((to) => window.__gtChallenge.ask(to, "tag"), b.sessionId);
  const tInv = await waitB((m) => m.k === "invite" && m.from === aSid, 8000, n0);
  b.send("ch_reply", { id: tInv?.id, yes: true });
  const st = await waitB((m) => m.k === "start", 5000, n0);
  ok("Tag starts on both sides", st?.game === "tag" && !!(await waitA((s) => s.live?.game === "tag", 8000)), `it=${st?.it === b.sessionId ? "B" : "A"}`);
  let it = st?.it, tags = 0, shot = false;
  const tagEnd = await (async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      const e = bLog.slice(n0).find((m) => m.k === "end"); if (e) return e;
      const evs = bLog.slice(n0).filter((m) => m.k === "event" && m.kind === "tag"); tags = evs.length; if (evs.length) it = evs[evs.length - 1].target;
      const pa = await aState();
      if (pa && Date.now() > st.goAt) {
        B.y = pa.y;
        // B: chase when "it"; before the first tag also walk into A (to be tagged); afterwards keep 8 m away
        const dx = pa.x - B.x, dz = pa.z - B.z, d = Math.hypot(dx, dz) || 1e-3;
        if (it === b.sessionId || tags === 0) { const s = Math.min(0.7, d); B.x += (dx / d) * s; B.z += (dz / d) * s; }
        else if (d < 8) { B.x -= (dx / d) * 0.7; B.z -= (dz / d) * 0.7; }
        moveB();
      }
      if (!shot && Date.now() > st.goAt + 5000) { shot = true; await page.screenshot({ path: out + "/challenge-hud.png" }); const mk = await page.evaluate(() => { const m = document.querySelector(".gt-ch-mk"), r = m.getBoundingClientRect(); return { shown: !document.querySelector(".gt-ch-strip").hidden && !m.hidden, text: m.textContent, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) }; });
        ok("A's HUD strip + opponent marker shown", mk.shown && /Player · \d+ m/.test(mk.text) && mk.w > 20, JSON.stringify(mk)); }
      await sleep(100);
    }
    return null;
  })();
  ok("Tag ended on time", tagEnd?.reason === "time", JSON.stringify(tagEnd?.rows));
  ok("server decided at least one tag (touch)", tags >= 1, `${tags} tags`);
  const totalIt = (tagEnd?.rows ?? []).reduce((s, r) => s + r.score, 0);
  ok("it-times add up to the game length (20 s)", Math.abs(totalIt - 20000) < 1500, `${totalIt} ms`);
  const minRow = [...(tagEnd?.rows ?? [])].sort((x, y) => x.score - y.score)[0];
  ok("winner = least time as it", tagEnd?.winner === minRow?.id, `winner ${tagEnd?.winner === b.sessionId ? "B" : "A"}`);
  const aTagEnd = (await waitA((s) => s.lastEnd?.gid === tagEnd?.gid, 10000))?.lastEnd;
  ok("A got the same results board", aTagEnd && JSON.stringify(aTagEnd.rows) === JSON.stringify(tagEnd.rows) && aTagEnd.winner === tagEnd.winner);
  ok("results card on A", /Tag/.test((await A()).results ?? ""), (await A()).results?.slice(0, 80));
  await page.screenshot({ path: out + "/challenge-results.png" });
  const winB = tagEnd?.winner === b.sessionId;
  ok("tag payouts decided (15 winner / 5 other; no wallet locally)", tagEnd?.pay.bux === (winB ? 15 : 5) && tagEnd?.pay.status === "off" && aTagEnd?.pay.bux === (winB ? 5 : 15), `B ${JSON.stringify(tagEnd?.pay)} A ${JSON.stringify(aTagEnd?.pay)}`);
  await page.keyboard.press("Escape");

  // ── Race to the Pin, to the end ──
  const race = async (label, play) => {
    await sleep(5500);
    const from = bLog.length;
    await page.evaluate((to) => window.__gtChallenge.ask(to, "race"), b.sessionId);
    const ri = await waitB((m) => m.k === "invite" && m.from === aSid, 8000, from);
    b.send("ch_reply", { id: ri?.id, yes: true });
    const rs = await waitB((m) => m.k === "start", 5000, from);
    ok(`${label}: race starts with a pin`, rs?.game === "race" && !!rs.pin, rs?.pin && `${rs.pin.name}`);
    if (!rs) return null;
    const pa = await aState(), mx = (pa.x + B.x) / 2, mz = (pa.z + B.z) / 2, pd = Math.hypot(rs.pin.x - mx, rs.pin.z - mz);
    ok(`${label}: pin is ${Math.round(pd)} m away (150–450)`, pd >= 140 && pd <= 460);
    await play(rs, from);
    return waitB((m) => m.k === "end", 60000, from);
  };
  const rEnd = await race("race", async (rs, from) => {
    while (Date.now() < rs.goAt) await sleep(50);
    const t0 = Date.now();
    while (!bLog.slice(from).some((m) => m.k === "end") && Date.now() - t0 < 50000) {
      const dx = rs.pin.x - B.x, dz = rs.pin.z - B.z, d = Math.hypot(dx, dz) || 1e-3, s = Math.min(1.3, d); // 13 m/s
      B.x += (dx / d) * s; B.z += (dz / d) * s; moveB(); await sleep(100);
    }
  });
  ok("race: B reached the pin and won", rEnd?.reason === "finish" && rEnd.winner === b.sessionId, JSON.stringify(rEnd?.rows));
  ok("race: winner paid 15 (decided, no local wallet)", rEnd?.pay.bux === 15 && rEnd.pay.status === "off", JSON.stringify(rEnd?.pay));
  const aREnd = (await waitA((s) => s.lastEnd?.gid === rEnd?.gid, 10000))?.lastEnd;
  ok("race: A sees the same result and gets 5", aREnd?.winner === b.sessionId && aREnd.pay.bux === 5, JSON.stringify(aREnd?.pay));
  await page.keyboard.press("Escape");
  const backToA = async () => { const pa = await aState(); B.x = pa.x + 3; B.z = pa.z; B.y = pa.y; b.send("tp", { x: B.x, y: B.y, z: B.z }); await sleep(1000); moveB(); };
  await backToA(); // walk-back via map travel (outside a game that's allowed)

  // ── map travel mid-race = forfeit (server checks positions) ──
  const tEnd = await race("travel", async (rs) => {
    while (Date.now() < rs.goAt + 500) await sleep(50);
    b.send("tp", { x: rs.pin.x, y: B.y, z: rs.pin.z }); // "Go there" on the map
  });
  ok("travel: B forfeits, A wins, nobody paid", tEnd?.reason === "travel" && tEnd.by === b.sessionId && tEnd.winner === aSid && tEnd.pay.status === "short", JSON.stringify(tEnd && { reason: tEnd.reason, pay: tEnd.pay }));
  await sleep(900);
  await backToA();
  await page.keyboard.press("Escape");

  // ── rock-paper-scissors by keys; the 2nd paid win in a row hits the per-pair daily cap (3) ──
  const rps = async (label) => {
    await sleep(5500);
    const from = bLog.length;
    await page.evaluate((to) => window.__gtChallenge.ask(to, "rps"), b.sessionId);
    const ri = await waitB((m) => m.k === "invite" && m.from === aSid, 8000, from);
    b.send("ch_reply", { id: ri?.id, yes: true });
    const rs = await waitB((m) => m.k === "start", 5000, from);
    ok(`${label}: starts`, rs?.game === "rps");
    let round = 0;
    const t0 = Date.now();
    while (!bLog.slice(from).some((m) => m.k === "end") && Date.now() - t0 < 40000) {
      const evs = bLog.slice(from).filter((m) => m.k === "event" && m.kind === "round").length;
      if (Date.now() > rs.goAt + 300 && evs === round && (round === 0 || Date.now() > bLog.slice(from).filter((m) => m.kind === "round").pop()._t + 2300)) {
        b.send("ch_pick", { move: "rock" });
        await page.keyboard.press("3"); // scissors
        round++;
      }
      await sleep(150);
    }
    return bLog.slice(from).find((m) => m.k === "end");
  };
  const p1 = await rps("rps 1");
  ok("rps 1: B wins 2–0 (rock beats scissors), paid 5", p1?.reason === "rounds" && p1.winner === b.sessionId && p1.pay.bux === 5 && p1.pay.status === "off", JSON.stringify(p1 && { rows: p1.rows, pay: p1.pay }));
  const a1 = (await waitA((s) => s.lastEnd?.gid === p1?.gid, 10000))?.lastEnd;
  ok("rps 1: A (loser) gets nothing", a1?.pay.status === "none");
  ok("rps 1: A's key presses (3 = scissors) reached the server", bLog.filter((m) => m.kind === "round").slice(-2).every((m) => m.picks[aSid] === "scissors"));
  await page.keyboard.press("Escape");
  const p2 = await rps("rps 2");
  ok("rps 2: B's 4th paid challenge vs A today → capped", p2?.winner === b.sessionId && p2.pay.status === "capped", JSON.stringify(p2?.pay));
  await page.keyboard.press("Escape");

  // ── block: B asks, A clicks "Block"; B's next ask is refused ──
  await sleep(5500);
  n0 = bLog.length;
  b.send("ch_ask", { to: aSid, game: "tag" });
  await waitA((s) => !!s.invite, 10000);
  await page.click(".gt-ch-inv [data-b]");
  ok("B told A passed (block)", !!(await waitB((m) => m.k === "declined", 5000, n0)));
  ok("A stored the block", await page.evaluate(() => JSON.parse(localStorage.getItem("gt_ch_blocks_v1") ?? "[]").length === 1));
  await sleep(5500);
  b.send("ch_ask", { to: aSid, game: "tag" });
  const bl = await waitB((m) => m.k === "refused", 4000, n0);
  ok("blocked: B's next challenge is refused", bl?.reason === "blocked", JSON.stringify(bl));
  await page.evaluate(() => { localStorage.removeItem("gt_ch_blocks_v1"); window.__gt.net.send("ch_blocks", { keys: [] }); });

  // ── disconnect mid-game ──
  await sleep(5500);
  n0 = bLog.length;
  await page.evaluate((to) => window.__gtChallenge.ask(to, "tag"), b.sessionId);
  const dInv = await waitB((m) => m.k === "invite", 8000, n0);
  b.send("ch_reply", { id: dInv?.id, yes: true });
  const ds = await waitB((m) => m.k === "start", 5000, n0);
  while (ds && Date.now() < ds.goAt + 1500) await sleep(100);
  b.leave(); // B's tab closes mid-game
  const dEnd = await waitA((s) => s.lastEnd && s.lastEnd.gid === ds?.gid, 10000);
  ok("disconnect: A wins by forfeit, no payout", dEnd?.lastEnd.reason === "left" && dEnd.lastEnd.winner === aSid && dEnd.lastEnd.pay.status === "short", JSON.stringify(dEnd?.lastEnd && { reason: dEnd.lastEnd.reason, pay: dEnd.lastEnd.pay }));
  ok("A's game UI cleared", !dEnd?.live && !dEnd?.strip);
  await page.screenshot({ path: out + "/challenge-left.png" });

  ok(`no page errors (${errors.length})`, errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  clearTimeout(kill);
  console.log(fails ? `FAIL (${fails})` : "PASS: challenges work end to end");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

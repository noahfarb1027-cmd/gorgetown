#!/usr/bin/env node
/**
 * Reconnect QA (P0.3: client/src/net.ts connect / scheduleRejoin, server/src/CampusRoom.ts onDrop → allowReconnection 20 s).
 * Two headless browser players (A and B, separate browser contexts) on a LOCAL game server; B's WebSocket is closed from
 * inside its page (a dropped connection, not a consented leave) and A watches:
 *   1. both join: each sees the other, the live count reads 2 on both HUDs
 *   2. drop B (joined > 5 s ago): the SDK resumes the same session; B is back for A within 20 s (same id, and B's moves
 *      reach A again), the count is 2 on both, and A holds exactly one remote (no ghost, no duplicate)
 *   3. drop B within 5 s of joining (the SDK's default minUptime would skip the resume and rejoin as a NEW session while
 *      the server still holds the old one): back within 20 s, count 2, the old session not left behind as a frozen copy
 *   4. reload B's page: the old tab leaves at once (a consented leave on pagehide, not a 20 s seat hold), then B is back
 *      as one player
 *   5. B with `?noreconnect`, dropped: it does NOT come back; A loses B once the server's 20 s seat hold runs out
 *      (count 1, no remotes); B's HUD stops claiming other players are online
 *
 * Usage (from the repo root):
 *   client: cd client && npx vite build -c vite.qa.config.ts --mode qa --outDir /var/tmp/rc_dist
 *           npx vite preview -c vite.qa.config.ts --outDir /var/tmp/rc_dist --port 4941 --strictPort --host 127.0.0.1
 *   node scripts/qa/reconnect.cjs [base=http://127.0.0.1:4941] [--ws=ws://127.0.0.1:4943]
 * Without --ws the script starts its own game server (cd server && npx tsx src/index.ts, open world allowed, no
 * Supabase) on the first free port in 4942–4949 and stops it at the end. The page is pointed at it with `?server=`
 * (dev / QA builds only: net.ts serverUrl). Headless WebGL runs at ~2 fps, so every step waits on a condition.
 */
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const net = require("net");
const path = require("path");

const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) || "http://127.0.0.1:4941").replace(/\/$/, "");
let WS = (args.find((a) => a.startsWith("--ws=")) || "").slice(5);
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (k, v, x = "") => { console.log(`${v ? "✓" : "✗"} ${k}${x ? "  — " + x : ""}  [${Math.round((Date.now() - T0) / 1000)} s]`); if (!v) fails++; return !!v; };

const free = (port) => new Promise((res) => { const s = net.createServer().once("error", () => res(false)).once("listening", () => s.close(() => res(true))).listen(port, "127.0.0.1"); });
let server = null; const serverLog = [];
async function startServer() {
  let port = 0;
  for (let p = 4942; p <= 4949; p++) if (await free(p)) { port = p; break; }
  if (!port) throw new Error("no free port in 4942–4949 for the game server");
  const env = { ...process.env, PORT: String(port), ALLOW_GUESTS: "1" };
  delete env.SUPABASE_URL; // local: open world only, no Story tokens
  server = spawn("npx", ["tsx", "src/index.ts"], { cwd: path.join(__dirname, "../../server"), env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const onData = (d) => { for (const l of String(d).split("\n")) if (l.trim()) serverLog.push(l); };
  server.stdout.on("data", onData); server.stderr.on("data", onData);
  const t = Date.now();
  while (!serverLog.some((l) => /Gorge Town server on/.test(l))) {
    if (Date.now() - t > 60000 || server.exitCode !== null) throw new Error("game server did not start:\n" + serverLog.join("\n"));
    await sleep(200);
  }
  return `ws://127.0.0.1:${port}`;
}
function stopServer() { if (server && server.exitCode === null) { try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill("SIGTERM"); } } }

/** Poll an in-page condition (a function of the page's net state) until it holds or ms runs out; returns the last state. */
async function until(page, pred, ms) {
  const t = Date.now(); let s;
  while (Date.now() - t < ms) { s = await state(page).catch(() => null); if (s && pred(s)) return { s, ms: Date.now() - t, ok: true }; await sleep(250); }
  return { s, ms: Date.now() - t, ok: false };
}
const state = (page) => page.evaluate(() => {
  const n = window.__gt?.net; if (!n) return null;
  const r = n.room, P = window.__gt.player.pos;
  return {
    sid: r?.sessionId ?? "", open: !!r && r.connection?.transport?.ws?.readyState === 1,
    remotes: [...n.remotes.entries()].map(([id, x]) => ({ id, name: x.name, x: x.avatar.root.position.x, z: x.avatar.root.position.z })),
    online: n.online, hud: document.querySelector("[data-on]")?.textContent ?? "",
    roster: r?.state?.roster ? [...r.state.roster.keys()] : [], x: P.x, z: P.z,
  };
});
/** Close the page's game-server sockets the way a network drop would look to the SDK (no consented leave). */
const dropSocket = (page) => page.evaluate((ws) => {
  let n = 0;
  for (const s of window.__qaSockets) if (s.url.startsWith(ws) && s.readyState <= 1) { s.close(); n++; }
  return n;
}, WS);

(async () => {
  if (!WS) WS = await startServer();
  console.log(`game server ${WS}${server ? " (started here)" : ""}, client ${base}`);
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors = [];
  async function player(label, extra = "") {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
    await ctx.addInitScript(() => {
      // every WebSocket the page opens, so the test can drop one from inside the page
      const W = window.WebSocket; window.__qaSockets = [];
      window.WebSocket = class extends W { constructor(...a) { super(...a); window.__qaSockets.push(this); } };
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
    page.__label = label; page.__logs = [];
    page.on("console", (m) => { const t = m.text(); if (/\[net\]|Colyseus/.test(t)) page.__logs.push(t); });
    await go(page, extra);
    return page;
  }
  async function go(page, extra) {
    await page.goto(`${base}/?q=low&hour=14&intro=0&life=0&enc=0&story=0&server=${encodeURIComponent(WS)}${extra}`, { timeout: 180000 });
    // first visit: the landing card ("Are you at Cornell?") → No = the open world (anonymous; a returning visit skips it)
    await page.waitForFunction(() => window.__gt || document.querySelector("button#no"), null, { timeout: 180000 });
    if (!(await page.evaluate(() => !!window.__gt))) await page.click("button#no");
    const j = await until(page, (s) => s.sid && s.open, 180000);
    if (!j.ok) throw new Error(`${page.__label} never joined the server`);
    return j.s.sid;
  }
  const tpNear = (page, other) => page.evaluate(([x, z]) => window.__gt.tp(x + 2, z + 2), [other.x, other.z]);
  /** A sees exactly B (one remote, id sid), counts 2 on A's and B's HUDs and in the server roster. */
  const together = (sidB) => (s) => s.remotes.length === 1 && s.remotes[0].id === sidB() && s.online === 2 && s.hud === "2" && s.roster.length === 2;

  const A = await player("A");
  let sA = await state(A);
  const B = await player("B");
  await tpNear(B, sA);
  let sidB = (await state(B)).sid;
  // ── 1. both in ──
  let w = await until(A, together(() => sidB), 60000);
  ok("1. A sees B, live count 2 on A", w.ok, JSON.stringify(w.s));
  w = await until(B, (s) => s.remotes.length === 1 && s.remotes[0].id === sA.sid && s.hud === "2", 60000);
  ok("1. B sees A, live count 2 on B", w.ok, JSON.stringify(w.s));

  // ── 2. drop B after the SDK's 5 s minimum uptime: resume ──
  await sleep(6000);
  const n = await dropSocket(B);
  ok("2. B's socket closed from inside the page", n >= 1, `${n} socket(s)`);
  const tDrop = Date.now();
  w = await until(B, (s) => s.open && s.sid, 25000);
  ok("2. B is connected again within 20 s", w.ok && Date.now() - tDrop <= 20000, `${((Date.now() - tDrop) / 1000).toFixed(1)} s, session ${w.s?.sid === sidB ? "resumed (same id)" : "NEW " + w.s?.sid}`);
  sidB = w.s?.sid || sidB;
  w = await until(A, together(() => sidB), 20000);
  ok("2. A: exactly one remote (B), count 2, roster 2", w.ok, JSON.stringify(w.s));
  w = await until(B, (s) => s.hud === "2" && s.remotes.length === 1, 20000);
  ok("2. B: count 2 and sees A again", w.ok, JSON.stringify(w.s));
  // B's moves reach A again (the seat is live, not a frozen body)
  const bx = (await state(B)).x;
  await B.evaluate(() => { const P = window.__gt.player.pos; window.__gt.tp(P.x + 8, P.z); });
  w = await until(A, (s) => s.remotes.length === 1 && Math.abs(s.remotes[0].x - (bx + 8)) < 1.5, 20000);
  ok("2. B's moves after the resume reach A", w.ok, JSON.stringify(w.s?.remotes));

  // ── 3. drop B within 5 s of joining: no resume, a fresh join as a new session ──
  sidB = await go(B, "");
  await tpNear(B, await state(A));
  const oldB = sidB;
  await dropSocket(B);
  const t3 = Date.now();
  w = await until(B, (s) => s.open && s.sid, 25000);
  sidB = w.s?.sid || sidB;
  ok("3. early drop: B is back within 20 s", w.ok && Date.now() - t3 <= 20000, `${((Date.now() - t3) / 1000).toFixed(1)} s, session ${sidB === oldB ? "resumed" : "new"}`);
  await tpNear(B, await state(A));
  w = await until(A, together(() => sidB), 8000);
  ok("3. A: one remote (the new B), count 2, no ghost of the old session", w.ok, JSON.stringify(w.s));

  // ── 4. reload B: the old tab's session must not linger as a ghost ──
  // (a headless reload takes longer than the 20 s hold, so the ghost shows as A keeping the old B after the tab is gone)
  await sleep(6000);
  const reload = go(B, "");
  w = await until(A, (s) => s.remotes.length === 0 && s.online === 1 && s.roster.length === 1, 8000);
  ok("4. reload: the old tab leaves at once (A drops it within 8 s, count 1; no 20 s seat hold)", w.ok, `${(w.ms / 1000).toFixed(1)} s ${JSON.stringify(w.s)}`);
  sidB = await reload;
  await tpNear(B, await state(A));
  w = await until(A, together(() => sidB), 30000);
  ok("4. reload: A holds one remote (the new B), count 2", w.ok, JSON.stringify(w.s));

  // ── 5. ?noreconnect: dropped stays dropped ──
  sidB = await go(B, "&noreconnect");
  await tpNear(B, await state(A));
  w = await until(A, together(() => sidB), 30000);
  ok("5. noreconnect: B in, A sees it (count 2)", w.ok, JSON.stringify(w.s));
  await sleep(6000);
  await dropSocket(B);
  const t5 = Date.now();
  w = await until(A, (s) => s.remotes.length === 0 && s.online === 1 && s.hud === "1" && s.roster.length === 1, 30000);
  ok("5. A loses B once the 20 s seat hold ends (count 1, no remotes)", w.ok, `${((Date.now() - t5) / 1000).toFixed(1)} s ${JSON.stringify(w.s)}`);
  await sleep(Math.max(0, 25000 - (Date.now() - t5)));
  const sB = await state(B);
  ok("5. B did not come back (no room, no new session) after 25 s", !sB.sid && !sB.open, JSON.stringify(sB));
  ok("5. B's HUD no longer counts A (reads 1: just B)", sB.hud === "1" && sB.remotes.length === 0, `hud "${sB.hud}"`);
  sA = await state(A);
  ok("5. and A still has no ghost of B", sA.remotes.length === 0 && sA.online === 1, JSON.stringify(sA));

  ok("no page errors", errors.length === 0, errors.slice(0, 5).join(" | "));
  if (fails) {
    console.log("\n--- B console (net) ---\n" + B.__logs.slice(-30).join("\n"));
    console.log("--- server ---\n" + serverLog.filter((l) => /join|drop|reconnect|kick|leave|FATAL/.test(l)).slice(-30).join("\n"));
  }
  await browser.close();
  stopServer();
  console.log(fails ? `\n${fails} FAILED` : "\nall passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("✗ crashed:", e); stopServer(); process.exit(1); });

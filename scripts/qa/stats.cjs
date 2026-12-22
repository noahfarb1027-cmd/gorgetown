#!/usr/bin/env node
/**
 * The live player count (server/src/stats.ts GET /stats, client/src/ui/live.ts) against a LOCAL game server and a
 * production-like build (see scripts/qa/modes.cjs for the server / build / preview commands). Also run the unit checks:
 * cd server && npx tsx src/stats.test.ts
 *   - two anonymous (open-world) SDK clients connect → online reads 2, today counts both; no personal data in the body
 *   - CORS: the game's origins only; per-IP rate limit
 *   - the landing card ("Are you at Cornell?") shows "● 2 playing now"; with everyone gone it leads with "played today"
 *   - when /stats fails, the line is hidden (no placeholder numbers)
 * Usage: node scripts/qa/stats.cjs [base=http://127.0.0.1:4590] [ws=ws://localhost:2567]
 */
const { chromium } = require("playwright");
const { Client } = require("@colyseus/sdk");
const path = require("path");
const base = (process.argv[2] || "http://127.0.0.1:4590").replace(/\/$/, "");
const WS = process.argv[3] || "ws://localhost:2567", HTTP = WS.replace(/^ws/, "http") + "/stats";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (k, v, x = "") => { console.log(`${v ? "✓" : "✗"} ${k}${x ? "  — " + x : ""}`); if (!v) fails++; };
const get = (origin) => fetch(HTTP, { headers: origin ? { Origin: origin } : {} });
const until = async (pred, ms = 20000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await (await get()).json(); if (pred(v)) return v; await sleep(3000); } return v; };

(async () => {
  const before = await (await get()).json();
  const a = await new Client(WS).joinOrCreate("campus", { name: "Stat One", x: 0, z: 0 });
  const b = await new Client(WS).joinOrCreate("campus", { name: "Stat Two", x: 3, z: 0 });
  for (const c of [a, b]) for (const t of ["ch", "snow", "trivia", "say", "dragon", "market", "dorm", "correct"]) c.onMessage(t, () => {});
  const s = await until((v) => v.online >= before.online + 2);
  ok(`two anonymous clients: online ${before.online} → ${s.online}`, s.online === before.online + 2);
  ok(`today counts them (${before.today} → ${s.today})`, s.today >= before.today + 2);
  ok("the body is just the numbers (online, today, updatedAt)", Object.keys(s).sort().join() === "online,today,updatedAt" && !JSON.stringify(s).includes("Stat"));
  const r1 = await get("https://gorgetown.vercel.app"), r2 = await get("https://evil.example.com");
  ok("CORS: the game's origin is allowed, others aren't", r1.headers.get("access-control-allow-origin") === "https://gorgetown.vercel.app" && !r2.headers.get("access-control-allow-origin"));

  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  const page = await ctx.newPage();
  const sockets = []; page.on("websocket", (w) => sockets.push(w.url()));
  await page.goto(`${base}/?q=low&hour=14&intro=0`, { timeout: 120000 });
  await page.waitForSelector("#yes", { timeout: 120000 });
  const line = await page.waitForFunction(() => { const e = document.querySelector(".gt-live"); return e && !e.hidden && e.textContent; }, null, { timeout: 30000 }).then((h) => h.jsonValue()).catch(() => null);
  ok(`landing card: the live line ("${line}")`, new RegExp(`^${s.online} playing now`).test(line ?? ""));
  ok("…without opening a websocket", sockets.length === 0, sockets.join(", "));
  await page.screenshot({ path: path.join(require("./lib/docs.cjs").shotsDir("stats"), "modes-live-count.png") });
  // everyone leaves: online drops (cache ≤ 10 s, card refresh 20 s) → it leads with "today"
  a.leave(); b.leave();
  const after = await until((v) => v.online === before.online, 25000);
  if (after.online <= 1) {
    const l2 = await page.waitForFunction(() => /played today/.test(document.querySelector(".gt-live")?.textContent ?? ""), null, { timeout: 40000 }).then(() => page.textContent(".gt-live")).catch(() => null);
    ok(`with 0–1 online the line leads with today ("${l2}")`, !!l2 && !/playing now/.test(l2));
  } else console.log(`  (others are online (${after.online}): skipping the 0–1 check)`);
  // the endpoint fails: no line at all
  const p2 = await ctx.newPage();
  await p2.route("**/stats", (r) => r.abort());
  await p2.goto(`${base}/?q=low&hour=14&intro=0`, { timeout: 120000 });
  await p2.waitForSelector("#yes", { timeout: 120000 }); await sleep(8000);
  ok("/stats failing: the line is hidden, no placeholder", await p2.evaluate(() => { const e = document.querySelector(".gt-live"); return !e || (e.hidden && !/\d/.test(e.textContent)); }));
  // rate limit (30 a minute per IP)
  let n429 = 0; for (let i = 0; i < 35; i++) if ((await get()).status === 429) n429++;
  ok(`per-IP rate limit (${n429} of 35 refused)`, n429 >= 1);
  await browser.close();
  console.log(fails ? `\n${fails} FAILED` : "\nall passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("✗ crashed:", e); process.exit(1); });

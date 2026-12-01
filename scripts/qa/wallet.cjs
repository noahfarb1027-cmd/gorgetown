#!/usr/bin/env node
/**
 * Minigame wallet (client/src/activities/wallet.ts; server mirror supabase/migrations/0018_activity_diminishing.sql,
 * checked by scripts/qa/db/activity_pay.sql). Owner report: "it doesn't let you save Big Red Bux every time you win a
 * minigame." In the open world (on-device wallet), against a production-like build:
 *   - the same game won 8 times in a row: every win adds Bux (the first 6 an hour at full rate, then reduced, never 0),
 *     the outcome says what it would have paid in full, the HUD shows the new balance
 *   - a different game right after pays in full
 *   - reload: the balance and the bests are still there
 * The runs go through the game's own wallet (window.__gt.runner.wallet: start → finish, the same calls the results card
 * makes), with the session's clock moved back by the game's minimum duration so a run counts without waiting it out.
 * One real played-through run of each kind is in scripts/qa/open_world.cjs (The Prelim, Library Shelver: the card).
 * Usage: node scripts/qa/wallet.cjs [base=http://127.0.0.1:4840]
 */
const { chromium } = require("playwright");
const base = (process.argv[2] || "http://127.0.0.1:4840").replace(/\/$/, "");
let fails = 0;
const ok = (k, v, x = "") => { console.log(`${v ? "✓" : "✗"} ${k}${x ? "  — " + x : ""}`); if (!v) fails++; };

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await (await b.newContext({ viewport: { width: 1000, height: 640 } })).newPage();
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${base}/?q=low&hour=14&wx=clear&intro=0&life=0`, { timeout: 180000 });
  await p.waitForSelector("#no", { timeout: 180000 }); await p.click("#no");
  ok("open world: in the world", await p.waitForFunction(() => window.__gt?.runner?.wallet && window.__gt.extras, null, { timeout: 480000, polling: 1000 }).then(() => true).catch(() => false));
  /** One counted win of `key` (score) through the wallet; returns the outcome + the HUD's Bux. */
  const win = (key, score) => p.evaluate(async ([key, score]) => {
    // the fields the wallet reads (client/src/activities/games/<key>.ts): key, minDurationMs, maxScore, higherIsBetter
    const act = { prelim: { key, minDurationMs: 30000, maxScore: 1000, higherIsBetter: true }, shelver: { key, minDurationMs: 30000, maxScore: 2000, higherIsBetter: true } }[key];
    const w = window.__gt.runner.wallet, s = await w.start(act);
    s.startedAt -= act.minDurationMs + 1000; // the run "took" its minimum duration
    const o = await w.finish(act, s, { score, passed: true, display: String(score) }, act.minDurationMs + 500);
    window.__gt.hud.setBux(o.balance); // what main.ts onOutcome does after the results card
    return { ...o, hud: document.querySelector("[data-bux]")?.textContent ?? "" };
  }, [key, score]);
  const bal0 = await p.evaluate(() => window.__gt.runner.wallet.previewBalance());
  let last = bal0; const pays = [];
  for (let i = 1; i <= 8; i++) {
    const o = await win("prelim", 1000);
    pays.push(o.payout);
    ok(`The Prelim win ${i}: +${o.payout} (full ${o.full}) → ${o.balance}${o.payout < o.full ? " (reduced)" : ""}`, !o.rejected && o.payout > 0 && o.balance === last + o.payout && o.hud.replace(/\D/g, "") === String(o.balance), JSON.stringify({ rejected: o.rejected, hud: o.hud }));
    last = o.balance;
  }
  ok(`diminishing, never 0: ${pays.join(", ")}`, pays.slice(0, 6).every((v) => v === 160) && pays[6] === 80 && pays[7] === 40);
  const o2 = await win("shelver", 2000);
  ok(`a different game pays in full (+${o2.payout} of ${o2.full})`, o2.payout === o2.full && o2.payout > 0 && o2.balance === last + o2.payout);
  last = o2.balance;
  await p.reload({ timeout: 180000 });
  ok("reload: back in the open world", await p.waitForFunction(() => window.__gt?.runner?.wallet && window.__gt.extras, null, { timeout: 480000, polling: 1000 }).then(() => true).catch(() => false));
  await p.waitForTimeout(3000);
  const after = await p.evaluate(() => ({ bal: window.__gt.runner.wallet.previewBalance(), hud: document.querySelector("[data-bux]")?.textContent ?? "", runs: Object.keys(JSON.parse(localStorage.getItem("gt.preview.v1") ?? "{}").runs ?? {}) }));
  ok(`reload: balance kept (${after.bal}), HUD shows it, bests kept`, after.bal === last && after.hud.replace(/\D/g, "") === String(last) && after.runs.includes("prelim") && after.runs.includes("shelver"), JSON.stringify(after));
  ok("no page errors", !errors.length, errors.slice(0, 2).join(" | "));
  await b.close();
  console.log(fails ? `\n${fails} FAILED` : "\nall passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("✗ crashed:", e); process.exit(1); });

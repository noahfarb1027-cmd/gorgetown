#!/usr/bin/env node
/**
 * Trivia Night QA (docs/SPECS.md §13) — real Colyseus clients against a running server, no browser.
 *   cd server && TRIVIA_DEBUG=1 npx tsx src/index.ts &   then   node scripts/qa/trivia.cjs [ws://localhost:2567]
 * A and B stand in Willard Straight, C is a spectator on the far side of campus. A debug-starts a short round
 * (3 questions, 3 s each). Checks: presence is server-validated; questions carry no answer; A (right, fast) outscores
 * B (wrong, then right but slow); one answer per question; late answers refused; reveal + leaderboard ordering and
 * "your rank"; payouts 60/40 once — a second round the same night pays nothing.
 */
const path = require("path");
const fs = require("fs");
const { Client } = require(path.join(__dirname, "../../node_modules/@colyseus/sdk/build/index.cjs"));

const URL = process.argv[2] || process.env.GT_SERVER || "ws://localhost:2567";
const BANK = JSON.parse(fs.readFileSync(path.join(__dirname, "../../client/public/campus/trivia.json"), "utf8")).questions;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) failed++; };

async function join(name, x, z) {
  const c = new Client(URL);
  const room = await c.joinOrCreate("campus", { guestName: name, x, z });
  const log = [];
  room.onMessage("trivia", (m) => log.push({ ...m, rx: Date.now() }));
  for (const t of ["snow", "correct", "say"]) room.onMessage(t, () => {});
  return { room, log, id: room.sessionId };
}
const waitFor = async (log, pred, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const m = log.find(pred); if (m) return m; await sleep(5); }
  return null;
};
const correctIndex = (q) => {
  const src = BANK.find((b) => b.q === q.q && b.options.every((o) => q.options.includes(o)));
  return src ? q.options.indexOf(src.options[src.answer]) : -1;
};

(async () => {
  const A = await join("Alice", -110, 30); // Willard Straight (fac 2020)
  const B = await join("Bob", -118, 36);
  const C = await join("Carol", 400, 0); // far away: spectator
  await sleep(300);
  for (const P of [A, B, C]) P.room.send("trivia_join", {});
  ok(!!(await waitFor(C.log, (m) => m.k === "reject" && m.reason === "where", 1000)), "spectator outside Willard Straight is refused presence");
  const st = await waitFor(A.log, (m) => m.k === "status", 1000);
  ok(!!st && st.present === true, `A is present in Willard Straight (status phase=${st?.phase})`);
  if (st && st.phase !== "idle") { console.log("server already running a round; rerun later"); process.exit(2); }

  // keep presence alive like the real client (every 4 s)
  const keep = setInterval(() => { A.room.send("trivia_join", {}); B.room.send("trivia_join", {}); }, 4000);

  const round = async (label, firstRound) => {
    const t0 = Date.now();
    A.room.send("trivia_debug", { n: 3, questionMs: 3000, revealMs: 1000, leadMs: 500 });
    const lobby = await waitFor(C.log, (m) => m.k === "lobby" && m.rx >= t0, 1500);
    ok(!!lobby && lobby.debug && lobby.n === 3, `${label}: lobby broadcast reaches spectators too (n=${lobby?.n})`);
    const scoreA = [], scoreB = [];
    for (let i = 0; i < 3; i++) {
      const qa = await waitFor(A.log, (m) => m.k === "q" && m.i === i && m.rx >= t0, 4000);
      const qb = await waitFor(B.log, (m) => m.k === "q" && m.i === i && m.rx >= t0, 500);
      ok(!!qa && !!qb && Math.abs(qa.rx - qb.rx) < 100, `${label} Q${i + 1}: pushed to A and B simultaneously (Δ ${qa && qb ? Math.abs(qa.rx - qb.rx) : "?"} ms)`);
      if (!qa) break;
      if (firstRound && i === 0) {
        const keys = Object.keys(qa);
        ok(!keys.includes("answer") && !keys.includes("source") && qa.options.length === 4 && !JSON.stringify(qa).includes('"answer"'), `question message leaks no answer/source (keys: ${keys.filter((k) => k !== "rx").join(",")})`);
        ok(!C.log.some((m) => m.k === "q") && !!C.log.find((m) => m.k === "live" && m.i === 0), "spectator gets a 'live' notice, not the question");
      }
      const ans = correctIndex(qa);
      ok(ans >= 0, `${label} Q${i + 1}: matched to trivia.json`);
      const wrong = (ans + 1) % 4;
      // A: right, immediately. B: Q1 wrong; Q2 right after ~1.5 s; Q3 too late.
      A.room.send("trivia_answer", { i, choice: ans });
      if (i === 0) {
        B.room.send("trivia_answer", { i, choice: wrong });
        await sleep(80);
        A.room.send("trivia_answer", { i, choice: wrong }); // second answer: refused, score unchanged
        ok(!!(await waitFor(A.log, (m) => m.k === "reject" && m.reason === "dup" && m.rx >= qa.rx, 800)), `${label} Q1: second answer from A is refused (one answer per question)`);
        C.room.send("trivia_answer", { i, choice: ans });
        if (firstRound) ok(!!(await waitFor(C.log, (m) => m.k === "reject" && m.reason === "where" && m.rx >= qa.rx, 800)), "spectator's answer is refused");
      } else if (i === 1) {
        await sleep(1500);
        B.room.send("trivia_answer", { i, choice: ans });
      }
      const ra = await waitFor(A.log, (m) => m.k === "reveal" && m.i === i && m.rx >= qa.rx, 5000);
      const rb = await waitFor(B.log, (m) => m.k === "reveal" && m.i === i && m.rx >= qa.rx, 500);
      if (i === 2) {
        B.room.send("trivia_answer", { i, choice: ans });
        ok(!!(await waitFor(B.log, (m) => m.k === "reject" && m.reason === "late" && m.rx >= (ra?.rx ?? 0), 800)), `${label} Q3: an answer after the window is refused`);
      }
      ok(!!ra && ra.answer === ans && !!ra.source, `${label} Q${i + 1}: reveal has the right index (${ra?.answer}) + source "${ra?.source}"`);
      if (ra) scoreA.push(ra.you?.gained ?? 0);
      if (rb) scoreB.push(rb.you?.gained ?? 0);
      if (ra && rb && firstRound) {
        const top = ra.board.map((r) => r.id);
        if (i === 0) {
          ok(ra.you.right && ra.you.gained >= 140 && ra.you.gained <= 150, `Q1: A right & fast → ${ra.you.gained} pts (100 + speed bonus)`);
          ok(rb.you.right === false && rb.you.gained === 0 && rb.you.choice === wrong, `Q1: B wrong → 0 pts`);
          ok(top[0] === A.id && top[1] === B.id && ra.you.rank === 1 && rb.you.rank === 2, `Q1 leaderboard: A 1st, B 2nd (B sees rank ${rb.you.rank})`);
        }
        if (i === 1) ok(rb.you.gained >= 115 && rb.you.gained <= 128, `Q2: B right after ~1.5 s of 3 s → ${rb.you.gained} pts (≈125)`);
        ok(ra.board.every((r, k, a) => k === 0 || a[k - 1].score >= r.score), `${label} Q${i + 1}: board sorted by score (${ra.board.map((r) => `${r.name} ${r.score}`).join(", ")})`);
      }
    }
    const ea = await waitFor(A.log, (m) => m.k === "end" && m.rx >= t0, 4000);
    const eb = await waitFor(B.log, (m) => m.k === "end" && m.rx >= t0, 500);
    ok(!!ea && !!eb && ea.board[0].id === A.id && ea.you.rank === 1 && eb.you.rank === 2, `${label}: final standings A 1st (${ea?.you?.score}), B 2nd (${eb?.you?.score})`);
    ok(!!ea && ea.you.score === scoreA.reduce((s, x) => s + x, 0), `${label}: A's total equals the sum of per-question gains`);
    await sleep(500);
    const pa = A.log.filter((m) => m.k === "pay" && m.rx >= t0), pb = B.log.filter((m) => m.k === "pay" && m.rx >= t0), pc = C.log.filter((m) => m.k === "pay");
    return { pa, pb, pc };
  };

  const r1 = await round("round 1", true);
  ok(r1.pa.length === 1 && r1.pa[0].bux === 60 && r1.pa[0].place === 1, `round 1: A paid 60 Bux for 1st (${JSON.stringify(r1.pa.map((p) => p.bux))}, guest=${r1.pa[0]?.guest})`);
  ok(r1.pb.length === 1 && r1.pb[0].bux === 40 && r1.pb[0].place === 2, `round 1: B paid 40 Bux for 2nd (${JSON.stringify(r1.pb.map((p) => p.bux))})`);
  ok(r1.pc.length === 0, "round 1: spectator paid nothing");
  await sleep(2300); // server holds "done" for 2 s
  const r2 = await round("round 2", false);
  ok(r2.pa.length === 0 && r2.pb.length === 0, `round 2 (same night): no second payout (A ${r2.pa.length}, B ${r2.pb.length})`);

  clearInterval(keep);
  for (const P of [A, B, C]) P.room.leave();
  await sleep(200);
  console.log(failed ? `\n${failed} check(s) failed` : "\nall trivia checks passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

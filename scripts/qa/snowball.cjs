#!/usr/bin/env node
/**
 * Snowball fight QA (docs/SPECS.md §11) — two real Colyseus clients against a running server, no browser.
 *   cd server && npx tsx src/index.ts &   then   node scripts/qa/snowball.cjs [ws://localhost:2567]
 * Checks: throws outside the Arts Quad are rejected; A hits B three times → B is "out" for 10 s and can't throw;
 * B's throws are rejected while out; hit messages arrive ≤ 100 ms after the server decided them; the client
 * never reports hits (there is no message for it — a third client sends a forged "hit" and is dropped).
 */
const path = require("path");
const { Client } = require(path.join(__dirname, "../../node_modules/@colyseus/sdk/build/index.cjs"));

const URL = process.argv[2] || process.env.GT_SERVER || "ws://localhost:2567";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) failed++; };

async function join(name, x, z) {
  const c = new Client(URL);
  const room = await c.joinOrCreate("campus", { guestName: name, x, z });
  const log = [];
  room.onMessage("snow", (m) => log.push({ ...m, rx: Date.now() }));
  room.onMessage("correct", () => {});
  room.onMessage("say", () => {});
  return { room, log };
}
const waitFor = async (log, pred, ms = 2000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const m = log.find(pred); if (m) return m; await sleep(5); }
  return null;
};

(async () => {
  // Spawn both inside the quad lawn, 8 m apart north–south (z grows southward).
  const A = await join("Alice", -30, -300);
  const B = await join("Bob", -30, -292);
  await sleep(400);
  const a = A.room.sessionId, b = B.room.sessionId;
  const dir = { x: 0, y: 0.1, z: 1 }; // toward B, slight loft

  // 1) outside the zone → rejected
  A.room.send("tp", { x: 400, y: 0, z: 0 });
  await sleep(150);
  A.room.send("throw", { dir, power: 1 });
  ok(!!(await waitFor(A.log, (m) => m.k === "reject" && m.reason === "zone", 1000)), "throw outside the Arts Quad is rejected");
  await sleep(900); // tp rate limit is 800 ms
  A.room.send("tp", { x: -30, y: 0, z: -300 });
  await sleep(200);

  // 2) forged client hit report: the server has no handler for it, so the forger is dropped and nobody is hit
  const C = await join("Mallory", -30, -296);
  let cLeft = false; C.room.onLeave(() => { cLeft = true; });
  C.room.send("hit", { target: b, id: 1 });
  await sleep(300);
  ok(cLeft && !B.log.some((m) => m.k === "hit"), "forged client 'hit' message is refused (sender disconnected, no hit)");
  // and its body is gone at once: no 20 s reconnection seat for a client the server threw out (it stands between A and B)
  ok(!A.room.state.players?.has?.(C.room.sessionId), "the thrown-out forger leaves the world at once (no ghost in the line of fire)");

  // 3) three hits
  const lat = [], total = [], late = [];
  for (let i = 1; i <= 3; i++) {
    const sent = Date.now();
    A.room.send("throw", { dir, power: 1 });
    // rate limit: a second throw right behind the first is refused (sent at once: the first ball's ~0.5 s flight is as
    // long as the 500 ms throw gap, so a re-throw sent after its hit came back could be legal again)
    if (i === 1) A.room.send("throw", { dir, power: 1 });
    const th = await waitFor(B.log, (m) => m.k === "throw" && m.by === a && m.rx >= sent);
    const hit = th && (await waitFor(B.log, (m) => m.k === "hit" && m.id === th.id));
    ok(!!hit && hit.target === b && hit.hits === i, `throw ${i}: server reports hit on B (hits=${hit?.hits})`);
    if (hit) {
      lat.push(hit.rx - hit.t); total.push(hit.rx - sent);
      // ideal contact time from the broadcast arc (B stands at z = -292; 0.6 m hit radius)
      const tContact = (-292 - 0.6 - th.z) / th.vz;
      late.push(hit.rx - (th.t + tContact * 1000));
    }
    if (i === 1) ok(!!(await waitFor(A.log, (m) => m.k === "reject" && m.reason === "rate" && m.rx >= sent, 800)), "rapid re-throw is rate-limited");
    await sleep(650);
  }
  const out = await waitFor(B.log, (m) => m.k === "out" && m.target === b, 500);
  ok(!!out && Math.abs(out.until - Date.now() - 10000) < 2500, `B is out for ~10 s (until in ${out ? out.until - Date.now() : "?"} ms)`);
  const pay = await waitFor(A.log, (m) => m.k === "pay", 500);
  ok(!!pay && pay.bux === 20, `A earns a knockout payout (${pay ? pay.bux : 0} Bux, guest preview=${pay?.guest})`);
  const board = [...A.log].reverse().find((m) => m.k === "board");
  const rowA = board?.rows.find((r) => r.id === a), rowB = board?.rows.find((r) => r.id === b);
  ok(!!rowA && rowA.hits === 3 && rowA.kos === 1 && rowB?.taken === 3, `scoreboard (${board?.zone}): A hits=${rowA?.hits} kos=${rowA?.kos}, B taken=${rowB?.taken}`);

  // 4) while out: B can't throw, and A's balls pass through B
  B.room.send("throw", { dir: { x: 0, y: 0.1, z: -1 }, power: 1 });
  ok(!!(await waitFor(B.log, (m) => m.k === "reject" && m.reason === "out", 800)), "B's throw is rejected while out");
  const n0 = B.log.filter((m) => m.k === "hit").length;
  A.room.send("throw", { dir, power: 1 });
  await sleep(1200);
  ok(B.log.filter((m) => m.k === "hit").length === n0, "an out player can't be hit");

  // latency
  const max = Math.max(...lat);
  ok(lat.length === 3 && max <= 100, `server-decided hit → client receipt ≤ 100 ms (got ${lat.join(", ")} ms)`);
  const lateMax = Math.max(...late);
  ok(late.length === 3 && lateMax <= 100, `hit received ≤ 100 ms after the ball physically reaches B (got ${late.map(Math.round).join(", ")} ms)`);
  console.log(`      throw sent → hit received: ${total.join(", ")} ms (includes ~0.45 s of flight over 8 m)`);

  A.room.leave(); B.room.leave();
  await sleep(200);
  console.log(failed ? `\n${failed} check(s) failed` : "\nall snowball checks passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

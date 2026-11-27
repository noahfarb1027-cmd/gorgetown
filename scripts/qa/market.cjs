#!/usr/bin/env node
/**
 * Eco-Market QA (docs/SPECS.md §14) — real Colyseus clients against a running server, no browser.
 *   cd server && npx tsx src/index.ts &   then   node scripts/qa/market.cjs [ws://localhost:2567]
 * Guests (no Supabase): A claims 3 goose charms + a red scarf, B claims 500 Bux, C is a third guest for limits.
 * Checks: A lists 1 @ 100; B bids 90 (rests, no fill); B bids 100 (fills at 100; A gets 98 after the 2 % fee);
 * balances/inventories via server "account" messages; partial fill (A sells 2 @ 90 into B's 90 bid → 1 left resting,
 * then B lifts it at 95 and pays the resting 90); cancel (cancelled order releases escrow and can't be hit); can't
 * sell an item you don't own; can't bid more than your balance; self-trade refused; max open orders; rate limit;
 * book / summary / candles reflect the trades.
 */
const path = require("path");
const { Client } = require(path.join(__dirname, "../../node_modules/@colyseus/sdk/build/index.cjs"));

const URL = process.argv[2] || process.env.GT_SERVER || "ws://localhost:2567";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) failed++; };
const GOOSE = "charm_goose", SCARF = "scarf_red";
// Unique per run so a long-lived server's history from earlier runs doesn't confuse the price checks:
// guests' books are per-item, so use the run's own trades (filtered by time) for last-price checks.

async function join(name, claims) {
  const c = new Client(URL);
  const room = await c.joinOrCreate("campus", { guestName: name, x: 0, z: 0 });
  const log = [];
  room.onMessage("market", (m) => log.push({ ...m, rx: Date.now() }));
  for (const t of ["snow", "trivia", "correct", "say", "dragon"]) room.onMessage(t, () => {});
  const P = { room, log, id: room.sessionId, cid: 0 };
  P.send = (t, m) => room.send(t, m);
  P.place = (item, side, price, qty = 1) => { const cid = `${name}-${++P.cid}`; room.send("mkt_place", { cid, item, side, price, qty }); return cid; };
  P.cancel = (id) => { const cid = `${name}-${++P.cid}`; room.send("mkt_cancel", { cid, id }); return cid; };
  P.reply = (cid, ms = 1500) => waitFor(log, (m) => m.cid === cid && (m.k === "ack" || m.k === "reject" || m.k === "cancelled"), ms);
  P.account = () => [...log].reverse().find((m) => m.k === "account");
  P.mark = () => log.length;
  room.send("mkt_hello", claims);
  await waitFor(log, (m) => m.k === "account", 2000);
  return P;
}
const waitFor = async (log, pred, ms = 2000, from = 0) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const m = log.slice(from).find(pred); if (m) return m; await sleep(5); }
  return null;
};
/** Wait for the coalesced account push that follows a change (≤ 80 ms flush) and return the latest one. */
const settled = async (P, from) => { await waitFor(P.log, (m) => m.k === "account", 1500, from); await sleep(150); return P.account(); };

(async () => {
  const A = await join("Alice", { bux: 0, inv: { [GOOSE]: 3, [SCARF]: 1 } });
  const B = await join("Bob", { bux: 500, inv: {} });
  const hello = A.log.find((m) => m.k === "hello");
  ok(hello && hello.realm === "guest" && hello.feePct === 0.02, `guest session lands in the guest realm (fee ${hello?.feePct})`);
  ok(A.account()?.inv[GOOSE] === 3 && B.account()?.bux === 500, "claims accepted: A 3 goose charms, B 500 Bux");
  B.send("mkt_sub", { item: GOOSE });
  const t0 = Date.now();

  // 1) A lists 1 @ 100 → locks 1 unit
  let m = A.mark();
  let r = await A.reply(A.place(GOOSE, "sell", 100, 1));
  ok(r?.k === "ack" && r.order.left === 1, `A lists 1 goose @ 100 (order #${r?.order?.id})`);
  const askId = r?.order?.id;
  let acA = await settled(A, m);
  ok(acA.lockedInv[GOOSE] === 1 && acA.inv[GOOSE] === 3, `escrow: A's listed unit is locked (locked ${acA.lockedInv[GOOSE]}, owned ${acA.inv[GOOSE]})`);
  const bk = await waitFor(B.log, (x) => x.k === "book" && x.item === GOOSE && x.asks.length && x.asks[0][0] === 100, 1500);
  ok(!!bk, `B's book subscription shows the ask (asks ${JSON.stringify(bk?.asks)})`);

  // 2) B bids 90 → no fill, locks 90 Bux
  m = B.mark();
  r = await B.reply(B.place(GOOSE, "buy", 90, 1));
  ok(r?.k === "ack", "B bids 90 (below the ask)");
  const bid90 = r?.order?.id;
  await sleep(250);
  ok(!B.log.slice(m).some((x) => x.k === "fill") && !A.log.some((x) => x.k === "fill"), "no fill at 90 < 100");
  let acB = B.account();
  ok(acB.lockedBux === 90 && acB.bux === 500, `escrow: B's bid locks 90 Bux (locked ${acB.lockedBux}, balance ${acB.bux})`);

  // 3) B bids 100 → fills at 100, A receives 100 − 2 % fee
  const mA = A.mark(); m = B.mark();
  r = await B.reply(B.place(GOOSE, "buy", 100, 1));
  const fb = await waitFor(B.log, (x) => x.k === "fill", 1500, m);
  const fa = await waitFor(A.log, (x) => x.k === "fill", 1500, mA);
  ok(!!fb && fb.side === "buy" && fb.price === 100 && fb.qty === 1 && fb.bux === -100 && fb.left === 0 && fb.guest === true, `B's bid @100 fills: ${JSON.stringify(fb && { side: fb.side, price: fb.price, qty: fb.qty, bux: fb.bux })}`);
  ok(!!fa && fa.side === "sell" && fa.order === askId && fa.fee === 2 && fa.bux === 98 && fa.left === 0, `A's ask filled; fee ${fa?.fee} Bux (2 %), A receives ${fa?.bux}`);
  acA = await settled(A, mA); acB = await settled(B, m);
  ok(acA.bux === 98 && acA.inv[GOOSE] === 2 && !acA.lockedInv[GOOSE], `A after: ${acA.bux} Bux, ${acA.inv[GOOSE]} goose, none locked`);
  ok(acB.bux === 400 && acB.inv[GOOSE] === 1 && acB.lockedBux === 90, `B after: ${acB.bux} Bux, ${acB.inv[GOOSE]} goose, 90 still locked by the resting bid`);

  // 4) partial fill: A sells 2 @ 90 into B's resting 90 bid (qty 1) → 1 filled, 1 rests
  const mA2 = A.mark(); m = B.mark();
  r = await A.reply(A.place(GOOSE, "sell", 90, 2));
  const pa = await waitFor(A.log, (x) => x.k === "fill", 1500, mA2);
  const pb = await waitFor(B.log, (x) => x.k === "fill" && x.order === bid90, 1500, m);
  ok(r?.k === "ack" && !!pa && pa.qty === 1 && pa.left === 1 && pa.price === 90 && pa.fee === 2 && pa.bux === 88, `partial: A's 2 @ 90 fills 1 (left ${pa?.left}, +${pa?.bux} after fee ${pa?.fee})`);
  ok(!!pb && pb.qty === 1 && pb.left === 0 && pb.bux === -90, "partial: B's resting 90 bid is filled");
  const restId = r?.order?.id;
  await sleep(200);
  const mine = [...A.log].reverse().find((x) => x.k === "orders");
  ok(mine && mine.orders.length === 1 && mine.orders[0].id === restId && mine.orders[0].left === 1, `A's open orders: #${mine?.orders?.[0]?.id} with ${mine?.orders?.[0]?.left} left`);
  // B lifts the rest with a 95 bid → trades at the resting 90 (maker price); B's surplus escrow is released
  m = B.mark();
  r = await B.reply(B.place(GOOSE, "buy", 95, 1));
  const lift = await waitFor(B.log, (x) => x.k === "fill", 1500, m);
  ok(!!lift && lift.price === 90 && lift.bux === -90, `price improvement: B's 95 bid trades at the resting 90 (paid ${-lift?.bux})`);
  acA = await settled(A, mA2); acB = await settled(B, m);
  ok(acA.bux === 98 + 88 + 88 && (acA.inv[GOOSE] ?? 0) === 0, `A after partial+lift: ${acA.bux} Bux (98+88+88), ${acA.inv[GOOSE] ?? 0} goose`);
  ok(acB.bux === 400 - 90 - 90 && acB.inv[GOOSE] === 3 && acB.lockedBux === 0, `B after: ${acB.bux} Bux, ${acB.inv[GOOSE]} goose, nothing locked`);

  // 5) cancel: A lists the scarf, cancels; escrow released; B's crossing bid then rests unfilled
  m = A.mark();
  r = await A.reply(A.place(SCARF, "sell", 200, 1));
  const scarfId = r?.order?.id;
  await sleep(150);
  ok(A.account().lockedInv[SCARF] === 1, "scarf listed @ 200 and locked");
  const cr = await A.reply(A.cancel(scarfId));
  ok(cr?.k === "cancelled" && cr.id === scarfId && cr.reason === "user", `A cancels #${scarfId}`);
  await sleep(200);
  ok(!A.account().lockedInv[SCARF], "cancel releases the scarf's escrow");
  m = B.mark();
  r = await B.reply(B.place(SCARF, "buy", 200, 1));
  await sleep(300);
  ok(r?.k === "ack" && !B.log.slice(m).some((x) => x.k === "fill"), "a 200 bid after the cancel does not fill");
  const again = await A.reply(A.cancel(scarfId));
  ok(again?.k === "reject" && again.reason === "none", "cancelling an already-cancelled order is refused");
  await B.reply(B.cancel(r.order.id));

  // 6) can't sell what you don't own (never had it / already sold all units / more than unlocked)
  r = await A.reply(A.place("hat_bucket_olive", "sell", 50, 1));
  ok(r?.k === "reject" && r.reason === "own", `A can't list a hat she doesn't own (${r?.reason})`);
  r = await A.reply(A.place(GOOSE, "sell", 50, 1));
  ok(r?.k === "reject" && r.reason === "own", `A can't list goose charms she sold (${r?.reason} ${r?.detail})`);
  r = await A.reply(A.place("not_an_item", "sell", 50, 1));
  ok(r?.k === "reject" && r.reason === "item", "unknown item refused");

  // 7) can't bid more than your (unlocked) balance
  r = await B.reply(B.place(SCARF, "buy", 400, 1));
  ok(r?.k === "reject" && r.reason === "funds", `B (220 Bux) can't bid 400 (${r?.reason}: ${r?.detail})`);
  r = await B.reply(B.place(SCARF, "buy", 40, 10));
  ok(r?.k === "reject" && r.reason === "funds", "B can't bid 10 × 40 = 400 either");
  r = await B.reply(B.place(SCARF, "buy", 1.5, 1));
  ok(r?.k === "reject" && r.reason === "bad", "non-integer price refused");

  // 8) self-trade: B lists a goose @ 120 then bids 130 on the same item → refused
  r = await B.reply(B.place(GOOSE, "sell", 120, 1));
  const bAsk = r?.order?.id;
  r = await B.reply(B.place(GOOSE, "buy", 130, 1));
  ok(r?.k === "reject" && r.reason === "self", "B can't trade against his own ask");
  await B.reply(B.cancel(bAsk));

  // 9) book / summary / candles
  B.send("mkt_sub", { item: GOOSE });
  const book = await waitFor(B.log, (x) => x.k === "book" && x.item === GOOSE, 1500, B.mark());
  const mine3 = book && book.trades.filter((t) => t.t >= t0);
  ok(!!book && mine3.length === 3 && book.last === 90 && mine3.map((t) => t.p).join(",") === "100,90,90", `book trades this run: ${mine3?.map((t) => `${t.q}@${t.p}`).join(", ")}; last ${book?.last}`);
  ok(!!book && book.vol24 >= 3 && book.candles.length >= 1 && book.candles[book.candles.length - 1].l <= 90 && book.candles[book.candles.length - 1].h >= 100, `24 h volume ${book?.vol24}, candle ${JSON.stringify(book?.candles?.slice(-1)[0])}`);
  B.send("mkt_sub", { item: null });
  const sum = await waitFor(B.log, (x) => x.k === "summary", 1500, B.mark());
  const row = sum?.rows.find((x) => x.item === GOOSE);
  ok(!!row && row.last === 90 && row.vol24 >= 3 && sum.rows.length >= 20, `summary row: last ${row?.last}, 24h ${row?.chg24}, vol ${row?.vol24} (${sum?.rows?.length} items)`);

  // 10) max open orders + rate limit (fresh guest C)
  const C = await join("Carol", { bux: 1000, inv: {} });
  let acks = 0, maxRej = null;
  for (let i = 0; i < 11; i++) {
    const rr = await C.reply(C.place("glasses_round", "buy", 1 + i, 1));
    if (rr?.k === "ack") acks++; else if (rr?.reason === "max") maxRej = rr;
    await sleep(520); // stay under the rate limit
  }
  ok(acks === 10 && !!maxRej, `max open orders: 10 accepted, 11th refused (${maxRej?.detail})`);
  const cids = [];
  for (let i = 0; i < 16; i++) cids.push(C.cancel(999999)); // burst of 16 actions
  await sleep(500);
  const reps = cids.map((cid) => C.log.find((x) => x.cid === cid));
  const rated = reps.filter((x) => x?.reason === "rate").length, none = reps.filter((x) => x?.reason === "none").length;
  ok(rated >= 5 && none >= 8, `rate limit: burst of 16 → ${none} processed, ${rated} refused "rate"`);

  // guest orders vanish when the guest leaves
  await sleep(1200);
  C.room.leave();
  await sleep(400);
  B.send("mkt_sub", { item: "glasses_round" });
  const gb = await waitFor(B.log, (x) => x.k === "book" && x.item === "glasses_round", 1500, B.mark());
  ok(!!gb && gb.bids.length === 0, "a guest's orders are pulled when they leave");

  for (const P of [A, B]) P.room.leave();
  await sleep(200);
  console.log(failed ? `\n${failed} check(s) failed` : "\nall market checks passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

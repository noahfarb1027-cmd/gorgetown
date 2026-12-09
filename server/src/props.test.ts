/**
 * B6 property tests for the two places Bux move: the Eco-Market (market.ts, guest realm: no database) and Challenge
 * payouts (challenge.ts daily caps). Seeded random sessions; after every step the invariants must hold.
 * Market: balances / inventory never negative, escrow never above holdings, ≤ maxOpen open orders, order fields in range,
 * books sorted and never crossed, Bux conserved (balances + fees burnt = start) and items conserved.
 * Challenges: per New York day a player is paid at most CH_CAPS.perUserDay times and a pair at most perPairDay; the
 * caps reset the next day; open-world games are never paid; forfeits are never paid.
 * Run: cd server && npx tsx src/props.test.ts   (PROP_SEED=n to vary)
 */
import { freezeTime, rig, fakeClient, rng, pick, type FakeClient } from "./test_harness.js";
import { CampusRoom } from "./CampusRoom.js";
import { market } from "./market.js";
import { MARKET } from "../../shared/market.js";
import { CH_CAPS, nyDay } from "../../shared/challenge.js";
import { DEFAULT_LOOK } from "../../shared/config.js";

let fails = 0;
const ok = (k: string, v: boolean, d = "") => { console.info(`${v ? "✓" : "✗"} ${k}${d ? `  (${d})` : ""}`); if (!v) fails++; };
console.log = () => {}; console.warn = () => {};
freezeTime();
const SEED = Number(process.env.PROP_SEED) || 7;
const R = rng(SEED);

const room = new CampusRoom() as any;
const { handlers, clock } = rig(room);
room.onCreate();
const join = (c: FakeClient, x = 0, z = 0) => { room.clients.push(c); room.onJoin(c, { x, z, look: DEFAULT_LOOK }); };
const say = (type: string, c: FakeClient, m?: unknown) => handlers.get(type)!(c, m);

// ───────────────────────── market ─────────────────────────
{
  const M = market as any;
  const ITEMS = ["hoodie_lake", "hoodie_moss", "hoodie_sunset"];
  const traders = Array.from({ length: 6 }, (_, i) => fakeClient(`m${i}`, { userId: "", name: `T${i}`, guest: true }));
  for (const c of traders) {
    join(c, 100, 100);
    const inv: Record<string, number> = {}; for (const it of ITEMS) inv[it] = Math.floor(R() * 8);
    await say("mkt_hello", c, { bux: Math.floor(R() * 3000), inv });
  }
  const acct = (c: FakeClient) => M.bySession.get(c.sessionId);
  const total = () => { let bux = 0; const inv = new Map<string, number>(); for (const c of traders) { const a = acct(c); bux += a.bux; for (const [k, n] of a.inv) inv.set(k, (inv.get(k) ?? 0) + n); } return { bux, inv }; };
  const start = total();
  const feesBurnt = () => { let f = 0; for (const c of traders) for (const s of c.sent) if (s.type === "market" && s.msg?.k === "fill" && s.msg.side === "sell") f += s.msg.fee; return f; };

  function problems(): string[] {
    const bad: string[] = [];
    for (const c of traders) {
      const a = acct(c), lk = M.locked(a);
      if (!Number.isInteger(a.bux) || a.bux < 0) bad.push(`${c.sessionId} bux ${a.bux}`);
      for (const [k, n] of a.inv) if (!Number.isInteger(n) || n < 0) bad.push(`${c.sessionId} ${k} ${n}`);
      if (lk.bux > a.bux) bad.push(`${c.sessionId} locked bux ${lk.bux} > ${a.bux}`);
      for (const [k, n] of lk.inv) if (n > (a.inv.get(k) ?? 0)) bad.push(`${c.sessionId} locked ${k} ${n} > ${a.inv.get(k)}`);
      let open = 0; for (const o of M.orders.values()) if (o.owner === a.key) open++;
      if (open > MARKET.maxOpen) bad.push(`${c.sessionId} ${open} open orders`);
    }
    for (const o of M.orders.values()) if (!(o.left >= 1 && o.left <= o.qty && o.qty <= MARKET.maxQty && o.price >= MARKET.minPrice && o.price <= MARKET.maxPrice)) bad.push(`order ${o.id} ${o.price}x${o.left}/${o.qty}`);
    for (const b of M.books.values()) {
      for (let i = 1; i < b.bids.length; i++) if (b.bids[i].price > b.bids[i - 1].price) bad.push(`${b.item} bids unsorted`);
      for (let i = 1; i < b.asks.length; i++) if (b.asks[i].price < b.asks[i - 1].price) bad.push(`${b.item} asks unsorted`);
      if (b.bids.length && b.asks.length && b.bids[0].price >= b.asks[0].price) bad.push(`${b.item} crossed ${b.bids[0].price} ≥ ${b.asks[0].price}`);
      for (const o of [...b.bids, ...b.asks]) if (!M.orders.has(o.id)) bad.push(`${b.item} ghost order ${o.id}`);
    }
    const t = total();
    if (t.bux + feesBurnt() !== start.bux) bad.push(`bux not conserved: ${t.bux} + fees ${feesBurnt()} ≠ ${start.bux}`);
    for (const it of ITEMS) if ((t.inv.get(it) ?? 0) !== (start.inv.get(it) ?? 0)) bad.push(`${it} not conserved: ${t.inv.get(it)} ≠ ${start.inv.get(it)}`);
    return bad;
  }

  let bad: string[] = [], acks = 0, fills = 0;
  const STEPS = 3000;
  for (let i = 0; i < STEPS && !bad.length; i++) {
    const c = pick(R, traders), r = R();
    if (r < 0.75) say("mkt_place", c, { cid: `p${i}`, item: pick(R, ITEMS), side: R() < 0.5 ? "buy" : "sell", price: 1 + Math.floor(R() * (R() < 0.1 ? 3000 : 60)), qty: 1 + Math.floor(R() * MARKET.maxQty) });
    else if (r < 0.95) { const mine = [...M.orders.values()].filter((o: any) => o.owner === acct(c).key); say("mkt_cancel", c, { cid: `x${i}`, id: mine.length ? pick(R, mine).id : 1 + Math.floor(R() * 50) }); }
    else say("mkt_place", c, { cid: `j${i}`, item: pick(R, ITEMS), side: "sell", price: pick(R, [0, -5, 1.5, 100_001, NaN]), qty: pick(R, [0, 11, -1, 2.5]) });
    clock.advance(200 + Math.floor(R() * 400));
    bad = problems();
  }
  for (const c of traders) for (const s of c.sent) if (s.type === "market") { if (s.msg?.k === "ack") acks++; if (s.msg?.k === "fill") fills++; }
  ok(`market: invariants hold over ${STEPS} random place / cancel steps (${acks} orders, ${fills} fills)`, bad.length === 0 && acks > 200 && fills > 50, bad.slice(0, 5).join("; "));

  // maxOpen: resting orders that never cross, one account
  const c = traders[0];
  for (const o of [...M.orders.values()]) if (o.owner === acct(c).key) say("mkt_cancel", c, { id: o.id });
  clock.advance(10_000);
  acct(c).bux = 1_000_000; // guest claims are local-only; enough for a dozen bids
  const before = c.sent.length;
  for (let i = 0; i < MARKET.maxOpen + 3; i++) { say("mkt_place", c, { cid: `max${i}`, item: "hoodie_sunset", side: "buy", price: 1, qty: 1 }); clock.advance(600); }
  const got = c.sent.slice(before).filter((s) => s.type === "market");
  const myOpen = [...M.orders.values()].filter((o: any) => o.owner === acct(c).key).length;
  ok(`market: ${MARKET.maxOpen} open orders max (the rest refused "max")`, myOpen === MARKET.maxOpen && got.filter((s) => s.msg.k === "reject" && s.msg.reason === "max").length === 3, `open ${myOpen}`);
  // a buy above the unlocked balance and a sell above the unlocked stock are refused
  acct(c).bux = 10; say("mkt_place", traders[1], {}); // (junk from another trader in between)
  for (const o of [...M.orders.values()]) if (o.owner === acct(c).key) say("mkt_cancel", c, { id: o.id });
  clock.advance(10_000);
  const n0 = c.sent.length;
  say("mkt_place", c, { cid: "f", item: "hoodie_lake", side: "buy", price: 6, qty: 2 }); clock.advance(600);
  acct(c).inv.set("hoodie_lake", 3);
  say("mkt_place", c, { cid: "o", item: "hoodie_lake", side: "sell", price: 5, qty: 4 });
  const rj = c.sent.slice(n0).filter((s) => s.msg?.k === "reject").map((s) => s.msg.reason);
  ok("market: buys beyond the balance and sells beyond the stock are refused", rj.includes("funds") && rj.includes("own"), rj.join(","));
  for (const t of traders) room.onLeave(t);
  ok("market: guests' orders leave with them", M.orders.size === 0, `${M.orders.size} left`);
}

// ───────────────────────── challenge caps ─────────────────────────
{
  const H = room.challenge as any;
  const users = Array.from({ length: 6 }, (_, i) => fakeClient(`c${i}`, { userId: `user-${i}`, name: `P${i}`, guest: false }));
  const anons = [fakeClient("g0", { userId: "", name: "G0", guest: true }), fakeClient("g1", { userId: "", name: "G1", guest: true })];
  for (const c of [...users, ...anons]) join(c, -60, -60); // all on one spot, close enough to ask anyone

  type End = { day: string; uid: string; opp: string; status: string; game: string; reason: string };
  const ends: End[] = [];
  /** One full game between a and b; returns the end messages' pay statuses (a's, b's) or null if it never started. */
  function play(a: FakeClient, b: FakeClient, game: "rps" | "tag", quit = false) {
    clock.advance(6000); // ask gap + rate guard
    const na = a.sent.length, nb = b.sent.length;
    say("ch_ask", a, { to: b.sessionId, game });
    const inv = b.sent.slice(nb).find((s) => s.type === "ch" && s.msg?.k === "invite");
    if (!inv) return null;
    say("ch_reply", b, { id: inv.msg.id, yes: true });
    const day = nyDay();
    for (let t = 0; t < 4000; t++) {
      if (quit && t === 40) say("ch_quit", pick(R, [a, b]));
      if (game === "rps") { say("ch_pick", a, { move: pick(R, ["rock", "paper", "scissors"]) }); say("ch_pick", b, { move: pick(R, ["rock", "paper", "scissors"]) }); }
      clock.advance(100);
      const ea = a.sent.slice(na).find((s) => s.type === "ch" && s.msg?.k === "end"), eb = b.sent.slice(nb).find((s) => s.type === "ch" && s.msg?.k === "end");
      if (ea && eb) {
        for (const [c, e, o] of [[a, ea, b], [b, eb, a]] as const) ends.push({ day, uid: c.auth.userId, opp: o.auth.userId, status: e.msg.pay.status, game, reason: e.msg.reason });
        return [ea.msg.pay.status, eb.msg.pay.status];
      }
    }
    return null;
  }

  let started = 0;
  for (let i = 0; i < 90; i++) {
    const a = pick(R, users); let b = pick(R, users); while (b === a) b = pick(R, users);
    if (play(a, b, R() < 0.7 ? "rps" : "tag")) started++;
  }
  const paidCount = (pred: (e: End) => boolean) => ends.filter((e) => e.status === "off" && pred(e)).length; // "off": paid decision, no wallet locally
  const day1 = ends[0]?.day ?? "";
  let worstUser = 0, worstPair = 0;
  for (const u of users) {
    const uid = u.auth.userId;
    worstUser = Math.max(worstUser, paidCount((e) => e.day === day1 && e.uid === uid));
    for (const v of users) if (v !== u) worstPair = Math.max(worstPair, paidCount((e) => e.day === day1 && e.uid === uid && e.opp === v.auth.userId));
  }
  ok(`challenges: ${started}/90 games played to the end`, started >= 80);
  ok(`challenges: ≤ ${CH_CAPS.perUserDay} paid games per player per day (most: ${worstUser})`, worstUser <= CH_CAPS.perUserDay && worstUser > 0);
  ok(`challenges: ≤ ${CH_CAPS.perPairDay} paid games per pair per day (most: ${worstPair})`, worstPair <= CH_CAPS.perPairDay && worstPair > 0);
  ok("challenges: the caps were actually reached (some payouts capped)", ends.some((e) => e.status === "capped"));
  // next New York day: paid again
  clock.skip(24 * 3_600_000);
  const day2 = nyDay();
  let s2: string[] | null = null;
  for (let i = 0; i < 5 && !s2?.includes("off"); i++) s2 = play(users[0], users[1], "tag");
  ok("challenges: caps reset the next day", day2 !== day1 && !!s2?.includes("off"), `${day1} → ${day2}: ${s2}`);
  // open world: never paid; a forfeit: never paid
  const free = play(anons[0], anons[1], "tag");
  ok("challenges: open-world games are never paid", !!free && free.every((s) => s === "free"), String(free));
  const fq = play(users[2], users[3], "tag", true);
  ok("challenges: a forfeit pays nobody", !!fq && fq.every((s) => s === "short"), String(fq));
  ok("challenges: hub is idle after (no stuck games / invites)", H.games.size === 0 && H.inGame.size === 0 && H.invites.size === 0);
}

console.info(fails ? `✗ ${fails} check(s) failed (seed ${SEED})` : `✓ props: all checks passed (seed ${SEED})`);
process.exit(fails ? 1 : 0);

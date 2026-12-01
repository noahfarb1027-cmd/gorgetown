import type { Client, Room } from "colyseus";
import { COSMETIC_BY_ID, COSMETICS } from "../../shared/cosmetics.js";
import {
  MARKET, marketFee,
  type MarketMsg, type MktCandle, type MktOrder, type MktSummaryRow, type Realm, type RejectReason,
  type MktHelloMsg, type MktSubMsg, type MktPlaceMsg, type MktCancelMsg,
} from "../../shared/market.js";
import { loadEconomy, marketSettle, type Identity } from "./auth.js";

/**
 * Eco-Market Sim (docs/SPECS.md §14). One GLOBAL in-memory exchange (module singleton, shared by every CampusRoom
 * instance): an order book per (realm, item) with limit buy/sell orders, price-time priority matching at the resting
 * order's price, partial fills and cancels.
 *
 * Escrow: an open sell order locks the units it offers; an open buy order locks price × remaining qty Bux. A player can
 * never place an order that their unlocked balance/inventory doesn't cover, and every fill re-checks both sides.
 * Fee: marketFee() (2 %, ≥ 1 Bux) is taken from the seller's proceeds and destroyed (a Bux sink).
 *
 * Realms never match each other:
 *  - "live" (signed in): balances + inventory are loaded from Supabase; each fill is settled atomically by the
 *    service-role RPC market_settle() (0006_cosmetics.sql), which re-checks ownership and funds. Fill messages are only
 *    sent after the RPC succeeds; on failure the in-memory effects are rolled back and the failing side's order cancelled.
 *  - "guest" (open-world players: anonymous, client/src/mode.ts): the client CLAIMS its local preview balance/inventory in `mkt_hello` and applies fills to its own
 *    localStorage. TRUST CAVEAT: a guest can claim anything, so guest trades are cosmetic-only on local state — they
 *    never touch the real economy, and guests only ever trade with other guests.
 *
 * Not persisted (follow-up): open orders, trade history and candles live in memory and reset on server restart
 * (live trades are also logged to public.market_trades by market_settle, which a restart could replay from).
 */

interface Account {
  key: string; realm: Realm; userId: string; name: string;
  bux: number; inv: Map<string, number>;
  sessions: Set<Client>;
  tokens: number; tokT: number;
  loaded: boolean;
}
interface Order extends MktOrder { owner: string; realm: Realm }
interface Book { realm: Realm; item: string; bids: Order[]; asks: Order[]; trades: { p: number; q: number; t: number }[]; candles: MktCandle[] }

const isInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);
const DAY = 86_400_000;

class Market {
  private accounts = new Map<string, Account>();
  private bySession = new Map<string, Account>(); // sessionId → account
  private subs = new Map<string, string | null>(); // sessionId → subscribed item
  private clients = new Map<string, Client>(); // helloed sessions
  private books = new Map<string, Book>();
  private orders = new Map<number, Order>();
  private nextOrder = 1;
  private nextFill = 1;
  private dirtyBooks = new Set<string>();
  private dirtySummary = new Set<Realm>();
  private flushT: ReturnType<typeof setTimeout> | null = null;
  private settleQ: Promise<unknown> = Promise.resolve();
  private rooms = new WeakSet<Room>();

  /** Register the market's message handlers on a CampusRoom (idempotent per room). */
  attach(room: Room) {
    if (this.rooms.has(room)) return;
    this.rooms.add(room);
    room.onMessage("mkt_hello", (c: Client, m: MktHelloMsg) => { this.hello(c, m).catch((e) => console.error("[market] hello", e)); });
    room.onMessage("mkt_sub", (c: Client, m: MktSubMsg) => this.subscribe(c, m));
    room.onMessage("mkt_place", (c: Client, m: MktPlaceMsg) => this.place(c, m));
    room.onMessage("mkt_cancel", (c: Client, m: MktCancelMsg) => this.cancel(c, m));
    room.onMessage("mkt_mine", (c: Client) => { const a = this.bySession.get(c.sessionId); if (a) { this.sendAccount(a, c); this.sendOrders(a, c); } });
  }

  // ───────────────────────── sessions / accounts ─────────────────────────
  private async hello(c: Client, m: MktHelloMsg) {
    const id = c.auth as Identity | undefined;
    const live = !!id?.userId;
    const key = live ? `u:${id!.userId}` : `g:${c.sessionId}`;
    let a = this.accounts.get(key);
    if (!a) {
      a = { key, realm: live ? "live" : "guest", userId: id?.userId ?? "", name: id?.name ?? "Visitor", bux: 0, inv: new Map(), sessions: new Set(), tokens: MARKET.rateBurst, tokT: Date.now(), loaded: false };
      this.accounts.set(key, a);
    }
    a.sessions.add(c);
    this.bySession.set(c.sessionId, a);
    this.clients.set(c.sessionId, c);
    if (!this.subs.has(c.sessionId)) this.subs.set(c.sessionId, null);
    if (live) {
      const eco = await loadEconomy(a.userId);
      if (eco) { a.bux = eco.bux; a.inv = new Map(Object.entries(eco.inv)); a.loaded = true; }
    } else {
      // Open-world claims (see TRUST CAVEAT above): sanitised, never trusted beyond that player's own local state.
      a.bux = isInt(m?.bux) ? Math.min(10_000_000, Math.max(0, m.bux)) : 0;
      a.inv = new Map();
      if (m?.inv && typeof m.inv === "object") for (const [k, v] of Object.entries(m.inv)) if (COSMETIC_BY_ID.has(k) && isInt(v) && v > 0) a.inv.set(k, Math.min(50, v));
      a.loaded = true;
    }
    c.send("market", { k: "hello", realm: a.realm, feePct: MARKET.feePct, maxOpen: MARKET.maxOpen } satisfies MarketMsg);
    this.sendAccount(a, c);
    this.sendOrders(a, c);
    c.send("market", this.summary(a.realm));
    const it = this.subs.get(c.sessionId);
    if (it) c.send("market", this.bookMsg(this.book(a.realm, it)));
  }

  private subscribe(c: Client, m: MktSubMsg) {
    const a = this.bySession.get(c.sessionId);
    if (!a) return c.send("market", { k: "reject", reason: "hello" } satisfies MarketMsg);
    const item = m?.item && COSMETIC_BY_ID.has(m.item) ? m.item : null;
    this.subs.set(c.sessionId, item);
    if (item) c.send("market", this.bookMsg(this.book(a.realm, item)));
    else c.send("market", this.summary(a.realm));
  }

  leave(sessionId: string) {
    const a = this.bySession.get(sessionId);
    this.bySession.delete(sessionId); this.subs.delete(sessionId); this.clients.delete(sessionId);
    if (!a) return;
    for (const c of a.sessions) if (c.sessionId === sessionId) a.sessions.delete(c);
    if (a.realm === "guest" && a.sessions.size === 0) {
      // An open-world player's escrow only exists in their tab: pull their orders when they go.
      for (const o of [...this.orders.values()]) if (o.owner === a.key) this.removeOrder(o);
      this.accounts.delete(a.key);
    }
    // Signed-in players' orders stay on the book while they're away; market_settle re-checks funds/items at fill time.
  }

  // ───────────────────────── orders ─────────────────────────
  private reject(c: Client, reason: RejectReason, cid?: string, detail?: string) {
    c.send("market", { k: "reject", cid, reason, detail } satisfies MarketMsg);
  }

  private rate(a: Account) {
    const now = Date.now();
    a.tokens = Math.min(MARKET.rateBurst, a.tokens + ((now - a.tokT) / 1000) * MARKET.ratePerSec);
    a.tokT = now;
    if (a.tokens < 1) return false;
    a.tokens -= 1;
    return true;
  }

  private locked(a: Account) {
    let bux = 0; const inv = new Map<string, number>();
    for (const o of this.orders.values()) {
      if (o.owner !== a.key) continue;
      if (o.side === "buy") bux += o.price * o.left;
      else inv.set(o.item, (inv.get(o.item) ?? 0) + o.left);
    }
    return { bux, inv };
  }

  private place(c: Client, m: MktPlaceMsg) {
    const a = this.bySession.get(c.sessionId);
    const cid = typeof m?.cid === "string" ? m.cid.slice(0, 40) : undefined;
    if (!a || !a.loaded) return this.reject(c, "hello", cid);
    if (!this.rate(a)) return this.reject(c, "rate", cid);
    if (!m || typeof m.item !== "string" || !COSMETIC_BY_ID.has(m.item)) return this.reject(c, "item", cid);
    if ((m.side !== "buy" && m.side !== "sell") || !isInt(m.price) || !isInt(m.qty) || m.price < MARKET.minPrice || m.price > MARKET.maxPrice || m.qty < 1 || m.qty > MARKET.maxQty)
      return this.reject(c, "bad", cid);
    let open = 0; for (const o of this.orders.values()) if (o.owner === a.key) open++;
    if (open >= MARKET.maxOpen) return this.reject(c, "max", cid, `max ${MARKET.maxOpen} open orders`);
    const lk = this.locked(a);
    if (m.side === "buy" && m.price * m.qty > a.bux - lk.bux) return this.reject(c, "funds", cid, `available ${a.bux - lk.bux}`);
    if (m.side === "sell" && m.qty > (a.inv.get(m.item) ?? 0) - (lk.inv.get(m.item) ?? 0)) return this.reject(c, "own", cid, `available ${(a.inv.get(m.item) ?? 0) - (lk.inv.get(m.item) ?? 0)}`);
    const book = this.book(a.realm, m.item);
    const opp = m.side === "buy" ? book.asks : book.bids;
    if (opp.some((o) => o.owner === a.key && (m.side === "buy" ? o.price <= m.price : o.price >= m.price))) return this.reject(c, "self", cid, "would trade with your own order");

    const o: Order = { id: this.nextOrder++, item: m.item, side: m.side, price: m.price, qty: m.qty, left: m.qty, at: Date.now(), owner: a.key, realm: a.realm };
    this.orders.set(o.id, o);
    c.send("market", { k: "ack", cid, order: pub(o) } satisfies MarketMsg);
    this.match(book, o);
    if (o.left > 0) insert(m.side === "buy" ? book.bids : book.asks, o);
    else this.orders.delete(o.id);
    this.touch(book, a);
  }

  private cancel(c: Client, m: MktCancelMsg) {
    const a = this.bySession.get(c.sessionId);
    const cid = typeof m?.cid === "string" ? m.cid.slice(0, 40) : undefined;
    if (!a) return this.reject(c, "hello", cid);
    if (!this.rate(a)) return this.reject(c, "rate", cid);
    const o = isInt(m?.id) ? this.orders.get(m.id) : undefined;
    if (!o || o.owner !== a.key) return this.reject(c, "none", cid);
    this.removeOrder(o, "user", cid);
  }

  private removeOrder(o: Order, reason: "user" | "settle" | "leave" = "leave", cid?: string) {
    this.orders.delete(o.id);
    const book = this.book(o.realm, o.item);
    const side = o.side === "buy" ? book.bids : book.asks;
    const i = side.indexOf(o); if (i >= 0) side.splice(i, 1);
    const a = this.accounts.get(o.owner);
    if (a) { this.toAccount(a, { k: "cancelled", id: o.id, cid, reason }); this.touch(book, a); }
    else this.touch(book);
  }

  // ───────────────────────── matching ─────────────────────────
  private match(book: Book, o: Order) {
    const opp = o.side === "buy" ? book.asks : book.bids;
    while (o.left > 0 && opp.length) {
      const mk = opp[0];
      if (o.side === "buy" ? mk.price > o.price : mk.price < o.price) break;
      const buy = o.side === "buy" ? o : mk, sell = o.side === "buy" ? mk : o;
      const buyer = this.accounts.get(buy.owner), seller = this.accounts.get(sell.owner);
      const qty = Math.min(o.left, mk.left), price = mk.price;
      // Re-check escrow at fill time (balances can change outside the market, e.g. a shop purchase).
      if (!seller || (seller.inv.get(o.item) ?? 0) < qty) { this.dropFailed(sell, seller); if (sell === o) return; continue; }
      if (!buyer || buyer.bux < price * qty) { this.dropFailed(buy, buyer); if (buy === o) return; continue; }
      this.execute(book, buy, sell, buyer, seller, qty, price);
      if (mk.left === 0) { opp.shift(); this.orders.delete(mk.id); }
    }
  }

  private dropFailed(o: Order, a: Account | undefined) {
    if (this.orders.has(o.id)) this.removeOrder(o, "settle");
    o.left = 0;
    if (a) for (const c of a.sessions) this.reject(c, "settle", undefined, `order ${o.id} could no longer be covered`);
  }

  private execute(book: Book, buy: Order, sell: Order, buyer: Account, seller: Account, qty: number, price: number) {
    const cost = price * qty, fee = marketFee(price, qty), item = book.item;
    buy.left -= qty; sell.left -= qty;
    buyer.bux -= cost; seller.bux += cost - fee;
    buyer.inv.set(item, (buyer.inv.get(item) ?? 0) + qty);
    seller.inv.set(item, (seller.inv.get(item) ?? 0) - qty);
    const t = Date.now();
    const fills = (guest: boolean): [MarketMsg, MarketMsg] => [
      { k: "fill", fid: this.nextFill++, order: buy.id, item, side: "buy", price, qty, fee: 0, bux: -cost, left: buy.left, guest },
      { k: "fill", fid: this.nextFill++, order: sell.id, item, side: "sell", price, qty, fee, bux: cost - fee, left: sell.left, guest },
    ];
    if (book.realm === "guest") {
      const [fb, fs] = fills(true);
      this.record(book, price, qty, t);
      this.toAccount(buyer, fb); this.toAccount(seller, fs);
      this.touch(book, buyer); this.touch(book, seller);
      return;
    }
    // live: settle in the DB (serialised), then announce — or roll back.
    this.settleQ = this.settleQ.then(async () => {
      const r = await marketSettle({ buyer: buyer.userId, seller: seller.userId, item, qty, price }).catch((e) => ({ ok: false as const, error: String(e) }));
      if (r.ok) {
        buyer.bux = r.buyer_bux; seller.bux = r.seller_bux;
        const [fb, fs] = fills(false);
        this.record(book, price, qty, t);
        this.toAccount(buyer, fb); this.toAccount(seller, fs);
      } else {
        console.warn(`[market] settle failed ${item} ${qty}@${price}: ${r.error}`);
        buyer.bux += cost; seller.bux -= cost - fee;
        buyer.inv.set(item, (buyer.inv.get(item) ?? 0) - qty);
        seller.inv.set(item, (seller.inv.get(item) ?? 0) + qty);
        const bad = /seller|item/i.test(r.error) ? sell : buy;
        if (this.orders.has(bad.id)) this.removeOrder(bad, "settle");
        for (const a of [buyer, seller]) for (const c of a.sessions) this.reject(c, "settle", undefined, "trade could not be settled");
        // reload both from the DB so escrow checks use the truth
        for (const a of [buyer, seller]) { const eco = await loadEconomy(a.userId); if (eco) { a.bux = eco.bux; a.inv = new Map(Object.entries(eco.inv)); } }
      }
      this.touch(book, buyer); this.touch(book, seller);
    });
    this.touch(book, buyer); this.touch(book, seller);
  }

  // ───────────────────────── history ─────────────────────────
  private record(book: Book, p: number, q: number, t: number) {
    book.trades.push({ p, q, t });
    if (book.trades.length > 500) book.trades.splice(0, book.trades.length - 500);
    const bt = Math.floor(t / MARKET.bucketMs) * MARKET.bucketMs;
    let c = book.candles[book.candles.length - 1];
    if (!c || c.t !== bt) { c = { t: bt, o: p, h: p, l: p, c: p, v: 0 }; book.candles.push(c); }
    c.h = Math.max(c.h, p); c.l = Math.min(c.l, p); c.c = p; c.v += q;
    while (book.candles.length && book.candles[0].t < t - MARKET.historyMs) book.candles.shift();
    this.dirtySummary.add(book.realm);
  }

  private stats(book: Book) {
    const now = Date.now(), tr = book.trades;
    const last = tr.length ? tr[tr.length - 1].p : null;
    let ref: number | null = null, vol24 = 0;
    for (let i = tr.length - 1; i >= 0; i--) {
      if (tr[i].t < now - DAY) { ref = tr[i].p; break; }
      ref = tr[i].p; vol24 += tr[i].q; // oldest trade within 24 h (the 24 h open) unless an older one exists
    }
    const chg24 = last !== null && ref ? Math.round(((last - ref) / ref) * 10000) / 10000 : null;
    return { last, chg24, vol24 };
  }

  private summary(realm: Realm): MarketMsg {
    const rows: MktSummaryRow[] = COSMETICS.map((it) => {
      const b = this.books.get(`${realm}:${it.id}`);
      if (!b) return { item: it.id, last: null, chg24: null, vol24: 0, bid: null, ask: null };
      return { item: it.id, ...this.stats(b), bid: b.bids[0]?.price ?? null, ask: b.asks[0]?.price ?? null };
    });
    return { k: "summary", rows };
  }

  private bookMsg(b: Book): MarketMsg {
    const lv = (side: Order[]) => {
      const out: [number, number][] = [];
      for (const o of side) {
        const top = out[out.length - 1];
        if (top && top[0] === o.price) top[1] += o.left;
        else if (out.length < MARKET.depth) out.push([o.price, o.left]);
        else break;
      }
      return out;
    };
    return { k: "book", item: b.item, bids: lv(b.bids), asks: lv(b.asks), trades: b.trades.slice(-30), candles: b.candles.slice(-168), ...this.stats(b) };
  }

  private book(realm: Realm, item: string): Book {
    const k = `${realm}:${item}`;
    let b = this.books.get(k);
    if (!b) this.books.set(k, (b = { realm, item, bids: [], asks: [], trades: [], candles: [] }));
    return b;
  }

  // ───────────────────────── fan-out ─────────────────────────
  private toAccount(a: Account, m: MarketMsg) { for (const c of a.sessions) c.send("market", m); }
  private sendAccount(a: Account, c?: Client) {
    const lk = this.locked(a);
    const m: MarketMsg = { k: "account", bux: a.bux, lockedBux: lk.bux, inv: Object.fromEntries([...a.inv].filter(([, n]) => n > 0)), lockedInv: Object.fromEntries(lk.inv) };
    if (c) c.send("market", m); else this.toAccount(a, m);
  }
  private sendOrders(a: Account, c?: Client) {
    const orders = [...this.orders.values()].filter((o) => o.owner === a.key && o.left > 0).map(pub);
    const m: MarketMsg = { k: "orders", orders };
    if (c) c.send("market", m); else this.toAccount(a, m);
  }

  private dirtyAccounts = new Set<Account>();
  /** Coalesce book/summary/account pushes (≤ 1 per 80 ms). */
  private touch(book: Book, a?: Account) {
    this.dirtyBooks.add(`${book.realm}:${book.item}`);
    this.dirtySummary.add(book.realm);
    if (a) this.dirtyAccounts.add(a);
    this.flushT ??= setTimeout(() => this.flush(), 80);
  }
  private flush() {
    this.flushT = null;
    for (const a of this.dirtyAccounts) { this.sendAccount(a); this.sendOrders(a); }
    this.dirtyAccounts.clear();
    for (const k of this.dirtyBooks) {
      const b = this.books.get(k); if (!b) continue;
      const msg = this.bookMsg(b);
      for (const [sid, item] of this.subs) {
        if (item !== b.item) continue;
        const a = this.bySession.get(sid), c = this.clients.get(sid);
        if (a?.realm === b.realm && c) c.send("market", msg);
      }
    }
    this.dirtyBooks.clear();
    for (const realm of this.dirtySummary) {
      const msg = this.summary(realm);
      for (const [sid, c] of this.clients) if (this.bySession.get(sid)?.realm === realm) c.send("market", msg);
    }
    this.dirtySummary.clear();
  }
}

/** Price-time priority: bids high→low, asks low→high, earlier first within a price. */
function insert(side: Order[], o: Order) {
  const better = (x: Order) => (o.side === "buy" ? x.price < o.price : x.price > o.price);
  const i = side.findIndex(better);
  if (i < 0) side.push(o); else side.splice(i, 0, o);
}
const pub = (o: Order): MktOrder => ({ id: o.id, item: o.item, side: o.side, price: o.price, qty: o.qty, left: o.left, at: o.at });

/** The one exchange for the whole server (all CampusRoom instances). */
export const market = new Market();

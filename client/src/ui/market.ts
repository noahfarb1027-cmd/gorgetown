/**
 * Phone → Market (docs/SPECS.md §14, Eco-Market Sim). Players list cosmetics they own as limit orders; the game
 * server matches them (server/src/market.ts). Item list with last price + 24 h change, an item page with a small SVG
 * price chart, order-book depth, a limit buy/sell form and your open orders with cancel. No real money, no cash-out.
 */
import { GAME } from "../../../shared/config";
import { COSMETICS, COSMETIC_BY_ID, listed, type Cosmetic } from "../../../shared/cosmetics";
import { MARKET, marketFee, type MarketMsg, type MktOrder, type MktSummaryRow, type Realm, type RejectReason, type Side } from "../../../shared/market";
import type { Net } from "../net";
import type { Inventory } from "../progress/inventory";
import { itemIcon } from "./store";
import { track } from "../analytics";

export interface MarketHost {
  net: Net;
  inv: Inventory;
  toast(t: string, ms?: number): void;
  onBalance(n: number): void;
  preview(): boolean;
  /** Called after a fill changes what we own (to unequip something we sold). */
  onInventory(): void;
}

type BookMsg = Extract<MarketMsg, { k: "book" }>;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const name = (id: string) => COSMETIC_BY_ID.get(id)?.name ?? id;
const pct = (x: number | null) => (x === null ? "" : `${x > 0 ? "+" : ""}${(x * 100).toFixed(1)}%`);
const REASONS: Record<RejectReason, string> = {
  rate: "Slow down — too many orders at once.", bad: "Check the price and quantity.", item: "Unknown item.",
  own: "You don't have that many unlisted.", funds: "Not enough unlocked Bux for that bid.", max: `You already have ${MARKET.maxOpen} open orders.`,
  self: "That would trade with your own order.", none: "That order is already gone.", settle: "A trade couldn't be settled; the order was pulled.", hello: "Market is still connecting…",
};

export function createMarket(host: MarketHost) {
  let el: HTMLElement | null = null;
  let realm: Realm | null = null;
  let rows: MktSummaryRow[] = [];
  let book: BookMsg | null = null;
  let orders: MktOrder[] = [];
  let item: string | null = null;
  const form = { side: "buy" as Side, price: "", qty: "1" };
  let cidN = 0;

  const hello = () => {
    // open-world players claim their local preview state (cosmetic-only trust; the server sanitises it)
    host.net.marketHello(host.preview() ? { bux: host.inv.balance(), inv: host.inv.counts() } : {});
    host.net.marketSub(item);
  };

  host.net.onMarket((m) => {
    if (m.k === "hello") realm = m.realm;
    else if (m.k === "account") { host.inv.fromMarket(m); host.onBalance(host.inv.balance()); }
    else if (m.k === "summary") rows = m.rows;
    else if (m.k === "book") { if (m.item === item) book = m; }
    else if (m.k === "orders") orders = m.orders;
    else if (m.k === "ack") { track("market_order_placed", { side: m.order.side, item_id: m.order.item, price: m.order.price, quantity: m.order.qty, preview: host.preview() }); host.toast(`Order placed: ${m.order.side} ${m.order.qty} × ${name(m.order.item)} @ ${m.order.price}`); }
    else if (m.k === "cancelled") { if (m.reason !== "leave") host.toast(m.reason === "settle" ? "An order was pulled: it could no longer be covered." : "Order cancelled."); }
    else if (m.k === "reject") host.toast(REASONS[m.reason] ?? "Order refused.");
    else if (m.k === "fill") {
      if (m.guest) host.inv.applyGuestFill(m);
      host.onInventory();
      host.toast(m.side === "buy" ? `Bought ${m.qty} × ${name(m.item)} @ ${m.price} ${GAME.currencyShort}` : `Sold ${m.qty} × ${name(m.item)} @ ${m.price} · +${m.bux} ${GAME.currencyShort} after ${m.fee} fee`, 4500);
    }
    paint();
  });
  host.net.onRoom(() => { if (el?.isConnected) hello(); });

  // ───────────────────────── views ─────────────────────────
  function render(container: HTMLElement) {
    el = container;
    if (!host.net.room) { el.innerHTML = `<p class="ph-empty">The market needs the game server, and you're exploring solo right now.</p>`; return; }
    hello();
    skeleton();
  }
  function leave() { if (el) host.net.marketSub(null); el = null; }

  function skeleton() {
    if (!el) return;
    if (!item) {
      el.innerHTML = `<div data-sec="head"></div><div data-sec="mine"></div><div data-sec="list"></div>
        <p class="ph-s st-foot">Limit orders, matched by the server. ${Math.round(MARKET.feePct * 100)}% seller fee (removed from the economy). ${GAME.currency} have no cash value and can't be cashed out.</p>`;
    } else {
      const c = COSMETIC_BY_ID.get(item)!;
      el.innerHTML = `<button class="mk-back" data-back>← All items</button>
        <div class="mk-title">${itemIcon(c, 52)}<div><div class="ph-k">${esc(c.slot.toUpperCase())}${c.supply ? ` · NUMBERED ${c.supply}` : ""}</div><div class="st-t">${esc(c.name)}</div><div data-sec="px"></div></div></div>
        <div data-sec="chart"></div><div data-sec="depth"></div>
        <form class="mk-form" data-form>
          <div class="ph-seg mk-side"><button type="button" data-side="buy">Buy</button><button type="button" data-side="sell">Sell</button></div>
          <label>Price <input name="price" inputmode="numeric" pattern="[0-9]*" autocomplete="off" /></label>
          <label>Qty <input name="qty" inputmode="numeric" pattern="[0-9]*" autocomplete="off" /></label>
          <div class="mk-sum" data-sec="sum"></div>
          <button class="ph-go mk-place" type="submit">Place order</button>
        </form>
        <div data-sec="mine"></div><div data-sec="trades"></div>`;
      el.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => open(null);
      const f = el.querySelector<HTMLFormElement>("[data-form]")!;
      const price = f.elements.namedItem("price") as HTMLInputElement, qty = f.elements.namedItem("qty") as HTMLInputElement;
      if (!form.price) form.price = String(defaultPrice(c));
      price.value = form.price; qty.value = form.qty;
      price.oninput = () => { form.price = price.value.replace(/\D/g, ""); paintSum(); };
      qty.oninput = () => { form.qty = qty.value.replace(/\D/g, ""); paintSum(); };
      f.querySelectorAll<HTMLButtonElement>("[data-side]").forEach((b) => (b.onclick = () => { form.side = b.dataset.side as Side; form.price = String(defaultPrice(c)); price.value = form.price; paint(); }));
      f.onsubmit = (e) => {
        e.preventDefault();
        const p = Math.floor(Number(form.price)), q = Math.floor(Number(form.qty));
        if (!(p >= MARKET.minPrice) || !(q >= 1) || q > MARKET.maxQty) { host.toast(REASONS.bad); return; }
        host.net.marketPlace({ cid: `c${++cidN}`, item: c.id, side: form.side, price: p, qty: q });
      };
    }
    paint();
  }

  function open(id: string | null) {
    item = id; book = null; form.price = ""; form.qty = "1"; form.side = id && host.inv.count(id) - (host.inv.locked.inv[id] ?? 0) > 0 ? "sell" : "buy";
    host.net.marketSub(id);
    skeleton();
    el?.closest(".ph-body")?.scrollTo({ top: 0 });
  }

  function defaultPrice(c: Cosmetic) {
    const r = rows.find((x) => x.item === c.id);
    if (form.side === "buy") return r?.ask ?? r?.last ?? Math.round(c.price * 0.8);
    return r?.bid ?? r?.last ?? c.price;
  }

  const sec = (k: string) => el?.querySelector<HTMLElement>(`[data-sec="${k}"]`) ?? null;
  function paint() {
    if (!el?.isConnected) return;
    const head = sec("head");
    if (head) head.innerHTML = `<div class="st-bal"><span>Available</span><b>${host.inv.available().toLocaleString()}</b> <i>${GAME.currencyShort}${host.inv.locked.bux ? ` · ${host.inv.locked.bux} in bids` : ""}</i></div>
      ${realm === "guest" ? `<p class="ph-s">Open-world market: you trade with other open-world players, and trades only change this device's items.</p>` : ""}`;
    const list = sec("list");
    if (list) {
      const byId = new Map(rows.map((r) => [r.item, r]));
      const sorted = COSMETICS.filter((c) => listed(c, host.inv.count(c.id))).sort((a, b) => (byId.get(b.id)?.vol24 ?? 0) - (byId.get(a.id)?.vol24 ?? 0));
      list.innerHTML = `<div class="mk-lh"><span>Item</span><span>Last</span><span>24h</span></div>` + sorted.map((c) => {
        const r = byId.get(c.id), own = host.inv.count(c.id);
        const ch = r?.chg24 ?? null;
        return `<button class="mk-li" data-item="${c.id}">${itemIcon(c, 34)}<span class="mk-n">${esc(c.name)}<small>${own ? `You own ${own} · ` : ""}${r?.vol24 ? `${r.vol24} traded` : "no trades yet"}${r?.bid ? ` · bid ${r.bid}` : ""}${r?.ask ? ` · ask ${r.ask}` : ""}</small></span>
          <span class="mk-p">${r?.last ?? "—"}</span><span class="mk-c ${ch === null ? "" : ch >= 0 ? "up" : "dn"}">${ch === null ? "" : pct(ch)}</span></button>`;
      }).join("");
      list.querySelectorAll<HTMLButtonElement>("[data-item]").forEach((b) => (b.onclick = () => open(b.dataset.item!)));
    }
    const mine = sec("mine");
    if (mine) {
      const mo = orders.filter((o) => !item || o.item === item);
      mine.innerHTML = mo.length ? `<div class="ph-k mk-h">YOUR OPEN ORDERS</div>` + mo.map((o) => `
        <div class="mk-oo"><span class="mk-sd ${o.side}">${o.side}</span><span class="mk-n">${esc(name(o.item))}<small>${o.left} of ${o.qty} left @ ${o.price}</small></span><button class="mk-x" data-cancel="${o.id}">Cancel</button></div>`).join("") : "";
      mine.querySelectorAll<HTMLButtonElement>("[data-cancel]").forEach((b) => (b.onclick = () => host.net.marketCancel(Number(b.dataset.cancel), `x${++cidN}`)));
    }
    if (!item) return;
    const px = sec("px");
    if (px) px.innerHTML = book ? `<span class="mk-big">${book.last ?? "—"}</span> <span class="mk-c ${book.chg24 === null ? "" : book.chg24 >= 0 ? "up" : "dn"}">${pct(book.chg24)}</span> <span class="ph-s">· ${book.vol24} traded today</span>` : `<span class="ph-s">Loading…</span>`;
    const chart = sec("chart");
    if (chart) chart.innerHTML = chartSvg(book);
    const depth = sec("depth");
    if (depth && book) {
      const max = Math.max(1, ...book.bids.map((x) => x[1]), ...book.asks.map((x) => x[1]));
      const side = (lv: [number, number][], cls: string) => lv.length ? lv.map(([p, q]) => `<div class="mk-lv ${cls}"><i style="width:${Math.round((q / max) * 100)}%"></i><b>${p}</b><span>${q}</span></div>`).join("") : `<p class="ph-s">none</p>`;
      depth.innerHTML = `<div class="mk-depth"><div><div class="ph-k">BIDS</div>${side(book.bids, "bid")}</div><div><div class="ph-k">ASKS</div>${side(book.asks, "ask")}</div></div>`;
    }
    const trades = sec("trades");
    if (trades && book) trades.innerHTML = book.trades.length ? `<div class="ph-k mk-h">RECENT TRADES</div>` + book.trades.slice(-8).reverse().map((t) => `<div class="ph-led"><span>${new Date(t.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · ${t.q} unit${t.q > 1 ? "s" : ""}</span><b>${t.p}</b></div>`).join("") : "";
    el.querySelectorAll<HTMLButtonElement>("[data-side]").forEach((b) => b.classList.toggle("on", b.dataset.side === form.side));
    paintSum();
  }

  function paintSum() {
    const s = sec("sum"); if (!s || !item) return;
    const p = Math.floor(Number(form.price)) || 0, q = Math.floor(Number(form.qty)) || 0;
    const own = host.inv.count(item), listed = host.inv.locked.inv[item] ?? 0;
    const btn = el?.querySelector<HTMLButtonElement>(".mk-place");
    if (btn) { btn.textContent = form.side === "buy" ? "Place bid" : "List for sale"; btn.classList.toggle("sell", form.side === "sell"); }
    s.innerHTML = form.side === "buy"
      ? `Total <b>${(p * q).toLocaleString()}</b> ${GAME.currencyShort} held until filled or cancelled · ${host.inv.available().toLocaleString()} available`
      : `You own ${own}${listed ? ` (${listed} listed)` : ""} · receive <b>${p * q > 0 ? (p * q - marketFee(p, q)).toLocaleString() : 0}</b> after ${p * q > 0 ? marketFee(p, q) : 0} fee`;
  }

  return { render, leave, refresh: paint };
}

/** Tiny SVG line chart: hourly closes when there are a few candles, else the recent trades. */
function chartSvg(book: BookMsg | null): string {
  const W = 340, H = 120, P = 6;
  const pts = !book ? [] : book.candles.length >= 3 ? book.candles.map((c) => ({ t: c.t, p: c.c })) : book.trades.map((t) => ({ t: t.t, p: t.p }));
  if (pts.length < 2) return `<div class="mk-chart empty">${pts.length ? `One trade so far at ${pts[0].p}.` : "No trades yet. Be the first to set a price."}</div>`;
  const lo = Math.min(...pts.map((x) => x.p)), hi = Math.max(...pts.map((x) => x.p)), span = hi - lo || 1;
  const x = (i: number) => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = (p: number) => H - P - ((p - lo) / span) * (H - 2 * P - 12) - (hi === lo ? (H - 2 * P - 12) / 2 : 0);
  const line = pts.map((q, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(q.p).toFixed(1)}`).join("");
  const up = pts[pts.length - 1].p >= pts[0].p;
  const col = up ? "#2f6b3a" : "#b31b1b";
  return `<div class="mk-chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Price history">
    <path d="${line}L${x(pts.length - 1).toFixed(1)},${H}L${x(0).toFixed(1)},${H}Z" fill="${col}" opacity=".09"/>
    <path d="${line}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    <circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(pts[pts.length - 1].p).toFixed(1)}" r="3" fill="${col}"/></svg>
    <div class="mk-ax"><span>${book!.candles.length >= 3 ? "hourly closes" : `last ${pts.length} trades`}</span><span>${lo} – ${hi}</span></div></div>`;
}

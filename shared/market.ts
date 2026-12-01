// Eco-Market Sim (docs/SPECS.md §14): constants + wire format shared by the client (UI) and the server (matching).
// Players list cosmetics they own (shared/cosmetics.ts) as limit orders; the server matches them (price-time
// priority). Bux are in-game only: no real money, no cash-out.

export const MARKET = {
  feePct: 0.02, // charged to the seller on every fill, removed from the economy (Bux sink)
  maxOpen: 10, // open orders per player
  maxQty: 10, // units per order
  minPrice: 1,
  maxPrice: 100_000,
  rateBurst: 10, // place/cancel actions: token bucket of 10…
  ratePerSec: 2, // …refilling at 2 per second
  bucketMs: 3_600_000, // OHLC candle size (1 h)
  historyMs: 7 * 86_400_000, // candles kept
  depth: 8, // price levels per side sent in a book snapshot
} as const;

/** Bux the seller pays on a fill of `qty` at `price` (≥ 1). Mirrored by market_settle() in 0006_cosmetics.sql. */
export const marketFee = (price: number, qty: number) => Math.max(1, Math.round(price * qty * MARKET.feePct));

export type Side = "buy" | "sell";
/** "live" = Story players (signed in, Supabase economy), "guest" = open-world players (anonymous, local preview state; wire name kept). The two never match. */
export type Realm = "live" | "guest";

export interface MktOrder { id: number; item: string; side: Side; price: number; qty: number; left: number; at: number }
export interface MktCandle { t: number; o: number; h: number; l: number; c: number; v: number }
export interface MktSummaryRow { item: string; last: number | null; chg24: number | null; vol24: number; bid: number | null; ask: number | null }
export type RejectReason =
  | "rate" | "bad" | "item" | "own" | "funds" | "max" | "self" | "none" | "settle" | "hello";

/** Server → client on the "market" channel. */
export type MarketMsg =
  | { k: "hello"; realm: Realm; feePct: number; maxOpen: number }
  | { k: "account"; bux: number; lockedBux: number; inv: Record<string, number>; lockedInv: Record<string, number> }
  | { k: "summary"; rows: MktSummaryRow[] }
  | { k: "book"; item: string; bids: [number, number][]; asks: [number, number][]; trades: { p: number; q: number; t: number }[]; candles: MktCandle[]; last: number | null; chg24: number | null; vol24: number }
  | { k: "orders"; orders: MktOrder[] }
  | { k: "ack"; cid?: string; order: MktOrder }
  | { k: "cancelled"; id: number; cid?: string; reason?: "user" | "settle" | "leave" }
  /** You traded. bux = your balance change (buyer: −price·qty; seller: +price·qty − fee). guest = apply to local preview state. */
  | { k: "fill"; fid: number; order: number; item: string; side: Side; price: number; qty: number; fee: number; bux: number; left: number; guest: boolean }
  | { k: "reject"; cid?: string; reason: RejectReason; detail?: string };

/** Client → server. */
export interface MktHelloMsg { bux?: number; inv?: Record<string, number> } // open world only: claims from local state
export interface MktSubMsg { item?: string | null }
export interface MktPlaceMsg { cid?: string; item: string; side: Side; price: number; qty: number }
export interface MktCancelMsg { cid?: string; id: number }

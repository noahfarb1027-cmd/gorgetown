/**
 * Cosmetics inventory (docs/SPECS.md §15) + the client side of Eco-Market settlement (§14).
 * Offline / open world: units live in localStorage "gt_inv_v1" and are paid for from the preview wallet (bux.ts
 * debitPreview, which refuses to overdraw). Signed in: Supabase is the source of truth — the buy_item() RPC
 * (supabase/migrations/0006_cosmetics.sql) debits atomically and checks numbered supply; the game server settles
 * market fills with market_settle(), and its "account" messages keep this cache current.
 */
import { supabase } from "../supabase";
import { COSMETIC_BY_ID, isNumbered, type Cosmetic } from "../../../shared/cosmetics";
import { creditPreview, debitPreview, previewBalance } from "./bux";

const LS = "gt_inv_v1";
interface Unit { serial?: number; via: "shop" | "market"; at: number }
interface Local { v: 1; items: Record<string, Unit[]> }

function readLocal(): Local {
  try { const v = JSON.parse(localStorage.getItem(LS) ?? "null"); if (v && v.items && typeof v.items === "object") return { v: 1, items: v.items }; } catch { /* empty */ }
  return { v: 1, items: {} };
}
function writeLocal(s: Local) { try { localStorage.setItem(LS, JSON.stringify(s)); } catch { /* private mode */ } }

export type BuyResult = { ok: true; balance: number; serial?: number } | { ok: false; reason: string };

export class Inventory {
  private live = new Map<string, Unit[]>();
  private liveBux: number | null = null;
  private listeners = new Set<() => void>();
  /** Escrow currently held by open market orders (from the server's "account" messages). */
  locked = { bux: 0, inv: {} as Record<string, number> };
  /** Remaining numbered supply (online only, from the items table). */
  remaining = new Map<string, number>();

  constructor(public online: () => boolean) {}

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const cb of this.listeners) cb(); }

  private units(id: string): Unit[] { return this.online() ? this.live.get(id) ?? [] : readLocal().items[id] ?? []; }
  count(id: string) { return this.units(id).length; }
  owns(id: string) { return this.count(id) > 0; }
  serials(id: string) { return this.units(id).map((u) => u.serial).filter((s): s is number => typeof s === "number"); }
  /** item id → units owned. */
  counts(): Record<string, number> {
    const out: Record<string, number> = {};
    if (this.online()) for (const [k, v] of this.live) { if (v.length) out[k] = v.length; }
    else for (const [k, v] of Object.entries(readLocal().items)) if (v.length) out[k] = v.length;
    return out;
  }
  /** Spendable Bux (minus market escrow). Online balance comes from the profile / market account messages. */
  balance() { return this.online() ? this.liveBux ?? 0 : previewBalance(); }
  available() { return Math.max(0, this.balance() - this.locked.bux); }

  /** Signed in: reload inventory, balance and numbered supply from Supabase. */
  async refresh() {
    if (!supabase || !this.online()) { this.emit(); return; }
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const [inv, prof, items] = await Promise.all([
        supabase.from("inventory").select("item_id, serial, via, acquired_at").eq("user_id", u.user.id),
        supabase.from("profiles").select("bux").eq("id", u.user.id).maybeSingle(),
        supabase.from("items").select("id, supply, sold"),
      ]);
      if (inv.data) {
        this.live.clear();
        for (const r of inv.data as { item_id: string; serial: number | null; via: string; acquired_at: string }[]) {
          const a = this.live.get(r.item_id) ?? []; a.push({ serial: r.serial ?? undefined, via: r.via === "market" ? "market" : "shop", at: Date.parse(r.acquired_at) }); this.live.set(r.item_id, a);
        }
      }
      if (prof.data) this.liveBux = (prof.data as { bux: number }).bux;
      if (items.data) for (const r of items.data as { id: string; supply: number | null; sold: number }[]) if (r.supply !== null) this.remaining.set(r.id, Math.max(0, r.supply - r.sold));
    } catch { /* keep cache */ }
    this.emit();
  }

  /** Shop purchase: one copy per item while you own it. */
  async buy(item: Cosmetic): Promise<BuyResult> {
    if (this.owns(item.id)) return { ok: false, reason: "You already own this." };
    if (this.online()) {
      if (!supabase) return { ok: false, reason: "Store is offline." };
      if (this.available() < item.price) return { ok: false, reason: "Not enough Bux." };
      const { data, error } = await supabase.rpc("buy_item", { p_item: item.id });
      if (error) return { ok: false, reason: /sold out/i.test(error.message) ? "Sold out." : /not enough/i.test(error.message) ? "Not enough Bux." : /already/i.test(error.message) ? "You already own this." : "Purchase failed." };
      const row = (Array.isArray(data) ? data[0] : data) as { balance: number; serial: number | null } | undefined;
      await this.refresh();
      return { ok: true, balance: row?.balance ?? this.balance(), serial: row?.serial ?? undefined };
    }
    // offline preview: refuse to dip into Bux escrowed by open market bids
    if (this.available() < item.price) return { ok: false, reason: "Not enough Bux." };
    const bal = debitPreview(item.price, `shop:${item.id}`);
    if (bal === null) return { ok: false, reason: "Not enough Bux." };
    const s = readLocal();
    // numbered items offline get a preview serial (local only — the real numbering is server-side)
    const serial = isNumbered(item) ? 1 + Math.floor(Math.random() * item.supply!) : undefined;
    (s.items[item.id] ??= []).push({ serial, via: "shop", at: Date.now() });
    writeLocal(s);
    this.emit();
    return { ok: true, balance: bal, serial };
  }

  /** Market "account" message: server view of balance, units and escrow. Signed in it is authoritative. */
  fromMarket(a: { bux: number; lockedBux: number; inv: Record<string, number>; lockedInv: Record<string, number> }) {
    this.locked = { bux: a.lockedBux, inv: a.lockedInv };
    if (this.online()) {
      this.liveBux = a.bux;
      // counts changed by a trade → re-read units (serials) from Supabase
      const cur = this.counts();
      const same = Object.keys({ ...cur, ...a.inv }).every((k) => (cur[k] ?? 0) === (a.inv[k] ?? 0));
      if (!same) void this.refresh();
    }
    this.emit();
  }

  /** Open-world fill from the server (wire name "guest"): apply it to local preview state (cosmetic-only; see server/src/market.ts). */
  applyGuestFill(f: { item: string; side: "buy" | "sell"; qty: number; bux: number }) {
    if (this.online() || !COSMETIC_BY_ID.has(f.item)) return;
    const s = readLocal();
    const units = (s.items[f.item] ??= []);
    if (f.side === "buy") {
      debitPreview(-f.bux, `market_buy:${f.item}`);
      for (let i = 0; i < f.qty; i++) units.push({ via: "market", at: Date.now() });
    } else {
      units.splice(0, f.qty);
      if (f.bux > 0) creditPreview(f.bux, `market_sell:${f.item}`);
    }
    writeLocal(s);
    this.emit();
  }
}

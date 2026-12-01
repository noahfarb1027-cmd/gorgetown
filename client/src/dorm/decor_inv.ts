/**
 * Owned decor (docs/SPECS.md §10). You can own several of the same piece (two plants, two beanbags).
 * Offline / open world: counts in localStorage "gt_decor_v1", paid from the preview wallet (bux.ts debitPreview, which
 * refuses to overdraw). Signed in: Supabase owned_decor + the buy_decor() RPC (supabase/migrations/0007_dorm.sql)
 * debit atomically through the ledger.
 */
import { supabase } from "../supabase";
import { DECOR_BY_ID, type Decor } from "../../../shared/decor";
import { debitPreview, previewBalance } from "../progress/bux";

const LS = "gt_decor_v1";
function readLocal(): Record<string, number> {
  try { const v = JSON.parse(localStorage.getItem(LS) ?? "null"); if (v && typeof v.items === "object") return v.items; } catch { /* empty */ }
  return {};
}
function writeLocal(items: Record<string, number>) { try { localStorage.setItem(LS, JSON.stringify({ v: 1, items })); } catch { /* private mode */ } }

export type DecorBuy = { ok: true; balance: number } | { ok: false; reason: string };

export class DecorInventory {
  private live: Record<string, number> = {};
  private liveBux: number | null = null;
  private listeners = new Set<() => void>();
  constructor(public online: () => boolean, private spendable: () => number = previewBalance) {}

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const cb of this.listeners) cb(); }
  counts(): Record<string, number> { return { ...(this.online() ? this.live : readLocal()) }; }
  count(id: string) { return (this.online() ? this.live : readLocal())[id] ?? 0; }

  async refresh() {
    if (!supabase || !this.online()) { this.emit(); return; }
    try {
      const { data: u } = await supabase.auth.getUser(); if (!u.user) return;
      const [own, prof] = await Promise.all([
        supabase.from("owned_decor").select("item_id, qty").eq("user_id", u.user.id),
        supabase.from("profiles").select("bux").eq("id", u.user.id).maybeSingle(),
      ]);
      if (own.data) { this.live = {}; for (const r of own.data as { item_id: string; qty: number }[]) this.live[r.item_id] = r.qty; }
      if (prof.data) this.liveBux = (prof.data as { bux: number }).bux;
    } catch { /* keep cache */ }
    this.emit();
  }

  async buy(d: Decor): Promise<DecorBuy> {
    if (!DECOR_BY_ID.has(d.id)) return { ok: false, reason: "Unknown item." };
    if (this.count(d.id) >= 9) return { ok: false, reason: "That's plenty of those." };
    if (this.online()) {
      if (!supabase) return { ok: false, reason: "Store is offline." };
      const { data, error } = await supabase.rpc("buy_decor", { p_item: d.id });
      if (error) return { ok: false, reason: /not enough/i.test(error.message) ? "Not enough Bux." : /plenty|limit/i.test(error.message) ? "That's plenty of those." : "Purchase failed." };
      await this.refresh();
      const row = (Array.isArray(data) ? data[0] : data) as { balance: number } | undefined;
      return { ok: true, balance: row?.balance ?? this.liveBux ?? 0 };
    }
    if (this.spendable() < d.price) return { ok: false, reason: "Not enough Bux." };
    const bal = debitPreview(d.price, `decor:${d.id}`);
    if (bal === null) return { ok: false, reason: "Not enough Bux." };
    const s = readLocal(); s[d.id] = (s[d.id] ?? 0) + 1; writeLocal(s);
    this.emit();
    return { ok: true, balance: bal };
  }
}

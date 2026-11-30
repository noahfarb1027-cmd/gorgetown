/**
 * Non-activity Bux (events, collectibles, missions). Offline: credits the same preview store the activity wallet
 * uses (activities/wallet.ts, key "gt.preview.v1") so there is ONE preview balance. Online: server RPCs
 * (collect / claim_mission_step in supabase/migrations/0002_world.sql) are the source of truth.
 */
const LS = "gt.preview.v1";
export function creditPreview(amount: number, reason: string): number {
  try {
    const v = JSON.parse(localStorage.getItem(LS) ?? "null") ?? { bux: 0, pays: {}, runs: {} };
    v.bux = (v.bux ?? 0) + Math.max(0, Math.floor(amount));
    (v.ledger ??= []).push({ d: amount, r: reason, at: Date.now() }); if (v.ledger.length > 200) v.ledger.splice(0, v.ledger.length - 200);
    localStorage.setItem(LS, JSON.stringify(v));
    return v.bux;
  } catch { return 0; }
}
export function previewLedger(): { d: number; r: string; at: number }[] {
  try { return (JSON.parse(localStorage.getItem(LS) ?? "null")?.ledger ?? []).slice().reverse(); } catch { return []; }
}
export function previewBalance(): number { try { return JSON.parse(localStorage.getItem(LS) ?? "null")?.bux ?? 0; } catch { return 0; } }
/**
 * Spend preview Bux (cosmetics shop, Eco-Market buys while offline / in the open world). Refuses to overdraw: returns the
 * new balance, or null (nothing changed) when the balance is short. Ledger entries are negative.
 */
export function debitPreview(amount: number, reason: string): number | null {
  const a = Math.floor(amount);
  if (!(a > 0)) return null;
  try {
    const v = JSON.parse(localStorage.getItem(LS) ?? "null") ?? { bux: 0, pays: {}, runs: {} };
    if ((v.bux ?? 0) < a) return null;
    v.bux = (v.bux ?? 0) - a;
    (v.ledger ??= []).push({ d: -a, r: reason, at: Date.now() }); if (v.ledger.length > 200) v.ledger.splice(0, v.ledger.length - 200);
    localStorage.setItem(LS, JSON.stringify(v));
    return v.bux;
  } catch { return null; }
}

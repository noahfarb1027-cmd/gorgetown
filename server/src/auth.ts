import { createRemoteJWKSet, jwtVerify } from "jose";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
/**
 * Anonymous joins = OPEN WORLD players (client/src/mode.ts): no account, never a token. Production turns them on with
 * ALLOW_GUESTS=1 (server/fly.toml [env]); local dev without Supabase always allows them. An anonymous identity has
 * userId "" — and every Supabase write in this server (positions, snowball / trivia / challenge awards, market
 * settlement, dorm invites) is keyed on a non-empty userId, so it can never earn real Bux or touch the ledger.
 */
export const ALLOW_GUESTS = process.env.ALLOW_GUESTS === "1" || !SUPABASE_URL;
/** Anonymous campus seats per IP address at once (abuse guard; generous for shared campus networks). */
export const ANON_PER_IP = Math.max(1, Number(process.env.ANON_PER_IP) || 40);

const jwks = SUPABASE_URL
  ? createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`))
  : null;

export interface Identity {
  /** Supabase user id (Story Mode, signed in); "" = anonymous (open world). */
  userId: string;
  name: string;
  /** Anonymous (open world). Wire name kept as `guest` (Player schema) for clients from before the two modes. */
  guest: boolean;
  /** Anonymous seats only: the address counted against ANON_PER_IP (never sent to anyone). */
  ip?: string;
}

/** An open-world player's identity: a sanitised display name (letters, space, . ' -; 22 chars), no account. */
export function anonIdentity(rawName: unknown, ip?: string): Identity {
  const n = String(rawName ?? "").replace(/ \(guest\)$/, "").replace(/[^A-Za-z .'-]/g, "").replace(/\s+/g, " ").slice(0, 22).trim();
  return { userId: "", name: n || "Visitor", guest: true, ip };
}
/** Same mode? Story players are signed in, open-world players anonymous (client/src/mode.ts). */
export const isAnon = (id: Identity | undefined | null) => !id?.userId;

/** Verify a Supabase access token and load the player's public display name. */
export async function verify(token: string | undefined): Promise<Identity | null> {
  if (!token || !jwks || !SUPABASE_URL) return null;
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: `${SUPABASE_URL}/auth/v1` });
    const email = String(payload.email ?? "");
    if (!/@cornell\.edu$/i.test(email)) return null; // defense in depth
    const userId = String(payload.sub);
    let name = "Player";
    if (SERVICE_KEY) {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=display_name`,
        { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } },
      );
      const rows = (await r.json()) as { display_name: string }[];
      if (rows[0]?.display_name) name = rows[0].display_name;
    }
    return { userId, name, guest: false };
  } catch {
    return null;
  }
}

/** Upsert last known positions (service role) — used by the collect() RPC for proximity checks. */
export async function recordPositions(rows: { user_id: string; x: number; z: number }[]) {
  rows = rows.filter((r) => !!r.user_id); // signed-in players only
  if (!SUPABASE_URL || !SERVICE_KEY || !rows.length) return;
  await fetch(`${SUPABASE_URL}/rest/v1/positions`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json", Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify(rows.map((r) => ({ ...r, updated_at: new Date().toISOString() }))),
  });
}

/**
 * Snowball knockout payout (docs/SPECS.md §11) via the service-role-only `snowball_award` RPC
 * (supabase/migrations/0003_snowball.sql), which re-checks the ≤ 3/hour cap against the ledger.
 * Returns the new balance, or null when capped / not configured.
 */
export async function awardSnowball(userId: string): Promise<number | null> {
  if (!SUPABASE_URL || !SERVICE_KEY || !userId) return null;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/snowball_award`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ p_user: userId }),
  });
  if (!r.ok) return null;
  const v = (await r.json()) as number | null;
  return typeof v === "number" ? v : null;
}

/**
 * Trivia Night payout (docs/SPECS.md §13) via the service-role-only `trivia_award` RPC
 * (supabase/migrations/0004_trivia.sql), which pays each user at most once per NY calendar night.
 * Returns the new balance, or null when already paid / not configured.
 */
export async function awardTrivia(userId: string, bux: number, night: string): Promise<number | null> {
  if (!SUPABASE_URL || !SERVICE_KEY || !userId) return null;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/trivia_award`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ p_user: userId, p_bux: bux, p_night: night }),
  });
  if (!r.ok) return null;
  const v = (await r.json()) as number | null;
  return typeof v === "number" ? v : null;
}

export type CollectResult = { reward: number; balance: number; total: number; setBonus: number } | { error: "limit" | "error" };
/**
 * Collectible claim via the service-role-only `collect_for` RPC (0024_collect_server.sql): pays an ID / plaque once
 * per account (+ the set bonus), at most 60 an hour. CampusRoom checks proximity + "walked in" first. A repeat
 * returns reward 0. Replaceable for tests (server/scripts/collect_e2e.ts).
 */
export const collectRpc = {
  call: async (userId: string, item: string): Promise<CollectResult> => {
    if (!SUPABASE_URL || !SERVICE_KEY || !userId) return { error: "error" };
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/collect_for`, {
      method: "POST",
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ p_uid: userId, p_item: item }),
    });
    if (!r.ok) { const t = await r.text().catch(() => ""); return { error: t.includes("slow down") ? "limit" : "error" }; }
    const row = ((await r.json()) as { reward: number; balance: number; total: number; set_bonus: number }[] | null)?.[0];
    if (!row || typeof row.balance !== "number") return { error: "error" };
    return { reward: row.reward | 0, balance: row.balance, total: row.total | 0, setBonus: row.set_bonus | 0 };
  },
};

const svcHeaders = () => ({ apikey: SERVICE_KEY!, Authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" });

/**
 * Eco-Market (docs/SPECS.md §14): a signed-in player's Bux balance and cosmetics inventory (item id → units), read
 * with the service role. Null when Supabase isn't configured or the read fails.
 */
export async function loadEconomy(userId: string): Promise<{ bux: number; inv: Record<string, number> } | null> {
  if (!SUPABASE_URL || !SERVICE_KEY || !userId) return null;
  try {
    const u = encodeURIComponent(userId);
    const [p, i] = await Promise.all([
      fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${u}&select=bux`, { headers: svcHeaders() }),
      fetch(`${SUPABASE_URL}/rest/v1/inventory?user_id=eq.${u}&select=item_id`, { headers: svcHeaders() }),
    ]);
    if (!p.ok || !i.ok) return null;
    const prof = (await p.json()) as { bux: number }[];
    const rows = (await i.json()) as { item_id: string }[];
    const inv: Record<string, number> = {};
    for (const r of rows) inv[r.item_id] = (inv[r.item_id] ?? 0) + 1;
    return { bux: prof[0]?.bux ?? 0, inv };
  } catch { return null; }
}

/**
 * Settle one Eco-Market fill atomically via the service-role-only `market_settle` RPC (0006_cosmetics.sql): moves
 * `qty` units of `item` seller → buyer, debits the buyer price·qty and credits the seller that minus the 2 % fee.
 * The RPC re-checks ownership and funds; on failure the error text names the side ("seller…" / "buyer…").
 */
export async function marketSettle(p: { buyer: string; seller: string; item: string; qty: number; price: number }):
  Promise<{ ok: true; buyer_bux: number; seller_bux: number } | { ok: false; error: string }> {
  if (!SUPABASE_URL || !SERVICE_KEY) return { ok: false, error: "economy not configured" };
  if (!p.buyer || !p.seller) return { ok: false, error: "signed-in players only" };
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/market_settle`, {
    method: "POST", headers: svcHeaders(),
    body: JSON.stringify({ p_buyer: p.buyer, p_seller: p.seller, p_item: p.item, p_qty: p.qty, p_price: p.price }),
  });
  const body = (await r.json().catch(() => null)) as { buyer_bux?: number; seller_bux?: number; message?: string } | null;
  if (!r.ok || !body || typeof body.buyer_bux !== "number" || typeof body.seller_bux !== "number") return { ok: false, error: body?.message ?? `http ${r.status}` };
  return { ok: true, buyer_bux: body.buyer_bux, seller_bux: body.seller_bux };
}

/** Dorm room invite (docs/SPECS.md §10): lets the invited friend read the owner's dorm_rooms row via RLS (0007_dorm.sql). */
export async function recordDormInvite(owner: string, guest: string, expiresAt: number) {
  if (!SUPABASE_URL || !SERVICE_KEY || !owner || !guest) return; // signed-in to signed-in only
  await fetch(`${SUPABASE_URL}/rest/v1/dorm_invites`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ owner, guest, expires_at: new Date(expiresAt).toISOString() }),
  });
}

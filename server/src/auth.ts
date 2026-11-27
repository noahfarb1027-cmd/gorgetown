import { createRemoteJWKSet, jwtVerify } from "jose";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
export const ALLOW_GUESTS = process.env.ALLOW_GUESTS === "1" || !SUPABASE_URL;

const jwks = SUPABASE_URL
  ? createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`))
  : null;

export interface Identity {
  userId: string;
  name: string;
  guest: boolean;
}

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
  if (!SUPABASE_URL || !SERVICE_KEY) return;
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
  if (!SUPABASE_URL || !SERVICE_KEY) return null;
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
  if (!SUPABASE_URL || !SERVICE_KEY) return null;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/trivia_award`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ p_user: userId, p_bux: bux, p_night: night }),
  });
  if (!r.ok) return null;
  const v = (await r.json()) as number | null;
  return typeof v === "number" ? v : null;
}

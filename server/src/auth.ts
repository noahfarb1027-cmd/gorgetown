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

/**
 * Live player count for the landing card (client/src/ui/live.ts): GET /stats → { online, today, updatedAt }.
 *  - online: clients connected to campus rooms right now (open world and Story Mode alike), from the matchmaker.
 *  - today:  distinct players seen since midnight America/New_York — Story players by account id, open-world players
 *            by a random visitor id their browser keeps (hashed here; a second browser still counts again). Kept in
 *            public.daily_seen (0020) so a server restart / redeploy doesn't reset it; in memory only without Supabase.
 * No personal data leaves: two numbers and a timestamp. Cached ~10 s, rate-limited per IP, CORS for the game's own
 * origins only (production, previews, local dev).
 */
import { matchMaker } from "colyseus";
import { createHash } from "node:crypto";
import { NET } from "../../shared/config.js";

const CACHE_MS = 10_000;
const PER_MIN = 30;
export const ORIGINS = [
  /^https:\/\/gorgetowncornellsim\.vercel\.app$/,
  /^https:\/\/gorgetown\.vercel\.app$/,
  /^https:\/\/[a-z0-9-]+-farb\.vercel\.app$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];
export const allowedOrigin = (o: string | undefined) => !!o && ORIGINS.some((r) => r.test(o));

/** The New York calendar day of `t`, e.g. "2026-11-30". */
export const nyDay = (t = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);

/** Count key for a player: account id (Story), else the hashed browser visitor id, else the connection (old clients). */
export function seenKey(userId: string | undefined, vid: unknown, sessionId: string) {
  if (userId) return "u:" + userId;
  if (typeof vid === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(vid)) return "v:" + createHash("sha256").update(vid).digest("hex").slice(0, 16);
  return "s:" + sessionId;
}

type Store = { load(day: string): Promise<string[]>; save(day: string, key: string): Promise<void> };
const SB = process.env.SUPABASE_URL, SK = process.env.SUPABASE_SERVICE_ROLE_KEY;
/** public.daily_seen through PostgREST with the service role (null without Supabase: memory only). */
export const supabaseStore: Store | null = SB && SK ? {
  async load(day) {
    const r = await fetch(`${SB}/rest/v1/daily_seen?day=eq.${day}&select=key`, { headers: { apikey: SK, Authorization: `Bearer ${SK}`, Range: "0-49999" } });
    if (!r.ok) throw new Error(`daily_seen load ${r.status}`);
    return ((await r.json()) as { key: string }[]).map((x) => x.key);
  },
  async save(day, key) {
    const r = await fetch(`${SB}/rest/v1/daily_seen`, { method: "POST", headers: { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify({ day, key }) });
    if (!r.ok && r.status !== 409) throw new Error(`daily_seen save ${r.status}`);
  },
} : null;

/** Distinct players per New York day (persisted through `store` when there is one). */
export class Seen {
  private day = nyDay();
  private keys = new Set<string>();
  constructor(private store: Store | null = null) {}
  add(key: string, t = Date.now()) {
    this.roll(t); if (this.keys.has(key)) return;
    this.keys.add(key);
    this.store?.save(this.day, key).catch((e) => console.warn("stats:", String(e)));
  }
  count(t = Date.now()) { this.roll(t); return this.keys.size; }
  /** Start-up: today's players seen before this process (a redeploy keeps the count). */
  async hydrate(t = Date.now()) {
    if (!this.store) return; this.roll(t); const d = this.day;
    try { for (const k of await this.store.load(d)) if (this.day === d) this.keys.add(k); } catch (e) { console.warn("stats:", String(e)); }
  }
  private roll(t: number) { const d = nyDay(t); if (d !== this.day) { this.day = d; this.keys.clear(); } }
}
export const seen = new Seen(supabaseStore);
void seen.hydrate();

/** Per-IP fixed one-minute windows. */
export class Limiter {
  private hits = new Map<string, { n: number; t: number }>();
  constructor(private perMin = PER_MIN) {}
  ok(ip: string, now = Date.now()) {
    const h = this.hits.get(ip);
    if (!h || now - h.t > 60_000) { this.hits.set(ip, { n: 1, t: now }); if (this.hits.size > 5000) this.sweep(now); return true; }
    h.n++; return h.n <= this.perMin;
  }
  private sweep(now: number) { for (const [k, v] of this.hits) if (now - v.t > 60_000) this.hits.delete(k); }
}

let cache: { body: { online: number; today: number; updatedAt: string }; at: number } | null = null;
async function snapshot() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.body;
  let online = 0;
  try { for (const r of await matchMaker.query({ name: NET.roomName })) online += r.clients ?? 0; } catch { /* keep 0 */ }
  cache = { body: { online, today: Math.max(seen.count(), online), updatedAt: new Date().toISOString() }, at: Date.now() };
  return cache.body;
}
/** Tests: drop the cache. */
export const _resetStatsCache = () => { cache = null; };

const limiter = new Limiter();
/** Mount GET /stats on the server's Express app (server/src/index.ts). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mountStats(app: any) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app.get("/stats", async (req: any, res: any) => {
    const origin = req.headers?.origin as string | undefined;
    // (the Colyseus HTTP layer answers every origin for matchmaking; this endpoint only answers the game's own)
    res.removeHeader("Access-Control-Allow-Credentials");
    if (allowedOrigin(origin)) res.setHeader("Access-Control-Allow-Origin", origin!); else res.removeHeader("Access-Control-Allow-Origin");
    res.setHeader("Vary", "Origin");
    res.setHeader("Cache-Control", "public, max-age=10");
    const ip = String(req.headers?.["fly-client-ip"] ?? req.ip ?? req.socket?.remoteAddress ?? "");
    if (!limiter.ok(ip)) { res.status(429).json({ error: "slow down" }); return; }
    res.json(await snapshot());
  });
}

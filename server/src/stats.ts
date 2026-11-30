/**
 * Live player count for the landing card (client/src/ui/live.ts): GET /stats → { online, today, updatedAt }.
 *  - online: clients connected to campus rooms right now (open world and Story Mode alike), from the matchmaker.
 *  - today:  distinct players seen since midnight America/New_York — Story players by account id, open-world players
 *            by their (anonymous) connection id, so an open-world player who reconnects counts again. In memory only:
 *            it starts from 0 when the server restarts (Fly redeploys / machine restarts).
 * No personal data leaves: two numbers and a timestamp. Cached ~10 s, rate-limited per IP, CORS for the game's own
 * origins only (production, previews, local dev).
 */
import { matchMaker } from "colyseus";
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

/** Distinct players per New York day. */
export class Seen {
  private day = nyDay();
  private keys = new Set<string>();
  add(key: string, t = Date.now()) { this.roll(t); this.keys.add(key); }
  count(t = Date.now()) { this.roll(t); return this.keys.size; }
  private roll(t: number) { const d = nyDay(t); if (d !== this.day) { this.day = d; this.keys.clear(); } }
}
export const seen = new Seen();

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

/**
 * Unit checks for /stats (stats.ts): distinct players per New York day (rolls over at NY midnight), the per-IP
 * limiter, the CORS allow-list. Run: cd server && npx tsx src/stats.test.ts
 */
import { Seen, Limiter, allowedOrigin, nyDay, seenKey } from "./stats.js";
let fails = 0;
const ok = (k: string, v: boolean) => { console.log(`${v ? "✓" : "✗"} ${k}`); if (!v) fails++; };
const t0 = Date.parse("2026-11-30T15:00:00-05:00"); // 3 pm in Ithaca
const s = new Seen();
s.add("s:a", t0); s.add("s:b", t0); s.add("u:1", t0); s.add("u:1", t0 + 1000); s.add("s:a", t0 + 2000);
ok("today counts distinct players (2 anonymous + 1 account, repeats once)", s.count(t0 + 3000) === 3);
ok("NY day", nyDay(t0) === "2026-11-30" && nyDay(Date.parse("2026-12-01T04:30:00Z")) === "2026-11-30" && nyDay(Date.parse("2026-12-01T05:30:00Z")) === "2026-12-01");
ok("rolls over at New York midnight, not UTC", s.count(Date.parse("2026-12-01T04:59:00Z")) === 3 && s.count(Date.parse("2026-12-01T05:01:00Z")) === 0);
const l = new Limiter(3);
ok("limiter: 3 a minute per IP, then refused; another IP unaffected; next minute fine", l.ok("1", 0) && l.ok("1", 1) && l.ok("1", 2) && !l.ok("1", 3) && l.ok("2", 3) && l.ok("1", 61_000));
ok("CORS: production + previews + local dev", ["https://gorgetowncornellsim.vercel.app", "https://gorgetown.vercel.app", "https://gorgetown-git-x-farb.vercel.app", "http://localhost:5173", "http://127.0.0.1:4590"].every(allowedOrigin));
ok("CORS: nobody else", !["https://evil.com", "https://gorgetown.vercel.app.evil.com", "http://gorgetown.vercel.app", "https://x-farb.vercel.app.evil.io", undefined].some((o) => allowedOrigin(o as string)));
console.log(fails ? `${fails} FAILED` : "all stats checks passed");
// persistence (0020 daily_seen): new keys saved once, a fresh process hydrates today's count
await (async () => {
  const rows = new Set<string>(); let saves = 0;
  const store = { load: async (d: string) => [...rows].filter((r) => r.startsWith(d + "|")).map((r) => r.split("|")[1]), save: async (d: string, k: string) => { saves++; rows.add(d + "|" + k); } };
  const a = new Seen(store); a.add("v:1"); a.add("v:1"); a.add("u:2");
  await new Promise((r) => setTimeout(r, 0));
  ok("Seen saves each new key once", saves === 2);
  const b = new Seen(store); await b.hydrate();
  ok("a restarted Seen hydrates today's count", b.count() === 2);
  ok("same browser visitor id → same key across connections", seenKey(undefined, "abcdefgh1234", "s1") === seenKey(undefined, "abcdefgh1234", "s2"));
  ok("bad visitor id → connection key", seenKey(undefined, "bad id!", "s1") === "s:s1");
  ok("account id wins", seenKey("uid", "abcdefgh1234", "s1") === "u:uid");
})();

process.exit(fails ? 1 : 0);

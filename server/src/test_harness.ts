/**
 * Test-only harness (B6 fuzz / property tests): runs the real room classes without a Colyseus server. Date.now is
 * frozen and moved by hand, room.clock is a fake whose timers fire as time is advanced, clients are plain objects that
 * record what they are sent, and handlers are captured from room.onMessage so tests can call them directly.
 * No network: SUPABASE_* must be unset (CI), so auth.ts / challenge.ts never reach a database.
 */
export type Sent = { type: string; msg: any };
export interface FakeClient { sessionId: string; auth: any; sent: Sent[]; send(type: string, msg?: any): void; leave(): void; error(): void }

let NOW = Date.UTC(2026, 11, 9, 17, 0, 0); // 12:00 in New York
const realNow = Date.now;
export function freezeTime() { Date.now = () => NOW; }
export function unfreezeTime() { Date.now = realNow; }
export const now = () => NOW;

type Timer = { at: number; every: number; fn: () => void; active: boolean };
export class FakeClock {
  private timers: Timer[] = [];
  get currentTime() { return NOW; }
  get elapsedTime() { return 0; }
  setTimeout(fn: () => void, ms: number) { return this.add(fn, ms, 0); }
  setInterval(fn: () => void, ms: number) { return this.add(fn, ms, Math.max(1, ms)); }
  private add(fn: () => void, ms: number, every: number) {
    const t: Timer = { at: NOW + Math.max(0, ms || 0), every, fn, active: true };
    this.timers.push(t);
    return { clear: () => { t.active = false; }, get active() { return t.active; } };
  }
  clear() { this.timers.length = 0; }
  start() {} stop() {} tick() {}
  /** Advance time by `ms`, firing due timers in order (errors propagate to the caller). */
  advance(ms: number) {
    const end = NOW + ms;
    for (;;) {
      this.timers = this.timers.filter((t) => t.active);
      let next: Timer | null = null;
      for (const t of this.timers) if (t.at <= end && (!next || t.at < next.at)) next = t;
      if (!next) break;
      NOW = Math.max(NOW, next.at);
      if (next.every) next.at += next.every; else next.active = false;
      next.fn();
    }
    NOW = end;
  }
  /** Jump `ms` ahead without replaying intervals (a day passes; timeouts due by then still fire once). */
  skip(ms: number) {
    for (const t of this.timers) if (t.every && t.at < NOW + ms) t.at = NOW + ms;
    this.advance(ms);
  }
}
/** Advance time with no room clock (module singletons like market use real setTimeout: let those run too). */
export function jump(ms: number) { NOW += ms; }

export function fakeClient(sessionId: string, auth: any): FakeClient {
  return { sessionId, auth, sent: [], send(type, msg) { this.sent.push({ type, msg }); }, leave() {}, error() {} };
}

export type Handlers = Map<string, (c: any, m?: any) => unknown>;
/** Swap a room's onMessage / clock / broadcast for capturing fakes (call before onCreate). */
export function rig(room: any) {
  const handlers: Handlers = new Map(), broadcasts: Sent[] = [], clock = new FakeClock();
  room.onMessage = (type: string, fn: (c: any, m?: any) => unknown) => { handlers.set(type, fn); return () => handlers.delete(type); };
  room.clock = clock;
  room.broadcast = (type: string, msg?: any) => { broadcasts.push({ type, msg }); };
  room.setPrivate = () => Promise.resolve();
  room.disconnect = () => Promise.resolve();
  return { handlers, broadcasts, clock };
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

let deep: any = {}; { let o = deep; for (let i = 0; i < 500; i++) o = o.n = {}; }
const protoish = JSON.parse('{"__proto__": {"polluted": 1}, "constructor": {"prototype": {"x": 1}}}');
/** Junk values a msgpack payload could decode to (and then some). */
export const JUNK: unknown[] = [
  undefined, null, true, false, 0, -0, 1, -1, 3, 0.5, -7.25, 2 ** 31, -(2 ** 31), 2 ** 53, Number.MAX_SAFE_INTEGER + 2, 1e39, -1e39, 1e308, -1e308,
  NaN, Infinity, -Infinity, Number.MIN_VALUE,
  "", " ", "x", "0", "1", "NaN", "rock", "wave", "Hi!", "live", "buy", "sell", "constructor", "__proto__", "toString", "hasOwnProperty",
  "a".repeat(100_000), "\u0000￿\ud800", "<script>alert(1)</script>",
  [], [1, 2, 3], ["a", "b", "c"], new Array(10_000).fill(1), [[[[]]]], [null], ["#ff0000", "#00ff00", "#0000ff"],
  {}, { x: 1 }, { x: NaN, y: Infinity, z: -Infinity }, deep, protoish, new Uint8Array(16), new Date(0), () => 1,
];
export const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length)];

/** Number of float32-finite: what a schema float32 field can carry without becoming ±Infinity on the wire. */
export const F32 = 3.4028234663852886e38;

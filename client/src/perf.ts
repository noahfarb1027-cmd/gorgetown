/**
 * Frame stats (GAME-IMPROVEMENT-PLAN P0.7): once a minute of visible play, one `perf` analytics event with p50 / p95 /
 * p99 frame ms, the count of frames over 50 ms, the quality tier (post.ts), touch or not, and DPR.
 * Allocation-free per frame: frame times go into a fixed ring buffer; sorting happens once a minute into a scratch copy.
 * `?nostat` turns it off. Dev / QA builds never send: they keep the last report on `window.__gtPerf` (and log it).
 *
 * Dynamic resolution (B3) reads the same ring buffer: once a second it takes p95 of that second's frames. Over budget
 * (p95 > 40 ms) for 3 s in a row → one step down in renderer pixel ratio; under 22 ms for 20 s → one step back up (that
 * wait doubles each time a raise is undone within 30 s, so it can't flip-flop). Never above the quality tier's base DPR,
 * never below 0.75. `?nodyn` turns it off (and the phone 1.25 start cap in post.ts). The perf event carries `rdpr` (the
 * renderer's pixel ratio) and `scale` (rdpr / base).
 */
import { track } from "./analytics";
import type { Quality } from "./post";

const CAP = 16384; // > 60 s at 240 Hz
const WINDOW_MS = 60_000;
const SLOW_MS = 50;
const buf = new Float32Array(CAP), scratch = new Float32Array(CAP);
let n = 0, head = 0, slow = 0, elapsed = 0, skipNext = true, enabled = false, stats = false, quality: Quality = "high";
const LOCAL = import.meta.env.DEV || import.meta.env.MODE === "qa";
export type PerfReport = { p50: number; p95: number; p99: number; over50: number; frames: number; quality: Quality; touch: boolean; dpr: number; rdpr: number; scale: number };
const dbg: { last: PerfReport | null; sent: number; flush: () => PerfReport | null } = { last: null, sent: 0, flush: () => report() };

/** Dynamic resolution hook: `base` is the tier's starting pixel ratio, `set` applies a new one (renderer + composer). */
export type DynRes = { base: number; set: (dpr: number) => void };

export function initPerf(q: Quality, dyn?: DynRes) {
  quality = q;
  let qp: URLSearchParams | null = null;
  try { qp = new URLSearchParams(location.search); } catch { /* no location */ }
  stats = !qp?.has("nostat");
  if (dyn) { D.base = D.dpr = dyn.base; D.set = dyn.set; D.on = !qp?.has("nodyn"); }
  enabled = stats || D.on;
  if (LOCAL) { (window as any).__gtPerf = dbg; (window as any).__gtDyn = D; }
  if (!enabled) return;
  // a hidden tab stops rAF: drop the partial window and the stall frame that follows it
  addEventListener("visibilitychange", () => { if (document.hidden) reset(); else skipNext = true; });
}

function reset() { n = 0; head = 0; slow = 0; elapsed = 0; skipNext = true; D.since = 0; D.overT = D.headT = 0; }

// ── dynamic resolution (B3) ──
const OVER_MS = 40, HEAD_MS = 22, OVER_S = 3, UP_S = 20, UP_MAX_S = 160, FLOOR_DPR = 0.75;
const STEPS = [1, 0.85, 0.72, 0.6, 0.5];
const dscratch = new Float32Array(512);
/** State, exposed as `window.__gtDyn` in dev / QA. `force` (ms, QA only) replaces measured frame times. */
const D = {
  on: false, base: 1, dpr: 1, step: 0, since: 0, last: 0, overT: 0, headT: 0, upWait: UP_S, lastUp: -1e9, changes: 0,
  force: 0, set: (_: number) => {},
  get scale() { return Math.round((D.dpr / D.base) * 100) / 100; },
};
const stepDpr = (i: number) => Math.min(D.base, Math.max(FLOOR_DPR, Math.round(D.base * STEPS[i] * 100) / 100));

function dynCheck(now: number) {
  const m = Math.min(D.since, n, dscratch.length);
  D.since = 0;
  if (!m) return;
  for (let i = 0; i < m; i++) dscratch[i] = buf[(head - 1 - i + CAP) % CAP];
  const s = dscratch.subarray(0, m).sort(), p95 = s[Math.min(m - 1, Math.floor(0.95 * m))];
  if (p95 > OVER_MS) { D.headT = 0; if (++D.overT < OVER_S) return; D.overT = 0; move(1, now); }
  else if (p95 < HEAD_MS) { D.overT = 0; if (++D.headT < D.upWait) return; D.headT = 0; move(-1, now); }
  else D.overT = D.headT = 0;
}

function move(dir: 1 | -1, now: number) {
  let i = D.step + dir;
  // skip steps the floor / base flatten into the current ratio
  while (i >= 0 && i < STEPS.length && stepDpr(i) === D.dpr) i += dir;
  if (i < 0 || i >= STEPS.length) return;
  if (dir > 0 && now - D.lastUp < 30_000) D.upWait = Math.min(UP_MAX_S, D.upWait * 2); // a raise that didn't hold
  if (dir < 0) D.lastUp = now;
  D.step = i; D.dpr = stepDpr(i); D.changes++;
  D.set(D.dpr);
  skipNext = true; // the resize hitch isn't a real frame
}

/** Call once per game frame with the raw (unclamped) frame time in ms. */
export function perfFrame(ms: number) {
  if (!enabled) return;
  if (skipNext || document.hidden) { skipNext = false; return; }
  if (LOCAL && D.force) ms = D.force;
  buf[head] = ms; head = (head + 1) % CAP; if (n < CAP) n++;
  if (ms > SLOW_MS) slow++;
  if (D.on) {
    D.since++;
    const now = performance.now();
    if (now - D.last >= 1000) { D.last = now; dynCheck(now); }
  }
  if ((elapsed += ms) >= WINDOW_MS) report();
}

const pct = (a: Float32Array, len: number, p: number) => Math.round(a[Math.min(len - 1, Math.floor(p * len))] * 10) / 10;

function report(): PerfReport | null {
  if (!n) { reset(); return null; }
  scratch.set(n === CAP ? buf : buf.subarray(0, n));
  const s = scratch.subarray(0, n).sort();
  const r: PerfReport = {
    p50: pct(s, n, 0.5), p95: pct(s, n, 0.95), p99: pct(s, n, 0.99), over50: slow, frames: n, quality,
    touch: matchMedia("(pointer: coarse)").matches, dpr: Math.round(devicePixelRatio * 100) / 100,
    rdpr: Math.round(D.dpr * 100) / 100, scale: D.on ? D.scale : 1,
  };
  n = 0; head = 0; slow = 0; elapsed = 0;
  dbg.last = r; dbg.sent++;
  if (!stats) return r;
  if (LOCAL) console.info("[perf]", r);
  else track("perf", r);
  return r;
}

/**
 * Frame stats (GAME-IMPROVEMENT-PLAN P0.7): once a minute of visible play, one `perf` analytics event with p50 / p95 /
 * p99 frame ms, the count of frames over 50 ms, the quality tier (post.ts), touch or not, and DPR.
 * Allocation-free per frame: frame times go into a fixed ring buffer; sorting happens once a minute into a scratch copy.
 * `?nostat` turns it off. Dev / QA builds never send: they keep the last report on `window.__gtPerf` (and log it).
 */
import { track } from "./analytics";
import type { Quality } from "./post";

const CAP = 16384; // > 60 s at 240 Hz
const WINDOW_MS = 60_000;
const SLOW_MS = 50;
const buf = new Float32Array(CAP), scratch = new Float32Array(CAP);
let n = 0, head = 0, slow = 0, elapsed = 0, skipNext = true, enabled = false, quality: Quality = "high";
const LOCAL = import.meta.env.DEV || import.meta.env.MODE === "qa";
export type PerfReport = { p50: number; p95: number; p99: number; over50: number; frames: number; quality: Quality; touch: boolean; dpr: number };
const dbg: { last: PerfReport | null; sent: number; flush: () => PerfReport | null } = { last: null, sent: 0, flush: () => report() };

export function initPerf(q: Quality) {
  quality = q;
  try { if (new URLSearchParams(location.search).has("nostat")) return; } catch { /* no location */ }
  enabled = true;
  // a hidden tab stops rAF: drop the partial window and the stall frame that follows it
  addEventListener("visibilitychange", () => { if (document.hidden) reset(); else skipNext = true; });
  if (LOCAL) (window as any).__gtPerf = dbg;
}

function reset() { n = 0; head = 0; slow = 0; elapsed = 0; skipNext = true; }

/** Call once per game frame with the raw (unclamped) frame time in ms. */
export function perfFrame(ms: number) {
  if (!enabled) return;
  if (skipNext || document.hidden) { skipNext = false; return; }
  buf[head] = ms; head = (head + 1) % CAP; if (n < CAP) n++;
  if (ms > SLOW_MS) slow++;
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
  };
  n = 0; head = 0; slow = 0; elapsed = 0;
  dbg.last = r; dbg.sent++;
  if (LOCAL) console.info("[perf]", r);
  else track("perf", r);
  return r;
}

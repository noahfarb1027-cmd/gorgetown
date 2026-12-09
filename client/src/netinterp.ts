/**
 * Entity interpolation with a jitter buffer (docs/GAME-IMPROVEMENT-PLAN.md B1). Pure (no three.js), so the headless
 * QA harness (scripts/qa/two_players.mjs --jitter) runs the exact code the game does.
 *
 * Each remote keeps a few timed samples (SampleBuf) and is drawn at `now - delay`, interpolated between the two samples
 * around that instant. Sample times come from the SENDER's clock: every move carries the sender's ms clock (`t`, 16 bits),
 * the server passes it on, and SenderClock maps it onto our clock (offset = the earliest arrival seen, creeping later
 * slowly, and applied gradually). So samples are spaced exactly as they were taken, whatever the network, the server tick or skipped ticks did
 * to their arrival. (A player on a client from before this sends no `t`: its samples are stamped on arrival.)
 * How late samples arrive behind that timeline is the measured jitter; the render delay follows it: ~100 ms on a good
 * link, up to 250 ms on a bad one, plus a little after every buffer underrun. When the stream stalls (no patch at all
 * since a remote's newest sample, and its animation says it is moving) it extrapolates up to 100 ms, then eases back to
 * the newest sample (it may just have stopped). A jump of more than 20 m is a teleport: snap.
 */
export const INTERP = {
  patchMs: 50,
  minDelayMs: 100,
  maxDelayMs: 250,
  /** Extrapolate at most this far past the newest sample while the stream is stalled, then hold. */
  extrapMs: 100,
  /** No extrapolation faster than this (m/ms, squared): 30 m/s, above any vehicle. */
  maxExtrapSpeed2: 0.03 * 0.03,
  /** A jump bigger than this between samples (squared metres) is a teleport: drop the history and snap. */
  snapDist2: 20 * 20,
  /** Samples kept per remote (ring). 8 × 50 ms covers the largest delay. */
  ring: 8,
} as const;

/** The connection's patch arrivals, measured jitter and adaptive render delay (one per room). */
export class PatchClock {
  /** Local arrival time of the newest patch (ms). */
  lastArr = NaN;
  /** Mean lateness of samples behind their sender timeline (ms): the measured arrival jitter. */
  jitter = 0;
  /** Current render delay (ms), slewed toward its target so the render clock never jumps. */
  delay: number = INTERP.minDelayMs;
  private boost = 0;
  /** Underruns seen (QA). */
  underruns = 0;
  constructor(private P: number = INTERP.patchMs) {}

  /** A patch arrived at local time `now` (ms). */
  patch(now: number) { this.lastArr = now; }
  /** A sample arrived `late` ms behind its sender timeline. */
  late(late: number) { this.jitter += (Math.min(late, 500) - this.jitter) / 32; }

  /** A moving remote ran out of samples: buffer a bit more. */
  underrun() { this.underruns++; this.boost = Math.min(80, this.boost + 15); }

  /** Per frame: advance the adaptive delay (dtMs = frame time). Returns the render time for `now`. */
  renderTime(now: number, dtMs: number): number {
    this.boost = Math.max(0, this.boost - dtMs * 0.004); // the boost fades over ~20 s
    const target = Math.min(INTERP.maxDelayMs, Math.max(INTERP.minDelayMs, this.P + 2 * this.jitter + this.boost));
    const slew = dtMs * 0.1; // the render clock runs at 90–110 % speed while the delay moves
    this.delay += Math.max(-slew, Math.min(slew, target - this.delay));
    return now - this.delay;
  }
}

/** One remote's sender clock (16-bit ms) mapped onto ours. */
export class SenderClock {
  private raw = -1;
  private st = 0; // unwrapped sender ms
  private floor = NaN; // local − sender at the earliest arrival seen (creeping later slowly)
  private off = NaN; // what samples are stamped with: slewed toward floor, so already-buffered samples stay in step
  private at = 0;
  private first = 0;
  /** Local sample time for a sample stamped `raw` (sender ms & 0xffff) that arrived at `now`; NaN = no usable stamp. */
  stamp(raw: number, now: number, clock: PatchClock): number {
    if (typeof raw !== "number" || !(raw >= 0)) return NaN;
    if (this.raw < 0 || now - this.at > 20000) { this.st = raw; this.off = this.floor = now - raw; this.first = now; }
    else {
      const d = (raw - this.raw) & 0xffff;
      if (d > 30000) return NaN; // older than the last one (or garbage): ignore its time
      this.st += d;
      const el = now - this.at;
      // the floor creeps later 0.5 ms/s (so a lasting rise in latency is followed) and drops to any earlier arrival;
      // the stamping offset follows it at most 5 % of elapsed time, so sample spacing never collapses
      this.floor = Math.min(this.floor + el * 0.0005, now - this.st);
      // (for its first second a remote's offset settles at once: the first sample may well have been a late one)
      if (now - this.first < 1000) this.off = this.floor;
      else this.off += Math.max(-0.05 * el, Math.min(0.05 * el, this.floor - this.off));
    }
    this.raw = raw; this.at = now;
    const t = this.st + this.off;
    clock.late(now - t);
    return t;
  }
}

/** Shortest signed angle from a to b. */
const dAng = (a: number, b: number) => { const d = b - a; return Math.atan2(Math.sin(d), Math.cos(d)); };

/** One remote's timed samples (t, x, y, z, ry) in a fixed ring: no allocation per sample or per frame. */
export class SampleBuf {
  private d = new Float64Array(INTERP.ring * 5);
  private head = -1; // index of the newest
  n = 0;
  /** Output of sample(). */
  x = 0; y = 0; z = 0; ry = 0;

  clear() { this.n = 0; this.head = -1; }
  private at(i: number) { return ((this.head - i + INTERP.ring) % INTERP.ring) * 5; } // i = 0 newest, 1 older, …
  get newestT() { return this.n ? this.d[this.at(0)] : NaN; }
  /** Stamp for a sample with no sender clock (an older client): its arrival, but at least 0.8 cadence after the last
   *  sample, so a bunch released together after a stall is spread out instead of skipped through. */
  arrivalStamp(now: number) { return this.n ? Math.max(now, this.d[this.at(0)] + 0.8 * INTERP.patchMs) : now; }

  /** Add a sample. Returns true if it was a teleport (history dropped: draw it right there). */
  push(t: number, x: number, y: number, z: number, ry: number): boolean {
    let snap = this.n === 0;
    if (this.n) {
      const o = this.at(0), dx = x - this.d[o + 1], dy = y - this.d[o + 2], dz = z - this.d[o + 3];
      if (dx * dx + dy * dy + dz * dz > INTERP.snapDist2) { this.clear(); snap = true; this.snapped = true; }
      else if (t <= this.d[o]) t = this.d[o] + 1; // keep the timeline strictly increasing
      else if (t - this.d[o] > 2 * INTERP.patchMs) {
        // first move after standing still: it was still there one cadence ago (else the first step would be skipped)
        const x0 = this.d[o + 1], y0 = this.d[o + 2], z0 = this.d[o + 3], r0 = this.d[o + 4];
        this.head = (this.head + 1) % INTERP.ring;
        const q = this.head * 5; this.d[q] = t - INTERP.patchMs; this.d[q + 1] = x0; this.d[q + 2] = y0; this.d[q + 3] = z0; this.d[q + 4] = r0;
        if (this.n < INTERP.ring) this.n++;
      }
    }
    this.head = (this.head + 1) % INTERP.ring;
    const o = this.head * 5, D = this.d;
    D[o] = t; D[o + 1] = x; D[o + 2] = y; D[o + 3] = z; D[o + 4] = ry;
    if (this.n < INTERP.ring) this.n++;
    return snap;
  }

  /**
   * Position at render time R into x / y / z / ry. `stalled` = no patch at all has arrived since this remote's newest
   * sample (so it may still be moving: extrapolate a little); otherwise it simply stopped there.
   * Returns true when R is past the newest sample of a remote that was moving (an underrun worth buffering against).
   */
  sample(R: number, stalled: boolean): boolean {
    const under = this.raw(R, stalled);
    // After an underrun (extrapolated or held) the real samples usually disagree a little: blend that error out over
    // ~100 ms instead of jumping. A teleport (push() dropped the history) clears it.
    const dt = this.lastR === this.lastR ? Math.max(0, R - this.lastR) : 0;
    this.lastR = R;
    if (this.snapped) { this.snapped = false; this.ex = this.ey = this.ez = 0; }
    else if (this.held && !under && this.px === this.px) {
      this.ex = this.px - this.x; this.ey = this.py - this.y; this.ez = this.pz - this.z;
      if (this.ex * this.ex + this.ez * this.ez > 9) this.ex = this.ey = this.ez = 0; // > 3 m off: just go there
    }
    this.held = under;
    if (this.ex || this.ey || this.ez) {
      const k = Math.exp(-dt / 40);
      this.ex *= k; this.ey *= k; this.ez *= k;
      if (Math.abs(this.ex) + Math.abs(this.ez) + Math.abs(this.ey) < 1e-3) this.ex = this.ey = this.ez = 0;
      this.x += this.ex; this.y += this.ey; this.z += this.ez;
    }
    this.px = this.x; this.py = this.y; this.pz = this.z;
    return under;
  }
  private lastR = NaN;
  private held = false;
  private snapped = false;
  private ex = 0; private ey = 0; private ez = 0;
  private px = NaN; private py = 0; private pz = 0;

  private raw(R: number, stalled: boolean): boolean {
    const D = this.d;
    if (!this.n) return false;
    const o0 = this.at(0);
    if (R >= D[o0] || this.n === 1) {
      this.x = D[o0 + 1]; this.y = D[o0 + 2]; this.z = D[o0 + 3]; this.ry = D[o0 + 4];
      if (this.n === 1 || !stalled) return false;
      const o1 = this.at(1), span = D[o0] - D[o1];
      if (span < 0.5 * INTERP.patchMs || span > 4 * INTERP.patchMs) return false;
      const vx = (D[o0 + 1] - D[o1 + 1]) / span, vz = (D[o0 + 3] - D[o1 + 3]) / span;
      if (vx === 0 && vz === 0) return false;
      if (vx * vx + vz * vz > INTERP.maxExtrapSpeed2) return true; // implausible: hold (still an underrun)
      // out to extrapMs past the newest sample, then back to it over as long again: a remote that simply stopped while
      // nothing else changed (no patch tells us) ends where it really is
      const late = R - D[o0], X = INTERP.extrapMs, e = late <= X ? late : Math.max(0, 2 * X - late);
      this.x += vx * e; this.z += vz * e; this.y += ((D[o0 + 2] - D[o1 + 2]) / span) * e;
      return true;
    }
    // find the pair (older, newer) around R
    for (let i = 1; i < this.n; i++) {
      const oa = this.at(i), ob = this.at(i - 1);
      if (R >= D[oa] || i === this.n - 1) {
        const span = D[ob] - D[oa];
        const k = span > 0 ? Math.max(0, Math.min(1, (R - D[oa]) / span)) : 1;
        this.x = D[oa + 1] + (D[ob + 1] - D[oa + 1]) * k;
        this.y = D[oa + 2] + (D[ob + 2] - D[oa + 2]) * k;
        this.z = D[oa + 3] + (D[ob + 3] - D[oa + 3]) * k;
        this.ry = D[oa + 4] + dAng(D[oa + 4], D[ob + 4]) * k;
        return false;
      }
    }
    return false;
  }
}

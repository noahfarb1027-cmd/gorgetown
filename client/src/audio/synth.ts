/**
 * Procedural sound bank for the world audio (no audio files: every sound is generated here at start-up).
 *
 *  - loop beds (seamless, stereo): wind (low rumble + slow gusts), rain, waterfall roar, crowd voices (formant
 *    babble, no noise wash), cricket chorus
 *  - one-shot sample sets: footsteps per surface (4 variants each), bird phrases (6 songs)
 *  - bells (additive inharmonic partials) and light UI blips, scheduled as oscillators on demand
 *
 * Everything takes a BaseAudioContext, so the same code renders into an OfflineAudioContext for QA
 * (scripts/qa/audio.cjs). Low-band beds are generated at reduced sample rates (cheaper; WebAudio resamples).
 * A seeded RNG keeps the bank deterministic.
 */

export type Surface = "grass" | "turf" | "gravel" | "asphalt" | "concrete" | "pavers" | "snow" | "wood" | "tile" | "carpet" | "stone";
export const SURFACES: Surface[] = ["grass", "turf", "gravel", "asphalt", "concrete", "pavers", "snow", "wood", "tile", "carpet", "stone"];
export type Bed = "wind" | "rain" | "falls" | "crowd" | "crickets";
export const BEDS: Bed[] = ["wind", "rain", "falls", "crowd", "crickets"];

// ───────────────────────── tiny DSP kit (in-place on Float32Arrays) ─────────────────────────

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
type R = () => number;

/** RBJ biquad, applied in place. */
function biquad(x: Float32Array, type: "lp" | "hp" | "bp" | "peak", f: number, q: number, sr: number, gainDb = 0) {
  const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (type === "lp") { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === "hp") { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === "bp") { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const x0 = x[i], y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x0; y2 = y1; y1 = y0; x[i] = y0; }
  return x;
}
function white(n: number, r: R) { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = r() * 2 - 1; return x; }
/** Pink noise (Paul Kellet's economy filter). */
function pink(n: number, r: R) {
  const x = new Float32Array(n); let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) { const w = r() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; x[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
  return x;
}
function brown(n: number, r: R) { const x = new Float32Array(n); let y = 0; for (let i = 0; i < n; i++) { y = (y + (r() * 2 - 1) * 0.02) * 0.998; x[i] = y * 3.5; } return x; }
/** Make x (n + fade samples) loop seamlessly: crossfade its tail into its head (equal power), return the first n. */
function loopify(x: Float32Array, n: number) {
  const f = x.length - n, out = x.slice(0, n);
  for (let i = 0; i < f; i++) { const t = i / f, a = Math.sin(t * Math.PI / 2), b = Math.cos(t * Math.PI / 2); out[i] = x[i] * a + x[n + i] * b; }
  return out;
}
function peakNorm(chs: Float32Array[], peak: number) {
  let m = 1e-9; for (const c of chs) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i]));
  const k = peak / m; for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= k;
}
/** Raw generated audio: sample rate + channels (what the bank worker posts back). */
export interface Raw { sr: number; chs: Float32Array[] }
export function toAudio(ctx: BaseAudioContext, raw: Raw): AudioBuffer {
  const b = ctx.createBuffer(raw.chs.length, raw.chs[0].length, raw.sr);
  raw.chs.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return b;
}
/** Slow random gain curve (smoothed random walk), mean ~1. */
function wobble(n: number, sr: number, rateHz: number, depth: number, r: R) {
  const x = new Float32Array(n), k = Math.exp(-2 * Math.PI * rateHz / sr); let v = 0, target = 0, next = 0;
  for (let i = 0; i < n; i++) { if (i >= next) { target = r() * 2 - 1; next = i + Math.floor(sr / rateHz * (0.5 + r())); } v = target + (v - target) * k; x[i] = 1 + depth * v; }
  return x;
}

// ───────────────────────── loop beds ─────────────────────────

/** Seamless stereo loop for a bed. */
export function makeBed(ctx: BaseAudioContext, kind: Bed, seed = 7): AudioBuffer { return toAudio(ctx, bedRaw(kind, seed)); }
export function bedRaw(kind: Bed, seed = 7): Raw {
  const r = rng(seed + kind.length * 101);
  const SR = { wind: 8000, rain: 32000, falls: 32000, crowd: 16000, crickets: 22050 }[kind];
  const sec = { wind: 16, rain: 4, falls: 5, crowd: 10, crickets: 4 }[kind];
  const n = Math.floor(SR * sec), fade = Math.floor(SR * 0.6);
  const ch = (gen: (len: number) => Float32Array) => loopify(gen(n + fade), n);
  let L: Float32Array, Rt: Float32Array;
  if (kind === "wind") {
    // low rumble, no hiss: brown-dominated noise through a hard 4-pole low-pass (~240 Hz), with slow gusts
    // (~0.06 Hz, i.e. a gust every 10–20 s, the loop is 16 s) that sink close to silence between them
    const gen = (len: number) => {
      const p = pink(len, r), b = brown(len, r);
      for (let i = 0; i < len; i++) p[i] = p[i] * 0.15 + b[i];
      biquad(p, "lp", 240, 0.6, SR); biquad(p, "lp", 240, 0.6, SR); biquad(p, "hp", 35, 0.7, SR);
      const g = wobble(len, SR, 0.06, 0.85, r); for (let i = 0; i < len; i++) { const k = Math.max(0.06, g[i]); p[i] *= k * k; }
      return p;
    };
    L = ch(gen); Rt = ch(gen);
  } else if (kind === "rain") {
    const gen = (len: number) => {
      const x = white(len, r); biquad(x, "hp", 900, 0.7, SR); biquad(x, "lp", 9000, 0.7, SR);
      for (let i = 0; i < len; i++) x[i] *= 0.35;
      // droplets: tiny decaying ticks at random pitch
      const drops = Math.floor(len / SR * 60);
      for (let d = 0; d < drops; d++) {
        const at = Math.floor(r() * (len - 800)), f = 2000 + r() * 5000, a = 0.2 + r() * 0.6, dec = 0.0015 + r() * 0.003;
        // decaying sine by recurrence (no per-sample exp/sin)
        const w = 2 * Math.PI * f / SR, k2 = 2 * Math.cos(w), dk = Math.exp(-1 / (dec * SR));
        let y1 = 0, y2 = -Math.sin(w), env = a;
        for (let i = 0; i < 700; i++) { const y0 = k2 * y1 - y2; y2 = y1; y1 = y0; x[at + i] += env * y0; env *= dk; }
      }
      return x;
    };
    L = ch(gen); Rt = ch(gen);
  } else if (kind === "falls") {
    const gen = (len: number) => {
      const p = pink(len, r), b = brown(len, r), w = white(len, r);
      biquad(w, "bp", 3500, 0.5, SR);
      for (let i = 0; i < len; i++) p[i] = p[i] * 1.0 + b[i] * 0.9 + w[i] * 0.25;
      biquad(p, "peak", 350, 0.8, SR, 6); biquad(p, "lp", 6500, 0.7, SR); biquad(p, "hp", 35, 0.7, SR);
      const g = wobble(len, SR, 2.5, 0.12, r); for (let i = 0; i < len; i++) p[i] *= g[i];
      return p;
    };
    L = ch(gen); Rt = ch(gen);
  } else if (kind === "crowd") {
    // voices, not noise: eight talkers (three near, five further off), each a glottal pulse train with a spectral tilt
    // through three vowel formants (F1–F3, speech-like bandwidths), syllables at ~4–6 Hz with a falling pitch contour
    // per utterance, and real pauses. No noise wash: between words it is quiet, so it reads as people talking.
    const VOW: [number, number, number][] = [[730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010], [570, 840, 2410], [300, 870, 2240], [660, 1720, 2410], [490, 1350, 1690], [440, 1020, 2240]];
    const len = n + fade; L = new Float32Array(len); Rt = new Float32Array(len);
    for (let v = 0; v < 8; v++) {
      const near = v < 3, f0 = (r() < 0.5 ? 115 : 210) * (0.88 + r() * 0.24), pan = r(), amp0 = near ? 1 : 0.3 + r() * 0.25, src = new Float32Array(len);
      let ph = 0, tilt = 0, i = Math.floor(r() * SR * 1.5);
      while (i < len) { // one utterance: 3–9 syllables, then a pause
        const syl = 3 + Math.floor(r() * 7), u0 = i;
        let uLen = 0; const durs: number[] = []; for (let s = 0; s < syl; s++) { const d = Math.floor(SR * (0.15 + r() * 0.11)); durs.push(d); uLen += d; }
        for (let s = 0; s < syl && i < len; s++) {
          const d = durs[s], [F1, F2, F3] = VOW[Math.floor(r() * VOW.length)], stress = r() < 0.3 ? 1.08 : 1;
          const seg = new Float32Array(d);
          for (let k = 0; k < d; k++) {
            const u = (i + k - u0) / uLen, f = f0 * stress * (1.1 - 0.2 * u); // declination over the utterance
            ph += f / SR; if (ph >= 1) ph -= 1;
            const g = ph < 0.55 ? 0.5 - 0.5 * Math.cos(Math.PI * ph / 0.55) : Math.cos(0.5 * Math.PI * (ph - 0.55) / 0.45); // Rosenberg-style pulse
            tilt += 0.35 * (g - tilt); seg[k] = tilt - 0.5 + (r() * 2 - 1) * 0.01;
          }
          const a = seg.slice(), b = seg.slice(), c = seg; biquad(a, "bp", F1, F1 / 90, SR); biquad(b, "bp", F2, F2 / 110, SR); biquad(c, "bp", F3, F3 / 170, SR);
          const amp = amp0 * (0.6 + r() * 0.4);
          for (let k = 0; k < d && i + k < len; k++) { const q = Math.sin(Math.PI * k / d), e = q * Math.sqrt(q); src[i + k] += (a[k] + b[k] * 0.55 + c[k] * 0.3) * e * amp; }
          i += d + (r() < 0.25 ? Math.floor(SR * (0.03 + r() * 0.06)) : 0);
        }
        i += Math.floor(SR * (0.5 + r() * 1.8));
      }
      if (!near) biquad(src, "lp", 1800, 0.7, SR); // further away: duller
      for (let k = 0; k < len; k++) { L[k] += src[k] * (1 - pan * 0.7); Rt[k] += src[k] * (0.3 + pan * 0.7); }
    }
    for (const x of [L, Rt]) { biquad(x, "hp", 110, 0.7, SR); biquad(x, "lp", 3400, 0.7, SR); }
    L = loopify(L, n); Rt = loopify(Rt, n);
  } else {
    // cricket chorus: each cricket chirps on a period that divides the loop (seamless), 3–4 pulses per chirp
    L = new Float32Array(n); Rt = new Float32Array(n);
    for (let c = 0; c < 7; c++) {
      const f = 3700 + r() * 1100, per = Math.floor(n / (6 + Math.floor(r() * 8))), pulses = 3 + Math.floor(r() * 2), amp = (0.3 + r() * 0.7) * (c < 2 ? 1 : 0.45), pan = r();
      const off = Math.floor(r() * per * 0.5), pl = Math.floor(SR * 0.012), gap = Math.floor(SR * 0.028);
      for (let s = off; s + pulses * (pl + gap) < n; s += per) for (let p = 0; p < pulses; p++) {
        const at = s + p * (pl + gap); let ph = r();
        for (let k = 0; k < pl; k++) { ph += f / SR; const e = Math.sin(Math.PI * k / pl); const y = Math.sin(2 * Math.PI * ph) * e * amp; L[at + k] += y * (1 - pan * 0.8); Rt[at + k] += y * (0.2 + pan * 0.8); }
      }
    }
  }
  peakNorm([L, Rt], 0.8);
  return { sr: SR, chs: [L, Rt] };
}

// ───────────────────────── footsteps ─────────────────────────

interface StepSpec { lp?: number; dur: number; thump: [number, number, number]; body: [("lp" | "bp" | "hp"), number, number, number, number]; grains?: [number, number, number, number]; ring?: [number, number, number] }
// lp: overall low-pass (default 6500 Hz); thump: [freq Hz, amp, decay s]; body: [filter, freq, Q, amp, decay s]; grains: [count, freq, amp, spread s]; ring: [freq, amp, decay]
const STEP: Record<Surface, StepSpec> = {
  grass:    { dur: 0.22, lp: 5500, thump: [70, 0.3, 0.03], body: ["bp", 2600, 0.6, 0.35, 0.08], grains: [14, 3800, 0.12, 0.08] },
  turf:     { dur: 0.18, thump: [90, 0.35, 0.03], body: ["bp", 1400, 0.8, 0.45, 0.05], grains: [6, 3000, 0.1, 0.04] },
  gravel:   { dur: 0.26, thump: [80, 0.3, 0.03], body: ["bp", 1500, 0.7, 0.3, 0.06], grains: [40, 2400, 0.35, 0.12] },
  asphalt:  { dur: 0.16, thump: [110, 0.5, 0.025], body: ["bp", 1300, 1.0, 0.6, 0.035] },
  concrete: { dur: 0.16, thump: [120, 0.5, 0.022], body: ["bp", 1900, 1.3, 0.7, 0.03], ring: [3200, 0.05, 0.03] },
  pavers:   { dur: 0.16, thump: [130, 0.45, 0.022], body: ["bp", 2300, 1.6, 0.7, 0.03], grains: [5, 3500, 0.12, 0.02] },
  snow:     { dur: 0.32, lp: 5000, thump: [60, 0.3, 0.05], body: ["bp", 2800, 0.6, 0.15, 0.12], grains: [70, 2600, 0.3, 0.16] },
  wood:     { dur: 0.22, thump: [140, 0.8, 0.06], body: ["bp", 650, 2.2, 0.5, 0.05], ring: [420, 0.12, 0.08] },
  tile:     { dur: 0.16, lp: 9000, thump: [150, 0.35, 0.02], body: ["bp", 2800, 2.4, 0.75, 0.025], ring: [4100, 0.08, 0.04] },
  carpet:   { dur: 0.16, lp: 1500, thump: [80, 0.45, 0.04], body: ["lp", 450, 0.7, 0.35, 0.05] },
  stone:    { dur: 0.2, thump: [110, 0.5, 0.025], body: ["bp", 1700, 1.6, 0.65, 0.035], ring: [2600, 0.06, 0.06] },
};

/** Four variants of one footstep (mono, ~0.2 s). */
export function makeSteps(ctx: BaseAudioContext, s: Surface, seed = 11): AudioBuffer[] { return stepsRaw(s, seed).map((r) => toAudio(ctx, r)); }
export function stepsRaw(s: Surface, seed = 11): Raw[] {
  const SR = 24000, spec = STEP[s], out: Raw[] = []; // content is under ~9 kHz: 24 kHz halves the work
  for (let v = 0; v < 4; v++) {
    const r = rng(seed * 31 + v * 977 + s.length * 13 + s.charCodeAt(0)), n = Math.floor(SR * spec.dur), x = new Float32Array(n);
    // heel thump: a falling low sine
    const [tf, ta, td] = spec.thump; let ph = 0;
    { const k1 = Math.exp(-1 / (0.01 * SR)), k2 = Math.exp(-1 / (td * SR)); let e1 = 1, e2 = ta;
      for (let i = 0; i < n; i++) { const t = i / SR; ph += tf * (1 + 1.5 * e1) / SR; x[i] += e2 * Math.sin(2 * Math.PI * ph) * Math.min(1, t / 0.002); e1 *= k1; e2 *= k2; } }
    // body: filtered noise burst (heel then toe, a few ms apart)
    const [ft, ff, fq, fa, fd] = spec.body, nb = white(n, r);
    biquad(nb, ft, ff * (0.9 + r() * 0.2), fq, SR);
    const toe = 0.035 + r() * 0.03;
    { const k1 = Math.exp(-1 / (fd * SR)), k2 = Math.exp(-1 / (fd * 0.8 * SR)), it = Math.floor(toe * SR); let e1 = 1, e2 = 0.6;
      for (let i = 0; i < n; i++) { const e = e1 * Math.min(1, i / (0.003 * SR)) + (i > it ? e2 : 0); x[i] += nb[i] * fa * e * 2.2; e1 *= k1; if (i > it) e2 *= k2; } }
    // grains: crunch / crackle (gravel, snow, dry grass)
    if (spec.grains) {
      const [cnt, gf, ga, spread] = spec.grains, gl = Math.floor(SR * 0.004), g = white(gl * cnt, r);
      biquad(g, "bp", gf, 1.2, SR);
      for (let k = 0; k < cnt; k++) {
        const at = Math.floor(SR * (0.004 + spread * Math.pow(r(), 0.7))), a = ga * (0.3 + r()) * 2.5;
        for (let i = 0; i < gl && at + i < n; i++) x[at + i] += g[k * gl + i] * a * Math.sin(Math.PI * i / gl);
      }
    }
    // ring: a short tonal resonance (hollow boards, hard tile)
    if (spec.ring) { const [rf, ra, rd] = spec.ring, f = rf * (0.95 + r() * 0.1); const k = Math.exp(-1 / (rd * SR)); let e = ra; for (let i = 0; i < n; i++) { x[i] += e * Math.sin(2 * Math.PI * f * i / SR); e *= k; } }
    biquad(x, "lp", spec.lp ?? 6500, 0.7, SR);
    // fade the tail to exactly zero
    const tail = Math.floor(n * 0.25); for (let i = 0; i < tail; i++) x[n - 1 - i] *= i / tail;
    peakNorm([x], 0.9 * (0.85 + r() * 0.15));
    out.push({ sr: SR, chs: [x] });
  }
  return out;
}

// ───────────────────────── birds ─────────────────────────

/** Six short songs (mono): chickadee "fee-bee", cardinal slurs, robin carol, sparrow trill, warbler buzz-up, chip notes. */
export function makeBirds(ctx: BaseAudioContext, seed = 5): AudioBuffer[] { return birdsRaw(seed).map((b) => toAudio(ctx, b)); }
export function birdsRaw(seed = 5): Raw[] {
  const SR = 32000, r = rng(seed), out: Raw[] = [];
  // note = [start s, dur s, f0, f1, amp]; frequency glides exponentially f0→f1, smooth envelope, a touch of vibrato
  const songs: [number, number, number, number, number][][] = [
    [[0, 0.32, 4000, 3950, 1], [0.38, 0.38, 3400, 3350, 0.85]],
    [[0, 0.22, 4200, 1900, 1], [0.27, 0.22, 4100, 1900, 1], [0.54, 0.22, 4000, 1850, 0.95], [0.85, 0.09, 2100, 2600, 0.7], [0.96, 0.09, 2100, 2600, 0.7], [1.07, 0.09, 2100, 2600, 0.7]],
    [[0, 0.16, 2400, 2900, 0.9], [0.2, 0.14, 2900, 2500, 1], [0.48, 0.16, 2300, 2800, 0.85], [0.68, 0.15, 2800, 2350, 0.9], [1.0, 0.18, 2500, 3000, 0.8]],
    [[0, 0.06, 3800, 3600, 0.7], [0.1, 0.06, 3800, 3600, 0.7], [0.2, 0.06, 3800, 3600, 0.7], [0.34, 0.25, 5200, 4800, 0.6], ...Array.from({ length: 9 }, (_, i) => [0.62 + i * 0.045, 0.03, 4400, 3700, 0.55] as [number, number, number, number, number])],
    [...Array.from({ length: 6 }, (_, i) => [i * 0.11, 0.07, 5000 + i * 120, 6200 + i * 150, 0.5 + i * 0.07] as [number, number, number, number, number]), [0.7, 0.14, 6800, 7600, 0.9]],
    [[0, 0.025, 6000, 4500, 0.9], [0.3, 0.025, 6000, 4500, 0.8], [0.75, 0.025, 6100, 4600, 0.85]],
  ];
  for (const song of songs) {
    const end = Math.max(...song.map((nt) => nt[0] + nt[1])) + 0.05, n = Math.floor(SR * end), x = new Float32Array(n), vib = 25 + r() * 20;
    for (const [st, d, f0, f1, a] of song) {
      const i0 = Math.floor(st * SR), m = Math.floor(d * SR); let ph = 0;
      for (let k = 0; k < m && i0 + k < n; k++) {
        const t = k / m, f = f0 * Math.pow(f1 / f0, t) * (1 + 0.012 * Math.sin(2 * Math.PI * vib * k / SR));
        ph += f / SR; const e = Math.sin(Math.PI * t);
        x[i0 + k] += a * e * (Math.sin(2 * Math.PI * ph) + 0.12 * Math.sin(4 * Math.PI * ph));
      }
    }
    peakNorm([x], 0.8);
    out.push({ sr: SR, chs: [x] });
  }
  return out;
}

// ───────────────────────── bells ─────────────────────────

/** Bell partials relative to the strike note: [ratio, amp, decay s]: hum, prime, minor-third tierce, quint, nominal, upper partials. */
const PARTIALS: [number, number, number][] = [[0.5, 0.55, 7], [1, 1, 5], [1.183, 0.45, 3.2], [1.506, 0.28, 2.4], [2, 0.42, 1.9], [2.51, 0.16, 1.3], [2.98, 0.14, 1.0], [4.07, 0.06, 0.6]];

/** Schedule one bell stroke into `out` at ctx time `t` (velocity 0..1). Hum is doubled and detuned slightly so it beats. */
export function bellStrike(ctx: BaseAudioContext, out: AudioNode, midi: number, t: number, vel = 1) {
  const f0 = 440 * Math.pow(2, (midi - 69) / 12), g = ctx.createGain();
  g.gain.value = vel * 0.18; g.connect(out);
  let longest = 0;
  for (const [ratio, amp, dec0] of PARTIALS) {
    const dec = dec0 * (midi < 60 ? 1.5 : 1), o = ctx.createOscillator(), e = ctx.createGain();
    o.frequency.value = f0 * ratio * (ratio === 0.5 ? 1.0015 : 1);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(amp, t + 0.003); e.gain.setTargetAtTime(0, t + 0.003, dec / 4.6);
    o.connect(e).connect(g); o.start(t); o.stop(t + dec + 0.1); longest = Math.max(longest, dec);
  }
  // clapper strike: a very short bright tick
  const k = ctx.createOscillator(), ke = ctx.createGain(); k.type = "triangle"; k.frequency.value = f0 * 5.4;
  ke.gain.setValueAtTime(0.12, t); ke.gain.exponentialRampToValueAtTime(0.0001, t + 0.05); k.connect(ke).connect(g); k.start(t); k.stop(t + 0.06);
  return t + longest;
}

// ───────────────────────── UI ─────────────────────────

export type UiSound = "click" | "open" | "close" | "toast";
/** Light UI blips: soft sine/triangle tones with fast envelopes, quiet by design. */
export function uiBlip(ctx: BaseAudioContext, out: AudioNode, kind: UiSound, t: number) {
  const tone = (f0: number, f1: number, at: number, dur: number, amp: number, type: OscillatorType = "sine") => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(amp, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(out); o.start(at); o.stop(at + dur + 0.02);
  };
  if (kind === "click") tone(1800, 1200, t, 0.035, 0.12, "triangle");
  else if (kind === "open") { tone(660, 700, t, 0.09, 0.12); tone(990, 1040, t + 0.06, 0.12, 0.1); }
  else if (kind === "close") { tone(990, 940, t, 0.08, 0.1); tone(660, 620, t + 0.05, 0.11, 0.1); }
  else { tone(1320, 1320, t, 0.18, 0.08); tone(1980, 1980, t + 0.07, 0.25, 0.06); }
}

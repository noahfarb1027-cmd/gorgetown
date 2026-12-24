/**
 * Avatar v3 clips: our own authored keyframes (docs/REFERENCE_SSIM.md "Avatar v3", originality guardrails). Numbers are
 * set from textbook adult gait data (sagittal hip / knee / ankle curves, pelvic rotation and obliquity, thorax
 * counter-rotation, arm swing; walking cadence ≈ 1.8–2.0 steps/s at 1.4 m/s, running 2.6–3.2) and tuned by eye, never
 * taken from another game.
 *
 * A pose is a Float32Array of channels (C) in radians (metres for the root offsets). Arm / leg channels are
 * anatomical and mirrored per side: x = flexion (forward +), z = abduction (out +), y = internal rotation; elbows and
 * knees flex positive; feet x = dorsiflexion (toes up +). avatar.ts turns them into bone rotations.
 * Cyclic clips are keyed over the gait cycle, phase 0 = left foot touch-down, 0.5 = right foot touch-down (the right
 * side is the left keys shifted half a cycle). Locomotion legs are driven by foot targets and two-bone IK
 * (locomotion.ts, ik.ts); the gait clips here author everything else: pelvis, spine, arms, head, swing arcs and the
 * heel-to-toe roll of the feet.
 */
export const enum C {
  RootY, RootZ, RootX,
  BodyX, BodyY, BodyZ,
  SpX, SpY, SpZ,
  ChX, ChY, ChZ,
  NkX, NkY,
  HdX, HdY, HdZ,
  ALx, ALy, ALz, ELx, ELy, ELz, HLx, HLz,
  ARx, ARy, ARz, ERx, ERy, ERz, HRx, HRz,
  LLx, LLy, LLz, KLx, FLx, FLz,
  LRx, LRy, LRz, KRx, FRx, FRz,
  N,
}
export const NCH = C.N as number;
export type Pose = Float32Array;
export const newPose = (): Pose => new Float32Array(NCH);

const D = Math.PI / 180;
/** Channel name → index (authoring in degrees except Root*, which are metres). */
const NAMES = ["RootY", "RootZ", "RootX", "BodyX", "BodyY", "BodyZ", "SpX", "SpY", "SpZ", "ChX", "ChY", "ChZ", "NkX", "NkY", "HdX", "HdY", "HdZ",
  "ALx", "ALy", "ALz", "ELx", "ELy", "ELz", "HLx", "HLz", "ARx", "ARy", "ARz", "ERx", "ERy", "ERz", "HRx", "HRz",
  "LLx", "LLy", "LLz", "KLx", "FLx", "FLz", "LRx", "LRy", "LRz", "KRx", "FRx", "FRz"] as const;
type Ch = (typeof NAMES)[number];
const IDX = Object.fromEntries(NAMES.map((n, i) => [n, i])) as Record<Ch, number>;
const unit = (i: number) => (i <= C.RootX ? 1 : D);

/** Left channel → its right twin (same meaning, other side); body / spine / head channels have none. */
const MIRROR: Partial<Record<number, number>> = {};
for (let i = 0; i < 8; i++) { MIRROR[C.ALx + i] = C.ARx + i; MIRROR[C.ARx + i] = C.ALx + i; }
for (let i = 0; i < 6; i++) { MIRROR[C.LLx + i] = C.LRx + i; MIRROR[C.LRx + i] = C.LLx + i; }

/** Static pose from named degrees. */
export function pose(v: Partial<Record<Ch, number>>, base?: Pose): Pose {
  const p = base ? base.slice() : newPose();
  for (const k in v) p[IDX[k as Ch]] = (v[k as Ch] as number) * unit(IDX[k as Ch]);
  return p;
}

// ───────────────────────── cyclic clips ─────────────────────────
type Keys = readonly (readonly [number, number])[];
/** A cyclic clip: per channel, keys [phase 0..1, value] (degrees / metres). `sym` adds the other side half a cycle on. */
export class Cycle {
  readonly ch: number[] = []; private readonly k: Float32Array[] = [];
  constructor(keys: Partial<Record<Ch, Keys>>, sym = true) {
    const add = (i: number, ks: Keys, shift: number, sign: number) => {
      const f = new Float32Array(ks.length * 2);
      const s = ks.map(([t, v]) => [((t + shift) % 1 + 1) % 1, v * sign * unit(i)] as const).sort((a, b) => a[0] - b[0]);
      s.forEach(([t, v], j) => { f[j * 2] = t; f[j * 2 + 1] = v; });
      this.ch.push(i); this.k.push(f);
    };
    for (const n in keys) {
      const i = IDX[n as Ch], ks = keys[n as Ch]!;
      add(i, ks, 0, 1);
      const m = MIRROR[i];
      if (sym && m !== undefined && !(NAMES[m] in keys)) add(m, ks, 0.5, 1);
    }
  }
  /** Add w × this clip at phase t (0..1) into out. Cyclic Catmull-Rom between keys. */
  addTo(out: Pose, t: number, w: number) {
    if (w <= 0) return;
    t = t - Math.floor(t);
    for (let c = 0; c < this.ch.length; c++) out[this.ch[c]] += w * sampleCyclic(this.k[c], t);
  }
}
function sampleCyclic(f: Float32Array, t: number): number {
  const n = f.length / 2;
  if (n === 1) return f[1];
  let i = n - 1;
  for (let j = 0; j < n; j++) if (f[j * 2] > t) { i = j - 1; break; }
  if (i < 0) i = n - 1;
  const i1 = (i + 1) % n, i0 = (i - 1 + n) % n, i2 = (i + 2) % n;
  let t1 = f[i * 2], t2 = f[i1 * 2]; if (t2 <= t1) t2 += 1;
  let tt = t; if (tt < t1) tt += 1;
  const u = (tt - t1) / Math.max(1e-6, t2 - t1);
  const p0 = f[i0 * 2 + 1], p1 = f[i * 2 + 1], p2 = f[i1 * 2 + 1], p3 = f[i2 * 2 + 1];
  const u2 = u * u, u3 = u2 * u;
  return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
}
/** Non-cyclic key curve [x, v] sampled with smooth (Hermite) steps; used for foot roll and swing arcs. */
export function curve(ks: Keys, x: number): number {
  if (x <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++) if (x <= ks[i][0]) {
    const [a, va] = ks[i - 1], [b, vb] = ks[i], u = (x - a) / (b - a), s = u * u * (3 - 2 * u);
    return va + (vb - va) * s;
  }
  return ks[ks.length - 1][1];
}

// ───────────────────────── gaits ─────────────────────────
export interface Gait {
  name: "walk" | "jog" | "run" | "sprint";
  /** Reference speed (m/s): the blend tree weights gaits by distance to it. */
  ref: number;
  /** Stance fraction of the cycle at ref (one foot on the ground). */
  duty: number;
  /** Swing foot: peak lift of the ankle (m) and where in the swing it peaks (0..1); heel kick back early in swing (m). */
  lift: number; liftAt: number; kick: number;
  /** Foot pitch (deg, toes up +) over stance (0 touch-down → 1 toe-off) and over swing (0 lift-off → 1 touch-down). */
  stancePitch: Keys; swingPitch: Keys;
  /** Where the foot lands, as a fraction of the contact length ahead of the hip (rest behind). */
  ahead: number;
  /** Step width: ankle distance from the centre line (m). */
  width: number;
  cycle: Cycle;
}

/** Walk (≈ 1.2–2 m/s): pelvis bob lowest at double support, ±5° pelvic rotation, ±3° obliquity, arms swing ±17°. */
const WALK = new Cycle({
  RootY: [[0, -0.024], [0.1, -0.012], [0.25, 0.006], [0.4, -0.01], [0.5, -0.024], [0.6, -0.012], [0.75, 0.006], [0.9, -0.01]],
  RootX: [[0, -0.004], [0.25, -0.016], [0.5, 0.004], [0.75, 0.016]],
  BodyX: [[0, -3], [0.25, -2], [0.5, -3], [0.75, -2]],
  BodyY: [[0, -5], [0.5, 5]],
  BodyZ: [[0, 0], [0.12, -3], [0.38, 0.5], [0.5, 0], [0.62, 3], [0.88, -0.5]],
  SpY: [[0, 2], [0.5, -2]],
  ChY: [[0, 7], [0.5, -7]],
  ChZ: [[0, 0], [0.12, 1.5], [0.5, 0], [0.62, -1.5]],
  ChX: [[0, 1], [0.25, 0], [0.5, 1], [0.75, 0]],
  HdX: [[0, 1.5], [0.25, -0.5], [0.5, 1.5], [0.75, -0.5]],
  ALx: [[0, -17], [0.5, 19]], ALz: [[0, 7], [0.5, 6]], ALy: [[0, 4], [0.5, 8]],
  ELx: [[0, 12], [0.5, 30]], ELy: [[0, 0], [0.5, 0]],
  HLx: [[0, -4], [0.5, 6]], HLz: [[0, 3], [0.5, 3]],
});
const JOG = new Cycle({
  RootY: [[0, -0.03], [0.15, -0.045], [0.32, 0.012], [0.5, -0.03], [0.65, -0.045], [0.82, 0.012]],
  RootX: [[0, -0.008], [0.25, -0.01], [0.5, 0.008], [0.75, 0.01]],
  BodyX: [[0, -6], [0.2, -7], [0.5, -6], [0.7, -7]],
  BodyY: [[0, -6], [0.5, 6]],
  BodyZ: [[0, 0], [0.1, -3], [0.35, 0.5], [0.5, 0], [0.6, 3], [0.85, -0.5]],
  SpX: [[0, -1], [0.5, -1]],
  SpY: [[0, 3], [0.5, -3]],
  ChY: [[0, 10], [0.5, -10]],
  ChX: [[0, 2], [0.2, 0], [0.5, 2], [0.7, 0]],
  HdX: [[0, 4], [0.2, 2], [0.5, 4], [0.7, 2]],
  ALx: [[0, -28], [0.5, 30]], ALz: [[0, 10], [0.5, 8]], ALy: [[0, 10], [0.5, 18]],
  ELx: [[0, 62], [0.5, 84]],
  HLx: [[0, -2], [0.5, 4]], HLz: [[0, 4], [0.5, 4]],
});
const RUN = new Cycle({
  RootY: [[0, -0.03], [0.14, -0.058], [0.32, 0.025], [0.5, -0.03], [0.64, -0.058], [0.82, 0.025]],
  RootX: [[0, -0.006], [0.25, -0.008], [0.5, 0.006], [0.75, 0.008]],
  BodyX: [[0, -8], [0.18, -10], [0.5, -8], [0.68, -10]],
  BodyY: [[0, -7], [0.5, 7]],
  BodyZ: [[0, 0], [0.1, -2.5], [0.35, 0.5], [0.5, 0], [0.6, 2.5], [0.85, -0.5]],
  SpX: [[0, -2], [0.5, -2]],
  SpY: [[0, 4], [0.5, -4]],
  ChY: [[0, 12], [0.5, -12]],
  ChX: [[0, 1], [0.2, -1], [0.5, 1], [0.7, -1]],
  HdX: [[0, 7], [0.2, 5], [0.5, 7], [0.7, 5]],
  ALx: [[0, -42], [0.5, 46]], ALz: [[0, 12], [0.5, 9]], ALy: [[0, 12], [0.5, 22]],
  ELx: [[0, 70], [0.5, 98]],
  HLx: [[0, 0], [0.5, 4]], HLz: [[0, 3], [0.5, 3]],
});
/** Sprint: drive with the arms (bigger, faster swing), more forward lean, high knees, tall hips. */
const SPRINT = new Cycle({
  RootY: [[0, -0.025], [0.13, -0.05], [0.33, 0.035], [0.5, -0.025], [0.63, -0.05], [0.83, 0.035]],
  BodyX: [[0, -13], [0.18, -15], [0.5, -13], [0.68, -15]],
  BodyY: [[0, -6], [0.5, 6]],
  BodyZ: [[0, 0], [0.1, -2], [0.5, 0], [0.6, 2]],
  SpX: [[0, -3], [0.5, -3]],
  SpY: [[0, 4], [0.5, -4]],
  ChY: [[0, 11], [0.5, -11]],
  HdX: [[0, 11], [0.2, 9], [0.5, 11], [0.7, 9]],
  ALx: [[0, -55], [0.12, -60], [0.5, 66], [0.62, 70]], ALz: [[0, 9], [0.5, 6]], ALy: [[0, 10], [0.5, 22]],
  ELx: [[0, 72], [0.5, 100]],
  HLx: [[0, 4], [0.5, 4]],
});

export const GAITS: readonly Gait[] = [
  { name: "walk", ref: 1.6, duty: 0.6, lift: 0.07, liftAt: 0.32, kick: 0.02, ahead: 0.45, width: 0.075,
    stancePitch: [[0, 14], [0.12, 0], [0.58, 0], [0.8, -14], [1, -34]], swingPitch: [[0, -34], [0.3, -14], [0.75, 4], [1, 14]], cycle: WALK },
  { name: "jog", ref: 3.2, duty: 0.4, lift: 0.13, liftAt: 0.33, kick: 0.15, ahead: 0.46, width: 0.06,
    stancePitch: [[0, 8], [0.15, 0], [0.5, 0], [1, -38]], swingPitch: [[0, -38], [0.35, -30], [0.78, 2], [1, 8]], cycle: JOG },
  { name: "run", ref: 5.5, duty: 0.33, lift: 0.18, liftAt: 0.34, kick: 0.27, ahead: 0.44, width: 0.05,
    stancePitch: [[0, 5], [0.15, 0], [0.45, 0], [1, -42]], swingPitch: [[0, -42], [0.35, -40], [0.8, 0], [1, 5]], cycle: RUN },
  { name: "sprint", ref: 8, duty: 0.27, lift: 0.22, liftAt: 0.35, kick: 0.34, ahead: 0.42, width: 0.04,
    stancePitch: [[0, 0], [0.12, 0], [0.4, -4], [1, -46]], swingPitch: [[0, -46], [0.35, -42], [0.8, -4], [1, 0]], cycle: SPRINT },
];

/** Cadence (steps / s) by ground speed: published adult data (≈ 1.75 at 1.2 m/s, 1.95 at 1.7, 2.6–2.8 jogging, 3.2 sprinting). */
const CADENCE: Keys = [[0, 1.5], [0.6, 1.55], [1.2, 1.75], [1.7, 1.93], [2.2, 2.1], [2.8, 2.5], [3.5, 2.62], [5, 2.78], [6.5, 2.95], [8, 3.15], [12, 3.5], [20, 3.9]];
export function cadence(v: number): number { return curve(CADENCE, v); }

// ───────────────────────── idle ─────────────────────────
/** Breathing and a slow sway on top of every idle (period 4 s). */
export const BREATH = new Cycle({
  ChX: [[0, 0], [0.4, -1.4]], SpX: [[0, 0], [0.4, 0.5]], NkX: [[0, 0], [0.4, 0.6]],
  ALz: [[0, 0], [0.4, 1]], ARz: [[0, 0], [0.4, 1]],
}, false);
/** Idle variants (looped ≈ 10–14 s each, chosen at random; added to STAND): weight shift, look around, check phone. */
export const IDLE_SHIFT = new Cycle({
  RootX: [[0, -0.022], [0.38, -0.024], [0.5, 0.022], [0.88, 0.024]],
  RootY: [[0, -0.008], [0.25, -0.012], [0.5, -0.008], [0.75, -0.012]],
  BodyZ: [[0, 2.5], [0.38, 2.8], [0.5, -2.5], [0.88, -2.8]],
  ChZ: [[0, -1.8], [0.4, -2], [0.5, 1.8], [0.9, 2]],
  HdZ: [[0, -1], [0.5, 1]], HdY: [[0, -4], [0.3, 3], [0.6, 6], [0.85, -2]],
  ALx: [[0, 0], [0.5, 2]], ELx: [[0, -2], [0.5, 2]],
}, false);
export const IDLE_LOOK = new Cycle({
  RootX: [[0, -0.012], [0.5, 0.01]],
  BodyZ: [[0, 1.2], [0.5, -1]],
  NkY: [[0, 0], [0.12, 14], [0.3, 16], [0.42, 0], [0.55, -18], [0.75, -20], [0.88, 0]],
  HdY: [[0, 0], [0.12, 22], [0.3, 26], [0.42, 0], [0.55, -28], [0.75, -30], [0.88, 0]],
  HdX: [[0, 0], [0.2, 4], [0.32, -6], [0.6, 3], [0.8, 0]],
  ChY: [[0, 0], [0.2, 6], [0.42, 0], [0.65, -7], [0.88, 0]],
}, false);
/** Holding a phone in the right hand in front of the chest, glancing down at it. */
export const IDLE_PHONE = new Cycle({
  RootX: [[0, 0.016], [0.5, 0.018]],
  BodyZ: [[0, -1.8], [0.5, -2]],
  ARx: [[0, 36], [0.5, 38]], ARz: [[0, 2], [0.5, 2]], ARy: [[0, 22], [0.5, 24]], ERx: [[0, 92], [0.5, 94]], ERy: [[0, -55], [0.5, -55]], HRx: [[0, -15], [0.5, -13]],
  ALx: [[0, 16], [0.5, 18]], ALy: [[0, 12], [0.5, 12]], ELx: [[0, 58], [0.5, 60]], ELy: [[0, -30], [0.5, -30]],
  NkX: [[0, -16], [0.45, -18], [0.55, -6], [0.65, -17]], HdX: [[0, -16], [0.45, -18], [0.55, -4], [0.65, -17]],
  HdY: [[0, -4], [0.55, 8], [0.65, -4]],
}, false);
export const IDLES = [IDLE_SHIFT, IDLE_LOOK, IDLE_PHONE] as const;

/** Standing base pose: arms relaxed at the sides (elbows a little bent, palms in), knees soft. */
export const STAND = pose({ RootY: -0.012, ALz: 6, ARz: 6, ALx: 2, ARx: 2, ELx: 12, ERx: 12, ALy: 6, ARy: 6, HLz: 4, HRz: 4, HLx: -3, HRx: -3 });

// ───────────────────────── jumps, landings, air ─────────────────────────
/** Take-off: legs driving straight, arms swung up and forward. */
export const TAKEOFF = pose({ RootY: 0.02, BodyX: -6, ChX: 4, HdX: 6, ALx: 70, ARx: 70, ALz: 12, ARz: 12, ELx: 30, ERx: 30,
  LLx: 10, LRx: -12, KLx: 12, KRx: 18, FLx: -30, FRx: -38 });
/** Take-off anticipation, added on top for the first ~100 ms of a jump (avatar.ts ANTIC_S): hips dropped, knees bent,
 *  chest over the knees and the arms swung back — the push-off reads before the legs drive straight into TAKEOFF.
 *  Purely visual: the jump's impulse is applied on the press (player.ts launch), this only poses it. */
export const TAKEOFF_CROUCH = pose({ RootY: -0.14, RootZ: 0.02, BodyX: -12, ChX: -5, HdX: 10, ALx: -42, ARx: -42, ALz: 8, ARz: 8, ELx: 16, ERx: 16,
  LLx: 34, LRx: 30, KLx: 56, KRx: 50, FLx: -14, FRx: -12 });
/** Rising: knees tucked a little, arms up and out for balance. */
export const AIR_UP = pose({ RootY: 0.0, BodyX: -4, ChX: 3, HdX: 4, ALx: 40, ARx: 25, ALz: 32, ARz: 34, ELx: 40, ERx: 45,
  LLx: 52, LRx: 18, KLx: 78, KRx: 62, FLx: -18, FRx: -24 });
/** Falling: legs reach down for the ground, arms wider. */
export const AIR_DOWN = pose({ RootY: 0.0, BodyX: -2, HdX: -4, ALx: 20, ARx: 14, ALz: 48, ARz: 50, ELx: 28, ERx: 26,
  LLx: 28, LRx: 8, KLx: 30, KRx: 22, FLx: -12, FRx: -14 });
/** Long fall: arms circle (added over AIR_DOWN with a phase). */
export const FLAIL = new Cycle({ ALx: [[0, -40], [0.25, 20], [0.5, 60], [0.75, 20]], ALz: [[0, 60], [0.25, 90], [0.5, 50], [0.75, 30]], LLx: [[0, 10], [0.5, -10]], KLx: [[0, 10], [0.5, 25]] });
/** Landing crouch (scaled by impact): hips down and back, chest forward, arms forward for balance. Hard landing deeper. */
export const LAND_SOFT = pose({ RootY: -0.11, RootZ: 0.03, BodyX: -14, ChX: -5, HdX: 12, ALx: 24, ARx: 24, ALz: 14, ARz: 14, ELx: 30, ERx: 30 });
export const LAND_HARD = pose({ RootY: -0.3, RootZ: 0.06, BodyX: -34, SpX: -8, ChX: -10, HdX: 26, ALx: 48, ARx: 40, ALz: 22, ARz: 26, ELx: 22, ERx: 30, HLx: -30, HRx: -30 });

// ───────────────────────── sitting, scooter, emotes ─────────────────────────
/** Bench / chair / ledge (RootY set from the seat height at run time). */
export const SIT_SEAT = pose({ BodyX: -2, SpX: -3, ChX: -2, HdX: 2, LLx: 88, LRx: 86, LLz: 5, LRz: 5, KLx: 88, KRx: 84, FLx: 2, FRx: 4,
  ALx: 30, ARx: 28, ALz: 8, ARz: 8, ELx: 44, ERx: 40, ALy: 22, ARy: 22 });
/** On the grass: knees up, leaning back on the hands. */
export const SIT_GROUND = pose({ RootY: 0, BodyX: 12, SpX: 6, ChX: 2, HdX: -8, LLx: 118, LRx: 108, LLz: 9, LRz: 12, KLx: 128, KRx: 108, FLx: 10, FRx: 6,
  ALx: -38, ARx: -38, ALz: 18, ARz: 18, ELx: 6, ERx: 6, HLx: 60, HRx: 60 });
/** On a step: feet on the step below, forearms on the knees. */
export const SIT_STEP = pose({ BodyX: -8, SpX: -6, ChX: -4, HdX: 8, LLx: 84, LRx: 82, LLz: 4, LRz: 4, KLx: 56, KRx: 52, FLx: -6, FRx: -4,
  ALx: 46, ARx: 46, ALz: 6, ARz: 6, ELx: 38, ERx: 38, ALy: 30, ARy: 30 });
/** Kick scooter: sideways-ish stance on the deck, hands on the bar. */
export const SCOOT = pose({ RootY: 0.115, RootZ: 0.05, BodyX: -6, BodyY: 10, SpY: -6, HdY: -6, ALx: 56, ARx: 56, ALz: -6, ARz: -6, ELx: 22, ERx: 22,
  LLx: 3, LRx: -6, KLx: 8, KRx: 6 });
export const KICK = pose({ RootY: -0.03, LRx: -38, KRx: 32, FRx: -20 });
/** Emotes (arm overrides; the oscillating parts are added at run time). */
export const WAVE = pose({ ARz: 138, ARx: 12, ERx: 30, ERy: -10, ERz: 0, HdZ: 4 });
export const CHEER = pose({ ALz: 150, ARz: 150, ALx: 18, ARx: 18, ELx: 14, ERx: 14, HdX: 10 });
export const DANCE = pose({ ALz: 70, ARz: 70, ELx: 64, ERx: 64 });

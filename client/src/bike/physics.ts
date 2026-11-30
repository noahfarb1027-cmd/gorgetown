/**
 * Big Red Bikes — the ride model (docs/REFERENCE_SSIM.md "(b) Bike riding", spec "Big Red Bikes"). Pure functions and
 * plain numbers (no three.js), so scripts/qa/bike_physics.ts can test it under node.
 *
 * Our own tuning for Ithaca hills (not anyone else's numbers):
 *   pedalling   drive = A·(1 − v/vTop) + drag(vTop)·v/vTop, so the flat-ground top speed is exactly vTop
 *               (seated 8.5 m/s, standing 11.5 m/s) and the push fades as you spin out; it never pushes backwards
 *   coasting    rolling + air drag 0.1 + 0.0045·v², and full gravity along the slope (g·sin θ): Libe Slope and
 *               Buffalo St are a real climb and a fast descent (hard cap 16 m/s)
 *   braking     6.2 m/s² (from 8.5 m/s: ≈ 6 m); held at a stop it walks the bike backwards (≤ 1.2 m/s)
 *   steering    the yaw rate is limited by the steering lock at low speed (v·tan δ / L) and by the lean limit at
 *               speed (g·tan 25° / v), so the turn radius grows with speed; a slow pivot when nearly stopped
 *   lean        atan(v·ω / g), clamped to ±25°, with a short counter-steer dip when a turn starts
 *   gears       3, shifted automatically from cadence (and lower on climbs); cranks turn at v / development
 *   hop         Space: 3.6 m/s up (4.1 standing) under a game gravity of 22 m/s²
 */

export const BIKE = {
  /** Wheel radius (m), wheelbase (m), crank length (m). */
  WHEEL_R: 0.34, WHEELBASE: 1.06, CRANK: 0.17,
  /** Flat-ground top speed (m/s) and low-speed push (m/s²): seated / standing on the pedals. */
  TOP_SEATED: 8.5, TOP_STANDING: 11.5, ACC_SEATED: 2.9, ACC_STANDING: 3.7,
  /** Rolling + air drag (m/s²): DRAG0 + DRAG2·v². */
  DRAG0: 0.1, DRAG2: 0.0045,
  /** Brake (m/s²), slow walk-back speed (m/s), absolute speed cap (m/s). */
  BRAKE: 6.2, REVERSE: 1.2, VMAX: 16,
  /** Gravity (m/s²) for slopes; the hop uses a heavier game gravity. */
  G: 9.81, HOP_V: 3.6, HOP_V_STAND: 4.1, HOP_G: 22,
  /** Lean limit, steering lock (radians), top yaw rate (rad/s), slow pivot rate when nearly stopped (rad/s). */
  LEAN_MAX: (25 * Math.PI) / 180, STEER_MAX: (36 * Math.PI) / 180, YAW_MAX: 2.2, PIVOT: 0.9,
  /** Metres travelled per crank turn in each gear (wheel circumference 2.14 m × ratio 1.4 / 2.05 / 2.9). */
  GEARS: [3.0, 4.4, 6.2] as readonly number[],
  /** Auto-shift cadence band (crank turns per second ≈ 51–87 rpm). */
  SHIFT_UP: 1.45, SHIFT_DOWN: 0.85,
} as const;

export interface RideIn {
  /** Pedal effort 0..1 (W / joystick forward). */
  pedal: number;
  /** Brake 0..1 (S / joystick back). */
  brake: number;
  /** Steer −1 (right) … 1 (left): positive turns the heading up (avatar yaw +), i.e. to the rider's left. */
  steer: number;
  /** Standing on the pedals (Shift, or a steep climb). */
  stand: boolean;
  /** Hop requested this step. */
  hop: boolean;
}

export interface RideState {
  /** Speed along the heading (m/s; negative = walking it backwards). */
  v: number;
  /** Heading (Player.ry convention: facing −z at 0, + turns left) and its rate (rad/s). */
  yaw: number; yawRate: number;
  /** Front wheel steer angle (radians, + = left) and the lean (radians, + = leaning left). */
  steer: number; lean: number;
  /** Counter-steer dip (radians, added to the lean, decays). */
  counter: number;
  /** Gear 0..2, crank cadence (turns / s), crank angle (rad), wheel angle (rad). */
  gear: number; cadence: number; crank: number; wheel: number;
  /** Pedalling (drive applied) this step; seconds since the last pedal stroke. */
  pedalling: boolean; coastT: number;
  /** Hop height above the ground (m) and vertical speed (m/s); airborne while h > 0. */
  h: number; vy: number;
  /** Seconds since the last gear change; last change (−1 down, 0 none, +1 up) — callers click on it. */
  shiftT: number; shifted: number;
  /** Last longitudinal acceleration (m/s²). */
  acc: number;
}

export function newRide(yaw = 0): RideState {
  return { v: 0, yaw, yawRate: 0, steer: 0, lean: 0, counter: 0, gear: 0, cadence: 0, crank: Math.PI / 2 + 0.6, wheel: 0, pedalling: false, coastT: 9, h: 0, vy: 0, shiftT: 9, shifted: 0, acc: 0 };
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const drag = (v: number) => BIKE.DRAG0 + BIKE.DRAG2 * v * v;

/** Pedalling push (m/s²) at speed v (≥ 0 only: spinning out never pushes back). */
export function drive(v: number, stand: boolean, pedal: number): number {
  const vT = stand ? BIKE.TOP_STANDING : BIKE.TOP_SEATED, A = stand ? BIKE.ACC_STANDING : BIKE.ACC_SEATED;
  const u = Math.max(0, v) / vT;
  return Math.max(0, A * (1 - u) + drag(vT) * Math.min(1, u)) * clamp(pedal, 0, 1);
}

/** The most the heading can turn at speed v (rad/s): steering lock when slow, lean limit when fast. */
export function maxYawRate(v: number): number {
  const s = Math.abs(v);
  const lock = (s * Math.tan(BIKE.STEER_MAX)) / BIKE.WHEELBASE, lean = (BIKE.G * Math.tan(BIKE.LEAN_MAX)) / Math.max(0.1, s);
  return Math.max(s < 1.2 ? BIKE.PIVOT * (1 - s / 1.2) : 0, Math.min(lock, lean, BIKE.YAW_MAX));
}
/** Tightest turn radius at speed v (m). */
export const minRadius = (v: number) => Math.abs(v) / Math.max(1e-6, maxYawRate(v));

/** Lean for a steady turn: atan(v·ω/g), clamped to ±LEAN_MAX (+ = left). */
export const leanFor = (v: number, yawRate: number) => clamp(Math.atan((v * yawRate) / BIKE.G), -BIKE.LEAN_MAX, BIKE.LEAN_MAX);

/**
 * One step of the ride (dt ≤ 1/30 s for accuracy; callers substep). `slope` = sin of the ground pitch along the heading
 * (+ uphill). Collisions are the caller's: it moves the bike by v·dt along yaw and corrects v on impact.
 */
export function rideStep(s: RideState, inp: RideIn, slope: number, dt: number): void {
  const air = s.h > 0 || s.vy > 0;
  const v0 = s.v;
  // ── longitudinal ──
  let a = 0;
  const pedal = air ? 0 : clamp(inp.pedal, 0, 1), brake = air ? 0 : clamp(inp.brake, 0, 1);
  const push = v0 >= -0.05 ? drive(v0, inp.stand, pedal) : 0;
  a += push;
  a -= Math.sign(v0) * drag(v0) * (Math.abs(v0) > 0.02 ? 1 : 0);
  if (!air) a -= BIKE.G * clamp(slope, -0.6, 0.6);
  let v = v0 + a * dt;
  if (!air && brake > 0) {
    if (v0 > 0.35) v = Math.max(0, v - BIKE.BRAKE * brake * dt); // brakes stop, never reverse
    else if (pedal < 0.05) v += (-BIKE.REVERSE * brake - v) * Math.min(1, dt * 3); // walk it backwards
  }
  if (v < -0.05 && brake < 0.05 && !air) v = Math.min(0, v + 3 * dt); // stop walking back when S is released
  // nearly stopped, no pedal: a foot down holds it on the flat or uphill (facing downhill it rolls off)
  if (!air && pedal < 0.05 && brake < 0.05 && Math.abs(v) < 0.4 && slope > -0.03 && slope < 0.35) v += (0 - v) * Math.min(1, dt * 6);
  v = clamp(v, -BIKE.REVERSE, BIKE.VMAX);
  s.acc = (v - v0) / Math.max(dt, 1e-6);
  s.v = v;

  // ── steering, yaw and lean ──
  const st = air ? 0 : clamp(inp.steer, -1, 1);
  const want = st * maxYawRate(v) * (v < -0.05 ? -1 : 1);
  const prevWant = s.yawRate;
  s.yawRate += (want - s.yawRate) * Math.min(1, dt * (air ? 1 : 6));
  s.yaw += s.yawRate * dt;
  s.yaw = Math.atan2(Math.sin(s.yaw), Math.cos(s.yaw));
  // counter-steer: a short dip the other way as a turn tightens (decays in ≈ 80 ms)
  const dYaw = (s.yawRate - prevWant) / Math.max(dt, 1e-6);
  s.counter += (-clamp(dYaw * 0.012, -0.06, 0.06) * clamp(Math.abs(v) / 4, 0, 1) - s.counter) * Math.min(1, dt * 25);
  const leanT = leanFor(Math.max(0, v), s.yawRate);
  s.lean += (leanT - s.lean) * Math.min(1, dt / 0.12);
  s.lean = clamp(s.lean, -BIKE.LEAN_MAX, BIKE.LEAN_MAX);
  // front wheel angle: from the turn (Ackermann: tan δ = ω·L / v), a direct lock when pivoting slowly
  const fromTurn = Math.abs(v) > 0.6 ? Math.atan((s.yawRate * BIKE.WHEELBASE) / Math.abs(v)) : st * BIKE.STEER_MAX * 0.8;
  s.steer += (clamp(fromTurn, -BIKE.STEER_MAX, BIKE.STEER_MAX) - s.steer) * Math.min(1, dt * 10);

  // ── hop ──
  if (inp.hop && !air) { s.vy = inp.stand ? BIKE.HOP_V_STAND : BIKE.HOP_V; s.h = 1e-4; }
  if (s.h > 0 || s.vy > 0) {
    s.vy -= BIKE.HOP_G * dt; s.h += s.vy * dt;
    if (s.h <= 0) { s.h = 0; s.vy = 0; }
  }

  // ── drivetrain: gears, cadence, cranks, wheels ──
  s.wheel += (v / BIKE.WHEEL_R) * dt;
  s.shiftT += dt; s.shifted = 0;
  const climb = slope > 0.04 ? 1.2 : 1; // climbing: shift down sooner (higher cadence)
  const cad = Math.abs(v) / BIKE.GEARS[s.gear];
  if (s.shiftT > 0.45) {
    if (cad > BIKE.SHIFT_UP * climb && s.gear < BIKE.GEARS.length - 1) { s.gear++; s.shiftT = 0; s.shifted = 1; }
    else if (cad < BIKE.SHIFT_DOWN * climb && s.gear > 0 && (Math.abs(v) > 0.8 || s.shiftT > 1.2)) { s.gear--; s.shiftT = 0; s.shifted = -1; }
  }
  s.pedalling = pedal > 0.05 && v > -0.05 && !air;
  s.coastT = s.pedalling ? 0 : s.coastT + dt;
  if (s.pedalling) {
    // the cranks turn with the wheel through the gear (at least a slow push from a standstill)
    s.cadence = Math.max(Math.abs(v) / BIKE.GEARS[s.gear], 0.45 * pedal);
    s.crank += s.cadence * 2 * Math.PI * dt;
  } else {
    // coasting: the cranks stop and settle level (both pedals at the same height)
    s.cadence = 0;
    const lvl = Math.round(s.crank / Math.PI) * Math.PI, d = lvl - s.crank;
    s.crank += clamp(d, -dt * 3, dt * 3);
  }
  if (s.crank > 1e4) s.crank -= Math.PI * 2 * Math.floor(s.crank / (Math.PI * 2));
}

/** Crank development (m per crank turn) in a gear: the wheel turns this many metres per pedal revolution. */
export const development = (gear: number) => BIKE.GEARS[clamp(gear | 0, 0, BIKE.GEARS.length - 1)];

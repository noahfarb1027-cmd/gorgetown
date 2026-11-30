/**
 * SCHOELLKOPF FIELD GOAL — the kick itself: pure physics + judging, no three.js.
 * Shared by the game (field_goal.ts) and the pass-rate model (scripts/qa/field_goal_model.cjs loads THIS file), so
 * the model measures exactly what players get.
 *
 * Frame: metres. The crossbar plane is z = 0, the ball starts at z = dist yd (> 0) and is kicked toward −z (north).
 * x is across the field (+ = east = right as you kick), y is up.
 *
 * Wind: velocity relaxes toward the wind (linear air drag, K_DRAG per second) — a force from the difference between
 * ball and air speed, never "m/s used as an acceleration". The wind that acts is capped at WIND_CAP so even a gale
 * leaves short and mid kicks makeable; the HUD still shows the real Ithaca speed.
 */
export const YD = 0.9144;
/** NCAA: uprights 18′6″ apart, crossbar 10 ft. */
export const HALF = 5.64 / 2, BAR = 3.05, BALL_R = 0.11;
/** Kick distances (yd, line of scrimmage + 17). */
export const DIST_YD = [20, 23, 26, 30, 33, 36, 40, 43, 47, 52];
export const PASS = 6;
/** Launch angle (rad) and speed at power 0 / at the top of the green (m/s). */
export const ANG = 0.68, V_MIN = 12, V_MAX = 27.5;
/**
 * The green power band for each kick runs from `need` (just clears the bar) up `band(dist)`; letting go ABOVE it is an
 * over-swing: no extra distance, and the kick hooks left, HOOK_PER rad per unit of power over the band (max HOOK_MAX).
 */
export const SWEET_TOP = 0.9, HOOK_PER = 0.75, HOOK_MAX = 0.2;
export const band = (dist: number) => { const x = Math.min(1, Math.max(0, (dist - 20) / 32)); return 0.05 + (0.24 - 0.05) * (1 - x) * (1 - x); };
/** Seconds for the held meter to rise 0 → 1; keep holding and it falls back 1 → 0 (and so on). */
export const FILL_S = 0.9;
export const K_DRAG = 0.07, WIND_CAP = 7;
/** Fixed simulation step (s): the flight is identical at any frame rate. */
export const STEP = 1 / 120;
/** Need-power margin over the bar (m). */
const CLEAR = 0.55;

export type Wind = { x: number; z: number };
export type Result = "good" | "short" | "wide_left" | "wide_right" | "hook_left";
export interface Flight {
  /** x,y,z per STEP sample until a little after the ball crosses the bar plane or lands. */
  pts: number[];
  /** Index (sample) at which the ball crosses the plane or lands short; the call is shown then. */
  callAt: number;
  result: Result;
  /** Where the ball crossed the bar plane (null: landed short). */
  cross: { x: number; y: number } | null;
}

/** The held meter after `holdS` seconds: 0 → 1 in FILL_S, then back down (over-holding loses power). */
export function meter(holdS: number): number {
  const u = (Math.max(0, holdS) / FILL_S) % 2;
  return u <= 1 ? u : 2 - u;
}

/** Live wind (m/s, meteorological "from" bearing in degrees) → the capped wind vector in the kick frame. */
export function windVec(ms: number, fromDeg: number): Wind {
  const m = Math.min(WIND_CAP, Math.max(0, ms || 0)), r = (fromDeg * Math.PI) / 180;
  return { x: -Math.sin(r) * m, z: Math.cos(r) * m };
}

/** Hook (rad, to the left) for power p when the band tops out at `top`. */
export const hookOf = (p: number, top: number) => Math.min(HOOK_MAX, Math.max(0, p - top) * HOOK_PER);
export const speedOf = (p: number, top: number) => V_MIN + ((V_MAX - V_MIN) * Math.min(p, top, SWEET_TOP)) / SWEET_TOP;

/**
 * Fly one kick. sx = ball x at the hold, dist = yards to the crossbar plane, aimX = where the aim line meets the
 * crossbar plane (m), p = power 0..1 at release, top = top of this kick's green band.
 */
export function fly(sx: number, dist: number, aimX: number, p: number, w: Wind, top = SWEET_TOP, after = 0.9): Flight {
  const z0 = dist * YD, hook = hookOf(p, top), yaw = Math.atan2(aimX - sx, z0) - hook, sp = speedOf(p, top);
  let x = sx, y = BALL_R, z = z0, vx = Math.sin(yaw) * Math.cos(ANG) * sp, vz = -Math.cos(yaw) * Math.cos(ANG) * sp, vy = Math.sin(ANG) * sp;
  const pts = [x, y, z];
  let callAt = -1, result: Result = "short", cross: Flight["cross"] = null, tail = 0;
  for (let i = 1; i < 2400; i++) {
    vx += K_DRAG * (w.x - vx) * STEP; vz += K_DRAG * (w.z - vz) * STEP; vy -= 9.81 * STEP;
    const px = x, py = y, pz = z;
    x += vx * STEP; y += vy * STEP; z += vz * STEP;
    if (callAt < 0) {
      if (z <= 0 && pz > 0) { // crossed the bar plane this step: interpolate the exact crossing
        const f = pz / (pz - z), cx = px + (x - px) * f, cy = py + (y - py) * f;
        cross = { x: cx, y: cy }; callAt = i;
        result = cy < BAR ? "short" : Math.abs(cx) < HALF - BALL_R ? "good" : cx < 0 ? (hook > 0.02 ? "hook_left" : "wide_left") : "wide_right";
      } else if (y <= BALL_R && vy < 0) { callAt = i; result = "short"; }
    }
    if (y <= BALL_R && vy < 0) { y = BALL_R; pts.push(x, y, z); break; } // landed: the flight is over
    pts.push(x, y, z);
    if (callAt >= 0 && (tail += STEP) > after) break;
  }
  if (callAt < 0) callAt = pts.length / 3 - 1;
  return { pts, callAt, result, cross };
}

/** Smallest power that clears the bar by CLEAR m with this aim and wind (bisection: height at the bar grows with power). */
export function needPower(sx: number, dist: number, aimX: number, w: Wind): number {
  const ok = (p: number) => { const f = fly(sx, dist, aimX, p, w, SWEET_TOP, 0); return !!f.cross && f.cross.y >= BAR + CLEAR; };
  if (!ok(SWEET_TOP)) return SWEET_TOP - 0.13;
  let lo = 0, hi = SWEET_TOP;
  for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
  return Math.ceil(hi * 100) / 100;
}

export interface Zone { /** aim here (crossbar-plane x) */ c: number; half: number; /** green power band */ need: number; top: number }
/**
 * The green zones for one kick: aim inside [c ± half] and let go between need and top, and it's good, wind included.
 * c = where to aim so a mid-band kick crosses dead centre; half keeps a margin inside the uprights.
 */
export function aimZone(sx: number, dist: number, w: Wind): Zone {
  const need0 = needPower(sx, dist, 0, w), pm = need0 + band(dist) / 2;
  const f = fly(sx, dist, 0, pm, w, SWEET_TOP, 0), c = f.cross ? -f.cross.x : 0;
  const need = needPower(sx, dist, c, w), top = Math.min(SWEET_TOP, need + band(dist));
  return { c, half: HALF - 0.55, need, top };
}

/** Pure shootout model (no three.js): goalie difficulty, reaction plan, pose over time, and save geometry.
 *  The outcome of each shot is resolved analytically at release, then the animation plays the same poseAt() curve. */

export const POST_X = 0.915, BAR_Y = 1.22, PUCK_R = 0.038;

export interface Diff { rd: number; vs: number; sg: number; read: number; bite: number; wob: number }
/** Goalie gets sharper after every goal you score (and a touch with every shot). */
export function difficulty(goals: number, shot: number): Diff {
  const g = goals + shot * 0.15;
  return {
    rd: Math.max(0.11, 0.21 - 0.008 * g),      // reaction delay after release (s)
    vs: 2.0 + 0.12 * g,                         // lateral push speed (m/s)
    sg: Math.max(0.2, 0.6 - 0.035 * g),        // read noise (m)
    read: Math.min(0.32, 0.1 + 0.02 * g),      // how much he cheats toward where you're aiming before the shot
    bite: Math.max(0.2, 0.55 - 0.04 * g),     // chance he bites on a well-timed deke
    wob: 0.05 + 0.011 * g,                      // reticle wobble amplitude (m)
  };
}

export interface Pose { gx: number; crouch: number; glove: number; blocker: number }
export interface Plan { gx0: number; crouch0: number; gxT: number; low: boolean; glove: boolean; blocker: boolean; rd: number; vs: number }

export function gauss(rand: () => number) { let u = 0, v = 0; while (u === 0) u = rand(); v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export function planGoalie(tx: number, ty: number, gx0: number, crouch0: number, d: Diff, rand: () => number, extraDelay = 0, noise = 1): Plan {
  const guessX = tx + gauss(rand) * d.sg * noise, guessY = ty + gauss(rand) * d.sg * 0.6 * noise;
  const gxT = clamp(guessX * 0.8, -0.62, 0.62), low = guessY < 0.42;
  return { gx0, crouch0, gxT, low, glove: !low && guessX > gx0 + 0.08, blocker: !low && guessX < gx0 - 0.08, rd: d.rd + extraDelay, vs: d.vs };
}

export function poseAt(p: Plan, t: number): Pose {
  const u = Math.max(0, t - p.rd), dx = p.gxT - p.gx0;
  const gx = p.gx0 + Math.sign(dx) * Math.min(p.vs * u, Math.abs(dx));
  const crouch = p.low ? clamp(p.crouch0 + u / 0.16, 0, 1) : clamp(p.crouch0 - u / 0.4, 0, 1);
  return { gx, crouch, glove: p.glove ? clamp(u / 0.12, 0, 1) : 0, blocker: p.blocker ? clamp(u / 0.12, 0, 1) : 0 };
}

/** Does the goalie (pose) stop a puck crossing the goal plane at (tx, ty)? `challenge` > 0 when he came out to cut the angle. */
export function covers(p: Pose, tx: number, ty: number, challenge = 0): boolean {
  const dx = tx - p.gx, adx = Math.abs(dx) - PUCK_R - challenge * 0.2, arm = dx > 0 ? p.glove : p.blocker;
  const bodyTop = 1.08 - 0.26 * p.crouch;
  if (adx < 0.25 && ty < bodyTop) return true;
  if (ty < 0.3) return adx < 0.38 + 0.4 * p.crouch;
  if (ty < 0.75) return adx < 0.44 + 0.14 * arm;
  return adx < 0.28 + 0.3 * arm;
}

export type Outcome = "goal" | "save" | "post" | "bar" | "wide" | "high";
export function judge(p: Pose, tx: number, ty: number, challenge = 0): Outcome {
  const ax = Math.abs(tx);
  if (ax > POST_X + PUCK_R + 0.02 || ty > BAR_Y + PUCK_R + 0.02) return ax > POST_X + PUCK_R + 0.02 ? (ax < POST_X + PUCK_R + 0.07 ? "post" : "wide") : ty < BAR_Y + PUCK_R + 0.07 ? "bar" : "high";
  if (ax > POST_X - PUCK_R) return "post";
  if (ty > BAR_Y - PUCK_R) return "bar";
  return covers(p, tx, ty, challenge) ? "save" : "goal";
}

/** Shot accuracy from release power (0..1.25; 0.75–0.95 is the sweet spot). */
export function powerSigma(power: number) { return power > 0.95 ? 0.07 + (power - 0.95) * 1.1 : power < 0.75 ? 0.05 + (0.75 - power) * 0.4 : 0.025; } // a soft, early release sprays (≈0.3 m at 0.15)
export function puckSpeed(power: number) { return 12 + 24 * Math.min(power, 1); }
export const SWEET0 = 0.75, SWEET1 = 0.95;

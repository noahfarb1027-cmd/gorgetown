/**
 * STORY sparring aim assist (events/snowball.ts): the throw that reaches a sparring partner. Pure (no imports) so
 * scripts/qa/snow_aim_sim.mjs can fly it against the real hit test at 20 and 60 fps.
 * Partners shuffle on a fixed sway (snowball.ts updatePals: x = hx + lx·sin(phase·0.8)·2.2), so this leads them: where
 * they'll be when the ball arrives. The loft is the lower arc that puts the ball through the middle of their hit capsule,
 * and when the held power can't carry that far, the assist throws just hard enough (never past full power).
 * Only for the partners — between real players the loft and the power stay yours.
 */
export interface SparTarget { y: number; hx: number; hz: number; lx: number; lz: number; phase: number }
export interface AimConsts { speed: number; gravity: number; minPower: number; release: number; bodyLow: number; bodyHigh: number }
/** The partner's sway (keep in step with snowball.ts updatePals). */
export const palSway = (phase: number) => Math.sin(phase * 0.8) * 2.2;
/** Where the ball spawns: this far ahead of the thrower, horizontally (snowball.ts release / the server). */
export const SPAWN_AHEAD = 0.7;

export function sparAim(P: { x: number; y: number; z: number }, t: SparTarget, power: number, C: AimConsts) {
  const g = C.gravity, mid = (C.bodyLow + C.bodyHigh) / 2;
  let tf = 0, tx = t.hx, tz = t.hz, th = Math.PI / 4, pw = Math.max(C.minPower, Math.min(1, power));
  for (let it = 0; it < 6; it++) {
    const k = palSway(t.phase + tf);
    tx = t.hx + t.lx * k; tz = t.hz + t.lz * k;
    const d = Math.max(0.5, Math.hypot(tx - P.x, tz - P.z) - SPAWN_AHEAD), dy = t.y + mid - (P.y + C.release);
    // slowest speed whose best arc reaches (d, dy), with a little headroom; never weaker than what was held
    const vMin = Math.sqrt(g * (dy + Math.hypot(dy, d)));
    pw = Math.max(C.minPower, Math.min(1, Math.max(power, (vMin * 1.06) / C.speed)));
    const v = C.speed * pw, disc = v ** 4 - g * (g * d * d + 2 * dy * v * v);
    th = disc >= 0 ? Math.atan((v * v - Math.sqrt(disc)) / (g * d)) : Math.PI / 4;
    tf = d / Math.max(0.1, v * Math.cos(th));
  }
  const dd = Math.hypot(tx - P.x, tz - P.z) || 1;
  return { x: ((tx - P.x) / dd) * Math.cos(th), y: Math.sin(th), z: ((tz - P.z) / dd) * Math.cos(th), power: pw };
}

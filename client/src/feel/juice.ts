/**
 * Movement feedback (docs/GAME-AUDIT.md A3: juice, haptics, screen shake). Kept subtle, no pop-ups:
 *   jump      a short whoosh
 *   landing   a thud scaled by fall speed; on a hard landing (a drop, not a plain jump) also a dust puff (the
 *             sprint dust, player.ts Dust), a small camera dip and a 15–30 ms buzz on phones
 *   bump      a little camera trauma shake and a buzz (bump(): a station scooter's battery cutting out)
 * The camera parts honour Reduced motion and scale with Camera motion (camera/rigs.ts). The buzz follows
 * Settings → Vibration (feel/settings.ts). `?nojuice` switches all of it off.
 */
import * as THREE from "three";
import type { Player } from "../player";
import { feelSettings, canVibrate } from "./settings";
import { thud, whoosh } from "./sound";
import { soundSettings } from "../audio/settings";

export interface JuiceHost {
  player: Player;
  camera: THREE.Camera;
  /** The world audio's context + an output (audio/ambient.ts fxBus), null before the first gesture. */
  audio(): { ctx: AudioContext; out: AudioNode } | null;
  /** Camera motion 0..1.5, 0 under Reduced motion (camera/rigs.ts). */
  motion(): number;
}

/** Landing speeds (m/s): a plain jump lands at ~5.4 (player.ts JUMP); hard means a real drop (≳1.2 m). */
const SOFT = 2.5, HARD = 7;
export const juiceOn = typeof location === "undefined" || !new URLSearchParams(location.search).has("nojuice");
/** QA counters (scripts/qa/feel_fx.cjs). */
export const juiceStats = { jumps: 0, lands: 0, hard: 0, bumps: 0, nodes: 0, vibes: 0, dust: 0, dips: 0 };

let host: JuiceHost | null = null;
let dipY = 0, dipV = 0, trauma = 0, lastVibe = 0, t = 0;
const _zero = new THREE.Vector3();

function sfx(f: (ctx: AudioContext, out: AudioNode) => number) {
  if (soundSettings.gain <= 0) return;
  const a = host?.audio(); if (!a) return;
  try { juiceStats.nodes += f(a.ctx, a.out); } catch { /* audio is best-effort */ }
}
function buzz(ms: number) {
  if (!feelSettings.vibrate || !canVibrate()) return;
  const now = performance.now(); if (now - lastVibe < 250) return;
  lastVibe = now;
  try { if (navigator.vibrate(Math.round(ms))) juiceStats.vibes++; } catch { /* ignore */ }
}

export function setupJuice(h: JuiceHost) {
  if (!juiceOn) return;
  host = h;
  h.player.onJump = () => { juiceStats.jumps++; sfx((c, o) => whoosh(c, o)); };
  h.player.onLand = (v) => {
    juiceStats.lands++;
    if (v < SOFT) return;
    const k = Math.min(1, (v - SOFT) / 9);
    sfx((c, o) => thud(c, o, 0.2 + 0.8 * k));
    if (v < HARD) return;
    juiceStats.hard++;
    const p = h.player;
    p.dust.emit(p.pos, _zero, 6 + Math.round(6 * k), 1.6); juiceStats.dust++;
    dipV -= 0.7 + 1.1 * k; juiceStats.dips++;
    buzz(15 + 15 * k);
  };
}

/** A bump (scooter/index.ts: the battery cutting out), k ~0..1. */
export function bump(k: number) {
  if (!host) return;
  juiceStats.bumps++;
  trauma = Math.min(1, trauma + 0.25 + 0.35 * Math.min(1, k));
  buzz(15 + 10 * Math.min(1, k));
}

/** Per frame after Player has placed the camera: add the dip and the shake (overwritten by next frame's placement). */
export function cameraFx(dt: number) {
  if (!host) return;
  const m = host.motion();
  if (m <= 0) { dipY = dipV = trauma = 0; return; }
  // the dip: a stiff damped spring back to rest (~0.3 s)
  dipV += (-90 * dipY - 16 * dipV) * dt; dipY += dipV * dt;
  trauma = Math.max(0, trauma - dt * 3);
  if (Math.abs(dipY) < 1e-4 && Math.abs(dipV) < 1e-3 && trauma === 0) { dipY = dipV = 0; return; }
  t += dt;
  const s = trauma * trauma * 0.05 * m, p = host.camera.position;
  p.y += dipY * m + s * Math.sin(t * 61.3);
  p.x += s * Math.sin(t * 47.1 + 1.3);
  p.z += s * Math.sin(t * 53.7 + 2.1);
}

/** QA: the current camera offset state. */
export const juiceDebug = () => ({ on: juiceOn, dipY, dipV, trauma, ...juiceStats });

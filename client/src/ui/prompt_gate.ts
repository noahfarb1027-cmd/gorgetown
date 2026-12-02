/**
 * DECLUTTER: the one "E …" interaction prompt, gated so it reads as a deliberate offer
 * rather than something that flickers past as you walk.
 *
 *  - main.ts updateContext picks at most one candidate (its priority order is documented there) and offers it here
 *    once per 0.25 s context tick (game time).
 *  - Show delay: a new prompt appears once the same candidate has held for ~0.25 s while you're near-stopped
 *    (≤ 1.2 m/s), or ~0.75 s while moving — walking past a door doesn't flash "Enter …".
 *  - Hysteresis: once up it swaps text at once (a countdown, another door) and only hides after ~0.5 s without a
 *    candidate, so it doesn't blink at the edge of a radius.
 */
import type { Hud } from "./index";

export interface PromptGate {
  offer(text: string | null, act?: () => void): void;
  /** Hide at once (activity start, door transition). */
  clear(): void;
  /** QA: what is up, and how many times a prompt appeared. */
  stats(): { shown: string | null; shows: number };
}

const TICK = 0.25, SHOW_SLOW = 0.25, SHOW_MOVING = 0.75, HIDE_AFTER = 0.5, SLOW = 1.2;

export function createPromptGate(hud: Hud, speed: () => number): PromptGate {
  let shown: string | null = null, cand: string | null = null, candT = 0, goneT = 0, shows = 0;
  return {
    offer(text, act) {
      const dt = TICK; // game time: main.ts offers once per 0.25 s context tick (so a slow frame rate doesn't skip the dwell)
      if (text) {
        goneT = 0;
        if (shown !== null) { shown = text; hud.setPrompt(text, act); return; }
        if (text === cand) candT += dt; else { cand = text; candT = 0; }
        if (candT >= (speed() <= SLOW ? SHOW_SLOW : SHOW_MOVING)) { shown = text; shows++; hud.setPrompt(text, act); }
        return;
      }
      cand = null; candT = 0;
      if (shown === null) return;
      if ((goneT += dt) >= HIDE_AFTER) { shown = null; goneT = 0; hud.setPrompt(null); }
    },
    clear() { shown = null; cand = null; candT = 0; goneT = 0; hud.setPrompt(null); },
    stats: () => ({ shown, shows }),
  };
}

/** Facing test for prompts: right at it (≤ `near` m) or the target within `cone` rad of the heading (-z at ry = 0). */
export function faces(p: { x: number; z: number }, ry: number, tx: number, tz: number, near = 1.2, cone = 1.3): boolean {
  const dx = tx - p.x, dz = tz - p.z;
  if (dx * dx + dz * dz < near * near) return true;
  const a = Math.atan2(-dx, -dz) - ry;
  return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < cone;
}

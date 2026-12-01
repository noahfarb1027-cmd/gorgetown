/**
 * ACTIVITY CONTRACT — every mini-game implements `Activity`. Owned by the lead; don't edit (ask).
 *
 * Lifecycle (driven by the framework's runner, client/src/activities/runner.ts):
 *   world trigger (marker or interior hotspot) → intro card (newspaper headline, controls, best score)
 *   → countdown → activity.start(ctx) → …ctx.finish(result)… → results card (score, percentile, Big Red Bux)
 *   → share card (9:16) → back to the world exactly where the player was.
 *
 * An activity owns a full-screen STAGE: its own THREE.Scene + camera, rendered by the framework each frame
 * (or `ctx.world` for activities set in the real campus, e.g. Libe Slope Sprint). It also owns a DOM layer
 * (`ctx.hud`, an empty full-screen element above the canvas) for its own gauges/prompts.
 * Keep each activity 30–180 s, Roblox-simple controls, works with keyboard, mouse AND touch (phones are most players).
 */
import type * as THREE from "three";
import type { WorldLook } from "../world/types";

export interface ActivityResult {
  /** Integer score in the activity's own units (validated server-side against maxScore). */
  score: number;
  /** Did the player complete/pass (e.g. Swim Test passed)? Failing still records a result, pays less or nothing. */
  passed: boolean;
  /** Human text for the results card, e.g. "1:42.3" or "7 of 10 goals" or "Perfect: 96% in time". */
  display: string;
  /** Extra facts for the results card / share card, max 3, e.g. [["Lengths", "2"], ["Treads", "60 s"]]. */
  stats?: [string, string][];
}

export interface ActivityInput {
  /** Currently held keys (KeyboardEvent.code). */
  keys: Set<string>;
  /** Fires once per press: keyboard code, or "Tap" for a screen tap / click on the stage, or "Btn:<id>" for ctx.button(). */
  onPress(cb: (code: string) => void): () => void;
  /** Pointer in normalised device coords (-1..1), and whether it's down. Works for mouse and touch. */
  pointer: { x: number; y: number; down: boolean };
  /** Virtual stick (touch joystick or WASD/arrows), -1..1, y = up/forward. */
  stick: { x: number; y: number };
  /** True on touch devices — show on-screen buttons. */
  touch: boolean;
}

export interface ActivityContext {
  renderer: THREE.WebGLRenderer;
  /** Empty full-screen DOM layer for the activity's own UI (cleared by the framework afterwards). */
  hud: HTMLElement;
  input: ActivityInput;
  /** Add a big on-screen button (for touch; also shown on desktop with its key hint). Returns the element. */
  button(id: string, label: string, keyHint?: string): HTMLButtonElement;
  /** Seeded RNG from the server session (or local) so runs are reproducible / verifiable. */
  rand: () => number;
  seed: number;
  look: WorldLook;
  quality: "high" | "low";
  /** Real-world context the activity may use (e.g. today's dining menu, live wind for the field goal). */
  data: { menu?: string[]; windMs?: number; windDir?: number; tempC?: number; snowing?: boolean };
  /** Use the real campus world as the stage instead of your own scene (outdoor activities). */
  world?: {
    scene: THREE.Scene;
    terrainHeight(x: number, z: number): number;
    /** Ground/bridge height including walkable decks. */
    floorAt(x: number, z: number, y: number): number;
    /** Push a body circle (feet at pos.y) out of everything solid in the world (buildings, trunks, props, bridge rails). */
    collide?(pos: THREE.Vector3, radius: number): void;
    /** The gorge rule (world.ts edgeGuard): undo the part of a move from (px, pz, py) to pos that steps onto a gorge wall or into water. */
    edgeGuard?(px: number, pz: number, py: number, pos: THREE.Vector3): number;
  };
  /** Play a short synthesized sound (WebAudio). Kinds: "tick" | "good" | "bad" | "whistle" | "splash" | "chime:<midi>" | "cheer" | "crowd". */
  sfx(kind: string): void;
  /** End the run. Call exactly once. */
  finish(result: ActivityResult): void;
}

export interface ActivityRun {
  /** The stage to render this frame (scene + camera). */
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(dt: number): void;
  dispose(): void;
  /** Optional opening hooks: exact gameplay camera pose (settle) and a wide establishing shot (transition.ts). */
  entry?: import("./transition").StageEntry;
}

export interface Activity {
  /** Must match the server activities table (supabase/migrations/0001_init.sql). */
  key: "swim_test" | "slope_sprint" | "stir_fry" | "lynah_shootout" | "chimes" | "slope_sled" | "tcat_catch" | string;
  title: string; // "The Swim Test"
  /** Intro card: newspaper-style. */
  kicker: string; // "HELEN NEWMAN HALL · GRADUATION REQUIREMENT"
  headline: string; // "Can You Pass the Swim Test?"
  dek: string; // one sentence of setup, true to the real thing
  /** Optional one-line win condition shown on the intro card and over the countdown ("Make 6 of 10 kicks"). */
  goal?: string;
  controls: { key: string; does: string }[]; // [{key:"Space / tap", does:"Stroke"}]
  /** Where it's triggered: an interior hotspot id, and/or an exterior marker position (game coords). */
  venue: { hotspot?: string; fac?: string; marker?: { x: number; z: number; label: string } };
  /** Score display helpers. */
  units: string; // "points", "seconds", …
  higherIsBetter: boolean;
  /** Minimum plausible duration and score ceiling — mirrored by the server. */
  minDurationMs: number;
  maxScore: number;
  /** Optional: only available in some conditions (e.g. sledding needs snow or December). Return a reason when unavailable. */
  unavailable?(look: WorldLook, now: Date): string | null;
  start(ctx: ActivityContext): ActivityRun | Promise<ActivityRun>;
}

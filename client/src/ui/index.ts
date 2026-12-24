import "../styles.css";
import type { Profile } from "../supabase";
import type { PlaceFacts } from "../world/types";
import type { Mode } from "../mode";
import type { FreeCam } from "../camera/photocam";

/**
 * Who entered, and how (mode.ts). Open world: no token or profile, `anonName` is the name sent to the game server.
 * Story: signed in (token + profile), or — in a build without Supabase only — a local test student.
 */
export interface Session { mode: Mode; token?: string; profile?: Profile; name: string; anonName?: string }

/** One enterable/visitable place. */
export interface PlaceEntry {
  id: string; fac?: string; name: string; zone: string; x: number; z: number;
  facts?: PlaceFacts | null; enterable?: boolean; kind?: string;
}
/** Implemented by the game. */
export interface HudHost {
  places(): PlaceEntry[];
  player(): { x: number; z: number; ry: number };
  goTo(placeId: string): void;
  photograph(): Promise<Blob | null>;
  /** Photo mode's free camera (camera/photocam.ts); absent / null = P takes a plain snapshot of the current view. */
  freeCam?(): FreeCam | null;
  map: { url: string; minX: number; minZ: number; maxX: number; maxZ: number } | null;
  emote(e: string): void; say(phrase: string): void;
  online(): { name: string; x: number; z: number }[];
}
export type ToastLevel = "low" | "normal" | "critical";
export interface Hud {
  setPlace(crumbs: string[], title: string): void;
  setFocus(place: PlaceEntry | null): void;
  setPrompt(text: string | null, onAct?: () => void): void;
  setOnline(n: number): void; setBux(n: number): void; setWeather(text: string): void; setClock(text: string): void;
  /** Story Mode: the clock chip shows the story date, term and weather instead (null = back to clock + live weather). */
  setClockOverride?(text: string | null): void;
  /**
   * DECLUTTER: one toast on screen at a time, ≥ 4 s apart. "normal" waits its turn (short queue), "low" (ambient
   * feedback) is dropped when anything else is showing or just showed, "critical" (errors, locks, deliberate reads)
   * replaces the current one at once.
   */
  toast(text: string, ms?: number, level?: ToastLevel): void;
  /** A toast actually appeared (UI sound). */
  onToast?: (() => void) | null;
  /** Small Bux gains: one quiet "+N" beside the Bux chip, batched over a couple of seconds (no toast). */
  gain?(n: number): void;
  /** QA: toast counters. */
  toastStats?(): { shown: number; dropped: number; queued: number; visible: number };
  /** Open the campus map; with `at`, select the place nearest that world position (Phone Inbox "Show on map"). */
  openMap(at?: { x: number; z: number }): void; closePanels(): void;
  dispose(): void;
}
export { runLanding } from "./landing";
export { createHud, type HudOptions } from "./hud";

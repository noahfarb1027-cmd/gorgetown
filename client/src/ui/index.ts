import "../styles.css";
import type { Profile } from "../supabase";
import type { PlaceFacts } from "../world/types";
import type { Mode } from "../mode";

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
  map: { url: string; minX: number; minZ: number; maxX: number; maxZ: number } | null;
  emote(e: string): void; say(phrase: string): void;
  online(): { name: string; x: number; z: number }[];
}
export interface Hud {
  setPlace(crumbs: string[], title: string): void;
  setFocus(place: PlaceEntry | null): void;
  setPrompt(text: string | null, onAct?: () => void): void;
  setOnline(n: number): void; setBux(n: number): void; setWeather(text: string): void; setClock(text: string): void;
  /** Story Mode: the clock chip shows the story date, term and weather instead (null = back to clock + live weather). */
  setClockOverride?(text: string | null): void;
  toast(text: string, ms?: number): void;
  /** Open the campus map; with `at`, select the place nearest that world position (Phone Inbox "Show on map"). */
  openMap(at?: { x: number; z: number }): void; closePanels(): void;
  dispose(): void;
}
export { runLanding } from "./landing";
export { createHud, type HudOptions } from "./hud";

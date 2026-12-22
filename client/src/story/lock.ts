/** Story Mode has no free fast travel: the map/phone "Go there" and friend teleports are disabled while a story run is active
 *  (before graduation). The quest tracker's Travel button (to your current objective, once you've been there: reach.ts) still works, as do walking,
 *  boosting, a scooter from a station and catching a real campus bus. */
import { load } from "./state";
import { isStory } from "../mode";
export function travelLocked(): boolean {
  if (!isStory()) return false; // open world (mode.ts): never in Story Mode
  if (source && !source()) return false; // Story Mode paused for QA (?story=0)
  try { const s = load(); return s.mode === "story" && !s.gradAt; } catch { return false; }
}
export const TRAVEL_LOCKED_MSG = "Map travel is off in Story Mode — walk to your objective (the tracker's Travel works once you've been there), hold Shift to hustle, grab a scooter at a station, or catch a campus bus.";

/**
 * The one gate for story-persona content (freshman / first-year, the RA, Riley and the rest of the cast, move-in,
 * semesters and chapters): anything like that outside client/src/story/** asks `storyActive()` first, so free roam
 * ("endless mode") never shows it. The Story engine registers itself (its `active` getter, which also honours the
 * ?story=0/1 URL override); before it exists the saved mode decides.
 */
let source: (() => boolean) | null = null;
export function setStoryActiveSource(f: (() => boolean) | null) { source = f; }
export function storyActive(): boolean {
  if (!isStory()) return false; // open world (mode.ts) never shows the story cast
  try { return source ? source() : load().mode === "story"; } catch { return false; }
}

/**
 * Story Mode's guided opening (tutorial.ts) gates whole features until the step that teaches them. Other modules ask
 * here instead of importing the engine: `featureLocked("map")` returns the friendly reason it is still locked, or null.
 * Free roam (and a finished or skipped orientation) never locks anything.
 *   phone — the Phone button / Tab · map — the campus map (M) · travel — the tracker's Travel · store — Store + Market
 *   tabs — the other Phone tabs · activities — minigames other than the one being taught (`arg` = activity key)
 *   events — the live-events director (free food, lost visitors, buses, trivia, snowball, the dragon)
 *   missions — free-roam mission toasts and texts
 */
export type Feature = "phone" | "map" | "travel" | "store" | "tabs" | "activities" | "events" | "missions";
let lockSrc: ((f: Feature, arg?: string) => string | null) | null = null;
export function setLockSource(f: ((f: Feature, arg?: string) => string | null) | null) { lockSrc = f; }
export function featureLocked(f: Feature, arg?: string): string | null {
  try { return lockSrc ? lockSrc(f, arg) : null; } catch { return null; }
}
/** A locked control was used (key or button): the engine answers with a gentle toast saying when it unlocks. */
export function lockedPoke(f: Feature) { try { dispatchEvent(new CustomEvent("gt-locked", { detail: f })); } catch { /* ignore */ } }

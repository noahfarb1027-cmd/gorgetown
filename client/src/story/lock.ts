/** Story Mode has no fast travel: the map/phone "Go there" and friend teleports are disabled while a story run is active
 *  (before graduation). Walking, boosting, the scooter and catching a real campus bus still get you around. */
import { load } from "./state";
export function travelLocked(): boolean {
  try { const s = load(); return s.mode === "story" && !s.gradAt; } catch { return false; }
}
export const TRAVEL_LOCKED_MSG = "No fast travel in Story Mode — walk, hold Shift to hustle, press B for your scooter, or catch a campus bus.";

/**
 * The one gate for story-persona content (freshman / first-year, the RA, Riley and the rest of the cast, move-in,
 * semesters and chapters): anything like that outside client/src/story/** asks `storyActive()` first, so free roam
 * ("endless mode") never shows it. The Story engine registers itself (its `active` getter, which also honours the
 * ?story=0/1 URL override); before it exists the saved mode decides.
 */
let source: (() => boolean) | null = null;
export function setStoryActiveSource(f: (() => boolean) | null) { source = f; }
export function storyActive(): boolean {
  try { return source ? source() : load().mode === "story"; } catch { return false; }
}

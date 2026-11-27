/** Story Mode has no fast travel: the map/phone "Go there" and friend teleports are disabled while a story run is active
 *  (before graduation). Walking, boosting, the scooter and catching a real campus bus still get you around. */
import { load } from "./state";
export function travelLocked(): boolean {
  try { const s = load(); return s.mode === "story" && !s.gradAt; } catch { return false; }
}
export const TRAVEL_LOCKED_MSG = "No fast travel in Story Mode — walk, hold Shift to hustle, press B for your scooter, or catch a campus bus.";

/**
 * Navigation state shared by the minimap, the campus map sheet and the in-world waypoint beam (docs/REFERENCE_SSIM.md
 * (c)): one player-set waypoint at a time, the objective getter, and the gated "travel here".
 * No DOM and no three.js here: ui/minimap.ts and ui/waypoint.ts render it; main.ts registers the hooks once.
 */
import { featureLocked, travelLocked, TRAVEL_LOCKED_MSG } from "../story/lock";

export interface Waypoint { x: number; z: number; label: string }
export interface NavMark { x: number; z: number; label?: string }

type Fn = () => void;
let wp: Waypoint | null = null;
const subs = new Set<Fn>();
const emit = () => { for (const f of subs) { try { f(); } catch (e) { console.warn("nav", e); } } };

/** Hooks main.ts fills in (setupNav); harmless defaults until then. */
export const navHooks = {
  /** Outdoor travel to (x, z) through main.ts approach() + arrive(). */
  travel: null as ((x: number, z: number) => void) | null,
  /** The current objective (onboarding trail → story step → free-roam mission), outdoors only for the map. */
  objective: (): { x: number; z: number; indoor?: boolean } | null => null,
  /** Exterior activity markers. */
  activities: (): NavMark[] => [],
  /** Story Mode scooter stations (scooter/index.ts), drawn on the minimap. */
  stations: (): { x: number; z: number }[] => [],
  /** Indoors / in a minigame / mid door transition: no travel from the map. */
  busy: (): boolean => false,
  /** Is (x, z) inside a building (no travelling onto a roof)? */
  solid: (_x: number, _z: number): boolean => false,
};

export const nav = {
  get: (): Waypoint | null => wp,
  set(w: Waypoint) { wp = { x: w.x, z: w.z, label: w.label || "Waypoint" }; emit(); },
  clear() { if (!wp) return; wp = null; emit(); },
  /** Subscribe to waypoint changes; returns the unsubscribe. */
  on(f: Fn) { subs.add(f); return () => { subs.delete(f); }; },
  /**
   * Why "Travel here" is not offered right now (null = allowed): Story Mode's no-fast-travel rule (story/lock.ts
   * travelLocked), the orientation's travel gate (featureLocked("travel")), or nothing to travel with yet.
   */
  travelBlock(at?: { x: number; z: number }): string | null {
    if (travelLocked()) return TRAVEL_LOCKED_MSG;
    const t = featureLocked("travel"); if (t) return t;
    if (!navHooks.travel) return "Travel isn't available here.";
    if (at && navHooks.solid(at.x, at.z)) return "That spot is inside a building — set a waypoint and walk to its door.";
    return null;
  },
  /** Travel to (x, z) when allowed; returns the reason when not (and does nothing). */
  travel(x: number, z: number): string | null {
    const why = nav.travelBlock({ x, z });
    if (why) return why;
    navHooks.travel!(x, z);
    return null;
  },
};

/** Metres → "240 m" / "1.2 km". */
export const fmtDist = (m: number) => (m < 50 ? `${Math.max(1, Math.round(m))} m` : m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(1)} km`);

/** Frame-cost counters for QA (scripts/qa/minimap.cjs): main-thread ms spent by the minimap + waypoint per frame. */
export const navStats = { frames: 0, ms: 0, draws: 0, drawMs: 0, cacheRenders: 0, cacheMs: 0, maxMs: 0 };

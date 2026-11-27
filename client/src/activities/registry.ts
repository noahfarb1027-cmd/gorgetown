/**
 * Activity registry. Every `./games/<key>.ts` module (default export: Activity) is registered automatically
 * and loaded lazily, so a game's code is only downloaded when someone walks up to it.
 */
import type { Activity } from "./types";

type Loader = () => Promise<{ default: Activity }>;
const games = import.meta.glob<{ default: Activity }>("./games/*.ts");

const loaders = new Map<string, Loader>();
for (const [path, load] of Object.entries(games)) {
  const key = path.match(/\.\/games\/([^/]+)\.ts$/)?.[1];
  if (key) loaders.set(key, load);
}
const cache = new Map<string, Promise<Activity | null>>();

/** Interior hotspot id (client/src/interiors/rooms/*) → activity key. `null` = no game there yet. */
export const HOTSPOT_ACTIVITY: Record<string, string | null> = {
  chimes: "chimes",
  run400: "run_400",
  shootout: "lynah_shootout",
  swimtest: "swim_test",
  stirfry: "stir_fry",
};

/** Register an activity that doesn't live in ./games (the harness demo, tests). */
export function registerActivity(key: string, load: Loader | Activity) {
  loaders.set(key, typeof load === "function" ? load : async () => ({ default: load }));
  cache.delete(key);
}

export function activityKeys(): string[] { return [...loaders.keys()].sort(); }
export function hasActivity(key: string): boolean { return loaders.has(key); }

export function loadActivity(key: string): Promise<Activity | null> {
  let p = cache.get(key);
  if (!p) {
    const load = loaders.get(key);
    p = load
      ? load().then((m) => {
          const a = m.default;
          if (!a || typeof a.start !== "function") { console.warn(`activity ${key}: no default export`); return null; }
          if (a.key !== key) console.warn(`activity file ${key}.ts exports key "${a.key}"`);
          return a;
        }).catch((e) => { console.error(`activity ${key} failed to load`, e); cache.delete(key); return null; })
      : Promise.resolve(null);
    cache.set(key, p);
  }
  return p;
}

export async function loadAll(): Promise<Activity[]> {
  return (await Promise.all(activityKeys().map(loadActivity))).filter(Boolean) as Activity[];
}

/** Activity key for an interior hotspot, if that game exists. Also honours an activity's own `venue.hotspot`. */
export function activityForHotspot(id: string): string | null {
  const k = HOTSPOT_ACTIVITY[id];
  if (k && loaders.has(k)) return k;
  return byHotspot.get(id) ?? null;
}
const byHotspot = new Map<string, string>();

/** Activities with an exterior `venue.marker` (loads all modules; call once after the world is up). */
export async function exteriorActivities(): Promise<Activity[]> {
  const all = await loadAll();
  for (const a of all) if (a.venue.hotspot && !byHotspot.has(a.venue.hotspot)) byHotspot.set(a.venue.hotspot, a.key);
  return all.filter((a) => a.venue.marker);
}

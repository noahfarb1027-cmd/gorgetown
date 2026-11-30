/**
 * Where the world is loud: the gorge waterfalls and the busy places (for the crowd murmur).
 *
 * Falls: steepest drops of the Fall Creek and Cascadilla Creek beds, found from terrain.bin along the creek polygons
 * of water.json (game coords: x east, z south, metres). `drop` is the bed drop in metres (louder falls carry farther).
 * Busy places: Ho Plaza, Willard Straight Hall, the dining halls; busyness follows the Ithaca clock: class changes
 * (campus foot traffic, world/life/data.ts) for the plaza and union, meal times for the dining halls.
 */
import { footTraffic, type Clock } from "../world/life/data";

export interface Fall { name: string; x: number; z: number; drop: number }
export const FALLS: Fall[] = [
  { name: "Ithaca Falls", x: -620, z: -692, drop: 38 },
  { name: "Fall Creek (Forest Home Walk)", x: -316, z: -566, drop: 14 },
  { name: "Fall Creek gorge", x: -156, z: -548, drop: 9 },
  { name: "Fall Creek below the suspension bridge", x: -4, z: -572, drop: 10 },
  { name: "Triphammer Falls", x: 323, z: -508, drop: 11 },
  { name: "Beebe Lake dam", x: 372, z: -516, drop: 6 },
  { name: "Cascadilla Gorge (lower)", x: -725, z: 424, drop: 6 },
  { name: "Cascadilla Gorge (Giant Staircase)", x: -650, z: 455, drop: 9 },
  { name: "Cascadilla Gorge (middle)", x: -468, z: 400, drop: 8 },
  { name: "Cascadilla Gorge (Rocky Falls)", x: -186, z: 430, drop: 15 },
  { name: "Cascadilla Gorge (upper, College Ave)", x: -115, z: 431, drop: 13 },
  { name: "Cascadilla Creek (east)", x: 602, z: 440, drop: 13 },
];

/** Loudness of the falls at (x, z), 0..~1, and the direction (radians, atan2(dx, -dz): 0 = north) of the loudest. */
export function fallsAt(x: number, z: number): { level: number; dir: number; dist: number } {
  let level = 0, best = 0, dir = 0, dist = 1e9;
  for (const f of FALLS) {
    const d = Math.hypot(f.x - x, f.z - z), reach = 30 + f.drop * 4; // Triphammer ~75 m, Ithaca Falls ~180 m
    if (d > reach * 2.5) continue; // only near the falls: nothing past ~2.5 reaches (no faint roar across campus)
    const l = (f.drop / 12) / (1 + (d / reach) ** 3) * Math.min(1, (reach * 2.5 - d) / reach); // tapers to 0 at the edge
    level += l;
    if (l > best) { best = l; dir = Math.atan2(f.x - x, -(f.z - z)); dist = d; }
  }
  return { level: Math.min(1, level), dir, dist };
}

export interface Busy { name: string; x: number; z: number; r: number; kind: "plaza" | "union" | "dining"; fac?: string }
/** Default positions; facs are resolved to their building centres at start-up when the buildings are loaded. */
export const BUSY: Busy[] = [
  { name: "Ho Plaza", x: -88, z: 25, r: 55, kind: "plaza" },
  { name: "Willard Straight Hall", x: -150, z: 20, r: 45, kind: "union", fac: "2020" },
  { name: "Okenshields / Straight dining", x: -150, z: 20, r: 35, kind: "dining", fac: "2020" },
  { name: "Robert Purcell Community Center", x: 520, z: -900, r: 35, kind: "dining", fac: "3212" },
  { name: "Appel Commons", x: 560, z: -980, r: 35, kind: "dining", fac: "3204" },
  { name: "Morrison Dining", x: 470, z: -850, r: 35, kind: "dining", fac: "3221" },
  { name: "Risley Dining", x: 260, z: -640, r: 30, kind: "dining", fac: "3003" },
  { name: "Cook House dining", x: -330, z: 60, r: 30, kind: "dining", fac: "3031" },
  { name: "Becker House dining", x: -330, z: 60, r: 30, kind: "dining", fac: "3032" },
  { name: "Bethe House dining", x: -330, z: 60, r: 30, kind: "dining", fac: "3033" },
  { name: "Keeton House dining", x: -330, z: 60, r: 30, kind: "dining", fac: "3034" },
  { name: "Rose House dining", x: -330, z: 60, r: 30, kind: "dining", fac: "3035" },
  { name: "Trillium (Kennedy Hall)", x: 460, z: -100, r: 30, kind: "dining", fac: "1080S" },
  { name: "Duffield atrium cafe", x: 80, z: 330, r: 30, kind: "dining", fac: "2000" },
  { name: "Statler / Mattin's", x: 120, z: 120, r: 30, kind: "dining", fac: "2033" },
];
export const DINING_FACS = new Set(BUSY.filter((b) => b.kind === "dining" && b.fac).map((b) => b.fac!));

const bump = (h: number, c: number, w: number) => Math.exp(-((h - c) ** 2) / (2 * w * w));
/** Meal rush 0..1 by Ithaca hour (breakfast 8, lunch 12:15, dinner 18:15; weekends brunch-heavy). */
export function mealRush(c: Clock): number {
  const we = c.dow === 0 || c.dow === 6;
  return Math.min(1, (we ? 0.5 * bump(c.h, 10.5, 1.2) + 0.8 * bump(c.h, 12.5, 1.1) : 0.55 * bump(c.h, 8.1, 0.6) + 1.0 * bump(c.h, 12.25, 0.75)) + 0.95 * bump(c.h, 18.25, 0.9));
}

/** How busy place b is right now, 0..1. */
export function busyness(b: Busy, c: Clock): number {
  const foot = footTraffic(c).level; // 0..1: class changes peak near 1
  if (b.kind === "dining") return Math.min(1, 0.12 + mealRush(c));
  if (b.kind === "union") return Math.min(1, 0.3 * foot + 0.6 * mealRush(c) + 0.1);
  return Math.min(1, foot * 1.25);
}

/** Crowd level at (x, z) outdoors (0..1) + the direction of the strongest contribution. */
export function crowdAt(x: number, z: number, c: Clock, places: Busy[] = BUSY): { level: number; dir: number } {
  let level = 0, best = 0, dir = 0;
  for (const b of places) {
    const d = Math.hypot(b.x - x, b.z - z); if (d > b.r * 3) continue;
    const l = busyness(b, c) * (b.kind === "dining" ? 0.55 : 1) / (1 + (d / b.r) ** 2);
    level += l; if (l > best) { best = l; dir = Math.atan2(b.x - x, -(b.z - z)); }
  }
  return { level: Math.min(1, level), dir };
}

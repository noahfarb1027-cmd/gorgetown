/**
 * Zones (loose `features` entry): one part of a building clad differently from the rest — a bronze metal-panel
 * "head" block on a terracotta residence (Toni Morrison Hall), a glass end on a stone wing.
 *
 *   { type: "zone", box: [x0, z0, x1, z1], wall?: {material, color, coursing?}, windows?: Partial<WindowSpec>,
 *     fins?: { spacing?, color?, depth?, width? } | null, blank?: boolean }
 *
 * Every facade (footprint or roof-mesh wall) whose midpoint lies in the world-space box takes the zone's wall,
 * window overrides and fins (null = no fins there even when the building has them). Later zones win.
 * `poly: [[x, z], …]` instead of (or as well as) `box` tests the midpoint against a polygon (a rotated block);
 * `outer: true` limits the zone to footprint walls (not the roof-mesh walls standing on the same line — the step
 * wall of a taller block above a low_block's roof).
 * Dependency-free so near.ts can use it while building facades.
 */
import type { BuildingStyle, WindowSpec } from "../../types";

export interface ZoneFins { spacing?: number; color?: string; depth?: number; width?: number }
export interface Zone { type: "zone"; box?: [number, number, number, number]; poly?: [number, number][]; outer?: boolean; wall?: BuildingStyle["wall"]; windows?: Partial<WindowSpec>; fins?: ZoneFins | null; blank?: boolean }

/** The zone covering the facade from (ax, az) along (tx, tz) for len metres, or null. */
export function zoneAt(style: BuildingStyle, ax: number, az: number, tx: number, tz: number, len: number, interior = false): Zone | null {
  const feats = style.features as { type: string }[] | undefined;
  if (!feats) return null;
  const mx = ax + (tx * len) / 2, mz = az + (tz * len) / 2;
  let hit: Zone | null = null;
  for (const f of feats) {
    if (f.type !== "zone") continue;
    const z = f as unknown as Zone, b = z.box;
    if (interior && z.outer) continue;
    if (!b && !z.poly) continue;
    if (b && (mx < Math.min(b[0], b[2]) || mx > Math.max(b[0], b[2]) || mz < Math.min(b[1], b[3]) || mz > Math.max(b[1], b[3]))) continue;
    if (z.poly && !inPoly(z.poly, mx, mz)) continue;
    hit = z;
  }
  return hit;
}

function inPoly(r: [number, number][], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

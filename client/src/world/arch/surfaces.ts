/**
 * Walkable surfaces (collision export, like near.ts Collider): stair treads, landings, portico floors, porch decks,
 * colonnade platforms. World-space oriented boxes: centre x,z; half-extents hx along (cos rot, sin rot) and hz along
 * (-sin rot, cos rot); flat top `y` (or a ramp: top `y` at local -hz rising/falling linearly to `y2` at +hz); solid
 * from `y0` up. `flight` groups the treads + landing of one flight of steps (they descend toward local +hz).
 *
 * The world (buildings.ts) makes these the ground under the player when their top is within a step of the feet and
 * solid blocks (their sides) otherwise. index.ts points the sink at the building being built; parts emit into it.
 */
import type { MeshBuilder } from "./builder";

export interface Surface { x: number; z: number; hx: number; hz: number; rot: number; y: number; y2?: number; y0: number; flight?: number;
  /** Max rise the player may step up onto this surface (default: the world's step height). Stepless platforms. */
  climb?: number }

let sink: Surface[] | null = null;
/** Real terrain height (world x,z → y) when the host gave one (createArch opts.ground); null in standalone previews. */
let groundFn: ((x: number, z: number) => number) | null = null;
export function setGround(f: ((x: number, z: number) => number) | null) { groundFn = f; }
export function realGround(): ((x: number, z: number) => number) | null { return groundFn; }
let flightN = 0;
export function setSurfaceSink(s: Surface[] | null) { sink = s; flightN = 0; }
export function nextFlight(): number { return flightN++; }

/** Surface spanning local u0..u1, d0..d1 of the builder's current frame, top at local v `top`, base at `bottom`
 *  (a ramp when `top2` is given: `top` at d0 rising/falling to `top2` at d1). */
export function surfBox(mb: MeshBuilder, u0: number, u1: number, d0: number, d1: number, top: number, bottom: number, flight?: number, climb?: number, top2?: number) {
  if (!sink || u1 - u0 < 0.05 || d1 - d0 < 0.05) return;
  const um = (u0 + u1) / 2, dm = (d0 + d1) / 2;
  sink.push({ x: mb.wx(um, dm), z: mb.wz(um, dm), hx: (u1 - u0) / 2, hz: (d1 - d0) / 2, rot: Math.atan2(mb.tz, mb.tx), y: mb.oy + top, ...(top2 === undefined ? {} : { y2: mb.oy + top2 }), y0: mb.oy + bottom, flight, climb });
}

import * as THREE from "three";
import type { Terrain } from "../terrain";
import { COLLIDE, pushOutBox, STEP } from "../buildings";
import { Frame, MAT, frameGround, type Phys, type VCollider, type VSurface } from "./kit";
import { buildSchoellkopf, SCHOELLKOPF } from "./schoellkopf";
import { buildOthersSteps } from "./others";
import { buildPressbox, PRESSBOX } from "./pressbox";

/**
 * Bespoke outdoor athletic venues (Schoellkopf Field and its press box, Berman Field & the Kane track, the Cascadilla and Reis tennis
 * courts, Niemand-Robison softball): drawn here instead of by the LiDAR shell / ground shader, with their own walkable
 * surfaces (stand treads, aisles, decks) and solids (walls, posts, fences).
 *
 * Hooks into existing files (kept tiny): world.ts builds this and asks it for floor heights and push-outs;
 * buildings.ts leaves out the shells listed in BESPOKE_FACS (isBespokeShell).
 */

export { BESPOKE_FACS, isBespokeShell } from "./bespoke";

const BODY = 1.7, FOOT = 0.14;

function surfTop(s: VSurface, lz: number) { return s.y2 === undefined ? s.y : s.y + (s.y2 - s.y) * Math.max(0, Math.min(1, (lz + s.hz) / (2 * s.hz))); }
function local(s: { x: number; z: number; rot?: number }, x: number, z: number): [number, number] {
  const co = Math.cos(s.rot ?? 0), si = Math.sin(s.rot ?? 0), rx = x - s.x, rz = z - s.z;
  return [rx * co + rz * si, -rx * si + rz * co];
}

export class Venues {
  group = new THREE.Group();
  surfaces: VSurface[] = [];
  colliders: VCollider[] = [];
  /** Approximate triangles per venue (QA / budget). */
  stats: Record<string, number> = {};
  private cells = new Map<number, { s: number[]; c: number[] }>();
  private readonly C = 8;
  private key(i: number, j: number) { return (i + 4096) * 8192 + (j + 4096); }
  private lampMats: THREE.MeshStandardMaterial[] = [MAT.lamp];
  private litMats: THREE.MeshStandardMaterial[] = [];

  constructor(private night: () => number) { this.group.name = "venues"; }

  add(phys: Phys | null) {
    if (!phys) return;
    for (const s of phys.surfaces) this.reg(s, "s", this.surfaces.push(s) - 1);
    for (const c of phys.colliders) this.reg(c, "c", this.colliders.push(c) - 1);
  }
  /** A field / court sheet that brightens under the floodlights at night. */
  lit(m: THREE.MeshStandardMaterial) { this.litMats.push(m); }

  private reg(o: { x: number; z: number; hx?: number; hz?: number; r?: number }, k: "s" | "c", id: number) {
    const e = (o.r ?? Math.hypot(o.hx ?? 0, o.hz ?? 0)) + 0.5;
    for (let i = Math.floor((o.x - e) / this.C); i <= Math.floor((o.x + e) / this.C); i++)
      for (let j = Math.floor((o.z - e) / this.C); j <= Math.floor((o.z + e) / this.C); j++) {
        const key = this.key(i, j); let c = this.cells.get(key); if (!c) this.cells.set(key, (c = { s: [], c: [] }));
        c[k].push(id);
      }
  }
  private cell(x: number, z: number) { return this.cells.get(this.key(Math.floor(x / this.C), Math.floor(z / this.C))); }

  /** Highest stand tread / deck / aisle under (x,z) the feet at currentY can step onto, or −Infinity. */
  surfaceAt(x: number, z: number, currentY: number): number {
    let y = -Infinity;
    const c = COLLIDE.surfaces ? this.cell(x, z) : undefined; if (!c) return y;
    for (const id of c.s) {
      const s = this.surfaces[id], [lx, lz] = local(s, x, z);
      if (Math.abs(lx) > s.hx || Math.abs(lz) > s.hz) continue;
      const t = surfTop(s, lz);
      if (t > y && t <= currentY + (s.climb ?? STEP) + 1e-3) y = t;
    }
    return y;
  }

  /** Push the player circle out of walls, posts, fences and the faces of treads more than a step above the feet. */
  collide(pos: THREE.Vector3, radius: number) {
    const c = this.cell(pos.x, pos.z); if (!c) return;
    for (const id of c.c) {
      const o = this.colliders[id];
      if (pos.y + BODY < o.y0 || pos.y > o.y1 - 0.25) continue;
      if (o.r !== undefined) {
        const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz), R = o.r + radius;
        if (d < R && d > 1e-5) { pos.x = o.x + (dx / d) * R; pos.z = o.z + (dz / d) * R; }
      } else pushOutBox(pos, radius, o as Required<VCollider>);
    }
    if (!COLLIDE.surfaces) return;
    for (const id of c.s) {
      const s = this.surfaces[id];
      if (s.y0 > pos.y + BODY) continue;
      const [, lz] = local(s, pos.x, pos.z);
      const t = surfTop(s, Math.max(-s.hz, Math.min(s.hz, lz))), cl = s.climb ?? STEP;
      if (t <= pos.y + cl + 1e-3) continue;
      pushOutBox(pos, t <= pos.y + 2 * cl + 1e-3 ? FOOT : radius, s, !!s.nb);
    }
  }

  /** Per frame (from a field mesh's onBeforeRender): floodlights on after dusk. */
  tickLights() {
    const n = this.night(), lit = Math.max(0, Math.min(1, (n - 0.3) / 0.3));
    for (const m of this.lampMats) m.emissiveIntensity = lit * 2.6;
    for (const m of this.litMats) m.emissiveIntensity = lit * 0.42;
  }
}

/** Build every venue onto the terrain. `night` reads the world's current darkness (0 day … 1 night). */
export function buildVenues(t: Terrain, night: () => number, quality: "high" | "low" = "low"): Venues {
  const it = buildVenuesSteps(t, night, quality);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}
/** As buildVenues, yielding to the event loop between venues (each is a 20–130 ms build). */
export async function buildVenuesAsync(t: Terrain, night: () => number, quality: "high" | "low" = "low"): Promise<Venues> {
  const it = buildVenuesSteps(t, night, quality);
  for (;;) { const r = it.next(); if (r.done) return r.value; await new Promise<void>((res) => setTimeout(res, 0)); }
}
function* buildVenuesSteps(t: Terrain, night: () => number, quality: "high" | "low"): Generator<void, Venues, void> {
  const V = new Venues(night);
  // Schoellkopf
  {
    const f = new Frame(SCHOELLKOPF.cx, SCHOELLKOPF.cz, SCHOELLKOPF.rot);
    const ground = frameGround(f, t);
    let fy = 0; for (const [u, v] of [[0, 0], [-15, -30], [15, 30], [-15, 30], [15, -30]]) fy += ground(u, v) / 5;
    const m = buildSchoellkopf(ground, fy, f, true, quality);
    const lod = new THREE.LOD(); lod.name = "schoellkopf";
    lod.addLevel(m.near, 0); lod.addLevel(m.far, 420);
    const g = f.place(new THREE.Group()); g.name = "schoellkopf-field";
    g.add(lod, m.field);
    V.group.add(g);
    V.add(m.phys);
    V.lit(m.field.material as THREE.MeshStandardMaterial);
    m.field.onBeforeRender = () => V.tickLights();
    V.stats.schoellkopf = Math.round(m.tris);
  }
  yield;
  // Schoellkopf press box (2629) on the Hoy Road Garage deck, west of the field
  try {
    const f = new Frame(PRESSBOX.cx, PRESSBOX.cz, PRESSBOX.rot);
    const pb = buildPressbox(frameGround(f, t), f);
    V.group.add(pb.group); V.add(pb.phys); V.lit(pb.glass);
    V.stats.pressbox = Math.round(pb.tris);
  } catch (e) { console.warn("venues: press box", e); }
  yield;
  try { yield* buildOthersSteps(t, V, quality); } catch (e) { console.warn("venues: other fields", e); }
  return V;
}

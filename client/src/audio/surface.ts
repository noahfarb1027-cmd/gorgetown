/**
 * What the player is walking on, for footsteps.
 *
 * Outdoors: the ground shader's own surface data — the SDF surface tiles (terrain.ts SurfaceTiles.classAt: asphalt,
 * concrete, pavers, turf, dirt, grass) — plus snow cover from the WorldLook, and bridge decks / stairs (feet well
 * above the terrain).
 *
 * Indoors: interior meshes are merged one per kit material and named by it (interiors/kit/builder.ts: mesh.name =
 * material key: "planks", "carpet", "tile", "terrazzo", …). FloorMap scans the up-facing triangles of a room once,
 * in time-sliced chunks, into a 0.5 m grid of (top y, surface) so a lookup is a hash probe, not a raycast.
 */
import type * as THREE from "three";
import type { Surface } from "./synth";

export type GroundClass = "asphalt" | "concrete" | "pavers" | "turf" | "dirt" | "grass";

/** Outdoor surface from the ground class under the feet, snow cover and height above the terrain. */
export function outdoorSurface(ground: GroundClass, snow: number, aboveTerrain: number): Surface {
  if (aboveTerrain > 0.8) return snow > 0.75 ? "snow" : "concrete"; // bridge deck, stair flight, terrace
  const g: Surface = ground === "dirt" ? "gravel" : ground;
  if (snow > 0.3 && (g === "grass" || g === "turf" || g === "gravel")) return "snow";
  if (snow > 0.75 && g !== "asphalt") return "snow"; // deep snow: walks and plazas are snowed over too (roads get plowed)
  return g;
}

/** Interior kit material key → footstep surface (null = never a floor: glass, decals, text, books…). */
export const MAT_SURFACE: Record<string, Surface | null> = {
  planks: "wood", chevron: "wood", grain: "wood", slats: "wood",
  carpet: "carpet", weave: "carpet", turf: "turf",
  tile: "tile", tileBig: "tile", terrazzo: "tile", marble: "tile", checker: "tile", encaustic: "tile", glazed: "tile", polish: "tile", ice: "tile",
  flags: "stone", concrete: "stone", boardform: "stone", limestone: "stone", sandstone: "stone", llenroc: "stone", brick: "stone", cmu: "stone", flat: "stone", flatDS: "stone",
  decal: null, glass: null, water: null, text: null, books: null, leaded: null, lace: null, glassblock: null, inlay: null, acoustic: null,
};

const CELL = 0.5;
const key = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);

/** 2D grid of floor tops for one interior scene, built incrementally. */
export class FloorMap {
  private cells = new Map<number, number[]>(); // [y0, s0, y1, s1, …]
  private area = new Map<Surface, number>();
  private jobs: { mesh: THREE.Mesh; s: Surface; tri: number; tris: number }[] = [];
  fallback: Surface = "stone";
  done = false;

  constructor(readonly scene: THREE.Object3D) {
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry?.attributes?.position) return;
      const s = MAT_SURFACE[m.name];
      if (!s) return; // non-floors, and unknown names (avatars, halos, sun patches)
      const g = m.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
      m.updateWorldMatrix(true, false);
      this.jobs.push({ mesh: m, s, tri: 0, tris });
    });
    if (!this.jobs.length) this.done = true;
  }

  /** Scan triangles for up to `ms` milliseconds. Returns true when the map is complete. */
  build(ms = 2): boolean {
    const e = this.matrixScratch, t0 = performance.now();
    while (this.jobs.length && performance.now() - t0 < ms) {
      const budget = 256;
      const j = this.jobs[0], g = j.mesh.geometry, P = g.attributes.position as THREE.BufferAttribute, I = g.index, M = j.mesh.matrixWorld.elements;
      const tf = (i: number, o: number) => { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); e[o] = M[0] * x + M[4] * y + M[8] * z + M[12]; e[o + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; e[o + 2] = M[2] * x + M[6] * y + M[10] * z + M[14]; };
      const end = Math.min(j.tris, j.tri + budget);
      for (let t = j.tri; t < end; t++) {
        const a = I ? I.getX(t * 3) : t * 3, b = I ? I.getX(t * 3 + 1) : t * 3 + 1, c = I ? I.getX(t * 3 + 2) : t * 3 + 2;
        tf(a, 0); tf(b, 3); tf(c, 6);
        this.addTri(e, j.s);
      }
      j.tri = end;
      if (j.tri >= j.tris) this.jobs.shift();
    }
    if (!this.jobs.length && !this.done) {
      this.done = true; let best = 0;
      for (const [s, a] of this.area) if (a > best) { best = a; this.fallback = s; }
    }
    return this.done;
  }
  private matrixScratch = new Float64Array(9);

  private addTri(v: Float64Array, s: Surface) {
    const ux = v[3] - v[0], uy = v[4] - v[1], uz = v[5] - v[2], wx = v[6] - v[0], wy = v[7] - v[1], wz = v[8] - v[2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, len = Math.hypot(nx, ny, nz);
    if (len < 1e-9 || Math.abs(ny) / len < 0.85) return; // not a horizontal top (winding varies: either face up)
    const area = len / 2, y = (v[1] + v[4] + v[7]) / 3;
    this.area.set(s, (this.area.get(s) ?? 0) + area);
    const minX = Math.min(v[0], v[3], v[6]), maxX = Math.max(v[0], v[3], v[6]), minZ = Math.min(v[2], v[5], v[8]), maxZ = Math.max(v[2], v[5], v[8]);
    const i0 = Math.floor(minX / CELL), i1 = Math.floor(maxX / CELL), k0 = Math.floor(minZ / CELL), k1 = Math.floor(maxZ / CELL);
    if (i0 === i1 && k0 === k1) { this.put(i0, k0, y, s); return; }
    if ((i1 - i0 + 1) * (k1 - k0 + 1) > 250000) return; // absurd (a sky dome): skip
    // point-in-triangle on cell centres (2D, x/z)
    const ax = v[0], az = v[2], bx = v[3], bz = v[5], cx = v[6], cz = v[8];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    let hit = false;
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
      const px = (i + 0.5) * CELL, pz = (k + 0.5) * CELL;
      const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d, l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
      if (l1 >= -0.02 && l2 >= -0.02 && 1 - l1 - l2 >= -0.02) { this.put(i, k, y, s); hit = true; }
    }
    if (!hit) this.put(Math.floor((ax + bx + cx) / 3 / CELL), Math.floor((az + bz + cz) / 3 / CELL), y, s);
  }

  private put(i: number, k: number, y: number, s: Surface) {
    const id = key(i, k); let c = this.cells.get(id);
    if (!c) { c = []; this.cells.set(id, c); }
    const si = SURF_INDEX.get(s)!;
    for (let q = 0; q < c.length; q += 2) if (Math.abs(c[q] - y) < 0.004) { c[q + 1] = si; return; }
    if (c.length < 24) c.push(y, si);
  }

  /** Surface whose top is just under feet height y at (x, z); fallback = the room's most common floor. */
  at(x: number, y: number, z: number): Surface {
    const c = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    let best = -Infinity, s: Surface | null = null;
    if (c) for (let q = 0; q < c.length; q += 2) { const cy = c[q]; if (cy <= y + 0.3 && cy >= y - 1.2 && cy > best) { best = cy; s = SURF_LIST[c[q + 1]]; } }
    return s ?? this.fallback;
  }
}

const SURF_LIST: Surface[] = ["grass", "turf", "gravel", "asphalt", "concrete", "pavers", "snow", "wood", "tile", "carpet", "stone"];
const SURF_INDEX = new Map(SURF_LIST.map((s, i) => [s, i] as const));

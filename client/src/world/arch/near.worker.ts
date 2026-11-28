/**
 * Near-building worker: the architecture generator (core.ts nearData) and the mesh-derived solid map (solid.ts) run
 * here, off the main thread, so streaming in detailed buildings at speed costs the frame only the mesh assembly.
 * Same code and inputs as the main-thread path (buildings.ts builds there when a result is late), so the geometry
 * and every collider are identical.
 *   → { type: "init", meta, data, low }       terrain height field (step flights run down to the real ground)
 *   → { type: "build", id, rec, roof, style, entrances, solid?: { base, top } }
 *   ← { type: "done", id, data: NearData, spheres: number[] (x, y, z, r per bucket), solid: PackedSolid | null }
 *   ← { type: "fail", id, error }
 *   → { type: "tex", key, N }   ← { type: "tex", key, data: TexData }   material texture pair (textures.ts texData)
 */
import * as THREE from "three";
import { Terrain, type TerrainMeta } from "../terrain";
import { setGround } from "./surfaces";
import { nearData } from "./core";
import { SolidMap } from "../solid";
import { texData } from "./textures";
import type { BuildingRecord, BuildingStyle, RoofMesh } from "../types";

let low = true;
interface Build { type: "build"; id: number; rec: BuildingRecord; roof: RoofMesh | null; style: BuildingStyle; entrances?: { x: number; z: number; main?: boolean; w?: number }[]; solid?: { base: number; top: number } }
type Msg = { type: "init"; meta: TerrainMeta; data: Float32Array; low: boolean } | { type: "tex"; key: string; N: number } | Build;

const post = (m: unknown, t: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, t);

self.onmessage = (e: MessageEvent<Msg>) => {
  const m = e.data;
  if (m.type === "init") {
    const t = new Terrain(m.meta, m.data);
    setGround((x, z) => t.heightAt(x, z));
    low = m.low;
    return;
  }
  if (m.type === "tex") {
    // a material's procedural texture pair (textures.ts), ~60–130 ms each on a phone-class CPU
    const t = texData(m.key, m.N);
    post({ type: "tex", key: m.key, data: t }, [t.map.buffer, t.normal.buffer]);
    return;
  }
  try {
    const t0 = performance.now();
    const d = nearData(m.rec, m.roof, m.style, m.entrances, low);
    const t1 = performance.now();
    // bounding spheres and the solid map from the same arrays the main thread will draw
    const group = new THREE.Group(), spheres: number[] = [];
    for (const b of d.buckets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(b.pos, 3));
      g.setIndex(new THREE.BufferAttribute(b.idx, 1));
      g.computeBoundingSphere();
      const s = g.boundingSphere!; spheres.push(s.center.x, s.center.y, s.center.z, s.radius);
      const mesh = new THREE.Mesh(g); mesh.name = b.name; group.add(mesh);
    }
    const solid = m.solid ? SolidMap.fromGroup(group, m.solid.base, m.solid.top).pack() : null;
    const t2 = performance.now();
    const tr: Transferable[] = [];
    for (const b of d.buckets) tr.push(b.pos.buffer, b.nor.buffer, b.uv.buffer, b.col.buffer, b.ax.buffer, b.idx.buffer);
    if (solid) tr.push(solid.keys.buffer, solid.vals.buffer, solid.sx.buffer, solid.sz.buffer, solid.sn.buffer, solid.bits.buffer);
    post({ type: "done", id: m.id, data: d, spheres, solid, ms: [t1 - t0, t2 - t1] }, tr);
  } catch (err) {
    post({ type: "fail", id: m.id, error: String(err) });
  }
};

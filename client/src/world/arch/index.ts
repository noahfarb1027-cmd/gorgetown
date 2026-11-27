/**
 * Gorge Town architecture system: measured shell + style spec → the building you see.
 *   resolveStyle  infer.ts        archetype defaults + inference
 *   buildNear     near.ts (walls, openings, doors) + windows.ts + roof.ts + features/*
 *   buildFar      far.ts          one merged geometry, shader-drawn windows
 */
import * as THREE from "three";
import type { BuildingRecord, BuildingStyle, RoofMesh, WorldLook } from "../types";
import { MeshBuilder } from "./builder";
import { Materials } from "./materials";
import { resolveStyle } from "./infer";
import { buildFacades, emitWalls, interiorFacades, layout, layoutFacade, planDoors, upperBlock, type Collider, type Ctx, type DoorInfo, type Facade } from "./near";
import { emitEdges, emitRoof, planBarrel, RoofField } from "./roof";
import { facadeFeatures } from "./features/facade";
import { gableFeatures, gableFeaturesBeforeWalls } from "./features/gable";
import { planPassages } from "./features/passage";
import { planVoids } from "./features/void";
import { emitCantilevers, planCantilevers } from "./features/cantilever";
import { planMansard } from "./features/mansard";
import { isTowerBuilding, massFeatures, planDomes, planTower } from "./features/mass";
import { buildFarGeometry } from "./far";
import { hashStr, lin, pointInRing, ringArea, shiftHex } from "./util";
import { setGround, setSurfaceSink, type Surface } from "./surfaces";

export type { DoorInfo, Collider } from "./near";
export type { Surface } from "./surfaces";
export interface NearBuilding {
  group: THREE.Group; doors: DoorInfo[]; triangles: number;
  /** Solid features (columns, posts, piers, towers, bays…) for collision; mostly outside the footprint ring. */
  colliders?: Collider[];
  /** Walkable through-passages (world OBBs, Collider box form): the footprint walls are open inside these. */
  passages?: Collider[];
  /** Walkable step treads, landings and platform tops (surfaces.ts): the ground under the player there. */
  surfaces?: Surface[];
}
export interface ArchSystem {
  /** Fill gaps from archetype defaults; when `authored` is null, INFER a sensible style from the record. */
  resolveStyle(rec: BuildingRecord, authored?: Partial<BuildingStyle> | null): BuildingStyle;
  /** Full-detail building for close range. Shares the system's materials. */
  buildNear(rec: BuildingRecord, roof: RoofMesh | null, style: BuildingStyle, entrances?: { x: number; z: number; main?: boolean }[]): NearBuilding;
  /** One cheap merged geometry (position, normal, color, aW, aW2; indexed) for distant rendering. */
  buildFar(rec: BuildingRecord, roof: RoofMesh | null, style: BuildingStyle): THREE.BufferGeometry;
  farMaterial: THREE.Material;
  setLook(look: WorldLook): void;
  dispose(b: NearBuilding): void;
  /** Extra: the shared material library (for landmark detailers). */
  materials: Materials;
}


/**
 * Shells whose rim sits at a podium / recessed ground storey while the main block's roof starts right at the
 * footprint edge (Uris Hall, Olin Library): lift those rim points to the roof so the walls are one facade instead of
 * a low base plus a fringe of vertical roof-mesh pieces. Returns null when nothing changes.
 */
function liftRim(rec: BuildingRecord, field: RoofField): BuildingRecord | null {
  const rim = rec.rim;
  if (!rim || rim.length < 3 || rec.kind === "bridge") return null;
  const n = rim.length;
  const out = rim.map((p) => [p[0], p[1], p[2]] as [number, number, number]);
  let lifted = 0, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const p = rim[i];
    let a = rim[(i + n - 1) % n], b = rim[(i + 1) % n];
    for (let k = 2; k < 5 && Math.hypot(a[0] - p[0], a[1] - p[1]) < 0.05; k++) a = rim[(i + n - k) % n];
    for (let k = 2; k < 5 && Math.hypot(b[0] - p[0], b[1] - p[1]) < 0.05; k++) b = rim[(i + k) % n];
    let e1x = p[0] - a[0], e1z = p[1] - a[1], e2x = b[0] - p[0], e2z = b[1] - p[1];
    const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1;
    e1x /= l1; e1z /= l1; e2x /= l2; e2z /= l2;
    let bx = -(e1z + e2z), bz = e1x + e2x;
    const bl = Math.hypot(bx, bz);
    if (bl < 1e-3) { bx = -e1z; bz = e1x; } else { bx /= bl; bz /= bl; }
    if (!pointInRing(p[0] + bx * 0.6, p[1] + bz * 0.6, rec.ring)) { bx = -bx; bz = -bz; }
    const h1 = field.at(p[0] + bx * 1.2, p[1] + bz * 1.2), h2 = field.at(p[0] + bx * 3, p[1] + bz * 3);
    if (h1 > p[2] + 3.5 && Math.abs(h1 - h2) < 0.6) { out[i][2] = Math.min(h1, h2); lifted++; maxY = Math.max(maxY, out[i][2]); }
  }
  if (lifted < Math.max(3, n * 0.3)) return null;
  return { ...rec, rim: out, eave: rec.eave };
}

export function makeCtx(rec: BuildingRecord, roof: RoofMesh | null, style: BuildingStyle, low: boolean, far: boolean): Ctx {
  const mb = new MeshBuilder();
  const seed = hashStr(rec.id);
  const wallC = lin(style.wall.color), trimC = lin(style.trim?.color, "#cfc8b6");
  const accentC = lin(style.wall.accent ?? shiftHex(style.wall.color, 0, -0.05, -0.1));
  let cx = 0, cz = 0;
  for (const p of rec.ring) { cx += p[0]; cz += p[1]; }
  cx /= rec.ring.length; cz /= rec.ring.length;
  const eave = Number.isFinite(rec.eave) ? rec.eave : rec.base + rec.h;
  const c: Ctx = {
    mb, rec, style, fac: [], ifac: [], roofSkip: null, kit: { mb, wallB: "w:" + style.wall.material, wallC, trimC, accentC, lite: false, seed, wi: 0 },
    f0: rec.base, rowY: [rec.base], n: 0, fh: 3.5,
    wallB: "w:" + style.wall.material, wallC, trimC, accentC, roofC: lin(style.roof.color, "#6b6e73"), roofB: "r:" + style.roof.material,
    seed, lite: low, low, far, cx, cz, eave, doors: [], colliders: [], passages: [], perim: 0, area: Math.abs(ringArea(rec.ring)),
  };
  if (roof && roof.indices.length) { c.roof = roof; c.roofField = new RoofField(roof); }
  if (c.roofField) { const lr = liftRim(rec, c.roofField); if (lr) { c.rec = lr; c.eave = Math.max(c.eave, lr.eave); } }
  c.fac = buildFacades(c.rec, style);
  for (const F of c.fac) c.perim += F.len;
  if (roof && roof.indices.length) {
    c.roofSkip = new Uint8Array(roof.indices.length / 3);
    c.barrel = planBarrel(c, roof, c.roofSkip);
    if (!isTowerBuilding(c)) {
      c.towerPlans = new Map();
      (style.features ?? []).forEach((f, i) => { if (f.type === "tower") c.towerPlans!.set(i, planTower(c, f, c.roofSkip, roof)); });
      c.domePlans = planDomes(c, roof, c.roofSkip);
    }
    const blk: Facade[] = [];
    upperBlock(c, roof, c.roofSkip, blk);
    c.ifac = [...blk, ...interiorFacades(c, roof, c.roofSkip)];
  } else c.barrel = planBarrel(c, null, null);
  planMansard(c);
  layout(c);
  for (const F of c.ifac) layoutFacade(c, F);
  let wins = 0;
  for (const F of [...c.fac, ...c.ifac]) wins += F.bays.length * c.n * Math.max(1, F.win.type === "mullioned_group" ? 1 : F.win.group ?? 1);
  c.lite = far || wins > (low ? 260 : 700);
  c.kit.lite = c.lite;
  return c;
}

export async function createArch(opts: { renderer: THREE.WebGLRenderer; quality: "high" | "low"; ground?: (x: number, z: number) => number }): Promise<ArchSystem> {
  const low = opts.quality === "low";
  // step flights run down to the real terrain (features/parts.ts steps) when the host gives its height field
  if (opts.ground) setGround(opts.ground);
  const mats = new Materials(opts.renderer, low);
  // warm the most common textures up front (the rest are generated on first use)
  const warm = ["w:llenroc", "w:limestone", "w:brick_red", "w:brick_buff", "w:bluestone_ashlar", "w:concrete", "w:clapboard", "r:slate", "r:membrane_light", "r:membrane_dark", "r:asphalt_shingle", "trim", "plain", "glass"];
  for (const k of warm) { mats.get(k); await new Promise<void>((r) => setTimeout(r, 0)); }

  return {
    materials: mats,
    farMaterial: mats.far,
    resolveStyle,
    setLook: (l) => mats.setLook(l),
    buildNear(rec, roof, style, entrances) {
      const surfaces: Surface[] = [];
      setSurfaceSink(surfaces); // steps / platforms emit their walkable tops here (surfaces.ts)
      const c = makeCtx(rec, roof, style, low, false);
      const group = new THREE.Group();
      group.name = "arch:" + (rec.fac ?? rec.id);
      if (c.fac.length < 2 || rec.kind === "underground") return { group, doors: [], triangles: 0 };
      const own = isTowerBuilding(c);
      if (rec.kind === "bridge") { emitRoof(c, roof); }
      else {
        if (!own) { planPassages(c); planDoors(c, entrances); planVoids(c); planCantilevers(c); gableFeaturesBeforeWalls(c); emitWalls(c); emitCantilevers(c); gableFeatures(c); }
        massFeatures(c, roof, own);
        if (!own) { facadeFeatures(c); emitRoof(c, roof); emitEdges(c); }
      }
      let triangles = 0;
      for (const b of c.mb.buckets.values()) {
        if (!b.ni) continue;
        const m = new THREE.Mesh(b.toGeometry(), mats.get(b.name));
        m.name = b.name;
        m.castShadow = b.name !== "glass"; m.receiveShadow = true;
        m.geometry.computeBoundingSphere();
        group.add(m);
        triangles += b.ni / 3;
      }
      setSurfaceSink(null);
      return { group, doors: c.doors, triangles, colliders: c.colliders, passages: c.passages, surfaces };
    },
    buildFar(rec, roof, style) {
      const c = makeCtx(rec, roof, style, true, true);
      if (c.fac.length < 2) return new THREE.BufferGeometry();
      const own = isTowerBuilding(c);
      if (!own && rec.kind !== "bridge") { planPassages(c); planVoids(c); }
      return buildFarGeometry(c, roof, own);
    },
    dispose(b) {
      b.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
      b.group.clear();
    },
  };
}

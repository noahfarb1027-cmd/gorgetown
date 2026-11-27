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
import { buildFacades, emitWalls, interiorFacades, layout, layoutFacade, planDoors, type Ctx, type DoorInfo } from "./near";
import { emitEdges, emitRoof } from "./roof";
import { facadeFeatures } from "./features/facade";
import { isTowerBuilding, massFeatures } from "./features/mass";
import { buildFarGeometry } from "./far";
import { hashStr, lin, ringArea, shiftHex } from "./util";

export type { DoorInfo } from "./near";
export interface NearBuilding { group: THREE.Group; doors: DoorInfo[]; triangles: number }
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

function makeCtx(rec: BuildingRecord, roof: RoofMesh | null, style: BuildingStyle, low: boolean, far: boolean): Ctx {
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
    seed, lite: low, low, far, cx, cz, eave, doors: [], perim: 0, area: Math.abs(ringArea(rec.ring)),
  };
  c.fac = buildFacades(rec, style);
  for (const F of c.fac) c.perim += F.len;
  layout(c);
  if (roof && roof.indices.length) {
    c.roofSkip = new Uint8Array(roof.indices.length / 3);
    c.ifac = interiorFacades(c, roof, c.roofSkip);
    for (const F of c.ifac) layoutFacade(c, F);
  }
  let wins = 0;
  for (const F of [...c.fac, ...c.ifac]) wins += F.bays.length * c.n * Math.max(1, F.win.type === "mullioned_group" ? 1 : F.win.group ?? 1);
  c.lite = far || wins > (low ? 260 : 700);
  c.kit.lite = c.lite;
  return c;
}

export async function createArch(opts: { renderer: THREE.WebGLRenderer; quality: "high" | "low" }): Promise<ArchSystem> {
  const low = opts.quality === "low";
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
      const c = makeCtx(rec, roof, style, low, false);
      const group = new THREE.Group();
      group.name = "arch:" + (rec.fac ?? rec.id);
      if (c.fac.length < 2 || rec.kind === "underground") return { group, doors: [], triangles: 0 };
      const own = isTowerBuilding(c);
      if (rec.kind === "bridge") { emitRoof(c, roof); }
      else {
        if (!own) { planDoors(c, entrances); emitWalls(c); }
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
      return { group, doors: c.doors, triangles };
    },
    buildFar(rec, roof, style) {
      const c = makeCtx(rec, roof, style, true, true);
      if (c.fac.length < 2) return new THREE.BufferGeometry();
      return buildFarGeometry(c, roof, isTowerBuilding(c));
    },
    dispose(b) {
      b.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
      b.group.clear();
    },
  };
}

/**
 * Near-building geometry without materials or the renderer (no DOM): runs on the main thread or in the near-build
 * worker (near.worker.ts) and gives the same result in both. index.ts turns a NearData into meshes.
 */
import type { BuildingRecord, BuildingStyle, RoofMesh } from "../types";
import { MeshBuilder } from "./builder";
import { buildFacades, emitWalls, interiorFacades, layout, layoutFacade, planDoors, upperBlock, type Collider, type Ctx, type DoorInfo, type Facade } from "./near";
import { emitEdges, emitRoof, planBarrel, RoofField } from "./roof";
import { facadeFeatures } from "./features/facade";
import { gableFeatures, gableFeaturesBeforeWalls } from "./features/gable";
import { planPassages } from "./features/passage";
import { planVoids } from "./features/void";
import { emitCantilevers, planCantilevers } from "./features/cantilever";
import { shadingFeatures } from "./features/skylight";
import { glassHouseFeatures } from "./features/glasshouse";
import { planMansard } from "./features/mansard";
import { cutRim, cutRoof, lowBlockSlabs } from "./features/lowblock";
import { isTowerBuilding, massFeatures, planDomes, planTower } from "./features/mass";
import { hashStr, lin, pointInRing, ringArea, shiftHex } from "./util";
import { setSurfaceSink, type Surface } from "./surfaces";

/** One material bucket's finished arrays (one mesh). */
export interface BucketData { name: string; pos: Float32Array; nor: Float32Array; uv: Float32Array; col: Float32Array; ax: Float32Array; idx: Uint16Array | Uint32Array; ni: number }
/** Everything buildNear makes, as plain data (structured-clonable; typed arrays transferable). */
export interface NearData {
  name: string; buckets: BucketData[]; doors: DoorInfo[]; triangles: number;
  colliders?: Collider[]; passages?: Collider[]; surfaces?: Surface[];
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

/**
 * Clip (loose `features` entry): { type: "clip", box: [x0, z0, x1, z1], y: abs height } — the measured roof mesh is
 * held down to `y` inside the box. For a LiDAR shell that swallowed a neighbour standing on it (the Hoy Road Garage's
 * shell includes the Schoellkopf press box tower on its deck, which venues/pressbox.ts draws).
 */
const clipped = new WeakMap<RoofMesh, Map<BuildingStyle, RoofMesh>>();
function clipRoof(roof: RoofMesh | null, style: BuildingStyle): RoofMesh | null {
  const cl = (style.features ?? []).filter((f) => (f as { type: string }).type === "clip") as unknown as { box: [number, number, number, number]; y: number }[];
  if (!roof || !cl.length) return roof;
  let m = clipped.get(roof); if (!m) clipped.set(roof, (m = new Map()));
  const hit = m.get(style); if (hit) return hit;
  const P = roof.positions.slice();
  for (let i = 0; i < P.length; i += 3) for (const { box: b, y } of cl) {
    if (P[i] >= Math.min(b[0], b[2]) && P[i] <= Math.max(b[0], b[2]) && P[i + 2] >= Math.min(b[1], b[3]) && P[i + 2] <= Math.max(b[1], b[3])) P[i + 1] = Math.min(P[i + 1], y);
  }
  const out = { positions: P, indices: roof.indices };
  m.set(style, out);
  return out;
}

/** The rim (footprint wall tops) held down by the same clip boxes. */
function clipRim(rec: BuildingRecord, style: BuildingStyle): BuildingRecord {
  const cl = (style.features ?? []).filter((f) => (f as { type: string }).type === "clip") as unknown as { box: [number, number, number, number]; y: number }[];
  if (!cl.length || !rec.rim) return rec;
  const inb = (b: [number, number, number, number], x: number, z: number) => x >= Math.min(b[0], b[2]) && x <= Math.max(b[0], b[2]) && z >= Math.min(b[1], b[3]) && z <= Math.max(b[1], b[3]);
  const rim = rec.rim.map((p): [number, number, number] => { let y = p[2]; for (const c of cl) if (inb(c.box, p[0], p[1])) y = Math.min(y, c.y); return [p[0], p[1], y]; });
  return { ...rec, rim };
}

export function makeCtx(rec0: BuildingRecord, roof0: RoofMesh | null, style: BuildingStyle, low: boolean, far: boolean): Ctx {
  const cut = cutRoof(clipRoof(roof0, style), style);
  const roof = cut ? cut.mesh : clipRoof(roof0, style), rec = cutRim(clipRim(rec0, style), style);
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
  if (cut) { c.roofLow = cut.low; c.roofLowTint = cut.tint; }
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

/** The near building's geometry and collision data (buildNear without the meshes). */
export function nearData(rec: BuildingRecord, roof0: RoofMesh | null, style: BuildingStyle, entrances: { x: number; z: number; main?: boolean; w?: number }[] | undefined, low: boolean): NearData {
  const surfaces: Surface[] = [];
  setSurfaceSink(surfaces); // steps / platforms emit their walkable tops here (surfaces.ts)
  const c = makeCtx(rec, roof0, style, low, false), roof = c.roof ?? roof0; // (clip features may replace the mesh)
  const name = "arch:" + (rec.fac ?? rec.id);
  if (c.fac.length < 2 || rec.kind === "underground") return { name, buckets: [], doors: [], triangles: 0 };
  const own = isTowerBuilding(c);
  if (rec.kind === "bridge") { emitRoof(c, roof); }
  else {
    if (!own) { planPassages(c); planDoors(c, entrances); planVoids(c); planCantilevers(c); gableFeaturesBeforeWalls(c); emitWalls(c); emitCantilevers(c); gableFeatures(c); }
    massFeatures(c, roof, own);
    if (!own) { facadeFeatures(c); shadingFeatures(c); glassHouseFeatures(c); emitRoof(c, roof); emitEdges(c); lowBlockSlabs(c); }
  }
  let triangles = 0;
  const buckets: BucketData[] = [];
  for (const b of c.mb.buckets.values()) {
    if (!b.ni) continue;
    buckets.push({
      name: b.name, ni: b.ni,
      pos: b.pos.slice(0, b.nv * 3), nor: b.nor.slice(0, b.nv * 3), uv: b.uv.slice(0, b.nv * 2), col: b.col.slice(0, b.nv * 3), ax: b.ax.slice(0, b.nv * 4),
      idx: b.nv > 65535 ? b.idx.slice(0, b.ni) : new Uint16Array(b.idx.subarray(0, b.ni)),
    });
    triangles += b.ni / 3;
  }
  setSurfaceSink(null);
  return { name, buckets, doors: c.doors, triangles, colliders: c.colliders, passages: c.passages, surfaces };
}

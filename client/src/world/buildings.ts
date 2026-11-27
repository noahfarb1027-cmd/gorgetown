import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BuildingRecord, BuildingStyle, BuildingsFile, PlaceFacts, RoofMesh, WorldLook } from "./types";
import type { Terrain } from "./terrain";
import { SHADOW_LAYER } from "./layers";

// The architecture system is built by a separate workstream; load it if present.
interface DoorInfo { x: number; y: number; z: number; nx: number; nz: number; main: boolean; width: number }
interface Collider { x: number; z: number; r?: number; hx?: number; hz?: number; rot?: number; y0: number; y1: number }
interface NearBuilding { group: THREE.Group; doors: DoorInfo[]; triangles: number; colliders?: Collider[]; passages?: Collider[] }
/** Inside one of the building's walkable through-passages (arch tunnels): its footprint walls are open there. */
function inPassage(b: { near: NearBuilding | null }, x: number, z: number, y: number): boolean {
  for (const p of b.near?.passages ?? []) {
    if (y < p.y0 || y > p.y1) continue;
    const co = Math.cos(p.rot ?? 0), si = Math.sin(p.rot ?? 0), rx = x - p.x, rz = z - p.z;
    if (Math.abs(rx * co + rz * si) <= (p.hx ?? 0) && Math.abs(-rx * si + rz * co) <= (p.hz ?? 0)) return true;
  }
  return false;
}
interface ArchSystem {
  resolveStyle(rec: BuildingRecord, authored?: Partial<BuildingStyle> | null): BuildingStyle;
  buildNear(rec: BuildingRecord, roof: RoofMesh | null, style: BuildingStyle, entrances?: { x: number; z: number; main?: boolean }[]): NearBuilding;
  buildFar(rec: BuildingRecord, roof: RoofMesh | null, style: BuildingStyle): THREE.BufferGeometry;
  farMaterial: THREE.Material;
  setLook(look: WorldLook): void;
  dispose(b: NearBuilding): void;
}
const archMods = import.meta.glob("./arch/index.ts");

export interface Door extends DoorInfo { b: Building }

export interface Building {
  rec: BuildingRecord;
  style: BuildingStyle | null;
  facts: PlaceFacts | null;
  cx: number; cz: number; radius: number;
  solid: boolean;
  walkTop: number | null; // bridges / underground roofs you can walk on
  near: NearBuilding | null;
  farCell: FarCell | null; farStart: number; farCount: number; // index range in the cell's merged geometry
  /** Far-LOD range hidden from its cell (a near building stands in for it). */
  farHidden: boolean;
  /** Shadow-only casters while near: the near meshes merged into one, and the far LOD (used while off screen). */
  shadow: { full: THREE.Mesh | null; proxy: THREE.Mesh | null; sphere: THREE.Sphere } | null;
  entrances: { x: number; z: number; main?: boolean }[];
  doors: Door[];
}

interface FarCell {
  mesh: THREE.Mesh; indexFull: Uint32Array; owners: Building[]; dirty: boolean;
  /** Uncompacted index (GPU copy, made on first use) for per-building far-LOD shadow stand-ins. */
  fullAttr: THREE.BufferAttribute | null;
}

const CELL = 320;
/** Near-detail streaming radii (metres beyond a footprint's bounding circle). */
const NEAR = { high: [150, 200], low: [120, 150] } as const;
const shadowOnlyMat = new THREE.MeshBasicMaterial({ colorWrite: false });
const _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4(), _sph = new THREE.Sphere();

function pointInRing(x: number, z: number, r: [number, number][]) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export class Buildings {
  group = new THREE.Group();
  list: Building[] = [];
  byFac = new Map<string, Building[]>();
  arch: ArchSystem | null = null;
  private grid = new Map<string, number[]>();
  private readonly G = 24;
  private pos: Float32Array | null = null;
  private idx: Uint32Array | null = null;
  private queue: Building[] = [];
  private scanT = 0;
  private fallbackMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  private cells: FarCell[] = [];
  private nearList: Building[] = [];
  private nearIn: number; private nearOut: number;
  nearCount = 0;

  constructor(private terrain: Terrain, private renderer: THREE.WebGLRenderer, private quality: "high" | "low") {
    [this.nearIn, this.nearOut] = NEAR[quality];
  }

  async load(base = "/campus", onProgress?: (label: string) => void) {
    onProgress?.("Surveying buildings");
    const j = async <T>(u: string): Promise<T | null> => { try { const r = await fetch(u); return r.ok && (r.headers.get("content-type") ?? "").includes("json") ? ((await r.json()) as T) : null; } catch { return null; } };
    const bin = async (u: string) => { try { const r = await fetch(u); return r.ok && !(r.headers.get("content-type") ?? "").includes("html") ? await r.arrayBuffer() : null; } catch { return null; } };
    const [v2, styles, places, props] = await Promise.all([
      j<BuildingsFile>(`${base}/buildings2.json`), j<Record<string, BuildingStyle>>(`${base}/styles.json`),
      j<Record<string, PlaceFacts>>(`${base}/places.json`), j<{ entrances?: { x: number; z: number; fac?: string; main?: boolean }[] }>(`${base}/props.json`),
    ]);
    let recs: BuildingRecord[];
    if (v2?.buildings?.length) {
      recs = v2.buildings;
      const pack = await j<{ origins: [number, number, number][] }>(`${base}/pack.json`);
      const [p16, i16] = pack ? await Promise.all([bin(`${base}/shells.pos16.bin`), bin(`${base}/shells.idx16.bin`)]) : [null, null];
      if (pack && p16 && i16 && pack.origins.length === recs.length) {
        // packed: int16 centimetres relative to a per-building integer origin; uint16 local indices
        const q = new Int16Array(p16), pos = new Float32Array(q.length);
        recs.forEach((r, k) => {
          const o = pack.origins[k], v0 = r.roof?.v0 ?? 0, vn = r.roof?.vn ?? 0;
          for (let v = v0 * 3, e = (v0 + vn) * 3; v < e; v += 3) { pos[v] = o[0] + q[v] / 100; pos[v + 1] = o[1] + q[v + 1] / 100; pos[v + 2] = o[2] + q[v + 2] / 100; }
        });
        this.pos = pos; this.idx = Uint32Array.from(new Uint16Array(i16));
      } else {
        const [p, i] = await Promise.all([bin(`${base}/shells.pos.bin`), bin(`${base}/shells.idx.bin`)]);
        if (p && i) { this.pos = new Float32Array(p); this.idx = new Uint32Array(i); }
      }
    } else {
      const v1 = await j<{ buildings: any[] }>(`${base}/buildings.json`);
      recs = (v1?.buildings ?? []).map((b) => this.adaptV1(b));
    }
    const mod = Object.values(archMods)[0];
    if (mod) {
      try {
        onProgress?.("Raising the stonework");
        const m = (await mod()) as { createArch: (o: { renderer: THREE.WebGLRenderer; quality: "high" | "low" }) => Promise<ArchSystem> };
        this.arch = await m.createArch({ renderer: this.renderer, quality: this.quality });
      } catch (e) { console.warn("arch system failed to start; using fallback boxes", e); }
    }
    for (const rec of recs) {
      if (!rec.ring || rec.ring.length < 3) continue;
      let cx = 0, cz = 0; for (const p of rec.ring) { cx += p[0]; cz += p[1]; }
      cx /= rec.ring.length; cz /= rec.ring.length;
      let radius = 0; for (const p of rec.ring) radius = Math.max(radius, Math.hypot(p[0] - cx, p[1] - cz));
      const authored = rec.fac ? styles?.[rec.fac] ?? null : null;
      let style: BuildingStyle | null = authored;
      if (this.arch) { try { style = this.arch.resolveStyle(rec, authored); } catch (e) { console.warn("resolveStyle", rec.id, e); } }
      const walk = rec.kind === "bridge" ? rec.deck ?? null : rec.kind === "underground" ? rec.top : null;
      const b: Building = {
        rec, style, facts: rec.fac ? places?.[rec.fac] ?? null : null, cx, cz, radius,
        solid: rec.kind !== "bridge" && rec.kind !== "underground", walkTop: walk,
        near: null, farCell: null, farStart: 0, farCount: 0, farHidden: false, shadow: null, entrances: [], doors: [],
      };
      this.list.push(b);
      if (rec.fac) { const a = this.byFac.get(rec.fac) ?? []; a.push(b); this.byFac.set(rec.fac, a); }
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of rec.ring) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
      for (let gx = Math.floor((minX - 1) / this.G); gx <= Math.floor((maxX + 1) / this.G); gx++)
        for (let gz = Math.floor((minZ - 1) / this.G); gz <= Math.floor((maxZ + 1) / this.G); gz++) {
          const k = gx + "," + gz; let c = this.grid.get(k); if (!c) this.grid.set(k, (c = [])); c.push(this.list.length - 1);
        }
    }
    for (const e of props?.entrances ?? []) {
      const cands = e.fac ? this.byFac.get(String(e.fac)) : undefined;
      let best: Building | null = null, bd = 40;
      for (const b of cands ?? this.near2d(e.x, e.z)) { const d = Math.hypot(b.cx - e.x, b.cz - e.z) - b.radius; if (d < bd) { bd = d; best = b; } }
      best?.entrances.push({ x: e.x, z: e.z, main: e.main });
    }
    onProgress?.("Roofing");
    this.buildFar();
  }

  private adaptV1(b: any): BuildingRecord {
    const kind = b.kind === "Bridge" ? "bridge" : b.kind === "Outline" ? "outline" : "cu";
    const base = b.base ?? this.terrain.heightAt(b.ring[0][0], b.ring[0][1]);
    const h = Math.max(3, b.h ?? 10);
    const top = base + h;
    return {
      id: "cu" + b.id + (b.part ? "." + b.part : ""), fac: b.code ?? undefined, name: b.name ?? null, kind,
      ring: b.ring, holes: b.holes, grade: b.ring.map((p: number[]) => this.terrain.heightAt(p[0], p[1])), base, h, top, eave: top,
      rim: b.ring.map((p: number[]) => [p[0], p[1], top] as [number, number, number]),
      roof: { form: "flat", pitch: 0, color: "#6b6e73", v0: 0, vn: 0, i0: 0, in: 0 }, deck: b.deck,
    };
  }

  roofOf(rec: BuildingRecord): RoofMesh | null {
    const r = rec.roof;
    if (!this.pos || !this.idx || !r || !r.vn || !r.in) return null;
    return { positions: this.pos.subarray(r.v0 * 3, (r.v0 + r.vn) * 3), indices: this.idx.subarray(r.i0, r.i0 + r.in) };
  }

  private near2d(x: number, z: number): Building[] {
    return (this.grid.get(Math.floor(x / this.G) + "," + Math.floor(z / this.G)) ?? []).map((i) => this.list[i]);
  }

  // ── far LOD: one merged mesh per cell ──
  private buildFar() {
    const cells = new Map<string, Building[]>();
    for (const b of this.list) {
      const k = Math.floor(b.cx / CELL) + "," + Math.floor(b.cz / CELL);
      let a = cells.get(k); if (!a) cells.set(k, (a = [])); a.push(b);
    }
    for (const bs of cells.values()) {
      const geos: THREE.BufferGeometry[] = [];
      const owners: Building[] = [];
      for (const b of bs) {
        if (b.rec.kind === "bridge") continue; // drawn by Bridges
        let g: THREE.BufferGeometry | null = null;
        try { g = this.arch && b.style ? this.arch.buildFar(b.rec, this.roofOf(b.rec), b.style) : this.fallbackGeo(b); }
        catch (e) { console.warn("buildFar", b.rec.id, e); g = this.fallbackGeo(b); }
        if (!g || !g.attributes.position?.count) continue;
        if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
        geos.push(g); owners.push(b);
      }
      if (!geos.length) continue;
      // make attribute sets identical (mergeGeometries requires it)
      const names = new Set<string>(); for (const g of geos) for (const n of Object.keys(g.attributes)) names.add(n);
      for (const g of geos) for (const n of names) if (!g.attributes[n]) {
        const ref = geos.find((q) => q.attributes[n])!.attributes[n] as THREE.BufferAttribute;
        g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * ref.itemSize), ref.itemSize));
      }
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, this.arch ? this.arch.farMaterial : this.fallbackMat);
      // On low the shadow box (±80 m) lies inside the near radius: far shells there are replaced by near buildings,
      // which cast their own shadows. High (±150 m box) keeps far shells casting for the box corners.
      mesh.castShadow = this.quality === "high"; mesh.receiveShadow = true;
      merged.computeBoundingSphere();
      const cell: FarCell = { mesh, indexFull: (merged.index!.array as Uint32Array).slice(), owners, dirty: false, fullAttr: null };
      let off = 0;
      geos.forEach((g, i) => { const b = owners[i]; b.farCell = cell; b.farStart = off; b.farCount = g.index!.count; off += g.index!.count; g.dispose(); });
      this.cells.push(cell);
      this.group.add(mesh);
    }
  }

  private setFarVisible(b: Building, vis: boolean) {
    const c = b.farCell; if (!c || b.farHidden === !vis) return;
    b.farHidden = !vis; c.dirty = true;
  }

  /** Compact each changed far cell's index to its visible buildings (hidden ones cost no triangles at all). */
  private flushFar() {
    for (const c of this.cells) {
      if (!c.dirty) continue;
      c.dirty = false;
      const g = c.mesh.geometry, arr = g.index!.array as Uint32Array;
      let n = 0;
      for (const b of c.owners) if (!b.farHidden) { arr.set(c.indexFull.subarray(b.farStart, b.farStart + b.farCount), n); n += b.farCount; }
      g.setDrawRange(0, n);
      g.index!.needsUpdate = true;
      c.mesh.visible = n > 0;
    }
  }

  /** Shadow-only stand-ins for a building that just became near (see Building.shadow). */
  private makeShadow(b: Building) {
    const near = b.near!;
    const meshes: THREE.Mesh[] = [];
    near.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    const sphere = new THREE.Sphere(); let first = true;
    let nv = 0, ni = 0;
    for (const m of meshes) {
      const g = m.geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count;
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (first) { sphere.copy(g.boundingSphere!); first = false; } else sphere.union(g.boundingSphere!);
    }
    let full: THREE.Mesh | null = null;
    if (nv) {
      // one draw for the whole building in the shadow pass instead of one per material
      const pos = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0;
      for (const m of meshes) {
        m.castShadow = false;
        const g = m.geometry, p = g.attributes.position as THREE.BufferAttribute, n = p.count;
        pos.set((p.array as Float32Array).subarray(0, n * 3), vo * 3);
        if (g.index) { const a = g.index.array; for (let i = 0; i < g.index.count; i++) idx[io + i] = a[i] + vo; io += g.index.count; }
        else { for (let i = 0; i < n; i++) idx[io + i] = vo + i; io += n; }
        vo += n;
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      sg.setIndex(new THREE.BufferAttribute(idx, 1));
      sg.boundingSphere = sphere.clone();
      full = new THREE.Mesh(sg, shadowOnlyMat);
      full.layers.set(SHADOW_LAYER); full.castShadow = true; full.receiveShadow = false; full.name = "shadow";
      full.matrixAutoUpdate = false;
      near.group.add(full);
    }
    // far LOD stand-in, cached for the building's lifetime: shares the far cell's vertices and full index
    let proxy = b.shadow?.proxy ?? null;
    const c = b.farCell;
    if (!proxy && c && b.farCount) {
      const cg = c.mesh.geometry;
      c.fullAttr ??= new THREE.BufferAttribute(c.indexFull, 1);
      const pg = new THREE.BufferGeometry();
      for (const k of Object.keys(cg.attributes)) pg.setAttribute(k, cg.attributes[k]);
      pg.setIndex(c.fullAttr);
      pg.setDrawRange(b.farStart, b.farCount);
      const P = cg.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), box = new THREE.Box3();
      for (let i = b.farStart; i < b.farStart + b.farCount; i++) box.expandByPoint(v.fromBufferAttribute(P, c.indexFull[i]));
      pg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      proxy = new THREE.Mesh(pg, c.mesh.material);
      proxy.layers.set(SHADOW_LAYER); proxy.castShadow = true; proxy.receiveShadow = false; proxy.name = "shadow-far";
      proxy.matrixAutoUpdate = false;
    }
    if (proxy) { proxy.visible = false; this.group.add(proxy); }
    b.shadow = { full, proxy, sphere };
  }

  /**
   * Per frame, before rendering: near buildings the camera can't see only matter for the shadows they throw, so
   * they cast with their far LOD (same silhouette, a fraction of the triangles); visible ones cast in full detail.
   */
  cullShadows(camera: THREE.Camera) {
    camera.updateMatrixWorld();
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const b of this.nearList) {
      const s = b.shadow; if (!s) continue;
      _sph.copy(s.sphere); _sph.radius += 12; // margin: the camera may still move a little before this frame renders
      const seen = !s.proxy || _frustum.intersectsSphere(_sph);
      if (s.full) s.full.visible = seen;
      if (s.proxy) s.proxy.visible = !seen;
    }
  }

  /** Plain shell used only if the architecture system is unavailable. */
  private fallbackGeo(b: Building): THREE.BufferGeometry {
    const rec = b.rec, P: number[] = [], C: number[] = [];
    const wall = new THREE.Color(b.style?.wall.color ?? "#a09a8c"), roofC = new THREE.Color(b.style?.roof.color ?? rec.roof.color ?? "#5d6168");
    const push = (x: number, y: number, z: number, c: THREE.Color) => { P.push(x, y, z); C.push(c.r, c.g, c.b); };
    const rim = rec.rim, n = rim.length;
    if (rec.kind !== "bridge" && rec.kind !== "underground")
      for (let i = 0; i < n; i++) {
        const a = rim[i], c = rim[(i + 1) % n];
        const ga = this.terrain.heightAt(a[0], a[1]) - 2, gc = this.terrain.heightAt(c[0], c[1]) - 2;
        push(a[0], ga, a[1], wall); push(c[0], gc, c[1], wall); push(c[0], c[2], c[1], wall);
        push(a[0], ga, a[1], wall); push(c[0], c[2], c[1], wall); push(a[0], a[2], a[1], wall);
      }
    const roof = this.roofOf(rec);
    if (roof) for (let i = 0; i < roof.indices.length; i++) { const v = roof.indices[i] * 3; push(roof.positions[v], roof.positions[v + 1], roof.positions[v + 2], roofC); }
    else {
      const tris = THREE.ShapeUtils.triangulateShape(rec.ring.map((p) => new THREE.Vector2(p[0], p[1])), (rec.holes ?? []).map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))));
      const all = [...rec.ring, ...(rec.holes ?? []).flat()];
      const y = rec.kind === "bridge" ? rec.deck ?? rec.top : rec.top;
      for (const t of tris) for (const k of [t[0], t[2], t[1]]) push(all[k][0], y, all[k][1], roofC);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
    g.computeVertexNormals();
    return g;
  }

  setLook(look: WorldLook) { try { this.arch?.setLook(look); } catch (e) { console.warn(e); } }

  /** Stream near-detail buildings around the player. */
  update(px: number, pz: number, dt: number) {
    if (!this.arch) return;
    if ((this.scanT -= dt) <= 0) {
      this.scanT = 0.4;
      for (const b of this.list) {
        if (!b.style || b.rec.kind === "bridge") continue;
        const d = Math.hypot(b.cx - px, b.cz - pz) - b.radius;
        if (!b.near && d < this.nearIn && !this.queue.includes(b)) this.queue.push(b);
        else if (b.near && d > this.nearOut) this.dropNear(b);
      }
      this.queue.sort((a, c) => Math.hypot(a.cx - px, a.cz - pz) - a.radius - (Math.hypot(c.cx - px, c.cz - pz) - c.radius));
    }
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < 10) {
      const b = this.queue.shift()!;
      if (b.near) continue;
      if (Math.hypot(b.cx - px, b.cz - pz) - b.radius > this.nearOut) continue;
      try {
        b.near = this.arch.buildNear(b.rec, this.roofOf(b.rec), b.style!, b.entrances);
        b.near.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        b.doors = b.near.doors.map((d) => ({ ...d, b }));
        this.makeShadow(b);
        this.group.add(b.near.group);
        this.setFarVisible(b, false);
        this.nearList.push(b);
        this.nearCount++;
      } catch (e) { console.warn("buildNear failed", b.rec.id, b.rec.name, e); b.style = null; }
    }
    this.flushFar();
  }

  private dropNear(b: Building) {
    if (!b.near) return;
    this.group.remove(b.near.group);
    if (b.shadow?.proxy) this.group.remove(b.shadow.proxy);
    if (b.shadow) b.shadow.full = null;
    try { this.arch?.dispose(b.near); } catch { /* ignore */ }
    b.near = null; b.doors = [];
    this.nearList.splice(this.nearList.indexOf(b), 1);
    this.setFarVisible(b, true);
    this.nearCount--;
  }

  // ── queries ──
  /** Highest walkable deck (bridge / underground roof) under (x,z) reachable from currentY, or -Infinity. */
  deckAt(x: number, z: number, currentY: number): number {
    let y = -Infinity;
    for (const b of this.near2d(x, z)) {
      if (b.walkTop === null) continue;
      if (b.walkTop > y && b.walkTop < currentY + 1.3 && pointInRing(x, z, b.rec.ring)) y = b.walkTop;
    }
    return y;
  }

  collide(pos: THREE.Vector3, radius: number) {
    // features the architecture places outside footprints (columns, steps, towers) — only near buildings have them
    for (const b of this.near2d(pos.x, pos.z)) {
      for (const c of b.near?.colliders ?? []) {
        if (pos.y + 1.7 < c.y0 || pos.y > c.y1 - 0.25) continue;
        if (c.r !== undefined) {
          const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), R = c.r + radius;
          if (d < R && d > 1e-5) { pos.x = c.x + (dx / d) * R; pos.z = c.z + (dz / d) * R; }
        } else if (c.hx !== undefined && c.hz !== undefined) {
          const co = Math.cos(c.rot ?? 0), si = Math.sin(c.rot ?? 0), rx = pos.x - c.x, rz = pos.z - c.z;
          const lx = rx * co + rz * si, lz = -rx * si + rz * co;
          const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
          let dx = lx - qx, dz = lz - qz, d = Math.hypot(dx, dz), nx = lx, nz = lz;
          if (d > 1e-6) { if (d >= radius) continue; nx = qx + (dx / d) * radius; nz = qz + (dz / d) * radius; }
          else { const m = Math.min(c.hx - Math.abs(lx), c.hz - Math.abs(lz)); if (m === c.hx - Math.abs(lx)) nx = Math.sign(lx || 1) * (c.hx + radius); else nz = Math.sign(lz || 1) * (c.hz + radius); }
          pos.x = c.x + nx * co - nz * si; pos.z = c.z + nx * si + nz * co;
        }
      }
    }
    for (let iter = 0; iter < 2; iter++) for (const b of this.near2d(pos.x, pos.z)) {
      if (!b.solid || pos.y > b.rec.top - 0.3) continue;
      if (inPassage(b, pos.x, pos.z, pos.y + 0.5)) continue; // walking through an arch passage (side walls are colliders)
      const r = b.rec.ring;
      let best = Infinity, bx = 0, bz = 0;
      for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
        const ax = r[j][0], az = r[j][1], dx = r[k][0] - ax, dz = r[k][1] - az;
        const t = Math.max(0, Math.min(1, ((pos.x - ax) * dx + (pos.z - az) * dz) / (dx * dx + dz * dz || 1)));
        const cx = ax + t * dx, cz = az + t * dz, d = (cx - pos.x) ** 2 + (cz - pos.z) ** 2;
        if (d < best) { best = d; bx = cx; bz = cz; }
      }
      const d = Math.sqrt(best), inside = pointInRing(pos.x, pos.z, r);
      if (inside) { const nx = (bx - pos.x) / (d || 1), nz = (bz - pos.z) / (d || 1); pos.x = bx + nx * radius; pos.z = bz + nz * radius; }
      else if (d < radius) { const nx = (pos.x - bx) / (d || 1), nz = (pos.z - bz) / (d || 1); pos.x = bx + nx * radius; pos.z = bz + nz * radius; }
    }
  }

  /** First solid building the 2D segment hits (for camera clipping); returns param t in (0,1] or 1 if clear. */
  segmentHit(ax: number, az: number, bx: number, bz: number, y: number): number {
    let tMin = 1;
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (this.G * 0.5)));
    const seen = new Set<Building>();
    for (let s = 0; s <= steps; s++) {
      const x = ax + ((bx - ax) * s) / steps, z = az + ((bz - az) * s) / steps;
      for (const b of this.near2d(x, z)) {
        if (seen.has(b) || !b.solid || y > b.rec.top) continue; seen.add(b);
        const r = b.rec.ring;
        for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
          const cx = r[j][0], cz = r[j][1], dx = r[k][0] - cx, dz = r[k][1] - cz;
          const ex = bx - ax, ez = bz - az, den = ex * dz - ez * dx;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((cx - ax) * dz - (cz - az) * dx) / den, u = ((cx - ax) * ez - (cz - az) * ex) / den;
          if (t > 0 && t < tMin && u >= 0 && u <= 1 && !inPassage(b, ax + (bx - ax) * t, az + (bz - az) * t, y)) tMin = t;
        }
      }
    }
    return tMin;
  }

  /** Building whose footprint is nearest to (x,z), within maxDist of its outline. */
  nearest(x: number, z: number, maxDist = 35): Building | null {
    let best: Building | null = null, bd = maxDist;
    for (const b of this.list) {
      if (!b.rec.name || b.rec.kind === "outline" || b.rec.kind === "osm") continue;
      const d0 = Math.hypot(b.cx - x, b.cz - z) - b.radius;
      if (d0 > bd) continue;
      let d = Infinity; const r = b.rec.ring;
      if (pointInRing(x, z, r)) d = 0;
      else for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
        const ax = r[j][0], az = r[j][1], dx = r[k][0] - ax, dz = r[k][1] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        d = Math.min(d, Math.hypot(ax + t * dx - x, az + t * dz - z));
      }
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  /** Nearest usable door within reach. */
  doorNear(x: number, z: number, reach = 2.6): Door | null {
    let best: Door | null = null, bd = reach;
    for (const b of this.near2d(x, z)) for (const d of b.doors) { const dd = Math.hypot(d.x - x, d.z - z); if (dd < bd) { bd = dd; best = d; } }
    return best;
  }

  find(name: string): Building | undefined {
    const n = name.toLowerCase();
    return this.list.find((b) => (b.facts?.name ?? b.rec.name ?? "").toLowerCase().includes(n));
  }
}

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Terrain } from "./terrain";
import { campusJSON } from "./prefetch";
import type { WorldLook } from "./types";
import { SHADOW_LAYER } from "./layers";

interface PropsFile {
  lamps?: [number, number, number][];
  benches?: [number, number, number][];
  busStops?: { x: number; z: number; name: string }[];
  bikeRacks?: [number, number][];
}

const CELL = 220, VIS = 520;
/** Small street furniture (benches, racks, bus-stop signs) is a few pixels past this. Lamp posts are drawn low-poly
 *  per cell, except the ones within LAMP_NEAR of the viewer, which move to one full-detail set (re-picked every
 *  LAMP_STEP metres of travel). */
const SMALL_VIS = 260, LAMP_NEAR = 140, LAMP_STEP = 12;

/** A cell's low-poly lamps; instances listed in `near` are left out (drawn by the full-detail set instead). */
interface LampCell { mesh: THREE.InstancedMesh; mats: Float32Array; ids: Int32Array; nNear: number }
/** Full-detail lamps around the viewer (one per lamp kind). */
interface LampNear { mesh: THREE.InstancedMesh; cap: number }
const POST_C = new THREE.Color("#1f2326"), HEAD_C = new THREE.Color("#e9e4d6");

/** Post + head in one geometry: vertex colour per part, aHead = 1 on the lamp head (emissive, non-metal). */
function lampMerged(post: THREE.BufferGeometry, head: THREE.BufferGeometry): THREE.BufferGeometry {
  const parts = [post.index ? post.toNonIndexed() : post, head.index ? head.toNonIndexed() : head];
  parts.forEach((g, k) => {
    const n = g.attributes.position.count, c = k ? HEAD_C : POST_C, col = new Float32Array(n * 3), h = new Float32Array(n).fill(k);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setAttribute("aHead", new THREE.BufferAttribute(h, 1));
    if (g.attributes.uv) g.deleteAttribute("uv");
  });
  return mergeGeometries(parts)!;
}
/** Low-poly lamp for distant cells (a few pixels tall): 5-sided post and head. */
function lampFarGeo(roadway: boolean): THREE.BufferGeometry {
  if (roadway) {
    const pole = new THREE.CylinderGeometry(0.09, 0.13, 8.5, 5, 1, true); pole.translate(0, 4.25, 0);
    const arm = new THREE.BoxGeometry(2.2, 0.08, 0.08); arm.rotateZ(0.25); arm.translate(1.0, 8.6, 0);
    return lampMerged(mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed()])!, lampHeadGeo(true));
  }
  const pole = new THREE.CylinderGeometry(0.07, 0.16, 4.0, 5, 1, true); pole.translate(0, 2.0, 0);
  const cap = new THREE.ConeGeometry(0.34, 0.22, 5); cap.translate(0, 4.62, 0);
  const head = new THREE.CylinderGeometry(0.27, 0.2, 0.52, 5); head.translate(0, 4.28, 0);
  return lampMerged(mergeGeometries([pole.toNonIndexed(), cap.toNonIndexed()])!, head);
}

function lampGeo(roadway: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (roadway) {
    const pole = new THREE.CylinderGeometry(0.09, 0.13, 8.5, 8); pole.translate(0, 4.25, 0); parts.push(pole);
    const arm = new THREE.CylinderGeometry(0.05, 0.06, 2.2, 6); arm.rotateZ(Math.PI / 2 - 0.25); arm.translate(1.0, 8.6, 0); parts.push(arm);
  } else {
    const base = new THREE.CylinderGeometry(0.16, 0.2, 0.7, 10); base.translate(0, 0.35, 0); parts.push(base);
    const pole = new THREE.CylinderGeometry(0.06, 0.09, 3.3, 10); pole.translate(0, 2.3, 0); parts.push(pole);
    const cap = new THREE.ConeGeometry(0.34, 0.22, 10); cap.translate(0, 4.62, 0); parts.push(cap);
    const cage = new THREE.CylinderGeometry(0.2, 0.16, 0.12, 10); cage.translate(0, 3.96, 0); parts.push(cage);
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
}
function lampHeadGeo(roadway: boolean): THREE.BufferGeometry {
  if (roadway) { const g = new THREE.BoxGeometry(0.7, 0.14, 0.3); g.translate(2.0, 8.82, 0); return g; }
  const g = new THREE.CylinderGeometry(0.27, 0.2, 0.52, 10); g.translate(0, 4.28, 0); return g;
}
function benchGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) { const s = new THREE.BoxGeometry(1.7, 0.035, 0.09); s.translate(0, 0.45, -0.17 + i * 0.115); parts.push(s); }
  for (let i = 0; i < 3; i++) { const s = new THREE.BoxGeometry(1.7, 0.09, 0.03); s.translate(0, 0.62 + i * 0.12, 0.26 + i * 0.02); parts.push(s); }
  for (const x of [-0.75, 0.75]) {
    const leg = new THREE.BoxGeometry(0.05, 0.45, 0.42); leg.translate(x, 0.225, 0); parts.push(leg);
    const back = new THREE.BoxGeometry(0.05, 0.5, 0.05); back.translate(x, 0.68, 0.27); parts.push(back);
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
}
function rackGeo(): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(0.42, 0.025, 6, 14, Math.PI); g.translate(0, 0.42, 0);
  const l1 = new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6); l1.translate(-0.42, 0.21, 0);
  const l2 = l1.clone(); l2.translate(0.84, 0, 0);
  return mergeGeometries([g.toNonIndexed(), l1.toNonIndexed(), l2.toNonIndexed()])!;
}

/** Street furniture at real positions (Cornell Campus Lighting / Landscape Features layers). */
export class Props {
  group = new THREE.Group();
  private cells: { x: number; z: number; obj: THREE.Object3D; vis: number }[] = [];
  private lampCell: LampCell[] = [];
  /** Per lamp (index into lampPos): its cell, slot in the cell's original order, and kind (0 path, 1 roadway). */
  private lampOf: { cell: LampCell; slot: number; road: number }[] = [];
  private lampNear: LampNear[] = [];
  private nearIds = new Set<number>();
  private lampAt = { x: 1e9, z: 1e9 };
  private pools: THREE.Object3D[] = [];
  /** Lamp post + head in one draw: metal post, emissive head (by the aHead attribute). */
  private lampMat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: "#ffd9a0", emissiveIntensity: 0, roughness: 0.55, metalness: 0.6 });
  private metal = new THREE.MeshStandardMaterial({ color: "#1f2326", roughness: 0.55, metalness: 0.6 });
  private wood = new THREE.MeshStandardMaterial({ color: "#6a4a32", roughness: 0.8 });
  private poolMat: THREE.MeshBasicMaterial;
  private glow: THREE.Points | null = null;
  private lights: THREE.PointLight[] = [];
  lampPos: Float32Array = new Float32Array(0);
  private night = 0;
  private lightT = 0;
  busStops: { x: number; z: number; name: string }[] = [];
  private solids: [number, number, number, string, boolean?][] = [];
  /** Lamp posts, benches, racks and bus-stop poles are solid. */
  /** Solid street furniture, shaped like what is drawn: benches and racks are boxes (their rotation as rendered). */
  addObstacles(o: { add(x: number, z: number, r: number, kind?: string, legacy?: boolean): void; addBox(x: number, z: number, hx: number, hz: number, rot: number, kind?: string): void }) {
    for (const [x, z, r, kind, legacy] of this.solids) o.add(x, z, r, kind, legacy);
    for (const b of this.benchList) {
      const th = -THREE.MathUtils.degToRad(b[2] ?? 0); // the instance's yaw; local +x (the seat's length) → (cos th, -sin th)
      o.addBox(b[0] + Math.sin(th) * 0.05, b[1] + Math.cos(th) * 0.05, 0.9, 0.29, -th, "bench");
    }
    for (const b of this.rackList) { const th = (b[0] * 7.13) % 3.14; o.addBox(b[0], b[1], 0.47, 0.06, -th, "rack"); }
  }
  private benchList: [number, number, number][] = [];
  /** Real bench positions [x, z, yaw°] (sitting: client/src/sit.ts). */
  get benches(): readonly [number, number, number][] { return this.benchList; }
  private rackList: [number, number][] = [];

  constructor(private terrain: Terrain, private quality: "high" | "low") {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d")!; const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,214,150,0.85)"); gr.addColorStop(0.35, "rgba(255,196,120,0.38)"); gr.addColorStop(1, "rgba(255,180,100,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    this.poolMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true });
    this.lampMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aHead;\nvarying float vHead;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHead = aHead;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vHead;")
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.4, vHead);")
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - vHead;")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vHead;");
    };
    this.lampMat.customProgramCacheKey = () => "gt-lamp-1";
    for (let i = 0; i < (quality === "high" ? 4 : 1); i++) {
      const l = new THREE.PointLight("#ffcf96", 0, 22, 1.6); l.visible = false; this.lights.push(l); this.group.add(l);
    }
  }

  async load(base = "/campus") {
    let f: PropsFile | null = null;
    f = await campusJSON<PropsFile>(`${base}/props.json`); // shared with buildings.ts (entrances): one download
    if (!f) return;
    this.busStops = f.busStops ?? [];
    for (const l of f.lamps ?? []) if (l[2] !== 2) this.solids.push([l[0], l[1], l[2] === 1 ? 0.16 : 0.2, "lamp"]);
    for (const b of f.benches ?? []) this.solids.push([b[0], b[1], 0.55, "bench", true]);
    for (const b of f.bikeRacks ?? []) this.solids.push([b[0], b[1], 0.35, "rack", true]);
    for (const b of this.busStops) this.solids.push([b.x, b.z, 0.12, "busstop"]);
    this.benchList = f.benches ?? []; this.rackList = f.bikeRacks ?? [];
    const T = this.terrain;
    const bucket = <P,>(items: P[], xy: (p: P) => [number, number]) => {
      const m = new Map<string, P[]>();
      for (const it of items) { const [x, z] = xy(it); const k = Math.floor(x / CELL) + "," + Math.floor(z / CELL); let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(it); }
      return m;
    };
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    const addCell = (key: string, obj: THREE.Object3D, vis = VIS) => {
      const [i, j] = key.split(",").map(Number);
      this.cells.push({ x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, obj, vis }); obj.visible = false; this.group.add(obj);
      // frustum-cull each cell by its instances' bounds (main and shadow pass)
      obj.traverse((o) => { const m = o as THREE.InstancedMesh; if (m.isInstancedMesh) { m.computeBoundingSphere(); m.frustumCulled = true; } });
    };

    // lamps
    const lamps = (f.lamps ?? []).filter((l) => l[2] !== 2);
    this.lampPos = new Float32Array(lamps.length * 3);
    lamps.forEach((l, i) => this.lampPos.set([l[0], T.heightAt(l[0], l[1]) + (l[2] === 1 ? 8.8 : 4.3), l[1]], i * 3));
    const lampIdx = new Map<[number, number, number], number>(); lamps.forEach((l, i) => lampIdx.set(l, i));
    this.lampOf = new Array(lamps.length);
    for (const road of [false, true]) {
      const gLamp = lampMerged(lampGeo(road), lampHeadGeo(road)), gFar = lampFarGeo(road);
      const poolG = new THREE.PlaneGeometry(1, 1); poolG.rotateX(-Math.PI / 2);
      for (const [key, arr] of bucket(lamps.filter((l) => (l[2] === 1) === road), (l) => [l[0], l[1]])) {
        const cell = new THREE.Group();
        const post = new THREE.InstancedMesh(gFar, this.lampMat, arr.length);
        const pool = new THREE.InstancedMesh(poolG, this.poolMat, arr.length);
        const lc: LampCell = { mesh: post, mats: new Float32Array(0), ids: new Int32Array(arr.length), nNear: 0 };
        arr.forEach((l, i) => {
          const y = T.heightAt(l[0], l[1]);
          Q.setFromAxisAngle(UP, ((l[0] * 12.9898 + l[1] * 78.233) % 6.283));
          M.compose(P.set(l[0], y, l[1]), Q, S); post.setMatrixAt(i, M);
          const r = road ? 26 : 15;
          M.compose(P.set(l[0], y + 0.06, l[1]), Q.identity(), new THREE.Vector3(r, 1, r)); pool.setMatrixAt(i, M);
          const id = lampIdx.get(l)!; lc.ids[i] = id; this.lampOf[id] = { cell: lc, slot: i, road: road ? 1 : 0 };
        });
        lc.mats = (post.instanceMatrix.array as Float32Array).slice();
        this.lampCell.push(lc);
        post.castShadow = true; pool.renderOrder = 2; pool.name = "pool"; pool.visible = false;
        this.pools.push(pool);
        cell.add(post, pool);
        addCell(key, cell, VIS);
      }
      // the full-detail set near the viewer; its shadow comes from a low-poly twin (same silhouette at shadow-map
      // resolution) drawn in the shadow pass only
      const cap = 640;
      const near = new THREE.InstancedMesh(gLamp, this.lampMat, cap);
      const shade = new THREE.InstancedMesh(gFar, this.lampMat, cap);
      shade.instanceMatrix = near.instanceMatrix; shade.layers.set(SHADOW_LAYER); shade.castShadow = true;
      near.count = shade.count = 0; near.castShadow = false; near.add(shade);
      near.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.lampNear.push({ mesh: near, cap });
      this.group.add(near);
    }
    // far glow points: the campus twinkles at night from any distance
    if (lamps.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(this.lampPos, 3));
      this.glow = new THREE.Points(g, new THREE.PointsMaterial({ color: "#ffd9a0", size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.glow.frustumCulled = false; this.group.add(this.glow);
    }
    // benches
    const bg = benchGeo();
    for (const [key, arr] of bucket(f.benches ?? [], (b) => [b[0], b[1]])) {
      const m = new THREE.InstancedMesh(bg, this.wood, arr.length);
      arr.forEach((b, i) => { Q.setFromAxisAngle(UP, -THREE.MathUtils.degToRad(b[2] ?? 0)); M.compose(P.set(b[0], T.heightAt(b[0], b[1]), b[1]), Q, S); m.setMatrixAt(i, M); });
      m.castShadow = true; addCell(key, m, SMALL_VIS);
    }
    // bike racks
    const rg = rackGeo();
    for (const [key, arr] of bucket(f.bikeRacks ?? [], (b) => [b[0], b[1]])) {
      const m = new THREE.InstancedMesh(rg, this.metal, arr.length);
      arr.forEach((b, i) => { Q.setFromAxisAngle(UP, (b[0] * 7.13) % 3.14); M.compose(P.set(b[0], T.heightAt(b[0], b[1]), b[1]), Q, S); m.setMatrixAt(i, M); });
      addCell(key, m, SMALL_VIS);
    }
    // bus stops: post + plain sign (no logos)
    if (this.busStops.length) {
      const post = new THREE.CylinderGeometry(0.04, 0.04, 2.6, 6); post.translate(0, 1.3, 0);
      const sign = new THREE.BoxGeometry(0.5, 0.6, 0.03); sign.translate(0, 2.35, 0.04);
      const signMat = new THREE.MeshStandardMaterial({ color: "#1c5fa8", roughness: 0.5 });
      for (const [key, arr] of bucket(this.busStops, (b) => [b.x, b.z])) {
        const cell = new THREE.Group();
        const a = new THREE.InstancedMesh(post, this.metal, arr.length), b2 = new THREE.InstancedMesh(sign, signMat, arr.length);
        arr.forEach((b, i) => { M.compose(P.set(b.x, T.heightAt(b.x, b.z), b.z), Q.identity(), S); a.setMatrixAt(i, M); b2.setMatrixAt(i, M); });
        cell.add(a, b2); addCell(key, cell, SMALL_VIS);
      }
    }
  }

  setLook(look: WorldLook) {
    this.night = look.night;
    this.lampMat.emissiveIntensity = look.night * 3.2;
    this.poolMat.opacity = look.night * 0.5;
    // fully transparent by day: skip their draws
    for (const p of this.pools) p.visible = look.night > 0.005;
    if (this.glow) { (this.glow.material as THREE.PointsMaterial).opacity = look.night * 0.9; this.glow.visible = look.night > 0.005; }
  }

  /** Move the lamps within LAMP_NEAR of (px, pz) into the full-detail set; the rest stay in their low-poly cells. */
  private pickNearLamps(px: number, pz: number) {
    this.lampAt.x = px; this.lampAt.z = pz;
    const want = new Set<number>(), R2 = LAMP_NEAR * LAMP_NEAR, P = this.lampPos;
    const count = [0, 0];
    for (let i = 0; i < P.length / 3; i++) {
      if ((P[i * 3] - px) ** 2 + (P[i * 3 + 2] - pz) ** 2 > R2) continue;
      const o = this.lampOf[i]; if (!o || count[o.road] >= this.lampNear[o.road].cap) continue;
      want.add(i); count[o.road]++;
    }
    const dirty = new Set<LampCell>();
    for (const i of this.nearIds) if (!want.has(i)) dirty.add(this.lampOf[i].cell);
    for (const i of want) if (!this.nearIds.has(i)) dirty.add(this.lampOf[i].cell);
    this.nearIds = want;
    // cells: write the lamps that stay low-poly first, draw only those
    for (const c of dirty) {
      const a = c.mesh.instanceMatrix.array as Float32Array; let n = 0;
      for (let s = 0; s < c.ids.length; s++) if (!want.has(c.ids[s])) { a.set(c.mats.subarray(s * 16, s * 16 + 16), n * 16); n++; }
      c.mesh.count = n; c.nNear = c.ids.length - n; c.mesh.instanceMatrix.needsUpdate = true;
    }
    // full-detail sets
    const k = [0, 0];
    for (const i of want) {
      const o = this.lampOf[i], N = this.lampNear[o.road].mesh;
      (N.instanceMatrix.array as Float32Array).set(o.cell.mats.subarray(o.slot * 16, o.slot * 16 + 16), k[o.road] * 16); k[o.road]++;
    }
    this.lampNear.forEach((N, r) => {
      const shade = N.mesh.children[0] as THREE.InstancedMesh;
      N.mesh.count = shade.count = k[r]; N.mesh.instanceMatrix.needsUpdate = true;
      N.mesh.visible = k[r] > 0;
      if (k[r]) { N.mesh.computeBoundingSphere(); shade.boundingSphere = N.mesh.boundingSphere; }
    });
  }

  update(px: number, py: number, pz: number, dt: number) {
    for (const c of this.cells) c.obj.visible = Math.abs(c.x - px) < c.vis && Math.abs(c.z - pz) < c.vis;
    if (Math.hypot(px - this.lampAt.x, pz - this.lampAt.z) > LAMP_STEP) this.pickNearLamps(px, pz);
    // A few real lights on the nearest lamps so walls, trees and avatars catch the glow.
    if ((this.lightT -= dt) > 0) return;
    this.lightT = 0.5;
    if (this.night < 0.2) { for (const l of this.lights) l.visible = false; return; }
    const best: { d: number; i: number }[] = [];
    for (let i = 0; i < this.lampPos.length / 3; i++) {
      const d = (this.lampPos[i * 3] - px) ** 2 + (this.lampPos[i * 3 + 2] - pz) ** 2;
      if (d > 60 * 60) continue;
      best.push({ d, i }); 
    }
    best.sort((a, b) => a.d - b.d);
    this.lights.forEach((l, k) => {
      const b = best[k];
      if (!b) { l.visible = false; return; }
      l.visible = true; l.intensity = 38 * this.night;
      l.position.set(this.lampPos[b.i * 3], this.lampPos[b.i * 3 + 1] - 0.2, this.lampPos[b.i * 3 + 2]);
    });
    void py;
  }
}

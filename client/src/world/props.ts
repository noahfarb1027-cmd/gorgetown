import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Terrain } from "./terrain";
import type { WorldLook } from "./types";

interface PropsFile {
  lamps?: [number, number, number][];
  benches?: [number, number, number][];
  busStops?: { x: number; z: number; name: string }[];
  bikeRacks?: [number, number][];
}

const CELL = 220, VIS = 520;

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
  private cells: { x: number; z: number; obj: THREE.Object3D }[] = [];
  private headMat = new THREE.MeshStandardMaterial({ color: "#e9e4d6", emissive: "#ffd9a0", emissiveIntensity: 0, roughness: 0.4 });
  private metal = new THREE.MeshStandardMaterial({ color: "#1f2326", roughness: 0.55, metalness: 0.6 });
  private wood = new THREE.MeshStandardMaterial({ color: "#6a4a32", roughness: 0.8 });
  private poolMat: THREE.MeshBasicMaterial;
  private glow: THREE.Points | null = null;
  private lights: THREE.PointLight[] = [];
  private lampPos: Float32Array = new Float32Array(0);
  private night = 0;
  private lightT = 0;
  busStops: { x: number; z: number; name: string }[] = [];
  private solids: [number, number, number][] = [];
  /** Lamp posts, benches, racks and bus-stop poles are solid. */
  addObstacles(o: { add(x: number, z: number, r: number): void }) { for (const [x, z, r] of this.solids) o.add(x, z, r); }

  constructor(private terrain: Terrain, private quality: "high" | "low") {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d")!; const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,214,150,0.85)"); gr.addColorStop(0.35, "rgba(255,196,120,0.38)"); gr.addColorStop(1, "rgba(255,180,100,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    this.poolMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true });
    for (let i = 0; i < (quality === "high" ? 4 : 2); i++) {
      const l = new THREE.PointLight("#ffcf96", 0, 22, 1.6); l.visible = false; this.lights.push(l); this.group.add(l);
    }
  }

  async load(base = "/campus") {
    let f: PropsFile | null = null;
    try { const r = await fetch(`${base}/props.json`); if (r.ok) f = await r.json(); } catch { /* none yet */ }
    if (!f) return;
    this.busStops = f.busStops ?? [];
    for (const l of f.lamps ?? []) if (l[2] !== 2) this.solids.push([l[0], l[1], 0.2]);
    for (const b of f.benches ?? []) this.solids.push([b[0], b[1], 0.55]);
    for (const b of f.bikeRacks ?? []) this.solids.push([b[0], b[1], 0.35]);
    for (const b of this.busStops) this.solids.push([b.x, b.z, 0.12]);
    const T = this.terrain;
    const bucket = <P,>(items: P[], xy: (p: P) => [number, number]) => {
      const m = new Map<string, P[]>();
      for (const it of items) { const [x, z] = xy(it); const k = Math.floor(x / CELL) + "," + Math.floor(z / CELL); let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(it); }
      return m;
    };
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    const addCell = (key: string, obj: THREE.Object3D) => { const [i, j] = key.split(",").map(Number); this.cells.push({ x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, obj }); obj.visible = false; this.group.add(obj); };

    // lamps
    const lamps = (f.lamps ?? []).filter((l) => l[2] !== 2);
    this.lampPos = new Float32Array(lamps.length * 3);
    lamps.forEach((l, i) => this.lampPos.set([l[0], T.heightAt(l[0], l[1]) + (l[2] === 1 ? 8.8 : 4.3), l[1]], i * 3));
    for (const road of [false, true]) {
      const gPost = lampGeo(road), gHead = lampHeadGeo(road);
      const poolG = new THREE.PlaneGeometry(1, 1); poolG.rotateX(-Math.PI / 2);
      for (const [key, arr] of bucket(lamps.filter((l) => (l[2] === 1) === road), (l) => [l[0], l[1]])) {
        const cell = new THREE.Group();
        const post = new THREE.InstancedMesh(gPost, this.metal, arr.length), head = new THREE.InstancedMesh(gHead, this.headMat, arr.length);
        const pool = new THREE.InstancedMesh(poolG, this.poolMat, arr.length);
        arr.forEach((l, i) => {
          const y = T.heightAt(l[0], l[1]);
          Q.setFromAxisAngle(UP, ((l[0] * 12.9898 + l[1] * 78.233) % 6.283));
          M.compose(P.set(l[0], y, l[1]), Q, S); post.setMatrixAt(i, M); head.setMatrixAt(i, M);
          const r = road ? 26 : 15;
          M.compose(P.set(l[0], y + 0.06, l[1]), Q.identity(), new THREE.Vector3(r, 1, r)); pool.setMatrixAt(i, M);
        });
        post.castShadow = true; pool.renderOrder = 2; pool.name = "pool";
        for (const m of [post, head, pool]) { m.frustumCulled = false; cell.add(m); }
        addCell(key, cell);
      }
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
      m.castShadow = true; m.frustumCulled = false; addCell(key, m);
    }
    // bike racks
    const rg = rackGeo();
    for (const [key, arr] of bucket(f.bikeRacks ?? [], (b) => [b[0], b[1]])) {
      const m = new THREE.InstancedMesh(rg, this.metal, arr.length);
      arr.forEach((b, i) => { Q.setFromAxisAngle(UP, (b[0] * 7.13) % 3.14); M.compose(P.set(b[0], T.heightAt(b[0], b[1]), b[1]), Q, S); m.setMatrixAt(i, M); });
      m.frustumCulled = false; addCell(key, m);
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
        a.frustumCulled = b2.frustumCulled = false; cell.add(a, b2); addCell(key, cell);
      }
    }
  }

  setLook(look: WorldLook) {
    this.night = look.night;
    this.headMat.emissiveIntensity = look.night * 3.2;
    this.poolMat.opacity = look.night * 0.5;
    if (this.glow) (this.glow.material as THREE.PointsMaterial).opacity = look.night * 0.9;
  }

  update(px: number, py: number, pz: number, dt: number) {
    for (const c of this.cells) c.obj.visible = Math.abs(c.x - px) < VIS && Math.abs(c.z - pz) < VIS;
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

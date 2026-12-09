import * as THREE from "three";
import type { Terrain } from "./terrain";
import { campusJSON } from "./prefetch";

const UP = new THREE.Vector3(0, 1, 0);

export interface IdItem { id: string; x: number; z: number; hidden?: boolean }
export interface Plaque { id: string; fac: string; x: number; z: number; title: string; built?: number; architect?: string; text: string }
interface File { ids: IdItem[]; plaques: Plaque[]; rewards: { id: number; plaque: number; idSet: [number, number]; plaqueSet: [number, number] } }

export type CollectEvent =
  | { kind: "id"; item: IdItem; found: number; total: number; reward: number; setBonus?: number }
  | { kind: "plaque"; item: Plaque; read: number; total: number; reward: number; setBonus?: number };

const KEY = "gt_collect_v1";

/** Lost student IDs + historical plaques (spec: docs/SPECS.md §1). Signed in + online, the game server pays (extras.ts claim()); progress here is the local view. */
export class Collectibles {
  group = new THREE.Group();
  data: File | null = null;
  found = new Set<string>();
  private idMesh: THREE.InstancedMesh | null = null;
  private idIndex: IdItem[] = [];
  private t = 0;
  private M = new THREE.Matrix4(); private Q = new THREE.Quaternion(); private S = new THREE.Vector3(1, 1, 1); private P = new THREE.Vector3();

  constructor(private terrain: Terrain) {
    try { for (const k of JSON.parse(localStorage.getItem(KEY) ?? "[]")) this.found.add(k); } catch { /* fresh */ }
  }

  /** Re-read the found list (the campus loads before the landing card picks a mode, and progress is per mode — mode.ts). */
  reload() {
    this.found.clear();
    try { for (const k of JSON.parse(localStorage.getItem(KEY) ?? "[]")) this.found.add(k); } catch { /* fresh */ }
    if (!this.data || !this.idMesh) return;
    this.idIndex = this.data.ids.filter((i) => !this.found.has(i.id));
    this.idMesh.count = this.idIndex.length;
    this.layoutIds();
  }

  async load(base = "/campus") {
    const f = await campusJSON<File>(`${base}/collectibles.json`); if (!f) return; this.data = f;
    const d = this.data!;
    // ID cards: a credit-card sized white card with a carnelian stripe, floating and spinning
    const c = document.createElement("canvas"); c.width = 256; c.height = 160;
    const g = c.getContext("2d")!;
    g.fillStyle = "#f6f2ea"; g.fillRect(0, 0, 256, 160); g.fillStyle = "#b31b1b"; g.fillRect(0, 0, 256, 34);
    g.fillStyle = "#c9c2b4"; g.fillRect(16, 54, 64, 80); g.fillStyle = "#3a3630"; for (let i = 0; i < 4; i++) g.fillRect(96, 60 + i * 20, 130 - i * 22, 9);
    g.fillStyle = "#fff"; g.font = "700 20px sans-serif"; g.fillText("STUDENT ID", 14, 24);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.BoxGeometry(0.54, 0.34, 0.02);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.25 });
    this.idIndex = d.ids.filter((i) => !this.found.has(i.id));
    this.idMesh = new THREE.InstancedMesh(geo, mat, Math.max(1, d.ids.length)); // room for every ID (reload() may show more)
    this.idMesh.count = this.idIndex.length; this.idMesh.castShadow = true; this.idMesh.frustumCulled = false;
    this.group.add(this.idMesh);
    // plaques: bronze plate on a short dark post, angled for reading
    const bronze = new THREE.MeshStandardMaterial({ color: "#6b5436", metalness: 0.7, roughness: 0.38 });
    const post = new THREE.MeshStandardMaterial({ color: "#2b2b2b", roughness: 0.6 });
    // all plaques share two instanced draws (pole, plate), frustum-culled by their instances' bounds
    const poleG = new THREE.CylinderGeometry(0.04, 0.04, 0.9, 8).translate(0, 0.45, 0);
    const plateG = new THREE.BoxGeometry(0.62, 0.42, 0.04).rotateX(-0.55).translate(0, 1.0, 0);
    const poles = new THREE.InstancedMesh(poleG, post, Math.max(1, d.plaques.length)), plates = new THREE.InstancedMesh(plateG, bronze, Math.max(1, d.plaques.length));
    poles.count = plates.count = d.plaques.length;
    d.plaques.forEach((p, i) => { this.M.makeTranslation(p.x, this.terrain.heightAt(p.x, p.z), p.z); poles.setMatrixAt(i, this.M); plates.setMatrixAt(i, this.M); });
    for (const m of [poles, plates]) { m.castShadow = true; m.computeBoundingSphere(); this.group.add(m); }
    this.layoutIds();
  }

  private groundY = new WeakMap<object, number>();
  private layoutIds() {
    if (!this.idMesh) return;
    // every frame: no allocation, ground height looked up once per ID
    this.idIndex.forEach((it, i) => {
      this.Q.setFromAxisAngle(UP, this.t * 0.6 + i); // DECLUTTER: a slow turn (was 1.6 rad/s with a bob)
      let gy = this.groundY.get(it);
      if (gy === undefined) { gy = this.terrain.heightAt(it.x, it.z); this.groundY.set(it, gy); }
      this.P.set(it.x, gy + 0.75, it.z);
      this.M.compose(this.P, this.Q, this.S); this.idMesh!.setMatrixAt(i, this.M);
    });
    this.idMesh.instanceMatrix.needsUpdate = true;
  }

  plaqueNear(x: number, z: number, r = 5): Plaque | null {
    for (const p of this.data?.plaques ?? []) if (Math.hypot(p.x - x, p.z - z) < r) return p;
    return null;
  }

  /** Mark a plaque read (when the player opens it). */
  read(p: Plaque): CollectEvent | null {
    if (this.found.has(p.id) || !this.data) return null;
    this.found.add(p.id); this.save();
    const read = this.data.plaques.filter((q) => this.found.has(q.id)).length, [need, bonus] = this.data.rewards.plaqueSet;
    return { kind: "plaque", item: p, read, total: this.data.plaques.length, reward: this.data.rewards.plaque, setBonus: read === need ? bonus : undefined };
  }

  update(dt: number, px: number, pz: number): CollectEvent | null {
    this.t += dt;
    if (!this.idMesh || !this.data) return null;
    // only animate when near something (cheap): everything is static far away
    this.layoutIds();
    for (let i = 0; i < this.idIndex.length; i++) {
      const it = this.idIndex[i];
      if (Math.abs(it.x - px) < 1.5 && Math.abs(it.z - pz) < 1.5 && Math.hypot(it.x - px, it.z - pz) < 1.5) {
        this.found.add(it.id); this.save();
        this.idIndex.splice(i, 1); this.idMesh.count = this.idIndex.length; this.layoutIds();
        const found = this.data.ids.filter((q) => this.found.has(q.id)).length, [need, bonus] = this.data.rewards.idSet;
        return { kind: "id", item: it, found, total: this.data.ids.length, reward: this.data.rewards.id, setBonus: found === need ? bonus : undefined };
      }
    }
    return null;
  }

  /** Put an item back (the server refused a signed-in claim, e.g. "walk around a bit first"): it can be found again. */
  unfind(id: string) {
    if (!this.found.delete(id)) return;
    this.save();
    const it = this.data?.ids.find((q) => q.id === id);
    if (it && this.idMesh && !this.idIndex.includes(it)) { this.idIndex.push(it); this.idMesh.count = this.idIndex.length; this.layoutIds(); }
  }

  /** Signed in: the account's `collected` rows are the truth — found = exactly these (local-only finds go back into
   *  the world to be picked up and paid again; finds from another device disappear here too). */
  setFound(ids: Iterable<string>) {
    this.found = new Set(ids); this.save();
    if (!this.data || !this.idMesh) return;
    this.idIndex = this.data.ids.filter((i) => !this.found.has(i.id));
    this.idMesh.count = this.idIndex.length;
    this.layoutIds();
  }

  counts() {
    const d = this.data; if (!d) return { ids: 0, idsTotal: 0, plaques: 0, plaquesTotal: 0 };
    return { ids: d.ids.filter((q) => this.found.has(q.id)).length, idsTotal: d.ids.length, plaques: d.plaques.filter((q) => this.found.has(q.id)).length, plaquesTotal: d.plaques.length };
  }

  private save() { try { localStorage.setItem(KEY, JSON.stringify([...this.found])); } catch { /* private mode */ } }
}

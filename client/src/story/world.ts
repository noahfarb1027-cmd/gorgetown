/**
 * Story things in the 3D world (docs/STORY.md §9): the objective beacon (a soft light column + ground ring) and the
 * story NPCs (Avatar instances with name tags, facing the player when close). Outdoors only.
 */
import * as THREE from "three";
import { Avatar } from "../avatar";
import { DEFAULT_LOOK } from "../../../shared/config";
import { cast } from "./cast";
import { decorMesh } from "../dorm/decor_mesh";
import { DECOR_BY_ID } from "../../../shared/decor";

export interface StoryWorldHost { scene: THREE.Scene; floorAt(x: number, z: number): number; player(): THREE.Vector3 }

export class StoryWorld {
  private beam: THREE.Group;
  private beamMat: THREE.MeshBasicMaterial;
  private ringMat: THREE.MeshBasicMaterial;
  private npcs = new Map<string, { av: { root: THREE.Object3D; anim: number; tick(dt: number, a: number): void }; x: number; z: number; ry: number }>();
  /** Renderer captured from the probe below (yearbook photos render the world offscreen with it). */
  renderer: THREE.WebGLRenderer | null = null;
  /** Last camera used to render the scene (captured by the beacon's onBeforeRender), for the HUD arrow. */
  camera: THREE.Camera | null = null;
  private t = 0;

  constructor(private h: StoryWorldHost) {
    this.beam = new THREE.Group(); this.beam.visible = false; this.beam.name = "story-beacon";
    const geo = new THREE.CylinderGeometry(1.1, 1.6, 90, 20, 1, true); geo.translate(0, 45, 0);
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const col = new THREE.Mesh(geo, this.beamMat); col.frustumCulled = false; col.renderOrder = 5;
    col.onBeforeRender = (_r, _s, cam) => { this.camera = cam; };
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffd38a, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.7, 40), this.ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.15;
    const dia = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), new THREE.MeshBasicMaterial({ color: 0xffd38a }));
    dia.position.y = 7; dia.name = "dia";
    this.beam.add(col, ring, dia);
    h.scene.add(this.beam);
    // an always-drawn, invisible probe: hands us the renderer (and the camera) every frame
    const probe = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
    probe.frustumCulled = false; probe.name = "story-probe";
    probe.onBeforeRender = (r, _s, cam) => { this.renderer = r; if (!this.camera) this.camera = cam; };
    h.scene.add(probe);
  }

  /** Point the beacon at x/z (null hides it). `r` scales the ground ring to the target radius. */
  setBeacon(p: { x: number; z: number; r?: number } | null) {
    if (!p) { this.beam.visible = false; return; }
    this.beam.visible = true;
    this.beam.position.set(p.x, this.h.floorAt(p.x, p.z), p.z);
    const s = THREE.MathUtils.clamp((p.r ?? 4) / 2.6, 0.8, 6); this.beam.children[1].scale.setScalar(s);
  }

  /** Show exactly these NPCs at these spots. */
  setNpcs(list: { id: string; x: number; z: number }[]) {
    const want = new Set(list.map((n) => n.id));
    for (const [id, n] of this.npcs) if (!want.has(id)) { this.h.scene.remove(n.av.root); this.npcs.delete(id); }
    for (const n of list) {
      let e = this.npcs.get(n.id);
      if (!e) {
        const c = cast(n.id);
        const av = n.id === "goose" ? StoryWorld.goose() : new Avatar({ ...DEFAULT_LOOK, ...(c.look ?? {}) }, `${c.name} · ${c.role}`);
        av.root.name = "story-npc:" + n.id;
        this.h.scene.add(av.root);
        e = { av, x: n.x, z: n.z, ry: 0 }; this.npcs.set(n.id, e);
      }
      e.x = n.x; e.z = n.z;
      e.av.root.position.set(n.x, this.h.floorAt(n.x, n.z), n.z);
    }
  }
  /** The lost goose (encounters.ts): the goose-plush decor model, goose-sized, with a little idle bob. */
  private static goose() {
    const root = new THREE.Group(); root.name = "goose";
    const d = DECOR_BY_ID.get("goose_plush");
    const g = d ? decorMesh(d, 3) : new THREE.Mesh(new THREE.SphereGeometry(0.3), new THREE.MeshStandardMaterial({ color: 0x8a7a66 }));
    g.scale.setScalar(2.1); root.add(g);
    let t = 0;
    return { root, anim: 0, tick(dt: number) { t += dt; g.position.y = Math.abs(Math.sin(t * 2.2)) * 0.05; g.rotation.z = Math.sin(t * 1.3) * 0.05; } };
  }
  npcAt(id: string) { const n = this.npcs.get(id); return n ? { x: n.x, z: n.z } : null; }
  ids() { return [...this.npcs.keys()]; }

  setVisible(v: boolean) { this.beam.visible &&= v; for (const n of this.npcs.values()) n.av.root.visible = v; }

  update(dt: number) {
    this.t += dt;
    const dia = this.beam.getObjectByName("dia"); if (dia) { dia.rotation.y += dt * 1.6; dia.position.y = 7 + Math.sin(this.t * 2) * 0.5; }
    this.beamMat.opacity = 0.16 + Math.sin(this.t * 2.2) * 0.05; this.ringMat.opacity = 0.6 + Math.sin(this.t * 3) * 0.2;
    const P = this.h.player();
    for (const n of this.npcs.values()) {
      const d = Math.hypot(P.x - n.x, P.z - n.z);
      // the avatar faces -z at ry 0 (player.ts / dorm.ts convention): turn toward the player when near
      if (d < 14) n.ry = Math.atan2(-(P.x - n.x), -(P.z - n.z));
      const da = n.ry - n.av.root.rotation.y;
      n.av.root.rotation.y += Math.atan2(Math.sin(da), Math.cos(da)) * Math.min(1, dt * 6);
      n.av.anim = 0; n.av.tick(dt, 0);
    }
  }
  dispose() { this.h.scene.remove(this.beam); for (const n of this.npcs.values()) this.h.scene.remove(n.av.root); this.npcs.clear(); }
}

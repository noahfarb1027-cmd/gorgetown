/**
 * Walking through doors: the fade that covers the cut between the campus and an interior, the interior camera
 * (confined to the room: ray casts against the room's own geometry, every frame), and a sky/campus backdrop behind
 * the room shell so no opening (windows, belfry arches, a seam) ever shows the black void.
 * Host-side only: interiors (client/src/interiors) are untouched.
 */
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";

// ───────────────────────── fade ─────────────────────────
/** Full-screen dark veil above the canvas, below the HUD. CSS opacity transitions run on the compositor, so the
 *  fade keeps moving even while an interior bake holds the main thread. */
export class Fade {
  private el: HTMLDivElement;
  private label: HTMLDivElement;
  constructor() {
    this.el = document.createElement("div");
    this.el.className = "gt-fade";
    this.label = document.createElement("div");
    this.label.className = "gt-fade-label";
    this.el.appendChild(this.label);
    document.body.appendChild(this.el);
  }
  /** Fade to dark (1) or clear (0) over `ms`; resolves when done. */
  to(v: 0 | 1, ms: number, text = ""): Promise<void> {
    this.label.textContent = text;
    this.el.style.transitionDuration = `${ms}ms`;
    this.el.style.transitionTimingFunction = v ? "cubic-bezier(.4,0,1,1)" : "cubic-bezier(0,0,.2,1)";
    // force style flush so a 0→1 right after 1→0 still animates
    void this.el.offsetWidth;
    this.el.classList.toggle("on", !!v);
    return new Promise((r) => setTimeout(r, ms + 16));
  }
}

// ───────────────────────── interior camera ─────────────────────────
const _ray = new THREE.Ray(), _inv = new THREE.Matrix4(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _end = new THREE.Vector3();
interface Hull { bvh: MeshBVH; geo: THREE.BufferGeometry; mesh: THREE.Mesh; identity: boolean }

/** Keeps the third-person camera inside an interior: walls, ceiling, floor and the walkable footprint. */
export class RoomCamera {
  private hulls: Hull[] = [];
  /** Floor-to-ceiling height over the spawn point (m); 12 when nothing is above. */
  height = 12;
  /** Suggested zoom range for this room. */
  min = 1.5; max = 4;
  buildMs = 0;

  constructor(scene: THREE.Scene, private space: { floorAt(x: number, z: number, y: number): number; has?(x: number, z: number): boolean }, spawn: THREE.Vector3) {
    const t0 = performance.now();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
      if (m.name.startsWith("decal:") || !m.geometry?.attributes?.position) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.every((q) => q.transparent || q.blending !== THREE.NormalBlending || q.depthWrite === false || !q.visible)) return;
      // interiors build the hull ahead, one mesh per task, while the door fade is down (kit/room.ts finishSteps)
      const pre = m.userData.hull as { bvh: MeshBVH; geo: THREE.BufferGeometry } | undefined;
      if (pre) { this.hulls.push({ bvh: pre.bvh, geo: pre.geo, mesh: m, identity: m.matrixWorld.equals(new THREE.Matrix4()) }); return; }
      const src = m.geometry, g = new THREE.BufferGeometry();
      g.setAttribute("position", src.attributes.position);
      if (src.index) g.setIndex(src.index.clone());
      try {
        const bvh = new MeshBVH(g);
        this.hulls.push({ bvh, geo: g, mesh: m, identity: m.matrixWorld.equals(new THREE.Matrix4()) });
      } catch { g.dispose(); }
    });
    this.buildMs = performance.now() - t0;
    const head = new THREE.Vector3(spawn.x, spawn.y + 1.35, spawn.z);
    const up = this.cast(head, new THREE.Vector3(0, 1, 0), 30);
    this.height = up < 30 ? up + 1.35 : 12;
    // zoom range by room height: a 2.7 m dorm room ≈ 2.4 m, a 6 m+ hall gets the full 4 m
    this.max = THREE.MathUtils.clamp(1.1 + this.height * 0.48, 2.2, 4);
    // lens by room height: a 2.4 m dorm room 72° (the camera can only get ≈ 1.2–1.8 m back, so a wider view keeps the
    // avatar near half the screen height instead of filling it), easing to 62° in 4.9 m+ halls (outdoors: 58°)
    this.fov = THREE.MathUtils.clamp(72 - (this.height - 2.4) * 4, 62, 72);
  }
  /** Vertical field of view for this room (degrees). */
  fov = 70;

  /** Distance along `dir` (unit) from `o` to the first room surface, or `far` if none. */
  cast(o: THREE.Vector3, dir: THREE.Vector3, far: number): number {
    let best = far;
    for (const h of this.hulls) {
      _ray.origin.copy(o); _ray.direction.copy(dir);
      if (!h.identity) { _inv.copy(h.mesh.matrixWorld).invert(); _ray.applyMatrix4(_inv); }
      const hit = h.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, h.identity ? best : Infinity);
      if (!hit) continue;
      const dd = h.identity ? hit.distance : _v.copy(hit.point).applyMatrix4(h.mesh.matrixWorld).distanceTo(o);
      if (dd < best) best = dd;
    }
    return best;
  }

  /** Pull `cam` in so it stays inside the room as seen from `head`. Mutates cam. */
  clip = (head: THREE.Vector3, cam: THREE.Vector3) => {
    _d.subVectors(cam, head);
    const len = _d.length();
    if (len < 1e-4) return;
    _d.divideScalar(len);
    // the camera is a small box, not a point: fan rays to the corners of its near-plane footprint
    _r.set(-_d.z, 0, _d.x).normalize(); _u.crossVectors(_r, _d).normalize();
    let t = this.cast(head, _d, len + 0.3);
    const R = 0.2;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      _end.copy(cam).addScaledVector(_r, a * R).addScaledVector(_u, b * R).sub(head);
      const l = _end.length(); _end.divideScalar(l);
      const hit = this.cast(head, _end, l + 0.3);
      if (hit < l + 0.3) t = Math.min(t, hit * (len / l));
    }
    let dist = Math.min(len, t - 0.3);
    // ceiling (and anything low overhead) above the camera's spot
    cam.copy(head).addScaledVector(_d, Math.max(0.05, dist));
    const upHit = this.cast(_v.copy(cam).setY(head.y), _u.set(0, 1, 0), 40);
    if (upHit < 40) { const ceil = head.y + upHit - 0.28; if (cam.y > ceil) cam.y = Math.max(head.y - 0.2, ceil); }
    // floor
    const fl = this.space.floorAt(cam.x, cam.z, head.y) + 0.3;
    if (cam.y < fl) cam.y = fl;
    // never out over the void: walk back toward the head until the camera is over a walkable patch
    if (this.space.has && !this.space.has(cam.x, cam.z)) {
      let lo = 0, hi = Math.max(0.05, dist);
      for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; _v.copy(head).addScaledVector(_d, mid); if (this.space.has(_v.x, _v.z)) lo = mid; else hi = mid; }
      dist = lo; const y = cam.y; cam.copy(head).addScaledVector(_d, Math.max(0.05, dist)); cam.y = Math.min(y, cam.y + 0.5);
    }
  };

  dispose() { for (const h of this.hulls) h.geo.dispose(); this.hulls = []; }
}

// ───────────────────────── backdrop ─────────────────────────
/** A sky dome + distant hills / campus skyline around the room, seen only through openings in the shell. */
export class RoomBackdrop {
  mesh: THREE.Mesh;
  private mat: THREE.MeshBasicMaterial;
  private tex: THREE.CanvasTexture;
  constructor(scene: THREE.Scene) {
    const box = new THREE.Box3();
    scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.name.startsWith("decal:") && m.geometry) { m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld); box.union(b); } });
    const c = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
    const rad = box.isEmpty() ? 80 : Math.min(1500, Math.max(80, box.getSize(new THREE.Vector3()).length() * 0.9));
    this.tex = skyline();
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, side: THREE.BackSide, fog: false, depthWrite: false });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(rad, 48, 24), this.mat);
    this.mesh.name = "decal:backdrop"; this.mesh.renderOrder = -10; this.mesh.frustumCulled = false;
    this.mesh.position.set(c.x, (box.isEmpty() ? 0 : box.min.y) + rad * 0.04, c.z);
    scene.add(this.mesh);
  }
  update(night: number) {
    const n = THREE.MathUtils.clamp(night, 0, 1);
    this.mat.color.setRGB(1 - n * 0.78, 1 - n * 0.74, 1 - n * 0.58);
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); this.tex.dispose(); }
}

let skyCanvas: HTMLCanvasElement | null = null;
/** Equirect strip: sky gradient, far hills across the lake, a low campus skyline with a clock tower. */
function skyline(): THREE.CanvasTexture {
  if (!skyCanvas) {
    const W = 1024, H = 512, c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d")!, hz = H * 0.5;
    const sky = g.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, "#5f8fc4"); sky.addColorStop(0.7, "#a9c6e0"); sky.addColorStop(1, "#e6e2d4");
    g.fillStyle = sky; g.fillRect(0, 0, W, hz);
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // far hills (West Hill across Cayuga), then a nearer ridge
    for (const [col, base, amp] of [["#9fb0b4", hz - 22, 16], ["#7d9682", hz - 8, 12]] as const) {
      g.fillStyle = col; g.beginPath(); g.moveTo(0, hz + 2);
      for (let x = 0; x <= W; x += 8) g.lineTo(x, base - Math.sin(x * 0.012 + amp) * amp * 0.6 - Math.sin(x * 0.031) * amp * 0.3);
      g.lineTo(W, hz + 2); g.fill();
    }
    // campus skyline: blocks, gables, trees; the clock tower twice around the dome
    for (let x = 0; x < W;) {
      const w = 10 + rnd() * 26, h = 6 + rnd() * 18;
      if (rnd() < 0.35) { g.fillStyle = "#4f6a4c"; g.beginPath(); g.ellipse(x + w / 2, hz - h * 0.6, w * 0.6, h * 0.7, 0, 0, Math.PI * 2); g.fill(); }
      else { g.fillStyle = rnd() < 0.5 ? "#8a7f70" : "#7a6c5f"; g.fillRect(x, hz - h, w, h); if (rnd() < 0.4) { g.beginPath(); g.moveTo(x, hz - h); g.lineTo(x + w / 2, hz - h - 6); g.lineTo(x + w, hz - h); g.fill(); } }
      x += w * (0.7 + rnd() * 0.5);
    }
    for (const tx of [W * 0.31, W * 0.81]) { g.fillStyle = "#7a6d60"; g.fillRect(tx, hz - 52, 9, 52); g.beginPath(); g.moveTo(tx - 1, hz - 52); g.lineTo(tx + 4.5, hz - 66); g.lineTo(tx + 10, hz - 52); g.fill(); }
    // ground below the horizon
    const gr = g.createLinearGradient(0, hz, 0, H); gr.addColorStop(0, "#5d7354"); gr.addColorStop(1, "#2f3a2b");
    g.fillStyle = gr; g.fillRect(0, hz, W, H - hz);
    skyCanvas = c;
  }
  const t = new THREE.CanvasTexture(skyCanvas); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

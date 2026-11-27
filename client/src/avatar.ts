import * as THREE from "three";
import { DEFAULT_LOOK, type Look } from "../../shared/config";
import { buildAccessories } from "./avatar_items";
import { cosmetic } from "../../shared/cosmetics";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const toon = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
/** All plain-coloured parts of one rigid limb share this material (colour per vertex): one draw per limb. */
const toonVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });

/** Merge a group's plain toon-material children (colour → vertex colour, local transform baked) into one mesh. */
function bakeGroup(g: THREE.Object3D) {
  const parts: THREE.BufferGeometry[] = [], drop: THREE.Mesh[] = [];
  for (const o of g.children) {
    const m = o as THREE.Mesh, mat = m.material as THREE.MeshStandardMaterial;
    if (!m.isMesh || Array.isArray(mat) || !mat.isMeshStandardMaterial || mat.vertexColors || mat.transparent || mat.map) continue;
    o.updateMatrix();
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", src.attributes.position); geo.setAttribute("normal", src.attributes.normal);
    geo.applyMatrix4(o.matrix);
    const n = geo.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([mat.color.r, mat.color.g, mat.color.b], i * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(geo); drop.push(m);
  }
  if (parts.length < 2) return;
  const merged = mergeGeometries(parts);
  if (!merged) return;
  for (const m of drop) { g.remove(m); m.geometry.dispose(); }
  g.add(new THREE.Mesh(merged, toonVC));
}

export function roundedBox(w: number, h: number, d: number, r = 0.08) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 3, curveSegments: 4 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}

function nameSprite(text: string, guest: boolean) {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const font = "700 44px Inter, system-ui, sans-serif";
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 48;
  c.width = w; c.height = 72;
  g.font = font;
  g.fillStyle = guest ? "rgba(40,40,48,0.72)" : "rgba(179,27,27,0.88)";
  g.beginPath(); g.roundRect(0, 4, w, 64, 32); g.fill();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, w / 2, 38);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set((w / 72) * 0.32, 0.32, 1);
  s.renderOrder = 10;
  return s;
}

export class Avatar {
  root = new THREE.Group();
  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private head = new THREE.Group();
  private tag: THREE.Sprite | null = null;
  private phase = 0;
  private bubble: THREE.Sprite | null = null;
  private bubbleT = 0;
  anim = 0;
  emote = "";

  /** Model scale: the chunky build is ~2.3 m tall at 1.0; 0.76 makes a ~1.75 m person. */
  static SCALE = 0.76;

  constructor(public look: Look = DEFAULT_LOOK, name?: string, guest = false) {
    this.body.scale.setScalar(Avatar.SCALE);
    this.build();
    if (name) this.setName(name, guest);
  }

  setName(name: string, guest = false) {
    if (this.tag) this.root.remove(this.tag);
    this.tag = nameSprite(name, guest);
    this.tag.position.y = 2.35 * Avatar.SCALE + 0.12;
    this.root.add(this.tag);
  }

  say(text: string) {
    if (this.bubble) this.root.remove(this.bubble);
    this.bubble = nameSprite(text, true);
    this.bubble.position.y = 2.8 * Avatar.SCALE + 0.12;
    this.root.add(this.bubble);
    this.bubbleT = 3;
  }

  private acc: THREE.Mesh | null = null;

  setLook(look: Look) {
    this.look = look;
    this.acc?.geometry.dispose(); this.acc = null;
    for (const g of [this.body, this.legL, this.legR, this.armL, this.armR, this.head]) g.clear();
    this.root.remove(this.body);
    this.build();
  }

  private build() {
    const L = this.look;
    const hoodie = toon(L.hoodie), pants = toon(L.pants), skin = toon(L.skin), shoe = toon("#f2f2f2");
    this.body.position.y = 0.95 * Avatar.SCALE;
    this.root.add(this.body);

    const torso = new THREE.Mesh(roundedBox(0.72, 0.78, 0.44, 0.14), L.goose ? toon("#1d2733") : hoodie);
    torso.position.y = 0.25;
    if (L.goose) torso.scale.set(1.12, 1.05, 1.18);
    this.body.add(torso);
    if (L.goose) {
      const patch = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), toon("#c9b04a"));
      patch.position.set(-0.22, 0.42, -0.27); patch.rotation.y = Math.PI; this.body.add(patch);
    }
    // Shop cosmetics (hat item, glasses, scarf, backpack, charm): one merged vertex-coloured mesh in body space.
    const acc = buildAccessories(L, roundedBox);
    if (acc.mesh) { this.acc = acc.mesh; this.body.add(acc.mesh); }
    // Default backpack (replaced by a shop pack)
    if (!acc.replacesPack) {
      const pack = new THREE.Mesh(roundedBox(0.52, 0.56, 0.22, 0.08), toon("#30343c"));
      pack.position.set(0, 0.25, 0.32);
      this.body.add(pack);
    }
    if (L.jersey > 0) {
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.font = "900 44px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(L.jersey), 32, 34);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const num = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
      num.position.set(0, 0.25, 0.44); this.body.add(num);
    }

    this.head.position.y = 0.95;
    this.body.add(this.head);
    const headM = new THREE.Mesh(roundedBox(0.56, 0.54, 0.52, 0.18), skin);
    this.head.add(headM);
    const eye = toon("#1b1b1f");
    for (const sx of [-0.12, 0.12]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), eye);
      e.position.set(sx, 0.03, -0.265); e.scale.z = 0.5; this.head.add(e);
    }
    if (cosmetic(L.hatItem)?.slot === "hat") { /* shop hat drawn in the accessory mesh */ }
    else if (L.hat === 1) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.31, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), hoodie);
      b.position.y = 0.12; b.scale.y = 0.9; this.head.add(b);
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), toon("#ffffff"));
      pom.position.y = 0.42; this.head.add(pom);
    } else if (L.hat === 2) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.3, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), hoodie);
      cap.position.y = 0.14; this.head.add(cap);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 16, 1, false, 0, Math.PI), hoodie);
      brim.position.set(0, 0.15, -0.22); brim.rotation.y = Math.PI / 2; this.head.add(brim);
    }

    for (const [g, sx] of [[this.armL, -0.46], [this.armR, 0.46]] as const) {
      g.position.set(sx, 0.55, 0);
      const a = new THREE.Mesh(roundedBox(0.2, 0.62, 0.22, 0.09), L.goose ? toon("#1d2733") : hoodie);
      a.position.y = -0.28; g.add(a);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), skin);
      hand.position.y = -0.62; g.add(hand);
      this.body.add(g);
    }
    for (const [g, sx] of [[this.legL, -0.17], [this.legR, 0.17]] as const) {
      g.position.set(sx, -0.12, 0);
      const l = new THREE.Mesh(roundedBox(0.26, 0.66, 0.28, 0.1), pants);
      l.position.y = -0.33; g.add(l);
      const s = new THREE.Mesh(roundedBox(0.28, 0.14, 0.38, 0.06), shoe);
      s.position.set(0, -0.7, -0.05); g.add(s);
      this.body.add(g);
    }
    for (const g of [this.body, this.head, this.armL, this.armR, this.legL, this.legR]) bakeGroup(g);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
  }

  /** anim: 0 idle, 1 walk/jog, 2 sprint, 3 jump/air, 4 kick scooter.
   *  `speed` (m/s) drives the stride: cadence scales so the planted foot moves with the ground (no foot sliding).
   *  Callers that don't know it (remote players, NPCs) pass 0: it is then measured from how far the root moved. */
  tick(dt: number, speed: number) {
    const a = this.anim, p = this.root.position;
    if (dt > 0 && Number.isFinite(this.lastX)) {
      const m = Math.hypot(p.x - this.lastX, p.z - this.lastZ) / dt;
      if (m < 40) this.measured += (m - this.measured) * Math.min(1, dt * 8);
    }
    this.lastX = p.x; this.lastZ = p.z;
    let v = Math.max(speed, this.measured);
    if ((a === 1 || a === 2) && v < 0.5) v = a === 2 ? 9 : 3.6; // moving gait with no motion info (games posing an avatar)
    this.setScooter(a === 4);
    if (a === 4) { this.scootPose(dt, v); return this.after(dt); }
    // Stride: leg (hip→sole ≈ 0.58 m) swings ±A rad; mid-stance foot speed = L·A·ω, so ω = v / (L·A).
    // Above ~11 m/s cadence caps and a flight phase (body lift) hides the remainder.
    const moving = a === 1 || a === 2;
    const A = moving ? THREE.MathUtils.clamp(0.32 + v * 0.07, 0.4, 1.08) : 0;
    const w = moving ? Math.min(23, v / (0.58 * A)) : 2;
    this.phase += dt * w;
    this.gaitA += (A - this.gaitA) * Math.min(1, dt * 10);
    const amp = this.gaitA;
    const s = Math.sin(this.phase) * amp;
    this.legL.rotation.x = s; this.legR.rotation.x = -s;
    this.armL.rotation.x = -s * (0.75 + amp * 0.15); this.armR.rotation.x = s * (0.75 + amp * 0.15);
    const flight = moving ? THREE.MathUtils.clamp((v - 6) / 10, 0, 1) : 0;
    this.body.position.y = Avatar.SCALE * 0.95 + Avatar.SCALE * (a === 0 ? Math.sin(this.phase) * 0.012 : Math.abs(Math.cos(this.phase)) * (0.06 + flight * 0.1) * amp);
    const lean = moving ? -Math.min(0.26, v * 0.017) : 0;
    this.body.rotation.x += (lean - this.body.rotation.x) * Math.min(1, dt * 8);
    if (a === 3) { this.legL.rotation.x = 0.5; this.legR.rotation.x = -0.3; this.armL.rotation.z = -0.6; this.armR.rotation.z = 0.6; }
    else { this.armL.rotation.z = 0; this.armR.rotation.z = 0; }
    if (this.emote === "wave") { this.armR.rotation.z = 2.6 + Math.sin(this.phase * 6) * 0.3; this.armR.rotation.x = 0; }
    if (this.emote === "cheer") { this.armL.rotation.z = -2.7; this.armR.rotation.z = 2.7; this.body.position.y += Math.abs(Math.sin(this.phase * 3)) * 0.25; }
    if (this.emote === "dance") { this.body.rotation.y = Math.sin(this.phase * 2) * 0.6; this.armL.rotation.z = -1.4 + s; this.armR.rotation.z = 1.4 - s; }
    else this.body.rotation.y = 0;
    this.after(dt);
  }

  private lastX = NaN; private lastZ = NaN; private measured = 0; private gaitA = 0;
  private scooter: THREE.Group | null = null; private wheels: THREE.Mesh[] = []; private kickT = 0;
  private setScooter(on: boolean) {
    if (on && !this.scooter) {
      const g = new THREE.Group(), deck = toon("#2a2d33"), metal = toon("#b8bcc4"), red = toon("#b31b1b"), tyre = toon("#16171a");
      const d = new THREE.Mesh(roundedBox(0.16, 0.05, 0.86, 0.02), deck); d.position.set(0, 0.11, 0.02); g.add(d);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.98, 8), red); stem.position.set(0, 0.6, -0.42); stem.rotation.x = 0.12; g.add(stem);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 8), metal); bar.rotation.z = Math.PI / 2; bar.position.set(0, 1.08, -0.48); g.add(bar);
      for (const z of [-0.42, 0.4]) {
        const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 14), tyre); wh.rotation.z = Math.PI / 2; wh.position.set(0, 0.09, z); g.add(wh); this.wheels.push(wh);
      }
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
      this.scooter = g; this.root.add(g);
    }
    if (this.scooter) this.scooter.visible = on;
    if (!on) this.body.position.z = 0;
  }
  /** Standing on the deck, hands on the bar; the back foot kicks when slow, then rides. */
  private scootPose(dt: number, v: number) {
    for (const wh of this.wheels) wh.rotation.x -= (v * dt) / 0.09;
    this.kickT = v < 14 ? this.kickT + dt * 6.5 : Math.max(0, this.kickT - dt * 4) * 0.9;
    const kick = v < 14 ? Math.max(0, Math.sin(this.kickT)) : 0;
    this.body.position.set(0, Avatar.SCALE * 0.95 + 0.13 - kick * 0.03, 0.05);
    this.body.rotation.x += (-0.1 - this.body.rotation.x) * Math.min(1, dt * 8);
    this.body.rotation.y = 0.18; // sideways-ish stance
    this.legL.rotation.x = 0.05; this.legR.rotation.x = -0.12 - kick * 0.7;
    this.armL.rotation.x = 1.05; this.armR.rotation.x = 1.05; this.armL.rotation.z = 0.18; this.armR.rotation.z = -0.18;
  }
  private after(dt: number) {
    if (this.bubble && (this.bubbleT -= dt) <= 0) { this.root.remove(this.bubble); this.bubble = null; }
  }
}

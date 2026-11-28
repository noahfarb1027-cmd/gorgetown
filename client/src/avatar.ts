import * as THREE from "three";
import { DEFAULT_LOOK, type Look } from "../../shared/config";
import { accessoryParts } from "./avatar_items";
import { RIG, Bone, TOP_STYLES, HAIR_STYLES, HAIR_COLORS, torsoParts, armParts, legParts, headParts, hairParts, hashPick, type RigPart, type Role, type TopStyle } from "./avatar_rig";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Player / remote-player / story-NPC avatar: a stylised low-poly person (avatar_rig.ts) built as ONE skinned mesh
 * (body, face, hair, clothes and shop accessories merged, colours per vertex, one shared material), driven by an
 * 11-bone skeleton: hips → spine → head, upper arm → forearm, thigh → shin. One draw call (+ shadow) per avatar.
 */
const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
MAT.name = "avatar";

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

const col = (hex: string) => new THREE.Color(hex);
const mul = (c: THREE.Color, k: number) => c.clone().multiplyScalar(k);

/** Resolved style of a look (fills the optional v2 fields of older saved looks deterministically). */
export function lookStyle(L: Look, warm = Avatar.climate.warm) {
  const seed = `${L.skin}|${L.hoodie}|${L.pants}`;
  const top: TopStyle = L.goose ? "puffer" : TOP_STYLES[L.top ?? 0] ?? "hoodie";
  const bottom = L.bottom ?? 0;
  const shorts = !L.goose && (bottom === 2 || (bottom === 0 && warm));
  const hair = (L.hair ?? hashPick(seed, HAIR_STYLES.length)) % HAIR_STYLES.length;
  const hairColor = L.hairColor ?? HAIR_COLORS[hashPick(seed + "h", 5)];
  const shoes = L.shoes ?? "#f2f2f2";
  return { top, shorts, hair, hairColor, shoes };
}

/** A pose: every bone angle the animation sets each frame (blended between gait, sitting and emotes). */
interface Pose {
  by: number; bz: number; brx: number; bry: number; brz: number;
  spx: number; spy: number; hx: number; hy: number;
  lL: number; lR: number; lLz: number; lRz: number; kL: number; kR: number;
  aLx: number; aLz: number; aRx: number; aRz: number; eL: number; eR: number;
}
const KEYS = ["by", "bz", "brx", "bry", "brz", "spx", "spy", "hx", "hy", "lL", "lR", "lLz", "lRz", "kL", "kR", "aLx", "aLz", "aRx", "aRz", "eL", "eR"] as const;
const pose = (): Pose => ({ by: 0, bz: 0, brx: 0, bry: 0, brz: 0, spx: 0, spy: 0, hx: 0, hy: 0, lL: 0, lR: 0, lLz: 0, lRz: 0, kL: 0, kR: 0, aLx: 0, aLz: 0, aRx: 0, aRz: 0, eL: 0, eR: 0 });

export class Avatar {
  root = new THREE.Group();
  /** Bones (Object3Ds): games may pose them directly after tick(). `body` is the hip pivot (scaled by SCALE). */
  readonly body = new THREE.Bone();
  readonly spine = new THREE.Bone();
  readonly headBone = new THREE.Bone();
  readonly armL = new THREE.Bone();
  readonly foreL = new THREE.Bone();
  readonly armR = new THREE.Bone();
  readonly foreR = new THREE.Bone();
  readonly legL = new THREE.Bone();
  readonly shinL = new THREE.Bone();
  readonly legR = new THREE.Bone();
  readonly shinR = new THREE.Bone();
  /** Attachment point in the v1 avatar's head space (origin at the head centre, scaled so the old 0.92-wide head maps
   *  onto the new one): helmets, goggles and the like that games add keep fitting. */
  readonly head = new THREE.Group();
  private bones: THREE.Bone[];
  private mesh: THREE.SkinnedMesh | null = null;
  private extra: THREE.Mesh | null = null;
  private tag: THREE.Sprite | null = null;
  private phase = 0;
  private t = Math.random() * 100;
  private bubble: THREE.Sprite | null = null;
  private bubbleT = 0;
  private builtWarm = false;
  /** 0 idle, 1 walk/jog, 2 sprint, 3 jump/air, 4 kick scooter, 5 sit on a seat, 6 sit on the ground, 7 sit on a step. */
  anim = 0;
  emote = "";
  /** Seat height above the root for anim 5 (m); remote players use the default bench height. */
  seatH = 0.46;
  private sitK = 0; private sitKind = 5;

  /** Model scale: body units → metres (≈ 1.78 m tall). */
  static SCALE = 0.76;
  /** Shared climate for "auto" clothing (shorts when warm): main.ts sets it from the live weather / season. */
  static climate = { warm: false, tempC: 10, raining: false, snowing: false };

  constructor(public look: Look = DEFAULT_LOOK, name?: string, guest = false) {
    const S = Avatar.SCALE, R = RIG;
    this.bones = [this.body, this.spine, this.headBone, this.armL, this.foreL, this.armR, this.foreR, this.legL, this.shinL, this.legR, this.shinR];
    const names = ["body", "spine", "head", "armL", "foreL", "armR", "foreR", "legL", "shinL", "legR", "shinR"];
    this.bones.forEach((b, i) => (b.name = names[i]));
    this.body.add(this.spine, this.legL, this.legR);
    this.spine.add(this.headBone, this.armL, this.armR);
    this.armL.add(this.foreL); this.armR.add(this.foreR);
    this.legL.add(this.shinL); this.legR.add(this.shinR);
    this.headBone.add(this.head);
    this.head.position.set(0, R.headY - R.neckY, R.headZ); this.head.scale.set(0.5, 0.56, 0.92);
    this.body.scale.setScalar(S);
    this.root.add(this.body);
    this.restPose();
    this.build();
    if (name) this.setName(name, guest);
  }

  setName(name: string, guest = false) {
    if (this.tag) this.root.remove(this.tag);
    this.tag = nameSprite(name, guest);
    this.tag.position.y = 2.02; // just above the hair (top ≈ 1.80 m)
    this.root.add(this.tag);
  }

  say(text: string) {
    if (this.bubble) this.root.remove(this.bubble);
    this.bubble = nameSprite(text, true);
    this.bubble.position.y = 2.4;
    this.root.add(this.bubble);
    this.bubbleT = 3;
  }

  setLook(look: Look) {
    this.look = look;
    this.build();
  }

  /** Bones at their bind positions, no rotation. */
  private restPose() {
    const R = RIG, S = Avatar.SCALE;
    for (const b of this.bones) { b.rotation.set(0, 0, 0); b.scale.setScalar(1); }
    this.body.scale.setScalar(S);
    this.body.position.set(0, 0.95 * S, 0);
    this.spine.position.set(0, R.spineY, 0);
    this.headBone.position.set(0, R.neckY - R.spineY, 0);
    this.armL.position.set(-R.shoulderX, R.shoulderY - R.spineY, 0); this.armR.position.set(R.shoulderX, R.shoulderY - R.spineY, 0);
    this.foreL.position.set(0, R.elbowY - R.shoulderY, 0); this.foreR.position.set(0, R.elbowY - R.shoulderY, 0);
    this.legL.position.set(-R.hipX, R.hipY, 0); this.legR.position.set(R.hipX, R.hipY, 0);
    this.shinL.position.set(0, R.kneeY - R.hipY, 0); this.shinR.position.set(0, R.kneeY - R.hipY, 0);
  }

  private build() {
    const L = this.look, S = Avatar.SCALE;
    if (this.mesh) { this.root.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
    if (this.extra) { this.extra.parent?.remove(this.extra); this.extra.geometry.dispose(); (this.extra.material as THREE.MeshBasicMaterial).map?.dispose(); (this.extra.material as THREE.Material).dispose(); this.extra = null; }
    this.builtWarm = Avatar.climate.warm;
    const st = lookStyle(L);
    const acc = accessoryParts(L);
    const parts: RigPart[] = [
      ...torsoParts(st.top), ...armParts(-1, st.top), ...armParts(1, st.top), ...legParts(-1, st.shorts), ...legParts(1, st.shorts),
      ...headParts(), ...hairParts(st.hair, "hi", acc.hatOn), ...acc.parts,
    ];
    const top = col(L.hoodie), pants = col(L.pants), skin = col(L.skin), shoe = col(st.shoes);
    const dark = shoe.r + shoe.g + shoe.b < 1.2;
    const C: Record<Role, THREE.Color> = {
      top, topShade: mul(top, 0.84), topDark: mul(top, 0.5), pants, pantsShade: mul(pants, 0.78), skin, skinShade: mul(skin, 0.93),
      hair: col(st.hairColor), shoe, sole: col(dark ? "#e9e4da" : "#cfc8bb"), eye: col("#1b1b1f"), white: col("#ffffff"),
      lip: skin.clone().lerp(col("#8c3f3c"), 0.42), sock: col("#f0efea"), fixed: col("#ffffff"),
    };
    // body space → root space (the bind pose: body bone at y 0.95·S, scaled S)
    const toRoot = new THREE.Matrix4().makeTranslation(0, 0.95 * S, 0).multiply(new THREE.Matrix4().makeScale(S, S, S));
    const geos: THREE.BufferGeometry[] = [];
    for (const p of parts) {
      const g = p.g, n = g.attributes.position.count;
      const c = p.role === "fixed" ? col(p.color ?? "#ffffff") : C[p.role];
      const cA = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { cA[i * 3] = c.r; cA[i * 3 + 1] = c.g; cA[i * 3 + 2] = c.b; si[i * 4] = p.bone; sw[i * 4] = 1; }
      g.setAttribute("color", new THREE.BufferAttribute(cA, 3));
      g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
      g.applyMatrix4(toRoot);
      geos.push(g);
    }
    const merged = mergeGeometries(geos)!;
    for (const g of geos) g.dispose();
    const mesh = new THREE.SkinnedMesh(merged, MAT);
    mesh.name = "avatar";
    mesh.castShadow = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.35);
    merged.boundingSphere = mesh.boundingSphere.clone();
    // bind: inverse rest matrices relative to the root (independent of where the root is or how the bones are posed now)
    this.restPose();
    const inv = this.bones.map((b) => {
      const m = new THREE.Matrix4(); let o: THREE.Object3D | null = b;
      while (o && o !== this.root) { o.updateMatrix(); m.premultiply(o.matrix); o = o.parent; }
      return m.invert();
    });
    mesh.bind(new THREE.Skeleton(this.bones, inv), new THREE.Matrix4());
    this.root.add(mesh);
    this.mesh = mesh;
    // hockey jersey number on the back (canvas texture: its own small mesh on the spine)
    if (L.jersey > 0) {
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.font = "900 44px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(L.jersey), 32, 34);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const num = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
      num.position.set(0, 0.46 - RIG.spineY, st.top === "puffer" ? 0.2 : 0.178); this.spine.add(num); this.extra = num;
    }
  }

  /** Free this avatar's geometry and textures (the material is shared). */
  dispose() {
    this.mesh?.geometry.dispose();
    if (this.extra) { this.extra.geometry.dispose(); (this.extra.material as THREE.MeshBasicMaterial).map?.dispose(); (this.extra.material as THREE.Material).dispose(); }
    for (const sp of [this.tag, this.bubble]) if (sp) { sp.material.map?.dispose(); sp.material.dispose(); }
    this.root.removeFromParent();
  }

  /** Shared-material avatar meshes count: 1 skinned mesh (+1 for a jersey number). */
  get meshCount() { return (this.mesh ? 1 : 0) + (this.extra ? 1 : 0); }

  private P = pose(); private Q = pose();

  /** anim: see `anim`. `speed` (m/s) drives the stride: cadence scales so the planted foot moves with the ground.
   *  Callers that don't know it (remote players, NPCs) pass 0: it is then measured from how far the root moved. */
  tick(dt: number, speed: number) {
    const a = this.anim, p = this.root.position, S = Avatar.SCALE;
    if (Avatar.climate.warm !== this.builtWarm && (this.look.bottom ?? 0) === 0) this.build();
    if (dt > 0 && Number.isFinite(this.lastX)) {
      const m = Math.hypot(p.x - this.lastX, p.z - this.lastZ) / dt;
      if (m < 40) this.measured += (m - this.measured) * Math.min(1, dt * 8);
    }
    this.lastX = p.x; this.lastZ = p.z;
    this.t += dt;
    let v = Math.max(speed, this.measured);
    if ((a === 1 || a === 2) && v < 0.5) v = a === 2 ? 9 : 3.6; // moving gait with no motion info (games posing an avatar)
    this.setScooter(a === 4);
    if (a === 4) { this.sitK = 0; this.scootPose(dt, v); return this.after(dt); }

    // ── gait: stride from speed. Leg (hip→sole ≈ 0.58 m effective) swings ±A rad; mid-stance foot speed = L·A·ω.
    const moving = a === 1 || a === 2;
    const A = moving ? THREE.MathUtils.clamp(0.32 + v * 0.07, 0.4, 1.08) : 0;
    const w = moving ? Math.min(23, v / (0.58 * A)) : 2;
    this.phase += dt * w;
    this.gaitA += (A - this.gaitA) * Math.min(1, dt * 10);
    const amp = this.gaitA, ph = this.phase, s = Math.sin(ph) * amp;
    const run = THREE.MathUtils.clamp((v - 4) / 6, 0, 1), flight = moving ? THREE.MathUtils.clamp((v - 6) / 10, 0, 1) : 0;
    const idle = 1 - THREE.MathUtils.clamp(amp * 3, 0, 1), br = Math.sin(this.t * 1.7);
    const puff = this.look.goose ? 0.1 : 0;
    const G = this.P;
    G.by = 0.95 * S + S * (Math.abs(Math.cos(ph)) * (0.045 + flight * 0.1) * amp) + idle * br * 0.004;
    G.bz = 0;
    const lean = moving ? -Math.min(0.26, v * 0.017) : 0;
    this.lean += (lean - this.lean) * Math.min(1, dt * 8);
    G.brx = this.lean; G.bry = Math.sin(ph) * 0.09 * amp; G.brz = idle * Math.sin(this.t * 0.5) * 0.015;
    G.spx = idle * br * -0.018 - run * 0.06; G.spy = -Math.sin(ph) * 0.17 * amp;
    G.hy = -(G.bry + G.spy) * 0.85 + idle * Math.sin(this.t * 0.37) * 0.2; G.hx = idle * Math.sin(this.t * 0.23) * 0.05 - this.lean * 0.5;
    G.lL = s; G.lR = -s; G.lLz = -0.02; G.lRz = 0.02;
    G.kL = -Math.max(0, Math.sin(ph + 1.3)) * amp * (1.1 + run * 0.6) - 0.04 * amp; G.kR = -Math.max(0, Math.sin(ph + Math.PI + 1.3)) * amp * (1.1 + run * 0.6) - 0.04 * amp;
    const sw = 0.75 + amp * 0.15;
    G.aLx = -s * sw; G.aRx = s * sw; G.aLz = -0.07 - puff - idle * br * 0.015; G.aRz = 0.07 + puff + idle * br * 0.015;
    const elbow = 0.14 + amp * 0.25 + run * 0.95;
    G.eL = elbow + Math.max(0, G.aLx) * 0.5; G.eR = elbow + Math.max(0, G.aRx) * 0.5;
    if (a === 3) { G.lL = 0.55; G.lR = -0.25; G.kL = -0.95; G.kR = -0.45; G.aLz = -0.65; G.aRz = 0.65; G.aLx = 0.2; G.aRx = 0.2; G.eL = G.eR = 0.45; }

    // ── sitting: blend toward the seated pose
    if (a >= 5) this.sitKind = a;
    this.sitK += ((a >= 5 ? 1 : 0) - this.sitK) * Math.min(1, dt * 5);
    if (this.sitK > 0.002) {
      const T = this.Q, k = this.sitK * this.sitK * (3 - 2 * this.sitK), kind = this.sitKind;
      Object.assign(T, G);
      T.bry = 0; T.brz = 0; T.spy = 0; T.brx = 0; T.hy = Math.sin(this.t * 0.3) * 0.25; T.hx = 0.04;
      T.spx = br * -0.015;
      if (kind === 6) { // on the grass: knees up, leaning back on the hands
        T.by = 0.13; T.bz = 0.04; T.spx += 0.22; T.hx = -0.18;
        T.lL = 2.15; T.lR = 2.0; T.lLz = -0.14; T.lRz = 0.16; T.kL = -2.25; T.kR = -1.95;
        T.aLx = -0.62; T.aRx = -0.62; T.aLz = -0.28; T.aRz = 0.28; T.eL = T.eR = 0.08;
      } else if (kind === 7) { // on a step: feet down on the step below, forearms on the knees
        T.by = 0.085 - RIG.hipY * S; T.bz = 0.02; T.spx += -0.16;
        T.lL = T.lR = 1.45; T.lLz = -0.07; T.lRz = 0.07; T.kL = T.kR = -0.95;
        T.aLx = T.aRx = 0.78; T.aLz = -0.08; T.aRz = 0.08; T.eL = T.eR = 0.62;
      } else { // on a bench / chair / ledge
        T.by = this.seatH + 0.075 - RIG.hipY * S; T.spx += -0.05;
        T.lL = T.lR = 1.5; T.lLz = -0.07; T.lRz = 0.07; T.kL = T.kR = -1.5;
        T.aLx = T.aRx = 0.5; T.aLz = -0.1 - puff; T.aRz = 0.1 + puff; T.eL = T.eR = 0.32;
      }
      for (const key of KEYS) G[key] += (T[key] - G[key]) * k;
    }
    if (this.tag) this.tag.position.y = 2.02 - this.sitK * (this.sitKind === 5 ? Math.max(0.1, 0.71 - this.seatH) : 0.64);
    this.apply(G);

    // ── emotes (on top)
    const e = this.t;
    if (this.emote === "wave") { this.armR.rotation.set(0, 0, 2.5); this.foreR.rotation.set(0.15, 0, 0.35 + Math.sin(e * 9) * 0.4); }
    if (this.emote === "cheer") { this.armL.rotation.set(0, 0, -2.7); this.armR.rotation.set(0, 0, 2.7); this.foreL.rotation.x = this.foreR.rotation.x = 0.2; if (this.sitK < 0.5) this.body.position.y += Math.abs(Math.sin(e * 6)) * 0.12; }
    if (this.emote === "dance") { this.body.rotation.y = Math.sin(e * 4) * 0.5; this.armL.rotation.set(0, 0, -1.3 + Math.sin(e * 8) * 0.4); this.armR.rotation.set(0, 0, 1.3 - Math.sin(e * 8) * 0.4); this.foreL.rotation.x = this.foreR.rotation.x = 1.1; }
    this.after(dt);
  }

  private apply(G: Pose) {
    this.body.position.set(0, G.by, G.bz); this.body.rotation.set(G.brx, G.bry, G.brz);
    this.body.scale.setScalar(Avatar.SCALE);
    this.spine.rotation.set(G.spx, G.spy, 0);
    const brz = this.sitK < 0.5 ? Math.sin(this.t * 1.7) * 0.012 * (1 - Math.min(1, this.gaitA * 3)) : 0;
    this.spine.scale.set(1, 1 + brz * 0.5, 1 + brz); // breathing: the chest rises a touch
    this.headBone.rotation.set(G.hx, G.hy, 0);
    this.legL.rotation.set(G.lL, 0, G.lLz); this.legR.rotation.set(G.lR, 0, G.lRz);
    this.shinL.rotation.set(G.kL, 0, 0); this.shinR.rotation.set(G.kR, 0, 0);
    this.armL.rotation.set(G.aLx, 0, G.aLz); this.armR.rotation.set(G.aRx, 0, G.aRz);
    this.foreL.rotation.set(G.eL, 0, 0); this.foreR.rotation.set(G.eR, 0, 0);
  }

  private lastX = NaN; private lastZ = NaN; private measured = 0; private gaitA = 0; private lean = 0;
  private scooter: THREE.Group | null = null; private wheels: THREE.Mesh[] = []; private kickT = 0;
  private setScooter(on: boolean) {
    if (on && !this.scooter) {
      const g = new THREE.Group(), m = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 });
      const deck = m("#2a2d33"), metal = m("#b8bcc4"), red = m("#b31b1b"), tyre = m("#16171a");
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
  }
  /** Standing on the deck, hands on the bar; the back foot kicks when slow, then rides. */
  private scootPose(dt: number, v: number) {
    for (const wh of this.wheels) wh.rotation.x -= (v * dt) / 0.09;
    this.kickT = v < 14 ? this.kickT + dt * 6.5 : Math.max(0, this.kickT - dt * 4) * 0.9;
    const kick = v < 14 ? Math.max(0, Math.sin(this.kickT)) : 0;
    const G = this.P;
    Object.assign(G, pose());
    G.by = Avatar.SCALE * 0.95 + 0.13 - kick * 0.03; G.bz = 0.05;
    this.lean += (-0.1 - this.lean) * Math.min(1, dt * 8); G.brx = this.lean; G.bry = 0.18; // sideways-ish stance
    G.spy = -0.12; G.hy = -0.1;
    G.lL = 0.05; G.lR = -0.12 - kick * 0.7; G.kL = -0.12; G.kR = -0.1 - kick * 0.6;
    G.aLx = 0.95; G.aRx = 0.95; G.aLz = 0.12; G.aRz = -0.12; G.eL = G.eR = 0.35;
    this.apply(G);
  }
  private after(dt: number) {
    if (this.bubble && (this.bubbleT -= dt) <= 0) { this.root.remove(this.bubble); this.bubble = null; }
  }
}

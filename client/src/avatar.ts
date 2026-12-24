import * as THREE from "three";
import { DEFAULT_LOOK, type Look } from "../../shared/config";
import { accessoryParts } from "./avatar_items";
import {
  RIG, Bone, BONE_COUNT, BONE_PARENT, TOP_STYLES, HAIR_STYLES, HAIR_COLORS, torsoParts, armParts, legParts, headParts, hairParts, hashPick, buildOf, bonePivots,
  type RigPart, type Role, type TopStyle, type Build,
} from "./avatar_rig";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  C, NCH, newPose, STAND, BREATH, IDLES, GAITS, TAKEOFF, TAKEOFF_CROUCH, AIR_UP, AIR_DOWN, FLAIL, LAND_SOFT, LAND_HARD, SIT_SEAT, SIT_GROUND, SIT_STEP, SCOOT, KICK, WAVE, CHEER, DANCE, type Pose,
} from "./anim/clips";
import { Locomotion, type Ground } from "./anim/locomotion";
import { solveTwoBone, worldQuat, type TwoBone } from "./anim/ik";

/**
 * Player / remote-player / story-NPC avatar, v3 (docs/REFERENCE_SSIM.md "Avatar v3"): an adult low-poly person
 * (avatar_rig.ts, ≈ 7 heads, 1.76–1.79 m) built as ONE skinned mesh (body, face, hair, clothes and shop accessories
 * merged, colours per vertex, one shared material; geometry cached and shared by every avatar with the same look),
 * driven by a 21-bone skeleton: root → spine → chest → neck → head (+ jaw, lids, hair), arms (upper / fore / hand),
 * legs (thigh / shin / foot) and a pack bone. One draw call (+ shadow) per avatar.
 *
 * Animation (all ours): authored keyframe clips (anim/clips.ts) blended by a speed-driven blend tree with phase sync,
 * feet placed by a planner that locks stance feet to the ground (anim/locomotion.ts) and solved with two-bone IK
 * (anim/ik.ts), plus jump take-off / air / landing crouch, turn-in-place steps, backwards and sideways walking, sitting,
 * scooter and emotes; secondary springs on the hair and the pack / hood, blinking, a talking jaw and a look-at.
 * Distant avatars use a lighter mesh and update less often.
 */
/** Take-off anticipation (s): the crouch layer at the start of a jump, eased out over this long (TAKEOFF_CROUCH). */
const ANTIC_S = 0.1;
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
const HEX = /^#[0-9a-f]{6}$/i;
const EYES = ["#3a2a1f", "#4b3422", "#2c2119", "#3d5a6e", "#465a3b", "#5a4630"];

/** Resolved style of a look (fills the optional fields of older saved looks deterministically). */
export function lookStyle(L: Look, warm = Avatar.climate.warm) {
  const seed = `${L.skin}|${L.hoodie}|${L.pants}`;
  const top: TopStyle = L.goose ? "puffer" : TOP_STYLES[L.top ?? 0] ?? "hoodie";
  const bottom = L.bottom ?? 0;
  const shorts = !L.goose && (bottom === 2 || (bottom === 0 && warm));
  const hair = (((L.hair ?? hashPick(seed, HAIR_STYLES.length)) % HAIR_STYLES.length) + HAIR_STYLES.length) % HAIR_STYLES.length;
  const hairColor = L.hairColor && HEX.test(L.hairColor) ? L.hairColor : HAIR_COLORS[hashPick(seed + "h", 5)];
  const shoes = L.shoes && HEX.test(L.shoes) ? L.shoes : "#f2f2f2";
  // v3 build: saved looks from before it pick one from their hair (long / bun / ponytail / bob → narrow); the creator changes it
  const build = L.build === 0 || L.build === 1 ? L.build : [2, 3, 5, 6].includes(hair) ? 0 : 1;
  const h = THREE.MathUtils.clamp(Number(L.h) || 0, -4, 4);
  const eye = EYES[hashPick(seed + "e", EYES.length)];
  return { top, shorts, hair, hairColor, shoes, build, h, eye };
}

/** A saved look (any version) → a valid v3 look: unknown fields kept, bad values dropped, under the 400-char limit. */
export function migrateLook(raw: unknown): Look {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const L: Look = { ...DEFAULT_LOOK, ...(o as Partial<Look>) };
  for (const k of ["hoodie", "pants", "skin"] as const) if (typeof L[k] !== "string" || !HEX.test(L[k])) L[k] = DEFAULT_LOOK[k];
  for (const k of ["hairColor", "shoes"] as const) if (L[k] !== undefined && (typeof L[k] !== "string" || !HEX.test(L[k]!))) delete L[k];
  const int = (v: unknown, lo: number, hi: number) => (Number.isFinite(Number(v)) ? THREE.MathUtils.clamp(Math.floor(Number(v)), lo, hi) : undefined);
  L.hat = int(L.hat, 0, 2) ?? 0; L.jersey = int(L.jersey, 0, 99) ?? 0; L.goose = !!L.goose;
  for (const [k, hi] of [["hair", HAIR_STYLES.length - 1], ["top", 3], ["bottom", 2]] as const) { if (L[k] !== undefined) { const v = int(L[k], 0, hi); if (v === undefined) delete L[k]; else L[k] = v; } }
  if (L.build !== undefined && L.build !== 0 && L.build !== 1) delete L.build;
  if (L.h !== undefined) { const v = int(L.h, -4, 4); if (v === undefined || v === 0) delete L.h; else L.h = v; }
  return L;
}

// ───────────────────────── geometry cache ─────────────────────────
interface GeoEntry { g: THREE.BufferGeometry; n: number; tris: number; maxY: number }
const GEO = new Map<string, GeoEntry>();
function geoKey(L: Look, lod: "hi" | "lo", warm: boolean) { return lod + (warm ? "W" : "c") + JSON.stringify(L); }

function buildGeometry(L: Look, lod: "hi" | "lo"): GeoEntry {
  const st = lookStyle(L), B = buildOf(st.build);
  const acc = accessoryParts(L);
  const parts: RigPart[] = [
    ...torsoParts(st.top, lod, false, B), ...armParts(-1, st.top, lod, false, B), ...armParts(1, st.top, lod, false, B),
    ...legParts(-1, st.shorts, lod, false, B), ...legParts(1, st.shorts, lod, false, B),
    ...headParts(lod), ...hairParts(st.hair, lod, acc.hatOn), ...acc.parts,
  ];
  const top = col(L.hoodie), pants = col(L.pants), skin = col(L.skin), shoe = col(st.shoes);
  const dark = shoe.r + shoe.g + shoe.b < 1.2;
  const Cl: Record<Role, THREE.Color> = {
    top, topShade: mul(top, 0.84), topDark: mul(top, 0.5), pants, pantsShade: mul(pants, 0.78), skin, skinShade: mul(skin, 0.9),
    hair: col(st.hairColor), shoe, sole: col(dark ? "#e9e4da" : "#cfc8bb"), eye: col("#1b1b1f"), white: col("#f4f2ee"),
    lip: skin.clone().lerp(col("#a04c48"), 0.38), sock: col("#f0efea"), fixed: col("#ffffff"), mouth: col("#3a1d1c"), iris: col(st.eye),
  };
  const geos: THREE.BufferGeometry[] = [];
  let maxY = -1;
  const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (const p of parts) {
    const g = p.g, n = g.attributes.position.count, pos = g.attributes.position as THREE.BufferAttribute;
    const c = p.role === "fixed" ? col(p.color ?? "#ffffff") : Cl[p.role];
    const shade = p.role !== "eye" && p.role !== "white" && p.role !== "iris" && p.role !== "mouth";
    const cA = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y > maxY) maxY = y;
      // soft top-to-toe gradient (a little darker toward the feet), like light falling from the sky
      const k = shade ? 0.86 + 0.14 * ss(-0.95, 0.6, y) : 1;
      cA[i * 3] = c.r * k; cA[i * 3 + 1] = c.g * k; cA[i * 3 + 2] = c.b * k;
      si[i * 4] = p.bone; sw[i * 4] = 1;
      if (p.wf && lod === "hi") { const [o, w] = p.wf(x, y, z); if (w > 0.001) { si[i * 4 + 1] = o; sw[i * 4 + 1] = w; sw[i * 4] = 1 - w; } }
    }
    g.setAttribute("color", new THREE.BufferAttribute(cA, 3));
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
    geos.push(g);
  }
  const merged0 = mergeGeometries(geos)!;
  for (const g of geos) g.dispose();
  const merged = mergeVertices(merged0, 1e-5);
  merged0.dispose();
  const tris = (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
  return { g: merged, n: 0, tris, maxY };
}
function acquire(L: Look, lod: "hi" | "lo", warm: boolean): GeoEntry {
  const k = geoKey(L, lod, warm);
  let e = GEO.get(k);
  if (!e) { e = buildGeometry(L, lod); GEO.set(k, e); }
  e.n++;
  return e;
}
function release(e: GeoEntry | null) {
  if (!e) return;
  if (--e.n <= 0) { for (const [k, v] of GEO) if (v === e) { GEO.delete(k); break; } e.g.dispose(); }
}

// ───────────────────────── scratch ─────────────────────────
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _hip = new THREE.Vector3(), _pole = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qf = new THREE.Quaternion();
const _e = new THREE.Euler(), _e2 = new THREE.Euler(0, 0, 0, "YXZ");
const _ankles: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
const _fk: THREE.Quaternion[] = Array.from({ length: 6 }, () => new THREE.Quaternion());
const _ik1 = new THREE.Quaternion(), _ik2 = new THREE.Quaternion();
const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = THREE.MathUtils.clamp;
const D = Math.PI / 180;

/** Critically damped 1-DOF spring, stepped with the exact solution (toward a target held over the step): stable and
 *  the same at any frame rate or step size (an explicit Euler step blows up once w·dt passes ~1.5). */
class Spring {
  x = 0; v = 0;
  step(target: number, w: number, dt: number) {
    if (!(dt > 0)) return this.x;
    const e = this.x - target, c = this.v + w * e, k = Math.exp(-w * dt);
    this.x = target + (e + c * dt) * k; this.v = (this.v - w * c * dt) * k;
    return this.x;
  }
  reset() { this.x = 0; this.v = 0; }
}

export type AvatarState = "idle" | "move" | "turn" | "takeoff" | "air" | "land" | "sit" | "scooter";
export interface AvatarDbg {
  state: AvatarState; gait: string; dir: string; steps: number;
  /** Fastest world speed (m/s) of a planted foot's contact point this frame (null: no foot stayed planted). */
  stanceSpeed: number | null;
  hipY: number; lastLandDip: number; ik: number;
  /** Weight of the take-off anticipation crouch this frame (0 outside a jump's first ANTIC_S). */
  antic: number;
  /** How far (m) a foot target was out of the leg's reach this frame. */
  short: number;
  onFrame: null | ((d: AvatarDbg) => void);
}

/** Wire codes for the v3 animation state (MoveMsg.s): remote players run the same pose code from it. */
export const NET_STATE = { none: 0, ground: 1, air: 2, scooter: 3, sitSeat: 4, sitGround: 5, sitStep: 6, sprint: 0x10, electric: 0x20 } as const;
/**
 * A remote state from an older client that still had bikes (low nibble 7 riding, 8 getting on, 9 getting off, with
 * colour / bell flags): riding shows as the scooter, getting on / off as standing. Anything else passes through.
 */
export function legacyNetState(st: number): number {
  const n = st & 0x0f;
  return n === 7 ? NET_STATE.scooter : n === 8 || n === 9 ? NET_STATE.ground : n > 9 ? NET_STATE.ground : st;
}

export class Avatar {
  /** Avatar v3 marker (QA). */
  static V3 = true;
  static lookStyle = lookStyle;
  static migrateLook = migrateLook;
  /** Model scale: body units → metres (≈ 1.77 m tall). Interiors, pedestrians and games place bodies with it. */
  static SCALE = 0.76;
  /** Shared climate for "auto" clothing (shorts when warm): main.ts sets it from the live weather / season. */
  static climate = { warm: false, tempC: 10, raining: false, snowing: false };
  /** The camera (LOD and update rate by distance; Player sets it). */
  static viewer: THREE.Object3D | null = null;
  /** This avatar's own viewer when it is drawn by another camera (the creator's preview): null = always near. */
  viewer: THREE.Object3D | null | undefined = undefined;
  /** QA: compute the foot-slide readout (dbg.stanceSpeed) every update. */
  static debug = false;
  /** On the scooter (anim 4): an e-scooter from a station (no kicking, a battery box under the deck). Remote players:
   *  NET_STATE.electric. */
  electric = false;

  root = new THREE.Group();
  /** Bones (games may pose them directly after tick()). `body` is the root bone (scaled by SCALE, 0.95 above the soles). */
  readonly body = new THREE.Bone();
  readonly spine = new THREE.Bone();
  readonly chest = new THREE.Bone();
  readonly neck = new THREE.Bone();
  readonly headBone = new THREE.Bone();
  readonly armL = new THREE.Bone();
  readonly foreL = new THREE.Bone();
  readonly handL = new THREE.Bone();
  readonly armR = new THREE.Bone();
  readonly foreR = new THREE.Bone();
  readonly handR = new THREE.Bone();
  readonly legL = new THREE.Bone();
  readonly shinL = new THREE.Bone();
  readonly footL = new THREE.Bone();
  readonly legR = new THREE.Bone();
  readonly shinR = new THREE.Bone();
  readonly footR = new THREE.Bone();
  readonly jaw = new THREE.Bone();
  readonly lids = new THREE.Bone();
  readonly hairBone = new THREE.Bone();
  readonly packBone = new THREE.Bone();
  /** Attachment point in the v1 avatar's head space (origin at the head centre, scaled so the old head maps onto the
   *  v3 one): helmets, goggles and the like that games add keep fitting. */
  readonly head = new THREE.Group();
  private bones: THREE.Bone[];
  private mesh: THREE.SkinnedMesh | null = null;
  private geo: GeoEntry | null = null; private geoLo: GeoEntry | null = null; private lod: "hi" | "lo" = "hi";
  private extra: THREE.Mesh | null = null;
  private tag: THREE.Sprite | null = null;
  private t = Math.random() * 100;
  private bubble: THREE.Sprite | null = null;
  private bubbleT = 0;
  private builtWarm = false;
  private B: Build = buildOf(1); private hk = 1;

  /** 0 idle, 1 walk/jog/run, 2 sprint, 3 jump/air, 4 kick scooter, 5 sit on a seat, 6 sit on the ground, 7 sit on a step. */
  anim = 0;
  emote = "";
  /** Seat height above the root for anim 5 (m); remote players use the default bench height. */
  seatH = 0.46;
  /** Optional v3 detail from the network (NET_STATE) and vertical speed (m/s); null = derive from anim / motion. */
  netState = 0; vy: number | null = null;
  /** Ground probe for the feet (steps, slopes); without one the feet stand at the root's height. */
  ground: Ground | null = null;
  /** World yaw the eyes follow (camera look direction for the player); null = straight ahead. */
  lookYaw: number | null = null;
  /** HOOK (Gorge mode, client/src/moves/gorge.ts): a traversal pose for the v3 pose code to fill — "glide" (arms out
   *  under the wing), "slide" (crouched surf), "mantle" (hands on the ledge, knee up), "charge" (deep crouch before a
   *  tower hop); null = the normal state machine. Set by the player each frame. */
  funPose: "glide" | "slide" | "mantle" | "charge" | null = null;
  /** HOOK (camera rigs, client/src/camera/rigs.ts): first person. Until the v3 pose code hides just the head (body
   *  visible when looking down), Player hides the whole local avatar in first person. */
  firstPerson = false;
  /** Keep planted feet still in the world (false: they follow the body — turntables, previews). */
  footLock = true;
  /** Debug / QA readout (scripts/qa/avatar.cjs); onFrame is called after every update. */
  readonly dbg: AvatarDbg = { state: "idle", gait: "", dir: "fwd", steps: 0, stanceSpeed: null, hipY: 0, lastLandDip: 0, ik: 0, antic: 0, short: 0, onFrame: null };

  constructor(public look: Look = DEFAULT_LOOK, name?: string, guest = false) {
    const b = this;
    this.bones = [b.body, b.spine, b.headBone, b.armL, b.foreL, b.armR, b.foreR, b.legL, b.shinL, b.legR, b.shinR, b.chest, b.neck, b.handL, b.handR, b.footL, b.footR, b.jaw, b.lids, b.hairBone, b.packBone];
    const names = ["body", "spine", "head", "armL", "foreL", "armR", "foreR", "legL", "shinL", "legR", "shinR", "chest", "neck", "handL", "handR", "footL", "footR", "jaw", "lids", "hair", "pack"];
    this.bones.forEach((bn, i) => { bn.name = names[i]; const p = BONE_PARENT[i]; if (p >= 0) this.bones[p].add(bn); });
    this.headBone.add(this.head);
    this.legBones = [this.legL, this.shinL, this.footL, this.legR, this.shinR, this.footR];
    this.root.add(this.body);
    this.build();
    if (name) this.setName(name, guest);
  }

  setName(name: string, guest = false) {
    if (this.tag) this.root.remove(this.tag);
    this.tag = nameSprite(name, guest);
    this.tag.position.y = 2.02; // just above the hair (top ≈ 1.80 m)
    this.tag.visible = this.tagShown;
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

  /** Bones at their bind positions (for this look's build and height), no rotation. */
  private restPose() {
    const S = Avatar.SCALE * this.hk, P = bonePivots(this.B);
    this.bones.forEach((b, i) => {
      b.quaternion.identity(); b.scale.setScalar(1);
      const par = BONE_PARENT[i];
      if (par < 0) b.position.set(0, 0.95 * S, 0);
      else b.position.set(P[i][0] - P[par][0], P[i][1] - P[par][1], P[i][2] - P[par][2]);
    });
    this.body.scale.setScalar(S);
    // v1 head space: old head centre (0, 1.10, −0.01) radius ≈ 0.25 → the v3 head (avatar_rig HEAD_XF)
    this.head.position.set(0, RIG.headY - 0.003 - RIG.headPivY, RIG.headZ - P[Bone.Head][2]);
    this.head.scale.set(0.5 * 0.49, 0.56 * 0.6, 0.92 * 0.6);
  }

  private build() {
    const L = this.look, st = lookStyle(L);
    if (this.mesh) { this.root.remove(this.mesh); this.mesh = null; }
    release(this.geo); release(this.geoLo); this.geo = this.geoLo = null;
    if (this.extra) { this.extra.parent?.remove(this.extra); this.extra.geometry.dispose(); (this.extra.material as THREE.MeshBasicMaterial).map?.dispose(); (this.extra.material as THREE.Material).dispose(); this.extra = null; }
    this.builtWarm = Avatar.climate.warm;
    this.B = buildOf(st.build); this.hk = 1 + st.h / 176;
    this.geo = acquire(L, "hi", this.builtWarm);
    const mesh = new THREE.SkinnedMesh(this.geo.g, MAT);
    mesh.name = "avatar";
    mesh.castShadow = true;
    mesh.frustumCulled = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.35);
    // bind: inverse rest matrices relative to the root (independent of where the root is or how the bones are posed now)
    this.restPose();
    const inv = this.bones.map((b) => {
      const m = new THREE.Matrix4(); let o: THREE.Object3D | null = b;
      while (o && o !== this.root) { o.updateMatrix(); m.premultiply(o.matrix); o = o.parent; }
      return m.invert();
    });
    mesh.bind(new THREE.Skeleton(this.bones, inv), new THREE.Matrix4());
    // geometry is in body space: the bind matrix carries it into root space (body bone at 0.95·S, scaled S)
    const S = Avatar.SCALE * this.hk;
    mesh.bindMatrix.makeTranslation(0, 0.95 * S, 0).multiply(new THREE.Matrix4().makeScale(S, S, S));
    mesh.bindMatrixInverse.copy(mesh.bindMatrix).invert();
    this.root.add(mesh);
    this.mesh = mesh; this.lod = "hi";
    if (this.opacity < 1 && this.fadeMat) mesh.material = this.fadeMat;
    this.loco.reset(this.locoIn(0));
    this.chestInit = false; // new body (rest pose, other height): the pack / hair springs restart at rest
    // hockey jersey number on the back (canvas texture: its own small mesh on the chest)
    if (L.jersey > 0) {
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.font = "900 44px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(L.jersey), 32, 34);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const num = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
      num.position.set(0, 0.74 - RIG.chestY, (st.top === "puffer" ? 0.172 : 0.152) - 0.012); this.chest.add(num); this.extra = num;
    }
  }

  /** Name tag shown (the local player hides their own indoors: at 2 m up it sits right in front of a low camera). */
  tagShown = true;
  showTag(v: boolean) { if (v === this.tagShown) return; this.tagShown = v; if (this.tag) this.tag.visible = v; }
  /** See-through when the camera is close (tight interiors): 1 = solid (the shared material), 0 = hidden. */
  opacity = 1;
  private fadeMat: THREE.MeshStandardMaterial | null = null;
  setOpacity(a: number) {
    a = a < 0.03 ? 0 : a > 0.97 ? 1 : a;
    if (a === this.opacity && (a === 1 || a === 0 || this.mesh?.material === this.fadeMat)) return;
    this.opacity = a;
    this.root.visible = a > 0;
    if (!this.mesh) return;
    if (a >= 1) { this.mesh.material = MAT; if (this.extra) this.extra.visible = true; return; }
    if (!this.fadeMat) { this.fadeMat = MAT.clone(); this.fadeMat.transparent = true; this.fadeMat.depthWrite = true; }
    this.fadeMat.opacity = a;
    this.mesh.material = this.fadeMat;
    if (this.extra) this.extra.visible = false;
  }

  /** Free this avatar's share of the cached geometry and its textures (the material is shared). */
  dispose() {
    release(this.geo); release(this.geoLo); this.geo = this.geoLo = null; this.fadeMat?.dispose();
    if (this.extra) { this.extra.geometry.dispose(); (this.extra.material as THREE.MeshBasicMaterial).map?.dispose(); (this.extra.material as THREE.Material).dispose(); }
    for (const sp of [this.tag, this.bubble]) if (sp) { sp.material.map?.dispose(); sp.material.dispose(); }
    this.root.removeFromParent();
  }

  /** Shared-material avatar meshes count: 1 skinned mesh (+1 for a jersey number). */
  get meshCount() { return (this.mesh ? 1 : 0) + (this.extra ? 1 : 0); }

  /** Proportions (QA): height (m, soles to the top of the hair), head (chin to crown), heads tall, leg fraction, bones. */
  measure() {
    const S = Avatar.SCALE * this.hk, top = this.geo?.maxY ?? RIG.crownY;
    const height = (top - RIG.soleY) * S, head = (RIG.crownY - RIG.chinY) * S;
    return { height, head, heads: height / head, legFrac: (RIG.hipY - RIG.soleY) / (top - RIG.soleY), bones: this.bones.length, tris: this.geo?.tris ?? 0 };
  }

  // ───────────────────────── animation state ─────────────────────────
  private loco = new Locomotion();
  private P = newPose(); private G = newPose(); private T = newPose();
  private lastX = NaN; private lastY = NaN; private lastZ = NaN; private lastYaw = NaN;
  private vel = new THREE.Vector3(); private vyM = 0; private yawRate = 0; private accF = 0; private lastSpeed = 0;
  private airK = 0; private sitK = 0; private scootK = 0; private emoteK = 0; private landT = 9; private landAmt = 0; private landHard = false;
  private takeT = 9; private airT = 0; private wasAir = false; private wasSit = false; private sitKind = 5; private emoteName = "";
  private idleI = 0; private idleT = 0; private idleNext = 8; private idleW = 0;
  private lean = 0; private roll = 0; private drop = 0; private lookY = 0;
  private sprHairX = new Spring(); private sprHairZ = new Spring(); private sprPackX = new Spring(); private sprPackZ = new Spring();
  private chestPrev = new THREE.Vector3(); private chestVel = new THREE.Vector3(); private chestAcc = new THREE.Vector3(); private chestInit = false;
  private blinkT = 2 + Math.random() * 3; private blink = 0;
  private skipAcc = 0; private skipN = 0;
  private kickT = 0;
  private lastPlant: [number, number] = [-1, -1]; private lastContact = [new THREE.Vector3(), new THREE.Vector3()];

  private locoIn(dt: number) {
    const p = this.root.position;
    return { dt, root: p, yaw: this.root.rotation.y, vel: this.vel, ground: this.ground, k: Avatar.SCALE * this.hk * this.root.scale.y, leg: (RIG.hipY - RIG.ankleY) * Avatar.SCALE * this.hk * this.root.scale.y, lock: this.footLock };
  }

  /** The state this avatar is in, as a wire code (net.ts sends it to other players). */
  get netCode(): number {
    const a = this.anim;
    if (a >= 5) return a === 5 ? NET_STATE.sitSeat : a === 6 ? NET_STATE.sitGround : NET_STATE.sitStep;
    if (a === 4) return NET_STATE.scooter | (this.electric ? NET_STATE.electric : 0);
    if (a === 3) return NET_STATE.air;
    return NET_STATE.ground | (a === 2 ? NET_STATE.sprint : 0);
  }

  /** anim: see `anim`. `speed` (m/s) is a hint for callers that move the root without motion (games posing an
   *  avatar in place); the gait is otherwise measured from how the root moves, so remote players and NPCs pass 0. */
  tick(dt: number, speed: number) {
    if (Avatar.climate.warm !== this.builtWarm && (this.look.bottom ?? 0) === 0 && !this.look.goose) this.build();
    // distance LOD: lighter mesh beyond 28 m, fewer updates far away
    const vw = this.viewer === undefined ? Avatar.viewer : this.viewer;
    if (vw) {
      const d = vw.position.distanceTo(this.root.position);
      const want = d > (this.lod === "lo" ? 24 : 30) ? "lo" : "hi";
      if (want !== this.lod && this.mesh) {
        if (want === "lo" && !this.geoLo) this.geoLo = acquire(this.look, "lo", this.builtWarm);
        this.mesh.geometry = want === "lo" ? this.geoLo!.g : this.geo!.g; this.lod = want;
      }
      const every = d > 160 ? 8 : d > 60 ? 3 : 1;
      if (every > 1) { this.skipAcc += dt; if (++this.skipN < every) return this.after(dt); dt = this.skipAcc; }
    }
    this.skipAcc = 0; this.skipN = 0;
    dt = Math.min(dt, 0.25);
    this.t += dt;
    this.measureMotion(dt, true);
    const ns = this.netState & 0x0f;
    const a = ns ? [0, 0, 3, 4, 5, 6, 7][ns] ?? this.anim : this.anim;
    const sprint = ns ? (this.netState & NET_STATE.sprint) !== 0 : this.anim === 2;
    const air = a === 3, sit = a >= 5, scoot = a === 4;
    const vy = this.vy ?? this.vyM;

    // ── motion used by the legs: measured; games that animate a gait in place pass a speed ──
    const measured = Math.hypot(this.vel.x, this.vel.z);
    const yaw = this.root.rotation.y;
    if ((a === 1 || a === 2) && measured < 0.3) {
      const v = speed > 0.5 ? speed : a === 2 ? 7 : 1.6;
      this.locoVel.set(-Math.sin(yaw) * v, 0, -Math.cos(yaw) * v); this.virtual = true;
    } else { this.locoVel.copy(this.vel); this.virtual = false; }

    // ── state weights ──
    if (air && !this.wasAir) { this.airT = 0; this.takeT = vy > 1.2 || this.anim === 3 && this.lastVyUp ? 0 : 9; }
    if (!air && this.wasAir && !sit && !scoot) this.landed();
    this.wasAir = air;
    if (sit) this.sitKind = a;
    if (!sit && this.wasSit) this.plantFromFK();
    this.wasSit = sit;
    const k = (r: number) => Math.min(1, dt * r);
    this.airK += ((air ? 1 : 0) - this.airK) * k(air ? 16 : 20);
    this.sitK += ((sit ? 1 : 0) - this.sitK) * k(5);
    this.scootK += ((scoot ? 1 : 0) - this.scootK) * k(8);
    const em = this.emote;
    if (em) this.emoteName = em;
    this.emoteK += ((em ? 1 : 0) - this.emoteK) * k(8);
    this.airT += dt; this.takeT += dt; this.landT += dt;
    const sitS = this.sitK * this.sitK * (3 - 2 * this.sitK);
    const gK = Math.max(0, 1 - Math.max(this.airK, sitS, this.scootK));

    // ── locomotion (feet) ──
    const LI = this.locoIn(dt); LI.vel = this.locoVel;
    if (this.virtual) this.slideFeet(dt);
    if (gK > 0.01 && !air) this.loco.update(LI);
    const L = this.loco, moveK = THREE.MathUtils.smoothstep(L.speed, 0.15, 0.7) * (L.moving ? 1 : 0.6);
    this.moveK += (moveK - this.moveK) * k(8);

    // ── pose ──
    const P = this.P; P.fill(0);
    if (gK > 0.001) this.groundPose(dt, sprint);
    const G = this.G;
    for (let i = 0; i < NCH; i++) P[i] = G[i] * gK;
    if (this.airK > 0.001) { this.airPose(vy); for (let i = 0; i < NCH; i++) P[i] += this.T[i] * this.airK; }
    if (sitS > 0.001) { this.sitPose(); for (let i = 0; i < NCH; i++) P[i] += this.T[i] * sitS * (1 - this.scootK); }
    if (this.scootK > 0.001) { this.scootPose(dt, Math.max(speed, measured)); for (let i = 0; i < NCH; i++) P[i] += this.T[i] * this.scootK; }
    // landing crouch on top
    if (this.landT < (this.landHard ? 0.75 : 0.4)) {
      const dur = this.landHard ? 0.75 : 0.4, x = this.landT / dur, env = x < 0.18 ? Math.sin((x / 0.18) * Math.PI / 2) : Math.pow(1 - (x - 0.18) / 0.82, 2);
      const src = this.landHard ? LAND_HARD : LAND_SOFT, w = env * this.landAmt * (1 - 0.6 * this.moveK);
      for (let i = 0; i < NCH; i++) P[i] += src[i] * w;
    }
    // take-off anticipation on top: the first ANTIC_S of a jump starts from a crouch (hips down, arms back) and drives
    // out of it, so the push-off reads. The impulse is already applied (no input lag): this is only the pose.
    const antic = air && !this.funPose && this.takeT < ANTIC_S ? 1 - THREE.MathUtils.smoothstep(this.takeT, ANTIC_S * 0.35, ANTIC_S) : 0;
    if (antic > 0.001) for (let i = 0; i < NCH; i++) P[i] += TAKEOFF_CROUCH[i] * antic;
    this.dbg.antic = antic;
    this.emotePose(P);
    this.leanAndLook(P, dt, gK);
    // ── apply FK, then legs by IK ──
    this.apply(P);
    this.legMatrices(true);
    const ikW = gK * (1 - this.scootK);
    this.dbg.ik = ikW;
    if (ikW > 0.01) this.solveLegs(ikW, dt);
    else this.drop = 0;
    this.secondary(dt);
    this.updateDbg(dt, a, sit, scoot, air, gK);
    this.lastVyUp = vy > 1.2;
    if (this.tag) this.tag.position.y = 2.02 - this.sitK * (this.sitKind === 5 ? Math.max(0.1, 0.71 - this.seatH) : 0.64);
    this.after(dt);
  }
  private lastVyUp = false;
  private locoVel = new THREE.Vector3(); private virtual = false; private moveK = 0;

  /** Root motion: smoothed horizontal velocity, vertical speed, yaw rate, forward acceleration; teleports reset the feet. */
  private measureMotion(dt: number, live: boolean) {
    const p = this.root.position, yaw = this.root.rotation.y;
    if (!Number.isFinite(this.lastX)) this.loco.reset(this.locoIn(0)); // first update: stand where the root was put
    else if (dt > 0) {
      const dx = p.x - this.lastX, dy = p.y - this.lastY, dz = p.z - this.lastZ;
      if (dx * dx + dz * dz > 4 || Math.abs(dy) > 3) { // teleported
        this.vel.set(0, 0, 0); this.vyM = 0; this.chestInit = false;
        if (live) this.loco.reset(this.locoIn(0));
      } else if (live) {
        const kv = Math.min(1, dt * 12);
        this.vel.x += (dx / dt - this.vel.x) * kv; this.vel.z += (dz / dt - this.vel.z) * kv;
        this.vyM += (dy / dt - this.vyM) * Math.min(1, dt * 20);
        const yr = wrapA(yaw - this.lastYaw) / dt;
        this.yawRate += (clamp(yr, -12, 12) - this.yawRate) * Math.min(1, dt * 8);
        const sp = Math.hypot(this.vel.x, this.vel.z);
        this.accF += ((sp - this.lastSpeed) / dt - this.accF) * Math.min(1, dt * 6); this.lastSpeed = sp;
      }
    }
    this.lastX = p.x; this.lastY = p.y; this.lastZ = p.z; this.lastYaw = yaw;
  }

  /** Feet planted while the root stands still but the gait is "moving" (games): the ground runs back under them. */
  private slideFeet(dt: number) {
    for (const f of this.loco.feet) if (f.planted) { f.p.x -= this.locoVel.x * dt; f.p.z -= this.locoVel.z * dt; }
  }

  private groundPose(dt: number, sprint: boolean) {
    const G = this.G, L = this.loco, mk = this.moveK;
    // idle layer: stand + a slowly changing variant + breathing
    G.set(STAND);
    this.idleT += dt;
    if (this.idleT > this.idleNext) { this.idleT = 0; this.idleNext = 9 + Math.random() * 7; this.idleI = (this.idleI + 1 + Math.floor(Math.random() * 2)) % IDLES.length; this.idleW = 0; }
    this.idleW = Math.min(1, this.idleW + dt * 0.6);
    const iw = Math.min(this.idleW, Math.min(1, (this.idleNext - this.idleT) * 0.6)) * (1 - mk);
    if (iw > 0.001) IDLES[this.idleI].addTo(G, this.idleT / this.idleNext, iw * (this.idleI === 2 && this.sitK > 0.01 ? 0 : 1));
    BREATH.addTo(G, this.t / 4, 1 - mk * 0.7);
    if (mk > 0.001) {
      // gait layer: clips weighted by the blend tree, sampled at the shared phase
      const T = this.T; T.fill(0);
      const back = L.dir === "back", side = L.dir === "strafeL" || L.dir === "strafeR";
      for (let i = 0; i < GAITS.length; i++) if (L.w[i] > 0.001) GAITS[i].cycle.addTo(T, L.phase, L.w[i]);
      if (sprint && L.w[3] < 0.5) { /* sprint flag with a slow measured speed (remote lag): pump the arms a little */ T[C.ALx] *= 1.15; T[C.ARx] *= 1.15; }
      if (back) { T[C.BodyX] = Math.abs(T[C.BodyX]) * 0.4 + 2 * D; T[C.ALx] *= 0.5; T[C.ARx] *= 0.5; T[C.HdX] -= 3 * D; }
      if (side) { T[C.BodyY] *= 0.3; T[C.ChY] *= 0.3; T[C.ALx] *= 0.35; T[C.ARx] *= 0.35; T[C.ALz] += 4 * D; T[C.ARz] += 4 * D; }
      // keep the stand's arm hang where the gait clip has none
      for (let i = 0; i < NCH; i++) G[i] += (T[i] - G[i]) * mk;
    }
  }

  private airPose(vy: number) {
    const T = this.T;
    if (this.takeT < 0.2) { T.set(TAKEOFF); return; }
    const fall = THREE.MathUtils.smoothstep(-vy, -1.5, 3.5);
    for (let i = 0; i < NCH; i++) T[i] = AIR_UP[i] + (AIR_DOWN[i] - AIR_UP[i]) * fall;
    const flail = THREE.MathUtils.smoothstep(this.airT, 0.9, 1.6) * THREE.MathUtils.smoothstep(-vy, 5, 9);
    if (flail > 0.01) FLAIL.addTo(T, this.airT * 1.6, flail);
  }

  private sitPose() {
    const T = this.T, S = Avatar.SCALE * this.hk, stand = 0.95 * S, kind = this.sitKind;
    T.set(kind === 6 ? SIT_GROUND : kind === 7 ? SIT_STEP : SIT_SEAT);
    const hipY = RIG.hipY * S;
    T[C.RootY] = (kind === 6 ? 0.12 - hipY : kind === 7 ? 0.085 - hipY : this.seatH + 0.075 - hipY) - stand;
    T[C.RootZ] = kind === 6 ? 0.04 : kind === 7 ? 0.02 : 0;
    BREATH.addTo(T, this.t / 4, 1);
    T[C.HdY] += Math.sin(this.t * 0.3) * 0.25;
  }

  private scootPose(dt: number, v: number) {
    const T = this.T;
    for (const wh of this.wheels) wh.rotation.x -= (v * dt) / 0.09;
    const e = this.isElectric; // an e-scooter rides on its motor: no kicking
    this.kickT = v < 14 && !e ? this.kickT + dt * 6.5 : Math.max(0, this.kickT - dt * 4) * 0.9;
    const kick = v < 14 && !e ? Math.max(0, Math.sin(this.kickT)) : 0;
    T.set(SCOOT);
    for (let i = 0; i < NCH; i++) T[i] += KICK[i] * kick;
  }

  private emotePose(P: Pose) {
    const w = this.emoteK; if (w < 0.002) return;
    const e = this.emoteName, t = this.t, E = this.T;
    let from = 0, to = 0;
    if (e === "wave") { E.set(WAVE); E[C.ERz] = 0.35 + Math.sin(t * 9) * 0.4; from = C.ARx; to = C.HRz; }
    else if (e === "cheer") { E.set(CHEER); from = C.ALx; to = C.HRz; if (this.sitK < 0.5) P[C.RootY] += Math.abs(Math.sin(t * 6)) * 0.1 * w; }
    else if (e === "dance") { E.set(DANCE); E[C.ALz] += Math.sin(t * 8) * 0.4; E[C.ARz] -= Math.sin(t * 8) * 0.4; from = C.ALx; to = C.HRz; P[C.BodyY] += Math.sin(t * 4) * 0.45 * w; P[C.RootY] += Math.abs(Math.sin(t * 8)) * 0.03 * w; }
    else return;
    for (let i = from; i <= to; i++) P[i] += (E[i] - P[i]) * w;
  }

  /** Lean into acceleration and turns; head (then neck, then chest) turns toward lookYaw. */
  private leanAndLook(P: Pose, dt: number, gK: number) {
    const sp = this.loco.speed;
    const leanT = clamp(-this.accF * 0.025, -0.16, 0.12) * gK;
    this.lean += (leanT - this.lean) * Math.min(1, dt * 6);
    const rollT = clamp(this.yawRate * sp * 0.022, -0.3, 0.3) * gK;
    this.roll += (rollT - this.roll) * Math.min(1, dt * 6);
    P[C.BodyX] += this.lean; P[C.BodyZ] += this.roll; P[C.HdZ] -= this.roll * 0.6;
    // look-at
    let want = 0;
    if (this.lookYaw != null) {
      let d = wrapA(this.lookYaw - this.root.rotation.y);
      if (Math.abs(d) > 1.75) d = wrapA(d + Math.PI) * 0.8; // camera in front looking back at us: look at the camera
      want = clamp(d, -1.2, 1.2) * (1 - this.moveK * 0.85) * (1 - clamp((sp - 2) / 3, 0, 1)) * (1 - this.sitK * 0.5) * gK;
    }
    this.lookY += (want - this.lookY) * Math.min(1, dt * 4);
    P[C.ChY] += this.lookY * 0.2; P[C.NkY] += this.lookY * 0.35; P[C.HdY] += this.lookY * 0.45;
  }

  private apply(P: Pose) {
    const S = Avatar.SCALE * this.hk, b = this.body;
    // root: pelvis rotation about the hip joints (the bone pivot is lower), plus the offsets
    _e.set(P[C.BodyX], P[C.BodyY], P[C.BodyZ], "YXZ");
    b.quaternion.setFromEuler(_e);
    _v.set(0, RIG.hipY * S, 0);
    _v2.copy(_v).applyQuaternion(b.quaternion);
    b.position.set(P[C.RootX] * this.hk + _v.x - _v2.x, 0.95 * S + P[C.RootY] * this.hk + _v.y - _v2.y, P[C.RootZ] * this.hk + _v.z - _v2.z);
    b.scale.setScalar(S);
    this.setR(this.spine, P[C.SpX], P[C.SpY], P[C.SpZ]);
    this.setR(this.chest, P[C.ChX], P[C.ChY], P[C.ChZ]);
    this.setR(this.neck, P[C.NkX], P[C.NkY], 0);
    this.setR(this.headBone, P[C.HdX], P[C.HdY], P[C.HdZ]);
    // arms: mirrored anatomical channels (abduction out, internal rotation in)
    this.setR(this.armL, P[C.ALx], -P[C.ALy], -P[C.ALz]); this.setR(this.armR, P[C.ARx], P[C.ARy], P[C.ARz]);
    this.setR(this.foreL, P[C.ELx], -P[C.ELy], -P[C.ELz]); this.setR(this.foreR, P[C.ERx], P[C.ERy], P[C.ERz]);
    this.setR(this.handL, P[C.HLx], 0, -P[C.HLz]); this.setR(this.handR, P[C.HRx], 0, P[C.HRz]);
    this.setR(this.legL, P[C.LLx], -P[C.LLy], -P[C.LLz]); this.setR(this.legR, P[C.LRx], P[C.LRy], P[C.LRz]);
    this.setR(this.shinL, -P[C.KLx], 0, 0); this.setR(this.shinR, -P[C.KRx], 0, 0);
    this.setR(this.footL, P[C.FLx], 0, -P[C.FLz]); this.setR(this.footR, P[C.FRx], 0, P[C.FRz]);
    // jaw (talking while a bubble is up) and lids (blink)
    const talk = this.bubble ? 0.07 + 0.06 * Math.sin(this.t * 13) * Math.sin(this.t * 5.3) : 0;
    this.setR(this.jaw, -Math.max(0, talk), 0, 0);
  }
  private setR(b: THREE.Bone, x: number, y: number, z: number) { _e.set(x, y, z, "XYZ"); b.quaternion.setFromEuler(_e); }

  /** Legs: drop the pelvis so both foot targets are in reach, then two-bone IK; blended with the FK pose by w. */
  private solveLegs(w: number, dt: number) {
    const L = this.loco, legs: [THREE.Bone, THREE.Bone, THREE.Bone][] = [[this.legL, this.shinL, this.footL], [this.legR, this.shinR, this.footR]];
    const len = (RIG.hipY - RIG.ankleY) * Avatar.SCALE * this.hk * this.root.scale.y;
    // pelvis drop: the most any target needs
    let need = 0;
    for (let i = 0; i < 2; i++) {
      if (!L.feet[i].planted) continue; // a swinging foot just folds its knee (or reaches as far as it can)
      const T = L.feet[i].ankle;
      _hip.setFromMatrixPosition(legs[i][0].matrixWorld);
      const dh = Math.hypot(T.x - _hip.x, T.z - _hip.z), R = len * 0.985;
      const dv = _hip.y - T.y;
      const ok = dh < R ? Math.sqrt(R * R - dh * dh) : 0;
      need = Math.max(need, dv - ok);
    }
    need = clamp(need, 0, 0.5);
    this.drop += (need - this.drop) * Math.min(1, dt * (need > this.drop ? 40 : 10));
    this.drop = Math.max(this.drop, need); // never short of a planted foot (it would slide)
    if (this.drop > 1e-4) { this.body.position.y -= this.drop * w; this.legMatrices(false); }
    const bodyQ = worldQuat(this.body, _qb);
    let short = 0;
    for (let i = 0; i < 2; i++) {
      const [leg, shin, foot] = legs[i], F = L.feet[i];
      _fk[0].copy(leg.quaternion); _fk[1].copy(shin.quaternion); _fk[2].copy(foot.quaternion);
      _hip.setFromMatrixPosition(leg.matrixWorld); _v.setFromMatrixPosition(shin.matrixWorld); _v2.setFromMatrixPosition(foot.matrixWorld);
      const chain: TwoBone = { upper: leg, mid: shin, a: _hip.distanceTo(_v), b: _v.distanceTo(_v2) };
      // knee points along the foot, a little outward, and with the pelvis
      _pole.set(-Math.sin(F.fYaw), 0, -Math.cos(F.fYaw)).multiplyScalar(0.75);
      _v3.set(-Math.sin(this.root.rotation.y), 0, -Math.cos(this.root.rotation.y)).multiplyScalar(0.25); _pole.add(_v3);
      _pole.x += Math.cos(F.fYaw) * F.side * 0.12; _pole.z -= Math.sin(F.fYaw) * F.side * 0.12;
      short = Math.max(short, solveTwoBone(chain, _hip, F.ankle, _pole, _ik1, _ik2));
      leg.quaternion.copy(_fk[0]).slerp(_ik1, w);
      shin.quaternion.copy(_fk[1]).slerp(_ik2, w);
      // foot: world yaw + pitch (toes up +) → local to the new shin
      _q.copy(bodyQ).multiply(leg.quaternion).multiply(shin.quaternion);
      _e2.set(F.fPitch, F.fYaw, 0, "YXZ");
      _qf.setFromEuler(_e2);
      _q2.copy(_q).invert().multiply(_qf);
      foot.quaternion.copy(_fk[2]).slerp(_q2, w);
      if (Avatar.debug) for (const b of legs[i]) { b.updateMatrix(); b.matrixWorld.multiplyMatrices(b.parent!.matrixWorld, b.matrix); }
    }
    this.dbg.short = short;
  }

  /** World matrices of just what the leg IK reads (root → body → legs); the renderer updates the rest each frame. */
  private legMatrices(root: boolean) {
    const r = this.root, b = this.body;
    if (root) { r.updateMatrix(); if (r.parent) r.matrixWorld.multiplyMatrices(r.parent.matrixWorld, r.matrix); else r.matrixWorld.copy(r.matrix); }
    b.updateMatrix(); b.matrixWorld.multiplyMatrices(r.matrixWorld, b.matrix);
    for (const x of this.legBones) { x.updateMatrix(); x.matrixWorld.multiplyMatrices(x.parent!.matrixWorld, x.matrix); }
  }
  private legBones!: THREE.Bone[];

  /** Re-plant the feet where the current FK pose put them (landing, standing up). */
  private plantFromFK() {
    // (the bones' world matrices from the last rendered frame: the pose the player saw)
    _ankles[0].setFromMatrixPosition(this.footL.matrixWorld); _ankles[1].setFromMatrixPosition(this.footR.matrixWorld);
    this.loco.plantAt(this.locoIn(0), _ankles);
  }
  private landed() {
    const impact = Math.max(0, -(this.lastVy));
    this.landT = 0; this.landHard = impact >= 9; this.landAmt = this.landHard ? 1 : clamp(impact / 7, 0.25, 1);
    this.plantFromFK();
  }
  private lastVy = 0;

  /** Springs (hair, pack / hood), blinking. */
  private secondary(dt: number) {
    this.lastVy = this.vy ?? this.vyM;
    // the chest where this update's pose puts it (the renderer's matrices are last frame's, and never set before the
    // first render: reading them gave a one-frame jump from the origin, and a lag that disagrees with dt)
    this.chest.updateWorldMatrix(true, false);
    _v.setFromMatrixPosition(this.chest.matrixWorld);
    // new body, first update or a teleport (faster than anything walks or rides): start at rest, no fling
    const far = 0.5 + 15 * Math.max(dt, 0);
    if (!this.chestInit || _v.distanceToSquared(this.chestPrev) > far * far) {
      this.chestPrev.copy(_v); this.chestVel.set(0, 0, 0); this.chestAcc.set(0, 0, 0); this.chestInit = true;
      this.sprPackX.reset(); this.sprPackZ.reset(); this.sprHairX.reset(); this.sprHairZ.reset();
    } else if (dt > 0) {
      // velocity and acceleration, each low-passed with a time constant (the same at any frame rate; uneven frames
      // and hitches no longer turn into acceleration spikes)
      _v2.subVectors(_v, this.chestPrev).divideScalar(dt);
      _v3.copy(this.chestVel); this.chestVel.lerp(_v2, 1 - Math.exp(-dt / 0.05));
      _v3.subVectors(this.chestVel, _v3).divideScalar(dt);
      this.chestAcc.lerp(_v3, 1 - Math.exp(-dt / 0.08));
    }
    this.chestPrev.copy(_v);
    const ax = this.chestAcc.x, ay = this.chestAcc.y, az = this.chestAcc.z;
    // acceleration in the body frame (forward = facing, right, up)
    const yaw = this.root.rotation.y, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const aF = clamp(ax * fx + az * fz, -40, 40), aR = clamp(ax * -fz + az * fx, -40, 40), aU = clamp(ay, -60, 60);
    // hanging parts lag the body: accelerating forward swings them back, bouncing lifts them. The pack is strapped
    // on: a few degrees at most (≈ 2 cm at its bottom), never a swing.
    const px = clamp(this.sprPackX.step(clamp(-aF * 0.01 - aU * 0.003, -0.1, 0.08), 12, dt), -0.12, 0.1);
    const pz = clamp(this.sprPackZ.step(clamp(aR * 0.006, -0.06, 0.06), 12, dt), -0.08, 0.08);
    this.setR(this.packBone, px, 0, pz);
    const tilt = this.P[C.BodyX] + this.P[C.SpX] + this.P[C.ChX] + this.P[C.NkX] + this.P[C.HdX];
    const hx = this.sprHairX.step(clamp(-aF * 0.02 - aU * 0.008 - tilt * 0.7, -0.7, 0.5), 8, dt);
    const hz = this.sprHairZ.step(clamp(aR * 0.018 - (this.P[C.HdZ] + this.P[C.BodyZ]) * 0.6, -0.5, 0.5), 8, dt);
    this.setR(this.hairBone, hx, 0, hz);
    // blink every 2–6 s
    if ((this.blinkT -= dt) <= 0) { this.blinkT = 2 + Math.random() * 4; this.blink = 1e-3; }
    if (this.blink > 0) { this.blink += dt / 0.16; if (this.blink >= 2) this.blink = 0; }
    const b = this.blink > 1 ? 2 - this.blink : this.blink;
    this.lids.scale.set(1, 0.22 + 0.78 * clamp(b, 0, 1) + (this.idleI === 2 && this.moveK < 0.5 ? 0.18 : 0), 1);
  }

  private updateDbg(dt: number, a: number, sit: boolean, scoot: boolean, air: boolean, gK: number) {
    const d = this.dbg, L = this.loco;
    d.state = sit ? "sit" : scoot ? "scooter" : air ? (this.takeT < 0.2 ? "takeoff" : "air") : this.landT < 0.3 ? "land" : L.moving ? "move" : L.turning && L.feet.some((f) => f.stepping) ? "turn" : "idle";
    d.gait = L.moving ? L.gait : ""; d.dir = L.dir; d.steps = L.steps;
    d.hipY = this.body.position.y + RIG.hipY * Avatar.SCALE * this.hk;
    const dip = 0.95 * Avatar.SCALE * this.hk - (this.body.position.y);
    if (this.landT < 0.5) d.lastLandDip = Math.max(this.landT < dt * 1.5 ? 0 : d.lastLandDip, dip);
    // stance foot speed: the contact point (heel / sole / ball) of each planted foot, frame to frame, same plant
    let worst: number | null = null;
    if (Avatar.debug && gK > 0.99 && dt > 0) {
      [this.footL, this.footR].forEach((foot, i) => {
        const F = L.feet[i];
        if (!F.planted) { this.lastPlant[i] = -1; return; }
        // the part bearing weight: heel while toes are up, ball once the heel lifts, else the sole under the ankle
        const zone = F.fPitch - F.slope < -0.03 ? 2 : F.fPitch - F.slope > 0.03 ? 1 : 0, zc = zone === 2 ? -0.16 : zone === 1 ? 0.09 : 0;
        _v.set(0, RIG.soleY - RIG.ankleY, zc).applyMatrix4(foot.matrixWorld);
        const id = F.plantId * 4 + zone; // compare frames of the same plant and the same contact zone (treadmill gaits are not checked)
        if (this.lastPlant[i] === id && !this.virtual) { const sp = _v.distanceTo(this.lastContact[i]) / dt; worst = Math.max(worst ?? 0, sp); }
        this.lastPlant[i] = id; this.lastContact[i].copy(_v);
      });
    }
    d.stanceSpeed = worst;
    void a;
    d.onFrame?.(d);
  }

  private scooter: THREE.Group | null = null; private wheels: THREE.Mesh[] = []; private eBits: THREE.Group | null = null;
  /** Local: `electric`; remote: the NET_STATE.electric bit. */
  private get isElectric() { return this.electric || ((this.netState & 0x0f) === NET_STATE.scooter && (this.netState & NET_STATE.electric) !== 0); }
  private setScooter(on: boolean) {
    if (on && !this.scooter) {
      const g = new THREE.Group(), m = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 });
      const deck = m("#2a2d33"), metal = m("#b8bcc4"), red = m("#b31b1b"), tyre = m("#16171a");
      const d = new THREE.Mesh(roundedBox(0.16, 0.05, 0.86, 0.02), deck); d.position.set(0, 0.11, 0.02); g.add(d);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.0, 8), red); stem.position.set(0, 0.6, -0.42); stem.rotation.x = 0.12; g.add(stem);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 8), metal); bar.rotation.z = Math.PI / 2; bar.position.set(0, 1.09, -0.48); g.add(bar);
      for (const z of [-0.42, 0.4]) {
        const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 14), tyre); wh.rotation.z = Math.PI / 2; wh.position.set(0, 0.09, z); g.add(wh); this.wheels.push(wh);
      }
      // e-scooter extras (shown when electric): battery box under the deck, a headlight, a green charge light
      const eb = new THREE.Group();
      const bat = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.5), m("#3c4048")); bat.position.set(0, 0.065, 0.0); eb.add(bat);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.03), new THREE.MeshStandardMaterial({ color: "#fff6d8", emissive: "#fff2c0", emissiveIntensity: 0.8 })); lamp.position.set(0, 0.86, -0.49); eb.add(lamp);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.05), new THREE.MeshStandardMaterial({ color: "#6fd08a", emissive: "#3fbf6a", emissiveIntensity: 0.9 })); led.position.set(0, 1.1, -0.47); eb.add(led);
      g.add(eb); this.eBits = eb;
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
      this.scooter = g; this.root.add(g);
    }
    if (this.scooter) this.scooter.visible = on;
    if (this.eBits && on) this.eBits.visible = this.isElectric;
  }
  private after(dt: number) {
    this.setScooter(this.anim === 4 || (this.netState & 0x0f) === NET_STATE.scooter);
    if (this.bubble && (this.bubbleT -= dt) <= 0) { this.root.remove(this.bubble); this.bubble = null; }
  }
}
void BONE_COUNT; void _qa;

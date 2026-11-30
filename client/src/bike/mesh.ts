/**
 * Big Red Bikes — our own low-poly bike (docs/REFERENCE_SSIM.md spec "Big Red Bikes"): a city hybrid with a sloping
 * diamond frame, riser bar, fenders, a chainring and chain, and either a rear rack (your own bike) or a front basket
 * and cream fenders (the bike-share fleet). No logos. Built from primitives, colours per vertex, one shared material.
 *
 * Bike space (metres): origin on the ground midway between the wheel contacts, +y up, the bike faces −z (like the
 * avatar). Rear axle z = +0.53, front axle z = −0.53, bottom bracket (BB) (0, 0.30, 0.10).
 *
 * Two forms share the same part builders:
 *   BikeRig       a posable bike (one per ridden / parked bike): frame, saddle (height set per rider), steering
 *                 assembly about the real head-tube axis, both wheels, cranks with pedals that stay level, kickstand,
 *                 and marker objects for the rider IK (grips, pedals, saddle). Geometry per paint is cached and shared.
 *   bakedBike()   the whole bike in its parked pose merged into ONE geometry (docks draw every docked bike with one
 *                 InstancedMesh of it).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BIKE } from "./physics";

export interface Paint { id: string; label: string; paint: string; fender: string; share: boolean }
/** Your own bike's colours (Phone → Settings) and the bike-share fleet. */
export const PAINTS: readonly Paint[] = [
  { id: "red", label: "Big Red", paint: "#9e1f1a", fender: "#1d1e20", share: false },
  { id: "slate", label: "Slate", paint: "#2c4760", fender: "#1d1e20", share: false },
  { id: "fern", label: "Fern", paint: "#2e5a3c", fender: "#1d1e20", share: false },
  { id: "share", label: "Bike share", paint: "#b9251f", fender: "#ece3cf", share: true },
];
export const SHARE_PAINT = 3;

// ───────── geometry: key points ─────────
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const GEO = {
  R: BIKE.WHEEL_R,
  rearAxle: V(0, BIKE.WHEEL_R, 0.53), frontAxle: V(0, BIKE.WHEEL_R, -0.53),
  bb: V(0, 0.3, 0.1),
  /** Seat tube direction (73° from horizontal, leaning back) and head tube axis (71°). */
  seatDir: V(0, Math.sin((73 * Math.PI) / 180), Math.cos((73 * Math.PI) / 180)),
  headDir: V(0, Math.sin((71 * Math.PI) / 180), Math.cos((71 * Math.PI) / 180)),
  headTop: V(0, 0.87, -0.355),
  /** Saddle clamp travel along the seat tube from the BB (m): set per rider. */
  saddleMin: 0.56, saddleMax: 0.86,
  crank: BIKE.CRANK, pedalX: 0.14,
};
const SC = GEO.bb.clone().addScaledVector(GEO.seatDir, 0.52); // seat cluster
const HB = GEO.headTop.clone().addScaledVector(GEO.headDir, -0.19); // head tube bottom

type Role = "paint" | "fender" | "dark" | "tyre" | "metal" | "saddle" | "grip" | "cream" | "lamp" | "reflector";
const ROLE_C: Record<Exclude<Role, "paint" | "fender">, string> = {
  dark: "#26272a", tyre: "#141414", metal: "#b9bcc1", saddle: "#2a211c", grip: "#3a2d24", cream: "#ece3cf", lamp: "#f6f1df", reflector: "#c8331f",
};
interface Part { g: THREE.BufferGeometry; role: Role }

const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
/** A tube (cylinder) from a to b. */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 7, r2 = r): THREE.BufferGeometry {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(r2, r, len, seg, 1, false);
  _q.setFromUnitVectors(UP, d.normalize());
  g.applyMatrix4(_m.compose(a.clone().add(b).multiplyScalar(0.5), _q, new THREE.Vector3(1, 1, 1)));
  return g;
}
function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.applyMatrix4(_m.compose(V(x, y, z), _q.setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  return g;
}
/** A torus around the x axis (wheel plane = y/z), centred at c. arc from `a0` (radians, 0 = +z… measured in the y/z plane). */
function ring(c: THREE.Vector3, R: number, r: number, radial: number, tubular: number, arc = Math.PI * 2, a0 = 0, sx = 1) {
  const g = new THREE.TorusGeometry(R, r, radial, tubular, arc);
  g.rotateZ(a0); g.rotateY(Math.PI / 2); g.scale(sx, 1, 1); g.translate(c.x, c.y, c.z);
  return g;
}

// ───────── parts ─────────
function frameParts(p: Paint): Part[] {
  const P: Part[] = [], add = (g: THREE.BufferGeometry, role: Role) => P.push({ g, role });
  const RA = GEO.rearAxle, BB = GEO.bb, HT = GEO.headTop;
  add(tube(BB, SC.clone().addScaledVector(GEO.seatDir, 0.05), 0.019), "paint"); // seat tube
  add(tube(SC, HT.clone().addScaledVector(GEO.headDir, -0.03), 0.019, 7, 0.021), "paint"); // top tube (sloping)
  add(tube(BB, HB.clone().addScaledVector(GEO.headDir, 0.03), 0.024, 7, 0.022), "paint"); // down tube
  add(tube(HB, HT, 0.026, 8), "paint"); // head tube
  for (const s of [-1, 1]) {
    add(tube(BB.clone().setX(s * 0.03), RA.clone().setX(s * 0.066), 0.012), "paint"); // chain stays
    add(tube(SC.clone().setX(s * 0.016), RA.clone().setX(s * 0.066), 0.011), "paint"); // seat stays
    add(box(0.012, 0.04, 0.03, s * 0.068, RA.y, RA.z), "dark"); // dropouts
  }
  add(tube(BB.clone().setX(-0.045), BB.clone().setX(0.045), 0.026, 10), "dark"); // BB shell
  add(tube(SC.clone().addScaledVector(GEO.seatDir, 0.03), SC.clone().addScaledVector(GEO.seatDir, 0.06), 0.023, 8), "dark"); // seat clamp
  // rear hub cassette + chain (right side): ring top & bottom runs to the 9.5 cm chainring
  const cx = 0.052, cr = 0.095, cog = 0.038;
  add(ring(RA.clone().setX(cx), cog, 0.008, 4, 12), "metal");
  add(tube(V(cx, BB.y + cr, BB.z), V(cx, RA.y + cog, RA.z), 0.0045, 4), "dark");
  add(tube(V(cx, BB.y - cr, BB.z), V(cx, RA.y - cog, RA.z), 0.0045, 4), "dark");
  // rear fender (arc over the top-back of the wheel)
  add(ring(RA, GEO.R + 0.035, 0.016, 3, 14, 2.4, 0.6, 2.2), "fender");
  add(tube(V(0.06, RA.y + 0.02, RA.z + 0.02), V(0.02, RA.y + 0.3, RA.z + 0.18), 0.004, 4), "metal");
  add(tube(V(-0.06, RA.y + 0.02, RA.z + 0.02), V(-0.02, RA.y + 0.3, RA.z + 0.18), 0.004, 4), "metal");
  // rear reflector on the fender tail
  add(box(0.05, 0.03, 0.012, 0, RA.y + 0.2, RA.z + 0.34, -0.9), "reflector");
  if (!p.share) {
    // your own bike: a rear rack (rails + platform + struts to the axle)
    const y = 0.78, z0 = 0.34, z1 = 0.74;
    for (const s of [-1, 1]) {
      add(tube(V(s * 0.075, y, z0), V(s * 0.075, y, z1), 0.007, 5), "dark");
      add(tube(V(s * 0.075, y, z1 - 0.04), V(s * 0.068, RA.y + 0.01, RA.z + 0.01), 0.006, 5), "dark");
      add(tube(V(s * 0.075, y, z0 + 0.02), SC.clone().setX(s * 0.02).add(V(0, -0.04, 0.02)), 0.005, 4), "dark");
    }
    add(tube(V(0, y, z0), V(0, y, z1), 0.006, 4), "dark");
    add(tube(V(-0.075, y, z1), V(0.075, y, z1), 0.006, 4), "dark");
    add(tube(V(-0.075, y, (z0 + z1) / 2), V(0.075, y, (z0 + z1) / 2), 0.005, 4), "dark");
  } else {
    // bike share: chain guard (cream) over the top run, a fat down-tube panel (no logo: a plain cream band)
    add(box(0.012, 0.05, 0.46, cx + 0.018, BB.y + 0.07, (BB.z + RA.z) / 2 - 0.02, -0.07), "cream");
    const mid = BB.clone().lerp(HB, 0.55);
    add(tube(mid.clone().addScaledVector(HB.clone().sub(BB).normalize(), -0.07), mid.clone().addScaledVector(HB.clone().sub(BB).normalize(), 0.07), 0.029, 8), "cream");
  }
  return P;
}

/** Steering assembly in head-tube-top space (origin at GEO.headTop; rotated about GEO.headDir to steer). */
function frontParts(p: Paint): Part[] {
  const P: Part[] = [], add = (g: THREE.BufferGeometry, role: Role) => P.push({ g, role });
  const o = GEO.headTop, rel = (v: THREE.Vector3) => v.clone().sub(o);
  const FA = rel(GEO.frontAxle), hb = rel(HB), crown = hb.clone().addScaledVector(GEO.headDir, -0.03);
  for (const s of [-1, 1]) add(tube(crown.clone().setX(s * 0.045), FA.clone().setX(s * 0.05), 0.012, 6, 0.016), "paint"); // fork legs
  add(box(0.11, 0.03, 0.05, 0, crown.y, crown.z), "paint"); // crown
  const st = V(0, 0, 0).addScaledVector(GEO.headDir, 0.07); // steerer top / stem
  add(tube(V(0, 0, 0), st, 0.017, 7), "dark");
  const bc = st.clone().add(V(0, 0.035, -0.075)); // bar centre
  add(tube(st, bc, 0.015, 6), "dark"); // stem
  // riser bar with a little back-sweep: centre, rise, grip sections
  for (const s of [-1, 1]) {
    const a = V(s * 0.06, bc.y, bc.z), b = V(s * 0.16, bc.y + 0.03, bc.z + 0.02), c = V(s * 0.31, bc.y + 0.04, bc.z + 0.06);
    add(tube(V(0, bc.y, bc.z), a, 0.011, 6), "dark"); add(tube(a, b, 0.011, 6), "dark"); add(tube(b, c, 0.01, 6), "dark");
    add(tube(V(s * 0.205, bc.y + 0.033, bc.z + 0.035), V(s * 0.315, bc.y + 0.04, bc.z + 0.061), 0.017, 7), "grip");
    // brake lever
    add(tube(V(s * 0.17, bc.y + 0.03, bc.z + 0.02), V(s * 0.27, bc.y + 0.02, bc.z - 0.05), 0.005, 4), "metal");
  }
  add(new THREE.SphereGeometry(0.02, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(-0.12, bc.y + 0.045, bc.z + 0.02), "metal"); // bell (left)
  // front fender
  add(ring(FA, GEO.R + 0.035, 0.015, 3, 12, 1.9, 1.75, 2.1), "fender");
  // lamp on the fork crown
  add(tube(crown.clone().add(V(0, 0.0, -0.04)), crown.clone().add(V(0, 0.0, -0.09)), 0.024, 8, 0.03), "dark");
  add(new THREE.CircleGeometry(0.026, 10).rotateY(Math.PI).translate(crown.x, crown.y, crown.z - 0.091), "lamp");
  if (p.share) {
    // front basket on a rack over the wheel: open-top box from thin panels (cream frame, dark mesh)
    const by = 0.08, bz = -0.2, w = 0.36, d = 0.27, h = 0.2;
    add(box(w, 0.012, d, 0, by, bz), "dark");
    add(box(w, h, 0.012, 0, by + h / 2, bz - d / 2), "dark"); add(box(w, h, 0.012, 0, by + h / 2, bz + d / 2), "dark");
    add(box(0.012, h, d, -w / 2, by + h / 2, bz), "dark"); add(box(0.012, h, d, w / 2, by + h / 2, bz), "dark");
    add(box(w + 0.02, 0.022, 0.022, 0, by + h, bz - d / 2), "cream"); add(box(w + 0.02, 0.022, 0.022, 0, by + h, bz + d / 2), "cream");
    add(box(0.022, 0.022, d, -w / 2, by + h, bz), "cream"); add(box(0.022, 0.022, d, w / 2, by + h, bz), "cream");
    add(box(0.16, 0.08, 0.008, 0, by + h * 0.55, bz - d / 2 - 0.009), "cream"); // plain number plate (blank)
    for (const s of [-1, 1]) add(tube(V(s * 0.1, by, bz + 0.05), FA.clone().setX(s * 0.05).add(V(0, 0.02, 0)), 0.005, 4), "dark");
  }
  return P;
}

/** One wheel at its axle origin (spin about x): tyre, rim, hub, 16 spokes. */
function wheelParts(): Part[] {
  const P: Part[] = [], add = (g: THREE.BufferGeometry, role: Role) => P.push({ g, role });
  const O = V(0, 0, 0), R = GEO.R;
  add(ring(O, R - 0.022, 0.022, 6, 30), "tyre");
  add(ring(O, R - 0.048, 0.01, 4, 30, Math.PI * 2, 0, 1.6), "metal");
  add(tube(V(-0.05, 0, 0), V(0.05, 0, 0), 0.018, 8), "metal");
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (i % 2) * 0.12, s = i % 2 ? 1 : -1;
    add(tube(V(s * 0.03, Math.sin(a) * 0.02, Math.cos(a) * 0.02), V(0, Math.sin(a + s * 0.25) * (R - 0.05), Math.cos(a + s * 0.25) * (R - 0.05)), 0.0022, 3), "metal");
  }
  return P;
}
/** Cranks at the BB (spin about x): chainring (right), two arms (right arm at angle 0 = forward). */
function crankParts(): Part[] {
  const P: Part[] = [], add = (g: THREE.BufferGeometry, role: Role) => P.push({ g, role });
  add(ring(V(0.052, 0, 0), 0.095, 0.009, 4, 22), "metal");
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.006, 10).rotateZ(Math.PI / 2).translate(0.052, 0, 0), "dark");
  add(tube(V(-0.08, 0, 0), V(0.08, 0, 0), 0.01, 5), "metal"); // spindle
  add(tube(V(0.075, 0, 0), V(0.08, 0, -GEO.crank), 0.011, 5, 0.008), "metal");
  add(tube(V(-0.075, 0, 0), V(-0.08, 0, GEO.crank), 0.011, 5, 0.008), "metal");
  return P;
}
/** One pedal at its spindle origin (stays level: the rig counter-rotates it). */
function pedalParts(): Part[] {
  return [{ g: box(0.085, 0.022, 0.07, 0, 0, 0), role: "dark" }, { g: box(0.02, 0.012, 0.012, 0, -0.012, 0.036), role: "reflector" }];
}
/** Saddle + post in clamp space (origin where the post leaves the seat tube, post along −GEO.seatDir). */
function saddleParts(): Part[] {
  const P: Part[] = [], add = (g: THREE.BufferGeometry, role: Role) => P.push({ g, role });
  add(tube(GEO.seatDir.clone().multiplyScalar(-0.22), V(0, 0.02, 0), 0.0135, 7), "metal");
  // saddle: wide rounded back tapering to a nose (a squashed sphere + a nose box)
  const s = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); s.scale(0.085, 0.045, 0.11); s.translate(0, 0.03, 0.035);
  add(s, "saddle");
  add(box(0.05, 0.03, 0.15, 0, 0.045, -0.07, 0.05), "saddle");
  add(box(0.16, 0.02, 0.11, 0, 0.026, 0.035), "saddle");
  return P;
}
/** Kickstand (left of the chain stays), pivot at its top; folded = along the stays, down = to the ground. */
function kickParts(): Part[] { return [{ g: tube(V(0, 0, 0), V(0, -0.31, 0), 0.008, 5), role: "metal" }, { g: box(0.03, 0.01, 0.05, 0, -0.312, 0), role: "dark" }]; }

// ───────── baking ─────────
const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
MAT.name = "bike";
export const BIKE_MATERIAL = MAT;

function bake(parts: Part[], p: Paint): THREE.BufferGeometry {
  const cols: Record<Role, THREE.Color> = { ...Object.fromEntries(Object.entries(ROLE_C).map(([k, v]) => [k, new THREE.Color(v)])), paint: new THREE.Color(p.paint), fender: new THREE.Color(p.fender) } as Record<Role, THREE.Color>;
  const gs = parts.map(({ g, role }) => {
    if (g.attributes.uv) g.deleteAttribute("uv");
    const c = cols[role], a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    return g;
  });
  // every primitive is indexed: merge as indexed (smaller), dispose the sources
  const out = mergeGeometries(gs)!;
  for (const g of gs) g.dispose();
  out.computeBoundingSphere();
  return out;
}

interface PieceSet { frame: THREE.BufferGeometry; front: THREE.BufferGeometry; wheel: THREE.BufferGeometry; crank: THREE.BufferGeometry; pedal: THREE.BufferGeometry; saddle: THREE.BufferGeometry; kick: THREE.BufferGeometry }
const PIECES = new Map<number, PieceSet>();
function pieces(paint: number): PieceSet {
  let s = PIECES.get(paint);
  if (!s) {
    const p = PAINTS[paint] ?? PAINTS[0];
    // wheels / cranks / pedals / saddle / kickstand look the same on every bike: share them across paints
    const any = PIECES.values().next().value as PieceSet | undefined;
    s = {
      frame: bake(frameParts(p), p), front: bake(frontParts(p), p),
      wheel: any?.wheel ?? bake(wheelParts(), p), crank: any?.crank ?? bake(crankParts(), p), pedal: any?.pedal ?? bake(pedalParts(), p),
      saddle: any?.saddle ?? bake(saddleParts(), p), kick: any?.kick ?? bake(kickParts(), p),
    };
    PIECES.set(paint, s);
  }
  return s;
}

const KICK_AT = V(-0.07, 0.3, 0.2);
/** Kickstand rotation: folded back along the stays (0) … down to the ground, splayed left (1). */
function kickRot(e: THREE.Euler, k: number) { return e.set(-1.45 * (1 - k) - 0.3 * k, 0, -0.3 * k); }

/** A posable bike. Add `group` to the scene (parked) or to an avatar's root (ridden). */
export class BikeRig {
  readonly group = new THREE.Group();
  readonly frame: THREE.Mesh; readonly front = new THREE.Group(); readonly frontWheel = new THREE.Group(); readonly rearWheel = new THREE.Group();
  readonly crank = new THREE.Group(); readonly pedalL = new THREE.Group(); readonly pedalR = new THREE.Group();
  readonly saddle = new THREE.Group(); readonly kick = new THREE.Group();
  /** IK markers: grip centres (on the steering assembly), saddle top (hip seat). */
  readonly gripL = new THREE.Object3D(); readonly gripR = new THREE.Object3D(); readonly seat = new THREE.Object3D();
  /** Saddle clamp travel from the BB along the seat tube (m). */
  saddleS = 0.7;
  private meshes: THREE.Mesh[] = [];
  constructor(public paint = 0) {
    const P = pieces(paint), mk = (g: THREE.BufferGeometry, parent: THREE.Object3D, name: string) => {
      const m = new THREE.Mesh(g, MAT); m.castShadow = true; m.name = name; parent.add(m); this.meshes.push(m); return m;
    };
    const g = this.group; g.name = "bike";
    this.frame = mk(P.frame, g, "bike-frame");
    // steering: pivot at the head tube top; the wheel hangs at the front axle
    this.front.position.copy(GEO.headTop); g.add(this.front); mk(P.front, this.front, "bike-front");
    this.frontWheel.position.copy(GEO.frontAxle).sub(GEO.headTop); this.front.add(this.frontWheel); mk(P.wheel, this.frontWheel, "bike-wheel");
    this.rearWheel.position.copy(GEO.rearAxle); g.add(this.rearWheel); mk(P.wheel, this.rearWheel, "bike-wheel");
    this.crank.position.copy(GEO.bb); g.add(this.crank); mk(P.crank, this.crank, "bike-crank");
    this.pedalR.position.set(GEO.pedalX, 0, -GEO.crank); this.pedalL.position.set(-GEO.pedalX, 0, GEO.crank);
    this.crank.add(this.pedalR, this.pedalL); mk(P.pedal, this.pedalR, "bike-pedal"); mk(P.pedal, this.pedalL, "bike-pedal");
    g.add(this.saddle); mk(P.saddle, this.saddle, "bike-saddle");
    this.kick.position.copy(KICK_AT); g.add(this.kick); mk(P.kick, this.kick, "bike-kick");
    // grips sit on the bar ends (frontParts: bc = headDir·0.07 + (0, 0.035, −0.075); grips at x ±0.26)
    const st = GEO.headDir.clone().multiplyScalar(0.07), bc = st.add(V(0, 0.035, -0.075));
    this.gripL.position.set(-0.26, bc.y + 0.037, bc.z + 0.048); this.gripR.position.set(0.26, bc.y + 0.037, bc.z + 0.048);
    this.front.add(this.gripL, this.gripR);
    this.saddle.add(this.seat); this.seat.position.set(0, 0.07, 0.01);
    this.setSaddle(this.saddleS);
    this.pose(0, Math.PI / 2, 0, 1);
  }
  /** Saddle height: clamp travel s (m) from the BB along the seat tube. */
  setSaddle(s: number) {
    this.saddleS = THREE.MathUtils.clamp(s, GEO.saddleMin, GEO.saddleMax);
    this.saddle.position.copy(GEO.bb).addScaledVector(GEO.seatDir, this.saddleS);
  }
  /** Wheel angle (rad, + rolls forward), crank angle (rad, right crank 0 = forward, + = pedalling), steer (rad, + left), kickstand 0..1. */
  pose(wheel: number, crank: number, steer: number, kick: number) {
    // forward roll: the top of the wheel moves toward −z → rotation about −x
    this.rearWheel.rotation.x = -wheel; this.frontWheel.rotation.x = -wheel;
    this.crank.rotation.x = -crank;
    // pedals stay level (a little toe-down at the back of the stroke)
    this.pedalR.rotation.x = crank - 0.15 * Math.sin(crank + 0.4); this.pedalL.rotation.x = crank - 0.15 * Math.sin(crank + Math.PI + 0.4);
    this.front.quaternion.setFromAxisAngle(GEO.headDir, steer);
    kickRot(this.kick.rotation, kick);
  }
  dispose() { this.group.removeFromParent(); }
}

/** Right pedal spindle (bike space) at crank angle φ (0 = forward, π/2 = bottom); the left one is φ + π. */
export function pedalAt(phi: number, side: -1 | 1, out: THREE.Vector3) {
  const a = side > 0 ? phi : phi + Math.PI;
  return out.set(side * GEO.pedalX, GEO.bb.y - Math.sin(a) * GEO.crank, GEO.bb.z - Math.cos(a) * GEO.crank);
}

/** The whole bike in its docked pose (upright, kickstand up, level pedals) merged into one geometry (cached per paint). */
const BAKED = new Map<number, THREE.BufferGeometry>();
export function bakedBike(paint = SHARE_PAINT): THREE.BufferGeometry {
  let g = BAKED.get(paint);
  if (g) return g;
  const r = new BikeRig(paint); r.pose(0, 0, 0, 0);
  r.group.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  r.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) parts.push(m.geometry.clone().applyMatrix4(m.matrixWorld)); });
  g = mergeGeometries(parts)!; for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  BAKED.set(paint, g);
  return g;
}

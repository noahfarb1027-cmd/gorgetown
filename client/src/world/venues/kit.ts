import * as THREE from "three";
import type { Terrain } from "../terrain";

/**
 * Shared kit for the bespoke outdoor athletic venues (venues/*.ts): a local frame per venue (field axes), a
 * vertex-coloured triangle soup builder (one draw call per venue for all untextured structure), canvas textures,
 * and the collision records the venue system answers floor / push-out queries with (see index.ts).
 */

/** Venue frame: local u (across the field, ≈east) / v (along it, ≈south) about centre (cx, cz), rotated by `rot`. */
export class Frame {
  readonly co: number; readonly si: number;
  constructor(public cx: number, public cz: number, public rot: number) { this.co = Math.cos(rot); this.si = Math.sin(rot); }
  wx(u: number, v: number) { return this.cx + u * this.co - v * this.si; }
  wz(u: number, v: number) { return this.cz + u * this.si + v * this.co; }
  /** World (x, z) → local [u, v]. */
  local(x: number, z: number): [number, number] { const dx = x - this.cx, dz = z - this.cz; return [dx * this.co + dz * this.si, -dx * this.si + dz * this.co]; }
  /** Place a group built in local (u → x, v → z) coordinates. */
  place(o: THREE.Object3D) { o.position.set(this.cx, 0, this.cz); o.rotation.y = -this.rot; return o; }
}

/** Walkable box (same contract as arch/surfaces.ts Surface): top y (ramp to y2 along local +hz), solid from y0. */
export interface VSurface { x: number; z: number; hx: number; hz: number; rot: number; y: number; y2?: number; y0: number; climb?: number;
  /** Stands against something at its local −hz face (never push the player that way): a tread with the next row behind. */
  nb?: boolean }
/** Solid box (hx/hz/rot) or post (r) occupying y0..y1. */
export interface VCollider { x: number; z: number; hx?: number; hz?: number; rot?: number; r?: number; y0: number; y1: number }

/** Collision sink a venue builder writes into, in local coordinates (converted through the frame). */
export class Phys {
  surfaces: VSurface[] = [];
  colliders: VCollider[] = [];
  constructor(public f: Frame) {}
  /**
   * Walkable step / platform spanning local u0..u1 × v0..v1. Its "back" (the side the player is never pushed toward)
   * is +u when `up` is +1 (stands rising away from the field toward +u), −u when −1; `up` 0 = a free platform.
   */
  step(u0: number, u1: number, v0: number, v1: number, top: number, y0: number, up = 1, climb?: number) {
    if (u1 - u0 < 0.05 || v1 - v0 < 0.05) return;
    const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, f = this.f;
    // local hz axis must point down-slope (toward −u when the stand rises toward +u): rot = frame + π/2 (+π if reversed)
    const rot = up >= 0 ? f.rot + Math.PI / 2 : f.rot - Math.PI / 2;
    this.surfaces.push({ x: f.wx(um, vm), z: f.wz(um, vm), hx: (v1 - v0) / 2, hz: (u1 - u0) / 2, rot, y: top, y0, climb, nb: up !== 0 });
  }
  /** Ramp along +v (top y at v0 → y2 at v1) — or along +u with `alongU`. */
  ramp(u0: number, u1: number, v0: number, v1: number, ya: number, yb: number, y0: number, alongU = false) {
    const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, f = this.f;
    // surfTop: y at local −hz → y2 at +hz. hz along (−sin rot, cos rot).
    if (alongU) this.surfaces.push({ x: f.wx(um, vm), z: f.wz(um, vm), hx: (v1 - v0) / 2, hz: (u1 - u0) / 2, rot: f.rot - Math.PI / 2, y: ya, y2: yb, y0 });
    else this.surfaces.push({ x: f.wx(um, vm), z: f.wz(um, vm), hx: (u1 - u0) / 2, hz: (v1 - v0) / 2, rot: f.rot, y: ya, y2: yb, y0 });
  }
  box(u0: number, u1: number, v0: number, v1: number, y0: number, y1: number) {
    const f = this.f, um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
    this.colliders.push({ x: f.wx(um, vm), z: f.wz(um, vm), hx: (u1 - u0) / 2, hz: (v1 - v0) / 2, rot: f.rot, y0, y1 });
  }
  /** Oriented box centred at local (u, v), half sizes along a local direction `ang` (radians from +u toward +v). */
  obox(u: number, v: number, hl: number, hw: number, ang: number, y0: number, y1: number) {
    const f = this.f;
    this.colliders.push({ x: f.wx(u, v), z: f.wz(u, v), hx: hl, hz: hw, rot: f.rot + ang, y0, y1 });
  }
  post(u: number, v: number, r: number, y0: number, y1: number) { this.colliders.push({ x: this.f.wx(u, v), z: this.f.wz(u, v), r, y0, y1 }); }
  /** Thin wall along a local polyline (fence): boxes of ≤ 4 m, with gaps where `gap(i)` (segment index) says so. */
  wall(pts: [number, number][], y0: number, y1: number, th = 0.12, gap?: (i: number) => boolean) {
    for (let i = 0; i + 1 < pts.length; i++) {
      if (gap?.(i)) continue;
      const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      const n = Math.ceil(L / 4), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        this.obox(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, L / n / 2, th, ang, y0, y1);
      }
    }
  }
}

const _c = new THREE.Color();
/** Non-indexed, vertex-coloured triangle soup in local coordinates (flat shaded). */
export class Soup {
  P: number[] = []; C: number[] = []; UV: number[] | null = null;
  constructor(withUV = false) { if (withUV) this.UV = []; }
  private col(c: THREE.ColorRepresentation) { _c.set(c); return _c; }
  tri(a: number[], b: number[], c: number[], color: THREE.ColorRepresentation, uv?: number[]) {
    const k = this.col(color);
    for (const p of [a, b, c]) { this.P.push(p[0], p[1], p[2]); this.C.push(k.r, k.g, k.b); }
    if (this.UV) { if (uv) this.UV.push(...uv); else this.UV.push(0, 0, 0, 0, 0, 0); }
  }
  /** Quad a-b-c-d (counter-clockwise seen from the front). */
  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.ColorRepresentation, uv?: number[]) {
    this.tri(a, b, c, color, uv ? [uv[0], uv[1], uv[2], uv[3], uv[4], uv[5]] : undefined);
    this.tri(a, c, d, color, uv ? [uv[0], uv[1], uv[4], uv[5], uv[6], uv[7]] : undefined);
  }
  /** Axis-aligned (in local frame) box u0..u1 × y0..y1 × v0..v1. `faces` mask skips bottom by default. */
  box(u0: number, u1: number, y0: number, y1: number, v0: number, v1: number, color: THREE.ColorRepresentation, bottom = false, top: THREE.ColorRepresentation = color) {
    const A = [u0, y0, v0], B = [u1, y0, v0], C = [u1, y0, v1], D = [u0, y0, v1];
    const E = [u0, y1, v0], F = [u1, y1, v0], G = [u1, y1, v1], H = [u0, y1, v1];
    this.quad(E, H, G, F, top); // top
    if (bottom) this.quad(A, B, C, D, color);
    this.quad(A, E, F, B, color); // −v
    this.quad(C, G, H, D, color); // +v
    this.quad(D, H, E, A, color); // −u
    this.quad(B, F, G, C, color); // +u
  }
  /** Box of size (lu, ly, lv) centred at (u, y, v), yawed by `ang` (radians, +u toward +v). */
  obox(u: number, y: number, v: number, lu: number, ly: number, lv: number, ang: number, color: THREE.ColorRepresentation, top?: THREE.ColorRepresentation) {
    const co = Math.cos(ang), si = Math.sin(ang), hu = lu / 2, hv = lv / 2;
    const p = (a: number, b: number, yy: number) => [u + a * co - b * si, yy, v + a * si + b * co];
    const y0 = y - ly / 2, y1 = y + ly / 2;
    const A = p(-hu, -hv, y0), B = p(hu, -hv, y0), C = p(hu, hv, y0), D = p(-hu, hv, y0);
    const E = p(-hu, -hv, y1), F = p(hu, -hv, y1), G = p(hu, hv, y1), H = p(-hu, hv, y1);
    this.quad(E, H, G, F, top ?? color); this.quad(A, E, F, B, color); this.quad(C, G, H, D, color); this.quad(D, H, E, A, color); this.quad(B, F, G, C, color);
  }
  /** Vertical cylinder (post, pole), `n` sides, from y0 to y1. */
  cyl(u: number, v: number, r0: number, r1: number, y0: number, y1: number, color: THREE.ColorRepresentation, n = 8) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
      this.quad([u + Math.cos(a) * r0, y0, v + Math.sin(a) * r0], [u + Math.cos(a) * r1, y1, v + Math.sin(a) * r1], [u + Math.cos(b) * r1, y1, v + Math.sin(b) * r1], [u + Math.cos(b) * r0, y0, v + Math.sin(b) * r0], color);
    }
  }
  /** Cylinder between two arbitrary points (rails, crossbars, braces). */
  tube(a: number[], b: number[], r: number, color: THREE.ColorRepresentation, n = 6) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const L = d.length(); if (L < 1e-4) return;
    d.divideScalar(L);
    const t = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const e1 = new THREE.Vector3().crossVectors(d, t).normalize(), e2 = new THREE.Vector3().crossVectors(d, e1);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const o0 = e1.clone().multiplyScalar(Math.cos(a0) * r).addScaledVector(e2, Math.sin(a0) * r);
      const o1 = e1.clone().multiplyScalar(Math.cos(a1) * r).addScaledVector(e2, Math.sin(a1) * r);
      this.quad([a[0] + o0.x, a[1] + o0.y, a[2] + o0.z], [b[0] + o0.x, b[1] + o0.y, b[2] + o0.z], [b[0] + o1.x, b[1] + o1.y, b[2] + o1.z], [a[0] + o1.x, a[1] + o1.y, a[2] + o1.z], color);
    }
  }
  /** Append another soup built in a sub-frame at local (u, v), turned by `ang` (its +u toward this +v). */
  append(o: Soup, u: number, v: number, ang: number) {
    const co = Math.cos(ang), si = Math.sin(ang);
    for (let i = 0; i < o.P.length; i += 3) { const a = o.P[i], b = o.P[i + 2]; this.P.push(u + a * co - b * si, o.P[i + 1], v + a * si + b * co); }
    for (const c of o.C) this.C.push(c);
    if (this.UV) { if (o.UV) for (const t of o.UV) this.UV.push(t); else for (let i = 0; i < o.P.length / 3; i++) this.UV.push(0, 0); }
  }
  get tris() { return this.P.length / 9; }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.C, 3));
    if (this.UV) g.setAttribute("uv", new THREE.Float32BufferAttribute(this.UV, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
  mesh(mat: THREE.Material, shadow = true): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(), mat);
    m.castShadow = shadow; m.receiveShadow = true;
    return m;
  }
}

// ── shared materials ──
export const MAT = {
  /** All untextured structure: concrete, steel, aluminium, brick, roof tile, paint — by vertex colour. */
  struct: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05, side: THREE.DoubleSide }),
  /** Metal by vertex colour (benches, rails, poles): a little sheen. */
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55, side: THREE.DoubleSide }),
  /** Light fixtures: glow at night (intensity driven by index.ts). */
  lamp: new THREE.MeshStandardMaterial({ color: "#d9d9d2", emissive: "#fff4d6", emissiveIntensity: 0, roughness: 0.3, metalness: 0.2 }),
};

let chainTex: THREE.Texture | null = null;
/** Chain-link fabric (alpha-tested), 1 m tile; repeat via UVs in metres. */
export function chainlinkMaterial(color = "#2b2d2c"): THREE.MeshStandardMaterial {
  if (!chainTex) {
    // No mipmaps: averaged mips put the wire's ~30 % cover over alphaTest and turn distant fences into solid sheets;
    // sampled unfiltered the fabric thins to a sparse sparkle with distance, as real chain link reads.
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d")!; g.clearRect(0, 0, 64, 64);
    g.strokeStyle = "#fff"; g.lineWidth = 1.6;
    for (let i = -64; i <= 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.stroke(); g.beginPath(); g.moveTo(i, 64); g.lineTo(i + 64, 0); g.stroke(); }
    chainTex = new THREE.CanvasTexture(c); chainTex.generateMipmaps = false; chainTex.minFilter = THREE.LinearFilter;
    chainTex.wrapS = chainTex.wrapT = THREE.RepeatWrapping;
  }
  return new THREE.MeshStandardMaterial({ color, alphaMap: chainTex, alphaTest: 0.45, transparent: false, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.6 });
}

/** Chain-link fence panels along a local polyline (u, v) standing on `ground`, `h` tall; UVs in metres (4 diamonds/m). */
export function fenceFabric(s: Soup, pts: [number, number][], ground: (u: number, v: number) => number, h: number, gap?: (i: number) => boolean, y0off = 0.05) {
  let run = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (gap?.(i)) { run += L; continue; }
    const ga = ground(a[0], a[1]) + y0off, gb = ground(b[0], b[1]) + y0off;
    s.quad([a[0], ga, a[1]], [b[0], gb, b[1]], [b[0], gb + h, b[1]], [a[0], ga + h, a[1]], "#ffffff", [run * 4, 0, (run + L) * 4, 0, (run + L) * 4, h * 4, run * 4, h * 4]);
    run += L;
  }
}
/** Posts + top rail for a fence along the same polyline, into a structure soup. */
export function fenceFrame(s: Soup, pts: [number, number][], ground: (u: number, v: number) => number, h: number, color = "#2b2d2c", gap?: (i: number) => boolean, spacing = 3) {
  for (let i = 0; i + 1 < pts.length; i++) {
    if (gap?.(i)) continue;
    const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(L / spacing));
    for (let k = 0; k <= n; k++) {
      const u = a[0] + (b[0] - a[0]) * (k / n), v = a[1] + (b[1] - a[1]) * (k / n), g = ground(u, v);
      s.cyl(u, v, 0.04, 0.04, g - 0.1, g + h + 0.05, color, 5);
    }
    s.tube([a[0], ground(a[0], a[1]) + h, a[1]], [b[0], ground(b[0], b[1]) + h, b[1]], 0.025, color, 4);
  }
}

/** Height function (local u, v → world y). */
export type Ground = (u: number, v: number) => number;

/**
 * Ground-hugging textured sheet over local u0..u1 × v0..v1 (grid of `step` m following `ground` + lift), UVs
 * 0..1 across the rectangle. `shape(u, v)` → false drops the cell (holes / non-rectangular fields).
 */
export function groundSheet(ground: Ground, u0: number, u1: number, v0: number, v1: number, step: number, lift: number, shape?: (u: number, v: number) => boolean): THREE.BufferGeometry {
  const nu = Math.max(1, Math.ceil((u1 - u0) / step)), nv = Math.max(1, Math.ceil((v1 - v0) / step));
  const P: number[] = [], UV: number[] = [], I: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = u0 + ((u1 - u0) * i) / nu, v = v0 + ((v1 - v0) * j) / nv;
    P.push(u, ground(u, v) + lift, v); UV.push(i / nu, 1 - j / nv);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    if (shape) { const u = u0 + ((u1 - u0) * (i + 0.5)) / nu, v = v0 + ((v1 - v0) * (j + 0.5)) / nv; if (!shape(u, v)) continue; }
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    I.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
/** Terrain under a frame as a local ground function. */
export function frameGround(f: Frame, t: Terrain): Ground { return (u, v) => t.heightAt(f.wx(u, v), f.wz(u, v)); }

/** Canvas painter over a local rectangle: metres → pixels. */
export class Paint {
  c: HTMLCanvasElement; g: CanvasRenderingContext2D; k: number;
  constructor(public u0: number, public u1: number, public v0: number, public v1: number, w: number, h: number) {
    this.c = document.createElement("canvas"); this.c.width = w; this.c.height = h;
    this.g = this.c.getContext("2d")!; this.k = w / (u1 - u0);
  }
  X(u: number) { return (u - this.u0) * this.k; }
  Y(v: number) { return (v - this.v0) * (this.c.height / (this.v1 - this.v0)); }
  rect(u0: number, v0: number, u1: number, v1: number, fill: string) { this.g.fillStyle = fill; this.g.fillRect(this.X(u0), this.Y(v0), this.X(u1) - this.X(u0), this.Y(v1) - this.Y(v0)); }
  line(a: [number, number], b: [number, number], w: number, stroke: string) { const g = this.g; g.strokeStyle = stroke; g.lineWidth = Math.max(1, w * this.k); g.beginPath(); g.moveTo(this.X(a[0]), this.Y(a[1])); g.lineTo(this.X(b[0]), this.Y(b[1])); g.stroke(); }
  circle(u: number, v: number, r: number, fill?: string, stroke?: string, w = 0.1) {
    const g = this.g; g.beginPath(); g.arc(this.X(u), this.Y(v), r * this.k, 0, Math.PI * 2);
    if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = Math.max(1, w * this.k); g.stroke(); }
  }
  /** Text centred at (u, v), `h` m tall glyphs, rotated (radians; 0 = reads along +u with tops toward −v). */
  text(s: string, u: number, v: number, h: number, rot: number, fill: string, font = "900 {px}px 'Arial Black', Impact, 'Helvetica Neue', sans-serif", wMax?: number) {
    const g = this.g; g.save(); g.translate(this.X(u), this.Y(v)); g.rotate(rot);
    const px = h * this.k * 1.32; g.font = font.replace("{px}", px.toFixed(1)); g.fillStyle = fill; g.textAlign = "center"; g.textBaseline = "middle";
    if (wMax) { const m = g.measureText(s).width; if (m > wMax * this.k) g.scale((wMax * this.k) / m, 1); }
    g.fillText(s, 0, 0); g.restore();
  }
  /** Subtle grain over everything painted so far. */
  grain(amount = 10, seed = 1) {
    const g = this.g, w = this.c.width, h = this.c.height, img = g.getImageData(0, 0, w, h), d = img.data;
    let s = seed * 9301 + 49297;
    for (let i = 0; i < d.length; i += 4) { s = (s * 9301 + 49297) % 233280; const n = (s / 233280 - 0.5) * amount; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(img, 0, 0);
  }
  texture(aniso = 8): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(this.c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  }
}

/** Material for a painted ground sheet: drawn over the terrain without z-fighting; glows a little when lit at night. */
export function sheetMaterial(map: THREE.Texture, alpha = false): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map, roughness: 0.92, metalness: 0, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, alphaTest: alpha ? 0.5 : 0, transparent: false,
  });
}

/** Steel lattice light tower with a bank of floodlights aimed at (tu, tv). Adds structure to `s`, heads to `lamp`. */
export function lightTower(s: Soup, lamp: Soup, u: number, v: number, g: number, h: number, tu: number, tv: number, rows = 3, cols = 4, steel = "#8a8f93") {
  s.cyl(u, v, 0.45, 0.28, g - 0.3, g + h, steel, 8);
  s.box(u - 0.7, u + 0.7, g - 0.3, g + 0.5, v - 0.7, v + 0.7, "#9b978e"); // footing
  const ang = Math.atan2(tv - v, tu - u), co = Math.cos(ang), si = Math.sin(ang), px = -si, pz = co;
  const W = cols * 0.9, H = rows * 0.85, cu = u + co * 0.6, cv = v + si * 0.6, top = g + h + 0.4;
  // frame: two horizontal bars per row
  for (let r = 0; r <= rows; r++) {
    const y = top + r * 0.85;
    s.tube([cu - px * W / 2, y, cv - pz * W / 2], [cu + px * W / 2, y, cv + pz * W / 2], 0.05, steel, 4);
  }
  s.tube([cu - px * W / 2, top, cv - pz * W / 2], [cu - px * W / 2, top + H, cv - pz * W / 2], 0.05, steel, 4);
  s.tube([cu + px * W / 2, top, cv + pz * W / 2], [cu + px * W / 2, top + H, cv + pz * W / 2], 0.05, steel, 4);
  s.tube([u, g + h, v], [cu, top, cv], 0.12, steel, 5);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const o = (c + 0.5) / cols - 0.5, y = top + 0.42 + r * 0.85;
    const x = cu + px * W * o + co * 0.15, z = cv + pz * W * o + si * 0.15;
    lamp.obox(x, y, z, 0.25, 0.6, 0.7, ang + Math.PI / 2, "#ffffff");
  }
}

/** Aluminium bleacher (stepped rows, bench planks, steel frame) rising from local v toward +v when dir = 1. */
export function bleacher(s: Soup, phys: Phys | null, u0: number, u1: number, v0: number, g: number, rows: number, dir: 1 | -1 = 1, depth = 0.75, rise = 0.32, alu = "#b9bec2", steel = "#6d7277") {
  for (let r = 0; r < rows; r++) {
    const a = v0 + dir * r * depth, b = a + dir * depth, top = g + 0.4 + r * rise;
    const va = Math.min(a, b), vb = Math.max(a, b);
    s.box(u0, u1, top - 0.05, top, va, vb, alu); // foot plank / deck
    const bv = dir > 0 ? vb - 0.2 : va + 0.2;
    s.box(u0, u1, top + 0.38, top + 0.43, bv - 0.15, bv + 0.15, alu); // seat plank
    s.box(u0, u1, top, top + rise, dir > 0 ? vb - 0.02 : va, dir > 0 ? vb : va + 0.02, "#8f9599"); // riser
    if (phys) phys.step(Math.min(u0, u1), Math.max(u0, u1), va, vb, top, g - 0.5, 0); // walkable decks
  }
  // steel frame under: rakers at each end and every ~4 m
  const n = Math.max(1, Math.round(Math.abs(u1 - u0) / 4));
  const vEnd = v0 + dir * rows * depth, hTop = g + 0.4 + (rows - 1) * rise;
  for (let k = 0; k <= n; k++) {
    const u = u0 + ((u1 - u0) * k) / n;
    s.tube([u, g, v0], [u, hTop, vEnd], 0.06, steel, 4);
    s.cyl(u, vEnd, 0.06, 0.06, g, hTop, steel, 4);
    s.tube([u, g, vEnd], [u, hTop * 0.5 + g * 0.5, v0 + dir * rows * depth * 0.5], 0.04, steel, 4);
  }
  // back + end rails
  s.tube([u0, hTop + 1.1, vEnd], [u1, hTop + 1.1, vEnd], 0.035, alu, 4);
  if (phys) phys.box(Math.min(u0, u1), Math.max(u0, u1), vEnd - 0.1, vEnd + 0.1, g - 1, hTop + 1.1);
}

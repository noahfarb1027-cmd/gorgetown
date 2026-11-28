/**
 * Interior geometry builder.
 * Everything static in a room is pushed into a handful of buckets (one per material → one draw call each) and lit
 * once, on the CPU, into two vertex-colour sets (day / night). The room is then drawn with unlit materials that
 * blend the two sets — no dynamic lights, no shadow maps, calm "architectural model" shading.
 */
import * as THREE from "three";
import { bakeCore } from "./bakecore";
import { runBake } from "./bakeworker";

export type V3 = [number, number, number];
export type RGB = [number, number, number];

export interface MatDef {
  key: string;
  /** Metres per texture tile for the automatic box projection (0 = no UVs needed). */
  uv: number;
  /** Does this material cast baked shadows / AO? (false for glass, railings, small bright things) */
  occlude: boolean;
  make: (uNight: { value: number }) => THREE.Material;
}

export interface BakeLight {
  p: V3;
  /** Linear RGB radiance scale by day and by night (already multiplied by intensity). */
  day: RGB;
  night: RGB;
  /** Distance at which the light has faded to nothing. */
  range: number;
  /** Source radius: softens the inverse-square peak. */
  size?: number;
  /** Optional aim direction (unit). With `cone` it is a spot; with `lambert` an area-like emitter (windows). */
  dir?: V3;
  cone?: number;
  lambert?: boolean;
  shadow?: boolean;
  /** 0..1: share of the light thrown downward (pendants, shades): surfaces level with or above the fixture get 1 − down. */
  down?: number;
}

export interface BakeOpts {
  ambDay: RGB;
  ambNight: RGB;
  /** AO reach in metres and strength 0..1. */
  aoDist: number;
  ao: number;
  /** Fraction of the mean direct light re-added everywhere as fake bounce. */
  bounce: number;
  /** Voxel size override (m). */
  cell?: number;
  quality: "high" | "low";
}

interface Bucket {
  mat: MatDef;
  pos: number[]; nor: number[]; uv: number[];
  cd: number[]; cn: number[]; fl: number[]; idx: number[];
}

const F_EMIT = 1, F_NOOCC = 2, F_NOAO = 4, F_KEEP = 8; // F_KEEP: an emitter whose colour the mood pass leaves alone

const _v = new THREE.Vector3(), _n = new THREE.Vector3();

export function hex(c: number | string): RGB {
  const col = new THREE.Color(c as THREE.ColorRepresentation); // sRGB in → linear out
  return [col.r, col.g, col.b];
}
export function mul(c: RGB, k: number): RGB { return [c[0] * k, c[1] * k, c[2] * k]; }
export function mix(a: RGB, b: RGB, t: number): RGB { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class Builder {
  /** Max edge length for subdividing large faces (vertex lighting resolution). */
  tess = 0.6;
  /** Multiplier on `tess` (a room over its triangle budget is rebuilt coarser). */
  tessK = 1;
  /** Albedo tint multiplied into baked light (linear RGB). */
  tint: RGB = [1, 1, 1];
  /** When set, vertices are self-lit with these colours instead of being baked. */
  emitDay: RGB | null = null;
  emitNight: RGB | null = null;
  /** Current emitters are coloured glass / signs, not lamps: the mood pass keeps their colour (no colour-temperature shift). */
  emitKeep = false;
  /** Current pieces cast baked shadows / AO. */
  occ = true;
  /** Current pieces receive AO. */
  recvAO = true;
  lights: BakeLight[] = [];
  buckets = new Map<string, Bucket>();
  /** Occupancy volume from the last bake (0/255 per voxel, x fastest), for the per-pixel volume AO. */
  vol: { data: Uint8Array; nx: number; ny: number; nz: number; x0: number; y0: number; z0: number; cell: number } | null = null;
  private m = new THREE.Matrix4();
  private stack: THREE.Matrix4[] = [];
  private ident = true;
  tris = 0;

  // ── transform stack ──
  push(m: THREE.Matrix4) { this.stack.push(this.m.clone()); this.m.multiply(m); this.ident = false; }
  pop() { this.m.copy(this.stack.pop()!); this.ident = this.stack.length === 0; }
  /** Run `fn` in a frame translated to (x,y,z) and rotated `ry` about +y. */
  at(x: number, y: number, z: number, ry: number, fn: () => void) {
    this.push(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z)); fn(); this.pop();
  }
  /** World position of a local point under the current transform. */
  world(x: number, y: number, z: number): V3 { _v.set(x, y, z).applyMatrix4(this.m); return [_v.x, _v.y, _v.z]; }
  /** Set tint from an sRGB hex; returns this for chaining. */
  color(c: number | string, k = 1) { this.tint = mul(hex(c), k); return this; }
  glow(day: RGB | null, night?: RGB, keep = false) { this.emitDay = day; this.emitNight = day ? night ?? day : null; this.emitKeep = !!day && keep; return this; }

  private bucket(mat: MatDef): Bucket {
    let b = this.buckets.get(mat.key);
    if (!b) { b = { mat, pos: [], nor: [], uv: [], cd: [], cn: [], fl: [], idx: [] }; this.buckets.set(mat.key, b); }
    return b;
  }

  private vert(b: Bucket, x: number, y: number, z: number, nx: number, ny: number, nz: number, u?: number, v?: number): number {
    const i = b.pos.length / 3;
    if (u === undefined) {
      const s = b.mat.uv || 1, ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      if (ay >= ax && ay >= az) { u = x / s; v = -z / s; } else if (ax >= az) { u = (nx > 0 ? -z : z) / s; v = y / s; } else { u = (nz > 0 ? x : -x) / s; v = y / s; }
    }
    if (!this.ident) {
      _v.set(x, y, z).applyMatrix4(this.m); _n.set(nx, ny, nz).transformDirection(this.m);
      b.pos.push(_v.x, _v.y, _v.z); b.nor.push(_n.x, _n.y, _n.z);
    } else { b.pos.push(x, y, z); b.nor.push(nx, ny, nz); }
    b.uv.push(u, v!);
    if (this.emitDay) { const d = this.emitDay, n = this.emitNight!; b.cd.push(d[0], d[1], d[2]); b.cn.push(n[0], n[1], n[2]); b.fl.push(F_EMIT | F_NOOCC | (this.emitKeep ? F_KEEP : 0)); }
    else { const t = this.tint; b.cd.push(t[0], t[1], t[2]); b.cn.push(t[0], t[1], t[2]); b.fl.push((this.occ && b.mat.occlude ? 0 : F_NOOCC) | (this.recvAO ? 0 : F_NOAO)); }
    return i;
  }

  /**
   * Parametric patch: (nu+1)×(nv+1) shared vertices. `f(u,v)` returns [x,y,z, nx,ny,nz] or with explicit uv
   * [x,y,z, nx,ny,nz, tu,tv]. Front face is where u×v points along the normal.
   */
  grid(mat: MatDef, nu: number, nv: number, f: (u: number, v: number) => number[], flip = false) {
    const b = this.bucket(mat), base = b.pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const r = f(i / nu, j / nv);
      this.vert(b, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]);
    }
    const w = nu + 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + i + j * w, c = a + 1, d = a + w, e = d + 1;
      if (flip) b.idx.push(a, e, c, a, d, e); else b.idx.push(a, c, e, a, e, d);
    }
    this.tris += nu * nv * 2;
  }

  /** Flat quad a→b→c→d, counter-clockwise seen from the front. Subdivided to `tess`. `uvr` = [u0,v0,u1,v1] explicit UVs. */
  quad(mat: MatDef, a: V3, b: V3, c: V3, d: V3, uvr?: number[], tess = this.tess * this.tessK) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const lu = Math.max(Math.hypot(ux, uy, uz), Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]));
    const lv = Math.max(Math.hypot(vx, vy, vz), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]));
    const nu = Math.min(160, Math.max(1, Math.ceil(lu / tess - 0.01))), nv = Math.min(160, Math.max(1, Math.ceil(lv / tess - 0.01)));
    this.grid(mat, nu, nv, (u, v) => {
      const p = (1 - u) * (1 - v), q = u * (1 - v), r = u * v, s = (1 - u) * v;
      const o = [a[0] * p + b[0] * q + c[0] * r + d[0] * s, a[1] * p + b[1] * q + c[1] * r + d[1] * s, a[2] * p + b[2] * q + c[2] * r + d[2] * s, nx, ny, nz];
      if (uvr) o.push(uvr[0] + (uvr[2] - uvr[0]) * u, uvr[1] + (uvr[3] - uvr[1]) * v);
      return o;
    });
  }

  tri(mat: MatDef, a: V3, b: V3, c: V3) {
    const bk = this.bucket(mat);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i = this.vert(bk, a[0], a[1], a[2], nx, ny, nz);
    this.vert(bk, b[0], b[1], b[2], nx, ny, nz); this.vert(bk, c[0], c[1], c[2], nx, ny, nz);
    bk.idx.push(i, i + 1, i + 2); this.tris++;
  }

  /** Axis-aligned box. `faces` picks sides: x/X = −x/+x, y/Y = bottom/top, z/Z = −z/+z. */
  box(mat: MatDef, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, faces = "xXyYzZ") {
    if (x0 > x1) [x0, x1] = [x1, x0]; if (y0 > y1) [y0, y1] = [y1, y0]; if (z0 > z1) [z0, z1] = [z1, z0];
    for (const f of faces) {
      if (f === "X") this.quad(mat, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
      else if (f === "x") this.quad(mat, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
      else if (f === "Y") this.quad(mat, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
      else if (f === "y") this.quad(mat, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
      else if (f === "Z") this.quad(mat, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
      else if (f === "z") this.quad(mat, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    }
  }
  /** Box by centre + size. */
  cbox(mat: MatDef, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, faces?: string) {
    this.box(mat, cx - sx / 2, cy - sy / 2, cz - sz / 2, cx + sx / 2, cy + sy / 2, cz + sz / 2, faces);
  }

  /** Rectangular-section member from p to q (w across, h along `up`). */
  beam(mat: MatDef, p: V3, q: V3, w: number, h: number, up: V3 = [0, 1, 0], faces = "xXyY") {
    const d = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]); const len = d.length(); if (len < 1e-5) return;
    d.divideScalar(len);
    const u = new THREE.Vector3(up[0], up[1], up[2]); if (Math.abs(u.dot(d)) > 0.999) u.set(1, 0, 0);
    const x = new THREE.Vector3().crossVectors(u, d).normalize(), y = new THREE.Vector3().crossVectors(d, x);
    this.push(new THREE.Matrix4().makeBasis(x, y, d).setPosition(p[0], p[1], p[2]));
    this.box(mat, -w / 2, -h / 2, 0, w / 2, h / 2, len, faces);
    this.pop();
  }

  /** Vertical (optionally tapered) cylinder/prism standing at (x,y,z). */
  cyl(mat: MatDef, x: number, y: number, z: number, r: number, h: number, seg = 12, o: { r1?: number; top?: boolean; bot?: boolean; smooth?: boolean; a0?: number; inside?: boolean } = {}) {
    const r1 = o.r1 ?? r, a0 = o.a0 ?? 0, smooth = o.smooth ?? seg >= 10;
    const nv = Math.max(1, Math.min(40, Math.ceil(h / Math.max(this.tess * this.tessK, 0.8))));
    const sl = (r - r1) / (h || 1), il = 1 / Math.hypot(1, sl), s = o.inside ? -1 : 1;
    if (smooth) {
      this.grid(mat, seg, nv, (u, v) => { const a = a0 + u * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), rr = r + (r1 - r) * v; return [x + c * rr, y + h * v, z - sn * rr, s * c * il, s * sl * il, -s * sn * il]; }, o.inside);
    } else {
      for (let i = 0; i < seg; i++) {
        const a = a0 + (i / seg) * Math.PI * 2, b = a0 + ((i + 1) / seg) * Math.PI * 2;
        const p0: V3 = [x + Math.cos(a) * r, y, z - Math.sin(a) * r], p1: V3 = [x + Math.cos(b) * r, y, z - Math.sin(b) * r];
        const p2: V3 = [x + Math.cos(b) * r1, y + h, z - Math.sin(b) * r1], p3: V3 = [x + Math.cos(a) * r1, y + h, z - Math.sin(a) * r1];
        if (o.inside) this.quad(mat, p1, p0, p3, p2); else this.quad(mat, p0, p1, p2, p3);
      }
    }
    const cap = (yy: number, rr: number, up: boolean) => {
      for (let i = 0; i < seg; i++) {
        const a = a0 + (i / seg) * Math.PI * 2, b = a0 + ((i + 1) / seg) * Math.PI * 2;
        const p0: V3 = [x + Math.cos(a) * rr, yy, z - Math.sin(a) * rr], p1: V3 = [x + Math.cos(b) * rr, yy, z - Math.sin(b) * rr];
        if (up) this.tri(mat, [x, yy, z], p0, p1); else this.tri(mat, [x, yy, z], p1, p0);
      }
    };
    if (o.top ?? true) cap(y + h, r1, !o.inside);
    if (o.bot) cap(y, r, !!o.inside);
  }

  /** Round member from p to q. */
  tube(mat: MatDef, p: V3, q: V3, r: number, seg = 8) {
    const d = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]); const len = d.length(); if (len < 1e-5) return; d.divideScalar(len);
    const qt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    this.push(new THREE.Matrix4().makeRotationFromQuaternion(qt).setPosition(p[0], p[1], p[2]));
    this.cyl(mat, 0, 0, 0, r, len, seg, { top: false, smooth: true }); this.pop();
  }

  /** Surface of revolution about +y at the local origin. Profile = [radius, y] pairs, bottom to top. */
  lathe(mat: MatDef, prof: [number, number][], seg = 16, smooth = true, inside = false) {
    const n = prof.length, s = inside ? -1 : 1;
    const nrm = (i: number): [number, number] => { const a = prof[Math.max(0, i - 1)], b = prof[Math.min(n - 1, i + 1)]; const dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l]; };
    if (smooth) {
      this.grid(mat, seg, n - 1, (u, v) => { const i = Math.round(v * (n - 1)), a = u * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), [nr, ny] = nrm(i); return [c * prof[i][0], prof[i][1], -sn * prof[i][0], s * c * nr, s * ny, -s * sn * nr]; }, inside);
    } else {
      for (let i = 0; i < n - 1; i++) {
        const a = prof[i], b = prof[i + 1], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1, nr = dy / l, ny = -dr / l;
        this.grid(mat, seg, 1, (u, v) => { const an = u * Math.PI * 2, c = Math.cos(an), sn = Math.sin(an), p = v ? b : a; return [c * p[0], p[1], -sn * p[0], s * c * nr, s * ny, -s * sn * nr]; }, inside);
      }
    }
  }

  /** Extrude a counter-clockwise polygon in the XY plane from z0 to z1. */
  extrude(mat: MatDef, pts: [number, number][], z0: number, z1: number, caps = "zZ", sides = true) {
    const n = pts.length;
    if (sides) for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; this.quad(mat, [p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1]); }
    if (caps) {
      const tr = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p[0], p[1])), []);
      for (const t of tr) {
        const a = pts[t[0]], b = pts[t[1]], c = pts[t[2]];
        if (caps.includes("Z")) this.tri(mat, [a[0], a[1], z1], [b[0], b[1], z1], [c[0], c[1], z1]);
        if (caps.includes("z")) this.tri(mat, [a[0], a[1], z0], [c[0], c[1], z0], [b[0], b[1], z0]);
      }
    }
  }

  /** Append an arbitrary non-indexed/indexed BufferGeometry (positions + normals) under the current transform. */
  geom(mat: MatDef, g: THREE.BufferGeometry) {
    const b = this.bucket(mat), p = g.getAttribute("position"), n = g.getAttribute("normal"), base = b.pos.length / 3;
    for (let i = 0; i < p.count; i++) this.vert(b, p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
    if (g.index) for (let i = 0; i < g.index.count; i++) b.idx.push(base + g.index.getX(i)); else for (let i = 0; i < p.count; i++) b.idx.push(base + i);
    this.tris += (g.index ? g.index.count : p.count) / 3;
  }

  light(l: BakeLight) { const p = this.world(l.p[0], l.p[1], l.p[2]); this.lights.push({ ...l, p }); }

  // ───────────────────────── bake ─────────────────────────
  /** Mean / median irradiance (linear luminance, before albedo) of the last bake, day and night. */
  irr = { day: 0, night: 0, medDay: 0, medNight: 0 };
  bake(o: BakeOpts) {
    const r = bakeCore([...this.buckets.values()], this.lights, o);
    if (r) { this.vol = r.vol; this.irr = r.irr; }
  }

  /**
   * bake() in the bake worker (bakeworker.ts): the main thread only copies the buckets out and the colours back.
   * Falls back to the in-place bake when the worker is unavailable. Results land exactly as if bake() had run.
   */
  async bakeAsync(o: BakeOpts): Promise<void> {
    const bs = [...this.buckets.values()];
    const r = await runBake(bs, this.lights, o);
    if (!r) { this.bake(o); return; }
    bs.forEach((b, i) => { const q = r.out[i]; for (let k = 0; k < q.cd.length; k++) { b.cd[k] = q.cd[k]; b.cn[k] = q.cn[k]; } });
    if (r.res) { this.vol = r.res.vol; this.irr = r.res.irr; }
  }

  /** Scale every baked (non-emissive) vertex colour: day by `d`, night by `n`. */
  scaleLit(d: number, n: number) {
    for (const b of this.buckets.values()) for (let i = 0; i < b.fl.length; i++) {
      if (b.fl[i] & F_EMIT) continue;
      for (let c = 0; c < 3; c++) { b.cd[i * 3 + c] *= d; b.cn[i * 3 + c] *= n; }
    }
  }
  /** Visit every vertex tint before the bake: fn(day rgb, night rgb, index, emissive, keep colour) mutating the arrays in place. */
  eachTint(fn: (cd: number[], cn: number[], i: number, emit: boolean, keep: boolean) => void) {
    for (const b of this.buckets.values()) for (let i = 0; i < b.fl.length; i++) fn(b.cd, b.cn, i * 3, !!(b.fl[i] & F_EMIT), !!(b.fl[i] & F_KEEP));
  }

  /** Build one mesh per bucket. */
  meshes(uNight: { value: number }): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const b of this.buckets.values()) {
      if (!b.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(b.nor, 3));
      if (b.mat.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute("color", new THREE.Float32BufferAttribute(b.cd, 3));
      g.setAttribute("colorN", new THREE.Float32BufferAttribute(b.cn, 3));
      const am = new Float32Array(b.fl.length); for (let i = 0; i < am.length; i++) am[i] = b.fl[i] & (F_EMIT | F_NOAO) ? 0 : 1;
      g.setAttribute("aoMask", new THREE.BufferAttribute(am, 1));
      g.setIndex(b.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      const m = new THREE.Mesh(g, b.mat.make(uNight));
      m.name = b.mat.key; m.matrixAutoUpdate = false; m.frustumCulled = false;
      if ((m.material as THREE.Material).transparent) m.renderOrder = 2;
      out.push(m);
    }
    this.buckets.clear();
    return out;
  }
}

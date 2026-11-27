import * as THREE from "three";
import type { RGB } from "./util";

/**
 * Growable vertex/index buffers for one material ("bucket" = one draw call).
 * Layout: position(3) normal(3) uv(2, metres) color(3, linear) aX(4, material-specific extras).
 *   walls/trim/roof aX = (height above local grade, depth below eave, snowCatch, unused)
 *   glass           aX = (window seed 0..1, glass kind, pane u, pane v)
 */
export class Bucket {
  // start small and double (far builds make thousands of short-lived buckets; 1024-vertex starts cost ~1 s of zeroing)
  pos = new Float32Array(3 * 64);
  nor = new Float32Array(3 * 64);
  uv = new Float32Array(2 * 64);
  col = new Float32Array(3 * 64);
  ax = new Float32Array(4 * 64);
  idx = new Uint32Array(6 * 64);
  nv = 0;
  ni = 0;
  constructor(public name: string) {}
  growV(extra: number) {
    const need = this.nv + extra;
    let cap = this.pos.length / 3;
    if (need <= cap) return;
    while (cap < need) cap *= 2;
    const g = (a: Float32Array, k: number) => { const n = new Float32Array(cap * k); n.set(a.subarray(0, this.nv * k)); return n; };
    this.pos = g(this.pos, 3); this.nor = g(this.nor, 3); this.uv = g(this.uv, 2); this.col = g(this.col, 3); this.ax = g(this.ax, 4);
  }
  growI(extra: number) {
    const need = this.ni + extra;
    let cap = this.idx.length;
    if (need <= cap) return;
    while (cap < need) cap *= 2;
    const n = new Uint32Array(cap);
    n.set(this.idx.subarray(0, this.ni));
    this.idx = n;
  }
  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos.slice(0, this.nv * 3), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(this.nor.slice(0, this.nv * 3), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(this.uv.slice(0, this.nv * 2), 2));
    g.setAttribute("color", new THREE.BufferAttribute(this.col.slice(0, this.nv * 3), 3));
    g.setAttribute("aX", new THREE.BufferAttribute(this.ax.slice(0, this.nv * 4), 4));
    g.setIndex(new THREE.BufferAttribute(this.nv > 65535 ? this.idx.slice(0, this.ni) : new Uint16Array(this.idx.subarray(0, this.ni)), 1));
    return g;
  }
}

/**
 * Emits geometry in an upright local frame: u along a wall (to the right when seen from outside), v = up (world y),
 * d = outward. (u, v, d) is right-handed, so polygons that are counter-clockwise in (u, v) face +d.
 */
export class MeshBuilder {
  buckets = new Map<string, Bucket>();
  // frame
  ox = 0; oy = 0; oz = 0; tx = 1; tz = 0; nx = 0; nz = 1;
  /** Added to u when deriving wall UVs so texture runs continuously around the perimeter. */
  uvU = 0;
  uvV = 0;
  // vertex state
  cr = 1; cg = 1; cb = 1;
  x0 = 20; x1 = 20; x2 = 0; x3 = 0;
  /** When set, aX.x/aX.y are computed per vertex as (v - gradeAt(u)), (eaveY - v). */
  aoGrade: ((u: number) => number) | null = null;
  aoEave = 1e4;
  /** Optional wall-top height as a function of u (overrides aoEave). */
  aoTop: ((u: number) => number) | null = null;

  bucket(name: string): Bucket {
    let b = this.buckets.get(name);
    if (!b) this.buckets.set(name, (b = new Bucket(name)));
    return b;
  }
  get triangles(): number {
    let n = 0;
    for (const b of this.buckets.values()) n += b.ni / 3;
    return n;
  }

  frame(ox: number, oy: number, oz: number, tx: number, tz: number) {
    this.ox = ox; this.oy = oy; this.oz = oz; this.tx = tx; this.tz = tz; this.nx = -tz; this.nz = tx;
    this.uvU = 0; this.uvV = 0;
  }
  /** Frame whose +d faces the given outward normal, with origin at (x, y, z). */
  frameFacing(x: number, y: number, z: number, nx: number, nz: number) {
    this.frame(x, y, z, nz, -nx);
  }
  identity(ox = 0, oy = 0, oz = 0) { this.frame(ox, oy, oz, 1, 0); }
  saveFrame(): number[] { return [this.ox, this.oy, this.oz, this.tx, this.tz, this.uvU, this.uvV]; }
  restoreFrame(f: number[]) { this.frame(f[0], f[1], f[2], f[3], f[4]); this.uvU = f[5]; this.uvV = f[6]; }
  /** Move the origin by local (u, v, d) keeping orientation. */
  shift(u: number, v: number, d: number) {
    this.ox += u * this.tx + d * this.nx; this.oy += v; this.oz += u * this.tz + d * this.nz;
  }
  /** Rotate the frame about its origin's vertical axis by `deg` (counter-clockwise seen from above = turning left). */
  rotate(deg: number) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const tx = this.tx * c + this.tz * s, tz = -this.tx * s + this.tz * c;
    this.tx = tx; this.tz = tz; this.nx = -tz; this.nz = tx;
  }
  wx(u: number, d: number) { return this.ox + u * this.tx + d * this.nx; }
  wz(u: number, d: number) { return this.oz + u * this.tz + d * this.nz; }

  color(c: RGB, k = 1) { this.cr = c[0] * k; this.cg = c[1] * k; this.cb = c[2] * k; }
  extra(a: number, b: number, c = 0, d = 0) { this.x0 = a; this.x1 = b; this.x2 = c; this.x3 = d; }
  noAO() { this.aoGrade = null; this.aoTop = null; this.x0 = 20; this.x1 = 20; this.x2 = 0; this.x3 = 0; }

  /** Local-frame vertex. Returns its index. */
  v(b: Bucket, u: number, v: number, d: number, nu: number, nv: number, nd: number, tu: number, tv: number): number {
    b.growV(1);
    const i = b.nv++;
    const p = i * 3;
    b.pos[p] = this.ox + u * this.tx + d * this.nx;
    b.pos[p + 1] = this.oy + v;
    b.pos[p + 2] = this.oz + u * this.tz + d * this.nz;
    b.nor[p] = nu * this.tx + nd * this.nx;
    b.nor[p + 1] = nv;
    b.nor[p + 2] = nu * this.tz + nd * this.nz;
    b.uv[i * 2] = tu; b.uv[i * 2 + 1] = tv;
    b.col[p] = this.cr; b.col[p + 1] = this.cg; b.col[p + 2] = this.cb;
    const q = i * 4;
    if (this.aoGrade) { b.ax[q] = this.oy + v - this.aoGrade(u); b.ax[q + 1] = (this.aoTop ? this.aoTop(u) : this.aoEave) - (this.oy + v); }
    else { b.ax[q] = this.x0; b.ax[q + 1] = this.x1; }
    b.ax[q + 2] = this.x2; b.ax[q + 3] = this.x3;
    return i;
  }
  /** World-space vertex (ignores the frame). */
  wv(b: Bucket, x: number, y: number, z: number, nx: number, ny: number, nz: number, tu: number, tv: number): number {
    b.growV(1);
    const i = b.nv++;
    const p = i * 3;
    b.pos[p] = x; b.pos[p + 1] = y; b.pos[p + 2] = z;
    b.nor[p] = nx; b.nor[p + 1] = ny; b.nor[p + 2] = nz;
    b.uv[i * 2] = tu; b.uv[i * 2 + 1] = tv;
    b.col[p] = this.cr; b.col[p + 1] = this.cg; b.col[p + 2] = this.cb;
    const q = i * 4;
    b.ax[q] = this.x0; b.ax[q + 1] = this.x1; b.ax[q + 2] = this.x2; b.ax[q + 3] = this.x3;
    return i;
  }
  tri(b: Bucket, i0: number, i1: number, i2: number) {
    b.growI(3);
    b.idx[b.ni++] = i0; b.idx[b.ni++] = i1; b.idx[b.ni++] = i2;
  }
  quadI(b: Bucket, i0: number, i1: number, i2: number, i3: number) {
    b.growI(6);
    const x = b.idx; let n = b.ni;
    x[n++] = i0; x[n++] = i1; x[n++] = i2; x[n++] = i0; x[n++] = i2; x[n++] = i3;
    b.ni = n;
  }

  /** Flat quad through 4 local points (counter-clockwise seen from its front). UVs picked from the dominant axis. */
  q(b: Bucket, u0: number, v0: number, d0: number, u1: number, v1: number, d1: number, u2: number, v2: number, d2: number, u3: number, v3: number, d3: number) {
    const ax = u1 - u0, ay = v1 - v0, az = d1 - d0, bx = u3 - u0, by = v3 - v0, bz = d3 - d0;
    let nu = ay * bz - az * by, nv = az * bx - ax * bz, nd = ax * by - ay * bx;
    let l = Math.hypot(nu, nv, nd);
    if (l < 1e-12) {
      const cx = u2 - u0, cy = v2 - v0, cz = d2 - d0;
      nu = ay * cz - az * cy; nv = az * cx - ax * cz; nd = ax * cy - ay * cx;
      l = Math.hypot(nu, nv, nd) || 1;
    }
    nu /= l; nv /= l; nd /= l;
    const an = Math.abs(nu), av = Math.abs(nv), ad = Math.abs(nd);
    const U = this.uvU, V = this.uvV;
    let i0, i1, i2, i3;
    if (ad >= an && ad >= av) {
      i0 = this.v(b, u0, v0, d0, nu, nv, nd, U + u0, V + v0); i1 = this.v(b, u1, v1, d1, nu, nv, nd, U + u1, V + v1);
      i2 = this.v(b, u2, v2, d2, nu, nv, nd, U + u2, V + v2); i3 = this.v(b, u3, v3, d3, nu, nv, nd, U + u3, V + v3);
    } else if (an >= av) {
      i0 = this.v(b, u0, v0, d0, nu, nv, nd, U + u0 - d0, V + v0); i1 = this.v(b, u1, v1, d1, nu, nv, nd, U + u1 - d1, V + v1);
      i2 = this.v(b, u2, v2, d2, nu, nv, nd, U + u2 - d2, V + v2); i3 = this.v(b, u3, v3, d3, nu, nv, nd, U + u3 - d3, V + v3);
    } else {
      i0 = this.v(b, u0, v0, d0, nu, nv, nd, U + u0, V + v0 - d0); i1 = this.v(b, u1, v1, d1, nu, nv, nd, U + u1, V + v1 - d1);
      i2 = this.v(b, u2, v2, d2, nu, nv, nd, U + u2, V + v2 - d2); i3 = this.v(b, u3, v3, d3, nu, nv, nd, U + u3, V + v3 - d3);
    }
    this.quadI(b, i0, i1, i2, i3);
  }
  t3(b: Bucket, u0: number, v0: number, d0: number, u1: number, v1: number, d1: number, u2: number, v2: number, d2: number) {
    const ax = u1 - u0, ay = v1 - v0, az = d1 - d0, bx = u2 - u0, by = v2 - v0, bz = d2 - d0;
    let nu = ay * bz - az * by, nv = az * bx - ax * bz, nd = ax * by - ay * bx;
    const l = Math.hypot(nu, nv, nd) || 1;
    nu /= l; nv /= l; nd /= l;
    const an = Math.abs(nu), av = Math.abs(nv), ad = Math.abs(nd);
    const U = this.uvU, V = this.uvV;
    const m = ad >= an && ad >= av ? 0 : an >= av ? 1 : 2;
    const tu = (u: number, d: number) => (m === 1 ? U + u - d : U + u);
    const tv = (v: number, d: number) => (m === 2 ? V + v - d : V + v);
    const i0 = this.v(b, u0, v0, d0, nu, nv, nd, tu(u0, d0), tv(v0, d0));
    const i1 = this.v(b, u1, v1, d1, nu, nv, nd, tu(u1, d1), tv(v1, d1));
    const i2 = this.v(b, u2, v2, d2, nu, nv, nd, tu(u2, d2), tv(v2, d2));
    this.tri(b, i0, i1, i2);
  }

  /** Rectangle at constant d. face = +1 faces outward (+d), -1 faces inward. */
  rect(b: Bucket, u0: number, v0: number, u1: number, v1: number, d: number, face = 1) {
    if (face > 0) this.q(b, u0, v0, d, u1, v0, d, u1, v1, d, u0, v1, d);
    else this.q(b, u1, v0, d, u0, v0, d, u0, v1, d, u1, v1, d);
  }

  /**
   * Axis-aligned box in the local frame. `mask` bits: 1 front(+d) 2 back(-d) 4 left(-u) 8 right(+u) 16 top(+v) 32 bottom(-v).
   * Bottom faces are toned darker (cheap baked occlusion).
   */
  box(b: Bucket, u0: number, u1: number, v0: number, v1: number, d0: number, d1: number, mask = 61) {
    if (mask & 1) this.q(b, u0, v0, d1, u1, v0, d1, u1, v1, d1, u0, v1, d1);
    if (mask & 2) this.q(b, u1, v0, d0, u0, v0, d0, u0, v1, d0, u1, v1, d0);
    if (mask & 4) this.q(b, u0, v0, d0, u0, v0, d1, u0, v1, d1, u0, v1, d0);
    if (mask & 8) this.q(b, u1, v0, d1, u1, v0, d0, u1, v1, d0, u1, v1, d1);
    if (mask & 16) this.q(b, u0, v1, d1, u1, v1, d1, u1, v1, d0, u0, v1, d0);
    if (mask & 32) {
      const r = this.cr, g = this.cg, bl = this.cb;
      this.cr *= 0.72; this.cg *= 0.72; this.cb *= 0.72;
      this.q(b, u0, v0, d0, u1, v0, d0, u1, v0, d1, u0, v0, d1);
      this.cr = r; this.cg = g; this.cb = bl;
    }
  }

  /** Convex polygon (u,v pairs, counter-clockwise seen from +d) at constant d. */
  fan(b: Bucket, pts: ArrayLike<number>, d: number, face = 1) {
    const n = pts.length / 2;
    if (n < 3) return;
    const base = b.nv;
    for (let i = 0; i < n; i++) this.v(b, pts[i * 2], pts[i * 2 + 1], d, 0, 0, face, this.uvU + pts[i * 2], this.uvV + pts[i * 2 + 1]);
    for (let i = 1; i < n - 1; i++) face > 0 ? this.tri(b, base, base + i, base + i + 1) : this.tri(b, base, base + i + 1, base + i);
  }

  /**
   * Extrude an outline (u,v pairs) between depths d0 and d1. For a counter-clockwise outline, `inward` = true makes
   * the faces look into the outline (window reveals); false makes them look outward (edges of a raised band).
   * Corners sharper than ~40° stay crisp; shallower ones (arc segments) are smooth-shaded.
   */
  extrude(b: Bucket, pts: ArrayLike<number>, closed: boolean, d0: number, d1: number, inward: boolean, i0 = 0, i1 = -1) {
    const n = pts.length / 2;
    const last = i1 < 0 ? (closed ? n : n - 1) : i1;
    const sgn = inward ? -1 : 1;
    let run = 0;
    // edge normals
    const en = (i: number): [number, number] => {
      const a = ((i % n) + n) % n, c = (a + 1) % n;
      const du = pts[c * 2] - pts[a * 2], dv = pts[c * 2 + 1] - pts[a * 2 + 1];
      const l = Math.hypot(du, dv) || 1;
      return [(sgn * dv) / l, (-sgn * du) / l];
    };
    const lo = Math.min(d0, d1), hi = Math.max(d0, d1);
    for (let i = i0; i < last; i++) {
      const a = i % n, c = (i + 1) % n;
      const ua = pts[a * 2], va = pts[a * 2 + 1], uc = pts[c * 2], vc = pts[c * 2 + 1];
      const len = Math.hypot(uc - ua, vc - va);
      if (len < 1e-5) continue;
      const [nu, nv] = en(i);
      let n0u = nu, n0v = nv, n1u = nu, n1v = nv;
      if (closed || i > 0) { const [pu, pv] = en(i - 1); if (pu * nu + pv * nv > 0.76) { n0u = pu + nu; n0v = pv + nv; const l = Math.hypot(n0u, n0v); n0u /= l; n0v /= l; } }
      if (closed || i < n - 2) { const [qu, qv] = en(i + 1); if (qu * nu + qv * nv > 0.76) { n1u = qu + nu; n1v = qv + nv; const l = Math.hypot(n1u, n1v); n1u /= l; n1v /= l; } }
      const tu0 = this.uvU + run, tu1 = this.uvU + run + len;
      // order so that the face normal matches (nu, nv)
      const A = this.v(b, ua, va, lo, n0u, n0v, 0, tu0, this.uvV + lo);
      const B = this.v(b, uc, vc, lo, n1u, n1v, 0, tu1, this.uvV + lo);
      const C = this.v(b, uc, vc, hi, n1u, n1v, 0, tu1, this.uvV + hi);
      const D = this.v(b, ua, va, hi, n0u, n0v, 0, tu0, this.uvV + hi);
      // edge dir (du,dv,0) x depth (0,0,1) = (dv, -du, 0) → matches outward (sgn=+1) for A,B,C,D
      if (inward) this.quadI(b, B, A, D, C); else this.quadI(b, A, B, C, D);
      run += len;
    }
  }

  /** Flat band between two outlines with the same point count, at depth d (inner listed first). */
  band(b: Bucket, inner: ArrayLike<number>, outer: ArrayLike<number>, closed: boolean, d: number, face = 1) {
    const n = inner.length / 2;
    const base = b.nv;
    for (let i = 0; i < n; i++) {
      this.v(b, inner[i * 2], inner[i * 2 + 1], d, 0, 0, face, this.uvU + inner[i * 2], this.uvV + inner[i * 2 + 1]);
      this.v(b, outer[i * 2], outer[i * 2 + 1], d, 0, 0, face, this.uvU + outer[i * 2], this.uvV + outer[i * 2 + 1]);
    }
    const m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const a = base + i * 2, c = base + ((i + 1) % n) * 2;
      // inner(a) → inner(c) is counter-clockwise; outer lies outside
      if (face > 0) this.quadI(b, a, a + 1, c + 1, c); else this.quadI(b, a, c, c + 1, a + 1);
    }
  }

  /**
   * Surface of revolution about the vertical axis through local (cu, cd). `prof` = [r, v, r, v, …] from bottom to top.
   * Smooth around the axis; profile corners sharper than ~35° are split. `a0..a1` in radians (0 = +d, increasing toward +u).
   */
  lathe(b: Bucket, cu: number, cd: number, prof: ArrayLike<number>, segs: number, a0 = 0, a1 = Math.PI * 2, uvScale = 1) {
    const np = prof.length / 2;
    const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
    for (let j = 0; j < np - 1; j++) {
      const r0 = prof[j * 2], v0 = prof[j * 2 + 1], r1 = prof[j * 2 + 2], v1 = prof[j * 2 + 3];
      const dr = r1 - r0, dv = v1 - v0;
      const sl = Math.hypot(dr, dv);
      if (sl < 1e-6) continue;
      // profile normal (pointing away from the axis for a rising profile)
      let pnr = dv / sl, pnv = -dr / sl;
      let n0r = pnr, n0v = pnv, n1r = pnr, n1v = pnv;
      if (j > 0) {
        const er = r0 - prof[j * 2 - 2], ev = v0 - prof[j * 2 - 1], el = Math.hypot(er, ev) || 1;
        const qr = ev / el, qv = -er / el;
        if (qr * pnr + qv * pnv > 0.82) { n0r = qr + pnr; n0v = qv + pnv; const l = Math.hypot(n0r, n0v); n0r /= l; n0v /= l; }
      }
      if (j < np - 2) {
        const er = prof[j * 2 + 4] - r1, ev = prof[j * 2 + 5] - v1, el = Math.hypot(er, ev) || 1;
        const qr = ev / el, qv = -er / el;
        if (qr * pnr + qv * pnv > 0.82) { n1r = qr + pnr; n1v = qv + pnv; const l = Math.hypot(n1r, n1v); n1r /= l; n1v /= l; }
      }
      const base = b.nv;
      const rm = Math.max(r0, r1, 0.05);
      for (let s = 0; s <= segs; s++) {
        const a = a0 + ((a1 - a0) * s) / segs, sn = Math.sin(a), cs = Math.cos(a);
        const tu = this.uvU + a * rm * uvScale;
        this.v(b, cu + sn * r0, v0, cd + cs * r0, sn * n0r, n0v, cs * n0r, tu, this.uvV + v0);
        this.v(b, cu + sn * r1, v1, cd + cs * r1, sn * n1r, n1v, cs * n1r, tu, this.uvV + v0 + sl);
      }
      for (let s = 0; s < segs; s++) {
        const a = base + s * 2, c = base + s * 2 + 2;
        if (r0 < 1e-5) this.tri(b, a, c + 1, a + 1);
        else if (r1 < 1e-5) this.tri(b, a, c, a + 1);
        else this.quadI(b, a, c, c + 1, a + 1);
      }
      void full; void pnr; void pnv;
    }
  }

  /** Horizontal disc (cap) at height v. face +1 = up. */
  disc(b: Bucket, cu: number, cd: number, r: number, v: number, segs: number, face = 1) {
    const base = b.nv;
    this.v(b, cu, v, cd, 0, face, 0, this.uvU + cu, this.uvV + cd);
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2, u = cu + Math.sin(a) * r, d = cd + Math.cos(a) * r;
      this.v(b, u, v, d, 0, face, 0, this.uvU + u, this.uvV + d);
    }
    for (let s = 0; s < segs; s++) face > 0 ? this.tri(b, base, base + 1 + s, base + 2 + s) : this.tri(b, base, base + 2 + s, base + 1 + s);
  }

  /**
   * Sweep a 2D profile [out, up, out, up, …] along a path of nodes. Each node: local (u, v, d) position plus a
   * horizontal mitre vector (mu, md) that `out` is multiplied by. Faces are flat per profile segment.
   * `tones` optionally gives a brightness multiplier per profile segment.
   */
  sweep(b: Bucket, nodes: ArrayLike<number>, closed: boolean, prof: ArrayLike<number>, tones?: ArrayLike<number>, caps = false) {
    const nn = nodes.length / 5, np = prof.length / 2;
    const segN = closed ? nn : nn - 1;
    const r = this.cr, g = this.cg, bl = this.cb;
    for (let j = 0; j < np - 1; j++) {
      const o0 = prof[j * 2], h0 = prof[j * 2 + 1], o1 = prof[j * 2 + 2], h1 = prof[j * 2 + 3];
      if (Math.abs(o1 - o0) + Math.abs(h1 - h0) < 1e-6) continue;
      if (tones) { const k = tones[j] ?? 1; this.cr = r * k; this.cg = g * k; this.cb = bl * k; }
      for (let i = 0; i < segN; i++) {
        const a = i * 5, c = ((i + 1) % nn) * 5;
        const au = nodes[a], av = nodes[a + 1], ad = nodes[a + 2], amu = nodes[a + 3], amd = nodes[a + 4];
        const cu = nodes[c], cv = nodes[c + 1], cd = nodes[c + 2], cmu = nodes[c + 3], cmd = nodes[c + 4];
        this.q(b,
          au + amu * o0, av + h0, ad + amd * o0,
          cu + cmu * o0, cv + h0, cd + cmd * o0,
          cu + cmu * o1, cv + h1, cd + cmd * o1,
          au + amu * o1, av + h1, ad + amd * o1);
      }
    }
    this.cr = r; this.cg = g; this.cb = bl;
    if (caps && !closed && np >= 3) {
      for (const end of [0, nn - 1]) {
        const a = end * 5;
        const base = b.nv;
        const o = end === 0 ? nn > 1 ? 1 : 0 : nn - 2;
        // direction of path at this end (pointing out of the sweep)
        let du = nodes[a] - nodes[o * 5], dd = nodes[a + 2] - nodes[o * 5 + 2];
        const l = Math.hypot(du, dd) || 1; du /= l; dd /= l;
        for (let j = 0; j < np; j++) {
          const out = prof[j * 2], up = prof[j * 2 + 1];
          this.v(b, nodes[a] + nodes[a + 3] * out, nodes[a + 1] + up, nodes[a + 2] + nodes[a + 4] * out, du, 0, dd, this.uvU + out, this.uvV + up);
        }
        for (let j = 1; j < np - 1; j++) end === 0 ? this.tri(b, base, base + j, base + j + 1) : this.tri(b, base, base + j + 1, base + j);
      }
    }
  }
}

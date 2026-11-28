import * as THREE from "three";

/**
 * What the player can't walk through, read off the near building's own rendered meshes: every steep triangle is
 * scanned into 0.2 m columns, each holding the centroid of the surface in it and a 0.1 m-slice bitmask of the
 * heights it covers (12.8 m above the building's lowest grade). Collision then matches what is drawn — bay windows,
 * apses, porches, cheek walls, balustrades, railings, terrace walls — without each feature declaring a collider.
 */
export interface PackedSolid { base: number; keys: Float64Array; vals: Int32Array; sx: Float64Array; sz: Float64Array; sn: Int32Array; bits: Int32Array; box: [number, number, number, number] }

export class SolidMap {
  static readonly C = 0.2; static readonly SL = 0.1; static readonly W = 4;
  private idx = new Map<number, number>();
  sx: number[] = []; sz: number[] = []; sn: number[] = []; bits: number[] = [];
  minX = Infinity; minZ = Infinity; maxX = -Infinity; maxZ = -Infinity;
  constructor(public base: number) {}
  static key(i: number, j: number) { return (i + 32768) * 65536 + (j + 32768); }
  cellAt(i: number, j: number) { return this.idx.get(SolidMap.key(i, j)); }
  get size() { return this.sn.length; }
  mark(x: number, z: number, y0: number, y1: number) {
    const i = Math.floor(x / SolidMap.C), j = Math.floor(z / SolidMap.C), k = SolidMap.key(i, j);
    let c = this.idx.get(k);
    if (c === undefined) { c = this.sn.length; this.idx.set(k, c); this.sx.push(0); this.sz.push(0); this.sn.push(0); this.bits.push(0, 0, 0, 0); }
    this.sx[c] += x; this.sz[c] += z; this.sn[c]++;
    const a = Math.max(0, Math.floor((y0 - this.base) / SolidMap.SL)), b = Math.min(127, Math.floor((y1 - this.base) / SolidMap.SL));
    for (let s = a; s <= b; s++) this.bits[c * 4 + (s >> 5)] |= 1 << (s & 31);
    if (x < this.minX) this.minX = x; if (x > this.maxX) this.maxX = x; if (z < this.minZ) this.minZ = z; if (z > this.maxZ) this.maxZ = z;
  }
  /** Does cell c have geometry anywhere in [ya, yb]? */
  hits(c: number, ya: number, yb: number): boolean {
    const a = Math.max(0, Math.floor((ya - this.base) / SolidMap.SL)), b = Math.min(127, Math.floor((yb - this.base) / SolidMap.SL));
    if (a > b) return false;
    for (let w = a >> 5; w <= b >> 5; w++) {
      const lo = w === a >> 5 ? a & 31 : 0, hi = w === b >> 5 ? b & 31 : 31;
      const m = hi === 31 ? (~0 << lo) : ((1 << (hi + 1)) - 1) & (~0 << lo);
      if (this.bits[c * 4 + w] & m) return true;
    }
    return false;
  }

  /** Typed-array form for postMessage (the near-build worker makes solid maps off the main thread). */
  pack(): PackedSolid {
    const keys = new Float64Array(this.idx.size), vals = new Int32Array(this.idx.size);
    let i = 0; for (const [k, v] of this.idx) { keys[i] = k; vals[i] = v; i++; }
    return { base: this.base, keys, vals, sx: Float64Array.from(this.sx), sz: Float64Array.from(this.sz), sn: Int32Array.from(this.sn), bits: Int32Array.from(this.bits), box: [this.minX, this.minZ, this.maxX, this.maxZ] };
  }
  static unpack(p: PackedSolid): SolidMap {
    const m = new SolidMap(p.base);
    for (let i = 0; i < p.keys.length; i++) m.idx.set(p.keys[i], p.vals[i]);
    m.sx = Array.from(p.sx); m.sz = Array.from(p.sz); m.sn = Array.from(p.sn); m.bits = Array.from(p.bits);
    [m.minX, m.minZ, m.maxX, m.maxZ] = p.box;
    return m;
  }

  static fromGroup(group: THREE.Object3D, base: number, yMax: number): SolidMap {
    const it = SolidMap.build(group, base, yMax);
    for (;;) { const r = it.next(); if (r.done) return r.value; }
  }

  /** fromGroup in slices: yields every few hundred triangles so the caller can stop at its frame budget. */
  static *build(group: THREE.Object3D, base: number, yMax: number): Generator<void, SolidMap, void> {
    const m = new SolidMap(base), top = Math.min(yMax, base + 12.8);
    const A = new THREE.Vector3(), B = new THREE.Vector3(), Cv = new THREE.Vector3(), N = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    const P = [A, B, Cv];
    group.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    group.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh && mesh.name !== "shadow" && mesh.name !== "shadow-far" && mesh.visible && mesh.geometry.attributes.position) meshes.push(mesh); });
    const I4 = new THREE.Matrix4();
    for (const mesh of meshes) {
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const ix = mesh.geometry.index, n = ix ? ix.count : pos.count, mw = mesh.matrixWorld, ident = mw.equals(I4);
      for (let t = 0; t + 2 < n; t += 3) {
        if (t % 600 === 597) yield;
        for (let k = 0; k < 3; k++) { const v = ix ? ix.getX(t + k) : t + k; P[k].fromBufferAttribute(pos, v); if (!ident) P[k].applyMatrix4(mw); }
        const ylo = Math.min(A.y, B.y, Cv.y), yhi = Math.max(A.y, B.y, Cv.y);
        if (yhi < base || ylo > top || yhi - ylo < 0.02) continue;
        e1.subVectors(B, A); e2.subVectors(Cv, A); N.crossVectors(e1, e2);
        const L = N.length(); if (L < 1e-8) continue;
        if (Math.abs(N.y) / L > 0.6) continue; // flat-ish: floors, treads, roofs, soffits
        // horizontal tangent of the plane; parametrise the triangle by s along it and y
        let hx = -N.z, hz = N.x; const hl = Math.hypot(hx, hz); hx /= hl; hz /= hl;
        const s = P.map((p) => p.x * hx + p.z * hz);
        const s0 = Math.min(s[0], s[1], s[2]), s1 = Math.max(s[0], s[1], s[2]);
        const ns = Math.max(1, Math.ceil((s1 - s0) / 0.08));
        for (let q = 0; q <= ns; q++) {
          const sq = s0 + ((s1 - s0) * q) / ns;
          // vertical extent of the triangle along s = sq (edges crossing it)
          let lo = Infinity, hi = -Infinity, xs = 0, zs = 0, nh = 0;
          for (let k = 0; k < 3; k++) {
            const a = P[k], b = P[(k + 1) % 3], sa = s[k], sb = s[(k + 1) % 3];
            if ((sq < Math.min(sa, sb) - 1e-6) || (sq > Math.max(sa, sb) + 1e-6)) continue;
            const f = Math.abs(sb - sa) < 1e-6 ? 0.5 : (sq - sa) / (sb - sa);
            const y = a.y + (b.y - a.y) * f; lo = Math.min(lo, y); hi = Math.max(hi, y);
            xs += a.x + (b.x - a.x) * f; zs += a.z + (b.z - a.z) * f; nh++;
            if (Math.abs(sb - sa) < 1e-6) { lo = Math.min(lo, a.y, b.y); hi = Math.max(hi, a.y, b.y); }
          }
          if (!nh || hi < base || lo > top) continue;
          m.mark(xs / nh, zs / nh, lo, hi);
        }
      }
    }
    return m;
  }
}

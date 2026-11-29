/**
 * Decoders for the pre-compressed campus buffers (*.enc.bin, written by scripts/encode_campus.mjs; format in
 * docs/WORLD_FORMAT.md). Every file is gzip(tag + payload): the CDN serves .bin as application/octet-stream, which
 * Vercel does not compress, so the files carry their own compression and are unpacked with DecompressionStream.
 * Lossless against the 16-bit packed files (pack_campus.py): the decoded arrays are bit-identical to what the packed
 * path computes. Pure functions (no DOM, no imports, erasable TypeScript only): run in bindecode.worker.ts, and by the encoder's self-check.
 *
 *   SHL1  building shells: per-building vertex dedupe + delta-coded new positions, index stream vs next-new vertex
 *   TER1  heightmap: uint16 heights, 2-D (left + up − up-left) predictor residuals, zigzag, byte planes
 *   BLD1  buildings2.json: the same records (deep-equal, same key order), geometry as fixed-point integer deltas
 *   SHF4  any 4-byte-element buffer, byte-shuffled (all byte 0s, then all byte 1s…) for gzip
 *   RAW0  the original bytes
 */

export type Decoded =
  | { tag: "SHL1"; pos: Float32Array<ArrayBuffer>; idx: Uint32Array<ArrayBuffer>; vn: Uint32Array<ArrayBuffer>; inn: Uint32Array<ArrayBuffer> }
  | { tag: "TER1"; heights: Float32Array<ArrayBuffer>; cols: number; rows: number }
  | { tag: "BLD1"; file: { buildings: Record<string, unknown>[] } & Record<string, unknown> }
  | { tag: "SHF4" | "RAW0"; bytes: ArrayBuffer };

export const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

export async function gunzip(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

class Reader {
  o = 0;
  readonly b: Uint8Array;
  readonly v: DataView;
  constructor(b: Uint8Array) { this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u32() { const x = this.v.getUint32(this.o, true); this.o += 4; return x; }
  i32() { const x = this.v.getInt32(this.o, true); this.o += 4; return x; }
  f64() { const x = this.v.getFloat64(this.o, true); this.o += 8; return x; }
  tag() { const t = String.fromCharCode(this.b[this.o], this.b[this.o + 1], this.b[this.o + 2], this.b[this.o + 3]); this.o += 4; return t; }
  /** A length-prefixed stream (u32 byte length). */
  stream() { const n = this.u32(); const s = this.b.subarray(this.o, this.o + n); this.o += n; return s; }
}

/** LEB128 varints → values. */
function varints(s: Uint8Array, n: number): Uint32Array<ArrayBuffer> {
  const out = new Uint32Array(n);
  let o = 0;
  for (let i = 0; i < n; i++) {
    let x = 0, sh = 0, c: number;
    do { c = s[o++]; x |= (c & 127) << sh; sh += 7; } while (c & 128);
    out[i] = x >>> 0;
  }
  return out;
}
/** uint16 values stored as two byte planes (all low bytes, then all high bytes). */
function planes16(s: Uint8Array, n: number): Uint16Array<ArrayBuffer> {
  const out = new Uint16Array(n);
  for (let i = 0; i < n; i++) out[i] = s[i] | (s[n + i] << 8);
  return out;
}
const unzz = (u: number) => (u >>> 1) ^ -(u & 1);

function decodeShells(r: Reader): Decoded {
  const nb = r.u32(), nv = r.u32(), ni = r.u32();
  const vn = new Uint32Array(nb), inn = new Uint32Array(nb), org = new Int32Array(nb * 3);
  for (let k = 0; k < nb; k++) { vn[k] = r.u32(); inn[k] = r.u32(); }
  for (let k = 0; k < nb * 3; k++) org[k] = r.i32();
  const nU = r.u32(), nXZ = r.u32(), nY = r.u32();
  const refs = varints(r.stream(), nv), xzr = varints(r.stream(), nU), dxz = planes16(r.stream(), nXZ * 2);
  const yr = varints(r.stream(), nU), dy = planes16(r.stream(), nY), ic = varints(r.stream(), ni);
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  // per building: the unique positions (int16 cm) in first-seen order, their distinct xz pairs and distinct ys
  const ux = new Int32Array(nv), uy = new Int32Array(nv), uz = new Int32Array(nv), qx = new Int32Array(nv), qz = new Int32Array(nv), qy = new Int32Array(nv);
  let v = 0, iU = 0, iXZ = 0, iY = 0, ii = 0;
  for (let k = 0; k < nb; k++) {
    const ox = org[k * 3], oy = org[k * 3 + 1], oz = org[k * 3 + 2];
    let U = 0, UXZ = 0, UY = 0, px = 0, pz = 0, py = 0;
    for (let e = v + vn[k]; v < e; v++) {
      const ref = refs[v];
      let x: number, y: number, z: number;
      if (ref) { const h = U - ref; x = ux[h]; y = uy[h]; z = uz[h]; }
      else {
        const a = xzr[iU];
        if (a) { const h = UXZ - a; x = qx[h]; z = qz[h]; }
        else { x = px + unzz(dxz[iXZ]); z = pz + unzz(dxz[nXZ + iXZ]); iXZ++; px = x; pz = z; qx[UXZ] = x; qz[UXZ] = z; UXZ++; }
        const b = yr[iU];
        if (b) y = qy[UY - b];
        else { y = py + unzz(dy[iY++]); py = y; qy[UY++] = y; }
        iU++;
        ux[U] = x; uy[U] = y; uz[U] = z; U++;
      }
      // exactly the packed path's arithmetic (buildings.ts): origin + centimetres / 100, in doubles, then float32
      pos[v * 3] = ox + x / 100; pos[v * 3 + 1] = oy + y / 100; pos[v * 3 + 2] = oz + z / 100;
    }
    let mx = -1;
    for (let e = ii + inn[k]; ii < e; ii++) { const a = mx + 1 - unzz(ic[ii]); idx[ii] = a; if (a > mx) mx = a; }
  }
  return { tag: "SHL1", pos, idx, vn, inn };
}

function decodeTerrain(r: Reader): Decoded {
  const cols = r.u32(), rows = r.u32(), min = r.f64(), scale = r.f64();
  const n = cols * rows, res = planes16(r.stream(), n), t = new Uint16Array(n), heights = new Float32Array(n);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x;
    const p = x && y ? t[i - 1] + t[i - cols] - t[i - cols - 1] : x ? t[i - 1] : y ? t[i - cols] : 0;
    t[i] = (p + unzz(res[i])) & 0xffff;
    heights[i] = min + t[i] * scale; // exactly the packed path's arithmetic (terrain.ts)
  }
  return { tag: "TER1", heights, cols, rows };
}

/**
 * BLD1 — buildings2.json, lossless (encode_campus.mjs checks JSON.stringify(decoded) === JSON.stringify(source)).
 * Header (JSON): the file's other keys, key-order templates for records and roofs, and the scalar columns: each record
 * key / roof key is either a numeric column (fixed point: value = int / scale, exactly the double JSON.parse gives for
 * the 2–3 decimal source text; optionally delta-coded) or, if not representable, a JSON array of its values. Geometry
 * streams (zigzag LEB128): lengths; ring + hole + rim x and z as fixed-point deltas from the previous new point; rim
 * point codes (0 new xz, 1 = the next unused ring / hole vertex, 2 = same xz as the previous rim point); rim y deltas;
 * grade deltas.
 */
interface BldCol { k: string; json?: unknown[]; s?: number; d?: 0 | 1; n?: number; nz?: number[] }
/** nz: ascending positions (in that stream) of values that are −0 in the source (no integer gives −0). */
interface BldHead { file: Record<string, unknown>; tpl: string[][]; rtpl: string[][]; cols: BldCol[]; rcols: BldCol[]; xz: number; y: number; g: number; counts: number[]; nz: { x: number[]; z: number[]; y: number[]; g: number[] } }
interface NegZ { a: number[]; i: number }
const negz = (q: NegZ, at: number, v: number) => (q.i < q.a.length && q.a[q.i] === at ? (q.i++, -0) : v);

function decodeBuildings(r: Reader): Decoded {
  const head = JSON.parse(new TextDecoder().decode(r.stream())) as BldHead;
  const [nT, nL, nX, nC, nY, nG] = head.counts;
  const tpl = varints(r.stream(), nT), len = varints(r.stream(), nL), dx = varints(r.stream(), nX), dz = varints(r.stream(), nX);
  const codes = r.stream().slice(0, nC), dy = varints(r.stream(), nY), dg = varints(r.stream(), nG);
  const column = (c: BldCol): unknown[] => {
    if (c.json) return c.json;
    const u = varints(r.stream(), c.n!), out = new Array<number>(c.n!), q: NegZ = { a: c.nz ?? [], i: 0 };
    let p = 0;
    for (let i = 0; i < c.n!; i++) { const k = c.d ? (p += unzz(u[i])) : unzz(u[i]); out[i] = negz(q, i, k / c.s!); }
    return out;
  };
  const cols = head.cols.map((c) => ({ k: c.k, v: column(c), i: 0 })), rcols = head.rcols.map((c) => ({ k: c.k, v: column(c), i: 0 }));
  const byK = new Map(cols.map((c) => [c.k, c])), rbyK = new Map(rcols.map((c) => [c.k, c]));
  const XZ = head.xz, Y = head.y, G = head.g;
  let iT = 0, iL = 0, iX = 0, iC = 0, iY = 0, iG = 0, px = 0, pz = 0, py = 0, pg = 0;
  const NX: NegZ = { a: head.nz.x, i: 0 }, NZ: NegZ = { a: head.nz.z, i: 0 }, NY: NegZ = { a: head.nz.y, i: 0 }, NG: NegZ = { a: head.nz.g, i: 0 };
  const newXZ = (): [number, number] => { px += unzz(dx[iX]); pz += unzz(dz[iX]); const p: [number, number] = [negz(NX, iX, px / XZ), negz(NZ, iX, pz / XZ)]; iX++; return p; };
  const pts = (n: number): [number, number][] => {
    const a = new Array<[number, number]>(n);
    for (let i = 0; i < n; i++) a[i] = newXZ();
    return a;
  };
  const rim = (n: number, ref: [number, number][]): [number, number, number][] => {
    const a = new Array<[number, number, number]>(n);
    let j = 0, x = 0, z = 0;
    for (let i = 0; i < n; i++) {
      const c = codes[iC++];
      if (c === 1) { x = ref[j][0]; z = ref[j][1]; j++; }
      else if (c === 0) [x, z] = newXZ();
      py += unzz(dy[iY]);
      a[i] = [x, z, negz(NY, iY, py / Y)]; iY++;
    }
    return a;
  };
  const nb = len[iL++], buildings = new Array<Record<string, unknown>>(nb);
  for (let b = 0; b < nb; b++) {
    const keys = head.tpl[tpl[iT++]];
    const rec: Record<string, unknown> = {};
    for (const k of keys) rec[k] = undefined; // key order as in the source
    let ring: [number, number][] = [], holes: [number, number][][] = [];
    if ("ring" in rec) rec.ring = ring = pts(len[iL++]);
    if ("grade" in rec) { const n = len[iL++], g = new Array<number>(n); for (let i = 0; i < n; i++) { pg += unzz(dg[iG]); g[i] = negz(NG, iG, pg / G); iG++; } rec.grade = g; }
    if ("holes" in rec) { const n = len[iL++]; holes = []; for (let h = 0; h < n; h++) holes.push(pts(len[iL++])); rec.holes = holes; }
    if ("rim" in rec) rec.rim = rim(len[iL++], ring);
    if ("holeRims" in rec) { const n = len[iL++], hr: [number, number, number][][] = []; for (let h = 0; h < n; h++) hr.push(rim(len[iL++], holes[h] ?? [])); rec.holeRims = hr; }
    if ("roof" in rec) {
      const roof: Record<string, unknown> = {};
      for (const k of head.rtpl[tpl[iT++]]) { const c = rbyK.get(k)!; roof[k] = c.v[c.i++]; }
      rec.roof = roof;
    }
    for (const k of keys) { const c = byK.get(k); if (c) rec[k] = c.v[c.i++]; }
    buildings[b] = rec;
  }
  const file = head.file as { buildings: Record<string, unknown>[] } & Record<string, unknown>;
  file.buildings = buildings; // (the header keeps the key's place: "buildings": null)
  return { tag: "BLD1", file };
}

function unshuffle4(s: Uint8Array): ArrayBuffer {
  const n = s.length >> 2, out = new Uint8Array(s.length);
  for (let i = 0; i < n; i++) { out[i * 4] = s[i]; out[i * 4 + 1] = s[n + i]; out[i * 4 + 2] = s[2 * n + i]; out[i * 4 + 3] = s[3 * n + i]; }
  return out.buffer;
}

/** Decode an *.enc.bin payload (already gunzipped). */
export function decodePayload(b: Uint8Array): Decoded {
  const r = new Reader(b), tag = r.tag();
  if (tag === "SHL1") return decodeShells(r);
  if (tag === "TER1") return decodeTerrain(r);
  if (tag === "BLD1") return decodeBuildings(r);
  if (tag === "SHF4") return { tag, bytes: unshuffle4(r.stream()) };
  if (tag === "RAW0") return { tag, bytes: r.stream().slice().buffer };
  throw new Error(`unknown campus encoding ${JSON.stringify(tag)}`);
}

/** Buffers a decoded result owns (to transfer from the worker). */
export function transferables(d: Decoded): ArrayBuffer[] {
  if (d.tag === "SHL1") return [d.pos.buffer, d.idx.buffer, d.vn.buffer, d.inn.buffer];
  if (d.tag === "TER1") return [d.heights.buffer];
  if (d.tag === "BLD1") return []; // plain objects: structured-cloned
  return [d.bytes];
}

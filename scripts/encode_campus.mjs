#!/usr/bin/env node
// Pre-compressed campus buffers for the CDN (run by pack_campus.py after it writes the 16-bit packed files).
// Vercel only compresses an allowlist of MIME types and .bin is application/octet-stream (not on it), so the big
// buffers are shipped already compressed: gzip(tag + payload), unpacked in a worker (client/src/world/bindecode.ts).
//   shells.pos16.bin + shells.idx16.bin + pack.json origins -> shells.enc.bin    (SHL1)
//   terrain.u16.bin + pack.json terrain                      -> terrain.enc.bin   (TER1)
//   buildings2.json                                          -> buildings2.enc.bin (BLD1: same records, fixed-point geometry)
//   trees.bin                                                -> trees.enc.bin     (RAW0: gzip only)
//   backdrop/terrain.bin                                     -> backdrop/terrain.enc.bin (SHF4: byte-shuffled float32)
// Lossless: after writing, every file is decoded with the client's own decoder (campusenc.ts) and compared with what
// the packed / raw path computes; any difference fails the run.
// usage: node --experimental-strip-types scripts/encode_campus.mjs [campusDir] [--check]
//   --check: write nothing; fail if any *.enc.bin on disk is stale (its payload differs from what the sources give
//   now — e.g. trees.bin rebuilt without re-running pack_campus.py). scripts/qa/budget.mjs runs this.
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import { fileURLToPath } from "node:url";
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHECK = process.argv.includes("--check");
const D = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? path.join(ROOT, "client/public/campus");
const { decodePayload, gunzip } = await import(path.join(ROOT, "client/src/world/campusenc.ts"));

const zz = (d) => ((d << 1) ^ (d >> 31)) >>> 0;
const tag = (t) => Buffer.from(t, "ascii");
const u32 = (...xs) => { const b = Buffer.alloc(4 * xs.length); xs.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };
const i32s = (xs) => { const b = Buffer.alloc(4 * xs.length); xs.forEach((x, i) => b.writeInt32LE(x, i * 4)); return b; };
const f64 = (x) => { const b = Buffer.alloc(8); b.writeDoubleLE(x); return b; };
const stream = (b) => Buffer.concat([u32(b.length), b]);
const varints = (xs) => { const o = []; for (let x of xs) { while (x >= 128) { o.push((x & 127) | 128); x >>>= 7; } o.push(x); } return Buffer.from(o); };
const planes16 = (xs) => { const n = xs.length, o = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) { o[i] = xs[i] & 255; o[n + i] = (xs[i] >> 8) & 255; } return o; };
const read = (f, T) => { const b = fs.readFileSync(path.join(D, f)); return new T(b.buffer, b.byteOffset, b.byteLength / T.BYTES_PER_ELEMENT); };
let stale = 0;
const write = (f, payload) => {
  if (CHECK) {
    const cur = fs.existsSync(path.join(D, f)) ? zlib.gunzipSync(fs.readFileSync(path.join(D, f))) : null;
    if (!cur || !cur.equals(payload)) { stale++; console.error(`✗ ${f} is stale or missing: run python3 scripts/pack_campus.py`); }
    return fs.existsSync(path.join(D, f)) ? fs.readFileSync(path.join(D, f)) : zlib.gzipSync(payload);
  }
  const z = zlib.gzipSync(payload, { level: 9 }); fs.writeFileSync(path.join(D, f), z); return z;
};
const kb = (n) => (n / 1024).toFixed(0).padStart(6) + " KB";
let bad = 0;
const check = (name, ok) => { if (!ok) { bad++; console.error(`✗ ${name}: decoded data differs`); } };

const pack = JSON.parse(fs.readFileSync(path.join(D, "pack.json")));
const B = JSON.parse(fs.readFileSync(path.join(D, "buildings2.json"))).buildings;

// ── shells
{
  const p = read("shells.pos16.bin", Int16Array), idx = read("shells.idx16.bin", Uint16Array);
  if (pack.origins.length !== B.length) throw new Error("pack.json origins do not match buildings2.json: re-run pack_campus.py");
  const vn = [], inn = [], refs = [], xzr = [], dx = [], dz = [], yr = [], dy = [], ic = [];
  let v = 0, ii = 0;
  for (const b of B) {
    const r = b.roof ?? {}, n = r.vn ?? 0, m = r.in ?? 0;
    if (n && (r.v0 !== v || r.i0 !== ii)) throw new Error(`shell slices are not contiguous at ${b.id}`);
    vn.push(n); inn.push(m);
    const seen = new Map(), seenXZ = new Map(), seenY = new Map();
    let U = 0, UXZ = 0, UY = 0, px = 0, pz = 0, py = 0;
    for (const e = v + n; v < e; v++) {
      const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2], k = (x + 40000) * 1e10 + (y + 40000) * 1e5 + (z + 40000);
      const h = seen.get(k);
      if (h !== undefined) { refs.push(U - h); continue; }
      refs.push(0); seen.set(k, U++);
      const kxz = (x + 40000) * 1e5 + (z + 40000), hx = seenXZ.get(kxz);
      if (hx !== undefined) xzr.push(UXZ - hx); else { xzr.push(0); seenXZ.set(kxz, UXZ++); dx.push(zz(x - px)); dz.push(zz(z - pz)); px = x; pz = z; }
      const hy = seenY.get(y);
      if (hy !== undefined) yr.push(UY - hy); else { yr.push(0); seenY.set(y, UY++); dy.push(zz(y - py)); py = y; }
    }
    let mx = -1;
    for (const e = ii + m; ii < e; ii++) { const a = idx[ii]; ic.push(zz(mx + 1 - a)); if (a > mx) mx = a; }
  }
  if (v !== p.length / 3 || ii !== idx.length) throw new Error("shell slices do not cover the buffers");
  const head = Buffer.concat([tag("SHL1"), u32(B.length, v, ii), u32(...vn.flatMap((n, k) => [n, inn[k]])), i32s(pack.origins.flat()), u32(xzr.length, dx.length, dy.length)]);
  const z = write("shells.enc.bin", Buffer.concat([head, stream(varints(refs)), stream(varints(xzr)), stream(planes16(dx.concat(dz))), stream(varints(yr)), stream(planes16(dy)), stream(varints(ic))]));
  // self-check against the packed path (buildings.ts)
  const d = decodePayload(await gunzip(z));
  const ref = new Float32Array(p.length); let o = 0;
  B.forEach((b, k) => { const q = pack.origins[k]; for (let e = o + (b.roof?.vn ?? 0) * 3; o < e; o += 3) { ref[o] = q[0] + p[o] / 100; ref[o + 1] = q[1] + p[o + 1] / 100; ref[o + 2] = q[2] + p[o + 2] / 100; } });
  check("shells.pos", d.pos.length === ref.length && d.pos.every((x, i) => Object.is(x, ref[i])));
  check("shells.idx", d.idx.length === idx.length && d.idx.every((x, i) => x === idx[i]));
  console.log(`shells.enc.bin   ${kb(z.length)}  (packed: ${kb(fs.statSync(path.join(D, "shells.pos16.bin")).size + fs.statSync(path.join(D, "shells.idx16.bin")).size)} raw)`);
}

// ── terrain
{
  const meta = JSON.parse(fs.readFileSync(path.join(D, "terrain.json"))), t = read("terrain.u16.bin", Uint16Array);
  const W = meta.cols, H = meta.rows, res = new Uint16Array(t.length);
  if (W * H !== t.length) throw new Error("terrain.u16.bin does not match terrain.json");
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, p = x && y ? t[i - 1] + t[i - W] - t[i - W - 1] : x ? t[i - 1] : y ? t[i - W] : 0;
    res[i] = zz(((t[i] - p) << 16) >> 16) & 0xffff; // residual mod 2^16, as int16
  }
  const z = write("terrain.enc.bin", Buffer.concat([tag("TER1"), u32(W, H), f64(pack.terrain.min), f64(pack.terrain.scale), stream(planes16(res))]));
  const d = decodePayload(await gunzip(z));
  check("terrain", d.heights.length === t.length && d.heights.every((h, i) => Object.is(h, Math.fround(pack.terrain.min + t[i] * pack.terrain.scale))));
  console.log(`terrain.enc.bin  ${kb(z.length)}  (packed: ${kb(t.byteLength)} raw)`);
}

// ── buildings2.json (BLD1; format in campusenc.ts decodeBuildings). Exactness: a value v is stored as the integer
// k = round(v · s) only if k / s === v (the double JSON.parse gives for the source text), else the column stays JSON.
{
  const src = fs.readFileSync(path.join(D, "buildings2.json"), "utf8"), file = JSON.parse(src);
  const GEOM = new Set(["ring", "grade", "rim", "holes", "holeRims", "roof"]);
  const zs = (d) => { if (!Number.isSafeInteger(d) || Math.abs(d) >= 2 ** 30) throw new Error(`buildings2: delta ${d} out of range`); return d >= 0 ? 2 * d : -2 * d - 1; };
  const scaleOf = (vals) => {
    for (const sc of [1, 10, 100, 1000, 10000]) if (vals.every((v) => typeof v === "number" && Object.is(Math.round(v * sc) / sc, v) && Math.abs(v * sc) < 2 ** 29)) return sc;
    return 0;
  };
  const tplIdx = (list, keys) => { const k = JSON.stringify(keys); let i = list.findIndex((t) => JSON.stringify(t) === k); if (i < 0) { i = list.length; list.push(keys); } return i; };
  const tpl = [], rtpl = [], T = [], L = [file.buildings.length], X = [], Z = [], C = [], Y = [], G = [];
  const colVals = new Map(), rcolVals = new Map();
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  // fixed-point scales for the geometry (the coarsest exact one per stream)
  const xzs = [], ys = [], gs = [];
  for (const b of file.buildings) {
    for (const p of b.ring ?? []) xzs.push(p[0], p[1]);
    for (const h of b.holes ?? []) for (const p of h) xzs.push(p[0], p[1]);
    for (const r of [b.rim ?? [], ...(b.holeRims ?? [])]) for (const p of r) { xzs.push(p[0], p[1]); ys.push(p[2]); }
    for (const g of b.grade ?? []) gs.push(g);
  }
  const XZ = scaleOf(xzs), YS = scaleOf(ys), GS = scaleOf(gs);
  if (!XZ || !YS || !GS) throw new Error(`buildings2: geometry not fixed-point representable (xz ${XZ}, y ${YS}, grade ${GS})`);
  let px = 0, pz = 0, py = 0, pg = 0;
  const nz = { x: [], z: [], y: [], g: [] }; // positions of −0 values (see campusenc.ts)
  const newXZ = (p) => { const x = Math.round(p[0] * XZ), z = Math.round(p[1] * XZ); if (Object.is(p[0], -0)) nz.x.push(X.length); if (Object.is(p[1], -0)) nz.z.push(X.length); X.push(zs(x - px)); Z.push(zs(z - pz)); px = x; pz = z; };
  const pts = (a) => { L.push(a.length); for (const p of a) { if (p.length !== 2) throw new Error("buildings2: ring point is not [x, z]"); newXZ(p); } };
  const rim = (a, ref) => {
    L.push(a.length); let j = 0, lx = NaN, lz = NaN;
    for (const p of a) {
      if (p.length !== 3) throw new Error("buildings2: rim point is not [x, z, y]");
      if (j < ref.length && Object.is(p[0], ref[j][0]) && Object.is(p[1], ref[j][1])) { C.push(1); j++; }
      else if (Object.is(p[0], lx) && Object.is(p[1], lz)) C.push(2);
      else { C.push(0); newXZ(p); }
      lx = p[0]; lz = p[1];
      const y = Math.round(p[2] * YS); if (Object.is(p[2], -0)) nz.y.push(Y.length); Y.push(zs(y - py)); py = y;
    }
  };
  for (const b of file.buildings) {
    const keys = Object.keys(b); T.push(tplIdx(tpl, keys));
    if ("ring" in b) pts(b.ring);
    if ("grade" in b) { L.push(b.grade.length); for (const v of b.grade) { const g = Math.round(v * GS); if (Object.is(v, -0)) nz.g.push(G.length); G.push(zs(g - pg)); pg = g; } }
    if ("holes" in b) { L.push(b.holes.length); for (const h of b.holes) pts(h); }
    if ("rim" in b) rim(b.rim, b.ring ?? []);
    if ("holeRims" in b) { L.push(b.holeRims.length); b.holeRims.forEach((h, i) => rim(h, b.holes?.[i] ?? [])); }
    if ("roof" in b) { const rk = Object.keys(b.roof); T.push(tplIdx(rtpl, rk)); for (const k of rk) push(rcolVals, k, b.roof[k]); }
    for (const k of keys) if (!GEOM.has(k)) push(colVals, k, b[k]);
  }
  const numStreams = [];
  const cols = (m) => [...m].map(([k, vals]) => {
    const sc = scaleOf(vals);
    if (!sc) return { k, json: vals };
    const q = vals.map((v) => Math.round(v * sc)), raw = q.map((v) => zs(v)), del = q.map((v, i) => zs(v - (i ? q[i - 1] : 0)));
    const d = varints(del).length < varints(raw).length ? 1 : 0;
    numStreams.push(stream(varints(d ? del : raw)));
    const negs = vals.flatMap((v, i) => (Object.is(v, -0) ? [i] : []));
    return { k, s: sc, d, n: vals.length, ...(negs.length ? { nz: negs } : {}) };
  });
  const head = { file: { ...file, buildings: null }, tpl, rtpl, cols: cols(colVals), rcols: cols(rcolVals), xz: XZ, y: YS, g: GS, nz, counts: [T.length, L.length, X.length, C.length, Y.length, G.length] };
  const z = write("buildings2.enc.bin", Buffer.concat([tag("BLD1"), stream(Buffer.from(JSON.stringify(head))), stream(varints(T)), stream(varints(L)), stream(varints(X)), stream(varints(Z)), stream(Buffer.from(C)), stream(varints(Y)), stream(varints(G)), ...numStreams]));
  const d = decodePayload(await gunzip(z));
  // deep equality: same keys in the same order, numbers Object.is-identical (−0 included), same strings / nulls
  const same = (a, b) => {
    if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return Object.is(a, b);
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a), kb2 = Object.keys(b);
    return ka.length === kb2.length && ka.every((k, i) => k === kb2[i] && same(a[k], b[k]));
  };
  check("buildings2", same(d.file, file));
  console.log(`buildings2.enc.bin ${kb(z.length)}  (json: ${kb(zlib.gzipSync(src, { level: 9 }).length)} gzip, ${kb(src.length)} raw)`);
}

// ── deferred buffers: generic gzip (trees: float32 records; backdrop: float32 heightmap, byte-shuffled first)
for (const [src, dst, shuffle] of [["trees.bin", "trees.enc.bin", false], ["backdrop/terrain.bin", "backdrop/terrain.enc.bin", true]]) {
  if (!fs.existsSync(path.join(D, src))) continue;
  const raw = fs.readFileSync(path.join(D, src));
  let body = raw;
  if (shuffle) { const n = raw.length >> 2; body = Buffer.alloc(raw.length); for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) body[c * n + i] = raw[i * 4 + c]; }
  const z = write(dst, Buffer.concat([tag(shuffle ? "SHF4" : "RAW0"), stream(body)]));
  const d = decodePayload(await gunzip(z));
  check(dst, Buffer.from(d.bytes).equals(raw));
  console.log(`${dst.padEnd(16)} ${kb(z.length)}  (raw: ${kb(raw.length)})`);
}
if (bad || stale) process.exit(1);
console.log(CHECK ? "encoded files are up to date and lossless" : "lossless: every encoded file decodes to the packed / raw data exactly");

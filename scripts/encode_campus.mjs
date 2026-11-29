#!/usr/bin/env node
// Pre-compressed campus buffers for the CDN (run by pack_campus.py after it writes the 16-bit packed files).
// Vercel only compresses an allowlist of MIME types and .bin is application/octet-stream (not on it), so the big
// buffers are shipped already compressed: gzip(tag + payload), unpacked in a worker (client/src/world/bindecode.ts).
//   shells.pos16.bin + shells.idx16.bin + pack.json origins -> shells.enc.bin    (SHL1)
//   terrain.u16.bin + pack.json terrain                      -> terrain.enc.bin   (TER1)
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

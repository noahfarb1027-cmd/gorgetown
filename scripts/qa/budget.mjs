#!/usr/bin/env node
// Payload budget gate for a production build (client/dist). Fails (exit 1) over budget.
// First-visit critical path = JS/CSS entry + the campus files the world awaits before the first frame + the landing
// backdrop (first paint). Sizes are what goes over the wire from Vercel: types on its compression allowlist (JSON,
// JS, CSS) count gzipped; .bin (application/octet-stream) and images count as stored — Vercel does not compress them,
// which is why the big buffers ship pre-compressed (*.enc.bin, scripts/pack_campus.py).
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const dist = process.argv[2] ?? "client/dist";
const gz = (f) => zlib.gzipSync(fs.readFileSync(f), { level: 9 }).length;
const wire = (f) => (/\.(json|js|css|html|svg|txt)$/.test(f) ? gz(f) : fs.statSync(f).size);
const kb = (n) => (n / 1024).toFixed(0) + " KB";
const assets = fs.readdirSync(path.join(dist, "assets")).map((f) => path.join(dist, "assets", f));
const entry = assets.filter((f) => /index-.*\.(js|css)$/.test(f));
const C = (f) => path.join(dist, "campus", f);
const has = (f) => fs.existsSync(C(f));
// what the client fetches before the first playable frame (world.ts load(): terrain, ground, buildings + shells,
// styles/places/props, collectibles; all started at once at bundle start, world/prefetch.ts), taking the first format that
// exists, as the client does
const pick = (...alts) => alts.find((a) => a.every(has)) ?? [];
const critical = [
  "terrain.json", ...pick(["terrain.enc.bin"], ["pack.json", "terrain.u16.bin"], ["terrain.bin"]),
  ...pick(["buildings2.enc.bin"], ["buildings2.json"]), ...pick(["shells.enc.bin"], ["pack.json", "shells.pos16.bin", "shells.idx16.bin"], ["shells.pos.bin", "shells.idx.bin"]),
  "styles.json", "places.json", "props.json", "ground/manifest.json", "collectibles.json",
  // the road / path network and its profiles: world/paths.ts grades the terrain with them before anything is built
  "ground/roads.json", "ground/paths_h.json", "ground/paths_h.bin", "water.json",
].filter((f, i, a) => a.indexOf(f) === i && has(f)).map(C);
const tw = (f) => (has(f.replace(/\.png$/, ".webp")) ? f.replace(/\.png$/, ".webp") : f);
const tiles = fs.readdirSync(C("ground")).filter((f) => /^[ab]_\d+_\d+\.png$/.test(f)).map((f) => C(tw("ground/" + f)));
const tileAvg = tiles.reduce((s, f) => s + fs.statSync(f).size, 0) / Math.max(1, tiles.length);
const far = has("ground/preview_full.png") ? C(tw("ground/preview_full.png")) : null;
const land = path.join(dist, "landing");
const backs = fs.existsSync(land) ? fs.readdirSync(land).filter((f) => /\.(webp|jpg)$/.test(f)).map((f) => path.join(land, f)) : [];
const backMax = backs.reduce((m, f) => Math.max(m, fs.statSync(f).size), 0);
const rows = [
  ["JS+CSS entry (gzip)", entry.reduce((s, f) => s + gz(f), 0), 900 * 1024],
  ["Campus data before first frame (wire)", critical.reduce((s, f) => s + wire(f), 0), 9000 * 1024],
  [`Ground tiles first 9 + far map (${path.extname(tiles[0] ?? ".png").slice(1)})`, tileAvg * 18 + (far ? fs.statSync(far).size : 0), 6000 * 1024],
  [`Landing backdrop, largest (${path.extname(backs[0] ?? ".none").slice(1)})`, backMax, 400 * 1024],
];
const lazy = assets.filter((f) => !entry.includes(f) && f.endsWith(".js"));
let bad = 0;
console.log("Budget (first visit, bytes on the wire)");
for (const [name, size, max] of rows) { const ok = size <= max; bad += ok ? 0 : 1; console.log(`  ${ok ? "✓" : "✗"} ${name.padEnd(40)} ${kb(size).padStart(9)}  / ${kb(max)}`); }
const total = rows.reduce((s, r) => s + r[1], 0);
console.log(`  = ${kb(total)} critical path  →  ~${(total / (2.5 * 1024 * 1024)).toFixed(1)} s on 20 Mbit campus wifi (target < 6 s)`);
console.log(`  lazy chunks: ${lazy.length} (${kb(lazy.reduce((s, f) => s + gz(f), 0))} gzip, loaded on demand)`);
for (const f of critical) console.log(`    ${path.relative(path.join(dist, "campus"), f).padEnd(22)} ${kb(wire(f)).padStart(9)}${/\.bin$/.test(f) ? "  (as stored: not compressed by Vercel)" : ""}`);
// pre-compressed buffers must really be compressed (a raw .bin here would go out at full size)
for (const f of critical.filter((f) => f.endsWith(".enc.bin"))) { const b = fs.readFileSync(f); if (b[0] !== 0x1f || b[1] !== 0x8b) { bad++; console.log(`  ✗ ${path.basename(f)} is not gzip-wrapped: run scripts/pack_campus.py`); } }
// …and up to date with their sources (a rebuilt trees.bin / shells / terrain without re-running pack_campus.py)
if (critical.some((f) => f.endsWith(".enc.bin"))) {
  const enc = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "encode_campus.mjs");
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", enc, path.join(dist, "campus"), "--check"], { encoding: "utf8" });
  if (r.status !== 0) { bad++; console.log((r.stderr || r.stdout).trim().split("\n").map((l) => "  " + l).join("\n")); } else console.log("  ✓ *.enc.bin match their sources");
}
process.exit(bad ? 1 : 0);

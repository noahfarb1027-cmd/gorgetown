#!/usr/bin/env node
// Payload budget gate for a production build (client/dist). Fails (exit 1) over budget.
// First-visit critical path = JS/CSS entry + the campus files the world awaits before the first frame.
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const dist = process.argv[2] ?? "client/dist";
const gz = (f) => zlib.gzipSync(fs.readFileSync(f), { level: 9 }).length;
const kb = (n) => (n / 1024).toFixed(0) + " KB";
const assets = fs.readdirSync(path.join(dist, "assets")).map((f) => path.join(dist, "assets", f));
const entry = assets.filter((f) => /index-.*\.(js|css)$/.test(f));
// files fetched before first playable frame (see world.ts load(): terrain, buildings, styles/places, props, trees, ground manifest + ~9 tiles)
const C = (f) => path.join(dist, "campus", f);
const critical = ["terrain.json", "pack.json", "terrain.u16.bin", "buildings2.json", "shells.pos16.bin", "shells.idx16.bin", "styles.json", "places.json", "props.json", "trees.bin", "trees.json", "ground/manifest.json", "collectibles.json"].map(C).filter(fs.existsSync);
const tiles = fs.readdirSync(C("ground")).filter((f) => /^[ab]_\d+_\d+\.png$/.test(f)).map((f) => C("ground/" + f));
const tileAvg = tiles.reduce((s, f) => s + fs.statSync(f).size, 0) / Math.max(1, tiles.length);
const rows = [
  ["JS+CSS entry (gzip)", entry.reduce((s, f) => s + gz(f), 0), 900 * 1024],
  ["Campus data before first frame (gzip)", critical.reduce((s, f) => s + gz(f), 0), 9000 * 1024],
  ["Ground tiles first 9 (png)", tileAvg * 18, 6000 * 1024],
];
const lazy = assets.filter((f) => !entry.includes(f) && f.endsWith(".js"));
let bad = 0;
console.log("Budget (first visit)");
for (const [name, size, max] of rows) { const ok = size <= max; bad += ok ? 0 : 1; console.log(`  ${ok ? "✓" : "✗"} ${name.padEnd(40)} ${kb(size).padStart(9)}  / ${kb(max)}`); }
const total = rows.reduce((s, r) => s + r[1], 0);
console.log(`  = ${kb(total)} critical path  →  ~${(total / (2.5 * 1024 * 1024)).toFixed(1)} s on 20 Mbit campus wifi (target < 6 s)`);
console.log(`  lazy chunks: ${lazy.length} (${kb(lazy.reduce((s, f) => s + gz(f), 0))} gzip, loaded on demand)`);
for (const f of critical) console.log(`    ${path.basename(f).padEnd(22)} ${kb(gz(f)).padStart(9)}`);
process.exit(bad ? 1 : 0);

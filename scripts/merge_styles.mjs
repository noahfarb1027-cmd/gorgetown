#!/usr/bin/env node
// Merge data/styles/<region>.{styles,places}.json → client/public/campus/{styles,places}.json
// Duplicate codes across regions: keep the higher-confidence spec; ties go to the region whose bbox contains the building.
import fs from "node:fs";
const R = { central_north: [-330, -470, 330, -60], central_south: [-330, -60, 330, 640], east_central: [330, -470, 1000, 1500], far_east: [1000, -2100, 2200, 1500], north: [-330, -2100, 2200, -470], west: [-1500, -2100, -330, 1500] };
const rank = { photo: 3, description: 2, memory: 1, inferred: 0 };
const cent = {};
for (const b of JSON.parse(fs.readFileSync("client/public/campus/buildings.json")).buildings) { const r = b.ring; cent[b.code] ??= [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]; }
const home = (fac, reg) => { const c = cent[fac], b = R[reg]; return c && c[0] >= b[0] && c[0] < b[2] && c[1] >= b[1] && c[1] < b[3]; };
const styles = {}, places = {}, from = {}; let dups = 0;
for (const reg of Object.keys(R)) {
  const s = JSON.parse(fs.readFileSync(`data/styles/${reg}.styles.json`)), p = JSON.parse(fs.readFileSync(`data/styles/${reg}.places.json`));
  for (const fac of Object.keys(s)) {
    if (styles[fac]) {
      dups++;
      const a = rank[styles[fac].confidence] ?? 0, b = rank[s[fac].confidence] ?? 0;
      if (!(b > a || (b === a && home(fac, reg) && !home(fac, from[fac])))) continue;
    }
    styles[fac] = s[fac]; from[fac] = reg; if (p[fac]) places[fac] = p[fac];
  }
  for (const fac of Object.keys(p)) places[fac] ??= p[fac];
}
// data/overrides/renames.json: in-world replacements (a place entry replaced whole, a style patched key by key) —
// applied last so re-researching a region never brings a retired name back (see scripts/apply_overrides.mjs)
const ov = fs.existsSync("data/overrides/renames.json") ? JSON.parse(fs.readFileSync("data/overrides/renames.json")) : {};
for (const [fac, p] of Object.entries(ov.places ?? {})) places[fac] = p;
for (const [fac, s] of Object.entries(ov.styles ?? {})) if (styles[fac]) for (const [k, v] of Object.entries(s)) styles[fac][k] = v && typeof v === "object" && !Array.isArray(v) && styles[fac][k] && typeof styles[fac][k] === "object" ? { ...styles[fac][k], ...v } : v;
fs.writeFileSync("client/public/campus/styles.json", JSON.stringify(styles));
fs.writeFileSync("client/public/campus/places.json", JSON.stringify(places));
const conf = {}; for (const s of Object.values(styles)) conf[s.confidence ?? "?"] = (conf[s.confidence ?? "?"] ?? 0) + 1;
console.log(`styles ${Object.keys(styles).length}, places ${Object.keys(places).length}, duplicates resolved ${dups}`, conf);

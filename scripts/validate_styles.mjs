#!/usr/bin/env node
// Usage: node scripts/validate_styles.mjs data/styles/<region>.styles.json [data/styles/<region>.places.json]
import fs from "node:fs";
const ts = fs.readFileSync(new URL("../client/src/world/types.ts", import.meta.url), "utf8");
const union = (name) => { const m = ts.match(new RegExp(`export type ${name} =([\\s\\S]*?);\\n`)); return new Set([...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1])); };
const ARCH = union("Archetype"), WALL = union("WallMaterial"), ROOF = union("RoofMaterial"), WIN = union("WindowType");
const FEAT = new Set([...ts.matchAll(/\{ type: "([a-z_]+)"/g)].map((x) => x[1]));
const hex = (s) => typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s);
const known = new Set(JSON.parse(fs.readFileSync(new URL("../client/public/campus/buildings.json", import.meta.url))).buildings.map((b) => String(b.code)));
let errs = 0; const E = (fac, m) => { errs++; console.log(`✗ ${fac}: ${m}`); };
const styles = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
for (const [fac, s] of Object.entries(styles)) {
  if (!known.has(fac)) E(fac, "unknown facility code (must match buildings.json `code` exactly)");
  if (!ARCH.has(s.archetype)) E(fac, `archetype "${s.archetype}"`);
  if (!s.wall || !WALL.has(s.wall.material)) E(fac, `wall.material "${s.wall?.material}"`);
  if (!hex(s.wall?.color)) E(fac, `wall.color "${s.wall?.color}"`);
  if (s.wall?.accent && !hex(s.wall.accent)) E(fac, "wall.accent");
  if (s.trim && !hex(s.trim.color)) E(fac, "trim.color");
  if (!s.roof || !ROOF.has(s.roof.material)) E(fac, `roof.material "${s.roof?.material}"`);
  if (s.roof?.color && !hex(s.roof.color)) E(fac, "roof.color");
  const w = s.windows;
  if (!w || !WIN.has(w.type)) E(fac, `windows.type "${w?.type}"`);
  else if (w.type !== "none") {
    if (!(w.w > 0.2 && w.w < 30)) E(fac, `windows.w ${w.w}`);
    if (!(w.h > 0.2 && w.h < 20)) E(fac, `windows.h ${w.h}`);
    if (!(w.spacing >= w.w * (w.group || 1) * 0.9 && w.spacing < 40)) E(fac, `windows.spacing ${w.spacing} vs w ${w.w} × group ${w.group || 1}`);
    if (w.frame && !hex(w.frame)) E(fac, "windows.frame");
  }
  for (const k of ["groundWindows", "topWindows"]) if (s[k]?.type && !WIN.has(s[k].type)) E(fac, `${k}.type`);
  if (s.floors != null && !(s.floors >= 1 && s.floors <= 20)) E(fac, `floors ${s.floors}`);
  for (const f of s.features || []) if (!FEAT.has(f.type)) E(fac, `feature type "${f.type}"`);
}
console.log(`${Object.keys(styles).length} styles, ${errs} errors`);
if (process.argv[3]) {
  const places = JSON.parse(fs.readFileSync(process.argv[3], "utf8")); let pe = 0;
  for (const [fac, p] of Object.entries(places)) { if (!known.has(fac)) { pe++; console.log(`✗ place ${fac}: unknown code`); } if (!p.name) { pe++; console.log(`✗ place ${fac}: name`); } if (p.blurb && p.blurb.length > 420) { pe++; console.log(`✗ place ${fac}: blurb too long`); } }
  console.log(`${Object.keys(places).length} places, ${pe} errors`); errs += pe;
}
process.exit(errs ? 1 : 0);

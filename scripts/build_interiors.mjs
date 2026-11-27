#!/usr/bin/env node
/**
 * Compacts the per-building interior specs (data/interiors/<fac>.json, written from real-life sources) into
 * client/public/campus/interiors.json, which the client lazy-loads on the first building entry.
 * Drops sources / notes / prose descriptions (keeps a `src` source count), trims long strings, skips "not documented".
 *   node scripts/build_interiors.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "data/interiors"), out = join(root, "client/public/campus/interiors.json");
const nd = (s) => typeof s !== "string" || !s.trim() || /^\s*(not documented|unknown|n\/a|none)\b/i.test(s);
const str = (s, n = 160) => (nd(s) ? undefined : s.replace(/\s+/g, " ").trim().slice(0, n));
const list = (a, n = 140, max = 10) => (Array.isArray(a) ? a.map((x) => str(String(x), n)).filter(Boolean).slice(0, max) : []);
const hexes = (a) => (Array.isArray(a) ? a.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8) : []);
const num = (v) => (typeof v === "number" && isFinite(v) ? Math.round(v * 10) / 10 : undefined);
const MOOD_ENUM = { colorTemp: ["warm", "neutral", "cool"], contrast: ["low", "medium", "high"], feel: ["grim", "utilitarian", "cosy", "cheerful", "grand", "austere", "lively", "serene"], ceilingLight: ["pendants", "troffers", "downlights", "chandeliers", "skylight", "track", "mixed"] };
const unit = (v) => (typeof v === "number" && isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 100) / 100 : undefined);
// photo-grounded lighting/mood block (drops notes/sources like the rest of the build)
const mood = (m) => (m && typeof m === "object" ? prune({
  bright: unit(m.brightness), day: unit(m.daylight), win: unit(m.windowWall), k: typeof m.kelvin === "number" ? Math.round(m.kelvin) : undefined,
  temp: MOOD_ENUM.colorTemp.includes(m.colorTemp) ? m.colorTemp : undefined, contrast: MOOD_ENUM.contrast.includes(m.contrast) ? m.contrast : undefined,
  feel: MOOD_ENUM.feel.includes(m.feel) ? m.feel : undefined, ceil: MOOD_ENUM.ceilingLight.includes(m.ceilingLight) ? m.ceilingLight : undefined, pal: hexes(m.palette),
}) : undefined);
const prune = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };

const specs = {}, bad = [];
for (const f of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
  let d;
  try { d = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch (e) { bad.push(`${f}: ${e.message}`); continue; }
  const fac = String(d.fac ?? f.replace(/\.json$/, ""));
  const e = d.entry ?? {};
  specs[fac] = prune({
    name: str(d.name, 80), src: Array.isArray(d.sources) ? d.sources.length : 0, conf: str(d.confidence, 12), photo: d.photo_seen ? 1 : undefined,
    era: str(d.era_style, 120), pal: hexes(d.palette), mood: mood(d.mood),
    entry: prune({ type: str(e.type, 40), desc: str(e.description, 320), floor: str(e.floor), walls: str(e.walls), ceiling: str(e.ceiling), light: str(e.lighting), feat: list(e.signature_features) }),
    rooms: (Array.isArray(d.rooms) ? d.rooms : []).slice(0, 10).map((r) => prune({
      name: str(r.name, 70) ?? "Room", kind: str(r.kind, 30) ?? "room",
      size: Array.isArray(r.size_m) && r.size_m.length >= 2 ? r.size_m.slice(0, 3).map(num) : undefined,
      floor: str(r.floor), walls: str(r.walls), ceiling: str(r.ceiling), furn: list(r.furniture), feat: list(r.signature_features), col: hexes(r.colors),
      mood: mood(r.mood),
      cap: num(typeof r.capacity === "number" ? r.capacity : parseInt(String(r.capacity ?? ""), 10) || undefined),
    })),
  });
}
writeFileSync(out, JSON.stringify(specs));
const kb = (JSON.stringify(specs).length / 1024).toFixed(1);
console.log(`interiors.json: ${Object.keys(specs).length} buildings, ${kb} KB${bad.length ? `; skipped ${bad.length}: ${bad.join("; ")}` : ""}`);

#!/usr/bin/env node
// Regression gate: retired real-world names (data/overrides/renames.json "retired": the fraternity house that became
// The Haunted House) must never reach the shipped game. Scans every text file under client/public, client/src,
// client/dev and client/index.html, the shipped-from sources data/styles + data/trivia_curated.json, and the decoded
// pre-compressed campus buffers (*.enc.bin are gzip: their JSON payloads are searched too). Exit 1 on any hit.
// usage: node scripts/qa/no_retired_names.mjs
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import { fileURLToPath } from "node:url";
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const ov = JSON.parse(fs.readFileSync(path.join(ROOT, "data/overrides/renames.json"), "utf8"));
const words = [...new Set([...(ov.retired ?? []), "chi phi", "craiglea", "craigielea"])];
const re = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s_-]*")).join("|"), "i");
const TEXT = /\.(json|ts|js|mjs|cjs|html|css|md|txt|svg|csv)$/i;
const roots = ["client/public", "client/src", "client/dev", "client/index.html", "data/styles", "data/trivia_curated.json"];
let hits = 0, files = 0;
function scan(p) {
  const st = fs.statSync(p);
  if (st.isDirectory()) { for (const f of fs.readdirSync(p)) if (f !== "node_modules") scan(path.join(p, f)); return; }
  let txt = null;
  if (TEXT.test(p)) txt = fs.readFileSync(p, "latin1");
  else if (/\.enc\.bin$/.test(p)) { try { txt = zlib.gunzipSync(fs.readFileSync(p)).toString("latin1"); } catch { txt = null; } }
  if (txt === null) return;
  files++;
  const m = re.exec(txt);
  if (m) { hits++; console.log(`✗ ${path.relative(ROOT, p)}: "${txt.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, " ")}"`); }
}
for (const r of roots) { const p = path.join(ROOT, r); if (fs.existsSync(p)) scan(p); }
console.log(`${files} files scanned for ${words.join(" / ")}: ${hits ? `${hits} hit(s)` : "clean"}`);
process.exit(hits ? 1 : 0);

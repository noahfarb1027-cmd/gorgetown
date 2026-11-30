#!/usr/bin/env node
// Apply data/overrides/renames.json to the already-built campus files in client/public/campus, in place:
//   buildings.json / buildings2.json  record names (by facility code, or any name matching a retired name)
//   places.json                       the override entry replaces the place whole
//   styles.json                       the override patches the style key by key
// Text-level edits (only the touched records change; the rest of each file stays byte-identical). Idempotent.
// The builders apply the same overrides themselves (scripts/overrides.py, scripts/merge_styles.mjs), so a rebuild keeps
// them; run this after a partial rebuild or by hand. buildings2.json changed → re-encode buildings2.enc.bin:
//   node --experimental-strip-types scripts/encode_campus.mjs
// usage: node scripts/apply_overrides.mjs [campusDir]
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const D = process.argv[2] ?? path.join(ROOT, "client/public/campus");
const ov = JSON.parse(fs.readFileSync(path.join(ROOT, "data/overrides/renames.json"), "utf8"));
const retired = new RegExp((ov.retired ?? []).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") || "$^", "i");
const fallback = Object.values(ov.names ?? {})[0] ?? "Campus building";
let changed = 0;

// matching brace of the object starting at s[i] === "{" (strings skipped)
function objEnd(s, i) {
  let d = 0, str = false;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (str) { if (c === "\\") k++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true; else if (c === "{") d++; else if (c === "}" && --d === 0) return k + 1;
  }
  return -1;
}
// every top-level-ish record object containing `"name":` — walk records: a "{" followed by "id" key
function renameRecords(file) {
  const p = path.join(D, file); if (!fs.existsSync(p)) return;
  let s = fs.readFileSync(p, "utf8"), n = 0;
  const re = /\{"id":/g; let m; const edits = [];
  while ((m = re.exec(s))) {
    const e = objEnd(s, m.index); if (e < 0) break;
    const body = s.slice(m.index, e);
    const fac = /"(?:fac|code)":"([^"]*)"/.exec(body)?.[1];
    const nm = /"name":"((?:[^"\\]|\\.)*)"/.exec(body);
    if (nm) {
      const want = fac && ov.names?.[fac] ? ov.names[fac] : retired.test(nm[1]) ? fallback : null;
      if (want && want !== nm[1]) edits.push([m.index + nm.index, nm[0].length, `"name":${JSON.stringify(want)}`]);
    }
    re.lastIndex = e;
  }
  for (const [at, len, txt] of edits.reverse()) { s = s.slice(0, at) + txt + s.slice(at + len); n++; }
  if (n) { fs.writeFileSync(p, s); changed += n; }
  console.log(`${file}: ${n} name(s) changed`);
}
// replace / patch the value of top-level key `fac` in a {"<fac>":{...},...} file
function patchKeyed(file, map, mode) {
  const p = path.join(D, file); if (!fs.existsSync(p)) return;
  let s = fs.readFileSync(p, "utf8"), n = 0;
  for (const [fac, v] of Object.entries(map ?? {})) {
    const k = s.search(new RegExp(`"${fac.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*:\\s*\\{`));
    if (k < 0) continue;
    const b = s.indexOf("{", k), e = objEnd(s, b), cur = JSON.parse(s.slice(b, e));
    let next = v;
    if (mode === "patch") { next = { ...cur }; for (const [kk, vv] of Object.entries(v)) next[kk] = vv && typeof vv === "object" && !Array.isArray(vv) && cur[kk] && typeof cur[kk] === "object" ? { ...cur[kk], ...vv } : vv; }
    const txt = JSON.stringify(next);
    if (txt !== s.slice(b, e)) { s = s.slice(0, b) + txt + s.slice(e); n++; }
  }
  if (n) { fs.writeFileSync(p, s); changed += n; }
  console.log(`${file}: ${n} entr${n === 1 ? "y" : "ies"} changed`);
}
renameRecords("buildings.json");
renameRecords("buildings2.json");
patchKeyed("places.json", ov.places, "replace");
patchKeyed("styles.json", ov.styles, "patch");
console.log(changed ? `${changed} change(s)` : "already up to date");

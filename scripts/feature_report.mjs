// Building-by-building feature list: exterior (styles.json) + interior (data/interiors specs), with whether each
// interior feature is actually modelled by the vocabulary (client/src/interiors/rooms/vocab.ts) or only described.
import fs from "node:fs";
const vocabSrc = fs.readFileSync("client/src/interiors/rooms/vocab.ts", "utf8");
const WORDS = [...vocabSrc.matchAll(/\{ id: "([^"]+)", re: (\/(?:\\.|[^\/\n])+\/[a-z]*)/g)].map(([, id, re]) => {
  const m = /^\/(.*)\/([a-z]*)$/.exec(re); return { id, re: new RegExp(m[1], m[2]) };
});
const NOGEO = new Set(["chandelier", "programme", "noted", "scale"]);
const status = (t) => {
  const s = t.toLowerCase(); const hits = WORDS.filter((w) => w.re.test(s));
  const geo = hits.find((w) => !NOGEO.has(w.id));
  if (geo) return `✅ modelled (${geo.id})`;
  if (hits.some((w) => w.id === "chandelier")) return "💡 lighting";
  if (hits.some((w) => w.id === "programme")) return "🪑 room furniture/layout";
  if (hits.length) return "— noted, not modelled";
  return "❌ not modelled";
};
const places = JSON.parse(fs.readFileSync("client/public/campus/places.json", "utf8"));
const styles = JSON.parse(fs.readFileSync("client/public/campus/styles.json", "utf8"));
const specs = Object.fromEntries(fs.readdirSync("data/interiors").filter((f) => f.endsWith(".json")).map((f) => { const j = JSON.parse(fs.readFileSync("data/interiors/" + f, "utf8")); return [j.fac, j]; }));
const bespoke = new Set(["1001", "1027", "2000", "2005", "2009", "2010", "2010T", "2013", "2020", "2033A", "2047", "2086", "2613", "2616", "3009", "3003", "3221", "2013A", "2012"]);
const facs = [...new Set([...Object.keys(specs), ...Object.keys(styles).filter((f) => places[f])])].sort((a, b) => (places[a]?.name ?? a).localeCompare(places[b]?.name ?? b));
const ext = (st) => {
  if (!st) return [];
  const out = [`${st.archetype ?? "?"}; walls ${st.wall?.material ?? "?"}${st.wall?.coursing ? " (" + st.wall.coursing + ")" : ""}; roof ${st.roof?.material ?? "?"}${st.roof?.edge ? ", " + st.roof.edge : ""}; ${st.floors ?? "?"} floors; windows ${st.windows?.type ?? "?"}; entrance ${st.entrance?.type ?? "?"}`];
  for (const f of st.features ?? []) out.push(`${f.type}${f.cap ? " (" + f.cap + " cap)" : ""}${f.top ? " (" + f.top + ")" : ""}${f.side ? " · " + f.side : ""}`);
  return out;
};
let md = `# Gorge Town — features, building by building\n\nGenerated ${new Date().toISOString().slice(0, 10)} by \`node scripts/feature_report.mjs\`.\n\nInterior status legend: ✅ modelled as geometry · 💡 drives lighting · 🪑 covered by the room's furniture/layout · — noted, deliberately not modelled · ❌ described in the source but NOT modelled yet.\n\n`;
const tot = { b: 0, spec: 0, feat: 0, ok: 0, miss: 0 };
for (const fac of facs) {
  const p = places[fac], sp = specs[fac], st = styles[fac]; if (!p && !sp) continue;
  tot.b++;
  md += `## ${p?.name ?? sp?.name ?? fac} (${fac})\n`;
  md += `*${[p?.built, p?.architect, p?.styleLabel].filter(Boolean).join(" · ")}*${bespoke.has(fac) ? " · **hand-built interior**" : ""}${sp ? ` · interior spec: ${sp.confidence} confidence` : " · interior: derived (no spec)"}\n\n`;
  const e = ext(st); if (e.length) md += `**Exterior:** ${e[0]}${e.length > 1 ? "\n- " + e.slice(1).join("\n- ") : ""}\n\n`;
  if (sp) {
    tot.spec++;
    const en = sp.entry ?? {};
    md += `**Entrance:** ${en.type ?? "?"}${en.floor && en.floor !== "not documented" ? " · floor: " + en.floor : ""}${en.ceiling && en.ceiling !== "not documented" ? " · ceiling: " + en.ceiling : ""}\n`;
    for (const f of en.signature_features ?? []) { const s = status(f); tot.feat++; if (s.startsWith("✅")) tot.ok++; if (s.startsWith("❌")) tot.miss++; md += `- ${f} — ${s}\n`; }
    for (const r of sp.rooms ?? []) {
      md += `\n**${r.name}** (${r.kind}${r.size_m ? `, ~${r.size_m.join("×")} m` : ""}${r.capacity ? `, ${r.capacity} seats` : ""})\n`;
      for (const f of r.signature_features ?? []) { const s = status(f); tot.feat++; if (s.startsWith("✅")) tot.ok++; if (s.startsWith("❌")) tot.miss++; md += `- ${f} — ${s}\n`; }
      if (r.furniture?.length) md += `- furniture: ${r.furniture.join("; ")}\n`;
    }
  }
  md += "\n";
}
md = md.replace("\n\nInterior status", `\n\n**${tot.b} buildings · ${tot.spec} with real-life interior specs · ${tot.feat} signature features described: ${tot.ok} modelled as geometry, ${tot.miss} not modelled yet.**\n\nInterior status`);
fs.writeFileSync("docs/FEATURES.md", md);
console.log(tot);

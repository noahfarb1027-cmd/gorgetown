#!/usr/bin/env node
// Fact-check gate for place cards and trivia (docs/FACTCHECK.md). Fails (exit 1) if any place still cites an unverified
// source ("memory", "campus lore", "general knowledge", a researcher's note, a local /tmp path), if a place with a blurb has
// no sources, if the shipped places.json and data/styles disagree on an entry's sources, or if a trivia question offers
// "Not Available" or an out-of-range answer.
// Usage: node scripts/qa/places_sources.mjs [--all]   (--all also lists entries whose only source is a Cornell record)
import fs from "node:fs";
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const places = read("client/public/campus/places.json");
const BAD = /memory|lore|general knowledge|researcher|recall|guess|unverified|inferred|\/tmp\/|omitted as doubtful|looks like/i;
const OK = (s) => /^https?:\/\//.test(s) || /^Cornell Facilities (facility )?(record|description)/.test(s);
let bad = 0;
const say = (code, msg) => { bad++; console.log(`✗ ${code} ${places[code]?.name ?? ""}: ${msg}`); };
for (const [code, p] of Object.entries(places)) {
  const src = p.sources ?? [];
  if (p.blurb && !src.length) say(code, "blurb has no sources");
  for (const s of src) {
    if (BAD.test(s)) say(code, `unverified source tag: "${s}"`);
    else if (!OK(s) && !(p.fiction && /^Gorge Town in-world fiction/.test(s))) say(code, `source is neither a URL nor a Cornell record: "${s}"`); // fiction: an in-world place (data/overrides/renames.json)
  }
}
// regional source files that merge_styles.mjs reads: the same code must not still carry a flagged source there
for (const f of fs.readdirSync("data/styles").filter((f) => f.endsWith(".places.json"))) {
  for (const [code, p] of Object.entries(read(`data/styles/${f}`))) {
    const flagged = (p.sources ?? []).filter((s) => BAD.test(s));
    const shipped = places[code]?.sources ?? [];
    if (flagged.length && !flagged.every((s) => shipped.includes(s))) { bad++; console.log(`✗ data/styles/${f} ${code}: still cites ${JSON.stringify(flagged)} (fixed in places.json; merge_styles.mjs would bring it back)`); }
  }
}
const trivia = read("client/public/campus/trivia.json").questions;
trivia.forEach((q, i) => {
  if (!(q.answer >= 0 && q.answer < q.options.length)) { bad++; console.log(`✗ trivia #${i}: answer index ${q.answer} out of range`); }
  if (q.options.some((o) => /not available|unknown|n\/a/i.test(o))) { bad++; console.log(`✗ trivia #${i} "${q.q}": offers a placeholder option`); }
  if (new Set(q.options.map((o) => o.toLowerCase())).size !== q.options.length) { bad++; console.log(`✗ trivia #${i} "${q.q}": duplicate options`); }
});
if (process.argv.includes("--all")) {
  const recOnly = Object.entries(places).filter(([, p]) => p.blurb && (p.sources ?? []).every((s) => /^Cornell Facilities/.test(s)));
  console.log(`${recOnly.length} places cite only a Cornell Facilities record (fine, listed for spot checks): ${recOnly.map(([c]) => c).join(" ")}`);
}
console.log(`${Object.keys(places).length} places, ${trivia.length} trivia questions, ${bad} problems`);
process.exit(bad ? 1 : 0);

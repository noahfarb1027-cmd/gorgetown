#!/usr/bin/env node
// Story Mode balance table (docs/STORY.md §2): reads the quest definitions (client/src/story/quests/**, bundled in
// memory with esbuild) and tabulates the Big Red Points available per year for every college × club path:
//   req      — required quests' rewards + the lowest-scoring pick at every choice (worst case)
//   choice+  — extra points the best picks add
//   play     — the per-activity bonus every required activity objective earns (+15 pass, ≤ 3 per activity a semester)
//   sides    — every side quest open that year (+ its activity bonus)
//   enc      — campus encounters (random side moments, story/encounters.ts), if present
// Then checks: (1) every path reaches GRAD_POINTS by the degree audit with required + bonuses + a few sides (slack),
// (2) no path can reach it by the end of junior year even doing everything (not trivial), (3) college/club variants
// of one slot are worth the same. Branches (docs/STORY.md §5b, `only.branch`): every path is also walked on each story
// branch — Riley close / mended / apart × sophomore focus books / scene × summer intern / research (Theo's advice
// variants all pay the same, one is counted) — and a branch variant must pay what its slot's other variants pay.
//   Usage: node scripts/qa/story_balance.mjs [--md] [--json]
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { existsSync } from "node:fs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const entry = `
export { CHAPTERS } from "./client/src/story/quests/index";
export { COLLEGES, CLUBS } from "./client/src/story/types";
export { GRAD_POINTS, HONORS } from "./client/src/story/state";
export * as ENC from "./client/src/story/encounters";
`;
const res = await build({
  stdin: { contents: entry, resolveDir: root, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent",
  plugins: [{ name: "stub-missing", setup(b) {
    b.onResolve({ filter: /story\/encounters$/ }, (a) => (existsSync(path.join(root, "client/src/story/encounters.ts")) ? undefined : { path: "enc", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const ENCOUNTERS = [];", loader: "js" }));
  } }],
});
const mod = await import("data:text/javascript;base64," + Buffer.from(res.outputFiles[0].text).toString("base64"));
const { CHAPTERS, COLLEGES, CLUBS, GRAD_POINTS, ENC } = mod;
const ENCOUNTERS = ENC.ENCOUNTERS ?? [];

const PLAY_BONUS = 15, PLAY_CAP = 3, SIDE_SHARE = 0.5; // "reasonable" player: half the side quests
const choiceRange = (objs) => objs.reduce((a, o) => {
  if (o.k === "any") { const r = choiceRange(o.of); return [a[0] + r[0], a[1] + r[1]]; }
  if ((o.k === "talk" || o.k === "choice") && o.choice) { const p = o.choice.options.map((x) => x.pts ?? 0); return [a[0] + Math.min(...p), a[1] + Math.max(...p)]; }
  return a;
}, [0, 0]);
const plays = (objs) => objs.flatMap((o) => (o.k === "play" ? [o.key] : o.k === "any" ? plays(o.of.slice(0, 1)) : []));
const BRANCHES = [];
for (const riley of ["close", "mended", "apart"]) for (const focus of ["books", "scene"]) for (const summer of ["intern", "research"]) BRANCHES.push({ riley, focus, summer, advice: "swim" });
const brOk = (q, br) => !q.only?.branch || Object.entries(q.only.branch).every(([k, v]) => v.includes(br[k]));
const fits = (q, col, club, br) => (!q.only?.college || q.only.college.includes(col)) && (!q.only?.club || q.only.club.includes(club)) && (!q.only?.mate || q.only.mate.includes("owl")) && brOk(q, br); // mate variants pay the same: count one
const hasReqs = (objs) => objs.some((o) => o.k === "reqs");

function path_(col, club, br) {
  const years = { 1: z(), 2: z(), 3: z(), 4: z(), 5: z() };
  function z() { return { req: 0, choiceUp: 0, play: 0, sides: 0, sidePlay: 0, enc: 0, nReq: 0, nSide: 0 }; }
  let audit = false; // points after the degree audit (its own reward, Commencement) can't count toward it
  for (const ch of CHAPTERS) {
    if (audit || ch.term === "Commencement") break;
    const y = years[ch.year], cnt = {};
    const bonus = (keys) => keys.reduce((a, k) => { cnt[k] = (cnt[k] ?? 0) + 1; return a + (cnt[k] <= PLAY_CAP ? PLAY_BONUS : 0); }, 0);
    const slots = new Set(); // one variant per slot (a variant slot is satisfied by any one of them)
    const allSlots = new Set(ch.quests.filter((q) => !hasReqs(q.objs)).map((q) => q.id.split(".")[0]));
    for (const q of ch.quests.filter((q) => fits(q, col, club, br))) { const b = q.id.split(".")[0]; if (slots.has(b)) continue; slots.add(b); if (hasReqs(q.objs)) { audit = true; break; } const [lo, hi] = choiceRange(q.objs); y.req += q.reward.pts + lo; y.choiceUp += hi - lo; y.play += bonus(plays(q.objs)); y.nReq++; }
    for (const b of allSlots) if (!slots.has(b)) missing.add(`${b} (${col}/${club}/${br.riley}/${br.focus}/${br.summer})`);
    for (const q of ch.sides.filter((q) => fits(q, col, club, br))) { const [, hi] = choiceRange(q.objs); y.sides += q.reward.pts + hi; y.sidePlay += bonus(plays(q.objs)); y.nSide++; }
  }
  for (const e of ENCOUNTERS) { const yr = e.years ?? [1, 2, 3, 4]; for (const n of yr) years[n].enc += e.pts / yr.length; }
  return years;
}

const missing = new Set();
const rows = [];
for (const c of COLLEGES) for (const k of CLUBS) for (const br of BRANCHES) {
  const Y = path_(c.id, k.id, br);
  const cum = (upto, f) => [1, 2, 3, 4, 5].filter((n) => n <= upto).reduce((a, n) => a + f(Y[n]), 0);
  const base = (y) => y.req + y.play;                         // worst choices, required only, activity bonus
  const everything = (y) => y.req + y.choiceUp + y.play + y.sides + y.sidePlay + y.enc;
  const reasonable = (y) => y.req + y.choiceUp / 2 + y.play + SIDE_SHARE * (y.sides + y.sidePlay + y.enc);
  rows.push({ college: c.id, club: k.id, br: `${br.riley}/${br.focus}/${br.summer}`, Y, base4: cum(4, base), reas4: cum(4, reasonable), max3: cum(3, everything), max4: cum(4, everything), sidesAll: cum(4, (y) => y.sides + y.sidePlay) });
}
const by = (f) => [Math.min(...rows.map(f)), Math.max(...rows.map(f))];
const fmt = ([a, b]) => (Math.round(a) === Math.round(b) ? `${Math.round(a)}` : `${Math.round(a)}–${Math.round(b)}`);

const md = process.argv.includes("--md");
const r0 = rows[0];
console.log(`Story balance · ${COLLEGES.length} colleges × ${CLUBS.length} clubs × ${BRANCHES.length} branches = ${rows.length} paths · GRAD_POINTS ${GRAD_POINTS} · encounters ${ENCOUNTERS.length}\n`);
const head = ["Year", "required (worst picks)", "best-pick bonus", "activity bonus", "side quests (+play)", "encounters"];
const yl = { 1: "Freshman", 2: "Sophomore", 3: "Junior", 4: "Senior", 5: "Commencement" };
const lines = [head];
for (const n of [1, 2, 3, 4]) lines.push([yl[n], fmt(by((r) => r.Y[n].req)), fmt(by((r) => r.Y[n].choiceUp)), fmt(by((r) => r.Y[n].play)), fmt(by((r) => r.Y[n].sides + r.Y[n].sidePlay)), fmt(by((r) => r.Y[n].enc))]);
if (md) { console.log(`| ${head.join(" | ")} |\n| ${head.map(() => "---").join(" | ")} |`); for (const l of lines.slice(1)) console.log(`| ${l.join(" | ")} |`); }
else for (const l of lines) console.log(l.map((x, i) => String(x).padEnd(i ? 25 : 13)).join(""));

const B4 = by((r) => r.base4), R4 = by((r) => r.reas4), M3 = by((r) => r.max3), M4 = by((r) => r.max4);
console.log(`\nBy the degree audit (senior spring):`);
console.log(`  required + activity bonus, worst picks, no sides: ${fmt(B4)}  (${(100 * B4[0] / GRAD_POINTS).toFixed(0)}–${(100 * B4[1] / GRAD_POINTS).toFixed(0)}% of ${GRAD_POINTS})`);
console.log(`  "reasonable" (avg picks, half the sides):          ${fmt(R4)}  (slack ${fmt([R4[0] - GRAD_POINTS, R4[1] - GRAD_POINTS])})`);
console.log(`  everything:                                        ${fmt(M4)}`);
console.log(`  everything by the end of junior year:              ${fmt(M3)}  (must stay < ${GRAD_POINTS})`);
console.log(`  side/encounter points a worst-pick player still needs: ${fmt(by((r) => Math.max(0, GRAD_POINTS - r.base4)))} of ${fmt(by((r) => r.sidesAll + [1, 2, 3, 4].reduce((a, n) => a + r.Y[n].enc, 0)))} available`);
const byCol = {}; for (const r of rows) (byCol[r.college] ??= []).push(r);
const byBr = {}; for (const r of rows) (byBr[r.br] ??= []).push(r);
console.log(`\nPer branch (riley/focus/summer; range over colleges × clubs): required+bonus worst · reasonable · everything by junior year · everything`);
for (const [c, rs] of Object.entries(byBr)) { const f = (g) => fmt([Math.min(...rs.map(g)), Math.max(...rs.map(g))]); console.log(`  ${c.padEnd(24)} ${f((r) => r.base4).padEnd(11)} · ${f((r) => r.reas4).padEnd(11)} · ${f((r) => r.max3).padEnd(11)} · ${f((r) => r.max4)}`); }
console.log(`\nPer college (range over the ${CLUBS.length} clubs and ${BRANCHES.length} branches): required+bonus worst · reasonable · everything by junior year · everything`);
for (const [c, rs] of Object.entries(byCol)) { const f = (g) => fmt([Math.min(...rs.map(g)), Math.max(...rs.map(g))]); console.log(`  ${c.padEnd(7)} ${f((r) => r.base4).padEnd(11)} · ${f((r) => r.reas4).padEnd(11)} · ${f((r) => r.max3).padEnd(11)} · ${f((r) => r.max4)}`); }

// variant parity: every slot's variants pay the same once choices are counted at their best
const bad = [];
for (const ch of CHAPTERS) {
  const slots = {};
  for (const q of ch.quests) if (q.only) { const b = q.id.split(".")[0]; (slots[b] ??= []).push(q.reward.pts + choiceRange(q.objs)[1]); }
  for (const q of ch.sides) if (q.only?.branch) { const b = "side:" + q.id.split(".")[0]; (slots[b] ??= []).push(q.reward.pts + choiceRange(q.objs)[1]); }
  for (const [b, v] of Object.entries(slots)) if (Math.max(...v) !== Math.min(...v)) bad.push(`${b}: ${Math.min(...v)}–${Math.max(...v)}`);
}
const checks = [
  [`every path reaches ${GRAD_POINTS} with reasonable play (min ${Math.round(R4[0])})`, R4[0] >= GRAD_POINTS + 200],
  [`no path is graded by required quests alone (max ${Math.round(B4[1])} < ${GRAD_POINTS})`, B4[1] < GRAD_POINTS],
  [`every path can still make it doing everything (min ${Math.round(M4[0])} ≥ ${GRAD_POINTS + 1000})`, M4[0] >= GRAD_POINTS + 1000],
  [`not reachable by the end of junior year (max ${Math.round(M3[1])} < ${GRAD_POINTS})`, M3[1] < GRAD_POINTS],
  [`variant slots pay the same${bad.length ? ` (${bad.join(", ")})` : ""}`, bad.length === 0],
  [`every path gets every required slot on every branch${missing.size ? ` (missing: ${[...missing].slice(0, 6).join(", ")}…)` : ""}`, missing.size === 0],
];
console.log("");
for (const [t, v] of checks) console.log(`${v ? "✓" : "✗"} ${t}`);
if (process.argv.includes("--json")) console.log(JSON.stringify(rows.map(({ Y, ...r }) => r)));
const pass = checks.every((c) => c[1]);
console.log(pass ? "STORY BALANCE: PASS" : "STORY BALANCE: FAIL");
process.exit(pass ? 0 : 1);

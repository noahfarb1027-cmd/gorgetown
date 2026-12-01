#!/usr/bin/env node
// Story Mode balance table (docs/STORY.md §2): reads the quest definitions (client/src/story/quests/**, bundled in
// memory with esbuild) and tabulates the Big Red Points available per year for every college × club path:
//   req      — required quests' rewards + the lowest-scoring pick at every choice (worst case)
//   choice+  — extra points the best picks add
//   play     — the per-activity bonus every required activity objective earns (+15 pass, ≤ 3 per activity a semester)
//   sides    — every side quest open that year (+ its activity bonus)
//   enc      — campus encounters (random side moments, story/encounters.ts), if present
// Also a minigame-variety table (prelim plays, collect hunts, back-to-back repeats per path; see below).
// Then checks: (1) every path reaches GRAD_POINTS by the degree audit with required + bonuses + a few sides (slack),
// (2) no path can reach it by the end of junior year even doing everything (not trivial), (3) college/club variants
// of one slot are worth the same. Branches (docs/STORY.md §5b, `only.branch`): every path is also walked on each story
// branch — Riley close / mended / apart × sophomore focus books / scene × summer intern / research (Theo's advice
// variants all pay the same, one is counted) — and a branch variant must pay what its slot's other variants pay.
//   Usage: node scripts/qa/story_balance.mjs [--md] [--json]
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { existsSync, readFileSync, readdirSync } from "node:fs";

// GT_STORY_ROOT: tabulate another checkout's story (e.g. `git archive HEAD client shared | tar -x -C /tmp/head`) for a before/after
const root = process.env.GT_STORY_ROOT ? path.resolve(process.env.GT_STORY_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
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
const by2 = (rs, f) => [Math.min(...rs.map(f)), Math.max(...rs.map(f))];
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
// ── minigame variety (docs/STORY.md §2b): what one player actually plays on their path ──
// Per college × club × branch path, required quests in story order (one variant per slot) + that path's side quests:
//   prelim — play("prelim") steps (also the "quiz", "exam", "debrief" beats): exactly PRELIMS per path, ~one a year
//   collect — collect steps (lost IDs / plaques), required or side: at most MAX_COLLECT per path
//   repeats — the same minigame twice in a row in the required sequence, with every `any` on its preferred option and
//             again on its fallback (a talk instead of the dragon build, the slope sprint when there's no snow)
// Also: every play key is a real activity (client/src/activities/games/*.ts) and every quest id clock.ts dates exists.
const PRELIMS = 4, MAX_COLLECT = 2;
const ACT_KEYS = new Set(readdirSync(path.join(root, "client/src/activities/games")).filter((f) => f.endsWith(".ts")).map((f) => f.slice(0, -3)));
// all: every alternative of an `any`; "first" / "last": only its preferred / fallback option (the fallback is what a
// player gets out of season: no dragon week, no snow)
const leafPlays = (objs, all = true) => objs.flatMap((o) => (o.k === "play" ? [o.key] : o.k === "any" ? leafPlays(all === true ? o.of : all === "last" ? o.of.slice(-1) : o.of.slice(0, 1), all) : []));
const leafCollects = (objs) => objs.flatMap((o) => (o.k === "collect" ? [o.n] : o.k === "any" ? leafCollects(o.of) : []));
const unknownKeys = new Set();
for (const ch of CHAPTERS) for (const q of [...ch.quests, ...ch.sides]) for (const k of leafPlays(q.objs)) if (!ACT_KEYS.has(k)) unknownKeys.add(`${q.id}: ${k}`);
for (const e of ENCOUNTERS) for (const k of leafPlays(e.q.objs)) if (!ACT_KEYS.has(k)) unknownKeys.add(`${e.q.id}: ${k}`);
function variety(col, club, br) {
  const prelims = [], collects = [], seq = [], alt = [], perYear = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const ch of CHAPTERS) {
    const slots = new Set();
    for (const q of ch.quests.filter((q) => fits(q, col, club, br))) {
      const b = q.id.split(".")[0]; if (slots.has(b)) continue; slots.add(b);
      for (const k of leafPlays(q.objs, "first")) seq.push({ k, id: q.id });
      for (const k of leafPlays(q.objs, "last")) alt.push({ k, id: q.id });
      const np = leafPlays(q.objs).filter((k) => k === "prelim").length; if (np) { prelims.push(q.id); perYear[ch.year] += np; }
      for (const n of leafCollects(q.objs)) collects.push(`${q.id}(${n})`);
    }
    for (const q of ch.sides.filter((q) => fits(q, col, club, br))) {
      if (leafPlays(q.objs).includes("prelim")) prelims.push(q.id);
      for (const n of leafCollects(q.objs)) collects.push(`${q.id}(${n})`);
    }
  }
  const repeats = new Set();
  for (const sq of [seq, alt]) for (let i = 1; i < sq.length; i++) if (sq[i].k === sq[i - 1].k) repeats.add(`${sq[i - 1].id} → ${sq[i].id} (${sq[i].k})`);
  return { prelims, collects, repeats: [...repeats], perYear, keys: new Set(seq.map((s) => s.k)).size };
}
const vrows = [];
for (const c of COLLEGES) for (const k of CLUBS) for (const br of BRANCHES) vrows.push({ col: c.id, club: k.id, br, ...variety(c.id, k.id, br) });
console.log(`\nMinigames per path (range over clubs × branches): prelim plays (per year) · collect hunts · distinct minigames in required quests`);
for (const c of COLLEGES) {
  const rs = vrows.filter((r) => r.col === c.id), f = (g) => fmt([Math.min(...rs.map(g)), Math.max(...rs.map(g))]);
  const r0 = rs.find((r) => r.club === "band") ?? rs[0];
  console.log(`  ${c.id.padEnd(7)} prelim ${f((r) => r.prelims.length).padEnd(5)} (${[1, 2, 3, 4].map((y) => f((r) => r.perYear[y])).join("/")}) · collect ${f((r) => r.collects.length).padEnd(5)} · distinct ${f((r) => r.keys)}`);
  console.log(`          prelims: ${r0.prelims.join(", ")}`);
  console.log(`          collect: ${[...new Set(rs.flatMap((r) => r.collects))].join(", ") || "—"}`);
}
const clubPrelim = [...new Set(vrows.filter((r) => r.prelims.some((id) => id.includes("_club."))).map((r) => r.club))];
if (clubPrelim.length) console.log(`  clubs that add a prelim: ${clubPrelim.join(", ")}`);
const badPrelim = vrows.filter((r) => r.prelims.length !== PRELIMS), badCollect = vrows.filter((r) => r.collects.length > MAX_COLLECT), badRepeat = vrows.filter((r) => r.repeats.length);
const pathName = (r) => `${r.col}/${r.club}/${r.br.riley}/${r.br.focus}/${r.br.summer}`;
const clockSrc = readFileSync(path.join(root, "client/src/story/clock.ts"), "utf8");
const clockIds = [...new Set([...clockSrc.matchAll(/\b((?:y[1-4][fs]|grad)_[a-z0-9_.]+)"?\s*:/g)].map((m) => m[1]))];
const allIds = CHAPTERS.flatMap((ch) => [...ch.quests, ...ch.sides].map((q) => q.id));
const baseIds = new Set(allIds.flatMap((id) => id.split(".").map((_, i, a) => a.slice(0, i + 1).join(".")))); // every id and id prefix
const badClock = clockIds.filter((id) => !baseIds.has(id));

// ── no filler (docs/STORY.md §2b): every step gives the player something ──
// ok: a minigame (play), a live event, decorating, a hunt (collect), a real choice (choose, or a talk that ends in one),
// housing picks, the tutorial / degree audit / ceremony. A step with none of these must carry `reveal: "<why>"`
// (kit.ts reveal(): a short story payoff); reveals are capped per year per path. Anything else is filler: walk
// somewhere and nothing happens, enter a building to tick a box, a talk that only chats, a wait for the clock.
const MAX_REVEAL = 4;
const OK_KINDS = new Set(["play", "event", "decorate", "collect", "choice", "dorm", "move", "tut", "reqs", "ceremony"]);
const stepKind = (o) => o.k === "any" ? (o.of.every((l) => stepKind(l) !== "filler") ? (o.of.some((l) => stepKind(l) === "reveal") ? "reveal" : "ok") : "filler")
  : OK_KINDS.has(o.k) || (o.k === "talk" && o.choice) ? "ok" : o.reveal ? "reveal" : "filler";
const fillerAll = new Map(); // "id #n: text" → year
for (const ch of CHAPTERS) for (const q of [...ch.quests, ...ch.sides]) q.objs.forEach((o, i) => { if (stepKind(o) === "filler") fillerAll.set(`${q.id} #${i + 1} ${o.k}: ${o.t}`, ch.year); });
for (const e of ENCOUNTERS) e.q.objs.forEach((o, i) => { if (stepKind(o) === "filler") fillerAll.set(`${e.q.id} #${i + 1} ${o.k}: ${o.t}`, "enc"); });
function steps(col, club, br) {
  const y = { 1: z(), 2: z(), 3: z(), 4: z(), 5: z() }; function z() { return { steps: 0, filler: 0, reveal: 0 }; }
  for (const ch of CHAPTERS) {
    const slots = new Set();
    const qs = [...ch.quests.filter((q) => fits(q, col, club, br)).filter((q) => { const b = q.id.split(".")[0]; if (slots.has(b)) return false; slots.add(b); return true; }), ...ch.sides.filter((q) => fits(q, col, club, br))];
    for (const q of qs) for (const o of q.objs) { const k = stepKind(o); y[ch.year].steps++; if (k === "filler") y[ch.year].filler++; if (k === "reveal") y[ch.year].reveal++; }
  }
  return y;
}
const srows = []; for (const c of COLLEGES) for (const k of CLUBS) for (const br of BRANCHES) srows.push({ col: c.id, club: k.id, br, Y: steps(c.id, k.id, br) });
const encSteps = ENCOUNTERS.reduce((a, e) => a + e.q.objs.length, 0), encFill = ENCOUNTERS.reduce((a, e) => a + e.q.objs.filter((o) => stepKind(o) === "filler").length, 0);
console.log(`\nSteps per path and year (required + side quests; range over colleges × clubs × branches): steps · filler · reveals`);
for (const n of [1, 2, 3, 4, 5]) { const f = (g) => fmt(by2(srows, g)); console.log(`  ${(yl[n] + (n === 5 ? " (grad)" : "")).padEnd(20)} ${f((r) => r.Y[n].steps).padEnd(7)} · filler ${f((r) => r.Y[n].filler).padEnd(5)} · reveals ${f((r) => r.Y[n].reveal)}`); }
console.log(`  ${"Encounters".padEnd(20)} ${String(encSteps).padEnd(7)} · filler ${encFill}`);
if (fillerAll.size) { console.log(`  filler steps (${fillerAll.size}):`); for (const [k, v] of fillerAll) if (process.argv.includes("--filler")) console.log(`    [${v}] ${k}`); }
// enter-then-leave: never send the player into a building just to send them back out. An `enter` must be followed, in
// the same quest, by a step that happens INSIDE that building (a minigame whose venue is a hotspot in it); an enter
// followed by a talk / go / time at the same building (the NPC waits outside the door) or by nothing indoors fails.
const VENUE = new Map(); // activity key → { fac, hotspot } (parsed from client/src/activities/games/*.ts)
for (const f of readdirSync(path.join(root, "client/src/activities/games")).filter((x) => x.endsWith(".ts"))) {
  const m = readFileSync(path.join(root, "client/src/activities/games", f), "utf8").match(/venue:\s*\{([^}]*)/);
  if (m) VENUE.set(f.slice(0, -3), { fac: m[1].match(/fac:\s*"([^"]+)"/)?.[1], hotspot: m[1].match(/hotspot:\s*"([^"]+)"/)?.[1] });
}
const atFac = (o) => (o && typeof o.at === "object" && o.at && "fac" in o.at ? o.at.fac : null);
const enterChains = [];
const scanEnter = (id, objs) => objs.forEach((o, i) => {
  if (o.k !== "enter") return;
  const nx = objs[i + 1], v = nx?.k === "play" ? VENUE.get(nx.key) : null;
  const inside = !!(v && v.hotspot && o.fac.includes(v.fac));
  if (inside) return;
  const why = !nx ? "nothing after it" : ["talk", "go", "time"].includes(nx.k) && o.fac.includes(atFac(nx)) ? `then ${nx.k} outside the same building` : `nothing to do inside (next: ${nx.k})`;
  enterChains.push(`${id}: enter ${o.fac[0]} ("${o.t}") → ${why}`);
});
for (const ch of CHAPTERS) for (const q of [...ch.quests, ...ch.sides]) scanEnter(q.id, q.objs);
for (const e of ENCOUNTERS) scanEnter(e.q.id, e.q.objs);
if (process.argv.includes("--chains")) for (const c of enterChains) console.log("  enter chain: " + c);

// decorating is a beat once (freshman unpack): later moves carry the layout over (dorm/state.ts carryLayout)
const decoSteps = (col, club, br) => CHAPTERS.flatMap((ch) => { const sl = new Set(); return [...ch.quests.filter((q) => fits(q, col, club, br)).filter((q) => { const b = q.id.split(".")[0]; if (sl.has(b)) return false; sl.add(b); return true; }), ...ch.sides.filter((q) => fits(q, col, club, br))].flatMap((q) => q.objs.filter((o) => o.k === "decorate").map(() => q.id)); });
const badDeco = []; for (const c of COLLEGES) for (const k of CLUBS) for (const br of BRANCHES) { const d = decoSteps(c.id, k.id, br); if (d.length > 1) badDeco.push(`${c.id}/${k.id}: ${d.join(", ")}`); }
const badFill = srows.filter((r) => [1, 2, 3, 4, 5].some((n) => r.Y[n].filler > 0)), badReveal = srows.filter((r) => [1, 2, 3, 4, 5].some((n) => r.Y[n].reveal > MAX_REVEAL));

const checks = [
  [`no filler steps anywhere (${fillerAll.size}${fillerAll.size ? `, e.g. ${[...fillerAll.keys()].slice(0, 3).join(" | ")}; --filler lists them` : ""})`, fillerAll.size === 0 && badFill.length === 0],
  [`no enter-then-leave: every enter leads to something inside (${enterChains.length}${enterChains.length ? `, e.g. ${enterChains.slice(0, 2).join(" | ")}; --chains lists them` : ""})`, enterChains.length === 0],
  [`at most one decorate step per path${badDeco.length ? ` (${badDeco.length} paths, e.g. ${badDeco[0]})` : ""}`, badDeco.length === 0],
  [`at most ${MAX_REVEAL} flagged reveals a year on every path${badReveal.length ? ` (${badReveal.length} paths over, e.g. ${pathName(badReveal[0])})` : ""}`, badReveal.length === 0],
  [`exactly ${PRELIMS} prelim plays on every path${badPrelim.length ? ` (${badPrelim.length} paths off, e.g. ${pathName(badPrelim[0])}: ${badPrelim[0].prelims.join(", ")})` : ""}`, badPrelim.length === 0],
  [`at most ${MAX_COLLECT} collect hunts on every path${badCollect.length ? ` (${badCollect.length} paths over, e.g. ${pathName(badCollect[0])}: ${badCollect[0].collects.join(", ")})` : ""}`, badCollect.length === 0],
  [`no minigame twice in a row${badRepeat.length ? ` (${badRepeat.length} paths, e.g. ${pathName(badRepeat[0])}: ${badRepeat[0].repeats.join("; ")})` : ""}`, badRepeat.length === 0],
  [`every play key is a registered activity${unknownKeys.size ? ` (${[...unknownKeys].join(", ")})` : ""}`, unknownKeys.size === 0],
  [`every quest id in clock.ts exists${badClock.length ? ` (${badClock.join(", ")})` : ""}`, badClock.length === 0],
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

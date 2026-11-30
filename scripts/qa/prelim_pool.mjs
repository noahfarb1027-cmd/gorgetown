#!/usr/bin/env node
/**
 * The Prelim's question pool (client/src/activities/games/prelim_draw.ts + client/public/campus/trivia.json):
 *   · no architect / designer / architectural-style question anywhere in the bank (the Prelim and Trivia Night share it)
 *   · every hand-written question (data/trivia_curated.json) has a web source, 3 distinct wrong answers, a level, and
 *     no alcohol / drug content
 *   · a run: 12 questions, no repeats, ≥ 5 categories, mostly hand-written, easier first
 *   · across runs (the localStorage "seen" list): nothing repeats until its pool has been used up (≈ 6 runs)
 * Usage: npx tsx scripts/qa/prelim_pool.mjs
 */
import fs from "node:fs";
import { drawPrelim, NO_ARCH, PRELIM_N } from "../../client/src/activities/games/prelim_draw.ts";

let bad = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) bad++; };
const bank = JSON.parse(fs.readFileSync("client/public/campus/trivia.json", "utf8")).questions;
const cur = JSON.parse(fs.readFileSync("data/trivia_curated.json", "utf8")).questions;

const arch = bank.filter((q) => NO_ARCH.test(q.q));
ok(arch.length === 0, `no architect / style questions in trivia.json (${bank.length} questions${arch.length ? `; e.g. "${arch[0].q}"` : ""})`);
const BOOZE = /\b(beer|alcohol|drunk|drink(ing)?|zinck|tavern\b|pub\b|keg|wine|vodka|weed|marijuana|drug)/i;
ok(!bank.some((q) => BOOZE.test(q.q + " " + q.options.join(" "))), "no alcohol / drug content");
ok(cur.every((c) => /^https:\/\//.test(c.source) && c.wrong.length === 3 && new Set([c.a, ...c.wrong]).size === 4 && [1, 2, 3].includes(c.level)), `${cur.length} hand-written questions: source URL, 3 distinct wrong answers, level 1–3`);
ok(cur.every((c) => bank.some((q) => q.q === c.q && q.options[q.answer] === c.a)), "every hand-written question is in trivia.json with the right answer");
const lv = [1, 2, 3].map((l) => cur.filter((c) => c.level === l).length);
ok(lv.every((n) => n >= 6), `mixed difficulty (easy ${lv[0]} · medium ${lv[1]} · hard ${lv[2]})`);

let s = 7; const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
const seen = new Set(); let repeatsAcross = 0;
const CYCLE = Math.floor(cur.length / 9); // runs before the hand-written pool has been used up and starts over
const everAsked = new Set();
for (let run = 0; run < 10; run++) {
  const pick = drawPrelim(bank, rand, seen); // (clears a used-up pool from `seen`, as in prelim.ts)
  const cats = new Set(pick.map((q) => q.cat)), curated = pick.filter((q) => q.curated).length;
  const levels = pick.map((q) => q.level ?? 2), easyFirst = levels.slice(0, 4).reduce((a, b) => a + b, 0) <= levels.slice(-4).reduce((a, b) => a + b, 0);
  if (run < 3) console.log(`   run ${run + 1}: ${pick.map((q) => `[${q.cat}] ${q.q.slice(0, 48)}`).join("\n          ")}`);
  ok(pick.length === PRELIM_N && new Set(pick.map((q) => q.q)).size === PRELIM_N, `run ${run + 1}: ${PRELIM_N} questions, none repeated`);
  ok(cats.size >= 5 && curated >= 8 && easyFirst, `run ${run + 1}: ${cats.size} categories, ${curated} hand-written, easier first`);
  if (run < CYCLE) repeatsAcross += pick.filter((q) => everAsked.has(q.q)).length;
  for (const q of pick) { seen.add(q.q); everAsked.add(q.q); }
}
ok(repeatsAcross === 0, `first ${CYCLE} runs (one full cycle of the ${cur.length} hand-written questions): no question repeated across runs (${repeatsAcross} repeats)`);
ok(everAsked.size >= cur.length + 10 * (PRELIM_N - 9) * 0.9, `10 runs asked ${everAsked.size} different questions (rotation)`);
console.log(`\n${bad ? `${bad} FAILED` : "all passed"}`);
process.exit(bad ? 1 : 0);

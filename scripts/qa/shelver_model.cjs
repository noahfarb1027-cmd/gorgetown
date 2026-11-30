#!/usr/bin/env node
/**
 * Library Shelver pass-rate model: replays the shelf / cart generators and the judge of
 * client/src/activities/games/shelver.ts BEFORE and AFTER the "explain it + easier start" pass, for simulated players
 * (2000 runs each). Keep the AFTER generator in sync with the game (LEVEL_AT, shelfFor, cartFor, locks, grace).
 *
 * Player model (per book): the player compares the cart's call number with the neighbours of the right gap. Each
 * comparison is decided by one LC step: 0 letters, 1 class number, 2 Cutter letter, 3 Cutter decimal. A step the
 * player doesn't "know" yet is a coin flip they often lose (misconceptions: "QA 76 < QA 9" digit-by-digit,
 * ".B18 > .B2"); a known step still slips a little. Steps are learnt from teaching moments: the intro / level-up
 * message for that step, and the feedback after a miss on it (BEFORE: generic "compare the Cutter number";
 * AFTER: the exact pair and reason, then the book slides into place). Think time grows with the number of label
 * parts read and the step that decides; misses cost the lock time.
 * The in-browser bot (node scripts/qa/games.cjs --only=shelver) checks the real game end to end; this checks balance.
 * Usage: node scripts/qa/shelver_model.cjs
 */
let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = (a) => a[Math.floor(r() * a.length)];
const CLASSES = [["BF", 1, 990], ["DA", 1, 995], ["E", 11, 909], ["F", 1, 975], ["HB", 1, 3840], ["HD", 28, 9999], ["NA", 1, 9428], ["PR", 1, 9680], ["PS", 1, 3626], ["Q", 1, 390], ["QA", 1, 939], ["QH", 1, 705], ["SB", 1, 1110], ["TK", 1, 9971]];
const classOf = (c) => CLASSES.find((x) => x[0] === c) ?? CLASSES[0];
const cmp = (a, b) => { for (let i = 0; i < a.key.length; i++) { if (a.key[i] < b.key[i]) return -1; if (a.key[i] > b.key[i]) return 1; } return 0; };
const decider = (a, b) => { for (let i = 0; i < 4; i++) if (a.key[i] !== b.key[i]) return i; return 3; };
const RUN = 6, TIME = 90, PASS = 10;

// ───────── BEFORE: 4-part numbers from the first book, half the books share a class with a neighbour ─────────
const B = {
  makeBook(near) {
    const [cls, lo, hi] = near && r() < 0.5 ? classOf(near.key[0]) : pick(CLASSES);
    const num = near && near.key[0] === cls && r() < 0.4 ? Math.floor(near.key[1]) : lo + Math.floor(r() * (hi - lo));
    const dec = r() < 0.25 ? Math.floor(r() * 9) + 1 : 0;
    const cut = String.fromCharCode(65 + Math.floor(r() * 26)) + String(10 + Math.floor(r() * 89));
    const year = 1950 + Math.floor(r() * 75);
    // (year is the 5th key; it only decides on a full tie, which the 4-step player model ignores)
    return { parts: 4, key: [cls, num + dec / 10, cut[0], Number("0." + cut.slice(1)), year] };
  },
  play(P) {
    let shelf = Array.from({ length: RUN }, () => B.makeBook()).sort(cmp), cur = B.makeBook(), placed = 0, right = 0, clock = 0, el = 0;
    const know = P.prior.slice();
    const gap = () => { let i = 0; while (i < shelf.length && cmp(shelf[i], cur) <= 0) i++; return i; };
    while (clock < TIME) {
      const w = gap(), steps = [w > 0 ? decider(shelf[w - 1], cur) : -1, w < shelf.length ? decider(cur, shelf[w]) : -1].filter((d) => d >= 0);
      const think = thinkTime(P, shelf, cur, 4);
      el += think; if (placed >= 2 || el > 20) clock += placed >= 2 ? think : Math.max(0, el - 20); // tutorial: clock waits ≤ 20 s for 2 books
      if (clock >= TIME) break;
      const ok = steps.every((d) => r() > errOf(P, know, d)); placed++;
      if (ok) { right++; shelf.splice(w, 0, cur); if (shelf.length > RUN) shelf.splice(w < RUN / 2 ? shelf.length - 1 : 0, 1); }
      else { const d = Math.max(...steps); if (r() < P.learnVague) know[d] = 1; if (placed > 2) clock += 1.3; }
      if (placed % 5 === 0) shelf = Array.from({ length: RUN }, () => B.makeBook()).sort(cmp);
      cur = B.makeBook(placed >= 2 ? pick(shelf) : undefined);
    }
    return { right, placed, passed: right >= PASS };
  },
};

// ───────── AFTER: practice book, then letters → numbers → Cutters (mirrors shelver.ts) ─────────
const LEVEL_AT = [0, 3, 6];
const levelFor = (right) => (right >= LEVEL_AT[2] ? 2 : right >= LEVEL_AT[1] ? 1 : 0);
const CUTL = "ABCDEFGHJKLMNPRSTW";
function pickNum(lo, hi) { const m = [[1, 9], [10, 99], [100, 999], [1000, 9999]].filter(([a, b]) => a <= hi && b >= lo); const [a, b] = pick(m); const L = Math.max(a, lo), H = Math.min(b, hi); return L + Math.floor(r() * (H - L + 1)); }
const cutDigits = () => (r() < 0.45 ? String(1 + Math.floor(r() * 9)) : String(1 + Math.floor(r() * 9)) + String(1 + Math.floor(r() * 9)));
const mk = (cls, num, cut) => ({ parts: cut ? 3 : 2, key: [cls, num, cut ? cut[0] : "", cut ? Number("0." + cut.slice(1)) : 0] });
function shelfFor(lvl) {
  const out = [], dup = (b) => out.some((o) => cmp(o, b) === 0);
  if (lvl === 0) for (const c of [...CLASSES].sort(() => r() - 0.5).slice(0, RUN)) out.push(mk(c[0], pickNum(c[1], c[2]), null));
  else if (lvl === 1) { const cs = [...CLASSES].sort(() => r() - 0.5).slice(0, 2); for (let k = 0; out.length < RUN && k < 200; k++) { const c = pick(cs), b = mk(c[0], pickNum(c[1], c[2]), null); if (!dup(b)) out.push(b); } }
  else { const c = pick(CLASSES), nums = [pickNum(c[1], c[2]), pickNum(c[1], c[2])]; for (let k = 0; out.length < RUN && k < 200; k++) { const b = mk(c[0], pick(nums), pick([...CUTL]) + cutDigits()); if (!dup(b)) out.push(b); } }
  return out.sort(cmp);
}
function cartFor(lvl, shelf) {
  for (let k = 0; k < 80; k++) {
    let b;
    if (lvl === 0) { const free = CLASSES.filter((c) => !shelf.some((s) => s.key[0] === c[0])), c = pick(free.length ? free : CLASSES); b = mk(c[0], pickNum(c[1], c[2]), null); }
    else if (lvl === 1) { const c = classOf(pick(shelf).key[0]); b = mk(c[0], pickNum(c[1], c[2]), null); }
    else { const nb = pick(shelf), c = classOf(nb.key[0]); b = mk(c[0], r() < 0.7 ? nb.key[1] : pickNum(c[1], c[2]), (nb.key[2] && r() < 0.5 ? nb.key[2] : pick([...CUTL])) + cutDigits()); }
    if (!shelf.some((s) => cmp(s, b) === 0)) return b;
  }
  return mk("BF", 1 + Math.floor(r() * 990), null);
}
const A = {
  play(P) {
    let lvl = 0, shelf = shelfFor(0), cur = cartFor(0, shelf), placed = 0, right = 0, clock = 0, practice = true;
    const know = P.prior.slice(); know[0] = Math.max(know[0], r() < P.teach ? 1 : 0); // practice book explains the letters
    const gap = () => { let i = 0; while (i < shelf.length && cmp(shelf[i], cur) < 0) i++; return i; };
    const shelve = (w) => { shelf.splice(w, 0, cur); if (shelf.length > RUN) shelf.splice(w < RUN / 2 ? shelf.length - 1 : 0, 1); };
    while (clock < TIME) {
      const w = gap(), steps = [w > 0 ? decider(shelf[w - 1], cur) : -1, w < shelf.length ? decider(cur, shelf[w]) : -1].filter((d) => d >= 0);
      if (practice) { practice = false; shelve(w); cur = cartFor(0, shelf); continue; } // answer shown, no clock
      const think = thinkTime(P, shelf, cur, cur.parts); clock += think;
      if (clock >= TIME) break;
      const ok = steps.every((d) => r() > errOf(P, know, d)); placed++;
      if (ok) { right++; clock += 0.25; }
      else { const d = Math.max(...steps); if (r() < P.learnExact) know[d] = 1; clock += 1.6; }
      shelve(w);
      const lv = levelFor(right);
      if (lv !== lvl) { lvl = lv; shelf = shelfFor(lvl); clock += 0.6 - 2.5; for (const d of lvl === 1 ? [1] : [2, 3]) if (r() < P.teach) know[d] = 1; } // 2.5 s grace (clock waits), 0.6 s lock
      cur = cartFor(lvl, shelf);
    }
    return { right, placed, passed: right >= PASS };
  },
};

/** Seconds to decide + act: read the cart (parts), scan the shelf left to right comparing with each spine until one
 *  sorts after the cart's book (each comparison costs more the deeper the deciding step), then tap. */
function thinkTime(P, shelf, cur, parts) {
  let t = P.base + P.perPart * parts;
  for (const s of shelf) { t += P.perCmp * (decider(s, cur) + 1) * (parts / 2); if (cmp(s, cur) > 0) break; }
  return t * Math.exp(P.sd * gauss() - (P.sd * P.sd) / 2);
}
function errOf(P, know, d) { return P.slip + (know[d] ? 0 : P.unknown[d]); }
function gauss() { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }

// prior: does the player already know step d (letters, number, Cutter letter, Cutter decimal)? 1 = yes.
// unknown[d]: extra miss chance while they don't. teach: chance a level message / practice teaches the step.
const PLAYERS = {
  "librarian (knows LC, quick)": { base: 1.2, perPart: 0.25, perCmp: 0.15, sd: 0.2, slip: 0.02, prior: [1, 1, 1, 1], unknown: [0, 0, 0, 0], teach: 1, learnExact: 1, learnVague: 1 },
  "casual first-timer": { base: 2.4, perPart: 0.5, perCmp: 0.35, sd: 0.35, slip: 0.06, prior: [1, 0, 1, 0], unknown: [0.3, 0.35, 0.25, 0.5], teach: 0.6, learnExact: 0.75, learnVague: 0.35 },
  "slow first-timer": { base: 3.2, perPart: 0.6, perCmp: 0.45, sd: 0.4, slip: 0.08, prior: [1, 0, 1, 0], unknown: [0.3, 0.4, 0.3, 0.5], teach: 0.5, learnExact: 0.6, learnVague: 0.3 },
  "careless (rushes, 15% slips)": { base: 1.6, perPart: 0.3, perCmp: 0.2, sd: 0.35, slip: 0.15, prior: [1, 0, 1, 0], unknown: [0.3, 0.35, 0.25, 0.5], teach: 0.4, learnExact: 0.5, learnVague: 0.25 },
  "lost (guesses half the time)": { base: 2.5, perPart: 0.5, perCmp: 0.3, sd: 0.5, slip: 0.4, prior: [0, 0, 0, 0], unknown: [0.4, 0.4, 0.4, 0.4], teach: 0.2, learnExact: 0.2, learnVague: 0.1 },
};
const N = 2000;
for (const [name, G] of [["BEFORE (4-part numbers from book 1)", B], ["AFTER (practice → letters → numbers → Cutters)", A]]) {
  console.log(`\n${name}: pass = ${PASS} right in ${TIME} s`);
  for (const [k, P] of Object.entries(PLAYERS)) {
    let p = 0, rt = 0, pl = 0;
    for (let i = 0; i < N; i++) { const o = G.play(P); p += o.passed; rt += o.right; pl += o.placed; }
    console.log(`  ${k.padEnd(32)} pass ${(100 * p / N).toFixed(0).padStart(3)}%   right ${(rt / N).toFixed(1).padStart(4)}   accuracy ${(100 * rt / Math.max(1, pl)).toFixed(0)}%`);
  }
}

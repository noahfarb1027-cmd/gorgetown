/**
 * Story branches (docs/STORY.md §5b): what your earlier choices change later. The quests themselves carry
 * `only.branch` (quests/y2–y4.ts); this file holds the rest — "remember when…" texts that land when a semester opens,
 * the recap of your key decisions (yearbook page, Phone → Story → Record) and the Commencement epilogue.
 * Pure data + derived text, no DOM.
 */
import type { ChoiceDef, Obj } from "./types";
import { CLUBS, COLLEGES } from "./types";
import { CHAPTERS } from "./quests";
import { ENCOUNTERS } from "./encounters";
import { branchOf, rileyAtGrad, type Save } from "./state";

/** A text that arrives when chapter `ch` opens, if `when` holds (once per story). */
export interface Callback { id: string; ch: number; from: string; when: (s: Save) => boolean; text: string }

export const CALLBACKS: Callback[] = [
  { id: "cb_y2_books", ch: 2, from: "jordan", when: (s) => branchOf(s, "focus") === "books", text: "remember finals at Olin, when you said \"all in on classes\"? I'm holding you to it. study group this fall. you're in." },
  { id: "cb_y2_scene", ch: 2, from: "nia", when: (s) => branchOf(s, "focus") === "scene", text: "Jordan tells me you're \"putting yourself out there\" this year. Good. Open house at the Straight is the first big night — I'll find you." },
  { id: "cb_y2_drift", ch: 2, from: "maya", when: (s) => branchOf(s, "riley") === "drift", text: "Haven't seen you and Riley together since the cereal thing. You okay? You don't have to answer. But think about it." },
  { id: "cb_y3_close", ch: 4, from: "riley", when: (s) => branchOf(s, "riley") === "close", text: "remember freshman year when you owned up about the 2 a.m. lamp? I tell that story at every party. junior year let's GO" },
  { id: "cb_y3_mended", ch: 4, from: "riley", when: (s) => branchOf(s, "riley") === "mended", text: "remember the Straight, the two coffees, the apology? best thing that happened to me sophomore year. making soup tonight, come over" },
  { id: "cb_y3_apart", ch: 4, from: "jordan", when: (s) => branchOf(s, "riley") === "apart", text: "saw Riley in Collegetown. they asked how you were. didn't know what to say. anyway — coffee?" },
  { id: "cb_y4_intern", ch: 6, from: "recruiter", when: (s) => branchOf(s, "summer") === "intern", text: "Great summer! The team still talks about your final presentation. We'll be in Ithaca for your capstone in the spring — let's talk about what's next." },
  { id: "cb_y4_research", ch: 6, from: "alvarez", when: (s) => branchOf(s, "summer") === "research", text: "Your summer data is lovely. Keep going: the undergraduate research symposium in Weill Hall wants it next to your capstone in the spring." },
  { id: "cb_y4s_theo", ch: 7, from: "maya", when: (s) => branchOf(s, "advice") !== "none", text: "Theo keeps telling everyone what a senior told him on the North lawn. Pretty sure that senior was you. He wants to show you something (Phone → Story, side quests)." },
];

/** Every choice card in the story, by id (to label a recorded pick). */
const CHOICES = new Map<string, ChoiceDef>();
const walk = (objs: Obj[]) => { for (const o of objs) { if (o.k === "any") walk(o.of); else if ((o.k === "talk" || o.k === "choice") && o.choice && !CHOICES.has(o.choice.id)) CHOICES.set(o.choice.id, o.choice); } };
for (const c of CHAPTERS) for (const q of [...c.quests, ...c.sides]) walk(q.objs);
for (const e of ENCOUNTERS) walk(e.q.objs);
const strip = (t: string) => t.replace(/^["“]|["”]$/g, "").replace(/^"|"$/g, "");
export function pickLabel(id: string, pick: string | undefined): string | null {
  if (!pick) return null;
  const o = CHOICES.get(id)?.options.find((x) => x.id === pick);
  return o ? strip(o.label) : null;
}

/** The key decisions of this story, as [label, what you chose → what it led to] rows (only the ones made so far). */
export function decisions(s: Save): [string, string][] {
  const c = s.choices, out: [string, string][] = [];
  const col = COLLEGES.find((x) => x.id === c.college);
  if (col) out.push(["College", c.declare && c.declare !== "stay" ? `${col.short} (internal transfer, sophomore spring)` : col.short]);
  const rb = branchOf(s, "riley");
  if (c.roomie1) {
    const how = { kind: "owned up and made peace", direct: "wrote a roommate agreement", maya: "asked Maya to help", avoid: "said \"sure, sure\" and changed nothing" }[c.roomie1] ?? c.roomie1;
    const then = rb === "close" ? "Riley stayed your friend" : rb === "mended" ? "you found Riley again at the Straight, sophomore fall" : rb === "apart" ? "you and Riley drifted apart" : "Riley went quiet";
    out.push(["Riley and the cereal incident", `You ${how} → ${then}`]);
  }
  const fb = branchOf(s, "focus");
  if (fb !== "none") out.push(["Sophomore year", fb === "books" ? "All in on classes → Jordan's study group in Olin, a TA job in Uris Hall" : "Putting yourself out there → the open house at the Straight, the open mic at the Temple of Zeus"]);
  const cl = CLUBS.find((x) => x.id === c.club);
  if (cl) out.push(["Club", cl.name]);
  const sb = branchOf(s, "summer");
  if (sb !== "none") out.push(["Summer after junior year", sb === "intern" ? "The internship in New York → your team at the capstone, a return offer" : "Research in Ithaca → the symposium in Weill Hall"]);
  const theo = pickLabel("advice", c.advice);
  if (theo) out.push(["Your advice for Theo", theo]);
  if (c.letter) out.push(["The letter to Riley", c.letter === "send" ? "Sent → Riley came to Commencement" : "Kept"]);
  const next = epilogueNext(s);
  if (next) out.push(["After Cornell", next]);
  return out;
}

function epilogueNext(s: Save): string | null {
  const c = s.choices;
  if (c.offer) return { accept: "Back to New York in August, return offer accepted", negotiate: "The return offer, starting in September", decline: "Turned down the offer to try something new" }[c.offer] ?? null;
  if (c.next) return { phd: "PhD applications, with Prof. Alvarez's first letter", job: "A job, carrying the research with you", gap: "A year off to see the world (postcards to Prof. Alvarez)" }[c.next] ?? null;
  return null;
}

/** Commencement: who's in the stands, and where the story goes next (finale.ts). */
export function epilogue(s: Save): { riley: string; lines: string[] } {
  const rb = branchOf(s, "riley");
  const riley = rileyAtGrad(s)
    ? rb === "close" ? "In the stands: Riley, holding a sign that says MY ROOMMATE (FRESHMAN YEAR) (FOREVER)."
      : rb === "mended" ? "In the stands: Riley, with two coffees. One is for you."
        : "In the stands, at the very end of a row: Riley. They got your letter."
    : "Riley's text, during the ceremony: \"watching the livestream from Collegetown. proud of you. really.\"";
  // the diploma card keeps it short: where you're headed (the full recap is on the yearbook page)
  const lines = decisions(s).filter(([k]) => k === "After Cornell").map(([k, v]) => `${k}: ${v}`);
  return { riley, lines };
}

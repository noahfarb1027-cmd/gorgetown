/**
 * Random campus encounters (docs/STORY.md §14): small optional moments that pop up between required quests — the
 * view from the Johnson Museum's fifth floor, office hours nobody goes to, a 3 a.m. fire alarm in February, a rainbow over Libe Slope,
 * a snow day with zero snowmen. Each one happens at most once per story; the engine rolls for one after a required
 * quest (seeded by the save, so the same story gets the same encounters), keeps at most one open at a time and one
 * per semester, and tracks it in the HUD. They are side quests underneath (server rows in 0010_story_v2.sql).
 * Pure data, no DOM.
 */
import type { Quest } from "./types";
import { F, SPOT, fac, go, q, reveal, talk } from "./quests/kit";

export interface Encounter {
  q: Quest;
  /** story years it can happen in */
  years: (1 | 2 | 3 | 4)[];
  /** "winter": story date Dec–Mar · "warm": Apr–Oct · "any" */
  when: "winter" | "warm" | "any";
  /** story clock hour while the encounter is tracked (the 3 a.m. alarm) */
  hour?: number;
  /** points it can be worth (reward + best choice), for scripts/qa/story_balance.mjs */
  pts: number;
}

export const ENCOUNTERS: Encounter[] = [
  {
    years: [1, 2, 3, 4], when: "any", pts: 60, hour: 16,
    q: q("enc_museum", "The Fifth Floor", "priya", "the Johnson Museum is free, it's open, and NOBODY goes up to the fifth floor. best view of Cayuga Lake on campus. go up, then meet me out front", [
      talk("priya", fac(F.johnson), [
        "I just came down from the fifth floor. From up there: the whole lake, the hills going blue, McGraw Tower poking up over the Arts Quad.",
        "I.M. Pei designed this building, and I'm convinced the fifth floor is the reason. I come here when I need to think.",
      ], "Meet Priya out front of the Johnson Museum", { id: "view", title: "The view from the fifth floor", prompt: "Priya: \"Okay. Pick your spot at the window. This is yours now.\"", options: [
        { id: "lake", label: "Cayuga Lake, all the way north", pts: 40, track: "explore", reply: "Priya: \"The lake person. I knew it.\"" },
        { id: "tower", label: "McGraw Tower and the Arts Quad", pts: 40, track: "explore", reply: "Priya: \"You can hear the chimes from up there at quarter past. Wait for it.\"" },
        { id: "slope", label: "Libe Slope at golden hour", pts: 40, track: "social", reply: "Priya: \"Everyone on the slope looks tiny and happy. Same.\"" },
      ] }),
    ], 20, "explore", 15, { photo: "The view from the fifth floor", done: "Priya: \"told you. best free thing on campus. don't tell anyone (tell everyone).\"" }),
  },
  {
    years: [1, 2, 3], when: "any", pts: 70, hour: 15,
    q: q("enc_hours", "Office Hours", "alvarez", "I hold office hours in Day Hall on Thursday afternoons. Nobody ever comes. There are clementines. Come?", [
      talk("alvarez", fac(F.day), ["Thursday, 3 p.m. Office hours are on the Day Hall steps today: too nice to sit inside. There are clementines."], "Catch Prof. Alvarez's office hours on the Day Hall steps", { id: "hours", title: "Office hours", prompt: "Prof. Alvarez pushes a bowl of clementines along the step. \"So. What's on your mind?\"", options: [
        { id: "major", label: "Ask what your major is actually for", pts: 40, track: "acad", reply: "Prof. Alvarez: \"...which is why everyone should take one class that scares them. Come back next week and tell me which.\"" },
        { id: "research", label: "Ask how people get into summer research", pts: 40, track: "acad", reply: "Prof. Alvarez: \"You ask. That's the whole secret. Here are three emails to send.\"" },
        { id: "hi", label: "\"Honestly? I just came to say hi.\"", pts: 40, track: "social", reply: "Prof. Alvarez: \"Best reason there is. Take two clementines.\"" },
      ] }),
    ], 70, "acad", 15),
  },
  {
    years: [1, 2], when: "winter", pts: 60, hour: 3.1,
    q: q("enc_alarm", "3 A.M. Fire Alarm", "maya", "🚨 FIRE ALARM. Everyone out NOW — coat, shoes, stairs not the elevator. Meet me out front of the building.", [
      talk("maya", "home", [
        "Everybody out! Keep moving — down the stairs, away from the doors. Headcount by the bike rack.",
        "It's 3 a.m. and about nine degrees. Somebody on the third floor microwaved popcorn for eleven minutes. Of course they did.",
        "Okay, everyone's here. Look up, though — you can see every single star from out here. Worth it? ...Don't answer that.",
        "Headcount question, for the floor log: what did you grab on your way out?",
      ], "Get outside your hall and check in with Maya", { id: "alarm", title: "What you grabbed", prompt: "Nine degrees. Everyone is in pyjamas.", options: [
        { id: "blanket", label: "Your blanket, and you're sharing it", pts: 20, track: "social", reply: "Maya: \"Four people under one blanket. Model citizens.\"" },
        { id: "laptop", label: "Your laptop. The essay is due at 9.", pts: 20, track: "acad", reply: "Maya: \"Valid. Terrifying, but valid.\"" },
        { id: "nothing", label: "Nothing. You just ran. Correctly.", pts: 20, track: "dorm", reply: "Maya: \"Textbook. Literally. That's what the training says.\"" },
      ] }),
    ], 40, "dorm", 15, { photo: "3 a.m. fire alarm", done: "All clear. Burnt popcorn, third floor. Back to bed — the stars were a nice touch." }),
  },
  {
    years: [1, 2, 3, 4], when: "warm", pts: 50, hour: 17.5,
    q: q("enc_rainbow", "Rainbow Over the Lake", "jordan", "GO TO THE TOP OF LIBE SLOPE RIGHT NOW. no questions. ok one question: do you like rainbows", [
      reveal(go(SPOT.libeTop, "Run to the top of Libe Slope"), "a full rainbow over Cayuga Lake: a yearbook photo you can only get right now"),
    ], 50, "explore", 15, { photo: "A rainbow over Cayuga Lake", done: "Jordan: \"told you. half of campus is just standing there staring. nobody's studying. beautiful.\"" }),
  },
  {
    years: [1, 2, 3, 4], when: "winter", pts: 50, hour: 11,
    q: q("enc_snowman", "Snow Day", "dev", "the Arts Quad has six inches of fresh snow and ZERO snowmen. this is a crisis. meet me by Ezra.", [
      talk("dev", SPOT.artsQuad, ["Six inches of perfect packing snow and the Arts Quad is EMPTY. Unacceptable.", "Okay. Design meeting. What are we building?"], "Build a snowman on the Arts Quad with Dev", { id: "snowman", title: "Snow day", prompt: "Dev is already rolling the base.", options: [
        { id: "ezra", label: "A tiny Ezra, facing the real Ezra", pts: 30, track: "social", reply: "Dev: \"he's beautiful. his name is Ezra Jr.\"" },
        { id: "dragon", label: "A snow dragon, early", pts: 30, track: "social", reply: "Dev: \"the build crew is going to be SO jealous.\"" },
        { id: "fort", label: "Forget snowmen: a fort", pts: 30, track: "ath", reply: "Dev: \"twelve people have joined. this is a war now.\"" },
      ] }),
    ], 20, "ath", 15, { photo: "Snow day on the Arts Quad", done: "Dev: \"photo's in the group chat. it will be gone by Tuesday. it will live forever in our hearts.\"" }),
  },
];

export const ENC_BY_ID = new Map(ENCOUNTERS.map((e) => [e.q.id, e]));
export const isEncounter = (id: string) => ENC_BY_ID.has(id);

const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
/**
 * Roll for an encounter after required quest `after` (deterministic per save). `month` is the story month (0-based).
 * Returns the encounter to start, or null.
 */
export function rollEncounter(o: { seed: number; after: string; year: number; month: number; done: Record<string, unknown>; open: Record<string, number>; ch: number; chance?: number }): Encounter | null {
  if (Object.keys(o.open).some((id) => !o.done[id])) return null; // one at a time
  if (Object.values(o.open).includes(o.ch)) return null; // one per semester
  const h = hash(`${o.seed}:${o.after}`);
  if ((h % 1000) / 1000 >= (o.chance ?? 0.4)) return null;
  const winter = o.month === 11 || o.month <= 2, warm = o.month >= 3 && o.month <= 9;
  const ok = ENCOUNTERS.filter((e) => !o.done[e.q.id] && !(e.q.id in o.open) && e.years.includes(o.year as 1) && (e.when === "any" || (e.when === "winter" ? winter : warm)));
  if (!ok.length) return null;
  // the seasonal ones first when it's their season (snow days and rainbows don't wait)
  const seasonal = ok.filter((e) => e.when !== "any");
  const pool = seasonal.length && (h >> 10) % 3 !== 0 ? seasonal : ok;
  return pool[(h >> 12) % pool.length];
}

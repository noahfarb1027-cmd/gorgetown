/**
 * Random campus encounters (docs/STORY.md §14): small optional moments that pop up between required quests — a lost
 * goose on the Arts Quad, office hours nobody goes to, a 3 a.m. fire alarm in February, a rainbow over Libe Slope,
 * a snow day with zero snowmen. Each one happens at most once per story; the engine rolls for one after a required
 * quest (seeded by the save, so the same story gets the same encounters), keeps at most one open at a time and one
 * per semester, and tracks it in the HUD. They are side quests underneath (server rows in 0010_story_v2.sql).
 * Pure data, no DOM.
 */
import type { Quest } from "./types";
import { F, SPOT, choose, enter, go, q, talk } from "./quests/kit";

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

const BEEBE = { x: 290, z: -585, r: 22, name: "Beebe Lake" };

export const ENCOUNTERS: Encounter[] = [
  {
    years: [1, 2, 3, 4], when: "any", pts: 60,
    q: q("enc_goose", "The Lost Goose", "goose", "HONK. a goose (not me) (me) is lost on the Arts Quad. walk it home to Beebe Lake. do not touch the goose.", [
      talk("goose", SPOT.artsQuad, [
        "HONK.",
        "The goose looks at you. Then toward Beebe Lake. Then back at you, with the confidence of someone who has never paid tuition.",
        "It wants an escort. Walk — it follows at a respectful, menacing distance. Do not touch the goose.",
      ], "Find the lost goose on the Arts Quad"),
      go(BEEBE, "Walk the goose home to Beebe Lake"),
    ], 60, "explore", 15, { done: "The goose waddles into Beebe Lake without looking back. Classic goose. (+1 respect from the goose community.)" }),
  },
  {
    years: [1, 2, 3], when: "any", pts: 70, hour: 15,
    q: q("enc_hours", "Office Hours", "alvarez", "I hold office hours in Day Hall on Thursday afternoons. Nobody ever comes. There are clementines. Come?", [
      enter(F.day, "Go to Prof. Alvarez's office hours in Day Hall"),
      choose({ id: "hours", title: "Office hours", prompt: "Prof. Alvarez pushes a bowl of clementines across the desk. \"So. What's on your mind?\"", options: [
        { id: "major", label: "Ask what your major is actually for", pts: 40, track: "acad", reply: "Prof. Alvarez: \"...which is why everyone should take one class that scares them. Come back next week and tell me which.\"" },
        { id: "research", label: "Ask how people get into summer research", pts: 40, track: "acad", reply: "Prof. Alvarez: \"You ask. That's the whole secret. Here are three emails to send.\"" },
        { id: "hi", label: "\"Honestly? I just came to say hi.\"", pts: 40, track: "social", reply: "Prof. Alvarez: \"Best reason there is. Take two clementines.\"" },
      ] }, "Ask Prof. Alvarez something"),
    ], 70, "acad", 15),
  },
  {
    years: [1, 2], when: "winter", pts: 60, hour: 3.1,
    q: q("enc_alarm", "3 A.M. Fire Alarm", "maya", "🚨 FIRE ALARM. Everyone out NOW — coat, shoes, stairs not the elevator. Meet me out front of the building.", [
      talk("maya", "home", [
        "Everybody out! Keep moving — down the stairs, away from the doors. Headcount by the bike rack.",
        "It's 3 a.m. and about nine degrees. Somebody on the third floor microwaved popcorn for eleven minutes. Of course they did.",
        "Okay, everyone's here. Look up, though — you can see every single star from out here. Worth it? ...Don't answer that.",
      ], "Get outside your hall and check in with Maya"),
    ], 60, "dorm", 15, { photo: "3 a.m. fire alarm", done: "All clear. Burnt popcorn, third floor. Back to bed — the stars were a nice touch." }),
  },
  {
    years: [1, 2, 3, 4], when: "warm", pts: 50, hour: 17.5,
    q: q("enc_rainbow", "Rainbow Over the Lake", "jordan", "GO TO THE TOP OF LIBE SLOPE RIGHT NOW. no questions. ok one question: do you like rainbows", [
      go(SPOT.libeTop, "Run to the top of Libe Slope"),
    ], 50, "explore", 15, { photo: "A rainbow over Cayuga Lake", done: "Jordan: \"told you. half of campus is just standing there staring. nobody's studying. beautiful.\"" }),
  },
  {
    years: [1, 2, 3, 4], when: "winter", pts: 50, hour: 11,
    q: q("enc_snowman", "Snow Day", "dev", "the Arts Quad has six inches of fresh snow and ZERO snowmen. this is a crisis. meet me by Ezra.", [
      go(SPOT.ezra, "Meet Dev by Ezra Cornell's statue"),
      go(SPOT.artsQuad, "Build a snowman in the middle of the Arts Quad"),
    ], 50, "ath", 15, { photo: "Snow day on the Arts Quad", done: "Dev: \"he's beautiful. his name is Ezra Jr. he will be gone by Tuesday.\"" }),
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

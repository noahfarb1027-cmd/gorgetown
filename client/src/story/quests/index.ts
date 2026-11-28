/** All chapters in order + derived lookups (server ords for 0009_story.sql: variants "<base>.<x>" share one ord). */
import type { Chapter, Quest } from "../types";
import { Y1F, Y1S } from "./y1";
import { Y2F, Y2S } from "./y2";
import { Y3F, Y3S } from "./y3";
import { Y4F, Y4S, GRAD } from "./y4";
import { ENCOUNTERS } from "../encounters";

export const CHAPTERS: Chapter[] = [Y1F, Y1S, Y2F, Y2S, Y3F, Y3S, Y4F, Y4S, GRAD];

export const QUEST_BY_ID = new Map<string, { q: Quest; ch: number; side: boolean }>();
CHAPTERS.forEach((c, ch) => { for (const q of c.quests) QUEST_BY_ID.set(q.id, { q, ch, side: false }); for (const q of c.sides) QUEST_BY_ID.set(q.id, { q, ch, side: true }); });
// random campus encounters (encounters.ts): side quests that can open in any chapter (server chapter 0)
for (const e of ENCOUNTERS) QUEST_BY_ID.set(e.q.id, { q: e.q, ch: 0, side: true });

export const baseId = (id: string) => id.split(".")[0];
/** Server order of each required quest id (0-based). */
export const ORD = new Map<string, number>();
{ let n = -1, last = ""; for (const c of CHAPTERS) for (const q of c.quests) { const b = baseId(q.id); if (b !== last) { n++; last = b; } ORD.set(q.id, n); } }
export const LAST_ORD = Math.max(...ORD.values());

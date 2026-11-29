// Prints the story_quests seed for supabase/migrations/0009_story.sql from the client quest data, so server goals
// and rewards mirror client/src/story/quests/*.ts exactly.   npx tsx scripts/story_seed.ts > /tmp/seed.sql
// With --since <migration.sql> [more.sql …]: only rows that are new or differ from every row those migrations seeded
// (for a follow-up migration: 0010_story_v2.sql was --since 0009; 0011_story_branches.sql is --since 0009 0010).
// Never edit an applied migration.
import { readFileSync } from "node:fs";
import { CHAPTERS, ORD } from "../client/src/story/quests/index";
import { ENCOUNTERS } from "../client/src/story/encounters";
import type { Obj, Quest } from "../client/src/story/types";

const sq = (s: string | null) => (s === null ? "null" : `'${s.replace(/'/g, "''")}'`);
function goal(q: Quest): [string, string | null, number | null] {
  // the strongest server-checkable objective, outside `any` (an `any` has a non-activity fallback)
  const flat = q.objs.filter((o): o is Obj => o.k !== "any");
  const p = flat.find((o) => o.k === "play"); if (p && p.k === "play") return ["activity", p.key, p.min ?? null];
  const d = flat.find((o) => o.k === "decorate"); if (d && d.k === "decorate") return ["decorate", String(d.n), null];
  const c = flat.find((o) => o.k === "collect"); if (c && c.k === "collect") return ["collect", String(c.n), null];
  return ["none", null, null];
}
const rows: string[] = [];
const all: [Quest, number][] = CHAPTERS.flatMap((ch, ci) => [...ch.quests, ...ch.sides].map((q) => [q, ci] as [Quest, number]));
for (const e of ENCOUNTERS) all.push([e.q, 0]); // random encounters: side quests open in any chapter (chapter 0 on the server)
const si = process.argv.indexOf("--since");
const prev = si > 0 ? process.argv.slice(si + 1).filter((a) => !a.startsWith("--")).map((f) => readFileSync(f, "utf8")).join("\n") : null;
{
  for (const [q, ci] of all) {
    const [k, key, min] = goal(q), ord = ORD.has(q.id) ? String(ORD.get(q.id)) : "null";
    const gift = q.reward.gift?.length ? `array[${q.reward.gift.map(sq).join(",")}]` : "'{}'::text[]";
    const row = `  (${sq(q.id)}, ${ci}, ${ord}, ${q.reward.bux}, ${sq(k)}, ${sq(key)}, ${min ?? "null"}, ${gift})`;
    if (!prev || !prev.includes(row)) rows.push(row);
  }
}
console.log(`insert into public.story_quests(id, chapter, ord, reward, goal_kind, goal_key, min_score, gift) values\n${rows.join(",\n")}\non conflict (id) do update set chapter = excluded.chapter, ord = excluded.ord, reward = excluded.reward, goal_kind = excluded.goal_kind,\n  goal_key = excluded.goal_key, min_score = excluded.min_score, gift = excluded.gift;`);

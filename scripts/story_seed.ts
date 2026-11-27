// Prints the story_quests seed for supabase/migrations/0009_story.sql from the client quest data, so server goals
// and rewards mirror client/src/story/quests/*.ts exactly.   npx tsx scripts/story_seed.ts > /tmp/seed.sql
import { CHAPTERS, ORD } from "../client/src/story/quests/index";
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
CHAPTERS.forEach((ch, ci) => {
  for (const q of [...ch.quests, ...ch.sides]) {
    const [k, key, min] = goal(q), ord = ORD.has(q.id) ? String(ORD.get(q.id)) : "null";
    const gift = q.reward.gift?.length ? `array[${q.reward.gift.map(sq).join(",")}]` : "'{}'::text[]";
    rows.push(`  (${sq(q.id)}, ${ci}, ${ord}, ${q.reward.bux}, ${sq(k)}, ${sq(key)}, ${min ?? "null"}, ${gift})`);
  }
});
console.log(`insert into public.story_quests(id, chapter, ord, reward, goal_kind, goal_key, min_score, gift) values\n${rows.join(",\n")}\non conflict (id) do update set chapter = excluded.chapter, ord = excluded.ord, reward = excluded.reward, goal_kind = excluded.goal_kind,\n  goal_key = excluded.goal_key, min_score = excluded.min_score, gift = excluded.gift;`);

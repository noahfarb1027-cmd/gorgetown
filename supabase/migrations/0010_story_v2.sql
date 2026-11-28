-- Gorge Town — Story Mode v2 (docs/STORY.md §14). Follows 0009_story.sql (never edited): new side quests only —
-- the freshman room pact with Riley (one variant per roommate personality, each granting its own decor gift),
-- the senior "last walk", and the five random campus encounters (chapter 0 = claimable from any chapter; at most
-- once each, like every quest). No required quest, order or existing reward changes: claim_story_quest() and
-- graduate_story() are unchanged (claimed encounters count as side quests in the graduation gift, as on the client).
-- Generated from the client data: npx tsx scripts/story_seed.ts --since supabase/migrations/0009_story.sql

insert into public.story_quests(id, chapter, ord, reward, goal_kind, goal_key, min_score, gift) values
  ('y1f_s_pact.owl', 0, null, 20, 'none', null, null, array['lava_lamp']),
  ('y1f_s_pact.neat', 0, null, 20, 'none', null, null, array['rug_round_cream']),
  ('y1f_s_pact.plants', 0, null, 20, 'none', null, null, array['plant_pothos']),
  ('y1f_s_pact.music', 0, null, 20, 'none', null, null, array['poster_gig']),
  ('y4s_s_walk', 7, null, 40, 'none', null, null, '{}'::text[]),
  ('enc_goose', 0, null, 15, 'none', null, null, '{}'::text[]),
  ('enc_hours', 0, null, 15, 'none', null, null, '{}'::text[]),
  ('enc_alarm', 0, null, 15, 'none', null, null, '{}'::text[]),
  ('enc_rainbow', 0, null, 15, 'none', null, null, '{}'::text[]),
  ('enc_snowman', 0, null, 15, 'none', null, null, '{}'::text[])
on conflict (id) do update set chapter = excluded.chapter, ord = excluded.ord, reward = excluded.reward, goal_kind = excluded.goal_kind,
  goal_key = excluded.goal_key, min_score = excluded.min_score, gift = excluded.gift;

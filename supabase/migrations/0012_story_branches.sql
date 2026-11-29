-- Gorge Town — Story Mode branches (docs/STORY.md §5b). Follows 0009_story.sql and 0010_story_v2.sql (never edited).
-- Earlier choices now change later quests. Every new required quest is a *variant* of an existing slot and shares that
-- slot's ord ("<base>.<branch>"), so the number and order of required claims is unchanged and story_progress.ord of
-- players mid-story stays valid; claim_story_quest() and graduate_story() are unchanged.
--   y2f_prelim.study / .scene      sophomore focus (freshman finals): Jordan's study group or Nia's open house
--   y2f_house.rift                 Riley, if you blew off the cereal talk: find Riley at Willard Straight (mend or let go)
--   y2s_gardens.ta / .mic          sophomore focus: a TA job in Uris Hall or the open mic in Klarman Hall
--   y3s_warm.mended / .apart       Riley's arc on the first warm day
--   y4s_cap.<college>.intern / .research   the summer after junior year adds a last capstone step (eHub or Weill Hall)
--   y4s_slope.apart                Slope Day without Riley
-- New side quests (ord null): y4s_s_walk.letter (the letter to Riley, instead of the last walk), y4s_s_theo.<advice>
-- (Theo follows your senior-fall advice), enc_museum (the Johnson Museum's fifth floor; replaces the lost-goose
-- encounter, whose row stays so old claims keep resolving). Changed: y4f_room's care package gives poster_tower instead
-- of goose_plush (retired in 0011_retire_goose_items.sql). Same Bux for every variant of a slot.
-- Generated from the client data:
--   npx tsx scripts/story_seed.ts --since supabase/migrations/0009_story.sql supabase/migrations/0010_story_v2.sql

insert into public.story_quests(id, chapter, ord, reward, goal_kind, goal_key, min_score, gift) values
  ('y2f_prelim.study', 2, 23, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2f_prelim.scene', 2, 23, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2f_house.rift', 2, 24, 30, 'none', null, null, '{}'::text[]),
  ('y2s_gardens.ta', 3, 29, 40, 'none', null, null, '{}'::text[]),
  ('y2s_gardens.mic', 3, 29, 40, 'none', null, null, '{}'::text[]),
  ('y3s_warm.mended', 5, 40, 40, 'none', null, null, '{}'::text[]),
  ('y3s_warm.apart', 5, 40, 40, 'none', null, null, '{}'::text[]),
  ('y4f_room', 6, 43, 60, 'decorate', '5', null, array['record_player','poster_tower']),
  ('y4s_cap.eng.intern', 7, 49, 90, 'activity', 'prelim', null, '{}'::text[]),
  ('y4s_cap.eng.research', 7, 49, 90, 'activity', 'prelim', null, '{}'::text[]),
  ('y4s_cap.arts.intern', 7, 49, 90, 'activity', 'prelim', null, '{}'::text[]),
  ('y4s_cap.arts.research', 7, 49, 90, 'activity', 'prelim', null, '{}'::text[]),
  ('y4s_cap.hotel.intern', 7, 49, 90, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y4s_cap.hotel.research', 7, 49, 90, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y4s_cap.aap.intern', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.aap.research', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.bowers.intern', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.bowers.research', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.humec.intern', 7, 49, 90, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y4s_cap.humec.research', 7, 49, 90, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y4s_cap.ilr.intern', 7, 49, 90, 'activity', 'prelim', null, '{}'::text[]),
  ('y4s_cap.ilr.research', 7, 49, 90, 'activity', 'prelim', null, '{}'::text[]),
  ('y4s_cap.brooks.intern', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.brooks.research', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.dyson.intern', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.dyson.research', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.cals.intern', 7, 49, 90, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y4s_cap.cals.research', 7, 49, 90, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y4s_slope.apart', 7, 52, 80, 'activity', 'slope_sprint', null, '{}'::text[]),
  ('y4s_s_walk.letter', 7, null, 40, 'none', null, null, '{}'::text[]),
  ('y4s_s_theo.swim', 7, null, 30, 'none', null, null, '{}'::text[]),
  ('y4s_s_theo.gorge', 7, null, 30, 'none', null, null, '{}'::text[]),
  ('y4s_s_theo.people', 7, null, 30, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y4s_s_theo.help', 7, null, 30, 'none', null, null, '{}'::text[]),
  ('y4s_s_theo.clubfest', 7, null, 30, 'none', null, null, '{}'::text[]),
  ('enc_museum', 0, null, 15, 'none', null, null, '{}'::text[])
on conflict (id) do update set chapter = excluded.chapter, ord = excluded.ord, reward = excluded.reward, goal_kind = excluded.goal_kind,
  goal_key = excluded.goal_key, min_score = excluded.min_score, gift = excluded.gift;

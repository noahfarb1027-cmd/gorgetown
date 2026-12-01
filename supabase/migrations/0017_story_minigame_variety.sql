-- Gorge Town — Story Mode minigame variety (docs/STORY.md §2b, §6). Follows 0001–0016 (never edited). Apply with the story client that has these quests.
-- The owner's note: "no need to do the prelim 8 times — same as 'find lost ids'". Every story path now plays the
-- Prelim exactly 4 times (about one a year) and hunts lost IDs / plaques once (the freshman writing seminar); the other
-- beats became other minigames (shelver, tour guide, Dairy Bar, TCAT, slope sprint, stargazing, the chimes, the 400)
-- or a talk / walk. Quest ids, ords, Bux rewards and gifts are unchanged: only the server-checked goal of the changed
-- quests moves to the minigame (or none) the client now asks for, so their claims keep passing.
-- Side quests removed from the client (y1s_s_ids, y3f_s_ids, y4f_s_ids, y4s_s_ids: lost-ID grinds) keep their rows so
-- old claims keep resolving, and are retired (0016's story_quests.retired) so nothing new can claim them.
-- UPDATE ONLY: no row is inserted or deleted, no function, grant or policy changes.

update public.story_quests set retired = true where id in ('y1s_s_ids', 'y3f_s_ids', 'y4f_s_ids', 'y4s_s_ids');
-- Also the "no filler" pass (every step is a minigame, a real choice, a reward or a flagged story reveal) and the
-- dorm carry-over (decorating is a beat once, freshman unpack; later moves bring the layout along, so y2f_move /
-- y3f_move / y4f_room no longer check a decor count).
-- Rows: every client quest whose goal (scripts/story_seed.ts goal()) differs from the 0009/0010/0012 seed. Waterfall
-- Run beats are 'none' here: the wallet records that run per mode (waterfall_run_foot / _bike / _gorge), so a single
-- activity key can't be checked server-side.

update public.story_quests as q set goal_kind = v.kind, goal_key = v.key, min_score = v.min
from (values
  ('y1f_s_gorge', 'none', null, null::int),
  ('y1s_course.eng', 'activity', 'tcat_catch', null::int),
  ('y1s_course.arts', 'activity', 'dairy_scoop', null::int),
  ('y1s_course.aap', 'none', null, null::int),
  ('y1s_course.humec', 'none', null, null::int),
  ('y1s_course.ilr', 'activity', 'stir_fry', null::int),
  ('y1s_course.brooks', 'activity', 'tcat_catch', null::int),
  ('y1s_fws2', 'activity', 'tour_guide', null::int),
  ('y1s_finals', 'activity', 'slope_sprint', null::int),
  ('y2f_move', 'none', null, null::int),
  ('y2f_club.outing', 'none', null, null::int),
  ('y2f_club.sun', 'none', null, null::int),
  ('y2f_club.slope', 'none', null, null::int),
  ('y2f_club.coe', 'none', null, null::int),
  ('y2f_course.eng', 'activity', 'slope_sprint', null::int),
  ('y2f_course.arts', 'activity', 'tour_guide', null::int),
  ('y2f_course.aap', 'activity', 'tour_guide', null::int),
  ('y2f_course.bowers', 'activity', 'tcat_catch', null::int),
  ('y2f_course.humec', 'activity', 'dairy_scoop', null::int),
  ('y2f_course.ilr', 'activity', 'dairy_scoop', null::int),
  ('y2f_course.brooks', 'activity', 'run_400', null::int),
  ('y2f_course.cals', 'activity', 'shelver', null::int),
  ('y2f_s_plaques', 'none', null, null::int),
  ('y2s_course.eng', 'activity', 'stargazing', null::int),
  ('y2s_course.arts', 'activity', 'stargazing', null::int),
  ('y2s_course.aap', 'activity', 'prelim', null::int),
  ('y2s_course.bowers', 'activity', 'run_400', null::int),
  ('y2s_course.ilr', 'activity', 'tour_guide', null::int),
  ('y2s_course.brooks', 'activity', 'dairy_scoop', null::int),
  ('y2s_finals', 'activity', 'chimes', null::int),
  ('y3f_move', 'none', null, null::int),
  ('y3f_club.debate', 'none', null, null::int),
  ('y3f_club.rotc', 'none', null, null::int),
  ('y3f_club.projteam', 'none', null, null::int),
  ('y3f_club.service', 'none', null, null::int),
  ('y3f_club.research', 'none', null, null::int),
  ('y3f_course.hotel', 'activity', 'prelim', null::int),
  ('y3f_course.aap', 'activity', 'prelim', null::int),
  ('y3f_course.humec', 'activity', 'prelim', null::int),
  ('y3f_course.ilr', 'activity', 'prelim', null::int),
  ('y3s_research.eng', 'activity', 'dairy_scoop', null::int),
  ('y3s_research.arts', 'activity', 'shelver', null::int),
  ('y3s_research.bowers', 'activity', 'shelver', null::int),
  ('y3s_research.ilr', 'activity', 'shelver', null::int),
  ('y3s_prelim', 'activity', 'run_400', null::int),
  ('y3s_s_gorge', 'none', null, null::int),
  ('y4f_room', 'none', null, null::int),
  ('y4f_cap.eng', 'activity', 'tour_guide', null::int),
  ('y4f_cap.arts', 'activity', 'slope_sprint', null::int),
  ('y4f_cap.hotel', 'activity', 'prelim', null::int),
  ('y4f_cap.ilr', 'activity', 'tcat_catch', null::int),
  ('y4f_cap.cals', 'activity', 'prelim', null::int),
  ('y4f_club.chimes', 'none', null, null::int),
  ('y4f_club.sun', 'none', null, null::int),
  ('y4f_club.slope', 'none', null, null::int),
  ('y4s_cap.cals', 'none', null, null::int),
  ('y4s_cap.cals.intern', 'none', null, null::int),
  ('y4s_cap.cals.research', 'none', null, null::int),
  ('y4s_s_gorge', 'none', null, null::int)
) as v(id, kind, key, min)
where q.id = v.id;

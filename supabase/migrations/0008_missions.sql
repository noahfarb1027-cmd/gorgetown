-- Gorge Town — more mission chains (client: client/src/progress/progress.ts MISSIONS).
-- Game Day (always), Finals Week (Dec 3–21, May 5–22), Dragon Day Week (calendar.json). Step goals mirror the client.
insert into public.mission_steps(mission, step, reward, goal_kind, goal_key) values
  ('game_day', 0, 30, 'enter', '2613'), ('game_day', 1, 80, 'activity', 'lynah_shootout'), ('game_day', 2, 60, 'activity', 'fish_toss'),
  ('game_day', 3, 80, 'activity', 'field_goal'), ('game_day', 4, 60, 'activity', 'dairy_scoop'),
  ('finals_week', 0, 30, 'enter', '2047'), ('finals_week', 1, 70, 'activity', 'shelver'), ('finals_week', 2, 90, 'activity', 'prelim'),
  ('finals_week', 3, 60, 'activity', 'stir_fry'), ('finals_week', 4, 80, 'activity', 'stargazing'),
  ('dragon_day', 0, 60, 'activity', 'dragon_build'), ('dragon_day', 1, 40, 'near', '-35,-260,30')
on conflict (mission, step) do update set reward = excluded.reward, goal_kind = excluded.goal_kind, goal_key = excluded.goal_key;

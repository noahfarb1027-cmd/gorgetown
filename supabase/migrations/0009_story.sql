-- Gorge Town — Story Mode (docs/STORY.md §8; client: client/src/story/**, sync in client/src/story/sync.ts).
-- Follows 0002's claim_mission_step pattern: rewards are fixed server-side, each quest pays once, required quests
-- are claimed strictly in order (variants "<base>.<college|club>" share one ord), and goals the server can see are
-- checked: an activity session finished since the previous required claim (or since the story began, for side
-- quests), the saved dorm layout's size, or the number of collectibles found.
-- The seed below is generated from the client data: npx tsx scripts/story_seed.ts

create table if not exists public.story_quests (
  id text primary key,
  chapter int not null check (chapter between 0 and 20),
  ord int, -- null = side quest
  reward int not null default 0 check (reward between 0 and 500),
  goal_kind text not null default 'none' check (goal_kind in ('none', 'activity', 'decorate', 'collect')),
  goal_key text, -- activity key / item count
  min_score int,
  gift text[] not null default '{}' -- decor ids granted on claim (shared/decor.ts)
);
alter table public.story_quests enable row level security;
drop policy if exists "read story quests" on public.story_quests;
create policy "read story quests" on public.story_quests for select using (true);

create table if not exists public.story_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  ord int not null default 0, -- next required ord to claim
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  graduated_at timestamptz,
  grad_score int
);
alter table public.story_progress enable row level security;
drop policy if exists "own story progress" on public.story_progress;
create policy "own story progress" on public.story_progress for select using (auth.uid() = user_id);

create table if not exists public.story_claims (
  user_id uuid not null references auth.users(id) on delete cascade,
  quest_id text not null references public.story_quests(id),
  claimed_at timestamptz not null default now(),
  primary key (user_id, quest_id)
);
alter table public.story_claims enable row level security;
drop policy if exists "own story claims" on public.story_claims;
create policy "own story claims" on public.story_claims for select using (auth.uid() = user_id);

create or replace function public.claim_story_quest(p_quest text)
returns int language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); q public.story_quests; p public.story_progress; since timestamptz; v_bal int; g text; n int;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  select * into q from public.story_quests where id = p_quest; if not found then raise exception 'no such quest'; end if;
  insert into public.story_progress(user_id) values (v_uid) on conflict (user_id) do nothing;
  select * into p from public.story_progress where user_id = v_uid for update;
  if p.graduated_at is not null and q.ord is not null and q.ord < (select max(ord) from public.story_quests) then raise exception 'already graduated'; end if;
  if exists (select 1 from public.story_claims where user_id = v_uid and quest_id = p_quest) then raise exception 'already claimed'; end if;
  if q.ord is not null then
    if q.ord <> p.ord then raise exception 'out of order'; end if;
    since := case when p.ord = 0 then '-infinity'::timestamptz else p.updated_at end;
  else
    if q.chapter > coalesce((select chapter from public.story_quests where ord = p.ord limit 1), (select max(chapter) from public.story_quests)) then raise exception 'not yet'; end if;
    since := p.started_at - interval '1 minute';
  end if;
  if q.goal_kind = 'activity' and not exists (
      select 1 from public.activity_sessions s where s.user_id = v_uid and s.activity = q.goal_key and s.rejected is null and s.finished_at > since
        and (q.min_score is null or s.score >= q.min_score)) then
    raise exception 'not yet';
  elsif q.goal_kind = 'decorate' then
    select coalesce(jsonb_array_length(layout->'items'), 0) into n from public.dorm_rooms where user_id = v_uid;
    if coalesce(n, 0) < q.goal_key::int then raise exception 'not yet'; end if;
  elsif q.goal_kind = 'collect' then
    if (select count(*) from public.collected where user_id = v_uid) < q.goal_key::int then raise exception 'not yet'; end if;
  end if;
  insert into public.story_claims(user_id, quest_id) values (v_uid, p_quest);
  if q.ord is not null then update public.story_progress set ord = ord + 1, updated_at = now() where user_id = v_uid; end if;
  foreach g in array q.gift loop
    if exists (select 1 from public.decor_items where id = g) then
      insert into public.owned_decor(user_id, item_id, qty) values (v_uid, g, 1)
        on conflict (user_id, item_id) do update set qty = least(9, public.owned_decor.qty + 1), updated_at = now();
    end if;
  end loop;
  if q.reward > 0 then v_bal := public._credit(v_uid, q.reward, 'story:' || p_quest);
  else select bux into v_bal from public.profiles where id = v_uid; end if;
  return v_bal;
end $$;
revoke all on function public.claim_story_quest(text) from public, anon;
grant execute on function public.claim_story_quest(text) to authenticated;

-- Commencement: every required quest before the last one claimed, once. The gift is derived server-side
-- (500 + 20 per claimed side quest); p_score is the client's graduation score, stored for display only.
create or replace function public.graduate_story(p_score int)
returns int language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); p public.story_progress; v_bal int; sides int;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  select * into p from public.story_progress where user_id = v_uid for update;
  if not found or p.ord < (select max(ord) from public.story_quests) then raise exception 'not yet'; end if;
  if p.graduated_at is not null then raise exception 'already graduated'; end if;
  select count(*) into sides from public.story_claims c join public.story_quests q on q.id = c.quest_id where c.user_id = v_uid and q.ord is null;
  update public.story_progress set graduated_at = now(), grad_score = least(greatest(coalesce(p_score, 0), 0), 20000) where user_id = v_uid;
  v_bal := public._credit(v_uid, 500 + 20 * sides, 'story:graduation');
  return v_bal;
end $$;
revoke all on function public.graduate_story(int) from public, anon;
grant execute on function public.graduate_story(int) to authenticated;

insert into public.story_quests(id, chapter, ord, reward, goal_kind, goal_key, min_score, gift) values
  ('y1f_movein', 0, 0, 30, 'none', null, null, array['pennant_red','poster_lake','lamp_desk','plant_succulents']),
  ('y1f_unpack', 0, 1, 40, 'decorate', '2', null, '{}'::text[]),
  ('y1f_floor', 0, 2, 30, 'none', null, null, '{}'::text[]),
  ('y1f_convo', 0, 3, 30, 'none', null, null, '{}'::text[]),
  ('y1f_id', 0, 4, 30, 'none', null, null, '{}'::text[]),
  ('y1f_swim', 0, 5, 80, 'activity', 'swim_test', null, '{}'::text[]),
  ('y1f_prelim.eng', 0, 6, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1f_prelim.arts', 0, 6, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1f_prelim.hotel', 0, 6, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1f_prelim.cals', 0, 6, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1f_prelim.aap', 0, 6, 60, 'none', null, null, '{}'::text[]),
  ('y1f_prelim.bowers', 0, 6, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1f_prelim.humec', 0, 6, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1f_prelim.ilr', 0, 6, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1f_prelim.brooks', 0, 6, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1f_prelim.dyson', 0, 6, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1f_fws', 0, 7, 50, 'collect', '3', null, '{}'::text[]),
  ('y1f_chimes', 0, 8, 80, 'activity', 'chimes', null, '{}'::text[]),
  ('y1f_s_dairy', 0, null, 40, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y1f_s_gorge', 0, null, 30, 'none', null, null, '{}'::text[]),
  ('y1f_s_statues', 0, null, 30, 'none', null, null, '{}'::text[]),
  ('y1f_s_food', 0, null, 20, 'none', null, null, '{}'::text[]),
  ('y1s_snow', 1, 9, 40, 'none', null, null, '{}'::text[]),
  ('y1s_pe1', 1, 10, 60, 'activity', 'run_400', null, '{}'::text[]),
  ('y1s_course.eng', 1, 11, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1s_course.arts', 1, 11, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1s_course.hotel', 1, 11, 60, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y1s_course.aap', 1, 11, 60, 'collect', '2', null, '{}'::text[]),
  ('y1s_course.bowers', 1, 11, 60, 'none', null, null, '{}'::text[]),
  ('y1s_course.humec', 1, 11, 60, 'decorate', '3', null, '{}'::text[]),
  ('y1s_course.ilr', 1, 11, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1s_course.brooks', 1, 11, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y1s_course.dyson', 1, 11, 60, 'activity', 'shelver', null, '{}'::text[]),
  ('y1s_course.cals', 1, 11, 60, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y1s_fws2', 1, 12, 50, 'collect', '2', null, '{}'::text[]),
  ('y1s_harvard', 1, 13, 60, 'activity', 'fish_toss', null, '{}'::text[]),
  ('y1s_roomie', 1, 14, 30, 'none', null, null, '{}'::text[]),
  ('y1s_dragon', 1, 15, 50, 'none', null, null, '{}'::text[]),
  ('y1s_finals', 1, 16, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y1s_housing', 1, 17, 30, 'none', null, null, '{}'::text[]),
  ('y1s_s_stars', 1, null, 50, 'activity', 'stargazing', null, '{}'::text[]),
  ('y1s_s_trivia', 1, null, 40, 'none', null, null, '{}'::text[]),
  ('y1s_s_ids', 1, null, 40, 'collect', '5', null, '{}'::text[]),
  ('y2f_move', 2, 18, 50, 'decorate', '3', null, array['lights_warm','rug_round_cream']),
  ('y2f_clubfest', 2, 19, 40, 'none', null, null, '{}'::text[]),
  ('y2f_club.outing', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_club.chimes', 2, 20, 50, 'activity', 'chimes', null, '{}'::text[]),
  ('y2f_club.pep', 2, 20, 50, 'activity', 'fish_toss', null, '{}'::text[]),
  ('y2f_club.astro', 2, 20, 50, 'activity', 'stargazing', null, '{}'::text[]),
  ('y2f_club.culinary', 2, 20, 50, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y2f_club.band', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_club.acappella', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_club.sun', 2, 20, 50, 'collect', '2', null, '{}'::text[]),
  ('y2f_club.debate', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_club.clubsport', 2, 20, 50, 'activity', 'run_400', null, '{}'::text[]),
  ('y2f_club.hockey', 2, 20, 50, 'activity', 'fish_toss', null, '{}'::text[]),
  ('y2f_club.rotc', 2, 20, 50, 'activity', 'run_400', null, '{}'::text[]),
  ('y2f_club.projteam', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_club.slope', 2, 20, 50, 'collect', '2', null, '{}'::text[]),
  ('y2f_club.dragon', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_club.dance', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_club.coe', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_club.service', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_club.research', 2, 20, 50, 'none', null, null, '{}'::text[]),
  ('y2f_homecoming', 2, 21, 70, 'activity', 'field_goal', null, '{}'::text[]),
  ('y2f_course.eng', 2, 22, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2f_course.arts', 2, 22, 60, 'collect', '2', null, '{}'::text[]),
  ('y2f_course.hotel', 2, 22, 60, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y2f_course.aap', 2, 22, 60, 'collect', '2', null, '{}'::text[]),
  ('y2f_course.bowers', 2, 22, 60, 'collect', '3', null, '{}'::text[]),
  ('y2f_course.humec', 2, 22, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2f_course.ilr', 2, 22, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2f_course.brooks', 2, 22, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2f_course.dyson', 2, 22, 60, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y2f_course.cals', 2, 22, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2f_prelim', 2, 23, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2f_house', 2, 24, 30, 'none', null, null, '{}'::text[]),
  ('y2f_s_tcat', 2, null, 40, 'activity', 'tcat_catch', null, '{}'::text[]),
  ('y2f_s_snow', 2, null, 40, 'none', null, null, '{}'::text[]),
  ('y2f_s_plaques', 2, null, 40, 'collect', '4', null, '{}'::text[]),
  ('y2f_s_dairy', 2, null, 30, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y2s_declare', 3, 25, 40, 'none', null, null, '{}'::text[]),
  ('y2s_pe2', 3, 26, 60, 'activity', 'lynah_shootout', null, '{}'::text[]),
  ('y2s_shelver', 3, 27, 60, 'activity', 'shelver', null, '{}'::text[]),
  ('y2s_course.eng', 3, 28, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2s_course.arts', 3, 28, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2s_course.hotel', 3, 28, 60, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y2s_course.aap', 3, 28, 60, 'activity', 'tour_guide', null, '{}'::text[]),
  ('y2s_course.bowers', 3, 28, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2s_course.humec', 3, 28, 60, 'none', null, null, '{}'::text[]),
  ('y2s_course.ilr', 3, 28, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2s_course.brooks', 3, 28, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y2s_course.dyson', 3, 28, 60, 'none', null, null, '{}'::text[]),
  ('y2s_course.cals', 3, 28, 60, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y2s_gardens', 3, 29, 40, 'none', null, null, '{}'::text[]),
  ('y2s_finals', 3, 30, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y2s_s_beebe', 3, null, 40, 'none', null, null, '{}'::text[]),
  ('y2s_s_trivia', 3, null, 40, 'none', null, null, '{}'::text[]),
  ('y2s_s_sprint', 3, null, 30, 'activity', 'slope_sprint', null, '{}'::text[]),
  ('y3f_move', 4, 31, 50, 'decorate', '4', null, array['bookshelf','plant_pothos']),
  ('y3f_tcat', 4, 32, 50, 'activity', 'tcat_catch', null, '{}'::text[]),
  ('y3f_tour', 4, 33, 70, 'activity', 'tour_guide', null, '{}'::text[]),
  ('y3f_club.outing', 4, 34, 60, 'none', null, null, '{}'::text[]),
  ('y3f_club.chimes', 4, 34, 60, 'activity', 'chimes', null, '{}'::text[]),
  ('y3f_club.pep', 4, 34, 60, 'activity', 'fish_toss', null, '{}'::text[]),
  ('y3f_club.astro', 4, 34, 60, 'activity', 'stargazing', null, '{}'::text[]),
  ('y3f_club.culinary', 4, 34, 60, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y3f_club.band', 4, 34, 60, 'none', null, null, '{}'::text[]),
  ('y3f_club.acappella', 4, 34, 60, 'none', null, null, '{}'::text[]),
  ('y3f_club.sun', 4, 34, 60, 'none', null, null, '{}'::text[]),
  ('y3f_club.debate', 4, 34, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3f_club.clubsport', 4, 34, 60, 'activity', 'field_goal', null, '{}'::text[]),
  ('y3f_club.hockey', 4, 34, 60, 'activity', 'lynah_shootout', null, '{}'::text[]),
  ('y3f_club.rotc', 4, 34, 60, 'none', null, null, '{}'::text[]),
  ('y3f_club.projteam', 4, 34, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3f_club.slope', 4, 34, 60, 'none', null, null, '{}'::text[]),
  ('y3f_club.dragon', 4, 34, 60, 'none', null, null, '{}'::text[]),
  ('y3f_club.dance', 4, 34, 60, 'none', null, null, '{}'::text[]),
  ('y3f_club.coe', 4, 34, 60, 'none', null, null, '{}'::text[]),
  ('y3f_club.service', 4, 34, 60, 'collect', '3', null, '{}'::text[]),
  ('y3f_club.research', 4, 34, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3f_course.eng', 4, 35, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3f_course.arts', 4, 35, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3f_course.hotel', 4, 35, 60, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y3f_course.aap', 4, 35, 60, 'collect', '2', null, '{}'::text[]),
  ('y3f_course.bowers', 4, 35, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3f_course.humec', 4, 35, 60, 'collect', '2', null, '{}'::text[]),
  ('y3f_course.ilr', 4, 35, 60, 'none', null, null, '{}'::text[]),
  ('y3f_course.brooks', 4, 35, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3f_course.dyson', 4, 35, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3f_course.cals', 4, 35, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3f_harvard', 4, 36, 60, 'activity', 'lynah_shootout', null, '{}'::text[]),
  ('y3f_s_dairy', 4, null, 30, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y3f_s_ids', 4, null, 40, 'collect', '6', null, '{}'::text[]),
  ('y3f_s_tourist', 4, null, 40, 'none', null, null, '{}'::text[]),
  ('y3s_fair', 5, 37, 50, 'none', null, null, '{}'::text[]),
  ('y3s_research.eng', 5, 38, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y3s_research.arts', 5, 38, 70, 'collect', '3', null, '{}'::text[]),
  ('y3s_research.hotel', 5, 38, 70, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y3s_research.aap', 5, 38, 70, 'none', null, null, '{}'::text[]),
  ('y3s_research.bowers', 5, 38, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y3s_research.humec', 5, 38, 70, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y3s_research.ilr', 5, 38, 70, 'collect', '3', null, '{}'::text[]),
  ('y3s_research.brooks', 5, 38, 70, 'none', null, null, '{}'::text[]),
  ('y3s_research.dyson', 5, 38, 70, 'activity', 'tcat_catch', null, '{}'::text[]),
  ('y3s_research.cals', 5, 38, 70, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y3s_dragon', 5, 39, 50, 'none', null, null, '{}'::text[]),
  ('y3s_warm', 5, 40, 40, 'none', null, null, '{}'::text[]),
  ('y3s_night', 5, 41, 60, 'activity', 'stargazing', null, '{}'::text[]),
  ('y3s_prelim', 5, 42, 60, 'activity', 'prelim', null, '{}'::text[]),
  ('y3s_s_gorge', 5, null, 40, 'none', null, null, '{}'::text[]),
  ('y3s_s_snow', 5, null, 40, 'none', null, null, '{}'::text[]),
  ('y3s_s_sprint', 5, null, 30, 'activity', 'slope_sprint', null, '{}'::text[]),
  ('y4f_room', 6, 43, 60, 'decorate', '5', null, array['record_player','goose_plush']),
  ('y4f_cap.eng', 6, 44, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y4f_cap.arts', 6, 44, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y4f_cap.hotel', 6, 44, 70, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y4f_cap.aap', 6, 44, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y4f_cap.bowers', 6, 44, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y4f_cap.humec', 6, 44, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y4f_cap.ilr', 6, 44, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y4f_cap.brooks', 6, 44, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y4f_cap.dyson', 6, 44, 70, 'activity', 'prelim', null, '{}'::text[]),
  ('y4f_cap.cals', 6, 44, 70, 'activity', 'shelver', null, '{}'::text[]),
  ('y4f_mentor', 6, 45, 50, 'none', null, null, '{}'::text[]),
  ('y4f_homecoming', 6, 46, 60, 'activity', 'field_goal', null, '{}'::text[]),
  ('y4f_club.outing', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.chimes', 6, 47, 50, 'activity', 'chimes', null, '{}'::text[]),
  ('y4f_club.pep', 6, 47, 50, 'activity', 'fish_toss', null, '{}'::text[]),
  ('y4f_club.astro', 6, 47, 50, 'activity', 'stargazing', null, '{}'::text[]),
  ('y4f_club.culinary', 6, 47, 50, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y4f_club.band', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.acappella', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.sun', 6, 47, 50, 'collect', '3', null, '{}'::text[]),
  ('y4f_club.debate', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.clubsport', 6, 47, 50, 'activity', 'slope_sprint', null, '{}'::text[]),
  ('y4f_club.hockey', 6, 47, 50, 'activity', 'fish_toss', null, '{}'::text[]),
  ('y4f_club.rotc', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.projteam', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.slope', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.dragon', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.dance', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.coe', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.service', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_club.research', 6, 47, 50, 'none', null, null, '{}'::text[]),
  ('y4f_tower', 6, 48, 60, 'activity', 'chimes', null, '{}'::text[]),
  ('y4f_s_gardens', 6, null, 30, 'none', null, null, '{}'::text[]),
  ('y4f_s_tour', 6, null, 40, 'activity', 'tour_guide', null, '{}'::text[]),
  ('y4f_s_ids', 6, null, 50, 'collect', '8', null, '{}'::text[]),
  ('y4s_cap.eng', 7, 49, 90, 'activity', 'prelim', null, '{}'::text[]),
  ('y4s_cap.arts', 7, 49, 90, 'activity', 'prelim', null, '{}'::text[]),
  ('y4s_cap.hotel', 7, 49, 90, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y4s_cap.aap', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.bowers', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.humec', 7, 49, 90, 'activity', 'stir_fry', null, '{}'::text[]),
  ('y4s_cap.ilr', 7, 49, 90, 'activity', 'prelim', null, '{}'::text[]),
  ('y4s_cap.brooks', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.dyson', 7, 49, 90, 'none', null, null, '{}'::text[]),
  ('y4s_cap.cals', 7, 49, 90, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y4s_dragon', 7, 50, 50, 'none', null, null, '{}'::text[]),
  ('y4s_dairy', 7, 51, 50, 'activity', 'dairy_scoop', null, '{}'::text[]),
  ('y4s_slope', 7, 52, 80, 'activity', 'slope_sprint', null, '{}'::text[]),
  ('y4s_clear', 7, 53, 50, 'none', null, null, '{}'::text[]),
  ('y4s_s_gorge', 7, null, 30, 'none', null, null, '{}'::text[]),
  ('y4s_s_ids', 7, null, 40, 'collect', '5', null, '{}'::text[]),
  ('y4s_s_sled', 7, null, 40, 'none', null, null, '{}'::text[]),
  ('grad_walk', 8, 54, 0, 'none', null, null, '{}'::text[])
on conflict (id) do update set chapter = excluded.chapter, ord = excluded.ord, reward = excluded.reward, goal_kind = excluded.goal_kind,
  goal_key = excluded.goal_key, min_score = excluded.min_score, gift = excluded.gift;

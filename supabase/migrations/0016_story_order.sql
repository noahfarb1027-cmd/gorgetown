-- Gorge Town — Story Mode: server quest order = client quest order again. Follows 0001–0015 (never edited).
--
-- Client commit 744ed05 removed the freshman "Your Student ID" quest (y1f_id, required ord 4 in 0009_story.sql). The
-- client numbers required slots from its own quest list (client/src/story/quests/index.ts ORD), so every required quest
-- after Convocation moved one ord earlier on the client while the server still waited for y1f_id: a new player's
-- claims after y1f_convo were refused as "out of order". This migration:
--   1. adds story_quests.retired: a retired row stays (story_claims rows and ledger 'story:<id>' entries keep
--      resolving) but claim_story_quest() refuses new claims of it. Retired here: y1f_id and enc_goose (replaced in
--      0012). 0017 retires the lost-ID side quests together with the story content change.
--   2. takes y1f_id out of the required sequence (ord null) and moves every required ord above 4 down by one, so the
--      server's sequence matches the client's exactly (scripts/qa/db/story.sql checks it against a client dump).
--      Independent of 0017: correct for the client live since 0739355 (it already lacks y1f_id) and for the next one.
--   3. moves mid-story players with it: story_progress.ord > 4 (they claimed y1f_id, or are past it) goes down by one;
--      ord ≤ 4 stays (a player stuck at the old y1f_id slot now faces y1f_swim, the client's next quest). Graduated
--      players keep graduated_at; their ord stays equal to the new max ord.
-- Nothing is deleted; no Bux, ledger or claim rows change. Steps 2–3 run only if y1f_id is still at ord 4 (re-running
-- the file is a no-op). claim_story_quest() is 0009's, plus the retired check.

alter table public.story_quests add column if not exists retired boolean not null default false;

do $$
begin
  if exists (select 1 from public.story_quests where id = 'y1f_id' and ord = 4) then
    update public.story_quests set ord = null where id = 'y1f_id';
    update public.story_quests set ord = ord - 1 where ord > 4;
    update public.story_progress set ord = ord - 1 where ord > 4; -- updated_at untouched: activity checks keep their window
  end if;
end $$;

update public.story_quests set retired = true
where id in ('y1f_id', 'enc_goose');

create or replace function public.claim_story_quest(p_quest text)
returns int language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); q public.story_quests; p public.story_progress; since timestamptz; v_bal int; g text; n int;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  select * into q from public.story_quests where id = p_quest; if not found then raise exception 'no such quest'; end if;
  if q.retired then raise exception 'retired quest'; end if; -- 0016: removed from the game; old claims still resolve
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

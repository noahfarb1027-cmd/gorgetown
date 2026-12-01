-- ROLLBACK of 0016_story_order.sql (roll back 0017 first, with 0017_story_minigame_variety_down.sql). Only for a
-- client that still has the Day Hall ID quest (before 744ed05). Not a migration. Puts y1f_id back at required ord 4,
-- moves everything from the old swim slot up by one (players too: at slot 4 → 5 if they had claimed y1f_id), restores
-- 0009's claim_story_quest() and drops story_quests.retired. No claim, ledger or Bux row is touched.
begin;
-- order back (y1f_id = 4, everything from the old swim slot up moves +1)
update public.story_quests set ord = ord + 1 where ord >= 4;
update public.story_quests set ord = 4 where id = 'y1f_id';
-- players: past the old y1f_id slot → +1; at slot 4 → 5 if they had claimed y1f_id before 0017, else stay at y1f_id
update public.story_progress p set ord = ord + 1
  where ord > 4 or (ord = 4 and exists (select 1 from public.story_claims c where c.user_id = p.user_id and c.quest_id = 'y1f_id'));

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
alter table public.story_quests drop column if exists retired;


commit;

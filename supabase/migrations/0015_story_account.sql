-- Gorge Town — Story Mode account (docs/STORY.md §0, docs/SPECS.md §0). Follows 0001–0014 (never edited).
--
-- Two modes since this migration: OPEN WORLD (no account, nothing here) and STORY MODE (Cornell sign-in). A Story
-- player makes their student once; that look is then the account's:
--   * The Story client changes profiles.look only through
--       set_story_look(p_look)   — the creator, once (refused once a student is made: look_locked, or a look saved
--                                  before this migration),
--       wear_cosmetics(p_look)   — put on / take off store items you OWN; every other field must stay as made,
--       restart_story()          — Settings → "Restart Story Mode": clears the look + the story save so the creator
--                                  shows again.
--   * story_saves holds the client's whole story save (the gt_story_v1 JSON: chapter, choices, grades, texts …) so a
--     story continues on any device. Rewards stay server-checked as before (claim_story_quest / graduate_story,
--     0009); the save itself is never trusted for Bux. Newest save wins (saved_at = the client's save clock, ms).
--   * restart_story() keeps story_progress / story_claims: quest rewards pay once per account, ever — a restarted story
--     replays the quests without paying them again (the client keeps going when a claim is refused).
-- Bux, the ledger, inventory and decor are untouched by all of this.
--
-- ADDITIVE ONLY: two new nullable/defaulted columns, one new table (own-row RLS), new functions. No existing row is
-- updated and no existing grant or policy changes (so the client deployed today keeps working the moment this is
-- applied). Consequence: the 0001 column grant still lets a signed-in client write its own profiles.look directly; the
-- lock is enforced by these RPCs + the client. Revoking that grant (revoke update (look) on public.profiles from
-- authenticated) is a possible later, non-additive migration once every client uses the RPCs.

alter table public.profiles add column if not exists look_locked boolean not null default false;
alter table public.profiles add column if not exists story_hoodie text; -- the hoodie colour chosen in the creator (taking off a store hoodie goes back to it)

create table if not exists public.story_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  save jsonb not null check (jsonb_typeof(save) = 'object'),
  saved_at bigint not null,
  updated_at timestamptz not null default now()
);
alter table public.story_saves enable row level security;
drop policy if exists "own story save" on public.story_saves;
create policy "own story save" on public.story_saves for select using (auth.uid() = user_id);
revoke insert, update, delete on public.story_saves from anon, authenticated;

-- Store-item slots of a look (shared/config.ts Look; ui/store.ts toggleWorn). Everything else is fixed once made.
create or replace function public._look_slots() returns text[] language sql immutable as $$ select array['hoodie','hatItem','scarf','pack','charm','glasses'] $$;

-- Every store item a look wears must be owned by p_user and sit in its own slot. Hoodies: the creator's colour, one of
-- the base palette in the creator (when p_base is null: first make), or the colour of an owned store hoodie
-- (mirror of shared/cosmetics.ts — keep in sync).
create or replace function public._look_items_ok(p_user uuid, p_look jsonb, p_base text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare k text; v text; v_slot text; hc text := lower(coalesce(p_look ->> 'hoodie', ''));
begin
  foreach k in array array['hatItem','scarf','pack','charm','glasses'] loop
    v := p_look ->> k;
    if v is null or v = '' then continue; end if;
    v_slot := case k when 'hatItem' then 'hat' else k end;
    if not exists (select 1 from public.items i join public.inventory n on n.item_id = i.id where i.id = v and i.slot = v_slot and n.user_id = p_user) then return false; end if;
  end loop;
  if hc = '' then return true; end if;
  if p_base is not null and hc = lower(p_base) then return true; end if;
  if p_base is null and hc = any (array['#b31b1b','#1f2a44','#2f5d3a','#d9d2c3','#3a3a3a','#6b4fa0','#c9772b','#2f7fb3']) then return true; end if;
  return exists (
    select 1 from (values ('hoodie_lake', '#3d6f8e'), ('hoodie_moss', '#56713f'), ('hoodie_sunset', '#e0784a'), ('hoodie_oat', '#efe6d2'),
                          ('hoodie_plum', '#4b2b4f'), ('hoodie_gold', '#c9a227')) h(id, color)
    join public.inventory n on n.item_id = h.id and n.user_id = p_user where h.color = hc);
end $$;
revoke all on function public._look_items_ok(uuid, jsonb, text) from public, anon, authenticated;

-- The creator, once per Story character.
create or replace function public.set_story_look(p_look jsonb)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_row public.profiles;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  if p_look is null or jsonb_typeof(p_look) <> 'object' or octet_length(p_look::text) > 2000 then raise exception 'bad look'; end if;
  select * into v_row from public.profiles where id = v_uid for update;
  if not found then raise exception 'make your profile first'; end if;
  if v_row.look_locked or v_row.look is not null then raise exception 'Your student is already made. Restart Story Mode in Settings to make a new one.' using errcode = 'P0001'; end if;
  if not public._look_items_ok(v_uid, p_look, null) then raise exception 'You can only wear items you own.'; end if;
  update public.profiles set look = p_look, look_locked = true, story_hoodie = p_look ->> 'hoodie' where id = v_uid returning * into v_row;
  return v_row;
end $$;

-- Put on / take off owned store items. Nothing else about the student may change.
create or replace function public.wear_cosmetics(p_look jsonb)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_row public.profiles;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  if p_look is null or jsonb_typeof(p_look) <> 'object' or octet_length(p_look::text) > 2000 then raise exception 'bad look'; end if;
  select * into v_row from public.profiles where id = v_uid for update;
  if not found or v_row.look is null then raise exception 'Make your student first.'; end if;
  if (p_look - public._look_slots()) is distinct from (v_row.look - public._look_slots()) then
    raise exception 'Only items from the Store can change. Restart Story Mode in Settings to make a new student.' using errcode = 'P0001';
  end if;
  if not public._look_items_ok(v_uid, p_look, coalesce(v_row.story_hoodie, v_row.look ->> 'hoodie')) then raise exception 'You can only wear items you own.'; end if;
  update public.profiles set look = p_look where id = v_uid returning * into v_row;
  return v_row;
end $$;

-- The whole client story save; newest wins, 256 KB at most.
create or replace function public.save_story(p_save jsonb, p_at bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_at bigint;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  if p_save is null or jsonb_typeof(p_save) <> 'object' then raise exception 'bad save'; end if;
  if octet_length(p_save::text) > 262144 then raise exception 'story save too large'; end if;
  if p_at is null or p_at < 0 then raise exception 'bad save'; end if;
  if not exists (select 1 from public.profiles where id = v_uid) then raise exception 'make your profile first'; end if;
  insert into public.story_saves(user_id, save, saved_at) values (v_uid, p_save, p_at)
    on conflict (user_id) do update set save = excluded.save, saved_at = excluded.saved_at, updated_at = now()
    where public.story_saves.saved_at <= excluded.saved_at
    returning saved_at into v_at;
  return coalesce(v_at, (select saved_at from public.story_saves where user_id = v_uid));
end $$;

-- Settings → Play → "Restart Story Mode" (after a confirmation on the client): a new student and a fresh story.
create or replace function public.restart_story()
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'sign in'; end if;
  delete from public.story_saves where user_id = v_uid;
  update public.profiles set look = null, look_locked = false, story_hoodie = null where id = v_uid;
end $$;

revoke all on function public.set_story_look(jsonb) from public, anon;
revoke all on function public.wear_cosmetics(jsonb) from public, anon;
revoke all on function public.save_story(jsonb, bigint) from public, anon;
revoke all on function public.restart_story() from public, anon;
grant execute on function public.set_story_look(jsonb) to authenticated;
grant execute on function public.wear_cosmetics(jsonb) to authenticated;
grant execute on function public.save_story(jsonb, bigint) to authenticated;
grant execute on function public.restart_story() to authenticated;

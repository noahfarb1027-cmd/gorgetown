-- Roll back 0015_story_account.sql (Story Mode account: the look lock + the story save).
-- Drops every story save (players' cross-device progress) and the lock columns; profiles.look itself is untouched.
-- Clients built with story/account.ts fall back on their own (the RPCs / table "don't exist" → local save, profiles.look lock).
begin;
drop function if exists public.restart_story();
drop function if exists public.save_story(jsonb, bigint);
drop function if exists public.wear_cosmetics(jsonb);
drop function if exists public.set_story_look(jsonb);
drop function if exists public._look_items_ok(uuid, jsonb, text);
drop function if exists public._look_slots();
drop table if exists public.story_saves;
alter table public.profiles drop column if exists story_hoodie, drop column if exists look_locked;
commit;

-- 0021: security hardening from the live audit (Supabase security advisor + catalog checks, 2026-12-08).
-- Nothing here changes what the game can do; it removes access that row-level security was already refusing.

-- 1. Signed-out visitors (anon) can no longer call the player functions. Each one looked up auth.uid() and did
--    nothing without it; this makes that a hard "permission denied" instead. The trigger function is callable by no one.
revoke execute on function public.claim_daily() from anon, public;
revoke execute on function public.claim_mission_step(text, integer) from anon, public;
revoke execute on function public.collect(text) from anon, public;
revoke execute on function public.create_profile(text, text, integer, text, text, jsonb) from anon, public;
revoke execute on function public.delete_my_account() from anon, public;
revoke execute on function public.finish_activity(uuid, integer, integer) from anon, public;
revoke execute on function public.start_activity(text) from anon, public;
revoke execute on function public.enforce_cornell_email() from anon, authenticated, public;
grant execute on function public.claim_daily() to authenticated;
grant execute on function public.claim_mission_step(text, integer) to authenticated;
grant execute on function public.collect(text) to authenticated;
grant execute on function public.create_profile(text, text, integer, text, text, jsonb) to authenticated;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.finish_activity(uuid, integer, integer) to authenticated;
grant execute on function public.start_activity(text) to authenticated;

-- 2. A second lock behind RLS: drop the default table-level write grants Supabase gives anon/authenticated.
--    Kept: authenticated writes the game makes directly (its own dorm room; filing a report; profiles.look is a
--    column grant and is not touched because table UPDATE on profiles is not revoked). SELECT is unchanged.
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('revoke insert, update, delete, truncate, references, trigger on table public.%I from anon', t);
    if t not in ('dorm_rooms', 'reports', 'profiles') then
      execute format('revoke insert, update, delete, truncate, references, trigger on table public.%I from authenticated', t);
    end if;
  end loop;
end $$;
revoke insert, delete, truncate, references, trigger on table public.profiles from authenticated;
revoke update, delete, truncate, references, trigger on table public.reports from authenticated;
revoke truncate, references, trigger on table public.dorm_rooms from authenticated;
-- tables made later should not get the write defaults either
alter default privileges in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon;

-- 3. Pin search_path on the two helpers that lacked it.
alter function public._look_slots() set search_path = public;
alter function public._diminished_pay(integer, integer, integer) set search_path = public;

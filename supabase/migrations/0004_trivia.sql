-- Cornell Trivia Night payouts (docs/SPECS.md §13). Called only by the game server (service role) after it has
-- scored a round itself; the client never reports scores. Amounts are limited to the published table
-- (top 3: 60/40/25, ≥ 1 correct: 10) and each user is paid at most once per America/New_York night.
create or replace function public.trivia_award(p_user uuid, p_bux int, p_night date)
returns int language plpgsql security definer set search_path = public as $$
declare v_reason text := 'trivia:' || p_night::text;
begin
  if p_bux not in (60, 40, 25, 10) then return null; end if;
  -- the night must be today or yesterday in Ithaca (a round that ends just after midnight still counts)
  if p_night not between ((now() at time zone 'America/New_York')::date - 1) and (now() at time zone 'America/New_York')::date then return null; end if;
  perform pg_advisory_xact_lock(hashtext('trivia:' || p_user::text));
  if exists (select 1 from public.ledger where user_id = p_user and reason = v_reason) then return null; end if;
  return public._credit(p_user, p_bux, v_reason);
end $$;
revoke all on function public.trivia_award(uuid, int, date) from public, anon, authenticated;
grant execute on function public.trivia_award(uuid, int, date) to service_role;

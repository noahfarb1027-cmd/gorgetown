-- Challenges (docs/REFERENCE_SSIM.md §e): payouts for one-to-one games between two signed-in players (Tag, Race to the
-- Pin, Rock Paper Scissors). Called only by the game server (service role) after IT has decided the result; the client
-- never reports a winner. Amounts come from a fixed table (shared/challenge.ts CH.pay) and are capped per
-- America/New_York day: at most 10 paid challenges per user, and at most 3 per pair of players (ledger.ref holds the
-- opponent). Returns the new balance, or null when refused (capped, same player, unknown game, nothing to pay).
create index if not exists ledger_user_reason_created on public.ledger (user_id, reason, created_at);

create or replace function public.challenge_award(p_user uuid, p_opponent uuid, p_game text, p_won boolean)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_bux int;
  v_day_start timestamptz := ((now() at time zone 'America/New_York')::date)::timestamp at time zone 'America/New_York';
  v_today int;
  v_pair int;
begin
  if p_user is null or p_opponent is null or p_user = p_opponent then return null; end if;
  v_bux := case p_game
    when 'tag' then case when p_won then 15 else 5 end
    when 'race' then case when p_won then 15 else 5 end
    when 'rps' then case when p_won then 5 else 0 end
    else null end;
  if v_bux is null or v_bux <= 0 then return null; end if;
  -- both must be real players (profiles exist); the server only calls this for signed-in identities
  if not exists (select 1 from public.profiles where id = p_opponent) then return null; end if;
  perform pg_advisory_xact_lock(hashtext('challenge:' || p_user::text));
  select count(*) into v_today from public.ledger
    where user_id = p_user and reason like 'challenge:%' and created_at >= v_day_start;
  if v_today >= 10 then return null; end if;
  select count(*) into v_pair from public.ledger
    where user_id = p_user and reason like 'challenge:%' and ref = p_opponent and created_at >= v_day_start;
  if v_pair >= 3 then return null; end if;
  return public._credit(p_user, v_bux, 'challenge:' || p_game, p_opponent);
end $$;
revoke all on function public.challenge_award(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.challenge_award(uuid, uuid, text, boolean) to service_role;

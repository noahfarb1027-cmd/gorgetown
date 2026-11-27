-- Snowball fight payouts (docs/SPECS.md §11). Called only by the game server (service role) when a
-- server-simulated knockout happens; the client never reports hits. Cap: 3 payouts of 20 Bux per rolling hour.
create or replace function public.snowball_award(p_user uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_recent int;
begin
  perform pg_advisory_xact_lock(hashtext('snowball:' || p_user::text));
  select count(*) into v_recent from public.ledger
    where user_id = p_user and reason = 'snowball_ko' and created_at > now() - interval '1 hour';
  if v_recent >= 3 then return null; end if;
  return public._credit(p_user, 20, 'snowball_ko');
end $$;
revoke all on function public.snowball_award(uuid) from public, anon, authenticated;
grant execute on function public.snowball_award(uuid) to service_role;

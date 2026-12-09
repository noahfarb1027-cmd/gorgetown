-- 0024: collectibles pay real Bux again, claimed by the game server instead of the client.
-- collect(text) (0002) stays locked (0023): it trusted public.positions, which a teleport could move next to an item.
-- collect_for(uid, item) is called only by the realtime server (service role) after it has checked, live, that the
-- player stands within 4 m (IDs) / 6 m (plaques) of the item AND walked there (≥ 60 m from their last landing spot
-- since any teleport / join / reconnect; server/src/guard.ts WalkIn). Same reward, once-per-item, set bonus and
-- 60-an-hour cap as collect(); same return shape. A repeat returns reward 0 and the current balance.
create or replace function public.collect_for(p_uid uuid, p_item text)
returns table(reward int, balance int, total int, set_bonus int) language plpgsql security definer set search_path = public as $$
declare
  d public.collectible_defs; v_bal int; v_tot int; v_bonus int := 0;
begin
  if p_uid is null then raise exception 'sign in'; end if;
  if not exists (select 1 from public.profiles where id = p_uid) then raise exception 'no profile'; end if;
  select * into d from public.collectible_defs where id = p_item; if not found then raise exception 'unknown item'; end if;
  if (select count(*) from public.collected where user_id = p_uid and at > now() - interval '1 hour') >= 60 then raise exception 'slow down'; end if;
  insert into public.collected(user_id, item) values (p_uid, p_item) on conflict do nothing;
  if not found then
    select bux into v_bal from public.profiles where id = p_uid;
    select count(*) into v_tot from public.collected c join public.collectible_defs x on x.id = c.item where c.user_id = p_uid and x.kind = d.kind;
    return query select 0, v_bal, v_tot, 0; return;
  end if;
  v_bal := public._credit(p_uid, d.reward, 'collect:' || p_item);
  select count(*) into v_tot from public.collected c join public.collectible_defs x on x.id = c.item where c.user_id = p_uid and x.kind = d.kind;
  if d.kind = 'id' and v_tot = 25 then v_bonus := 100; end if;
  if d.kind = 'plaque' and v_tot = (select count(*) from public.collectible_defs where kind = 'plaque') then v_bonus := 250; end if;
  if v_bonus > 0 then v_bal := public._credit(p_uid, v_bonus, 'collect_set:' || d.kind); end if;
  return query select d.reward, v_bal, v_tot, v_bonus;
end $$;
revoke execute on function public.collect_for(uuid, text) from public, anon, authenticated;
grant execute on function public.collect_for(uuid, text) to service_role;

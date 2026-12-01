-- Roll back 0018_activity_diminishing.sql: put back the 0001 finish_activity() body verbatim and drop the helper.
-- WARNING: the 0001 body has the ambiguous bare "payout" (it raises on every call, so signed-in minigames pay nothing).
-- Prefer fixing forward; this exists only to restore the exact previous state.
begin;
create or replace function public.finish_activity(p_session uuid, p_score int, p_duration_ms int)
returns table(payout int, balance int, rejected text, rank_pct numeric) language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s public.activity_sessions;
  a public.activities;
  v_wall int;
  v_recent int;
  v_pay int := 0;
  v_rej text := null;
  v_bal int;
  v_pct numeric;
begin
  select * into s from public.activity_sessions where id = p_session and user_id = v_uid for update;
  if not found or s.finished_at is not null then raise exception 'bad session'; end if;
  select * into a from public.activities where key = s.activity;
  v_wall := (extract(epoch from (now() - s.started_at)) * 1000)::int;

  if p_duration_ms < a.min_duration_ms or v_wall + 1500 < p_duration_ms or v_wall < a.min_duration_ms then v_rej := 'implausible_time';
  elsif p_score < 0 or p_score > a.max_score then v_rej := 'score_ceiling';
  end if;

  select count(*) into v_recent from public.activity_sessions
    where user_id = v_uid and activity = s.activity and payout > 0 and finished_at > now() - interval '1 hour';

  if v_rej is null then
    v_pay := least(a.payout_cap, a.payout_base + floor(a.payout_per_point * p_score)::int);
    if v_recent >= a.max_payouts_per_hour then v_pay := 0; end if; -- still counts for leaderboard
  end if;

  update public.activity_sessions set finished_at = now(), score = p_score, duration_ms = p_duration_ms, payout = v_pay, rejected = v_rej where id = s.id;
  if v_pay > 0 then v_bal := public._credit(v_uid, v_pay, 'activity:' || s.activity, s.id);
  else select bux into v_bal from public.profiles where id = v_uid; end if;

  -- Percentile among valid runs (for share cards: "faster than 87% of Cornell").
  select case when count(*) <= 1 then 100 else round(100.0 * sum(case when (a.higher_is_better and x.score < p_score) or (not a.higher_is_better and x.score > p_score) then 1 else 0 end) / (count(*) - 1)) end
    into v_pct from public.activity_sessions x where x.activity = s.activity and x.rejected is null and x.finished_at is not null;

  return query select v_pay, v_bal, v_rej, v_pct;
end $$;
drop function if exists public._diminished_pay(int, int, int);
commit;

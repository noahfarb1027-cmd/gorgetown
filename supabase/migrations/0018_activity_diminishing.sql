-- Gorge Town — minigame payouts: diminishing returns instead of a hard hourly zero. Follows 0001–0017 (never edited).
--
-- Owner report: "it doesn't let you save Big Red Bux every time you win a minigame." Cause: finish_activity() (0001)
-- paid 0 once a player had max_payouts_per_hour paid runs of that activity in the last hour (2–8 depending on the game),
-- and the results card only said "limit reached". From this migration a counted run (not rejected as implausible_time /
-- score_ceiling) always pays something:
--   full  = least(payout_cap, payout_base + floor(payout_per_point * score))          (unchanged)
--   n     = paid runs of this activity by this player in the last hour, before this one (unchanged count)
--   over  = n - max_payouts_per_hour + 1
--   pay   = full                                       when over <= 0  (the first max_payouts_per_hour runs)
--         = greatest(floor10, round(full * 0.5^over))   otherwise       (half, quarter, … per extra run)
--   floor10 = least(full, greatest(5, round(full * 0.1)))
-- So farming one game earns ~10% of normal play, but a real run never pays 0. Mirror: client/src/activities/wallet.ts
-- diminish() (the open world's on-device wallet applies the same rule) — keep in sync.
--
-- Safe / additive: no table, column, grant or row changes. Only finish_activity() is replaced, with the same signature,
-- return type, security definer and checks; the rest of its 0001 body is kept, with its column references qualified
-- (see the note at the count). Rolling back = re-run the 0001 definition. scripts/qa/db/activity_pay.sql checks it.

create or replace function public._diminished_pay(p_full int, p_paid_this_hour int, p_per_hour int)
returns int language sql immutable as $$
  select case
    when p_full <= 0 then 0
    when p_paid_this_hour - p_per_hour + 1 <= 0 then p_full
    else greatest(least(p_full, greatest(5, round(p_full * 0.1)::int)),
                  round(p_full * power(0.5, p_paid_this_hour - p_per_hour + 1))::int)
  end
$$;
revoke all on function public._diminished_pay(int, int, int) from public, anon, authenticated;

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

  -- (qualified: the 0001 body's bare "payout" is ambiguous with this function's OUT column of the same name, so on
  --  Postgres it raised "column reference payout is ambiguous" and every signed-in run ended in the client's "error")
  select count(*) into v_recent from public.activity_sessions x
    where x.user_id = v_uid and x.activity = s.activity and x.payout > 0 and x.finished_at > now() - interval '1 hour';

  if v_rej is null then
    v_pay := public._diminished_pay(least(a.payout_cap, a.payout_base + floor(a.payout_per_point * p_score)::int), v_recent, a.max_payouts_per_hour);
  end if;

  update public.activity_sessions u set finished_at = now(), score = p_score, duration_ms = p_duration_ms, payout = v_pay, rejected = v_rej where u.id = s.id;
  if v_pay > 0 then v_bal := public._credit(v_uid, v_pay, 'activity:' || s.activity, s.id);
  else select bux into v_bal from public.profiles where id = v_uid; end if;

  -- Percentile among valid runs (for share cards: "faster than 87% of Cornell").
  select case when count(*) <= 1 then 100 else round(100.0 * sum(case when (a.higher_is_better and x.score < p_score) or (not a.higher_is_better and x.score > p_score) then 1 else 0 end) / (count(*) - 1)) end
    into v_pct from public.activity_sessions x where x.activity = s.activity and x.rejected is null and x.finished_at is not null;

  return query select v_pay, v_bal, v_rej, v_pct;
end $$;

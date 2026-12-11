-- Gorge Town — Story Mode Trivia round pays through the server. Follows 0001–0024 (never edited).
--
-- Bug: the Story "Trivia Night" round (client/src/events/trivia.ts storyRound, a 5-question client-side round) showed
-- "+N Bux" but nothing credited it: signed in, the client only re-read the balance (as for the game server's nightly
-- round, which pays through trivia_award). It now runs as an activity session like free food / lost visitor:
-- start_activity('story_trivia') when the round opens, finish_activity(session, correct answers, duration) at the end.
--
-- Payout: 10 + 5 per right answer (score 0..5, cap 35) — same as the old client figure.
-- Anti-farming: the round takes >= ~24 s (4 s lobby + 5 × (answer + 3.5 s reveal)), floor 20 s; and a new
-- activities.hard_cap flag makes max_payouts_per_hour a hard limit (no 0018 diminishing tail): story_trivia pays
-- once per rolling hour, later runs finish with payout 0. Max 35 Bux/hour. Every other activity has hard_cap = false
-- and keeps the 0018 rule exactly. start_activity's 12-starts-a-minute limit still applies.
--
-- Additive: one column (default false), one activities row, finish_activity() replaced with the same signature,
-- return type, security definer, search_path and grants (0021). scripts/qa/db/story_trivia.sql checks it.

alter table public.activities add column if not exists hard_cap boolean not null default false;

insert into public.activities(key, title, min_duration_ms, max_score, payout_base, payout_per_point, payout_cap, max_payouts_per_hour, higher_is_better, hard_cap)
values ('story_trivia', 'Story Trivia Round', 20000, 5, 10, 5, 35, 1, true, true)
on conflict (key) do update set title = excluded.title, min_duration_ms = excluded.min_duration_ms, max_score = excluded.max_score,
  payout_base = excluded.payout_base, payout_per_point = excluded.payout_per_point, payout_cap = excluded.payout_cap,
  max_payouts_per_hour = excluded.max_payouts_per_hour, higher_is_better = excluded.higher_is_better, hard_cap = excluded.hard_cap;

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

  -- one hard-capped payout at a time per player and activity (two sessions finishing together can't both count 0 recent)
  if a.hard_cap then perform pg_advisory_xact_lock(hashtext('activity:' || s.activity || ':' || v_uid::text)); end if;
  select count(*) into v_recent from public.activity_sessions x
    where x.user_id = v_uid and x.activity = s.activity and x.payout > 0 and x.finished_at > now() - interval '1 hour';

  if v_rej is null and not (a.hard_cap and v_recent >= a.max_payouts_per_hour) then
    v_pay := public._diminished_pay(least(a.payout_cap, a.payout_base + floor(a.payout_per_point * p_score)::int), v_recent, a.max_payouts_per_hour);
  end if;

  update public.activity_sessions u set finished_at = now(), score = p_score, duration_ms = p_duration_ms, payout = v_pay, rejected = v_rej where u.id = s.id;
  if v_pay > 0 then v_bal := public._credit(v_uid, v_pay, 'activity:' || s.activity, s.id);
  else select bux into v_bal from public.profiles where id = v_uid; end if;

  select case when count(*) <= 1 then 100 else round(100.0 * sum(case when (a.higher_is_better and x.score < p_score) or (not a.higher_is_better and x.score > p_score) then 1 else 0 end) / (count(*) - 1)) end
    into v_pct from public.activity_sessions x where x.activity = s.activity and x.rejected is null and x.finished_at is not null;

  return query select v_pay, v_bal, v_rej, v_pct;
end $$;
revoke execute on function public.finish_activity(uuid, integer, integer) from anon, public;
grant execute on function public.finish_activity(uuid, integer, integer) to authenticated;

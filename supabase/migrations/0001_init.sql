-- Gorge Town — initial schema.
-- Principles: cornell.edu only (enforced HERE, not just in UI); NetID private;
-- Big Red Bux balance is never writable by clients (only SECURITY DEFINER functions).

-- ───────────────────────── Domain allowlist ─────────────────────────
create or replace function public.enforce_cornell_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is null or lower(new.email) !~ '^[a-z0-9._%+-]+@cornell\.edu$' then
    raise exception 'Gorge Town is Cornell-only: use your @cornell.edu email.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists cornell_only on auth.users;
create trigger cornell_only before insert or update of email on auth.users
  for each row execute function public.enforce_cornell_email();

-- ───────────────────────── Identity ─────────────────────────
-- Private: NetID lives here, no RLS policies grant select to anyone but the owner.
create table if not exists public.identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  netid text not null unique,
  created_at timestamptz not null default now()
);
alter table public.identities enable row level security;
create policy "own identity" on public.identities for select using (auth.uid() = user_id);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 20),
  last_initial text not null check (last_initial ~ '^[A-Z]?$'),
  display_name text generated always as (
    case when last_initial = '' then first_name else first_name || ' ' || last_initial end
  ) stored,
  class_year int check (class_year between 2020 and 2035),
  role text not null default 'student' check (role in ('student','grad','faculty','staff','alum','other')),
  dorm text,           -- optional (future districts layer)
  college text,        -- optional
  look jsonb,
  bux int not null default 0 check (bux >= 0),
  referral_code text not null unique default substr(md5(random()::text), 1, 7),
  referred_by uuid references public.profiles(id),
  last_daily date,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
-- Everyone signed in may read public fields (display name etc). NetID isn't in this table.
create policy "read profiles" on public.profiles for select using (auth.role() = 'authenticated');
-- Owner may update cosmetic fields only (see column grants below). No insert/delete via API.
create policy "update own profile" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
revoke update on public.profiles from authenticated, anon;
grant update (first_name, last_initial, class_year, role, dorm, college, look) on public.profiles to authenticated;

-- Create profile after OTP verification. NetID derived from the verified JWT email, never from client input.
create or replace function public.create_profile(p_first text, p_last_initial text, p_class_year int, p_role text, p_ref text default null, p_look jsonb default null)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(auth.jwt() ->> 'email');
  v_uid uuid := auth.uid();
  v_ref uuid;
  v_row public.profiles;
begin
  if v_uid is null or v_email !~ '@cornell\.edu$' then raise exception 'not allowed'; end if;
  select * into v_row from public.profiles where id = v_uid;
  if found then return v_row; end if; -- idempotent: no double welcome/referral bonus
  insert into public.identities(user_id, netid) values (v_uid, split_part(v_email, '@', 1))
    on conflict (user_id) do nothing;
  if p_ref is not null then select id into v_ref from public.profiles where referral_code = p_ref and id <> v_uid; end if;
  insert into public.profiles(id, first_name, last_initial, class_year, role, referred_by, look, bux)
    values (v_uid, trim(p_first), upper(coalesce(p_last_initial, '')), p_class_year, coalesce(p_role, 'student'), v_ref, p_look, 100)
    on conflict (id) do nothing;
  insert into public.ledger(user_id, delta, reason) values (v_uid, 100, 'welcome');
  if v_ref is not null then
    -- Both get Bux. (Exclusive cosmetic granted client-side from referred_by / referral count.)
    perform public._credit(v_uid, 250, 'referral_joined');
    perform public._credit(v_ref, 250, 'referral_bonus');
  end if;
  select * into v_row from public.profiles where id = v_uid;
  return v_row;
end $$;

-- ───────────────────────── Economy ─────────────────────────
create table if not exists public.ledger (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  delta int not null,
  reason text not null,
  ref uuid,
  created_at timestamptz not null default now()
);
alter table public.ledger enable row level security;
create policy "own ledger" on public.ledger for select using (auth.uid() = user_id);

create or replace function public._credit(p_user uuid, p_delta int, p_reason text, p_ref uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_bal int;
begin
  insert into public.ledger(user_id, delta, reason, ref) values (p_user, p_delta, p_reason, p_ref);
  update public.profiles set bux = bux + p_delta where id = p_user returning bux into v_bal;
  return v_bal;
end $$;
revoke all on function public._credit(uuid, int, text, uuid) from public, anon, authenticated;

-- Activity tuning lives in the DB so validation is server-side. Client JSON mirrors it for UI.
create table if not exists public.activities (
  key text primary key,
  title text not null,
  min_duration_ms int not null,     -- faster than this = rejected
  max_score int not null,           -- score ceiling
  payout_base int not null,         -- Bux for finishing
  payout_per_point numeric not null default 0,
  payout_cap int not null,
  max_payouts_per_hour int not null default 6,
  higher_is_better boolean not null default true,
  enabled boolean not null default true
);
alter table public.activities enable row level security;
create policy "read activities" on public.activities for select using (true);

create table if not exists public.activity_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity text not null references public.activities(key),
  seed int not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score int,
  duration_ms int,
  payout int,
  rejected text
);
alter table public.activity_sessions enable row level security;
create policy "own sessions" on public.activity_sessions for select using (auth.uid() = user_id);
create index if not exists activity_sessions_board on public.activity_sessions(activity, score) where rejected is null and finished_at is not null;

create or replace function public.start_activity(p_activity text)
returns table(session_id uuid, seed int) language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'sign in'; end if;
  if not exists (select 1 from public.activities where key = p_activity and enabled) then raise exception 'unknown activity'; end if;
  -- Rate limit starts too (prevents session farming).
  if (select count(*) from public.activity_sessions where user_id = v_uid and started_at > now() - interval '1 minute') > 12 then
    raise exception 'slow down';
  end if;
  return query insert into public.activity_sessions(user_id, activity, seed)
    values (v_uid, p_activity, floor(random() * 2147483647)::int) returning id, activity_sessions.seed;
end $$;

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

create or replace function public.claim_daily()
returns int language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_bal int;
begin
  update public.profiles set last_daily = (now() at time zone 'America/New_York')::date
    where id = v_uid and (last_daily is null or last_daily < (now() at time zone 'America/New_York')::date);
  if not found then return null; end if;
  return public._credit(v_uid, 50, 'daily');
end $$;

-- Leaderboard view: best valid score per player per activity.
create or replace view public.leaderboard with (security_invoker = false) as
select distinct on (s.activity, s.user_id)
  s.activity, s.user_id, p.display_name, p.class_year, s.score, s.duration_ms, s.finished_at
from public.activity_sessions s
join public.profiles p on p.id = s.user_id
join public.activities a on a.key = s.activity
where s.rejected is null and s.finished_at is not null
order by s.activity, s.user_id, case when a.higher_is_better then -s.score else s.score end, s.finished_at;
grant select on public.leaderboard to authenticated;

-- Delete account (privacy requirement). Cascades through FKs.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where id = auth.uid();
end $$;

-- Reports (report/block button).
create table if not exists public.reports (
  id bigserial primary key,
  reporter uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target_name text not null,
  reason text not null check (char_length(reason) <= 300),
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
create policy "file report" on public.reports for insert with check (auth.uid() = reporter);

-- Launch-set activity tuning (★). Scores: see client/src/activities/*.ts for units.
insert into public.activities(key, title, min_duration_ms, max_score, payout_base, payout_per_point, payout_cap, max_payouts_per_hour, higher_is_better) values
  ('swim_test',     'The Swim Test',        25000, 1000, 60, 0.1, 160, 6, true),
  ('slope_sprint',  'Libe Slope Sprint',    12000, 1000, 40, 0.1, 140, 8, true),
  ('stir_fry',      'Morrison Stir-Fry',    45000, 5000, 50, 0.04, 250, 6, true),
  ('lynah_shootout','Lynah Rink Shootout',  20000, 10,   40, 12,  160, 8, true),
  ('chimes',        'The Chimes',           40000, 5000, 60, 0.03, 220, 6, true),
  ('slope_sled',    'Libe Slope Sledding',  15000, 5000, 40, 0.04, 220, 8, true),
  ('tcat_catch',    'TCAT Catch',           15000, 1000, 50, 0.1, 150, 8, true)
on conflict (key) do update set title = excluded.title, min_duration_ms = excluded.min_duration_ms, max_score = excluded.max_score,
  payout_base = excluded.payout_base, payout_per_point = excluded.payout_per_point, payout_cap = excluded.payout_cap,
  max_payouts_per_hour = excluded.max_payouts_per_hour, higher_is_better = excluded.higher_is_better;

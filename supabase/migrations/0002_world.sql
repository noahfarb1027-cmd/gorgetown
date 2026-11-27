-- Gorge Town — world systems: collectibles, progression (missions/rank), positions for validation, more activities.
-- Same principles as 0001: Bux only change through SECURITY DEFINER functions with server-side validation.

-- Last reported position (written by the realtime server with the service role) used to validate proximity claims.
create table if not exists public.positions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  x real not null, z real not null,
  updated_at timestamptz not null default now()
);
alter table public.positions enable row level security; -- no policies: service role only

-- ───────────── Collectibles (lost student IDs, plaques) ─────────────
create table if not exists public.collectible_defs (
  id text primary key,            -- "id001" / "pl01" (client/public/campus/collectibles.json)
  kind text not null check (kind in ('id', 'plaque')),
  x real not null, z real not null,
  reward int not null
);
alter table public.collectible_defs enable row level security;
create policy "read defs" on public.collectible_defs for select using (true);

create table if not exists public.collected (
  user_id uuid not null references auth.users(id) on delete cascade,
  item text not null references public.collectible_defs(id),
  at timestamptz not null default now(),
  primary key (user_id, item)
);
alter table public.collected enable row level security;
create policy "own collected" on public.collected for select using (auth.uid() = user_id);

create or replace function public.collect(p_item text)
returns table(reward int, balance int, total int, set_bonus int) language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); d public.collectible_defs; pos public.positions; v_bal int; v_tot int; v_bonus int := 0;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  select * into d from public.collectible_defs where id = p_item; if not found then raise exception 'unknown item'; end if;
  -- proximity: the realtime server's last position for this player must be within 30 m and fresh (≤ 20 s)
  select * into pos from public.positions where user_id = v_uid;
  if not found or pos.updated_at < now() - interval '20 seconds' or sqrt((pos.x - d.x)^2 + (pos.z - d.z)^2) > 30 then
    raise exception 'too far';
  end if;
  if (select count(*) from public.collected where user_id = v_uid and at > now() - interval '1 hour') >= 60 then raise exception 'slow down'; end if;
  insert into public.collected(user_id, item) values (v_uid, p_item) on conflict do nothing;
  if not found then
    select bux into v_bal from public.profiles where id = v_uid;
    select count(*) into v_tot from public.collected c join public.collectible_defs x on x.id = c.item where c.user_id = v_uid and x.kind = d.kind;
    return query select 0, v_bal, v_tot, 0; return;
  end if;
  v_bal := public._credit(v_uid, d.reward, 'collect:' || p_item);
  select count(*) into v_tot from public.collected c join public.collectible_defs x on x.id = c.item where c.user_id = v_uid and x.kind = d.kind;
  if d.kind = 'id' and v_tot = 25 then v_bonus := 100; end if;
  if d.kind = 'plaque' and v_tot = (select count(*) from public.collectible_defs where kind = 'plaque') then v_bonus := 250; end if;
  if v_bonus > 0 then v_bal := public._credit(v_uid, v_bonus, 'collect_set:' || d.kind); end if;
  return query select d.reward, v_bal, v_tot, v_bonus;
end $$;

-- ───────────── Progression: missions + rank ─────────────
create table if not exists public.mission_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  mission text not null,
  step int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, mission)
);
alter table public.mission_progress enable row level security;
create policy "own missions" on public.mission_progress for select using (auth.uid() = user_id);

-- Mission step rewards are fixed server-side; the client claims a step, the server checks the step order and,
-- for activity goals, that a valid activity_session exists since the previous step.
create table if not exists public.mission_steps (
  mission text not null, step int not null, reward int not null,
  goal_kind text not null check (goal_kind in ('enter', 'activity', 'near', 'collect')),
  goal_key text, -- activity key / comma list of facility codes / "x,z,r" / count
  primary key (mission, step)
);
alter table public.mission_steps enable row level security;
create policy "read steps" on public.mission_steps for select using (true);

create or replace function public.claim_mission_step(p_mission text, p_step int)
returns int language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); cur int; s public.mission_steps; v_bal int; since timestamptz;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  select coalesce((select step from public.mission_progress where user_id = v_uid and mission = p_mission), 0), coalesce((select updated_at from public.mission_progress where user_id = v_uid and mission = p_mission), '-infinity') into cur, since;
  if p_step <> cur then raise exception 'out of order'; end if;
  select * into s from public.mission_steps where mission = p_mission and step = p_step; if not found then raise exception 'no such step'; end if;
  if s.goal_kind = 'activity' and not exists (select 1 from public.activity_sessions where user_id = v_uid and activity = s.goal_key and rejected is null and finished_at > since) then
    raise exception 'not yet';
  end if;
  insert into public.mission_progress(user_id, mission, step) values (v_uid, p_mission, cur + 1)
    on conflict (user_id, mission) do update set step = excluded.step, updated_at = now();
  v_bal := public._credit(v_uid, s.reward, 'mission:' || p_mission || ':' || p_step);
  return v_bal;
end $$;

insert into public.mission_steps(mission, step, reward, goal_kind, goal_key) values
  ('first_week', 0, 30, 'near', '450,-900,140'), ('first_week', 1, 30, 'enter', '2026'), ('first_week', 2, 80, 'activity', 'swim_test'),
  ('first_week', 3, 50, 'enter', '1001'), ('first_week', 4, 100, 'activity', 'chimes'),
  ('explorer', 0, 20, 'near', '-102,-227,10'), ('explorer', 1, 20, 'near', '12.6,-230.6,10'), ('explorer', 2, 40, 'enter', '2010T'),
  ('explorer', 3, 40, 'near', '-162,-564,12'), ('explorer', 4, 60, 'collect', '5')
on conflict (mission, step) do update set reward = excluded.reward, goal_kind = excluded.goal_kind, goal_key = excluded.goal_key;

-- Rank is derived (never stored as truth): lifetime earned Bux + breadth.
create or replace view public.ranks with (security_invoker = true) as
select p.id, p.display_name,
  coalesce((select sum(delta) from public.ledger l where l.user_id = p.id and l.delta > 0), 0)
  + 120 * (select count(distinct activity) from public.activity_sessions s where s.user_id = p.id and s.rejected is null and s.finished_at is not null)
  + 20 * (select count(*) from public.collected c where c.user_id = p.id) as points
from public.profiles p;

-- ───────────── Next activities (validation constants; client modules ship as they're built) ─────────────
insert into public.activities(key, title, min_duration_ms, max_score, payout_base, payout_per_point, payout_cap, max_payouts_per_hour, higher_is_better) values
  ('prelim',       'The Prelim',              30000, 1000, 40, 0.12, 160, 6, true),
  ('run_400',      'Barton 400',              40000, 1000, 40, 0.10, 140, 8, true),
  ('dairy_scoop',  'Dairy Bar Scoop',         30000, 3000, 40, 0.05, 190, 8, true),
  ('fish_toss',    'Fish Toss',               25000, 2000, 30, 0.06, 150, 8, true),
  ('field_goal',   'Schoellkopf Field Goal',  15000, 10,   30, 12,   150, 8, true),
  ('stargazing',   'Fuertes Stargazing',      30000, 1000, 40, 0.10, 140, 6, true),
  ('shelver',      'Library Shelver',         30000, 2000, 40, 0.06, 160, 8, true),
  ('tour_guide',   'Campus Tour Guide',       60000, 1000, 60, 0.12, 180, 4, true),
  ('free_food',    'Free Food Alert',         5000,  1,    40, 0,    40,  4, true),
  ('tourist_tip',  'Lost Visitor',            20000, 1,    45, 0,    60,  4, true)
on conflict (key) do update set title = excluded.title, min_duration_ms = excluded.min_duration_ms, max_score = excluded.max_score,
  payout_base = excluded.payout_base, payout_per_point = excluded.payout_per_point, payout_cap = excluded.payout_cap,
  max_payouts_per_hour = excluded.max_payouts_per_hour, higher_is_better = excluded.higher_is_better;

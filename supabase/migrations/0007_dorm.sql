-- Dorm rooms (docs/SPECS.md §10): decor catalogue, owned decor, room layouts and visit invites.
-- Same principles as 0001/0006: Bux only move through SECURITY DEFINER functions + the ledger; clients read the
-- catalogue and their own rows. A room layout is written only by its owner and readable by friends holding a live
-- invite (the game server, service role, records invites it has validated — see server/src/dorm.ts).

-- ───────────────────────── Catalogue ─────────────────────────
-- Mirror of shared/decor.ts (keep in sync).
create table if not exists public.decor_items (
  id text primary key,
  name text not null,
  cat text not null check (cat in ('rugs','posters','lights','plants','furniture','things')),
  kind text not null check (kind in ('floor','rug','wall')),
  price int not null check (price between 20 and 400),
  enabled boolean not null default true
);
alter table public.decor_items enable row level security;
create policy "read decor" on public.decor_items for select using (true);

insert into public.decor_items(id, name, cat, kind, price) values
  ('rug_round_cream', 'Round cream rug', 'rugs', 'rug', 60),
  ('rug_runner_lake', 'Lake stripe runner', 'rugs', 'rug', 80),
  ('rug_shag_red', 'Carnelian shag rug', 'rugs', 'rug', 140),
  ('rug_checker', 'Checkerboard rug', 'rugs', 'rug', 110),
  ('poster_gorge', 'Waterfall print', 'posters', 'wall', 30),
  ('poster_lake', 'Lake at dusk print', 'posters', 'wall', 30),
  ('poster_tower', 'Bell tower silhouette', 'posters', 'wall', 40),
  ('poster_topo', 'Finger Lakes topo print', 'posters', 'wall', 45),
  ('poster_gig', 'Gig poster: The Prelim Panic', 'posters', 'wall', 35),
  ('poster_space', 'Retro rocket poster', 'posters', 'wall', 35),
  ('tapestry_sunset', 'Sunset tapestry', 'posters', 'wall', 120),
  ('tapestry_geo', 'Geometric tapestry', 'posters', 'wall', 120),
  ('scarf_hockey', 'Hockey-fan scarf', 'posters', 'wall', 70),
  ('pennant_red', 'Red pennant', 'posters', 'wall', 25),
  ('corkboard', 'Cork board', 'posters', 'wall', 40),
  ('clock_wall', 'Wall clock', 'posters', 'wall', 55),
  ('lights_warm', 'Warm string lights', 'lights', 'wall', 50),
  ('lights_color', 'Colour string lights', 'lights', 'wall', 60),
  ('neon_goose', 'Goose neon sign', 'lights', 'wall', 400),
  ('lamp_desk', 'Desk lamp', 'lights', 'floor', 45),
  ('lamp_floor', 'Arc floor lamp', 'lights', 'floor', 130),
  ('lava_lamp', 'Lava lamp', 'lights', 'floor', 65),
  ('plant_pothos', 'Pothos', 'plants', 'floor', 40),
  ('plant_monstera', 'Monstera', 'plants', 'floor', 120),
  ('plant_succulents', 'Succulent trio', 'plants', 'floor', 25),
  ('plant_cactus', 'Tall cactus', 'plants', 'floor', 70),
  ('beanbag_red', 'Red beanbag', 'furniture', 'floor', 150),
  ('beanbag_navy', 'Navy beanbag', 'furniture', 'floor', 150),
  ('chair_papasan', 'Papasan chair', 'furniture', 'floor', 280),
  ('fridge_mini', 'Mini fridge', 'furniture', 'floor', 220),
  ('bookshelf', 'Bookshelf', 'furniture', 'floor', 180),
  ('mirror_floor', 'Leaning mirror', 'furniture', 'floor', 160),
  ('record_player', 'Record player', 'things', 'floor', 260),
  ('goose_plush', 'Goose plush', 'things', 'floor', 90),
  ('kettle', 'Electric kettle', 'things', 'floor', 30)
on conflict (id) do update set name = excluded.name, cat = excluded.cat, kind = excluded.kind, price = excluded.price;

-- ───────────────────────── Owned decor ─────────────────────────
-- One row per (player, item) with a count: decor is not numbered and you may own several (two plants).
create table if not exists public.owned_decor (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null references public.decor_items(id),
  qty int not null default 1 check (qty between 1 and 9),
  updated_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
alter table public.owned_decor enable row level security;
create policy "own decor" on public.owned_decor for select using (auth.uid() = user_id);

create or replace function public.buy_decor(p_item text)
returns table(balance int, qty int) language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  it public.decor_items;
  v_bux int;
  v_bal int;
  v_qty int;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  perform pg_advisory_xact_lock(hashtext('bux:' || v_uid::text));
  select * into it from public.decor_items where id = p_item and enabled;
  if not found then raise exception 'unknown item'; end if;
  if coalesce((select o.qty from public.owned_decor o where o.user_id = v_uid and o.item_id = p_item), 0) >= 9 then raise exception 'limit: that is plenty'; end if;
  select bux into v_bux from public.profiles where id = v_uid for update;
  if v_bux is null or v_bux < it.price then raise exception 'not enough bux'; end if;
  v_bal := public._credit(v_uid, -it.price, 'decor:' || p_item);
  insert into public.owned_decor(user_id, item_id, qty) values (v_uid, p_item, 1)
    on conflict (user_id, item_id) do update set qty = public.owned_decor.qty + 1, updated_at = now()
    returning public.owned_decor.qty into v_qty;
  return query select v_bal, v_qty;
end $$;
revoke all on function public.buy_decor(text) from public, anon;
grant execute on function public.buy_decor(text) to authenticated;

-- ───────────────────────── Rooms ─────────────────────────
-- layout = shared/dorm.ts DormLayout: { v: 1, t: template, items: [{ d, x, y, z, r, s? }] } — ≤ 48 items, ≤ 8 KB.
-- Coordinates/ids are validated by the clients and the game server (sanitizeLayout); the database caps size and shape.
create table if not exists public.dorm_rooms (
  user_id uuid primary key references auth.users(id) on delete cascade,
  dorm_fac text check (dorm_fac is null or dorm_fac ~ '^[0-9A-Z]{3,8}$'),
  template text not null check (template in ('gothic','midcentury','modern','westhouse')),
  layout jsonb not null default '{"v":1,"t":"gothic","items":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(layout) = 'object'),
  check (jsonb_typeof(layout->'items') = 'array' and jsonb_array_length(layout->'items') <= 48),
  check (layout->>'t' = template),
  check (octet_length(layout::text) <= 8192)
);
alter table public.dorm_rooms enable row level security;

-- Invites the game server validated (owner invited that player; expires after 2 minutes). Service role writes.
create table if not exists public.dorm_invites (
  id bigserial primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  guest uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '2 minutes',
  created_at timestamptz not null default now(),
  check (owner <> guest)
);
alter table public.dorm_invites enable row level security;
create index if not exists dorm_invites_guest on public.dorm_invites(guest, owner, expires_at);
create policy "see own invites" on public.dorm_invites for select using (auth.uid() = owner or auth.uid() = guest);

-- Owner-only writes; owner + invited friends (live invite) can read.
create policy "owner reads room" on public.dorm_rooms for select using (auth.uid() = user_id);
create policy "invited friends read room" on public.dorm_rooms for select using (
  exists (select 1 from public.dorm_invites i where i.owner = dorm_rooms.user_id and i.guest = auth.uid() and i.expires_at > now())
);
create policy "owner inserts room" on public.dorm_rooms for insert with check (auth.uid() = user_id);
create policy "owner updates room" on public.dorm_rooms for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "owner deletes room" on public.dorm_rooms for delete using (auth.uid() = user_id);

-- ───────────────────────── First Week, step 1 ─────────────────────────
-- "Find your dorm (choose North or West)": completed by moving in (client-side goal; no server proof needed).
alter table public.mission_steps drop constraint if exists mission_steps_goal_kind_check;
alter table public.mission_steps add constraint mission_steps_goal_kind_check check (goal_kind in ('enter', 'activity', 'near', 'collect', 'dorm'));
update public.mission_steps set goal_kind = 'dorm', goal_key = null where mission = 'first_week' and step = 0;

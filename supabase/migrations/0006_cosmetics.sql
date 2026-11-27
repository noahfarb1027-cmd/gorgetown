-- Cosmetics shop + Eco-Market settlement (docs/SPECS.md §14, §15).
-- Same principles as 0001: Bux only move through SECURITY DEFINER functions + the ledger; clients can read the
-- catalogue and their own inventory, never write either. The game server (service role) settles market fills.

-- ───────────────────────── Catalogue ─────────────────────────
-- Mirror of shared/cosmetics.ts (keep in sync). supply = numbered limited edition (null = unlimited); sold counts up.
create table if not exists public.items (
  id text primary key,
  name text not null,
  slot text not null check (slot in ('hoodie','hat','scarf','pack','charm','glasses')),
  price int not null check (price between 40 and 600),
  supply int check (supply is null or supply > 0),
  sold int not null default 0,
  enabled boolean not null default true,
  check (supply is null or sold <= supply)
);
alter table public.items enable row level security;
create policy "read items" on public.items for select using (true);

insert into public.items(id, name, slot, price, supply) values
  ('hoodie_lake', 'Lake Effect hoodie', 'hoodie', 60, null),
  ('hoodie_moss', 'Gorge Moss hoodie', 'hoodie', 60, null),
  ('hoodie_sunset', 'Slope Sunset hoodie', 'hoodie', 80, null),
  ('hoodie_oat', 'Oatmilk hoodie', 'hoodie', 80, null),
  ('hoodie_plum', 'Plum Night hoodie', 'hoodie', 120, null),
  ('hoodie_gold', 'Tower Gold hoodie', 'hoodie', 400, 100),
  ('hat_bucket_olive', 'Olive bucket hat', 'hat', 120, null),
  ('hat_bucket_cream', 'Cream bucket hat', 'hat', 150, null),
  ('hat_muffs_red', 'Red earmuffs', 'hat', 90, null),
  ('hat_muffs_snow', 'Snow earmuffs', 'hat', 90, null),
  ('hat_pom_winter', 'Winter pom beanie', 'hat', 140, null),
  ('hat_pom_ember', 'Ember pom beanie', 'hat', 450, 50),
  ('scarf_red', 'Red knit scarf', 'scarf', 50, null),
  ('scarf_navy', 'Navy knit scarf', 'scarf', 50, null),
  ('scarf_stripe', 'Stripe scarf', 'scarf', 110, null),
  ('scarf_long_gold', 'Extra-long gold scarf', 'scarf', 300, 120),
  ('pack_forest', 'Forest daypack', 'pack', 70, null),
  ('pack_sky', 'Sky daypack', 'pack', 70, null),
  ('pack_canvas', 'Canvas daypack', 'pack', 100, null),
  ('pack_rolltop', 'Roll-top pack', 'pack', 180, null),
  ('charm_goose', 'Goose plush charm', 'charm', 240, null),
  ('charm_goose_gold', 'Golden goose charm', 'charm', 600, 25),
  ('glasses_round', 'Round frames', 'glasses', 60, null),
  ('glasses_shades', 'Slope shades', 'glasses', 90, null)
on conflict (id) do update set name = excluded.name, slot = excluded.slot, price = excluded.price, supply = excluded.supply;

-- ───────────────────────── Inventory ─────────────────────────
-- One row per owned unit. Numbered items carry their serial (1..supply) for life, across market trades.
create table if not exists public.inventory (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null references public.items(id),
  serial int check (serial is null or serial > 0),
  via text not null default 'shop' check (via in ('shop','market','grant')),
  acquired_at timestamptz not null default now()
);
alter table public.inventory enable row level security;
create policy "own inventory" on public.inventory for select using (auth.uid() = user_id);
create unique index if not exists inventory_serial on public.inventory(item_id, serial) where serial is not null;
create index if not exists inventory_owner on public.inventory(user_id, item_id);

-- Buy one unit from the shop. Atomic: item row lock (supply), per-user lock, debit through the ledger (_credit with a
-- negative delta; profiles.bux >= 0 is the final overdraft guard). One shop copy per player per item while owned.
create or replace function public.buy_item(p_item text)
returns table(balance int, serial int) language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  it public.items;
  v_bux int;
  v_serial int := null;
  v_bal int;
begin
  if v_uid is null then raise exception 'sign in'; end if;
  perform pg_advisory_xact_lock(hashtext('bux:' || v_uid::text));
  select * into it from public.items where id = p_item and enabled for update;
  if not found then raise exception 'unknown item'; end if;
  if exists (select 1 from public.inventory i where i.user_id = v_uid and i.item_id = p_item) then raise exception 'already owned'; end if;
  if it.supply is not null and it.sold >= it.supply then raise exception 'sold out'; end if;
  select bux into v_bux from public.profiles where id = v_uid for update;
  if v_bux is null or v_bux < it.price then raise exception 'not enough bux'; end if;
  v_bal := public._credit(v_uid, -it.price, 'shop:' || p_item);
  update public.items set sold = sold + 1 where id = p_item returning sold into v_serial;
  if it.supply is null then v_serial := null; end if;
  insert into public.inventory(user_id, item_id, serial, via) values (v_uid, p_item, v_serial, 'shop');
  return query select v_bal, v_serial;
end $$;
revoke all on function public.buy_item(text) from public, anon;
grant execute on function public.buy_item(text) to authenticated;

-- ───────────────────────── Eco-Market settlement ─────────────────────────
-- Trade log (also the source for rebuilding price history after a server restart). Public read without user ids.
create table if not exists public.market_trades (
  id uuid primary key default gen_random_uuid(),
  item_id text not null references public.items(id),
  buyer uuid not null references auth.users(id) on delete cascade,
  seller uuid not null references auth.users(id) on delete cascade,
  qty int not null check (qty between 1 and 10),
  price int not null check (price between 1 and 100000),
  fee int not null check (fee >= 0),
  created_at timestamptz not null default now()
);
alter table public.market_trades enable row level security;
create policy "own trades" on public.market_trades for select using (auth.uid() = buyer or auth.uid() = seller);
create index if not exists market_trades_item on public.market_trades(item_id, created_at);
create or replace view public.market_history with (security_invoker = false) as
  select item_id, qty, price, created_at from public.market_trades;
grant select on public.market_history to anon, authenticated;

-- Called only by the game server (service role) after its in-memory order book matched a fill. Moves p_qty units
-- seller → buyer and the Bux buyer → seller minus the 2 % fee (≥ 1 Bux, mirrors shared/market.ts marketFee), which is
-- destroyed. Re-checks ownership and funds under per-user locks taken in a fixed order (no deadlocks).
create or replace function public.market_settle(p_buyer uuid, p_seller uuid, p_item text, p_qty int, p_price int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_total int;
  v_fee int;
  v_ids bigint[];
  v_bux int;
  v_trade uuid := gen_random_uuid();
  v_b int;
  v_s int;
begin
  if p_buyer is null or p_seller is null or p_buyer = p_seller then raise exception 'bad parties'; end if;
  if p_qty not between 1 and 10 or p_price not between 1 and 100000 then raise exception 'bad order'; end if;
  if not exists (select 1 from public.items where id = p_item) then raise exception 'unknown item'; end if;
  v_total := p_price * p_qty;
  v_fee := greatest(1, round(v_total * 0.02)::int);
  perform pg_advisory_xact_lock(hashtext('bux:' || least(p_buyer, p_seller)::text));
  perform pg_advisory_xact_lock(hashtext('bux:' || greatest(p_buyer, p_seller)::text));
  select array_agg(id) into v_ids from (
    select id from public.inventory where user_id = p_seller and item_id = p_item order by acquired_at, id limit p_qty for update
  ) s;
  if coalesce(array_length(v_ids, 1), 0) < p_qty then raise exception 'seller does not own the item'; end if;
  select bux into v_bux from public.profiles where id = p_buyer for update;
  if v_bux is null or v_bux < v_total then raise exception 'buyer cannot cover the order'; end if;
  insert into public.market_trades(id, item_id, buyer, seller, qty, price, fee) values (v_trade, p_item, p_buyer, p_seller, p_qty, p_price, v_fee);
  v_b := public._credit(p_buyer, -v_total, 'market_buy:' || p_item, v_trade);
  v_s := public._credit(p_seller, v_total - v_fee, 'market_sell:' || p_item, v_trade);
  update public.inventory set user_id = p_buyer, via = 'market', acquired_at = now() where id = any(v_ids);
  return jsonb_build_object('trade', v_trade, 'buyer_bux', v_b, 'seller_bux', v_s, 'fee', v_fee);
end $$;
revoke all on function public.market_settle(uuid, uuid, text, int, int) from public, anon, authenticated;
grant execute on function public.market_settle(uuid, uuid, text, int, int) to service_role;

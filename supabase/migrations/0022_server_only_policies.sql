-- 0022: the three server-only tables get an explicit "no client access" policy.
-- RLS was already on with no policies (= deny for anon/authenticated); this states it, so the
-- Supabase security advisor stops flagging them. The game server's service-role key bypasses RLS.
do $$
declare t text;
begin
  foreach t in array array['positions', 'daily_seen', '_gt_migrations'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('drop policy if exists "server only" on public.%I', t);
      execute format('create policy "server only" on public.%I for all to anon, authenticated using (false) with check (false)', t);
    end if;
  end loop;
end $$;

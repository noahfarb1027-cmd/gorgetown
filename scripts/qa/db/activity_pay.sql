\set ON_ERROR_STOP 0
-- Minigame payouts (0018_activity_diminishing.sql): diminishing returns, never 0 for a counted run.
-- The Prelim: full = least(160, 40 + floor(0.12 * score)), 6 full-pay runs an hour. Expected payouts for 9 runs at
-- score 1000 (full 160): 160 ×6, then 80, 40, 20 (floor 16) — balance grows every time.
select 'formula', public._diminished_pay(160,0,6), public._diminished_pay(160,5,6), public._diminished_pay(160,6,6), public._diminished_pay(160,7,6), public._diminished_pay(160,9,6), public._diminished_pay(160,30,6), public._diminished_pay(30,5,2), public._diminished_pay(0,0,6);
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000a0d1','pay1@cornell.edu');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000a0d1',false), set_config('request.jwt.claims','{"email":"pay1@cornell.edu"}',false);
select 'profile', (public.create_profile('Pay','D',2029,'student')).bux;
do $$ declare i int; sid uuid; r record; begin
  for i in 1..9 loop
    select session_id into sid from public.start_activity('prelim');
    update public.activity_sessions set started_at = now() - interval '60 seconds' where id = sid; -- a 60 s run
    select * into r from public.finish_activity(sid, 1000, 59000);
    raise notice 'run % payout % balance % rejected %', i, r.payout, r.balance, coalesce(r.rejected, '-');
  end loop;
end $$;
select 'too fast (rejected, 0)', (select payout from public.finish_activity((select session_id from public.start_activity('prelim')), 1000, 1000));
select 'balance after 9 runs (100 + 6×160 + 80 + 40 + 20 = 1200)', bux from public.profiles where id = auth.uid();

\set ON_ERROR_STOP 1
-- Story Trivia round (0025_story_trivia.sql): pays 10 + 5/right once per rolling hour (hard cap), rejects too-fast
-- rounds and out-of-range scores, anon can't call it, and other activities keep 0018's diminishing tail.
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000a0e1','trivia1@cornell.edu');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000a0e1',false), set_config('request.jwt.claims','{"email":"trivia1@cornell.edu"}',false);
select 'profile', (public.create_profile('Triv','T',2029,'student')).bux;
set role authenticated;
do $$ declare sid uuid; r record; b0 int; begin
  select bux into b0 from public.profiles where id = auth.uid();
  -- too fast: rejected, no credit
  select session_id into sid from public.start_activity('story_trivia');
  select * into r from public.finish_activity(sid, 5, 5000);
  if r.payout <> 0 or r.rejected is distinct from 'implausible_time' or r.balance <> b0 then raise exception 'FAIL too fast: %', r; end if;
  -- score over the 5-question ceiling: rejected
  select session_id into sid from public.start_activity('story_trivia');
  reset role; update public.activity_sessions set started_at = now() - interval '30 seconds' where id = sid; set role authenticated;
  select * into r from public.finish_activity(sid, 6, 29000);
  if r.payout <> 0 or r.rejected is distinct from 'score_ceiling' then raise exception 'FAIL ceiling: %', r; end if;
  -- an honest round, 4 of 5 right: credits 10 + 5×4 = 30 once
  select session_id into sid from public.start_activity('story_trivia');
  reset role; update public.activity_sessions set started_at = now() - interval '30 seconds' where id = sid; set role authenticated;
  select * into r from public.finish_activity(sid, 4, 29000);
  if r.payout <> 30 or r.balance <> b0 + 30 or r.rejected is not null then raise exception 'FAIL first round: %', r; end if;
  -- a second honest round within the hour: hard cap, 0 (no diminishing tail), balance unchanged
  select session_id into sid from public.start_activity('story_trivia');
  reset role; update public.activity_sessions set started_at = now() - interval '30 seconds' where id = sid; set role authenticated;
  select * into r from public.finish_activity(sid, 5, 29000);
  if r.payout <> 0 or r.balance <> b0 + 30 then raise exception 'FAIL repeat paid: %', r; end if;
  -- the same session can't be finished twice
  begin perform public.finish_activity(sid, 5, 29000); raise exception 'FAIL double finish allowed';
  exception when others then if sqlerrm <> 'bad session' then raise; end if; end;
  -- once the paid round is over an hour old, the next one pays again
  reset role; update public.activity_sessions set finished_at = now() - interval '61 minutes' where user_id = auth.uid() and activity = 'story_trivia' and payout > 0; set role authenticated;
  select session_id into sid from public.start_activity('story_trivia');
  reset role; update public.activity_sessions set started_at = now() - interval '30 seconds' where id = sid; set role authenticated;
  select * into r from public.finish_activity(sid, 0, 29000);
  if r.payout <> 10 or r.balance <> b0 + 40 then raise exception 'FAIL next hour: %', r; end if;
  raise notice 'story_trivia: credits once (30), refuses too fast / over ceiling / repeat within the hour, pays again after an hour: ok';
end $$;
reset role;
-- other activities keep the 0018 diminishing tail (free_food: 4 full, then half)
do $$ declare i int; sid uuid; r record; pays text := ''; begin
  for i in 1..5 loop
    select session_id into sid from public.start_activity('free_food');
    update public.activity_sessions set started_at = now() - interval '10 seconds' where id = sid;
    select * into r from public.finish_activity(sid, 1, 9000);
    pays := pays || r.payout || ' ';
  end loop;
  if pays <> '40 40 40 40 20 ' then raise exception 'FAIL free_food tail changed: %', pays; end if;
  raise notice 'free_food unchanged: %', pays;
end $$;
-- signed-out visitors can't start or finish one
set role anon;
do $$ begin
  begin perform public.start_activity('story_trivia'); raise exception 'FAIL anon start allowed';
  exception when insufficient_privilege then null; end;
  begin perform public.finish_activity(gen_random_uuid(), 5, 29000); raise exception 'FAIL anon finish allowed';
  exception when insufficient_privilege then null; end;
  raise notice 'anon: permission denied on start_activity / finish_activity: ok';
end $$;
reset role;
select 'story_trivia checks passed';

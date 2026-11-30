\set ON_ERROR_STOP 0
-- Challenges payouts (0013_challenges.sql): service-role only, fixed amounts, ≤ 3 per pair and ≤ 10 per user per NY day.
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000c4a1','chd1@cornell.edu'), ('00000000-0000-0000-0000-00000000c4a2','che1@cornell.edu'), ('00000000-0000-0000-0000-00000000c4a3','chf1@cornell.edu'), ('00000000-0000-0000-0000-00000000c4a9','chnp9@cornell.edu');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000c4a1',false), set_config('request.jwt.claims','{"email":"chd1@cornell.edu"}',false);
select 'profileD', (public.create_profile('Dee','D',2029,'student')).bux;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000c4a2',false), set_config('request.jwt.claims','{"email":"che1@cornell.edu"}',false);
select 'profileE', (public.create_profile('Eve','E',2029,'student')).bux;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000c4a3',false), set_config('request.jwt.claims','{"email":"chf1@cornell.edu"}',false);
select 'profileF', (public.create_profile('Fay','F',2029,'student')).bux;
-- a normal user can't call it (expected: permission denied)
set role authenticated;
select 'award as user', public.challenge_award('00000000-0000-0000-0000-00000000c4a2','00000000-0000-0000-0000-00000000c4a1','tag',true);
reset role;
-- service role (superuser here)
select 'tag win D (100+15=115)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a2','tag',true);
select 'race lose D (+5=120)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a2','race',false);
select 'rps lose D (null: nothing to pay)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a2','rps',false) is null;
select 'self (null)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a1','tag',true) is null;
select 'unknown game (null)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a2','chess',true) is null;
select 'opponent without profile (null)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a9','tag',true) is null;
select 'rps win D, 3rd vs E (+5=125)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a2','rps',true);
select '4th vs E (null: pair cap)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a2','tag',true) is null;
select 'E paid vs D still ok (115)', public.challenge_award('00000000-0000-0000-0000-00000000c4a2','00000000-0000-0000-0000-00000000c4a1','tag',true);
select 'D vs F ok (140)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a3','tag',true);
insert into public.ledger(user_id, delta, reason) select '00000000-0000-0000-0000-00000000c4a1', 0, 'challenge:tag' from generate_series(1,6);
select 'D 11th today (null: daily cap)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a3','race',true) is null;
update public.ledger set created_at = now() - interval '2 days' where user_id = '00000000-0000-0000-0000-00000000c4a1' and reason like 'challenge:%';
select 'after the day rolls over (155)', public.challenge_award('00000000-0000-0000-0000-00000000c4a1','00000000-0000-0000-0000-00000000c4a2','tag',true);
select 'ledger ref = opponent', reason, ref from public.ledger where user_id='00000000-0000-0000-0000-00000000c4a1' and reason like 'challenge:%' order by id desc limit 1;

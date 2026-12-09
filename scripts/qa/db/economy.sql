\set ON_ERROR_STOP 0
-- 1. Cornell-only
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000b','bad@gmail.com');
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','abc12@cornell.edu'), ('00000000-0000-0000-0000-00000000000c','xyz34@cornell.edu');
select 'users', count(*) from auth.users;
-- 2. profiles as user A and C
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false), set_config('request.jwt.claims','{"email":"abc12@cornell.edu"}',false);
select 'profileA', (public.create_profile('Ada','L',2029,'student')).bux;
select 'profileA again', (public.create_profile('Ada','L',2029,'student')).bux;
select 'daily', public.claim_daily();
select 'daily twice', public.claim_daily();
select 'mission0 (dorm)', public.claim_mission_step('first_week',0);
select 'mission skip', public.claim_mission_step('first_week',3);
select 'collect', public.collect((select id from public.collectible_defs order by id limit 1));
select 'collect again', public.collect((select id from public.collectible_defs order by id limit 1));
-- 0024: the server-side claim (service role only): pays once, a repeat pays 0; authenticated can't call it
select 'collect_for', (select bux from public.profiles where id='00000000-0000-0000-0000-00000000000a') as before, public.collect_for('00000000-0000-0000-0000-00000000000a', 'id002');
select 'collect_for again (reward 0)', public.collect_for('00000000-0000-0000-0000-00000000000a', 'id002');
select 'collect_for unknown item', public.collect_for('00000000-0000-0000-0000-00000000000a', 'nope');
select 'collect_for credited once', count(*) = 1 from public.ledger where user_id='00000000-0000-0000-0000-00000000000a' and reason = 'collect:id002';
select 'collect_for: authenticated can execute', has_function_privilege('authenticated', 'public.collect_for(uuid, text)', 'execute'),
  'anon', has_function_privilege('anon', 'public.collect_for(uuid, text)', 'execute'), 'service_role', has_function_privilege('service_role', 'public.collect_for(uuid, text)', 'execute');
select 'buy goose charm', public.buy_item((select id from public.items where price <= 100 order by price limit 1));
select 'buy decor', public.buy_decor((select id from public.decor_items order by price limit 1));
select 'buy too expensive', public.buy_item((select id from public.items where enabled order by price desc limit 1));
select 'balance', bux from public.profiles where id='00000000-0000-0000-0000-00000000000a';
select 'start', public.start_activity('prelim');
select 'ledger rows', count(*) from public.ledger;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false), set_config('request.jwt.claims','{"email":"xyz34@cornell.edu"}',false);
select 'profileC', (public.create_profile('Cy','Z',2028,'student','')).bux;
-- 3. service-only RPCs must refuse a normal user
set role authenticated;
select 'snowball as user', public.snowball_award('00000000-0000-0000-0000-00000000000c');
select 'collect_for as user', public.collect_for('00000000-0000-0000-0000-00000000000c', 'id003');
select 'settle as user', public.market_settle('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c','x',1,10);

reset role;
select 'delete account', public.delete_my_account();
select 'C profile gone', count(*) from public.profiles where id='00000000-0000-0000-0000-00000000000c';

-- Story Mode economy checks (0009_story.sql). Run after all migrations (scripts/qa/db_test.sh or story_db.sh).
\set ON_ERROR_STOP 0
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000d1','story1@cornell.edu') on conflict do nothing;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false), set_config('request.jwt.claims','{"email":"story1@cornell.edu"}',false);
select 'profile', (public.create_profile('Sto','R',2030,'student')).bux;
select 'quests seeded', count(*), count(ord), max(ord) from public.story_quests;
select 'claim out of order (expect error)', public.claim_story_quest('y1f_floor');
select 'movein', public.claim_story_quest('y1f_movein');
select 'movein again (expect already claimed)', public.claim_story_quest('y1f_movein');
select 'gift decor granted', count(*) from public.owned_decor where user_id = auth.uid() and item_id in ('pennant_red','poster_lake','lamp_desk','plant_succulents');
select 'unpack without layout (expect not yet)', public.claim_story_quest('y1f_unpack');
insert into public.dorm_rooms(user_id, dorm_fac, template, layout) values (auth.uid(), '3009', 'gothic', '{"v":1,"t":"gothic","items":[{"d":"pennant_red","x":0,"y":1.6,"z":-3.6,"r":0,"s":"n"},{"d":"lamp_desk","x":0.5,"y":0,"z":-2,"r":0}]}');
select 'unpack with 2 items', public.claim_story_quest('y1f_unpack');
select 'floor', public.claim_story_quest('y1f_floor');
select 'convo', public.claim_story_quest('y1f_convo');
select 'id', public.claim_story_quest('y1f_id');
select 'swim without a session (expect not yet)', public.claim_story_quest('y1f_swim');
insert into public.activity_sessions(user_id, activity, seed, finished_at, score) values (auth.uid(), 'swim_test', 1, now() + interval '1 second', 700);
select 'swim with a session', public.claim_story_quest('y1f_swim');
select 'variant eng', public.claim_story_quest('y1f_prelim.eng');
insert into public.activity_sessions(user_id, activity, seed, finished_at, score) values (auth.uid(), 'prelim', 1, now() + interval '2 second', 800);
select 'variant eng after prelim', public.claim_story_quest('y1f_prelim.eng');
select 'other variant same slot (expect out of order)', public.claim_story_quest('y1f_prelim.arts');
select 'side quest from a later chapter (expect not yet)', public.claim_story_quest('y4s_s_gorge');
select 'side gorge (none goal)', public.claim_story_quest('y1f_s_gorge');
select 'side twice (expect already claimed)', public.claim_story_quest('y1f_s_gorge');
select 'graduate early (expect not yet)', public.graduate_story(4000);
select 'progress ord', ord from public.story_progress where user_id = auth.uid();
select 'ledger story rows', count(*), sum(delta) from public.ledger where user_id = auth.uid() and reason like 'story:%';
-- RLS: another user sees nothing of ours, cannot write progress
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
select 'other user sees claims', count(*) from public.story_claims;
update public.story_progress set ord = 54; select 'other user progress rows', count(*) from public.story_progress;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false);
insert into public.story_claims(user_id, quest_id) values (auth.uid(), 'y1f_chimes');
update public.story_progress set ord = 54 where user_id = auth.uid();
select 'own ord still', ord from public.story_progress where user_id = auth.uid();
reset role;
-- fast-forward (as postgres) to the last ord and graduate
update public.story_progress set ord = 54 where user_id = '00000000-0000-0000-0000-0000000000d1';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false);
select 'graduate', public.graduate_story(4100);
select 'graduate twice (expect already graduated)', public.graduate_story(4100);
select 'grad walk claim after graduating', public.claim_story_quest('grad_walk');
-- every college has its own variant per slot (ILR, Human Ecology, Dyson, …): a second student claims new-college variants
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000d2','story2@cornell.edu') on conflict do nothing;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false), set_config('request.jwt.claims','{"email":"story2@cornell.edu"}',false);
select 'profile 2', (public.create_profile('Sto','T',2030,'student')).bux;
select 'college variants seeded', count(*) from public.story_quests where id like '%.ilr' or id like '%.humec' or id like '%.dyson' or id like '%.aap' or id like '%.bowers' or id like '%.brooks';
insert into public.story_progress(user_id, ord, updated_at) values (auth.uid(), (select ord from public.story_quests where id = 'y1f_prelim.ilr'), now() - interval '1 minute');
insert into public.activity_sessions(user_id, activity, seed, finished_at, score) values (auth.uid(), 'prelim', 1, now(), 800);
select 'ILR first prelim', public.claim_story_quest('y1f_prelim.ilr');
select 'HumEc variant of a claimed slot (expect out of order)', public.claim_story_quest('y1f_prelim.humec');
update public.story_progress set ord = (select ord from public.story_quests where id = 'y4s_cap.dyson') where user_id = auth.uid();
select 'Dyson capstone pitch', public.claim_story_quest('y4s_cap.dyson');
-- 0010_story_v2.sql: room pact (per-personality gift), campus encounters (chapter 0: claimable any time, once), last walk
select 'v2 rows seeded', count(*) from public.story_quests where id like 'enc_%' or id like 'y1f_s_pact.%' or id = 'y4s_s_walk';
select 'encounter: lost goose', public.claim_story_quest('enc_goose');
select 'encounter again (expect already claimed)', public.claim_story_quest('enc_goose');
select 'room pact (night owl)', public.claim_story_quest('y1f_s_pact.owl');
select 'pact gift: lava lamp', count(*) from public.owned_decor where user_id = auth.uid() and item_id = 'lava_lamp';

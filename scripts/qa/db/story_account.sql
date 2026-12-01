\set ON_ERROR_STOP 0
-- Story Mode account (0015_story_account.sql): the creator once, store items only afterwards, the cloud story save,
-- Restart Story Mode. Expected errors: already made ×2, only store items ×1, own items ×2, not allowed (no profile) ×1,
-- too large ×1, permission denied (save insert) ×1.
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000057a1','sa1@cornell.edu'), ('00000000-0000-0000-0000-0000000057a9','sa9@cornell.edu');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000057a1',false), set_config('request.jwt.claims','{"email":"sa1@cornell.edu"}',false), set_config('request.jwt.claim.role','authenticated',false);
select 'profile', (public.create_profile('Sam','A',2029,'student')).bux;
set role authenticated;
select 'not made yet', look_locked from public.profiles where id = auth.uid();
select 'make', (public.set_story_look('{"hoodie":"#2f5d3a","skin":"#c68c5e","hair":2,"hat":0}')).look_locked;
select 'make again (refused: already made)', (public.set_story_look('{"hoodie":"#b31b1b","skin":"#c68c5e"}')).look_locked;
select 'change skin via wear (refused: only store items)', (public.wear_cosmetics('{"hoodie":"#2f5d3a","skin":"#4f301b","hair":2,"hat":0}')).look;
select 'wear an unowned hat (refused: own items)', (public.wear_cosmetics('{"hoodie":"#2f5d3a","skin":"#c68c5e","hair":2,"hat":0,"hatItem":"hat_muffs_red"}')).look;
select 'wear an unowned store hoodie (refused: own items)', (public.wear_cosmetics('{"hoodie":"#56713f","skin":"#c68c5e","hair":2,"hat":0}')).look;
reset role;
insert into public.inventory(user_id, item_id, via) values ('00000000-0000-0000-0000-0000000057a1','hat_muffs_red','grant'), ('00000000-0000-0000-0000-0000000057a1','hoodie_moss','grant');
set role authenticated;
select 'wear owned hat + hoodie', (public.wear_cosmetics('{"hoodie":"#56713f","skin":"#c68c5e","hair":2,"hat":0,"hatItem":"hat_muffs_red"}')).look ->> 'hatItem';
select 'take the hoodie off: back to the creator colour', (public.wear_cosmetics('{"hoodie":"#2f5d3a","skin":"#c68c5e","hair":2,"hat":0}')).look ->> 'hoodie';
select 'save v1', public.save_story('{"v":1,"ch":2,"mode":"story"}', 1000);
select 'older save ignored (stays 1000)', public.save_story('{"v":1,"ch":1,"mode":"story"}', 900);
select 'newer save wins', public.save_story('{"v":1,"ch":3,"mode":"story"}', 2000);
select 'read own save ch=3', save ->> 'ch' from public.story_saves where user_id = auth.uid();
select 'too large (refused)', public.save_story(jsonb_build_object('v',1,'pad',repeat('x',300000)), 3000);
select 'direct insert (refused: permission denied)'; insert into public.story_saves(user_id, save, saved_at) values (auth.uid(), '{"v":1}', 5000);
select 'restart', public.restart_story();
select 'after restart: look cleared, not locked, no save', look is null, not look_locked, not exists (select 1 from public.story_saves where user_id = auth.uid()) from public.profiles where id = auth.uid();
select 'make a new student', (public.set_story_look('{"hoodie":"#1f2a44","skin":"#f1c9a5"}')).look ->> 'hoodie';
select 'bux untouched (100)', bux from public.profiles where id = auth.uid();
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000057a9',false), set_config('request.jwt.claims','{"email":"sa9@cornell.edu"}',false);
set role authenticated;
select 'no profile (refused)', public.save_story('{"v":1}', 1);
select 'other user cannot read the save (0 rows)', count(*) from public.story_saves where user_id = '00000000-0000-0000-0000-0000000057a1';
reset role;
-- a student made before 0015 (look saved, look_locked false — nothing is backfilled): counts as made, can wear owned items
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000057a2','sa2@cornell.edu');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000057a2',false), set_config('request.jwt.claims','{"email":"sa2@cornell.edu"}',false);
select 'profile 2', (public.create_profile('Old','B',2028,'student')).bux;
update public.profiles set look = '{"hoodie":"#1f2a44","skin":"#e0ac69"}' where id = '00000000-0000-0000-0000-0000000057a2';
set role authenticated;
select 'pre-0015 look: make again (refused: already made)', (public.set_story_look('{"hoodie":"#b31b1b"}')).look_locked;
select 'pre-0015 look: wear with no store items (ok, hoodie kept)', (public.wear_cosmetics('{"hoodie":"#1f2a44","skin":"#e0ac69"}')).look ->> 'hoodie';
reset role;

-- Owner report (2026-12-02): minigame Bux still not saving. Cause: honest fast wins hit 'implausible_time'
-- (Stargazing finished in 21 s vs a 30 s floor). Halve the anti-cheat floors (Stargazing 8 s, min 5 s);
-- waterfall runs and free_food keep theirs. Payouts stay capped and diminishing (0018).
update public.activities set min_duration_ms = 20000 where key = 'chimes';
update public.activities set min_duration_ms = 15000 where key = 'dairy_scoop';
update public.activities set min_duration_ms = 7500 where key = 'dragon_build';
update public.activities set min_duration_ms = 7500 where key = 'field_goal';
update public.activities set min_duration_ms = 12500 where key = 'fish_toss';
update public.activities set min_duration_ms = 7500 where key = 'haunted_house';
update public.activities set min_duration_ms = 10000 where key = 'lynah_shootout';
update public.activities set min_duration_ms = 15000 where key = 'prelim';
update public.activities set min_duration_ms = 20000 where key = 'run_400';
update public.activities set min_duration_ms = 15000 where key = 'shelver';
update public.activities set min_duration_ms = 7500 where key = 'slope_sled';
update public.activities set min_duration_ms = 6000 where key = 'slope_sprint';
update public.activities set min_duration_ms = 8000 where key = 'stargazing';
update public.activities set min_duration_ms = 22500 where key = 'stir_fry';
update public.activities set min_duration_ms = 12500 where key = 'swim_test';
update public.activities set min_duration_ms = 7500 where key = 'tcat_catch';
update public.activities set min_duration_ms = 30000 where key = 'tour_guide';
update public.activities set min_duration_ms = 10000 where key = 'tourist_tip';

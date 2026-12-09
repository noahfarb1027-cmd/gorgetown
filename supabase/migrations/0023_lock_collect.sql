-- 0023: close the collectibles cheat. The game client never calls collect() (live: 0 rows in public.collected); the
-- only way it was used would be a hand-made call after teleporting next to an item listed in collectible_defs.
-- Nobody but the database owner / service role may run it now. If collectibles ever pay server Bux, re-grant it
-- together with a server-side "walked in, not teleported in" proximity rule (server/src/guard.ts).
revoke execute on function public.collect(text) from public, anon, authenticated;

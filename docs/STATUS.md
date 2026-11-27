# Gorge Town: Status

**Live:** https://gorgetown.vercel.app (Vercel, public). gorgetown.io is not connected yet; see NOAH_TODO.
**Updated:** 2026-11-27

## What's live right now
- Real Cornell campus, measured rather than guessed. 592 footprints come from Cornell Facilities GIS. Heights come from the NYS 2020 1 m LiDAR (9 tiles, 114 M points). Terrain is a 4 m heightmap from Cayuga Lake to East Hill. GIS overlay test: **median 0.039 m** error (the bar is < 1 m).
- Third-person avatar: walk, sprint, jump, slope-following. Building collision. Phone joystick and jump button.
- Real Ithaca sun position (suncalc) and live weather from Open-Meteo, shown in the HUD. Snow particles appear when it's snowing. Night has moonlight and lit windows.
- HUD shows your location (zone + nearest building), the online count, the Bux chip, emotes and preset phrases.
- Landing card in newspaper-masthead style, the unofficial disclaimer, and a privacy page.

## Built and verified locally, not live yet
- **Multiplayer:** Colyseus 0.18 server, 20 Hz patches, client interpolation, server speed check, preset-only chat. Verified with two headless browsers: each saw the other, "2 online". **Blocked on Fly.io access (NOAH_TODO #1).** Until then, the public site runs solo and says so.
- **Cornell-only OTP auth:** email → 6-digit code → profile (first name + last initial defaulting from the NetID, class year, role). The schema is in `supabase/migrations/0001_init.sql`: the cornell.edu trigger on auth.users, a private NetID table, server-authoritative Bux (ledger + SECURITY DEFINER functions), anti-cheat activity sessions, referrals, daily bonus, leaderboard view, reports and delete-account. **Blocked on the Supabase project and email provider (NOAH_TODO #2–3).** The public site runs a guest preview until then.

## Next (build order)
1. As soon as keys arrive: deploy the server to Fly, connect Supabase and Resend, and test OTP delivery to a real cornell.edu inbox.
2. Activity framework plus the ★ launch set, avatar creator, wallet UI, share cards and referral links.
3. Phone, map, missions, random events, collectibles, vehicles.

## Known gaps
- 7 buildings postdate the 2020 LiDAR (Ganedago, Ginsburg, McClintock, the Computing & Information Science Building, Atkinson, Meinig Fieldhouse and others) and render at the 2 m floor. They need manual heights.
- Facades are procedural placeholders, and the window grid currently looks too dense and uniform. Hero landmarks are not hand-modeled yet.
- The JS bundle is 342 KB gzipped, and the campus data is 3.4 MB uncompressed. First-frame time has not been measured on a real phone yet.

## Growth (from DB / PostHog once live)
| Metric | Value |
|---|---|
| Verified accounts | 0 / 500 (auth not live) |
| Landing → verified | n/a |
| D1 / D7 retention | n/a |
| k-factor | n/a |

# Gorge Town
An open-world browser game set on a measured, real Cornell campus. Unofficial student project.

- `client/`: Vite + TypeScript + three.js game client (deployed to Vercel)
- `server/`: Colyseus 0.18 realtime server (Fly.io)
- `shared/`: constants and types shared by both (game name, currency, wire formats)
- `supabase/migrations/`: Postgres schema: Cornell-only auth, Bux economy, anti-cheat activity sessions
- `scripts/build_campus.py`: footprints (Cornell GIS) + 2020 NYS LiDAR → `client/public/campus/*`; `scripts/accuracy_check.py` gates on < 1 m median error
- `docs/`: PLAN.md (the plan), STATUS.md (what's live), NOAH_TODO.md (producer tasks)

## Dev
```bash
npm install
npm run dev:server   # ws://localhost:2567
npm run dev:client   # http://localhost:5173  (?hour=15 forces daytime)
```

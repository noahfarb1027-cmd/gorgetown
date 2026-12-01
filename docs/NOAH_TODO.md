# Noah's TODO (things only you can do)
The highest-impact items come first. I keep building while these are open.

## 0. GitHub repo — DONE (github.com/noahfarb1027-cmd/gorgetown, private; pushed to main)
All the code exists only inside this cloud container. If the container is reclaimed, it's gone.
1. Create an empty private repo on GitHub (e.g. `gorgetown`), no README.
2. Tell me its name in chat. I'll attach it to this session and push the full history (≈40 commits).

## 1. Fly.io — DONE (gorgetown-game-server.fly.dev, auto-deploys from GitHub on server changes)
Deploys automatically from GitHub (`.github/workflows/fly-server.yml`); you only add one secret.
1. Sign up at https://fly.io and add a card (Billing).
2. Create an **org** token: Dashboard → your org (Personal) → Tokens → Create token (type: Org / "Org deploy"), name it `github`. Copy it (it starts with `FlyV1 `).
3. GitHub → github.com/noahfarb1027-cmd/gorgetown → Settings → Secrets and variables → Actions → New repository secret: name `FLY_API_TOKEN`, value = the whole token.
4. Tell me "fly done". I'll run the workflow, check the server at https://gorgetown-game-server.fly.dev, then point the game at it (`VITE_GAME_SERVER_URL=wss://gorgetown-game-server.fly.dev`) and redeploy.

## 2. Supabase project — DONE (njnwdjligpigmzkamfgz; migrations 0001–0010 + seed applied, auth emails send a 6-digit code)
1. Go to supabase.com → New project. Name it `gorgetown`, region us-east-1, and save the DB password somewhere safe.
2. Tell me when it exists. I'll need the project URL, the anon key and the service-role key. The service-role key goes through the secure credential form only.
3. In Authentication → Email Templates → "Magic Link", replace the body with:
   `Your Gorge Town code is {{ .Token }}. It expires in 10 minutes.`
   This makes it send a **6-digit code** instead of a link, which matters because Cornell's mail filter pre-clicks links.
4. I'll apply `supabase/migrations/0001`–`0008` in order (economy, world, snowball, trivia, Dragon Day, cosmetics + market, dorm rooms, missions).

## 3. Email sending: Resend (~15 min, free for 3k emails/month) — interim: Gmail SMTP (gorgetownhelp@gmail.com) is live, 100 codes/hour; do this before a big launch push
1. Buy **gorgetown.io** (Namecheap/Porkbun, ~$30–40/year for .io). You need it anyway.
2. In Resend → Domains, add `mail.gorgetown.io` and copy the SPF/DKIM records into your DNS. Add a DMARC TXT record: `_dmarc.gorgetown.io` → `v=DMARC1; p=none; rua=mailto:you@yourmail`.
3. In Supabase → Authentication → SMTP settings, enter host `smtp.resend.com`, port 465, user `resend`, the password from your Resend API key, and sender `codes@mail.gorgetown.io`.
4. **Test:** sign in at the site with your own @cornell.edu address. Time how long the code takes, and check Quarantine at https://security.microsoft.com/quarantine if it doesn't arrive.

## 4. Point gorgetown.io at Vercel
In Vercel → project `gorgetown` → Domains, add `gorgetown.io` and set the DNS records it shows. Or tell me once you own it and I'll do the Vercel side.

## 5. Vercel account security
Vercel flagged that your account has no 2FA. Enable it at https://vercel.com/account/settings/authentication

## 6. PostHog — DONE (project 779350, key in client/.env.production, proxied via /ingest)
Create a project at posthog.com (US cloud). Its public project key (`phc_…`) is fine to paste in chat because it ships to browsers anyway.

## 7. Google Map Tiles API (for the intro fly-in; not urgent)
In Google Cloud, enable the "Map Tiles API" and create a key restricted to HTTP referrers `gorgetown.io/*` and `gorgetown.vercel.app/*`. That one is also browser-public.

## 8. Campus captures for photoreal landmarks
**Technique:** a slow 360° orbit, 60–90 s of 4K video per spot. Overcast light is best. Keep the phone at chest height, then do a second loop higher up. **No passersby's faces**: wait for gaps or pick quiet times (early morning). Turn these into splats with Polycam, Luma, Postshot or World Labs Marble, export `.spz` or `.ply`, and drop the files in a shared folder.
- [ ] McGraw Tower base
- [ ] Uris Library exterior + A.D. White reading room (**ask library staff first**)
- [ ] Arts Quad: Cornell & White statues
- [ ] Ho Plaza
- [ ] Helen Newman pool deck (**ask Rec Services first**)
- [ ] Morrison Dining servery (**ask Cornell Dining first**)
- [ ] Libe Slope at sunset (from the top, looking west)
- [ ] Lynah Rink (**ask Athletics**)
- [ ] Suspension bridge
- [ ] Collegetown Bagels storefront

## 9. First test: phone + friends
Open https://gorgetown.vercel.app on your phone. Tell me: does it load in under 6 s on Cornell wifi, how does the joystick feel, and is the frame rate smooth? Then get 2–3 friends on at the same time once multiplayer is up.

## 10. Distribution prep (start lining up now, push once auth is live)
- Pick 3–5 captains, each able to bring in about 10 players.
- Ten large org GroupMes (who's the contact for each?), RAs for hall chats, a Cornell Daily Sun tip, Slope Media.
- Plan a launch-night "first 100 players" event, plus your reel.

## 11. Quick phone photos (fills gaps in Cornell's own photo set)
One clear daytime photo of each, from the main approach, whole building in frame. Drop them in the shared folder.
- [ ] Dairy Bar / Stocking Hall entrance (students will notice if it's wrong)
- [ ] Chi Psi (University Ave)
- [ ] Milstein Hall (the cantilever over University Ave)
- [ ] Clark Hall
- [ ] Lincoln Hall, Arts Quad side
- [ ] Johnson Museum, from the Arts Quad side
- [ ] Hasbrouck apartments (any one)

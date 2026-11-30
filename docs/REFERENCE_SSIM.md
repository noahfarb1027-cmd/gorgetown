# Reference study: Stanford Simulator → original Gorge Town features

*Research date: 2026-11-30. Source: the public site https://stanfordsimulator.com (build `c4fe8831bd`). This study reads the
shipped bundles and plays the game to understand how features work. We take ideas and behaviour only; we copy none of its
code, art, data, map, text or level layout. Every spec below is our own design, with our own numbers, tuned for Cornell and
built on the Gorge Town code we already have.*

**Where the evidence is (kept out of the repo):**
- Downloaded bundles (untrusted, read only, never run outside the browser): `/var/tmp/ssim/dl/` (`index.html`, `assets/*.js|css`)
- Their screenshots: `/var/tmp/ssim/shots/*.png` (800×450 in-game, 1280×720 title)
- Our comparison screenshots: `docs/screens/ref-ours-*.png`
- Capture limits: headless SwiftShader at ~0.3–1 fps, and their page needs ~5–6 GB of renderer memory in game, so the shared
  container killed it several times (OOM). We have shots of the title, customize, HUD, walk/run, views, bike, map and settings.
  We have **no** shots of the fun-mode moves (glide, web swing). Those are described from the code.

---

## 0. Summary: what makes their game feel good, and where we stand

| Feature | Theirs (one line) | Ours today | Gap | Priority |
|---|---|---|---|---|
| (a) Character | Adult proportions (~7.3 heads), 17 bones with hands and feet, keyframed idle/walk/jog/run clips blended by speed with stride matching, two-bone IK, about 12 movement states | Chibi proportions (~4.7 heads), 11 bones, no hands or feet, sine-wave gait, 1 jump pose, sit and 3 emotes | **Large** | P0 |
| (b) Bike | Every player has a bike. **B** calls it, **E** mounts/dismounts, Shift stands to pedal. Lean comes from speed × turn rate, Ackermann steering, pedals turn with the wheels, IK puts feet on pedals and hands on grips, hop on Space | A kick scooter (B) at 20 m/s with fixed lean; no bike | **Large** | P0 |
| (c) Map | Circular minimap (rotating or north-up, Y), area banner, big vector map with zoom 1–8×, click to drop a marker, **Teleport** | Big editorial map with search, tabs, pins and "go to place". **No minimap**, no free marker/waypoint | Medium | P1 |
| (d) Views | **F** cycles 4 lens presets (Explore / Cinematic / Poster / Ultrawide), **V** first person, **Q** swaps shoulder, speed FOV kick with a "camera motion" slider | One follow camera (drag to orbit, wheel 3–40 m), FOV widens with speed, smart indoor shoulder cam | Medium | P1 |
| (e) Challenge another player | Look at a player, press **T**: invite card with 20 s timer, Accept/Not now, 3-minute tag (least time "it" wins), off-screen arrows, results board, fun or regular rules | Zone snowball fight and nightly trivia (both server-run), **no 1-to-1 invites** | **Large** | P0 |
| (f) Fun mode | A settings tab with a master switch and 6 per-move switches (web swing, wall run, double jump, glider, ledge grab, charge jump). Leaderboards and tag games record which rules were used | Nothing like it | Large (scope) | P2 |
| Other | Live title flyover with landmark captions and online count; settings/pause panel with key rebinding; fountain-hop speedrun with leaderboard; nearby chat bubbles plus campus chat; notes pinned to places | Landing card, one-time intro fly-in, help sheet (no rebinding), many single-player activities, preset phrases only | Mixed | P2 |

**Biggest wins in order:** (1) human proportions plus clip-based locomotion with foot IK. (2) A bike with real lean,
pedalling and IK. (3) Player-to-player challenges. (4) Camera presets with first person. (5) Minimap and waypoints. (6) An
optional "Gorge mode" move set.

---

## (a) The character

### How theirs works
- **Mesh.** Procedural, flat-shaded low poly, built from primitives (cylinders, spheres, boxes) and merged into one
  `SkinnedMesh` with one material. Colour comes from a per-vertex attribute, and a soft gradient runs from head to toe.
  Skinning is rigid: each part follows exactly one bone, so the mesh has no stretchy joints. A canvas decal puts a letter on
  the chest. The body shader discards fragments within 0.3 m of the camera, so a camera pushed into the body never fills the lens.
- **Proportions (metres).** Hips 0.95, chest about 1.20, neck 1.44, head centre 1.625 (head about 0.20 wide and 0.24 tall,
  hair to about 1.72). Thigh 0.41, shin 0.41. Upper arm 0.28, forearm 0.25. Shoulder pivots ±0.19. That is about
  **7.3 heads tall** with legs at about 53 % of height, close to a real adult. See `/var/tmp/ssim/shots/13-customize-female.png`
  and `21-walk.png`.
- **Skeleton (17 bones).** root, hips, torso, chest, neck, head, then for each side upper arm, forearm, **hand**, thigh,
  shin, **foot**. Extra bones handle swap-able parts: hood up, hood down, ponytail and a folded glider (shown by scaling the bone from 0 to 1).
- **Look.** A 14-character string: sex (m/f), top (hoodie or tee), hair hex, clothing hex. Skin tone comes from the player
  id. The female build narrows the shoulders and waist and adds hips through per-height radius curves; males and females get
  different hair caps and tufts, and females get a ponytail on its own bone. The face has eyes, brows, nose, mouth and ears.
  The customize screen offers name, body, top, 10 hair swatches, 12 clothing swatches, Reset and Done. Drag turns the
  model and the wheel zooms 2.2–5.5 m (`12-customize-day.png`, `13-customize-female.png`).
- **Animation system.**
  - **Keyframed clips stored as data:** idle (12 keys, 3.5 s loop), walk (40 keys, 1.0 s cycle, 1.71 m stride),
    jog (20 keys, 0.667 s, 1.86 m), run (20 keys, 0.667 s, 3.31 m), plus three one-shots. Keys are Euler degrees per bone,
    turned into quaternion tracks when the game loads.
  - **Speed blending:** idle→walk over 0–2 m/s, walk→jog/run from 2 to 2.6 m/s, and jog↔run by required stride length.
    A speed→cadence table sets stride = speed / cadence, so feet do not slide. Phase advance is **time-warped**:
    stance and swing run at different rates, so foot contact lines up with the ground.
  - **Backwards walking** plays the cycle in reverse when velocity points away from the facing direction.
  - **Arms relax** while running (arm swing blended toward the walk clip), and a sprint adds an arm and knee pose.
  - **States:** ground, air (pose follows vertical speed, with flailing as you fall; at high speed it picks 1 of 3 random
    air poses), land (crouch scaled by impact; a hard landing gets a one-knee pose), charge crouch, roll, flips (front, side,
    spin), hang and climb (two-bone IK puts the hands on the ledge), wall run (lean toward the wall), swing and zip (IK puts
    hands on the rope), glide (hands on the bar), swim, plus the bike states.
  - **Transitions:** pose-to-pose slerp at 11 to 30 per second (faster for flips, rolls and launches; slower in the first
    0.25 s of a new state). Body lean comes from acceleration and turning. Hips drop on landing.
  - **IK:** an analytic two-bone solver (law of cosines with a pole vector) for arms (grips, ledges, ropes) and legs (pedals).
- **Remote players** use the same rig. They are sent a movement-mode number plus vertical speed and run the same pose code
  locally.

### What we have
- `client/src/avatar_rig.ts` and `client/src/avatar.ts`: one skinned mesh, 11 bones (body, spine, head, upper arm and
  forearm, thigh and shin). **No hand or foot bones**: hands are fixed to the forearm and shoes to the shin. Avatar.SCALE is 0.76.
- **Proportions:** head radius 0.25 × 0.76 gives a head about 0.38 m tall on a 1.78 m body, **about 4.7 heads**. Hip to sole
  is 0.75 m (42 % of height). This reads as chibi or mascot, not human (`docs/screens/avatar-lineup.png`, `ref-ours-15-zoomed-in.png`).
- **Animation:** a procedural sine gait (`Avatar.tick`). Cadence is set from speed and swing amplitude, and there is idle
  breathing and head sway. There is one fixed jump pose (anim 3), the scooter pose (4), three sit poses (5–7) and emotes
  that set bone angles directly (wave, cheer, dance). No IK, no landing, no turning in place, no walking backwards, no clips,
  and no transition blending other than sitting.
- **Wardrobe:** richer than theirs. We have 4 tops plus a puffer, 8 hair styles, 8 hair colours, hats, scarf, backpack,
  glasses, jersey number, shorts or pants (automatic for the weather), and shoes (`ui/creator.ts`).
- **Speeds:** the default gait is a 7 m/s jog and the boost is 14.5 m/s (`player.ts SPEED`). They walk at 2.4 m/s and
  sprint at 7.5 m/s. Our default pace is a run, which is a big reason the character feels less human.
- **Network:** `MoveMsg.a` carries only 3 bits of animation (0–7) (`server/src/CampusRoom.ts`, `p.a = (m.a|0) & 7`).

### Gap
Proportions, hand and foot bones, data-driven clips with stride matching, IK foot planting, landing and turning reactions,
a walk/run distinction, and enough animation state on the wire.

### Spec: "Avatar v3" (original)
**Files:** `client/src/avatar_rig.ts` (proportions and new bones), `client/src/avatar.ts` (pose pipeline), new
`client/src/anim/clips.ts` (our own authored keyframe data), new `client/src/anim/ik.ts` (two-bone solver),
`client/src/anim/locomotion.ts` (blend tree), `client/src/player.ts` (speeds, state flags), `client/src/net.ts` and
`shared/config.ts` (`MoveMsg`), `server/src/schema.ts` and `CampusRoom.ts` (wider anim field),
`client/src/world/life/geo.ts|shaders.ts` (pedestrians follow the new proportions; their shader poses gain hand and foot groups).

1. **Proportions (our numbers).** Target 1.70–1.82 m, about **7.0 heads** (keep a little stylisation: slightly larger
   head and hands than life). Hips at 0.52 × height. Shoulder width 0.24 × height for the broad build and 0.21 × height
   for the narrow build. Keep our softBox and taper style and our wardrobe tags. Add a **build** field (`look.build`: 0
   narrow, 1 broad; optional `look.h` for height −4..+4 cm). Keep the Look JSON under 400 characters.
2. **Bones: 11 → 16.** Add `handL/R`, `footL/R` and `neck` (head nods separately from the neck). Pedestrians keep their
   11 shader groups plus 4 cheap ones (hands and feet tilt only).
3. **Clips (authored by us).** Idle (3 variants: weight shift, look around, check phone), walk (1.0–1.9 m/s),
   jog (2.5–4.5), run (5–8), start/stop lean, turn-in-place (±90° step and ±180° pivot), land-soft, land-hard, jump
   take-off, fall loop, plus sit and emote clips that replace today's hard-coded angles. Author them in a small dev page
   (`client/dev/anim.html`) as Euler keys per bone, stored as compact JSON. Turn them into quaternion tracks when loading.
   **Do not port their numbers.** Use published human gait data: walking cadence about 1.8–2.0 steps/s at 1.4 m/s, running
   about 2.6–3.0 steps/s.
4. **Blend tree.** A 1-D blend over measured ground speed (idle, walk, jog, run). Sync phase by normalised cycle time. Take
   stride from a cadence(speed) curve so planted feet move at ground speed (target foot slide under 3 cm per stance). Play
   the cycle backwards for a backpedal. Use additive layers for lean (acceleration and turn rate), breathing, look-at and emotes.
5. **IK.** A two-bone leg solver with a ground probe (`world.floorAt`) at each foot: feet stay on steps and slopes, and
   the pelvis drops by the lower foot's offset. Arm IK for holding things: bike grips, the scooter bar, phone, snowball.
   Look-at: the head and neck turn toward the camera's look direction (up to ±70° yaw), or toward a player who is talking
   or challenging you.
6. **Reactions.** A landing crouch scaled by impact speed (≥ 9 m/s plays the hard landing). Turn-in-place when the target
   yaw differs from body yaw by more than 50° at low speed. The upper body follows the camera before the feet do.
7. **Secondary motion.** Springs (critically damped, 1 degree of freedom each) on the hood, backpack, ponytail or long hair,
   and scarf ends. Eyes blink every 2–6 s. The mouth opens while a chat bubble is up.
8. **Speeds.** Walk 1.6 m/s by default (W). Run 5.5 m/s with Shift held. Double-tap Shift for a sprint at 8 m/s with a
   stamina bar that refills. Long distances use the bike, the scooter or TCAT. Indoors: walk 1.3, run 3.5. `NET.maxSpeed`
   does not change.
9. **Network.** Replace the 3-bit `a` with a `u8 state` (ground, air, land, sit kinds, scooter, bike-ride, bike-mount,
   glide…) plus a `vy` i8 (×0.25 m/s). Remotes run the same pose code locally, as theirs do.

**Acceptance tests**
- `scripts/qa/avatar_motion.cjs`: bots walk, run and sprint on flat ground, up Libe Slope and over the steps. It reports
  foot slide per stance (≤ 3 cm on flat ground, ≤ 6 cm on slopes), foot penetration or float on steps (≤ 4 cm), and
  head-height to body-height ratio (6.6–7.4).
- Screenshots `docs/screens/avatar-v3-lineup.png` (the same crowd as `avatar-lineup.png`), `avatar-v3-walk-strip.png`
  (6 frames of one cycle) and `avatar-v3-land.png`.
- Performance: still one skinned mesh and one draw call per avatar (plus the jersey). With 60 remote avatars, updates stay
  under 1.5 ms per frame on the reference laptop (`scripts/qa/budget.mjs`).
- Older saved looks still load and keep their hair, top and colours (round-trip test on 20 stored looks).

---

## (b) Bike riding

### How theirs works
- **Getting one.** Every player has their own bike, parked beside them at spawn on its kickstand
  (`/var/tmp/ssim/shots/61-settings-controls.png`). The hint shows "**E** ride" within 2 m and "**B** call your bike" beyond 25 m.
  **B** ("whistle") moves the bike to a clear, level spot beside you (it tries several offsets and rejects places where the
  two wheels' ground heights differ by more than 0.45 m). The bike pops in with a small scale bounce.
- **Mount and dismount.** **E** mounts: 0.45 s to step to the bike, then a leg swings over (≈0.55 s) and the kickstand
  folds. **E** at speed brakes first and dismounts below 1.2 m/s. The hint says "**E** get off" when nearly stopped
  (`42-on-bike.png`).
- **Ride model** (values read from the code, for feel reference):
  - Cruise top speed 9.5 m/s, accel 2.8 m/s² tapering near top speed. Shift stands on the pedals: 13 m/s, 3.8 m/s².
  - Brake 6.5 m/s². Slow reverse up to 1.3 m/s. Rolling drag 0.12 + 0.004·v². Slope term g·sin(pitch)·0.55.
  - Yaw rate is 2.4·steer / (1 + 0.28·v), and turning fades in below 1.2 m/s.
  - **Lean** = −v·yawRate/g × 1.15, clamped to ±25°, plus a sway in time with the crank when standing.
  - **Steer angle** from yaw rate, wheelbase and speed (Ackermann).
  - The front and rear wheels follow the terrain separately to set pitch, and a 36-point wheel-rim test keeps the tyres
    above the ground. **Space** hops (4.3 m/s up, gravity 22). Riding into a wall at more than 2.5 m/s bounces you back.
- **Visuals.** A cruiser with a basket, fenders, a chainring, spokes and a kickstand, built from primitives with its own
  small skeleton (frame, fork, both wheels, crank, two pedals, kickstand). Wheels turn at v/r with r = 0.335 m. The crank
  turns at wheel speed ÷ 2.8. When coasting, the pedals settle level.
- **Rider pose.** Two-bone IK puts the feet on the moving pedals and the hands on the steering grips. The torso leans over
  the bars, standing adds a lift and forward shift, and steering twists the chest and head
  (`43-riding.png`, `44-riding-lean.png`, `45-riding-sprint.png`).
- **Camera.** Eye height drops 0.2 m while riding. FOV widens with bike speed. In first person, FOV rises with speed.

### What we have
- A **kick scooter**: **B** or a touch button, 20 m/s, hands on the bar, a kick when slow, dust when skidding. It is part of
  `Avatar.setScooter` and `scootPose`. There is no lean physics, no IK, no mount transition, no parking, and it disappears when you step off.
- `world/props.ts` has real **bike-rack** positions (`bikeRacks`). `PLAN.md` already lists bikes as a vehicle.

### Gap
No bike, no vehicle physics beyond a speed number, no IK, no parked vehicle in the world, and remote players can't see a vehicle state other than the scooter.

### Spec: "Big Red Bikes" (original)
**Files:** new `client/src/vehicles/bike.ts` (model and physics), new `client/src/vehicles/bike_mesh.ts` (our own design:
a road or hybrid bike in Cornell red with a rear rack, or a bike-share bike with a numbered plate), `client/src/player.ts`
(vehicle state machine, replacing the scooter flag with `vehicle: "none"|"scooter"|"bike"`), `client/src/avatar.ts` (rider
pose through the IK from (a)), `client/src/world/props.ts` (racks become docks), `client/src/net.ts`, `shared/config.ts`,
`server/src/CampusRoom.ts` (vehicle state and bike pose), `client/src/ui/hud.ts` (prompts), `activities/` (bike race hook).

1. **Getting a bike: two Cornell-flavoured ways.**
   - **Bike-share docks** at the real rack positions: press **E** at a dock to take a bike, ride it, and drop it at any
     dock. Each dock shows a small "bikes available" count on the minimap and in-world.
   - **Your own bike** (shop item, or a starter bike earned in the tutorial). It stays parked where you left it, with a
     lock icon on the map. Holding **B** for 0.6 s plays a "bring it here" fade and ring, with no whistle copy. Indoors you can't ride.
2. **Controls.** **E** to get on or off (on only within 2 m). W to pedal. S to brake, then reverse slowly. A and D to
   steer. Shift to stand on the pedals. Space for a small bunny hop. **H** rings the bell (others hear it within 30 m).
   On touch, the joystick steers and buttons give bell and hop.
3. **Physics (our tuning, Ithaca hills).** Seated top speed 8.5 m/s, standing 11.5 m/s. Gravity along the slope
   (Libe Slope and Buffalo St are a real climb and a fun descent). Downhill top speed 15 m/s, with drag 0.1 + 0.0045·v².
   Lean from v·ω/g, clamped to ±28°. Counter-steer: a short opposite lean, 80 ms, when a turn starts. Front-brake dive.
   Rear-wheel skid when braking hard above 7 m/s. The rider dismounts on collisions above 6 m/s (stumble animation, no ragdoll).
   Collide with the swept capsule we already have, using two contact points at the wheels.
4. **Animation.** Cadence follows wheel speed through gear ratios (3 gears, shifted automatically by speed and slope, with
   a click sound). IK puts the feet on the pedals and the hands on the grips. The hips sway with the pedal stroke. The head
   turns toward the steering direction. Mount and dismount are authored clips; the leg swings over the rear rack.
5. **Camera.** In the Follow view while riding, the distance grows by 1.2 m and the camera height by 0.3 m. FOV widens up
   to +8° at top speed (scaled by the Camera motion setting). The camera rolls with lean at ≤ 15 % of the bike's lean
   (off when reduced motion is on).
6. **Network.** state = bike-ride or bike-mount, plus lean (i8) and crank phase (u8), so remote riders pedal and lean
   correctly. The server speed check stays at `NET.maxSpeed` (26), since the downhill cap of 15 m/s fits.
7. **Hooks.** The bike race activity (`PLAN.md` #38, Triphammer→Collegetown) reuses the physics. A "Ride to class" story beat.

**Acceptance tests**
- Pure function tests (`client/src/vehicles/bike.test.ts`, run under vitest or node): steady turn of radius 10 m at
  7 m/s gives lean within 10 % of atan(v²/(g·r)) ≈ 26.5°. Stopping distance from 8.5 m/s is at most 7 m. Flat-ground
  top speed is 8.5 ± 0.2 m/s seated. Coasting down Libe Slope's measured grade reaches at least 12 m/s.
- `scripts/qa/bike.cjs`: take a bike at the Uris Library dock, ride 300 m along Tower Road, return it. Screenshots
  `docs/screens/bike-ride.png`, `bike-lean.png` and `bike-mount.png`. IK foot-to-pedal distance at most 2 cm in 95 % of
  frames. No wheel below the terrain by more than 3 cm.
- `scripts/qa/two_players.mjs` extended: player B sees player A mount, ride and lean (screenshot from B's view).

---

## (c) The campus map

### How theirs works
- **Minimap:** circular, top-left, about 106 px at 800 px wide. It rotates with the camera by default; **Y** (or a
  setting) toggles north-up. It shows a red player arrow, an N tick on the rim, other players and the fountain-hop markers,
  with a soft vignette at the edge. Under it is the **area banner**: area name plus a subtitle, e.g. "THE OVAL / Central
  Campus" (`21-walk.png`). Their area table gives each place a short caption ("Student union", "Cactus garden, 1880s"…).
- **Big map (M):** a glass dialog with a canvas drawn from vector data (buildings, roads, paths, grass, water) in a warm
  paper palette. Mouse wheel and pinch zoom 1–8×, drag to pan. It has **no labels and no search**. Tap anywhere to drop a
  marker. The footer names the area under the marker ("Central Campus"), with **Teleport** and Close. Teleport moves you
  (and your bike if you are riding) at once and is disabled during a fountain-hop run ("No teleporting during a fountain
  hop"). See `/var/tmp/ssim/shots/51-bigmap-marker.png` and `52-bigmap-zoom.png`.

### What we have
- `client/src/ui/mapview.ts` and `ui/panels.ts`: a north-up map sheet over an aerial image (or a grid when there is none)
  with place **pins** that thin out as you zoom, **search**, tabs (Places, Dining, Residence, Athletics), zone chips,
  centre-on-me, zoom buttons, wheel and pinch, other players, and "go" travel to a place (gated by the story's
  `travelLocked`). The map and search shortcuts are **M** and **/**. This is ahead of theirs for finding places
  (`docs/screens/ref-ours-20-map.png`, `ref-ours-21-map-search.png`).
- Place titles at the top-left: crumbs and title, e.g. "CENTRAL CAMPUS / Arts Quad".
- **No minimap.** No free waypoint or marker. No way to set a destination without travelling there.
- **Bug seen during the tour:** at 800×450, opening the map sheet squeezes the top-left place title into a one-letter
  vertical column ("C E N T R A L…", `ref-ours-20-map.png`). Fix with `min-width` or by hiding `.gt-where` while the sheet
  covers more than 45 % of the width.

### Gap
A minimap, waypoints with in-world guidance, and an "anywhere" marker. Fast travel already exists but only to named places.

### Spec: minimap and waypoints (original)
**Files:** new `client/src/ui/minimap.ts`, `client/src/ui/mapview.ts` (marker mode), `client/src/ui/hud.ts` (slot, key),
`client/src/main.ts` (waypoint state, beam), `client/src/activities/markers.ts` (reuse the beam style), `client/src/ui/onboarding.ts` (teach it), CSS.

1. **Minimap.** A rounded square, not a circle, so it reads as ours. It sits under the place title (top-left). Size 132 px
   on desktop, 96 px on phones. It draws the same aerial and vector imagery as the big map, cropped to a 220 m view that
   widens to 400 m while riding. Default is **north-up**; heading-up is a setting (Cornell's maps are north-up, so that
   is our default). It shows: you (a red chevron), friends (named dots), other players (small dots), the active objective
   (gold diamond), activity markers, bike docks with counts, and the waypoint. Objectives off the edge get a clamped arrow
   on the rim. Click it to open the big map. Shortcut **N** toggles it. Refresh at 10 Hz by drawing the cached map image
   with a canvas transform.
2. **Waypoints.** On the big map, **right-click** (or long-press on touch) drops a pin. The footer shows the nearest place
   name and distance with buttons **Set waypoint** / **Travel here** (Travel only when not story-locked and the target is
   outdoors and reachable) / **Clear**. A waypoint shows as a soft light column in the world, plus an edge arrow and
   distance on the HUD. It clears within 8 m. Search results also get a "Set waypoint" action. This is our original twist:
   navigation first, teleport second, because walking and biking the real campus is the point.
3. **Area captions.** Reuse our place data and FACTCHECK'd facts, e.g. "Libe Slope · Sledding since forever" style
   micro-captions. Show them under the place title for 4 s when you enter a zone. Copy is ours, from `docs/FACTCHECK.md`.
4. **Fix** the squeezed-title bug above.

**Acceptance tests**
- `scripts/qa/minimap.cjs`: walk 50 m north. The minimap chevron moves by (50 m × scale) px within 2 px, north-up stays
  fixed, and heading-up rotates with the camera yaw. Screenshots `docs/screens/minimap-desktop.png` and `minimap-phone.png`.
- Waypoint: drop at Sage Chapel, walk there, and it clears at 8 m. The beam is visible from 300 m. The HUD arrow points
  within 5° of the true bearing.
- Story lock: while `travelLocked()` is true, Travel is hidden and Set waypoint still works.
- The map sheet at 800×450 and 390×844 does not squeeze the title (screenshot diff).

---

## (d) View options (camera)

### How theirs works
- **F** cycles four lens presets: **Explore** (FOV 55°, 4.6 m), **Cinematic** (30°, 9 m), **Poster** (13°, 21 m: a long lens
  that flattens the background like a poster), **Ultrawide** (horizontal FOV 100°, 5.2 m). FOV is adjusted for portrait
  screens. The choice is saved, and Settings › Display has a View select. See `/var/tmp/ssim/shots/22-run.png` (Explore)
  and `31-view-1.png` (Cinematic).
- **V** first person: FOV about 72°, +6 when sprinting, +up to 8 on the bike. **Q** swaps the over-the-shoulder side.
  Mouse look uses pointer lock, and the wheel zooms distance.
- FOV kick with speed is scaled by a **Camera motion** setting (0–1.5) and respects `prefers-reduced-motion`. Fun moves
  (swing, launch, glide, wall run) add up to +14°. A spring smooths FOV. Camera cuts are detected after teleports, and the
  depth-of-field focus follows the character.
- The title screen is a live cinematic camera (see Other).

### What we have
- `client/src/player.ts`: one follow camera. Drag to orbit (pitch clamped −0.15..1.25), wheel zoom 3–40 m, FOV 58° plus up
  to 7° with speed. When indoors it moves over the shoulder to the side with more room and widens the lens per room. The
  avatar fades when the camera is pushed close. Photo mode exists (`ui/photo.ts`).
- No preset switch, no deliberate first person, no long lens, no top-down view.

### Spec: camera rigs (original)
**Files:** new `client/src/camera/rigs.ts` (presets as data plus a small state machine), `client/src/player.ts`
(`updateCamera` calls the rig), `client/src/avatar.ts` (hide the head mesh group in first person; body stays visible
looking down), `client/src/ui/hud.ts` and help text, a new settings sheet (see Other), `client/src/ui/photo.ts` (share rigs).

| Rig | Key | Lens | Distance / pitch | Notes |
|---|---|---|---|---|
| **Follow** (default) | F cycles | 58° | 5.2 m, 0.32 rad | today's camera |
| **Shoulder** | F; **Q** swaps side | 50° | 2.4 m, offset 0.5 m | for crowds and interiors; aim reticle for snowballs |
| **Wide** | F | horizontal 96° | 4 m | ultrawide screens, sightseeing |
| **Telephoto** | F | 24° | 14 m, 0.18 rad | "postcard" look at towers and gorges, more lag |
| **Overhead** | F | 45° | 28 m, 1.15 rad | navigation view that pairs with waypoints; outdoors only |
| **First person** | **V** toggles | 75° | eye 1.62 m (scaled to height) | head hidden, hands visible on bike and scooter |

- Each rig has its own spring settings (position lag and look-ahead). Switching blends over 0.35 s. Indoors, rigs fall back
  to Shoulder or First person, keeping today's room fit and collision. A **Camera motion** slider (0–1.5) scales FOV kick
  and roll, and `prefers-reduced-motion` sets it to 0. The choice is saved in `localStorage` (`gt_cam`).
- Touch: a camera button cycles rigs. Long-press it for first person.

**Acceptance tests**
- `scripts/qa/camera_rigs.cjs`: one screenshot per rig at Arts Quad, McGraw Tower and a dorm room
  (`docs/screens/cam-rig-*.png`). No frame with the camera inside a solid (reuse `cam_rooms.cjs` checks). First person
  shows no head triangles within 0.3 m of the near plane.
- Switching rigs 20 times in a row leaves no FOV or offset drift (camera matches the rig's rest pose within 1 cm and 0.1°).
- The rig persists across reloads, and Overhead is refused indoors with a toast.

---

## (e) Challenging other players

### How theirs works (tag)
- **Prompt:** looking at a player within about 8 m on screen shows a pill "**T** Challenge Student 27 to tag", or "Invite X
  to your tag game" if you are already playing (`21-walk.png`). Asking the same person again is blocked for 4 s.
- **Invite card** on the target's screen (`32-view-2.png`, `40-bike-called.png`): "X challenges you to tag" /
  "X invites you to their tag game", a rules line ("Regular moves · 3 minutes · least time 'it' wins", or "Fun mode"), a
  20 s shrinking timer bar, **T Accept**, and **Not now**. The sender sees "Challenge sent / Waiting for X" or "Not now / X passed".
- **Game:** server-authoritative, with messages `tagask`, `tagsent`, `tagyes`, `tagno`, `tag` (state: id, fun, it, players,
  start, left, immune), `tagged`, `tagend` (results) and `tagquit`. Tagging is decided by the server from proximity.
  Countdown: "You're it · Count to five, then chase" / "Run!". A HUD shows a big "You're it" or "Run", "Tag someone · 2:31",
  "no tag-backs" during immunity, and "hold **T** to leave · 4 playing" with a hold bar (1.1 s). Every player gets a marker:
  a chevron and name with distance in metres, pinned to the screen edge when off-screen, with the "it" player highlighted.
  The game forces everyone's move set to the game's rule (fun or regular) and restores it after.
- **Results:** "You win" / "Tag over", "Time spent 'it', least wins", a ranked list, and a Done button that auto-closes after 12 s.
- **Other social features:** nearby chat bubble (**/**), campus chat (**Enter**), and notes left at places (**N**). Chat
  and notes need a verified university email (6-digit code sign-in). There are rate limits: 24 messages a minute, 1 note per
  30 s, 20 notes per user, and report/remove for notes.

### What we have
- `server/src/snowball.ts`: a zone-based, server-authoritative snowball fight with a scoreboard and payouts.
  `server/src/trivia.ts`: nightly trivia at Willard Straight with a lobby. `server/src/dragon.ts`. Emotes and **preset
  phrases only** (`hud.ts` PHRASES). Colyseus room `campus` with 20 Hz patches.
- **No direct player-to-player invite**, no accept/decline flow, no short ad-hoc matches, and no player-targeting prompt.

### Spec: "Challenges" (original)
**Files:** new `server/src/challenge.ts` (a hub with a per-game state machine), `shared/challenge.ts` (messages and game
table), new `client/src/events/challenge.ts` (prompt, invite card, HUD, markers, results), `client/src/net.ts` (message
routing), `server/src/CampusRoom.ts` (register the hub, pass players and the leave hook), `client/src/activities/wallet.ts` (payout).

1. **Targeting.** The nearest player within 10 m and inside a 25° cone of camera forward (or a tap on their name tag on
   touch). The prompt reads "**T** Challenge Maya". Pressing **T** opens a small game picker (1/2/3 keys or buttons).
2. **Games (all original, Cornell-themed, short):**
   - **Tag ("You're It")** across the current quad: 3 min, least time "it" wins, 3 s no-tag-back, server-checked touch
     radius 1.1 m.
   - **Race to the Pin:** the server picks a landmark 250–500 m away from a curated list (Sage Chapel steps, the Clock Tower
     door, the Suspension Bridge middle). First to arrive within 4 m wins. Bikes allowed or not, as an invite option.
   - **Snowball Duel:** 1v1, first to 3 hits. Reuses `SnowballSim` with a private scoreboard. Winter or snow zones only.
   - **Rock-Paper-Scissors-Bear (quick):** best of 3 using emotes. A no-movement option for phones and crowded spots.
   - Later: **Chimes Duel** (two players play the chimes mini-game head to head).
3. **Invite flow.** `ch_ask {to, game, opts}`, then the server checks distance, busy state and rate limits (one pending
   invite per sender, 5 s cool-down per target, auto-decline if the target is in an activity or story scene, open-world players
   only challenge open-world players, Story players only Story players — server reason "mode"). Then `ch_invite` goes to the target with a card: game, rules line, 15 s ring timer,
   **Accept (T)**, **Decline (Esc)**, and a "Don't ask me for 10 min" link. `ch_yes` or `ch_no` follow, and the sender gets
   toasts. An open game shows "Join game" to nearby players (up to 8). The host can lock it.
4. **Lobby and start.** No separate lobby screen: a 3-2-1 countdown on the spot, with the play area drawn as a soft ring on
   the ground (tag) or as the target beam (race).
5. **During.** A HUD strip with role, timer and player count. Name chevrons show on the screen edge with distance. Hold
   **Esc** for 1 s to forfeit. The server sends `ch_state` at 5 Hz and authoritative events (`ch_event {kind: "tag"|"hit"|"finish"}`).
6. **Results.** A ranked card (time it, finish time or score). Payout of `GAME.currencyShort` Bux, capped by the daily
   limits already in `auth.ts` (award only between distinct, signed-in players, at most 10 paid challenges a day).
   "Rematch" (both must press it within 10 s) and "Done".
7. **Safety.** Block a player, which also hides their invites. Reports go to the existing market and auth moderation path.
   Open-world (anonymous) players never get paid: their games are for fun ("free").

**Acceptance tests**
- `scripts/qa/challenge.mjs` (two headless clients against a local server): A challenges B, B accepts, tag starts, A tags
  B, the server sends `ch_event`, the game ends after 3 min (accelerated clock in debug), and both see the same results.
  Decline, timeout (15 s), busy target and cool-down paths each produce the right toast.
- Server unit tests: no tag counts beyond 1.1 m + 0.3 m tolerance, a forfeit on disconnect, no payout to the same pair
  more than 3 times a day.
- Screenshots `docs/screens/challenge-invite.png`, `challenge-hud.png` and `challenge-results.png` on desktop and phone.

---

## (f) "Fun mode"

### How theirs works
- **Settings › Fun mode** tab: a master switch ("traversal toys, each with its own switch") and 6 switches, each with a
  hint and its key: **Web swing** (R or left-click: hold to swing from the building ahead; range 62 m, reel and kick, top
  speed 38 m/s; zips at 40 m/s), **Wall run** (Shift beside a wall in the air; Space kicks off), **Double jump**,
  **Glider** (X in the air: a paraglider-like wing opens from a bone over the head; slow fall at −2.2 m/s with steering),
  **Ledge grab** (catch edges automatically; Space climbs, C lets go), **Charge jump** (hold C on the ground, release to
  launch). Fun mode also changes walk and sprint speeds, and enables rolls and flips.
  See `/var/tmp/ssim/shots/62-settings-funmode.png`. When the master switch is on, a reticle and a bracket appear in the
  HUD for aiming moves.
- **Fairness:** the fountain-hop leaderboard has separate **Regular** and **Fun mode** tabs. Tag invites state the rule and
  set it for all players during the game.

### What we have
Nothing like it. Jump is 5.4 m/s with gravity 20. There is no climbing outdoors. McGraw Tower is climbed through its interior.

### Spec: "Gorge mode" (original, optional)
**Files:** new `client/src/moves/` (one file per move, each a small state with enter, update and exit), `client/src/player.ts`
(movement-mode state machine instead of today's "grounded or not"), `client/src/avatar.ts` (poses through the v3
pipeline), new settings sheet tab, `shared/config.ts` (move flags), server speed check (a `mode` flag raises
`NET.maxSpeed` to 32 for fun-mode clients; competitive games force regular mode).

Moves chosen for Cornell (not a copy of their list):
1. **Gorge glider:** open over drops of 6 m or more (Fall Creek, Cascadilla, Libe Slope). Glide ratio about 6:1, with
   updrafts over the gorges.
2. **Ledge grab and mantle:** climb low walls and window sills. It uses the building solids we already have and ledge
   probes.
3. **Double jump.**
4. **Slope slide:** crouch-slide down grassy slopes (Libe Slope) with speed build-up. Ties into the Slope Day and sled games.
5. **Tower hop:** charge jump, capped at 9 m height.

Off by default. A settings tab has a master switch and one switch per move. A gold badge shows on the name tag of players
using it. Leaderboards and challenge invites record `fun: true|false`, and paid challenges force regular moves.

**Acceptance tests**
- `scripts/qa/gorge_mode.cjs`: glide from the Libe Slope top to the base without touching ground. Mantle onto 1.2 m walls
  at Uris Library. Fun mode off means none of the keys do anything.
- With fun mode on, the server accepts moves up to the raised cap. With it off, the old cap still applies (unit test with fake moves).

---

## Other notable features

| Theirs | Notes | Our original take | Files |
|---|---|---|---|
| **Title flyover.** The world loads behind a sky gradient and a thin 1 px progress bar (data fills 70 %, the build creeps to 96 %, and the first frame fades in). Then a live flyover cuts between landmark shots (fade-to-black cuts). Bottom-left caption "HOOVER TOWER · 285 FEET, 1941"; bottom-right "N on campus now". Play / Customize character. Slow phones see "Building the campus… up to a minute"; no WebGL2 gets a clear message. (`/var/tmp/ssim/shots/01-title.png`, `10-title-day.png`) | Cinematic and alive. Shows the game before you commit. | Our landing card already sits over a live backdrop (`ui/landing.ts`, `intro.ts`, `ref-ours-01-landing.png`). Add: rotate the backdrop through 6 **Cornell** shots (McGraw Tower, Sage Chapel, Libe Slope at dusk, Beebe Lake, Arts Quad, Collegetown), each with a fact caption from FACTCHECK, plus a live "N on campus" count. Add an honest loading line for slow devices. | `ui/landing.ts`, `intro.ts`, `main.ts` |
| **Settings/pause panel** (Esc or gear). Tabs: Controls (**rebindable** keys grouped Move/Bike/Camera/World/Online, with conflict warnings and Reset keys), Fun mode, Display (View, Quality Auto/Low/Med/High, Frame cap, Show FPS, Minimap north-up), Online (show other players). Footer: Character, Main menu, Resume (`61-settings-controls.png`) | We have only a help sheet with fixed keys (`ref-ours-40-help.png`). | A settings sheet in our editorial style: Controls (rebindable, saved as `gt_keys`), Camera (rig, motion slider, invert Y), Display (quality, FPS), Social (show players, invites on/off), Gorge mode. | new `ui/settings.ts`, `player.ts` Input uses a key map |
| **Fountain hop speedrun.** Hopping into any fountain asks "**H** Start fountain hopping speedrun". A timer runs while you hit all N fountains (list in HUD), and you hold H to give up. Results post to a server leaderboard (Regular and Fun tabs, name entry, rate limited). | A real campus tradition turned into a replayable loop | **Waterfall Run:** visit the gorge overlooks and waterfalls (Ithaca Falls, Triphammer, Beebe dam, Cascadilla, Horseshoe…) on foot or bike. Leaderboard split by vehicle. Fits our activity runner and wallet. | `activities/games/waterfall_run.ts`, server board |
| **Notes** pinned to a place (N), visible to others, verified users only, 20 max, report and remove | Persistent player traces | **Chalk:** short chalk messages on sidewalks (a Cornell chalking tradition), preset or moderated words, which fade after 48 h. | `world/`, server, Supabase |
| **Chat:** nearby bubbles (/) and campus chat (Enter) for verified emails | | We deliberately ship preset phrases only. Later: a nearby free-text bubble for verified cornell.edu accounts, with our moderation path. | `hud.ts`, server |
| **Live clock and weather** at top centre ("11:00 AM · LIGHT DRIZZLE · 61°F") | | We already have this (chip, top-right). | n/a |
| **Crowd at spawn.** Many avatars named "Student NN" stood around the spawn on the Oval during our visit (`22-run.png`, `31-view-1.png`). The names come from the server (unnamed players get a default; the client never makes them). We could not tell real players from server bots. | Busy spawn = social pull, and challenge prompts find a target at once | We already have NPC pedestrians plus real players with name tags. Spawn new players where others are (HO Plaza / Arts Quad) so Challenges (e) always have someone nearby. | `main.ts` spawn |

---

## Suggested order of work
1. **Avatar v3 proportions, bones and blend tree, plus new speeds** (a). Everything else (bike IK, first person, fun moves)
   builds on it.
2. **Camera rigs plus settings sheet with rebinding** (d and Other). Small, high-visibility work.
3. **Big Red Bikes** (b), using the v3 IK.
4. **Challenges hub with Tag and Race to the Pin** (e).
5. **Minimap and waypoints, plus the title-bug fix** (c).
6. **Waterfall Run**, then **Gorge mode** (f), then title backdrop shots.

## Originality guardrails
- No code, shaders, model data, keyframe numbers, colour palettes, UI copy or layouts from the reference. Our clips are
  authored from human gait data and our own dev tool. Our bike is our own design. UI follows `docs/ART_DIRECTION.md`
  (editorial, paper and Cornell red), not their dark glass.
- Feature names, rules and places are Cornell-specific (bike-share docks on real racks, Waterfall Run, Gorge glider, Race
  to the Pin landmarks, chalk). Reference numbers above are notes on feel only. Tune ours in playtests.

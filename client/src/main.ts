import "./world/earlyload"; // first: the campus downloads start before anything else is evaluated (world/prefetch.ts)
import "./ui/textsize"; // A12: the saved text size (--ts) before any UI draws
import * as THREE from "three";
import { World } from "./world/world";
import { gameNow } from "./world/sky";
import { pointInRing, type Building, type Door } from "./world/buildings";
import { makeRenderer, Pipeline, pickQuality } from "./post";
import { warmGpu } from "./gpuwarm";
import { Avatar } from "./avatar";
import { setupSit } from "./sit";
import { weatherNow } from "./world/life/data";
import { Input, Player, SPEED, headingTo, type WalkSpace } from "./player";
import { Fade, RoomBackdrop, RoomCamera } from "./doorway";
import { Net } from "./net";
import { runLanding, createHud, type Hud, type HudHost, type PlaceEntry, type Session } from "./ui/index";
import { initAnalytics, logInfo, track } from "./analytics";
import { initPerf, perfFrame } from "./perf";
import { DEFAULT_LOOK, GAME, type Look } from "../../shared/config";
import { createRunner } from "./activities/runner";
import { createMarkers, type Markers } from "./activities/markers";
import { activityForHotspot, exteriorActivities, loadActivity, loadAll } from "./activities/registry";
import { syncMedals } from "./activities/medals";
import { setupExtras } from "./extras";
import { shouldPlayIntro, flyIn } from "./intro";
import { setupOnboarding } from "./ui/onboarding";
import { setupNav } from "./ui/waypoint";
import { navHooks } from "./ui/nav";
import { setupDiscovery } from "./ui/discovery";
import { stinger } from "./audio/stingers"; // A11 music cues (?nomusic)
import { onBuilding } from "./ui/minimap";
import { createPromptGate, faces } from "./ui/prompt_gate"; // DECLUTTER
import { featureLocked } from "./story/lock";
import { setupChallenges } from "./challenge";
import { CameraRigs } from "./camera/rigs";
import { PhotoCam } from "./camera/photocam";
import { setupJuice, cameraFx, juiceDebug } from "./feel/juice";
import { setupRush, rushTick, rushDebug } from "./feel/rush";
import { setupMouseLock } from "./feel/look";
import { lookSettings } from "./feel/settings";
import { GorgeMoves } from "./moves/gorge";
import { Scooters } from "./scooter/index";
import { WaterfallRun, waterfallTeleported } from "./activities/waterfall/run"; // WATERFALL RUN: open-world speedrun
import { setupSettings } from "./ui/settings";
import { TitleFlyover } from "./title/flyover";
import { characterMade, lastPos } from "./story/account";
import { setupWelcome } from "./ui/welcome";
import { enteredText, lastStats } from "./ui/live";
import { inbox } from "./ui/inbox";
import { doorYields, mainDoorOf, markerAvoid, setSpotHost, spotHost, standSpot, usableDoor, venueSpot, worldSpots } from "./story/targets"; // DESTINATIONS
import type { Activity } from "./activities/types";

interface InteriorHandle {
  id: string; title: string; crumbs: string[]; scene: THREE.Scene; space: WalkSpace;
  spawn: { pos: THREE.Vector3; ry: number };
  exits: { pos: THREE.Vector3; radius: number; label: string; to: string; out?: { x: number; z: number } }[];
  hotspots: { id: string; pos: THREE.Vector3; radius: number; label: string }[];
  seats?: { x: number; y: number; z: number; ry: number; kind: string; taken?: boolean }[];
  update(dt: number, look: unknown): void; dispose(): void;
}
interface Interiors { enter(rec: unknown, style: unknown, facts: unknown, room?: string, at?: { x: number; z: number }): Promise<InteriorHandle>; prewarm?(rec: unknown, style: unknown, facts: unknown, at?: { x: number; z: number }): Promise<InteriorHandle | null> }
const interiorMods = import.meta.glob("./interiors/index.ts");

initAnalytics();
const quality = pickQuality();
const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = makeRenderer(canvas, quality);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.25, 30000);
const world = new World(scene, renderer, quality);
const pipe = new Pipeline(renderer, quality, scene, camera);
// ── GPU pacing ──
// A frame is only queued once the GPU has finished the previous one (a fence, polled without blocking). Without this a
// slow GPU (software GL) falls further behind every frame while the canvas is still hidden behind the loading card, and
// the whole backlog is paid in one multi-second main-thread task at the reveal; in play the commit would block instead.
const gl2 = (renderer.getContext() as WebGL2RenderingContext).fenceSync ? (renderer.getContext() as WebGL2RenderingContext) : null;
let gpuFence: WebGLSync | null = null, gpuFenceAt = 0;
/** How long the GPU took over the last frame it finished (ms; measured when polled). */
let gpuMs = 0;
function gpuBusy() {
  if (!gpuFence || !gl2) return false;
  const r = gl2.clientWaitSync(gpuFence, 0, 0);
  gpuMs = performance.now() - gpuFenceAt;
  if (r === gl2.TIMEOUT_EXPIRED && gpuMs < 4000) return true;
  gl2.deleteSync(gpuFence); gpuFence = null;
  return false;
}
/** After a frame's draws: fence it, then run the warm-up draws waiting for a slot (gpuwarm.ts) in the same frame. */
const slots: (() => void)[] = [];
function frameDone() {
  if (gl2) { gpuFence = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0); gpuFenceAt = performance.now(); }
  if (slots.length) for (const f of slots.splice(0)) f();
}
/** Resolves right after the next frame is drawn (before it is presented): where warm-up draws into the canvas go. */
const frameSlot = () => new Promise<void>((r) => slots.push(r));
world.frameSlot = frameSlot;

addEventListener("resize", () => { pipe.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// ── zones for breadcrumbs (centred on real buildings) ──
const ZONES: [string, string, string[]][] = [
  ["CENTRAL CAMPUS", "ARTS QUAD", ["2013", "2003", "2004", "2002", "2001", "2007", "2008"]],
  ["CENTRAL CAMPUS", "LIBE SLOPE", ["2010T", "2010", "2047"]],
  ["CENTRAL CAMPUS", "HO PLAZA", ["2020", "2005", "2009", "3002"]],
  ["CENTRAL CAMPUS", "ENGINEERING QUAD", ["2000", "2045", "2051", "2039H"]],
  ["CENTRAL CAMPUS", "AG QUAD", ["1027", "1026", "1080S", "1022"]],
  ["CENTRAL CAMPUS", "ATHLETICS", ["1001", "2613", "2611", "2631", "2603B"]],
  ["NORTH CAMPUS", "NORTH CAMPUS", ["3009", "3003", "3212", "3221", "3204"]],
  ["WEST CAMPUS", "WEST CAMPUS", ["3004T", "3011", "3033", "3034"]],
  ["COLLEGETOWN", "COLLEGETOWN", ["2016", "3001"]],
  ["EAST CAMPUS", "VET SCHOOL", ["1164", "1170"]],
];

async function boot() {
  // Honest staged progress: world stages fill 0–88 %, then shader compile + first frame (hidden) fill the rest;
  // the card says "Campus ready" only when the first visible frame will not hitch.
  let pct = 1, label = "Reading the land";
  const sessionP = runLanding({ progress: () => ({ pct, label }) });
  performance.mark("gt:load-start");
  world.deferVeg = true; // trees build after "Campus ready" (startDeferred below)
  await world.load("/campus", (p, l) => { pct = Math.max(pct, p * 88); label = p >= 1 ? "Warming up the view" : l; });
  performance.mark("gt:world-loaded");

  const B = world.buildings;
  setSpotHost(worldSpots(world)); // DESTINATIONS (story/targets.ts): where Travel / Go / the map put you
  const zones = ZONES.map(([a, b, facs]) => {
    const pts = facs.map((f) => B.byFac.get(f)?.[0]).filter(Boolean) as Building[];
    return pts.length ? { crumb: a, name: b, x: pts.reduce((s, p) => s + p.cx, 0) / pts.length, z: pts.reduce((s, p) => s + p.cz, 0) / pts.length } : null;
  }).filter(Boolean) as { crumb: string; name: string; x: number; z: number }[];
  const zoneAt = (x: number, z: number) => { let best = zones[0], bd = Infinity; for (const q of zones) { const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; best = q; } } return bd < 450 ? best : null; };

  // ── attract camera: slow orbit of McGraw Tower while signing in ──
  const tower = B.byFac.get("2010T")?.[0];
  const tx = tower?.cx ?? 0, tz = tower?.cz ?? 0, ty = world.terrain.heightAt(tx, tz);
  // Orbit time advances by clamped frame dt (not wall clock), so a long frame while campus streams in
  // never makes the camera jump; it eases in from rest so the live view picks up exactly where the backdrop photo was.
  let attract = true, orbitT = 0, lastA = 0, revealed = false;
  const shotMode = new URLSearchParams(location.search).has("shot"); // QA: hold the backdrop pose (scripts/qa/landing_backdrop.cjs)
  const focus = new THREE.Vector3(tx, ty, tz);
  // TITLE FLYOVER (title/flyover.ts): once the live view is revealed, cut from this orbit to captioned landmark shots
  const title = new TitleFlyover({ heightAt: (x, z) => world.terrain.heightAt(x, z), tower: new THREE.Vector3(tx, ty, tz),
    facts: (fac) => { const f = B.byFac.get(fac)?.[0]?.facts; return f ? { name: f.name, built: f.built, architect: f.architect } : null; },
    // FLYOVER LAG: the next shot's buildings are generated during this one; a cut holds on black until its area is in
    // (a clip render steps an exact clock, so it never waits)
    prefetch: (x, z) => B.prefetchAt(x, z),
    ready: () => clipHeld || (B.pendingNear === 0 && world.ground.settled) });
  (window as any).__gtTitle = title; // QA during the landing (scripts/qa/title.cjs)
  const attractPose = () => {
    const t = shotMode ? 0 : orbitT, a = 3.6 + 0.045 * (t < 4 ? (t * t) / 8 : t - 2);
    camera.position.set(tx + Math.cos(a) * 190, ty + 70, tz + Math.sin(a) * 190);
    camera.lookAt(tx, ty + 28, tz);
    focus.set(tx + Math.cos(a) * 80, ty, tz + Math.sin(a) * 80);
  };
  const attractTick = (dt: number) => {
    if (revealed && !title.still) orbitT += dt; // reduced motion: one still shot
    if (!title.frame(dt, revealed, camera, focus)) attractPose();
    // FLYOVER LAG: no player, so nothing is built on this thread for reach and no collision maps (a clip render keeps
    // the old synchronous path: it steps an exact clock, so frame time does not matter and reach builds stay put)
    B.titleFrame = !clipHeld;
    try { world.update(dt, focus, camera); } finally { B.titleFrame = false; }
    pipe.setNight(world.look.night);
    pipe.render(scene, camera, dt);
    frameDone();
  };
  // CLIP (dev / QA builds only, ?clip=1): from the first __gtClip.step(dt) the attract loop stops and each step advances
  // every title clock (orbit, flyover, clouds, water) by exactly dt and draws one frame, for offline video renders on
  // software GL (scripts/qa/clip.cjs)
  let clipHeld = false;
  if ((import.meta.env.DEV || import.meta.env.MODE === "qa") && new URLSearchParams(location.search).has("clip"))
    (window as any).__gtClip = { world, camera, step: (dt: number) => { clipHeld = true; if (gpuFence && gl2) { gl2.deleteSync(gpuFence); gpuFence = null; } attractTick(dt); } };
  // FLYOVER LAG, pacing once the live view is shown: a frame every display frame (≤ ~70 fps) while the GPU finishes
  // each within about a 60 Hz frame, else every other one (~30 fps; always while hidden behind the backdrop photo). A
  // steady cadence either way, not 30 fps with a dropped frame whenever one runs late (the old fixed 30 ms gate judders
  // the flyover's moving camera); the camera clock is the frame time, so the speed is the same at either rate.
  let gap = 30, fast = 0, slow = 0, waiting = false;
  const attractLoop = (now = performance.now()) => {
    if (!attract || clipHeld) return;
    requestAnimationFrame(attractLoop);
    const busy = gpuBusy();
    if (waiting && !busy) { // the last frame's GPU work, seen done this display frame
      waiting = false;
      if (now - lastA <= 20) fast++; else slow++;
      if (fast + slow >= 24) { gap = slow <= 1 ? 15 : slow >= 4 ? 30 : gap; fast = slow = 0; }
    }
    if (busy || now - lastA < (revealed ? gap : 30) - 4) return;
    const dt = Math.min(0.05, (now - lastA) / 1000); lastA = now;
    attractTick(dt); waiting = true;
  };
  // Behind the card, before the 3D is shown: compile every material in parallel (KHR_parallel_shader_compile),
  // then draw one frame while the canvas is still transparent so its GPU uploads don't stall a visible frame.
  const frame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  await pipe.ready; // the "high" composer (post_high.ts, a lazy chunk fetched at startup): warm shaders for its buffer
  attractPose(); world.update(1 / 60, focus, camera); pipe.setNight(world.look.night);
  pct = 90; await frame();
  // compile programs and upload buffers a few meshes per task (one first frame would stall the GPU for seconds)
  try { await warmGpu(renderer, scene, camera, (f) => { pct = 90 + 5 * f; }); } catch (e) { console.warn("warmGpu", e); }
  performance.mark("gt:shaders");
  pct = 95; await frame();
  pipe.render(scene, camera, 1 / 60);
  await frame();
  performance.mark("gt:first-frame");
  pct = 100; label = "Ready";
  // the interiors module (rooms, bake kit) downloads and parses while the player signs in, not after
  const imodP = Object.values(interiorMods)[0]?.().catch((e) => { console.warn("interiors unavailable", e); return null; }) ?? Promise.resolve(null);
  lastA = performance.now(); attractLoop();
  // The backdrop photo (index.html) covers the canvas until trees have streamed in and frames are steady, then the
  // live view cross-fades in at the same pose; signing in first reveals immediately (the fly-in takes over).
  const reveal = () => { if (revealed) return; revealed = true; document.body.classList.remove("gt-booting"); document.body.classList.add("gt-live"); };
  world.startDeferred(camera).then(async () => {
    performance.mark("gt:trees");
    let calm = 0; const end = performance.now() + 6000;
    // steady = the main thread and the GPU both keep up (a hidden canvas's frames look fast on the main thread alone)
    while (!revealed && calm < 8 && performance.now() < end) { const a = performance.now(); await frame(); calm = performance.now() - a < 70 && gpuMs < 70 ? calm + 1 : 0; }
    reveal();
  });

  const session: Session = await sessionP;
  reveal();
  attract = false;
  title.stop();
  logInfo("game_session_ready", { authenticated: !!session.profile, mode: session.mode });
  const openWorld = session.mode === "open_world";
  world.collectibles?.reload(); // the found list is per character (mode.ts): re-read now that the mode is set
  inbox.reload(); // so are the texts (ui/inbox.ts loads at import, before the landing)

  // ── player ──
  let savedLook: Partial<Look> = {}; try { savedLook = JSON.parse(localStorage.getItem("gt_look") ?? "{}"); } catch { /* ignore */ }
  const look: Look = { ...DEFAULT_LOOK, ...savedLook, ...((session.profile?.look as Partial<Look>) ?? {}) };
  const setClimate = () => { const w = weatherNow(world); Object.assign(Avatar.climate, { warm: w.tempC >= 18, tempC: w.tempC, raining: w.raining, snowing: w.snowing }); };
  setClimate(); // "auto" bottoms: shorts in warm weather; interior NPCs dress for it too (re-checked every 15 s)
  const avatar = new Avatar(look, session.name, openWorld); // open-world name tags are grey, Story players' red
  scene.add(avatar.root);
  const input = new Input(canvas);
  setupMouseLock(canvas, input); // Settings → Camera → Mouselook (desktop, off by default)
  const player = new Player(world, input, camera, avatar);
  /** The objective right now (onboarding trail → story step → free-roam mission step), set once those exist. */
  let objectiveSrc: (() => { x: number; z: number; indoor?: boolean } | null) | null = null;
  let rigsRef: CameraRigs | null = null, gorgeRef: GorgeMoves | null = null;
  let wfrRef: WaterfallRun | null = null; // WATERFALL RUN
  const objective = () => { try { return objectiveSrc?.() ?? null; } catch { return null; } };
  const arts = zones.find((z) => z.name === "ARTS QUAD") ?? { x: 0, z: 0 };
  const start = new URLSearchParams(location.search).get("at");
  const sb = start ? B.byFac.get(start)?.[0] ?? B.find(start) : null;
  // ?at=<fac>: on that building's doorstep facing its door; else the Arts Quad facing McGraw Tower (the intro flies
  // from the tower down to behind you, so the view it ends on looks back at it). An objective re-aims it below.
  const atDoor = sb ? landingAt(sb) : null;
  // STORY MODE: back where you last were outdoors (story/account.ts, saved with the story on the account)
  const resumeAt = !atDoor && session.mode === "story" ? lastPos() : null;
  player.spawn(resumeAt?.x ?? atDoor?.x ?? arts.x + (Math.random() - 0.5) * 12, resumeAt?.z ?? atDoor?.z ?? arts.z + (Math.random() - 0.5) * 12);
  if (resumeAt) player.face(Math.PI);
  else if (atDoor) player.faceToward(atDoor.fx, atDoor.fz, 0.32);
  else if (tower && Math.hypot(tx - player.pos.x, tz - player.pos.z) < 600) player.faceToward(tx, tz, 0.32);
  else player.face(Math.PI);
  const introPlays = shouldPlayIntro() && !!tower;
  if (introPlays) {
    const P = player.pos, cd = Math.cos(input.pitch) * input.dist;
    const endPos = new THREE.Vector3(P.x + Math.sin(input.yaw) * cd, P.y + 1.35 + Math.sin(input.pitch) * input.dist, P.z + Math.cos(input.yaw) * cd);
    await flyIn({
      camera, heightAt: (x, z) => world.terrain.heightAt(x, z), tower: new THREE.Vector3(tx, ty, tz),
      end: { pos: endPos, look: new THREE.Vector3(P.x, P.y + 1.3, P.z) },
      frame: (dt, f) => { world.update(dt, f, camera); pipe.setNight(world.look.night); pipe.render(scene, camera, dt); },
      title: GAME.displayName,
    });
  }
  input.setScooterAllowed(true); // the on-screen scooter button appears once play starts

  // ── interiors ──
  let interiors: Interiors | null = null;
  imodP.then((m: any) => { if (m) interiors = m.createInteriors({ renderer, quality }); }).catch((e) => console.warn("interiors unavailable", e));
  let inside: { h: InteriorHandle; b: Building; outPos: THREE.Vector3; outRy: number; door: Door | null; cam: RoomCamera; back: RoomBackdrop } | null = null;
  let activeScene: THREE.Scene = scene;

  const places: PlaceEntry[] = B.list.filter((b) => b.facts && b.rec.kind !== "outline").map((b) => ({
    id: b.rec.id, fac: b.rec.fac, name: b.facts!.name, zone: b.facts!.zone ?? zoneAt(b.cx, b.cz)?.name ?? "Campus", x: b.cx, z: b.cz,
    facts: b.facts, enterable: b.facts!.enterable ?? true, kind: kindOf(b),
  }));
  const placeById = new Map(places.map((p) => [p.id, p]));

  const net = new Net(scene, player);
  const host: HudHost = {
    places: () => places,
    player: () => ({ x: player.pos.x, z: player.pos.z, ry: player.ry }),
    goTo: (id) => {
      const p = placeById.get(id); const b = B.list.find((q) => q.rec.id === id);
      if (!p || !b) return;
      // in front of its main door, facing it (an objective right there wins: see arrive)
      const l = landingAt(b);
      arrive(l.x, l.z, { x: l.fx, z: l.fz });
      track("place_goto", { place: p.name });
    },
    photograph: async () => { pipe.render(activeScene, camera, 0); return await new Promise((r) => renderer.domElement.toBlob((bl) => r(bl), "image/jpeg", 0.92)); },
    freeCam: () => photoCam,
    map: world.backdrop.mapImage,
    emote: (e) => { net.send("emote", e); avatar.emote = e; setTimeout(() => (avatar.emote = ""), 3000); },
    say: (t) => net.send("say", t),
    online: () => net.others(), // (near players exact, far ones from the roster: B2)
  };
  const hud: Hud = createHud(session, host);
  if (session.profile) hud.setBux(session.profile.bux);
  const wx = world.env.weather;
  if (wx) hud.setWeather(`${Math.round(wx.tempC * 9 / 5 + 32)}°F · ${wx.label}`);
  // ── activities ──
  // today's real Morrison Dining menu via the /api/menu proxy (deploy-time Vercel function); activities fall back if absent
  let todayMenu: string[] | null = null;
  fetch("/api/menu?hall=morrison").then((r) => (r.ok ? r.json() : null)).then((j) => { const it = (j?.items ?? []).map((i: { item: string }) => i.item); if (it.length) todayMenu = it; }).catch(() => {});
  let lastOutcome: { payout: number; preview: boolean } | null = null;
  const actTitles = new Map<string, string>();
  const runner = createRunner({
    renderer, quality, look: () => world.look,
    data: () => { const w = world.env.weather; const d = w ? { windMs: w.windMs, windDir: w.windDir, tempC: w.tempC, snowing: !!(w as { snowing?: boolean }).snowing } : {}; return todayMenu ? { ...d, menu: todayMenu } : d; },
    worldStage: { scene, terrainHeight: (x, z) => world.terrain.heightAt(x, z), floorAt: (x, z, y) => world.floorAt(x, z, y), collide: (p, r) => world.collideAt(p, r), edgeGuard: (px, pz, py, p) => world.edgeGuard(px, pz, py, p) },
    render: (s, c, dt) => pipe.render(s, c, dt),
    name: session.name, referral: session.profile?.referral_code ?? null,
    onOutcome: (_a, _r, o) => { lastOutcome = o; if (o.balance != null && (!o.preview || !session.profile)) hud.setBux(o.balance); },
  });
  if (!session.profile) { const pb = runner.wallet.previewBalance(); if (pb) hud.setBux(pb); }
  let markers: Markers | null = null;
  document.fonts.ready.then(() => exteriorActivities()).then((acts) => { if (acts.length) markers = createMarkers(scene, acts, (x, z) => world.terrain.heightAt(x, z)); }).catch((e) => console.warn("activity markers", e));
  async function playActivity(a: Activity | null) {
    if (!a || runner.busy) return;
    const locked = featureLocked("activities", a.key); // STORY: the orientation opens one minigame at a time (story/lock.ts)
    if (locked) { hud.toast(locked, 4500, "critical"); return; }
    if (a.key === "waterfall_run") { prompts.clear(); hud.closePanels(); wfrRef?.open(a); return; } // WATERFALL RUN: played in the open world, not a stage
    prompts.clear(); hud.closePanels();
    player.vel.set(0, 0, 0);
    lastOutcome = null;
    const r = await runner.run(a);
    // back in the world: camera snapped behind you, turned toward the next objective when it is close (≤ 250 m)
    const next = objective();
    if (next && !!next.indoor === !!inside && Math.hypot(next.x - player.pos.x, next.z - player.pos.z) < 250) player.faceToward(next.x, next.z); else player.face(player.ry);
    const o = lastOutcome as { payout: number; preview: boolean } | null;
    if (r && o && o.payout > 0) hud.gain?.(o.payout); // DECLUTTER: the results card already said it; the Bux chip ticks "+N"
    if (r) extras.onActivity(a, r, o?.payout ?? 0);
  }

  // ── open-world layer (collectibles, events, missions, rank, phone, creator, audio) ──
  let allActs: Activity[] = [];
  loadAll().then((a) => { allActs = a; void syncMedals(a); }).catch(() => {}); // A13 medals: the account's, on every device
  let promptOverride: { text: string; act?: () => void } | null = null;
  // DECLUTTER (ui/prompt_gate.ts): the one "E …" prompt, shown after a short dwell with hysteresis (updateContext)
  const prompts = createPromptGate(hud, () => player.speed);
  const extras = setupExtras({
    world, scene, player, net, hud, quality,
    // STORY MODE (story/account.ts): has this account made its student, and with which hoodie
    storyMade: session.mode === "story" && session.profile ? characterMade(session.profile, !!localStorage.getItem("gt_look_set")) : undefined,
    storyHoodie: (session.profile as { story_hoodie?: string } | undefined)?.story_hoodie ?? null,
    activities: () => allActs,
    bestOf: (key) => { try { const v = JSON.parse(localStorage.getItem("gt.preview.v1") ?? "null"); const runs = v?.runs?.[key] as { s: number }[] | undefined; return runs?.length ? Math.max(...runs.map((q) => q.s)) : null; } catch { return null; } },
    online: () => !!session.token,
    isInside: () => !!inside,
    insideFac: () => inside?.b.rec.fac ?? null,
    interiorScene: () => inside?.h.scene ?? null, // audio: indoor footstep surfaces
    teleport: (x, z) => arrive(x, z),
    // Phone → Settings: camera view picker + motion, and the Gorge mode switches
    settingsExtra: (el) => {
      rigsRef?.renderSettings(el);
      gorgeRef?.renderSettings(el, gorgeNote);
    },
    travelTo: (x, z) => { const l = approach(x, z); arrive(l.x, l.z, { x, z }); },
    setPromptOverride: (text, act) => { promptOverride = text ? { text, act } : null; },
    // dorm rooms (SPECS §10): enter a building's room directly (your room, a friend's room); null = back outside
    enterRoom: async (fac, room) => { if (inside) exitInterior(); const b = fac ? B.byFac.get(fac)?.[0] : null; if (b) await enterBuilding(b, room); },
    look, setLook: (l) => { Object.assign(look, l); avatar.setLook(look); net.send("look", look); try { localStorage.setItem("gt_look", JSON.stringify(look)); } catch { /* ignore */ } },
  });
  // first-session "First Week" trail + controls hint (free roam, first-time players only) — client/src/ui/onboarding.ts
  const onboard = setupOnboarding({ camera, world, hud, player, input, runner, story: extras.story, activities: () => allActs, inside: () => !!inside, firstTime: extras.firstVisit });
  // OPEN WORLD, first visit: a short self-advancing intro (what Gorge Town is, what to try) — ui/welcome.ts
  // + once on entering, the live count as one calm line (ui/live.ts: real numbers only, hidden when there's nothing to say)
  const welcome = setupWelcome({ tips: openWorld, pos: () => player.pos, busy: () => runner.busy || !!inside || player.frozen || !!document.querySelector(".gt-creator, .sy-scrim"),
    live: () => enteredText(Math.max(net.room ? ((net.room.state as { players?: Map<string, unknown> }).players?.size ?? 0) : 0, lastStats()?.online ?? 0)) });
  objectiveSrc = () => { const t = onboard.state(); return t.trail === "active" && t.target ? t.target : extras.objective(); };
  // first frame: aim at the objective if there is one nearby (no intro shot to keep continuity with)
  if (!introPlays && !inside) { const o = objective(); if (o && !o.indoor && Math.hypot(o.x - player.pos.x, o.z - player.pos.z) < 250) player.faceToward(o.x, o.z); }
  // sitting (C): benches, interior seats, steps / ledges, grass — client/src/sit.ts
  const sit = setupSit({
    player, world, isInside: () => !!inside, interiorSeats: () => inside?.h.seats ?? null,
    busy: () => runner.busy || transit || player.frozen, seatTaken: (x, z) => extras.life?.seatTaken(x, z) ?? false,
  });
  // CHALLENGES (client/src/challenge, docs/REFERENCE_SSIM.md §e): T to challenge a nearby player; the server runs the games
  const challenge = setupChallenges({
    net, player, camera, scene, canvas, anon: openWorld, floorAt: (x, z) => world.floorAt(x, z, 999),
    toast: (t, ms) => hud.toast(t, ms), setBux: (n) => hud.setBux(n),
    busy: () => (player.frozen || document.body.classList.contains("sy-cine-on") ? "scene" : runner.busy ? "activity" : inside ? "inside" : ""),
  });
  // VIEWS (camera/rigs.ts, docs/REFERENCE_SSIM.md §d): F cycles camera rigs, V first person, Q shoulder side;
  // cutscenes (Story shots, activities) own the camera while they run
  const cutscene = () => player.frozen || runner.active || document.body.classList.contains("sy-cine-on");
  const rigs = new CameraRigs({
    player, input, camera, indoor: () => !!inside, cutscene, keysBlocked: () => runner.busy,
    toast: (t, ms) => hud.toast(t, ms, "low"), // DECLUTTER: "View: …" feedback never queues
  });
  rigsRef = rigs;
  // MOVEMENT FEEL (feel/juice.ts, ?nojuice): jump whoosh, landing thud / dust / dip / buzz
  setupJuice({ player, camera, audio: () => extras.audio.fxBus(), motion: () => (rigs.reduced ? 0 : rigs.motion) });
  // AIR RUSH (feel/rush.ts, ?norush): moving-air sound on the scooter / the glider, by speed (not a wind bed)
  setupRush({
    audio: () => extras.audio.fxBus(),
    speed: () => {
      if (inside || runner.busy || player.frozen) return 0;
      const glide = !!gorgeRef?.gliding, v = player.vel;
      if (!(glide || player.input.scooter)) return 0;
      return glide ? v.length() : Math.hypot(v.x, v.z);
    },
  });
  // GORGE MODE (moves/gorge.ts, §f): off by default; open play only — never in Story Mode, challenges or indoors.
  // The open world has it (no account needed).
  const inChallenge = () => !!(challenge.debug.state() as { live?: unknown }).live;
  const gorgeWhy = () => extras.story.active ? "Gorge mode is off in Story Mode." : inChallenge() ? "Gorge mode is off during a challenge." : "";
  const gorgeNote = () => (extras.story.active ? "Off in Story Mode — it's part of the open world (Settings → Play → Switch to open world)." : "");
  const gorge = new GorgeMoves({
    allowed: () => !gorgeWhy() && !inside && !transit && !runner.busy && !player.frozen && !player.auto && !player.sit && !cutscene(),
    whyNot: () => gorgeWhy() || (inside ? "Gorge moves work outdoors." : ""),
    toast: (t, ms, why) => hud.toast(t, ms, why ? "normal" : "low"),
    floorAt: (x, z, y) => world.floorAt(x, z, y), collide: (q, r) => world.collideAt(q, r),
    railBetween: (x0, z0, x1, z1, y) => world.railBetween(x0, z0, x1, z1, y),
  });
  player.moves = gorge;
  gorgeRef = gorge;
  net.onCount = (n) => hud.setOnline(n);
  net.onSay = (name, text) => hud.toast(`${name}: ${text}`);
  // Both modes join the game server: Story with its account token, open world anonymously (never a token — mode.ts)
  net.connect({ token: openWorld ? undefined : session.token, name: session.anonName, look })
    .then(() => { track("world_joined"); }) // DECLUTTER: no welcome toast (the online count says it)
    .catch(() => hud.toast("Multiplayer is offline right now — exploring solo."));

  // ── doors: walk in, walk out (E still works). A short fade covers the cut; position, facing and speed carry over. ──
  const fade = new Fade();
  const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const fwd = (ry: number, k: number) => new THREE.Vector3(-Math.sin(ry) * k, 0, -Math.cos(ry) * k);
  let lastPlace = "";
  let transit = false;      // a door transition is running
  let veiled = false;       // the door fade is fully dark: the loop skips drawing
  /** Lift the veil only once a fresh frame (the new room) has been drawn under it. */
  const unveil = () => { veiled = false; return Promise.race([frameSlot(), new Promise<void>((r) => setTimeout(r, 1500))]); };
  let doorArmed = false;    // a door only fires after you've stepped clear of one (no in/out loops)
  let exitArmed = false;
  let outdoorDist = input.dist;
  const CAM_NEAR = camera.near, CAM_FAR = camera.far;

  // ── placement + facing: every spawn / travel / teleport / door lands you looking somewhere useful ──
  /** A building's main door (its outward normal), else its main surveyed entrance pointing away from its centre. */
  function mainDoor(b: Building): { x: number; z: number; nx: number; nz: number } {
    const ds = B.doorsOf(b), d = usableDoor(spotHost(), ds, b.entrances, b.rec.ring); // DESTINATIONS: the same door far and near (one that opens onto open ground)
    if (d) return d;
    const e = b.entrances.find((q) => q.main) ?? b.entrances[0] ?? { x: b.cx + b.radius, z: b.cz };
    const dx = e.x - b.cx, dz = e.z - b.cz, m = Math.hypot(dx, dz) || 1;
    return { x: e.x, z: e.z, nx: dx / m, nz: dz / m };
  }
  /** Where to stand to arrive at building b: 4 m out from its main door, looking at it. */
  function landingAt(b: Building) {
    const v = venueSpot(b.rec.fac); if (v) return { x: v.x, z: v.z, fx: v.fx, fz: v.fz }; // DESTINATIONS: a venue's spot (Schoellkopf: the field)
    // no surveyed entrance and the near model not built yet: its real door isn't known (mainDoor would guess the
    // footprint's east side — the Haunted House), so build it now, before you land
    if (!b.entrances.length && !b.near) B.ensureNear(b);
    const d = mainDoor(b);
    return { x: d.x + d.nx * 4, z: d.z + d.nz * 4, fx: d.x, fz: d.z };
  }
  /** A clear spot ~2.2 m from point (x, z) (an activity marker, a mission goal), on the side you are coming from:
   *  inside an activity marker's 3.4 m "Play" prompt radius (activities/markers.ts nearest(…, 3.4)), so it shows at once. */
  function approach(x: number, z: number): { x: number; z: number } {
    // DESTINATIONS (story/targets.ts): ~3 m from it on open ground, on the side away from its building, facing it,
    // with the camera's view of it clear and off any other minigame's "Play" ring
    const nb = B.nearest(x, z, 30), from = nb ? { x: x + (x - nb.cx), z: z + (z - nb.cz) } : { x: player.pos.x, z: player.pos.z };
    const s = standSpot(spotHost()!, x, z, { from, avoid: markerAvoid(allActs.map((a) => a.venue.marker), x, z) });
    return { x: s.x, z: s.z };
  }
  /**
   * Which way to look after arriving outdoors at (x, z): the objective (marker / story pin / mission goal) when it is
   * within 250 m (and, for travel to a chosen destination, at that destination); else the destination itself (a
   * building's door, an activity marker); else the nearest building's main door within 60 m; else null (keep).
   */
  function arrivalHeading(x: number, z: number, dest?: { x: number; z: number } | null): number | null {
    const o = objective();
    if (o && !o.indoor) {
      const d = Math.hypot(o.x - x, o.z - z);
      if (d > 1.5 && d < 250 && (!dest || Math.hypot(o.x - dest.x, o.z - dest.z) < 40)) return headingTo(o.x - x, o.z - z);
    }
    if (dest && Math.hypot(dest.x - x, dest.z - z) > 0.5) return headingTo(dest.x - x, dest.z - z);
    const b = B.nearest(x, z, 60);
    if (b) { const d = mainDoor(b); if (Math.hypot(d.x - x, d.z - z) > 1.5) return headingTo(d.x - x, d.z - z); }
    return null;
  }
  /** The shared outdoor teleport: out of any interior, onto the ground at (x, z), facing arrivalHeading, camera snapped. */
  function arrive(x: number, z: number, dest?: { x: number; z: number } | null) {
    waterfallTeleported(); // WATERFALL RUN: fast travel / any teleport voids a run in progress
    if (inside) exitInterior();
    // DESTINATIONS: never arrive inside a building's footprint (a place pin at its centre): that stood you on its roof
    // plate, e.g. the Johnson Museum's 34 m roof ("floating" on the "5th floor") — land 4 m out from its main door instead
    const inB = B.nearest(x, z, 0.01);
    if (inB && inB.solid && inB.rec.kind !== "bridge" && inB.walkTop === null && pointInRing(x, z, inB.rec.ring)) { const l = landingAt(inB); x = l.x; z = l.z; }
    player.spawn(x, z, 999); player.vel.set(0, 0, 0);
    const h = arrivalHeading(x, z, dest);
    player.face(h ?? player.ry, Math.min(Math.max(input.pitch, 0.2), 0.5));
    net.teleport(player.pos.x, player.pos.y, player.pos.z);
  }
  /** Indoors, on entering a room: toward the objective's indoor pin (hotspot / exit) when there is one, else the
   *  room's spawn heading — unless that looks straight into a wall within 1.6 m, then the most open direction near it. */
  function roomHeading(h: InteriorHandle, cam: RoomCamera): number {
    const o = objective(), P = h.spawn.pos;
    if (o?.indoor && Math.hypot(o.x - P.x, o.z - P.z) > 1) return headingTo(o.x - P.x, o.z - P.z);
    const head = new THREE.Vector3(P.x, P.y + 1.35, P.z), dir = new THREE.Vector3();
    const free = (ry: number) => cam.cast(head, dir.set(-Math.sin(ry), 0, -Math.cos(ry)), 12);
    if (free(h.spawn.ry) >= 1.6) return h.spawn.ry;
    let best = h.spawn.ry, bs = -1;
    for (let k = 0; k < 16; k++) { const ry = h.spawn.ry + (k * Math.PI) / 8, sc = free(ry) * (1.2 - Math.abs(wrapA(ry - h.spawn.ry)) / (Math.PI * 2)); if (sc > bs) { bs = sc; best = ry; } }
    return best;
  }

  async function enterBuilding(b: Building, room?: string, door?: Door | null) {
    if (!interiors || inside || transit) return;
    transit = true;
    performance.mark("gt:enter-start");
    warmFor = null; // a prewarm still drawing stops here (the room it warms may be the one entered: finished below)
    prompts.clear();
    const name = b.facts?.short ?? b.facts?.name ?? prettify(b.rec.name);
    const carry = door ? Math.max(3, Math.min(player.speed, SPEED.IN_JOG)) : 0;
    const outPos = player.pos.clone(), outRy = player.ry;
    if (door) player.auto = new THREE.Vector3(-door.nx, 0, -door.nz).multiplyScalar(Math.max(3, Math.min(player.speed, 7)));
    try {
      await fade.to(1, door ? 170 : 220, name);
      // the veil is down: hold still while the room bakes (the first entry also fetches material photos); nothing is
      // drawn under it, so the bake and the GPU warm-up get the whole machine
      player.auto = null; player.frozen = true; player.vel.set(0, 0, 0); veiled = true;
      const h = await interiors.enter(b.rec, b.style, b.facts, room, door ? { x: door.x, z: door.z } : { x: outPos.x, z: outPos.z }); // the door used picks the real entrance
      performance.mark("gt:enter-baked");
      // programs, pipelines and uploads under the veil, not on the first frame inside (already done if it was prewarmed)
      const warm = async () => { if (!(await (warmedRooms.get(h.scene) ?? false))) await warmGpu(renderer, h.scene, camera); };
      await Promise.all([warm(), renderer.compileAsync(avatar.root, camera, h.scene)]).catch(() => {});
      performance.mark("gt:enter-warmed");
      player.frozen = false;
      const cam = new RoomCamera(h.scene, h.space as WalkSpace & { has?(x: number, z: number): boolean }, h.spawn.pos);
      const back = new RoomBackdrop(h.scene);
      inside = { h, b, outPos, outRy, door: door ?? null, cam, back };
      net.holdAt = inside.outPos;
      activeScene = h.scene;
      scene.remove(avatar.root); h.scene.add(avatar.root);
      player.space = h.space; player.indoor = true; player.camClip = cam.clip; input.setScooterAllowed(false);
      camera.near = 0.08; camera.far = 4000; camera.updateProjectionMatrix();
      outdoorDist = input.dist;
      input.setZoomRange(cam.min, cam.max, Math.min(outdoorDist, cam.max * 0.9), 0.85);
      player.indoorFov = cam.fov;
      // into the room (or toward the objective's pin), camera straight behind: no carried-over outdoor camera angle
      player.pos.copy(h.spawn.pos); player.face(roomHeading(h, cam));
      if (Math.abs(wrapA(player.ry - h.spawn.ry)) < 0.6) player.vel.copy(fwd(player.ry, carry)); // keep walking in
      exitArmed = false;
      hud.setPlace(h.crumbs, h.title);
      track("interior_enter", { place: h.title, via: door ? "door" : "prompt" });
    } catch (e) { console.error("enter failed", e); player.auto = null; player.frozen = false; hud.toast("That door's locked for now.", 3500, "critical"); }
    await unveil();
    await fade.to(0, 240);
    transit = false;
    performance.mark("gt:enter-done");
  }
  async function goRoom(to: string) {
    if (!inside || !interiors || transit) return;
    transit = true;
    await fade.to(1, 180);
    player.frozen = true; veiled = true;
    try {
      const old = inside.h;
      // "@<fac>:<room>": through a door into a connected building (interiors/rooms/links.ts)
      const nb = to.startsWith("@") ? B.byFac.get(to.slice(1, to.indexOf(":")))?.[0] ?? null : null;
      const h = nb ? await interiors.enter(nb.rec, nb.style, nb.facts, to.slice(to.indexOf(":") + 1)) : await interiors.enter(inside.b.rec, inside.b.style, inside.b.facts, to);
      if (nb) { // now inside the other building: its own door is the way out
        const e = nb.entrances.find((q) => q.main) ?? nb.entrances[0];
        inside.b = nb; inside.door = null; inside.outPos.set(e?.x ?? nb.cx, inside.outPos.y, e?.z ?? nb.cz);
      }
      old.scene.remove(avatar.root); h.scene.add(avatar.root); inside.cam.dispose(); inside.back.dispose(); old.dispose();
      const cam = new RoomCamera(h.scene, h.space as WalkSpace & { has?(x: number, z: number): boolean }, h.spawn.pos);
      inside.h = h; inside.cam = cam; inside.back = new RoomBackdrop(h.scene);
      activeScene = h.scene; player.space = h.space; player.camClip = cam.clip;
      input.setZoomRange(cam.min, cam.max, Math.min(input.dist, cam.max * 0.9), 0.85);
      player.indoorFov = cam.fov;
      player.pos.copy(h.spawn.pos); player.vel.set(0, 0, 0); player.face(roomHeading(h, cam));
      exitArmed = false;
      hud.setPlace(h.crumbs, h.title);
    } catch (e) { console.error("room failed", e); }
    player.frozen = false;
    await unveil();
    await fade.to(0, 220);
    transit = false;
  }
  /** Back outside at once (map travel, teleports): on the doorstep you came in by, facing out. */
  function exitInterior(carry = 0, out?: { x: number; z: number }) {
    if (!inside) return;
    const { h, outPos, outRy, cam, back } = inside;
    if (out) outPos.set(out.x, outPos.y, out.z); // an exit to a particular real door
    const d = (out ? null : inside.door) ?? B.doorNear(outPos.x, outPos.z, 6);
    h.scene.remove(avatar.root); scene.add(avatar.root); cam.dispose(); back.dispose(); h.dispose();
    activeScene = scene; player.space = world; player.indoor = false; player.camClip = null; player.auto = null; input.setScooterAllowed(true);
    camera.near = CAM_NEAR; camera.far = CAM_FAR; camera.updateProjectionMatrix();
    input.setZoomRange(...(rigsRef?.spec.zoom ?? [3, 40]), outdoorDist); // the camera rig's outdoor zoom range
    // out of the door, camera behind; toward the objective instead when it lies roughly ahead (not back through
    // the building you just left)
    let out0: number;
    if (d) {
      const x = d.x + d.nx * 1.05, z = d.z + d.nz * 1.05;
      player.pos.set(x, world.floorAt(x, z, d.y + 1.5), z); out0 = headingTo(d.nx, d.nz);
    } else { player.pos.copy(outPos); out0 = outRy + Math.PI; }
    const o = objective();
    const toObj = o && !o.indoor && Math.hypot(o.x - player.pos.x, o.z - player.pos.z) > 3 ? headingTo(o.x - player.pos.x, o.z - player.pos.z) : null;
    player.face(toObj != null && Math.abs(wrapA(toObj - out0)) < 1.6 ? toObj : out0);
    if (carry) player.vel.copy(fwd(out0, carry));
    doorArmed = false;
    inside = null; lastPlace = "";
    net.holdAt = null;
    net.teleport(player.pos.x, player.pos.y, player.pos.z);
  }
  /** Walk out through an exit: keep walking, fade, appear on the doorstep still walking. */
  async function walkOut(e?: { pos: THREE.Vector3; out?: { x: number; z: number } }, out = e?.out) {
    if (!inside || transit) return;
    transit = true;
    prompts.clear();
    const carry = Math.max(3, Math.min(player.speed, SPEED.JOG));
    if (e) { const v = new THREE.Vector3(e.pos.x - player.pos.x, 0, e.pos.z - player.pos.z); if (v.lengthSq() > 0.04) player.auto = v.setLength(Math.max(3, Math.min(player.speed, 5))); }
    await fade.to(1, e ? 170 : 220);
    exitInterior(e ? carry : 0, out);
    await fade.to(0, 240);
    transit = false;
  }
  /** Per-frame door triggers: walk into a real doorway → in; walk into the way out → out. */
  function doorway() {
    if (transit || runner.busy || !interiors || player.frozen) return;
    const P = player.pos, v = player.vel;
    if (!inside) {
      const d = B.doorNear(P.x, P.z, 2.4);
      if (!d) { doorArmed = true; return; }
      const rx = P.x - d.x, rz = P.z - d.z, along = rx * d.nx + rz * d.nz, lat = Math.abs(-rx * d.nz + rz * d.nx);
      const zone = along < 0.85 && along > -0.7 && lat < d.width / 2 + 0.3 && world.doorAtLevel(d, P.y);
      if (!zone) { if (Math.hypot(rx, rz) > 1.7) doorArmed = true; return; }
      const into = -(v.x * d.nx + v.z * d.nz);
      if (doorArmed && into > 1.5 && d.b.rec.kind !== "bridge") enterBuilding(d.b, undefined, d);
      return;
    }
    let hit: { pos: THREE.Vector3; radius: number; out?: { x: number; z: number } } | null = null, clear = true;
    for (const e of inside.h.exits) {
      if (e.to !== "outside") continue;
      const dist = Math.hypot(e.pos.x - P.x, e.pos.z - P.z);
      if (dist < e.radius + 0.25) clear = false;
      if (dist < e.radius && Math.abs(e.pos.y - P.y) < 2) hit = e;
    }
    if (clear) { exitArmed = true; return; }
    if (!hit || !exitArmed) return;
    const dx = hit.pos.x - P.x, dz = hit.pos.z - P.z, l = Math.hypot(dx, dz);
    const toward = l > 0.45 ? (v.x * dx + v.z * dz) / l : player.speed;
    if (toward > 1.5) walkOut(hit);
  }

  // minimap + waypoints (ui/minimap.ts, ui/waypoint.ts): HUD corner map, map-sheet waypoints, the gold light column
  // SCOOTERS (client/src/scooter/): Open World the free kick scooter; Story Mode e-scooters from stations on real racks,
  // with a battery (?nobattery: no drain)
  const scooters = new Scooters({
    scene, world, player, input, story: () => session.mode === "story", toast: (t, ms, l) => hud.toast(t, ms, l), inside: () => !!inside, busy: () => runner.busy || transit,
    locked: () => { const l = featureLocked("travel"); return l ? l.replace(/^Travel\b/, "Scooters") : null; }, // STORY: the orientation opens scooters with travel
    freeRide: () => !!wfrRef?.running || challenge.wheelsRace(), // activities that lend the free kick scooter
  });
  navHooks.stations = () => scooters.marks();
  setupNav({
    scene, camera, hud, player, online: host.online, objective,
    floorAt: (x, z) => world.floorAt(x, z, 999),
    buildings: () => B.list.filter((b) => b.rec.kind !== "underground" && b.rec.ring?.length > 2).map((b) => ({ ring: b.rec.ring, named: !!b.facts })),
    lake: () => world.backdrop.lake?.rings ?? [],
    riding: () => input.scooter, inside: () => !!inside, busy: () => runner.busy || transit,
    activities: () => allActs.filter((a) => a.venue.marker).map((a) => ({ x: a.venue.marker!.x, z: a.venue.marker!.z, label: a.title })),
    travel: (x, z) => { const l = approach(x, z); arrive(l.x, l.z, { x, z }); },
    route: world, // A7 route-aware guide (ui/route.ts; ?straight)
  });
  // DISCOVERY (A9, ui/discovery.ts; ?nodisc): "Discovered: <area>" stamps, per-area progress on the map, secrets
  const disc = setupDiscovery({ parent: document.querySelector<HTMLElement>(".gt-hud") ?? document.body, sound: () => stinger("discover"), blocked: () => !!inside || runner.busy || transit || cutscene() });
  // WATERFALL RUN (activities/waterfall/run.ts): timer HUD, checkpoints, splits, per-mode bests, payout via the wallet
  wfrRef = new WaterfallRun({
    scene, player, wallet: runner.wallet, floorAt: (x, z, y) => world.floorAt(x, z, y), terrainAt: (x, z) => world.terrain.heightAt(x, z),
    toast: (t, ms, l) => hud.toast(t, ms, l), setBux: (n) => hud.setBux(n), signedIn: () => !!session.profile,
    inside: () => !!inside, busy: () => runner.busy || transit, riding: () => input.scooter, gorgeMoves: () => gorge.used,
    travelTo: (x, z) => { const l = approach(x, z); arrive(l.x, l.z, { x, z }); }, sfx: (k) => runner.sfx.play(k),
    onDone: (a, r, payout) => extras.onActivity(a, r, payout),
  });
  // SETTINGS (ui/settings.ts): every setting in one sheet plus key rebinding (input/keymap.ts). Esc when nothing else is
  // open, Phone → Settings → Open, or the help sheet. Pauses local input; the world keeps running.
  const settings = setupSettings({
    busy: () => runner.busy || transit || cutscene(),
    closeOthers: () => { hud.closePanels(); extras.phone.close(); },
    othersOpen: () => extras.phone.isOpen,
    display: extras.settingsKit.settings, mode: (el, close) => extras.settingsKit.mode(el, close),
    camera: (el) => rigs.renderSettings(el), gorge: (el) => gorge.renderSettings(el, gorgeNote),
    sound: (k) => extras.audio.ui(k),
  });
  extras.settingsKit.setOpenAll(() => settings.open());
  // dev / QA: extra avatars posed in the world (__gt.dummy(look, x, z, ry, anim)) for screenshots and crowd checks
  const dummies: Avatar[] = [];
  const dummy = (l: Partial<Look>, x: number, z: number, ry = 0, anim = 0, name?: string) => {
    const a = new Avatar({ ...DEFAULT_LOOK, ...l }, name); a.root.position.set(x, world.floorAt(x, z, 999), z); a.root.rotation.y = ry; a.anim = anim;
    scene.add(a.root); dummies.push(a); return dummies.length - 1;
  };
  // PHOTO MODE (camera/photocam.ts, ui/photomode.ts): a free camera within 25 m of the player (7 m in a room), kept
  // out of buildings and above the ground by the gameplay camera's own clip; the player stands still meanwhile
  const photoCam = new PhotoCam({
    camera,
    head: (o) => o.set(player.pos.x, player.pos.y + 1.45, player.pos.z),
    clip: (a, b) => {
      if (player.camClip) { player.camClip(a, b); return; }
      world.clipCamera(a, b);
      const g = world.floorAt(b.x, b.z, b.y + 0.3) + 0.35; if (b.y < g) b.y = g; // decks, roofs, steps
    },
    radius: () => (inside ? 7 : 25),
    allowed: () => !runner.busy && !transit && !veiled && !cutscene(),
    // nothing held carries in: the player stops where it stands (keys / stick / jump), the pointer is let go
    begin: () => {
      input.keys.clear(); input.joy.set(0, 0); input.jumpPressed = false; input.jumpTouch = false; input.touchBoost = false;
      if (document.pointerLockElement) document.exitPointerLock?.();
    },
    placed: () => { avatar.firstPerson = false; avatar.setOpacity(1); avatar.showTag(false); }, // whole, no name tag in the shot
  });
  // ── main loop ──
  let last = performance.now(), slowT = 0, envT = 15;
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
    perfFrame(now - last); // P0.7 frame stats (perf.ts)
    last = now;
    rigsRef?.frame(dt); // camera rig blend → Player's CameraRig
    if (!runner.busy) { player.tick(dt); doorway(); }
    scooters.update(dt);
    if (!runner.busy) cameraFx(dt); // landing dip / bump shake on top of the placed camera
    photoCam.frame(dt); // photo mode: the free camera replaces the placed one
    rushTick(dt); // air rush by speed (feel/rush.ts)
    wfrRef?.update(dt); // WATERFALL RUN
    net.tick(dt);
    if (!runner.active || runner.usesWorld) world.update(dt, inside ? inside.outPos : player.pos, camera);
    if (inside && !runner.active) { inside.h.update(dt, world.look); inside.back.update(world.look.night); }
    if (!inside) markers?.update(dt, player.pos, world.look.night);
    if (!runner.busy) extras.update(dt);
    welcome.update(dt);
    challenge.update(dt);
    sit.update(dt);
    for (const d of dummies) d.tick(dt, 0);
    pipe.setNight(inside || (runner.active && !runner.usesWorld) ? 0 : world.look.night);
    if ((envT += dt) > 15) { envT = 0; setClimate(); hud.setClock(gameNow().toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })); }
    if ((slowT += dt) > 0.25 && !runner.busy) { slowT = 0; updateContext(); }
    if (runner.active) runner.frame(dt);
    else if (veiled) { if (slots.length) for (const f of slots.splice(0)) f(); } // under the veil warm-up draws need no frame
    else if (!gpuBusy()) { pipe.render(activeScene, camera, dt); frameDone(); }
    requestAnimationFrame(loop);
  };

  /**
   * Within ~30 m of a door: bake its building's entrance room in idle time (light bake in the worker), then warm its
   * programs / pipelines / buffers a few meshes per frame, so walking in needs no veil wait. Doors of buildings still
   * at far LOD count too (B.doorsOf), so arriving on the scooter finds the room ready.
   */
  let warmFor: Door | null = null, warmBusy = false;
  /** Rooms whose GPU warm-up ran in idle time: resolves true once it finished (false: stopped part way). */
  const warmedRooms = new WeakMap<THREE.Scene, Promise<boolean>>();
  function prewarmNear() {
    if (inside || transit || warmBusy || !interiors?.prewarm || runner.busy) return;
    const P = player.pos;
    // walking / slowing toward a door: anything within 30 m; at sprint / scooter speed only the door about to be reached
    let best: Door | null = null, bd = player.speed > 4.5 ? 18 : 30;
    const seen = new Set<Building>();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of B.around(P.x + i * 24, P.z + j * 24)) if (!seen.has(b)) { seen.add(b); for (const d of B.doorsOf(b)) { const dd = Math.hypot(d.x - P.x, d.z - P.z); if (dd < bd && d.b.rec.kind !== "bridge") { bd = dd; best = d; } } }
    // same room as the one already warm (a near model's door replacing the far-LOD stand-in): nothing to do
    if (!best || best === warmFor || (warmFor && warmFor.b === best.b && Math.hypot(warmFor.x - best.x, warmFor.z - best.z) < 3)) return;
    const b = best.b, at = { x: best.x, z: best.z }, ri = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const mine = best;
    warmBusy = true; warmFor = best;
    const go = () => {
      if (inside || transit) { warmBusy = false; warmFor = null; return; }
      interiors!.prewarm!(b.rec, b.style, b.facts, at)
        .then((h) => {
          if (!h || warmedRooms.has(h.scene)) return;
          // stops once another door is being warmed or a door transition starts (that room may be disposed)
          const dropped = () => warmFor !== mine;
          const p = warmGpu(renderer, h.scene, camera, undefined, { slot: frameSlot, budget: 6, cancelled: dropped }).catch(() => false);
          warmedRooms.set(h.scene, p);
          return p;
        })
        .catch(() => { warmFor = null; })
        .finally(() => { warmBusy = false; performance.mark("gt:prewarmed"); });
    };
    if (ri) ri(go, { timeout: 2000 }); else setTimeout(go, 200);
  }

  // DECLUTTER: prompt candidates, in priority order (one at a time, gated by ui/prompt_gate.ts): (1) on a station scooter
  // by a station with a free dock — dock it; (2) a minigame marker you stand in (or face from its edge); (3) a scooter
  // station or a scooter left about (unless you're at a door); (4) a Story NPC who has something for you, then world
  // prompts (plaques, events, the bus); (5) a building door you are at and facing.
  function updateContext() {
    if (!inside) prewarmNear(); else warmFor = null; // the warmed room was used: warm again after walking out
    const x = player.pos.x, z = player.pos.z;
    if (inside) {
      const h = inside.h;
      const ex = h.exits.find((e) => player.pos.distanceTo(e.pos) < e.radius);
      if (ex) return prompts.offer(ex.label, () => (ex.to === "outside" ? walkOut(undefined, ex.out) : goRoom(ex.to)));
      const hs = h.hotspots.find((s) => player.pos.distanceTo(s.pos) < s.radius);
      if (hs) {
        const key = activityForHotspot(hs.id);
        if (key) {
          if (!actTitles.has(key)) loadActivity(key).then((a) => { if (a) actTitles.set(key, a.title); });
          return prompts.offer(`Play: ${actTitles.get(key) ?? hs.label}`, () => { loadActivity(key).then(playActivity); });
        }
        return prompts.offer(hs.label, () => hud.toast("Coming soon — this activity opens next update."));
      }
      return prompts.offer(null);
    }
    const b = B.nearest(x, z, 40);
    const zone = zoneAt(x, z);
    const title = b ? b.facts?.name ?? prettify(b.rec.name) : zone ? titleCase(zone.name) : "Ithaca";
    const crumbs = zone ? [zone.crumb, ...(b ? [zone.name] : [])] : ["ITHACA"];
    const key = crumbs.join("/") + title;
    if (key !== lastPlace) { lastPlace = key; hud.setPlace(crumbs, title); hud.setFocus(b ? placeById.get(b.rec.id) ?? null : null); }
    { // DISCOVERY: the place the HUD names, rooftops, under a gorge bridge (ui/discovery.ts)
      const y = player.pos.y, t = world.terrain.heightAt(x, z), gr = player.grounded, br = world.bridges;
      const onDeck = !!br && br.deckAt(x, z, y + 0.3, 0.6) > y - 0.6;
      disc.check({ x, y, z, grounded: gr, place: b ? placeById.get(b.rec.id) ?? null : null, terrain: t,
        onRoof: gr && !onDeck && y - t > 4 && onBuilding(x, z), underBridge: gr && !!br && world.nearGorge(x, z) && br.deckAt(x, z, y, 300) > y + 5, byWater: world.edges?.zone(x, z) === 2 });
    }
    // doors: real door from the architecture system, else the footprint edge of a named building
    const bp = scooters.prompt(); // riding: Dock wins over markers and doors; stations after markers and a door you face
    if (bp?.hi) return prompts.offer(bp.text || null, bp.act);
    let mk = markers?.nearest(player.pos, 3.4);
    if (mk && mk.dist > 2.6 && !faces(player.pos, player.ry, mk.activity.venue.marker!.x, mk.activity.venue.marker!.z)) mk = null; // at the ring's edge: only facing in
    if (mk) { const m = mk; return prompts.offer(`Play: ${m.activity.venue.marker?.label || m.activity.title}`, () => playActivity(m.activity)); }
    let door = B.doorNear(x, z, 2.8);
    if (door && doorYields(objective(), allActs.map((q) => q.venue.marker), x, z)) door = null; // DESTINATIONS: the minigame beside it is the objective
    if (door && !faces(player.pos, player.ry, door.x, door.z)) door = null; // walking past / away from a door: no prompt
    const edge = door ? null : B.nearest(x, z, 1.6);
    const near = door?.b ?? (edge && !B.doorsOf(edge).length ? edge : null); // footprint edge only for a building without doors
    // a station's or a left scooter's prompt (hi = false) yields to a door you stand at and face: stations sit by entrances
    if (bp && !(near && interiors && near.rec.kind !== "bridge")) return prompts.offer(bp.text, bp.act);
    // world prompts (plaques, events) are proximity-tight (≤ 2 m), so they win over a nearby door
    if (promptOverride) prompts.offer(promptOverride.text, promptOverride.act);
    else if (near && interiors && near.rec.kind !== "bridge") prompts.offer(`Enter ${near.facts?.short ?? near.facts?.name ?? prettify(near.rec.name)}`, () => enterBuilding(near));
    else prompts.offer(null);
  }
  // P0.7 frame stats: one `perf` event per minute of visible play (?nostat: off); B3 dynamic resolution on the same
  // samples (?nodyn: off)
  initPerf(quality, { base: renderer.getPixelRatio(), set: (dpr) => pipe.setPixelRatio(dpr) });
  loop();
  (window as any).__gt = { world, player, net, hud, hasInteriors: () => !!interiors, photoCam, tp: (x: number, z: number) => { player.pos.set(x, world.floorAt(x, z, 999), z); player.vel.set(0, 0, 0); net.teleport(player.pos.x, player.pos.y, player.pos.z); }, enter: (fac: string) => { const b = B.byFac.get(fac)?.[0]; if (b) return enterBuilding(b); }, room: async (fac: string, room: string) => { if (inside) exitInterior(); const b = B.byFac.get(fac)?.[0]; if (b) await enterBuilding(b, room); }, goRoom: (to: string) => goRoom(to), camera, roomCam: () => inside?.cam ?? null, objective, host, markerNear: (r: number) => markers?.nearest(player.pos, r)?.activity.key ?? null, markerSpots: () => allActs.filter((a) => a.venue.marker).map((a) => ({ key: a.key, x: a.venue.marker!.x, z: a.venue.marker!.z })), travelTo: (x: number, z: number) => { const l = approach(x, z); arrive(l.x, l.z, { x, z }); }, warmed: () => warmFor?.b.rec.id ?? null, enterDoor: (fac: string) => { const b = B.byFac.get(fac)?.[0], ds = b ? B.doorsOf(b) : [], d = b ? mainDoorOf(ds, b.entrances) : undefined; if (b) return enterBuilding(b, undefined, d ?? null); }, exit: () => walkOut(), doors: () => ({ transit, doorArmed, exitArmed }), runner, sit, dummy, dummies, Avatar, seats: () => inside?.h.seats ?? [], hotspots: () => inside?.h.hotspots ?? [], exits: () => inside?.h.exits ?? [], inside: () => (inside ? { fac: inside.b.rec.fac, id: inside.h.id, title: inside.h.title, spawnRy: inside.h.spawn.ry } : null), play: (key: string) => loadActivity(key).then(playActivity), prompts, extras, onboard, rigs, gorge, gorgeGate: () => ({ allowed: !gorgeWhy(), why: gorgeWhy() }), mode: session.mode };
  (window as any).__gt.scooters = scooters; // QA: scripts/qa/scooter_stations.cjs
  (window as any).__gt.wfr = wfrRef; // WATERFALL RUN (QA: scripts/qa/waterfall_run.cjs)
  if (import.meta.env.DEV || import.meta.env.MODE === "qa") { (window as any).__gt.feel = juiceDebug; (window as any).__gt.rush = rushDebug; (window as any).__gt.look = lookSettings; (window as any).__gt.welcome = welcome; } // QA: scripts/qa/feel_fx.cjs
  (window as any).__gt.settings = settings; // SETTINGS (QA: scripts/qa/settings.cjs)
  (window as any).__gt.title = title; // TITLE FLYOVER (QA: scripts/qa/title.cjs)
}

function kindOf(b: Building): string {
  const n = `${b.facts?.use ?? ""} ${b.facts?.name ?? ""} ${b.style?.archetype ?? ""}`.toLowerCase();
  if (/dining|café|cafe|eatery|food|dairy bar|bagel/.test(n)) return "dining";
  if (/residen|dorm|house|hall.*(students live)|townhouse|apartment/.test(n) && !/opera|museum/.test(n)) return "residence";
  if (/arena|athlet|rink|stadium|gym|field|pool|fitness|wrestling|track/.test(n)) return "athletics";
  if (/library/.test(n)) return "library";
  if (/tower|chapel|museum|statue|bridge/.test(n)) return "landmark";
  return "academic";
}
function titleCase(s: string) { return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()); }
// Facilities names are terse inventory labels ("Bridge Olin Hall Foot", "Bridge Rr Over Cascadilla Crk"): expand
// abbreviations and turn "Bridge X …" into a readable "X Bridge"/"X Footbridge".
const ABBR: [RegExp, string][] = [[/\bCrk\b/gi, "Creek"], [/\bFt\b/gi, "Foot"], [/\bStne\b/gi, "Stone"], [/\bRr\b/gi, "Railroad"], [/\bTrngl\b/gi, "Triangle"],
  [/\bU Ave\b/gi, "University Ave"], [/Underpss\b/gi, " Underpass"], [/\bWt\b/gi, "Water"], [/\bHEB\b/g, "HEB"], [/\bBldg\b/gi, "Building"], [/\bLab\b/g, "Lab"]];
function prettify(s: string | null | undefined) {
  if (!s) return "Campus building";
  let t = s.replace(/\s+/g, " ").trim();
  for (const [re, r] of ABBR) t = t.replace(re, r);
  const m = /^Bridge (.+?)( Foot| Pedestrian)?$/i.exec(t);
  if (m) t = `${m[1].replace(/\s+/g, " ").trim()} ${m[2] ? "Footbridge" : "Bridge"}`;
  return titleCase(t.replace(/\s+/g, " "));
}

boot().catch((e) => {
  console.error(e);
  document.getElementById("ui")!.innerHTML = `<div class="landing"><div class="landing-card"><h1>Gorge Town</h1><p>Something broke loading campus. Refresh to try again.</p></div></div>`;
});

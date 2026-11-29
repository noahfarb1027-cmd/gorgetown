import "./world/earlyload"; // first: the campus downloads start before anything else is evaluated (world/prefetch.ts)
import * as THREE from "three";
import { World } from "./world/world";
import { gameNow } from "./world/sky";
import type { Building, Door } from "./world/buildings";
import { makeRenderer, Pipeline, pickQuality } from "./post";
import { warmGpu } from "./gpuwarm";
import { Avatar } from "./avatar";
import { setupSit } from "./sit";
import { weatherNow } from "./world/life/data";
import { Input, Player, SPEED, type WalkSpace } from "./player";
import { Fade, RoomBackdrop, RoomCamera } from "./doorway";
import { Net } from "./net";
import { runLanding, createHud, type Hud, type HudHost, type PlaceEntry, type Session } from "./ui/index";
import { initAnalytics, track } from "./analytics";
import { DEFAULT_LOOK, GAME, type Look } from "../../shared/config";
import { createRunner } from "./activities/runner";
import { createMarkers, type Markers } from "./activities/markers";
import { activityForHotspot, exteriorActivities, loadActivity, loadAll } from "./activities/registry";
import { setupExtras } from "./extras";
import { shouldPlayIntro, flyIn } from "./intro";
import { setupOnboarding } from "./ui/onboarding";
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
  const attractPose = () => {
    const t = shotMode ? 0 : orbitT, a = 3.6 + 0.045 * (t < 4 ? (t * t) / 8 : t - 2);
    camera.position.set(tx + Math.cos(a) * 190, ty + 70, tz + Math.sin(a) * 190);
    camera.lookAt(tx, ty + 28, tz);
    focus.set(tx + Math.cos(a) * 80, ty, tz + Math.sin(a) * 80);
  };
  const attractLoop = (now = performance.now()) => {
    if (!attract) return;
    requestAnimationFrame(attractLoop);
    // ~30 fps is plenty for a slow orbit and leaves the main thread free for typing on the card
    if (now - lastA < 30 || gpuBusy()) return;
    const dt = Math.min(0.05, (now - lastA) / 1000); lastA = now;
    if (revealed) orbitT += dt;
    attractPose();
    world.update(dt, focus, camera);
    pipe.setNight(world.look.night);
    pipe.render(scene, camera, dt);
    frameDone();
  };
  // Behind the card, before the 3D is shown: compile every material in parallel (KHR_parallel_shader_compile),
  // then draw one frame while the canvas is still transparent so its GPU uploads don't stall a visible frame.
  const frame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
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

  // ── player ──
  let savedLook: Partial<Look> = {}; try { savedLook = JSON.parse(localStorage.getItem("gt_look") ?? "{}"); } catch { /* ignore */ }
  const look: Look = { ...DEFAULT_LOOK, ...savedLook, ...((session.profile?.look as Partial<Look>) ?? {}) };
  const setClimate = () => { const w = weatherNow(world); Object.assign(Avatar.climate, { warm: w.tempC >= 18, tempC: w.tempC, raining: w.raining, snowing: w.snowing }); };
  setClimate(); // "auto" bottoms: shorts in warm weather; interior NPCs dress for it too (re-checked every 15 s)
  const avatar = new Avatar(look, session.name, !!session.guestName);
  scene.add(avatar.root);
  const input = new Input(canvas);
  const player = new Player(world, input, camera, avatar);
  const arts = zones.find((z) => z.name === "ARTS QUAD") ?? { x: 0, z: 0 };
  const start = new URLSearchParams(location.search).get("at");
  const sb = start ? B.byFac.get(start)?.[0] ?? B.find(start) : null;
  player.spawn((sb?.cx ?? arts.x) + (sb ? sb.radius + 8 : (Math.random() - 0.5) * 12), sb?.cz ?? arts.z + (Math.random() - 0.5) * 12);
  input.yaw = Math.PI;
  if (shouldPlayIntro() && tower) {
    const P = player.pos, endPos = new THREE.Vector3(P.x, P.y + 1.35 + Math.sin(input.pitch) * input.dist, P.z - Math.cos(input.pitch) * input.dist);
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
      if (inside) exitInterior();
      player.spawn(b.cx + b.radius + 6, b.cz); player.vel.set(0, 0, 0);
      net.teleport(player.pos.x, player.pos.y, player.pos.z);
      track("place_goto", { place: p.name });
    },
    photograph: async () => { pipe.render(activeScene, camera, 0); return await new Promise((r) => renderer.domElement.toBlob((bl) => r(bl), "image/jpeg", 0.92)); },
    map: world.backdrop.mapImage,
    emote: (e) => { net.send("emote", e); avatar.emote = e; setTimeout(() => (avatar.emote = ""), 3000); },
    say: (t) => net.send("say", t),
    online: () => [...net.remotes.values()].map((r) => ({ name: r.name, x: r.avatar.root.position.x, z: r.avatar.root.position.z })),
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
    worldStage: { scene, terrainHeight: (x, z) => world.terrain.heightAt(x, z), floorAt: (x, z, y) => world.floorAt(x, z, y) },
    render: (s, c, dt) => pipe.render(s, c, dt),
    name: session.name, referral: session.profile?.referral_code ?? null,
    onOutcome: (_a, _r, o) => { lastOutcome = o; if (o.balance != null && (!o.preview || !session.profile)) hud.setBux(o.balance); },
  });
  if (!session.profile) { const pb = runner.wallet.previewBalance(); if (pb) hud.setBux(pb); }
  let markers: Markers | null = null;
  document.fonts.ready.then(() => exteriorActivities()).then((acts) => { if (acts.length) markers = createMarkers(scene, acts, (x, z) => world.terrain.heightAt(x, z)); }).catch((e) => console.warn("activity markers", e));
  async function playActivity(a: Activity | null) {
    if (!a || runner.busy) return;
    hud.setPrompt(null); hud.closePanels();
    player.vel.set(0, 0, 0);
    lastOutcome = null;
    const r = await runner.run(a);
    const o = lastOutcome as { payout: number; preview: boolean } | null;
    if (r && o && o.payout > 0) hud.toast(`+${o.payout} ${GAME.currency}${o.preview ? " (preview)" : ""} from ${a.title}`);
    if (r) extras.onActivity(a, r, o?.payout ?? 0);
  }

  // ── open-world layer (collectibles, events, missions, rank, phone, creator, audio) ──
  let allActs: Activity[] = [];
  loadAll().then((a) => (allActs = a)).catch(() => {});
  let promptOverride: { text: string; act?: () => void } | null = null;
  const extras = setupExtras({
    world, scene, player, net, hud, quality,
    activities: () => allActs,
    bestOf: (key) => { try { const v = JSON.parse(localStorage.getItem("gt.preview.v1") ?? "null"); const runs = v?.runs?.[key] as { s: number }[] | undefined; return runs?.length ? Math.max(...runs.map((q) => q.s)) : null; } catch { return null; } },
    online: () => !!session.token,
    isInside: () => !!inside,
    insideFac: () => inside?.b.rec.fac ?? null,
    interiorScene: () => inside?.h.scene ?? null, // audio: indoor footstep surfaces
    teleport: (x, z) => { if (inside) exitInterior(); player.pos.set(x, world.floorAt(x, z, 999), z); player.vel.set(0, 0, 0); net.teleport(player.pos.x, player.pos.y, player.pos.z); },
    setPromptOverride: (text, act) => { promptOverride = text ? { text, act } : null; },
    // dorm rooms (SPECS §10): enter a building's room directly (your room, a friend's room); null = back outside
    enterRoom: async (fac, room) => { if (inside) exitInterior(); const b = fac ? B.byFac.get(fac)?.[0] : null; if (b) await enterBuilding(b, room); },
    look, setLook: (l) => { Object.assign(look, l); avatar.setLook(look); net.send("look", look); try { localStorage.setItem("gt_look", JSON.stringify(look)); } catch { /* ignore */ } },
  });
  // first-session "First Week" trail + controls hint (free roam, first-time players only) — client/src/ui/onboarding.ts
  const onboard = setupOnboarding({ camera, world, hud, player, input, runner, story: extras.story, activities: () => allActs, inside: () => !!inside });
  // sitting (C): benches, interior seats, steps / ledges, grass — client/src/sit.ts
  const sit = setupSit({
    player, world, isInside: () => !!inside, interiorSeats: () => inside?.h.seats ?? null,
    busy: () => runner.busy || transit || player.frozen, seatTaken: (x, z) => extras.life?.seatTaken(x, z) ?? false,
  });
  net.onCount = (n) => hud.setOnline(n);
  net.onSay = (name, text) => hud.toast(`${name}: ${text}`);
  net.connect({ token: session.token, guestName: session.guestName, look })
    .then(() => { track("world_joined"); hud.toast("You're on campus. Everyone you see is a real player."); })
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

  async function enterBuilding(b: Building, room?: string, door?: Door | null) {
    if (!interiors || inside || transit) return;
    transit = true;
    performance.mark("gt:enter-start");
    warmFor = null; // a prewarm still drawing stops here (the room it warms may be the one entered: finished below)
    hud.setPrompt(null);
    const name = b.facts?.short ?? b.facts?.name ?? prettify(b.rec.name);
    const rel = door ? wrapA(input.yaw - player.ry) : 0, carry = door ? Math.max(3, Math.min(player.speed, SPEED.IN_JOG)) : 0;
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
      input.setZoomRange(cam.min, cam.max, Math.min(outdoorDist, cam.max * 0.85), 0.8);
      input.pitch = Math.min(input.pitch, 0.42);
      player.pos.copy(h.spawn.pos); player.ry = h.spawn.ry; player.vel.copy(fwd(h.spawn.ry, carry)); input.yaw = h.spawn.ry + rel;
      player.snapCamera();
      exitArmed = false;
      hud.setPlace(h.crumbs, h.title);
      track("interior_enter", { place: h.title, via: door ? "door" : "prompt" });
    } catch (e) { console.error("enter failed", e); player.auto = null; player.frozen = false; hud.toast("That door's locked for now."); }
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
      input.setZoomRange(cam.min, cam.max, Math.min(input.dist, cam.max * 0.85), 0.8);
      player.pos.copy(h.spawn.pos); player.vel.set(0, 0, 0); player.ry = h.spawn.ry; input.yaw = h.spawn.ry;
      player.snapCamera(); exitArmed = false;
      hud.setPlace(h.crumbs, h.title);
    } catch (e) { console.error("room failed", e); }
    player.frozen = false;
    await unveil();
    await fade.to(0, 220);
    transit = false;
  }
  /** Back outside at once (map travel, teleports): on the doorstep you came in by, facing out. */
  function exitInterior(carry = 0, rel = 0, out?: { x: number; z: number }) {
    if (!inside) return;
    const { h, outPos, outRy, cam, back } = inside;
    if (out) outPos.set(out.x, outPos.y, out.z); // an exit to a particular real door
    const d = (out ? null : inside.door) ?? B.doorNear(outPos.x, outPos.z, 6);
    h.scene.remove(avatar.root); scene.add(avatar.root); cam.dispose(); back.dispose(); h.dispose();
    activeScene = scene; player.space = world; player.indoor = false; player.camClip = null; player.auto = null; input.setScooterAllowed(true);
    camera.near = CAM_NEAR; camera.far = CAM_FAR; camera.updateProjectionMatrix();
    input.setZoomRange(3, 40, outdoorDist);
    if (d) {
      const x = d.x + d.nx * 1.05, z = d.z + d.nz * 1.05;
      player.pos.set(x, world.floorAt(x, z, d.y + 1.5), z); player.ry = Math.atan2(-d.nx, -d.nz);
    } else { player.pos.copy(outPos); player.ry = outRy + Math.PI; }
    player.vel.copy(fwd(player.ry, carry)); input.yaw = player.ry + rel;
    player.snapCamera();
    doorArmed = false;
    inside = null; lastPlace = "";
    net.holdAt = null;
    net.teleport(player.pos.x, player.pos.y, player.pos.z);
  }
  /** Walk out through an exit: keep walking, fade, appear on the doorstep still walking. */
  async function walkOut(e?: { pos: THREE.Vector3; out?: { x: number; z: number } }, out = e?.out) {
    if (!inside || transit) return;
    transit = true;
    hud.setPrompt(null);
    const rel = wrapA(input.yaw - player.ry), carry = Math.max(3, Math.min(player.speed, SPEED.JOG));
    if (e) { const v = new THREE.Vector3(e.pos.x - player.pos.x, 0, e.pos.z - player.pos.z); if (v.lengthSq() > 0.04) player.auto = v.setLength(Math.max(3, Math.min(player.speed, 5))); }
    await fade.to(1, e ? 170 : 220);
    exitInterior(e ? carry : 0, e ? rel : 0, out);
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
      const zone = along < 0.85 && along > -0.7 && lat < d.width / 2 + 0.3 && Math.abs(P.y - d.y) < 1.3;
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

  // dev / QA: extra avatars posed in the world (__gt.dummy(look, x, z, ry, anim)) for screenshots and crowd checks
  const dummies: Avatar[] = [];
  const dummy = (l: Partial<Look>, x: number, z: number, ry = 0, anim = 0, name?: string) => {
    const a = new Avatar({ ...DEFAULT_LOOK, ...l }, name); a.root.position.set(x, world.floorAt(x, z, 999), z); a.root.rotation.y = ry; a.anim = anim;
    scene.add(a.root); dummies.push(a); return dummies.length - 1;
  };
  // ── main loop ──
  let last = performance.now(), slowT = 0, envT = 15;
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!runner.busy) { player.tick(dt); doorway(); }
    net.tick(dt);
    if (!runner.active || runner.usesWorld) world.update(dt, inside ? inside.outPos : player.pos, camera);
    if (inside && !runner.active) { inside.h.update(dt, world.look); inside.back.update(world.look.night); }
    if (!inside) markers?.update(dt, player.pos, world.look.night);
    if (!runner.busy) extras.update(dt);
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

  function updateContext() {
    if (!inside) prewarmNear(); else warmFor = null; // the warmed room was used: warm again after walking out
    const x = player.pos.x, z = player.pos.z;
    if (inside) {
      const h = inside.h;
      const ex = h.exits.find((e) => player.pos.distanceTo(e.pos) < e.radius);
      if (ex) return hud.setPrompt(ex.label, () => (ex.to === "outside" ? walkOut(undefined, ex.out) : goRoom(ex.to)));
      const hs = h.hotspots.find((s) => player.pos.distanceTo(s.pos) < s.radius);
      if (hs) {
        const key = activityForHotspot(hs.id);
        if (key) {
          if (!actTitles.has(key)) loadActivity(key).then((a) => { if (a) actTitles.set(key, a.title); });
          return hud.setPrompt(`Play: ${actTitles.get(key) ?? hs.label}`, () => { loadActivity(key).then(playActivity); });
        }
        return hud.setPrompt(hs.label, () => hud.toast("Coming soon — this activity opens next update."));
      }
      return hud.setPrompt(null);
    }
    const b = B.nearest(x, z, 40);
    const zone = zoneAt(x, z);
    const title = b ? b.facts?.name ?? prettify(b.rec.name) : zone ? titleCase(zone.name) : "Ithaca";
    const crumbs = zone ? [zone.crumb, ...(b ? [zone.name] : [])] : ["ITHACA"];
    const key = crumbs.join("/") + title;
    if (key !== lastPlace) { lastPlace = key; hud.setPlace(crumbs, title); hud.setFocus(b ? placeById.get(b.rec.id) ?? null : null); }
    // doors: real door from the architecture system, else the footprint edge of a named building
    const mk = markers?.nearest(player.pos, 3.4);
    if (mk) return hud.setPrompt(`Play: ${mk.activity.venue.marker?.label || mk.activity.title}`, () => playActivity(mk.activity));
    const door = B.doorNear(x, z, 2.8);
    const near = door?.b ?? (B.nearest(x, z, 1.6));
    // world prompts (plaques, events) are proximity-tight (≤ 2 m), so they win over a nearby door
    if (promptOverride) hud.setPrompt(promptOverride.text, promptOverride.act);
    else if (near && interiors && near.rec.kind !== "bridge") hud.setPrompt(`Enter ${near.facts?.short ?? near.facts?.name ?? prettify(near.rec.name)}`, () => enterBuilding(near));
    else hud.setPrompt(null);
  }
  loop();
  (window as any).__gt = { world, player, net, hud, hasInteriors: () => !!interiors, tp: (x: number, z: number) => { player.pos.set(x, world.floorAt(x, z, 999), z); player.vel.set(0, 0, 0); net.teleport(player.pos.x, player.pos.y, player.pos.z); }, enter: (fac: string) => { const b = B.byFac.get(fac)?.[0]; if (b) return enterBuilding(b); }, warmed: () => warmFor?.b.rec.id ?? null, enterDoor: (fac: string) => { const b = B.byFac.get(fac)?.[0], ds = b ? B.doorsOf(b) : [], d = ds.find((q) => q.main) ?? ds[0]; if (b) return enterBuilding(b, undefined, d ?? null); }, exit: () => walkOut(), doors: () => ({ transit, doorArmed, exitArmed }), runner, sit, dummy, dummies, Avatar, seats: () => inside?.h.seats ?? [], hotspots: () => inside?.h.hotspots ?? [], exits: () => inside?.h.exits ?? [], inside: () => (inside ? { fac: inside.b.rec.fac, id: inside.h.id, title: inside.h.title } : null), play: (key: string) => loadActivity(key).then(playActivity), extras, onboard };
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

import * as THREE from "three";
import { World } from "./world/world";
import { gameNow } from "./world/sky";
import type { Building } from "./world/buildings";
import { makeRenderer, Pipeline, pickQuality } from "./post";
import { Avatar } from "./avatar";
import { Input, Player, type WalkSpace } from "./player";
import { Net } from "./net";
import { runLanding, createHud, type Hud, type HudHost, type PlaceEntry, type Session } from "./ui/index";
import { initAnalytics, track } from "./analytics";
import { DEFAULT_LOOK, GAME, type Look } from "../../shared/config";
import { createRunner } from "./activities/runner";
import { createMarkers, type Markers } from "./activities/markers";
import { activityForHotspot, exteriorActivities, loadActivity, loadAll } from "./activities/registry";
import { setupExtras } from "./extras";
import { shouldPlayIntro, flyIn } from "./intro";
import type { Activity } from "./activities/types";

interface InteriorHandle {
  id: string; title: string; crumbs: string[]; scene: THREE.Scene; space: WalkSpace;
  spawn: { pos: THREE.Vector3; ry: number };
  exits: { pos: THREE.Vector3; radius: number; label: string; to: string }[];
  hotspots: { id: string; pos: THREE.Vector3; radius: number; label: string }[];
  update(dt: number, look: unknown): void; dispose(): void;
}
interface Interiors { enter(rec: unknown, style: unknown, facts: unknown, room?: string): Promise<InteriorHandle> }
const interiorMods = import.meta.glob("./interiors/index.ts");

initAnalytics();
const quality = pickQuality();
const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = makeRenderer(canvas, quality);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.25, 30000);
const world = new World(scene, renderer, quality);
const pipe = new Pipeline(renderer, quality, scene, camera);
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
  let pct = 0, label = "Arriving";
  const loadP = world.load("/campus", (p, l) => { pct = p * 100; label = l; });
  const sessionP = runLanding({ progress: () => ({ pct, label }) });
  await loadP;

  const B = world.buildings;
  const zones = ZONES.map(([a, b, facs]) => {
    const pts = facs.map((f) => B.byFac.get(f)?.[0]).filter(Boolean) as Building[];
    return pts.length ? { crumb: a, name: b, x: pts.reduce((s, p) => s + p.cx, 0) / pts.length, z: pts.reduce((s, p) => s + p.cz, 0) / pts.length } : null;
  }).filter(Boolean) as { crumb: string; name: string; x: number; z: number }[];
  const zoneAt = (x: number, z: number) => { let best = zones[0], bd = Infinity; for (const q of zones) { const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; best = q; } } return bd < 450 ? best : null; };

  // ── attract camera: slow orbit of McGraw Tower while signing in ──
  const tower = B.byFac.get("2010T")?.[0];
  const tx = tower?.cx ?? 0, tz = tower?.cz ?? 0, ty = world.terrain.heightAt(tx, tz);
  let attract = true; const t0 = performance.now();
  const focus = new THREE.Vector3(tx, ty, tz);
  const attractLoop = () => {
    if (!attract) return;
    const t = (performance.now() - t0) / 1000, a = 3.6 + t * 0.045;
    camera.position.set(tx + Math.cos(a) * 190, ty + 70, tz + Math.sin(a) * 190);
    camera.lookAt(tx, ty + 28, tz);
    focus.set(tx + Math.cos(a) * 80, ty, tz + Math.sin(a) * 80);
    world.update(1 / 60, focus, camera);
    pipe.setNight(world.look.night);
    pipe.render(scene, camera, 1 / 60);
    requestAnimationFrame(attractLoop);
  };
  attractLoop();

  const session: Session = await sessionP;
  attract = false;

  // ── player ──
  let savedLook: Partial<Look> = {}; try { savedLook = JSON.parse(localStorage.getItem("gt_look") ?? "{}"); } catch { /* ignore */ }
  const look: Look = { ...DEFAULT_LOOK, ...savedLook, ...((session.profile?.look as Partial<Look>) ?? {}) };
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

  // ── interiors ──
  let interiors: Interiors | null = null;
  const imod = Object.values(interiorMods)[0];
  if (imod) imod().then((m: any) => { interiors = m.createInteriors({ renderer, quality }); }).catch((e) => console.warn("interiors unavailable", e));
  let inside: { h: InteriorHandle; b: Building; outPos: THREE.Vector3; outRy: number } | null = null;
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
    teleport: (x, z) => { if (inside) exitInterior(); player.pos.set(x, world.floorAt(x, z, 999), z); player.vel.set(0, 0, 0); net.teleport(player.pos.x, player.pos.y, player.pos.z); },
    setPromptOverride: (text, act) => { promptOverride = text ? { text, act } : null; },
    // dorm rooms (SPECS §10): enter a building's room directly (your room, a friend's room); null = back outside
    enterRoom: async (fac, room) => { if (inside) exitInterior(); const b = fac ? B.byFac.get(fac)?.[0] : null; if (b) await enterBuilding(b, room); },
    look, setLook: (l) => { Object.assign(look, l); avatar.setLook(look); net.send("look", look); try { localStorage.setItem("gt_look", JSON.stringify(look)); } catch { /* ignore */ } },
  });
  net.onCount = (n) => hud.setOnline(n);
  net.onSay = (name, text) => hud.toast(`${name}: ${text}`);
  net.connect({ token: session.token, guestName: session.guestName, look })
    .then(() => { track("world_joined"); hud.toast("You're on campus. Everyone you see is a real player."); })
    .catch(() => hud.toast("Multiplayer is offline right now — exploring solo."));

  async function enterBuilding(b: Building, room?: string) {
    if (!interiors || inside) return;
    hud.setPrompt(null);
    try {
      const h = await interiors.enter(b.rec, b.style, b.facts, room);
      inside = { h, b, outPos: player.pos.clone(), outRy: player.ry };
      net.holdAt = inside.outPos;
      activeScene = h.scene;
      scene.remove(avatar.root); h.scene.add(avatar.root);
      player.space = h.space;
      player.pos.copy(h.spawn.pos); player.vel.set(0, 0, 0); player.ry = h.spawn.ry; input.yaw = h.spawn.ry;
      input.dist = Math.min(input.dist, 3.2); input.pitch = 0.22;
      hud.setPlace(h.crumbs, h.title);
      track("interior_enter", { place: h.title });
    } catch (e) { console.error("enter failed", e); hud.toast("That door's locked for now."); }
  }
  async function goRoom(to: string) {
    if (!inside || !interiors) return;
    const old = inside.h;
    const h = await interiors.enter(inside.b.rec, inside.b.style, inside.b.facts, to);
    old.scene.remove(avatar.root); h.scene.add(avatar.root); old.dispose();
    inside.h = h; activeScene = h.scene; player.space = h.space;
    player.pos.copy(h.spawn.pos); player.vel.set(0, 0, 0); player.ry = h.spawn.ry; input.yaw = h.spawn.ry;
    hud.setPlace(h.crumbs, h.title);
  }
  function exitInterior() {
    if (!inside) return;
    const { h, outPos, outRy } = inside;
    h.scene.remove(avatar.root); scene.add(avatar.root); h.dispose();
    activeScene = scene; player.space = world;
    player.pos.copy(outPos); player.vel.set(0, 0, 0); player.ry = outRy + Math.PI; input.yaw = outRy + Math.PI;
    inside = null;
    net.holdAt = null;
    net.teleport(player.pos.x, player.pos.y, player.pos.z);
  }

  // ── main loop ──
  let last = performance.now(), slowT = 0, envT = 15;
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!runner.busy) player.tick(dt);
    net.tick(dt);
    if (!runner.active || runner.usesWorld) world.update(dt, inside ? inside.outPos : player.pos, camera);
    if (inside && !runner.active) inside.h.update(dt, world.look);
    if (!inside) markers?.update(dt, player.pos, world.look.night);
    if (!runner.busy) extras.update(dt);
    pipe.setNight(inside || (runner.active && !runner.usesWorld) ? 0 : world.look.night);
    if ((envT += dt) > 15) { envT = 0; hud.setClock(gameNow().toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })); }
    if ((slowT += dt) > 0.25 && !runner.busy) { slowT = 0; updateContext(); }
    if (runner.active) runner.frame(dt);
    else pipe.render(activeScene, camera, dt);
    requestAnimationFrame(loop);
  };

  let lastPlace = "";
  function updateContext() {
    const x = player.pos.x, z = player.pos.z;
    if (inside) {
      const h = inside.h;
      const ex = h.exits.find((e) => player.pos.distanceTo(e.pos) < e.radius);
      if (ex) return hud.setPrompt(ex.label, () => (ex.to === "outside" ? exitInterior() : goRoom(ex.to)));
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
  (window as any).__gt = { world, player, net, hud, hasInteriors: () => !!interiors, tp: (x: number, z: number) => { player.pos.set(x, world.floorAt(x, z, 999), z); player.vel.set(0, 0, 0); net.teleport(player.pos.x, player.pos.y, player.pos.z); }, enter: (fac: string) => { const b = B.byFac.get(fac)?.[0]; if (b) return enterBuilding(b); }, exit: () => exitInterior(), runner, hotspots: () => inside?.h.hotspots ?? [], play: (key: string) => loadActivity(key).then(playActivity), extras };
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

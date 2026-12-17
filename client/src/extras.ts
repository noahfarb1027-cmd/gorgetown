import { featureLocked, travelLocked, TRAVEL_LOCKED_MSG } from "./story/lock";
/**
 * Open-world layer wiring (docs/SPECS.md §1–8): collectibles, random events, missions + rank, the Phone,
 * avatar creator, world audio and McGraw Tower concerts. main.ts calls setupExtras(...) once and update(dt) per frame.
 */
import * as THREE from "three";
import type { World } from "./world/world";
import type { Player } from "./player";
import { SPEED } from "./player";
import type { Net } from "./net";
import type { Hud } from "./ui/index";
import type { Activity, ActivityResult } from "./activities/types";
import { EventDirector } from "./events/director";
import { gameNow } from "./world/sky";
import { SnowballFight } from "./events/snowball";
import { TriviaNight } from "./events/trivia";
import { DragonParade } from "./events/dragon";
import { Progress, MISSIONS } from "./progress/progress";
import { creditPreview, previewBalance, previewLedger } from "./progress/bux";
import { missionSync } from "./progress/mission_sync";
import { eventPay } from "./events/event_pay";
import { supabase } from "./supabase";
import { type PhoneHost } from "./ui/phone";
import { createPhone } from "./ui/phone/index"; // PHONE: the streamlined phone (five tabs, no sub-tabs)
import { inbox } from "./ui/inbox";
import { openCreator } from "./ui/creator";
import { createStore } from "./ui/store";
import { createMarket } from "./ui/market";
import { Inventory } from "./progress/inventory";
import { COSMETICS } from "../../shared/cosmetics";
import { AmbientAudio, type AudioScene } from "./audio/ambient";
import { FloorMap, outdoorSurface } from "./audio/surface";
import { BUSY, DINING_FACS, busyness } from "./audio/places";
import { hourTune, laneTune } from "./audio/chimes";
import { caption, firstTime, focusVolume, soundHint } from "./audio/notice";
import { ithacaClock } from "./world/life/data";
import { DEFAULT_LOOK, type Look } from "../../shared/config";
import { track } from "./analytics";
import { faces } from "./ui/prompt_gate"; // DECLUTTER
import { isOpenWorld, isStory, CROSS_MODE_MSG } from "./mode";
import { lockLook, wearCosmetics, accountLook, queuePush, startAutosave } from "./story/account";
import * as StoryState from "./story/state";
import { dormState } from "./dorm/state";
import { DormLink } from "./dorm/link";
import { inviteCard } from "./dorm/ui";
import { hall as dormHall, homeDorm, HALLS } from "./dorm/halls";
import { CampusLife, lifeEnabled } from "./world/life";
// STORY (docs/STORY.md §11): Story Mode engine, Phone tab, Settings switch, mode chooser
import { Story } from "./story/engine";
import { objOf } from "./story/state";
import { renderStoryTab, renderPlaySetting } from "./story/phone_tab";
import { hallRoom } from "./dorm/rooms";
import { DECOR_BY_ID } from "../../shared/decor";

export interface ExtrasHost {
  world: World; scene: THREE.Scene; player: Player; net: Net; hud: Hud;
  activities(): Activity[];
  bestOf(key: string): number | null;
  online(): boolean; // signed in with server economy
  isInside(): boolean;
  insideFac(): string | null;
  teleport(x: number, z: number): void;
  /** Travel to a point of interest (activity marker, mission goal): land a few metres off it, facing it. */
  travelTo(x: number, z: number): void;
  /** More rows at the end of Phone → Settings' top section (camera views, Gorge mode). */
  settingsExtra?(el: HTMLElement): void;
  setPromptOverride(text: string | null, act?: () => void): void;
  look: Look; setLook(l: Look): void;
  quality: "high" | "low";
  /** Enter `room` of building `fac` directly (dorm rooms, SPECS §10); fac null = leave the interior. */
  enterRoom(fac: string | null, room?: string): Promise<void>;
  /** The current interior's scene (indoor footstep surfaces), null outdoors. */
  interiorScene?(): THREE.Object3D | null;
  /** Story Mode: this account already made its student (story/account.ts characterMade). */
  storyMade?: boolean;
  /** Story Mode: the creator's hoodie colour on the account (0015 profiles.story_hoodie), if known. */
  storyHoodie?: string | null;
}

const CONCERTS: [number, number][] = [[7, 45], [13, 10], [18, 0]]; // daily chimes concert start times (Ithaca local)
const BELL_QUIET_S = 20; // seconds of running audio before the tower may ring (hour / concert) in a new session

export function setupExtras(h: ExtrasHost) {
  const progress = new Progress();
  // MODES (mode.ts): the open world has no Story tab or story cast; Story Mode has no creator after the first one
  const openWorld = isOpenWorld();
  /** This character's first visit on this device (no look saved yet). */
  const firstVisit = (() => { try { return !localStorage.getItem("gt_look_set"); } catch { return false; } })();
  const sender = (from: string) => from;
  /** The creator's hoodie colour (taking off a store hoodie goes back to it): per character, like everything else. */
  const baseHoodie = () => { try { return localStorage.getItem("gt_base_hoodie") ?? h.storyHoodie ?? DEFAULT_LOOK.hoodie; } catch { return DEFAULT_LOOK.hoodie; } };
  const rememberHoodie = (l: Look) => { try { localStorage.setItem("gt_base_hoodie", l.hoodie); } catch { /* ignore */ } };
  /** Story Mode: a look change that came from the Store (or an item you no longer own) goes to the account. */
  const wear = (l: Look) => { h.setLook(l); if (isStory() && h.online()) void wearCosmetics(l).then((e) => { if (e) h.hud.toast(e, 5000); }); };
  // STORY: a story prompt (talk to an NPC, only within ~3 m of one) wins over world prompts (plaques, events) and
  // survives their per-frame "null" resets
  const rawPrompt = h.setPromptOverride.bind(h);
  let worldPrompt: { t: string; a?: () => void } | null = null, storyPrompt: { t: string; a?: () => void } | null = null;
  const applyPrompt = () => { const p = storyPrompt ?? worldPrompt; rawPrompt(p?.t ?? null, p?.a); };
  h.setPromptOverride = (t, a) => { worldPrompt = t ? { t, a } : null; applyPrompt(); };
  let storyRef: Story | null = null;
  const audio = new AmbientAudio();
  try { if (localStorage.getItem("gt_muted") === "1") audio.setMuted(true); } catch { /* ignore */ }
  // light UI sounds: button presses in the HUD / phone, and toasts
  document.getElementById("ui")?.addEventListener("pointerdown", (e) => { if ((e.target as HTMLElement)?.closest?.("button, [role=button], input[type=range]")) audio.ui("click"); }, true);
  h.hud.onToast = () => audio.ui("toast"); // DECLUTTER: only when a toast actually shows (the HUD drops / queues some)
  // DECLUTTER: no "Sound on · Settings" chip on the first gesture — volume lives in Settings (and Phone → Settings)
  void soundHint; void focusVolume;
  const rand = Math.random;
  const evPay = eventPay(() => h.online(), (n) => h.hud.setBux(n));
  const pay = (bux: number, reason: string) => {
    if (bux <= 0) return;
    // online: server RPCs own the balance (collect / claim_mission_step); offline: shared preview store
    if (!h.online()) h.hud.setBux(creditPreview(bux, reason));
    else evPay.pay(reason); // free food / lost visitor: finish their server session; snowball / trivia: re-read the balance
    gained(bux);
    storyRef?.onPay(reason); // STORY: event objectives (free food, lost visitor, snowball, trivia)
  };
  const gained = (bux: number) => {
    h.hud.gain?.(bux); // DECLUTTER: a quiet "+N" by the Bux chip
    const r = progress.report({ bux });
    if (r.rankUp) rankUp(r.rankUp);
  };
  /** STORY: the Story Trivia round's Bux (10 + 5 per right answer). Offline: the preview store. Signed in: the server's
   *  story_trivia activity (0025, once per hour) — the "+N" shows only what it actually credited. The step completes either way. */
  const storyTriviaPay = (correct: number) => {
    if (!h.online()) { pay(10 + 5 * correct, "trivia_night"); return; }
    storyRef?.onPay("trivia_night");
    void evPay.finish("story_trivia", correct).then((r) => { if (r && r.payout > 0) gained(r.payout); });
  };
  const rankUp = (rank: string) => { h.hud.toast(`Rank up: ${rank}.`, 5000); track("rank_up", { rank }); };

  // ── collectibles ──
  const C = h.world.collectibles;
  let plaqueOpen = false;
  // ── events ──
  const events = new EventDirector({
    world: h.world, scene: h.scene, player: () => h.player.pos,
    toast: (t, ms) => h.hud.toast(t, ms), prompt: (t, a) => h.setPromptOverride(t, a), pay, rand, travel: (x, z) => h.teleport(x, z),
    begin: (id) => evPay.begin(id), // signed in: free food / lost visitor pay through a server activity session
    busOnDemand: () => !!storyRef?.active && !storyRef.s.gradAt, // STORY: "Wait for the next bus" at real stops
    characters: () => true,
    inside: () => (h.isInside() ? h.insideFac() ?? "" : null), // indoors the lost visitor waits at the door
  });

  let storyEvT = 0; // STORY: throttle for the "a step is waiting on trivia / free food" check
  // ── snowball fight (SPECS §11) ──
  const snowball = new SnowballFight({
    scene: h.scene, world: h.world, player: h.player, net: h.net, // DECLUTTER: hit / KO chatter never queues
    toast: (t, ms) => h.hud.toast(t, ms, "low"), prompt: (t, a) => h.setPromptOverride(t, a), pay,
    // STORY: a step waiting on a snowball fight gets sparring partners (no other player has to be on the quad)
    spar: { wanted: () => !!storyRef?.active && storyRef.wantsEvent("snowball"), done: () => storyRef?.onEvent("snowball") },
  });

  // ── Cornell Trivia Night (SPECS §13) — an indoor event in Willard Straight ──
  const trivia = new TriviaNight({
    net: h.net, insideFac: () => h.insideFac(),
    toast: (t, ms) => h.hud.toast(t, ms), prompt: (t, a) => h.setPromptOverride(t, a), pay,
    storyBegin: () => evPay.begin("story_trivia"), storyPay: storyTriviaPay,
  });

  // ── Dragon Day parade (SPECS §12) — calendar-gated NPC dragon across the Arts Quad ──
  const dragon = new DragonParade({ scene: h.scene, world: h.world, player: h.player, net: h.net, toast: (t, ms) => h.hud.toast(t, ms) });

  // ── ambient campus life: pedestrians, traffic, wildlife (?life=0 disables) ──
  const life = lifeEnabled() ? new CampusLife({ scene: h.scene, world: h.world, player: h.player }) : null;

  // ── cosmetics shop (SPECS §15) + Eco-Market (SPECS §14), both Phone tabs ──
  const inv = new Inventory(() => h.online());
  const owns = (id: string) => inv.owns(id);
  /** Take off anything we no longer own (sold on the market). */
  const enforceOwned = () => {
    const L = { ...h.look }; let changed = false;
    for (const k of ["hatItem", "scarf", "pack", "charm", "glasses"] as const) if (L[k] && !owns(L[k]!)) { L[k] = undefined; changed = true; }
    const hoodieItem = COSMETICS.find((c) => c.slot === "hoodie" && c.color === L.hoodie);
    if (hoodieItem && !owns(hoodieItem.id)) { L.hoodie = DEFAULT_LOOK.hoodie; changed = true; }
    if (changed) wear(L);
  };
  // offline the local inventory is ready now; online, wait for Supabase before judging what's owned
  if (!h.online()) enforceOwned(); else void inv.refresh();
  // ── dorm room (SPECS §10): home dorm, decor, invites ──
  const dormLink = new DormLink(h.net, () => h.look);
  dormState.link = dormLink;
  /**
   * Mission steps done: Bux, a ✓ toast (not during Story Mode's orientation — lock.ts "missions"), and in free roam the
   * mission's next text, paced one at a time through the Inbox (never several at once).
   */
  // signed in: the server pays mission steps (claim_mission_step, in order); the HUD takes its balance
  const missions = missionSync(progress, () => h.online(), (n) => h.hud.setBux(n));
  const missionDone = (r: ReturnType<typeof progress.report>) => {
    if (r.done.length && h.online()) void missions.run();
    const quiet = !!featureLocked("missions");
    for (const d of r.done) {
      if (!h.online()) h.hud.setBux(creditPreview(d.step.reward, "mission"));
      if (!quiet) h.hud.toast(`✓ ${d.step.text} · +${d.step.reward} Bux`, 4500);
      const nx = progress.current().find((c) => c.m.id === d.m.id);
      if (nx && !storyRef?.active) inbox.later({ kind: "mission", from: sender(nx.step.from), text: nx.step.sms, ...goalXZ(nx.step.goal) }, (m) => h.hud.toast(`📱 ${m.from}: ${m.text}`, 9000, "low"));
    }
    if (r.rankUp && !quiet) rankUp(r.rankUp);
  };
  const dormDone = missionDone;
  dormState.hooks = {
    toast: (t, ms) => h.hud.toast(t, ms), setBux: (n) => h.hud.setBux(n), online: () => h.online(),
    player: () => ({ pos: h.player.pos, ry: h.player.ry, anim: h.player.avatar.anim }), look: () => h.look,
    enterRoom: (fac, room) => h.enterRoom(fac, room), leaveInterior: () => { void h.enterRoom(null); },
    movedIn: (hl) => { h.hud.toast(`Welcome home: ${hl.name} is your dorm. Decorate from Phone → Store → Decor.`, 5000); track("dorm_move_in", { hall: hl.name }); dormDone(progress.report({ dorm: true })); },
    inOwnRoom: () => dormState.current === "own",
  };
  if (homeDorm()) dormDone(progress.report({ dorm: true })); // chose a dorm before this mission step existed
  if (h.online()) void missions.run(); // steps done before this fix (or while offline) are claimed now, in order
  dormLink.onInvite = (inv) => { h.hud.toast(`📱 ${inv.from.replace(/ \(guest\)$/, "")} invited you to their room.`, 4000); inbox.push({ kind: "friend", from: inv.from.replace(/ \(guest\)$/, ""), text: `Invited you to their room${dormHall(inv.hall)?.name ? ` in ${dormHall(inv.hall)!.name}` : ""}. Accept from the invite card while it is open.` }); inviteCard(inv, dormHall(inv.hall)?.name ?? "", () => void dormState.acceptInvite(inv)); };
  dormLink.onError = (r) => h.hud.toast(({ mode: "Room invites are for Story Mode players, both signed in.", offline: "They just went offline.", rate: "Slow down — too many invites this minute.", full: "Your room is full (6 visitors max).", self: "That's you.", no_ticket: "Couldn't open your room. Try again.", bad: "Invite failed." } as Record<string, string>)[r] ?? "Invite failed.");
  if (h.online()) void dormState.inv.refresh();
  const store = createStore({
    inv, look: () => h.look, equip: (l) => wear(l), toast: (t, ms) => h.hud.toast(t, ms),
    onBalance: (n) => h.hud.setBux(n), preview: () => !h.online(), baseHoodie,
    decor: {
      inv: dormState.inv, placed: () => dormState.placed(), halls: HALLS, home: () => dormState.home(),
      setHome: (fac) => { const was = dormState.home(); const hl = dormState.moveIn(fac); if (hl && was && was.fac !== hl.fac) h.hud.toast(`Moved to ${hl.name}. Your room setup came with you (anything that doesn't fit is in storage).`, 5000); },
      goHome: () => { const hl = dormState.home(); if (hl) { phone.close(); void h.enterRoom(hl.fac, "dorm"); } },
      available: () => inv.available(),
    },
  });
  const market = createMarket({
    net: h.net, inv, toast: (t, ms) => h.hud.toast(t, ms), onBalance: (n) => h.hud.setBux(n), preview: () => !h.online(),
    onInventory: () => enforceOwned(),
  });
  inv.onChange(() => { if (phone.isOpen) market.refresh(); });

  // ── STORY: Story Mode (client/src/story/**) ──
  const collectedCount = () => { const c = C?.counts(); return c ? c.ids + c.plaques : 0; };
  const story: Story = new Story({
    scene: h.scene, floorAt: (x, z) => h.world.floorAt(x, z, 999), player: () => ({ pos: h.player.pos, ry: h.player.ry }),
    toast: (t, ms) => h.hud.toast(t, ms), pay: (b, r) => pay(b, r), setBux: (n) => h.hud.setBux(n), online: () => h.online(),
    inside: () => h.isInside(), insideFac: () => h.insideFac(), inOwnRoom: () => dormState.current === "own",
    teleport: (x, z) => h.teleport(x, z), enterRoom: (fac, room) => h.enterRoom(fac, room),
    setPrompt: (t, a) => { storyPrompt = t ? { t, a } : null; applyPrompt(); },
    activities: () => h.activities(), building: (fac) => h.world.buildings.byFac.get(fac)?.[0], doorsOf: (b) => h.world.buildings.doorsOf(b), collected: collectedCount,
    placed: () => Object.values(dormState.placed()).reduce((a, n) => a + n, 0),
    home: () => dormState.home(), moveIn: (fac) => dormState.moveIn(fac),
    gift: (ids) => {
      if (!h.online()) { // offline: straight into local decor storage (decor_inv.ts format)
        try { const k = "gt_decor_v1", v = JSON.parse(localStorage.getItem(k) ?? "null") ?? { v: 1, items: {} }; for (const id of ids) v.items[id] = Math.min(9, (v.items[id] ?? 0) + 1); localStorage.setItem(k, JSON.stringify({ v: 1, items: v.items })); } catch { /* private mode */ }
      }
      void dormState.inv.refresh();
    },
    name: () => { const me = (h.net.room?.state as { players?: Map<string, { name?: string }> } | undefined)?.players?.get(h.net.sessionId); return (me?.name ?? h.net.joinOpts?.name ?? "You").replace(/ \(guest\)$/, ""); },
    changed: () => { try { phone.refresh(); } catch { /* phone not built yet */ } },
    openPhone: () => phone.open("Story"),
    setWeather: (w) => h.world.env.setWeatherOverride(w),
    setClockText: (t) => h.hud.setClockOverride?.(t),
    // STORY: scripted shots (move-in sweep, last walk) override the player's camera after player.tick each frame
    camera: () => (h.player as unknown as { camera?: THREE.PerspectiveCamera }).camera ?? null,
    freeze: (on) => { h.player.frozen = on; if (on) h.player.vel.set(0, 0, 0); else h.player.snapCamera(); },
    // STORY: the orientation checks (tutorial.ts) read the player's motion and the camera input — read-only
    motion: () => {
      const pl = h.player, inp = (pl as unknown as { input?: { yaw: number; pitch: number; dist: number } }).input;
      // running = the run key (Shift / touch boost) held or a sprint, on foot (no scooter), and really moving faster
      // than a walk (player.ts SPEED) — not a raw speed threshold, so gait tuning can't break the tutorial's run step
      const sp = Math.hypot(pl.vel.x, pl.vel.z);
      const onFoot = !pl.input.scooter;
      const running = !pl.frozen && onFoot && (pl.sprinting || pl.input.move().boost) && sp > SPEED.WALK + 0.5;
      return { speed: sp, running, vy: pl.vel.y, grounded: pl.grounded, yaw: inp?.yaw ?? pl.ry, pitch: inp?.pitch ?? 0, zoom: inp?.dist ?? 0, frozen: pl.frozen };
    },
    phoneTab: () => (phone.isOpen ? phone.tab : null),
    closePanels: () => { h.hud.closePanels(); phone.close(); },
    snowy: () => snowball.snowy,
    // STORY: Travel lands you facing the target (the avatar faces -z at ry 0; the camera's forward is -z rotated by yaw)
    face: (x, z) => h.player.faceToward(x, z),
    // STORY: the indoor pin reads the current interior's hotspots / exits from main.ts's dev handle (no main.ts change)
    indoor: () => {
      const g = (window as unknown as { __gt?: { hotspots(): { id: string; pos: THREE.Vector3; radius: number; label: string }[]; exits(): { to: string; pos: THREE.Vector3; label?: string }[] } }).__gt;
      if (!g || !h.isInside()) return null;
      return { hotspots: g.hotspots(), exits: g.exits().map((e) => ({ to: e.to, pos: e.pos, label: e.label ?? e.to })) };
    },
    plaqueNear: (x, z, r) => C?.plaqueNear(x, z, r) ?? null,
    entryAt: (x, z) => { const B = h.world.buildings; const b = B.doorNear(x, z, 2.8)?.b ?? B.nearest(x, z, 1.6); return b?.rec.fac ?? null; },
    findNear: (x, z) => {
      const d = C?.data; if (!d) return null;
      let best: { x: number; z: number; kind: "id" | "plaque"; name: string } | null = null, bd = Infinity;
      for (const i of d.ids) if (!i.hidden && !C!.found.has(i.id)) { const q = Math.hypot(i.x - x, i.z - z); if (q < bd) { bd = q; best = { x: i.x, z: i.z, kind: "id", name: "Lost ID" }; } }
      for (const p of d.plaques) if (!C!.found.has(p.id)) { const q = Math.hypot(p.x - x, p.z - z); if (q < bd) { bd = q; best = { x: p.x, z: p.z, kind: "plaque", name: `Plaque: ${p.title}` }; } }
      return best;
    },
    devPlace: async (n) => { // QA bots (scripts/qa/story.cjs): place owned decor through dormState.saveLayout, then re-enter to show it
      const hl = dormState.home(); if (!hl) return;
      const L = dormState.layout(hl.t), T = hallRoom(hl.fac, hl.t), counts = dormState.inv.counts(), used = dormState.placed();
      const spots = [(d: string) => ({ d, x: 0.6, y: 0, z: -1.4, r: 0 }), (d: string) => ({ d, x: -0.6, y: 0, z: -1.2, r: 0 }), (d: string) => ({ d, x: 0, y: 1.6, z: -T.d, r: 0, s: "n" as const })];
      const floor = Object.keys(counts).filter((id) => (counts[id] ?? 0) > (used[id] ?? 0) && DECOR_BY_ID.get(id)?.kind !== "wall");
      const wall = Object.keys(counts).filter((id) => (counts[id] ?? 0) > (used[id] ?? 0) && DECOR_BY_ID.get(id)?.kind === "wall");
      for (let i = 0; i < n; i++) { const w = i === 2 || !floor.length; const id = (w ? wall : floor).shift(); if (id) L.items.push(spots[w ? 2 : i % 2](id)); }
      dormState.saveLayout(L);
      if (dormState.current === "own") await h.enterRoom(hl.fac, "dorm");
    },
  });
  storyRef = story;

  // ── phone ──
  const badges = () => { const c = C?.counts(); const b: string[] = []; if (c && c.ids >= 25) b.push("Lost & Found"); if (c && c.plaquesTotal && c.plaques >= c.plaquesTotal) b.push("Campus Historian"); return b; };
  let openAllSettings: (() => void) | null = null;
  const phoneSettings = makePhoneSettings();
  const phone = createPhone({
    activities: () => h.activities().map((a) => ({ key: a.key, title: a.title, kicker: a.kicker, best: h.bestOf(a.key), units: a.units, x: a.venue.marker?.x ?? venueXZ(a)?.x, z: a.venue.marker?.z ?? venueXZ(a)?.z, where: a.kicker.split("·")[0].trim(), unavailable: a.unavailable?.(h.world.look, gameNow()) ?? null })),
    missions: () => progress.current().map(({ m, step, index }) => ({ title: m.title, step: step.text, from: sender(step.from), sms: step.sms, index, total: m.steps.length, ...goalXZ(step.goal) })),
    collection: () => ({ ...(C?.counts() ?? { ids: 0, idsTotal: 0, plaques: 0, plaquesTotal: 0 }), badges: badges() }),
    friends: () => h.net.others().map((o) => ({ id: o.id, name: o.name, x: o.x, z: o.z, other: o.anon !== openWorld })), // (far ones too: B2 roster)
    // room invites: Story players to Story players only (the server refuses anonymous ones too — dorm.ts)
    invite: openWorld ? undefined : (id, name) => { if (h.net.remotes.get(id)?.anon ?? h.net.others().find((o) => o.id === id)?.anon) { h.hud.toast(CROSS_MODE_MSG, 4000); return; } phone.close(); void dormState.inviteFriend(id, name); },
    wallet: () => ({ balance: h.online() ? 0 : previewBalance(), preview: !h.online(), ledger: previewLedger() }),
    rank: () => progress.rank,
    player: () => ({ x: h.player.pos.x, z: h.player.pos.z }),
    showOnMap: (x, z) => h.hud.openMap({ x, z }), // Inbox "Show on map"
    goTo: (x, z, label) => { if (travelLocked()) { h.hud.toast(TRAVEL_LOCKED_MSG, 5000, "critical"); return; } h.travelTo(x, z); void label; }, // DECLUTTER: no "Travelled to …" toast
    tabs: [
      ...(openWorld ? [] : [{ name: "Story", render: (el: HTMLElement) => renderStoryTab(el, story, () => phone.close()) }]), // STORY (Story Mode only)
      { name: "Store", render: (el) => store.render(el) },
      { name: "Market", render: (el: HTMLElement) => market.render(el), leave: () => market.leave() },
    ],
    settings: phoneSettings,
    sound: (k) => audio.ui(k),
    story: openWorld ? null : story, // PHONE: Home's lead, Activities' quests and Collection's record (no Story tab)
    openMap: () => h.hud.openMap(),
  });
  /** Phone → Settings and the full settings sheet (ui/settings.ts) share these callbacks. */
  function makePhoneSettings(): PhoneHost["settings"] { return {
      quality: h.quality, get muted() { return audio.muted; }, get volume() { return audio.volume; },
      setVolume: (v) => audio.setVolume(v),
      setQuality: (q) => { const u = new URL(location.href); u.searchParams.set("q", q); location.href = u.toString(); },
      setMuted: (m) => { audio.setMuted(m); try { localStorage.setItem("gt_muted", m ? "1" : "0"); } catch { /* ignore */ } },
      // open world: the creator any time. Story Mode: the student is fixed (Store items only; Restart Story Mode for a new one)
      editAvatar: openWorld ? () => openCreator(h.look, "You", { owns }).then((l) => { if (l) { rememberHoodie(l); h.setLook(l); } }) : undefined,
      extra: (el) => { renderPlaySetting(el, story, () => phone.close()); h.settingsExtra?.(el); }, // MODES · VIEWS / GORGE
      openAll: () => openAllSettings?.(), // SETTINGS: the full sheet with key rebinding (ui/settings.ts)
    }; }
  function venueXZ(a: Activity) {
    const fac = a.venue.fac; if (!fac) return null;
    const b = h.world.buildings.byFac.get(fac)?.[0]; return b ? { x: b.cx + b.radius + 4, z: b.cz } : null;
  }
  function goalXZ(g: (typeof MISSIONS)[number]["steps"][number]["goal"]): { x?: number; z?: number } {
    if (g.kind === "near") return { x: g.x, z: g.z };
    if (g.kind === "dorm") return { x: 450, z: -900 };
    if (g.kind === "enter") { const b = h.world.buildings.byFac.get(g.fac[0])?.[0]; return b ? { x: b.cx + b.radius + 4, z: b.cz } : {}; }
    if (g.kind === "activity") { const a = h.activities().find((q) => q.key === g.key); const v = a && (a.venue.marker ?? venueXZ(a)); return v ? { x: v.x, z: v.z } : {}; }
    return {};
  }

  // first-session onboarding: the creator once, then the first mission text (open world) or move-in day (Story Mode)
  let firstMsgShown = false;
  const storyOff = (() => { try { return new URLSearchParams(location.search).get("story") === "0"; } catch { return false; } })(); // QA
  if (isStory()) {
    if (h.online()) StoryState.setOnSaved(() => queuePush()); // every story save (quest step, choice, text) goes to the account
    startAutosave(() => (h.isInside() || h.player.frozen ? null : { x: h.player.pos.x, z: h.player.pos.z })); // + every 30 s, page hide (with where you are) // the save follows the account
    if (h.storyMade ?? !!localStorage.getItem("gt_look_set")) {
      try { localStorage.setItem("gt_look_set", "1"); } catch { /* ignore */ }
      // a student made before the account lock existed (this device only): lock it now, so it is the account's for good
      if (h.online() && !accountLook()) void lockLook(h.look);
      if (!storyOff && story.mode !== "story") story.setMode("story"); // Story Mode is the story (the intro plays if it hasn't)
    } else {
      // the student, once per account: no "Later" — this is who you'll be for all four years
      openCreator(h.look, "You", { owns, once: true }).then(async (l) => {
        const look = l ?? h.look;
        rememberHoodie(look); h.setLook(look);
        const err = await lockLook(look);
        if (err) h.hud.toast(err, 6000);
        try { localStorage.setItem("gt_look_set", "1"); } catch { /* ignore */ }
        track("story_character_made");
        // a story already under way on the account (made on another device before the look was saved) carries on
        if (!storyOff) { if (story.s.intro || Object.keys(story.s.done).length) story.setMode("story"); else void story.startNew(); }
      });
    }
  } else if (firstVisit) {
    // OPEN WORLD, first visit: no creator stop (straight in) — a random student; Phone → Settings → Edit look any time
    const r = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
    const l: Look = { ...h.look, hoodie: r(["#b31b1b", "#1f2a44", "#2f5d3a", "#d9d2c3", "#3a3a3a", "#6b4fa0", "#c9772b", "#2f7fb3"]), pants: r(["#2b2f3a", "#4a3c2c", "#6d6a63", "#1d2733"]),
      skin: r(["#f1c9a5", "#e0ac69", "#c68c5e", "#a56b43", "#7a4b2a", "#4f301b"]), hair: Math.floor(Math.random() * 8), hairColor: r(["#1c1714", "#3b2a20", "#6a4630", "#9a6a3c", "#c9a46a", "#a4442a"]),
      hat: r([0, 0, 1, 2]), top: r([0, 0, 1, 2, 3]), build: r([0, 1]) };
    rememberHoodie(l); h.setLook(l);
    try { localStorage.setItem("gt_look_set", "1"); } catch { /* ignore */ }
  }

  // ── tower concerts ──
  let lastConcert = "";
  const tower = h.world.buildings.byFac.get("2010T")?.[0];
  const concert = () => import("./activities/games/chimes").then((m) => { audio.playNotes(laneTune(m.ALMA_MATER, m.CHIME_MIDI, m.ALMA_BPM)); /* DECLUTTER: no toast — you hear it */ }).catch(() => {});
  let lastHour = "";
  // ── audio sensing (called by the engine at 10 Hz, not per frame) ──
  let floor: FloorMap | null = null;
  const busy = BUSY.map((b) => { const bb = b.fac ? h.world.buildings.byFac.get(b.fac)?.[0] : null; return bb ? { ...b, x: bb.cx, z: bb.cz } : b; });
  let clock = ithacaClock(), clockT = 0;
  const scene: AudioScene = { x: 0, z: 0, heading: 0, surface: "grass", look: h.world.look, windMs: 2, raining: false, indoors: false, indoorCrowd: 0, nearPlayers: 0, lampDist: 99, clock, tower: { dist: 400, dir: 0 } };
  const surfaceHere = (): AudioScene["surface"] => {
    const P = h.player.pos;
    if (h.isInside()) {
      const sc = h.interiorScene?.() ?? null;
      if (!sc) return "wood";
      if (floor?.scene !== sc) floor = new FloorMap(sc);
      if (!floor.done) floor.build(2);
      return floor.at(P.x, P.y, P.z);
    }
    floor = null;
    return outdoorSurface(h.world.ground.surfaceAt(P.x, P.z), h.world.look.snow, P.y - h.world.terrain.heightAt(P.x, P.z));
  };
  const sense = (): AudioScene => {
    const P = h.player.pos, inside = h.isInside(), fac = h.insideFac();
    if ((clockT -= 0.1) <= 0) { clockT = 5; clock = ithacaClock(); }
    let near = 0; if (!inside) for (const r of h.net.remotes.values()) if (Math.hypot(r.avatar.root.position.x - P.x, r.avatar.root.position.z - P.z) < 20) near++;
    const yaw = (h.player as unknown as { input?: { yaw: number } }).input?.yaw ?? h.player.ry;
    const hall = inside && fac ? busy.find((b) => b.fac === fac && (b.kind === "dining" || b.kind === "union")) : undefined;
    const tx = tower ? tower.cx - P.x : 0, tz = tower ? tower.cz - P.z : 0;
    scene.x = P.x; scene.z = P.z; scene.heading = -yaw; scene.surface = surfaceHere(); scene.look = h.world.look;
    scene.windMs = h.world.env.weather?.windMs ?? 0; scene.raining = !!h.world.env.weather?.raining; scene.indoors = inside; // no weather yet: calm (the wind bed is gated on real wind)
    scene.indoorCrowd = hall ? busyness(hall, clock) * (DINING_FACS.has(fac!) ? 1 : 0.6) : 0;
    scene.nearPlayers = near; scene.lampDist = lampDist; scene.clock = clock;
    scene.tower.dist = tower ? Math.hypot(tx, tz) : 400; scene.tower.dir = Math.atan2(tx, -tz);
    return scene;
  };
  /** Ring the hour now (QA / dev: __gt.extras.chimeHour(12)). */
  const chimeHour = (hr: number) => audio.playNotes(hourTune(hr));

  let lampT = 0, lampDist = 99, concertT = 0;
  let t = 0, nearT = 0, missionT = 0, lastFac: string | null = null;
  // ── collectibles pay-out. Signed in + connected: the game server decides (CampusRoom "collect": within 4 m / 6 m and
  // walked there, not teleported) and credits the account; the item vanishes locally at once and comes back if the
  // claim is refused (once per session a hint: "walk around a bit"). Guests / offline: local preview as before.
  const credited = (kind: "id" | "plaque", reward: number, setBonus?: number) => {
    pay(reward, kind === "id" ? "collect_id" : "plaque"); // DECLUTTER: no toast — the Bux chip ticks "+N"; the set bonus is the event
    if (setBonus) { pay(setBonus, kind === "id" ? "lost_and_found" : "campus_historian"); h.hud.toast(`Badge: ${kind === "id" ? "Lost & Found" : "Campus Historian"} · +${setBonus} Bux`, 5000); }
    progress.report({ collected: (C?.counts().ids ?? 0) + (C?.counts().plaques ?? 0) });
    story.onCollect();
  };
  const claims = new Map<string, { kind: "id" | "plaque"; timer: ReturnType<typeof setTimeout> }>();
  // A claim not answered before the tab closed is never paid: keep sent claims in a small per-character list until
  // the server answers, and on the next session put them back (or, better, take the found list from the account).
  const PENDING = "gt_collect_pending";
  const pending = {
    get(): string[] { try { const v = JSON.parse(localStorage.getItem(PENDING) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } },
    set(v: string[]) { try { if (v.length) localStorage.setItem(PENDING, JSON.stringify(v)); else localStorage.removeItem(PENDING); } catch { /* ignore */ } },
    add(id: string) { const v = pending.get(); if (!v.includes(id)) pending.set([...v, id]); },
    drop(id: string) { const v = pending.get(); if (v.includes(id)) pending.set(v.filter((x) => x !== id)); },
  };
  let walkHint = false, limitHint = false;
  /** Send a server claim when signed in and connected; false = not online, pay locally. */
  const claim = (item: string, kind: "id" | "plaque") => {
    if (!h.online() || !h.net.room) return false;
    clearTimeout(claims.get(item)?.timer);
    // no answer (dropped / rate-limited): put it back so it can be claimed again
    claims.set(item, { kind, timer: setTimeout(() => { if (claims.delete(item)) { C?.unfind(item); pending.drop(item); } }, 15000) });
    pending.add(item);
    h.net.send("collect", { item });
    return true;
  };
  h.net.onCollect((m) => {
    const c = claims.get(m.item); if (!c) return;
    clearTimeout(c.timer); claims.delete(m.item); pending.drop(m.item);
    if (m.ok) { credited(c.kind, m.reward, m.setBonus || undefined); h.hud.setBux(m.balance); return; }
    if (m.reason === "done") return; // already on the account (found before on another device): stays found, no pay
    C?.unfind(m.item);
    if (m.reason === "walk" && !walkHint) { walkHint = true; h.hud.toast("Just arrived? Walk around a bit before picking things up.", 5000, "low"); }
    if (m.reason === "limit" && !limitHint) { limitHint = true; h.hud.toast("That's a lot of finds for one hour. Try again later.", 5000, "low"); }
  });

  /** Signed in: found = the account's `collected` rows (own rows are readable); if they can't be read, at least the
   *  claims left unanswered last session go back into the world. Claims in flight now stay found. */
  const syncCollected = async () => {
    const sb = supabase; let rows: string[] | null = null;
    try {
      const { data: u } = sb ? await sb.auth.getUser() : { data: { user: null } };
      if (sb && u.user) { const r = await sb.from("collected").select("item").eq("user_id", u.user.id); if (!r.error) rows = ((r.data ?? []) as { item: string }[]).map((x) => x.item); }
    } catch { /* offline */ }
    if (!C) return;
    const left = pending.get().filter((id) => !claims.has(id));
    if (rows) C.setFound([...rows, ...claims.keys()]);
    else for (const id of left) C.unfind(id);
    pending.set(pending.get().filter((id) => claims.has(id)));
  };
  if (h.online()) void syncCollected();

  return {
    phone, progress, audio, inventory: inv, events, life, chimeHour, surfaceHere, firstVisit,
    /** SETTINGS (ui/settings.ts): the phone's settings callbacks, the mode row (switch, Restart Story Mode), and the
     *  hook the phone's "Open" button calls. */
    settingsKit: {
      settings: phoneSettings,
      mode: (el: HTMLElement, close: () => void) => renderPlaySetting(el, story, close),
      setOpenAll: (f: () => void) => { openAllSettings = f; },
    },
    /** Activity finished (from the runner). */
    story, // STORY (dev hooks: __gt.extras.story.dev)
    snowball, // QA: snowball.qa()
    /**
     * Where the player should be pointed after a teleport / door / activity: the story step's pin (outdoors or, with
     * indoor = true, the hotspot / exit in this room), else its target; in free roam the first open mission step's goal.
     */
    objective(): { x: number; z: number; indoor?: boolean } | null {
      if (story.active && !story.s.gradAt) {
        const q = story.focus(), o = q && objOf(q, story.s);
        if (q && o) {
          const pt = story.guide(q, o).point;
          // (indoors with an outdoor goal the pin is just "Exit · …": a room you walk into shouldn't turn you round)
          if (pt && !(pt.indoor && pt.label.startsWith("Exit · "))) return { x: pt.x, z: pt.z, indoor: !!pt.indoor };
          const t = story.target(o); if (t) return { x: t.x, z: t.z };
        }
        return null;
      }
      for (const c of progress.current()) { const g = goalXZ(c.step.goal); if (g.x != null && g.z != null) return { x: g.x, z: g.z }; }
      return null;
    },
    onActivity(a: Activity, r: ActivityResult, payout: number) {
      story.onActivity(a, r); // STORY
      const rep = progress.report({ activity: { key: a.key, passed: r.passed, score: r.score }, bux: payout });
      missionDone(rep);
      if (h.online()) void missions.run(); // an activity step that was waiting on a fresh session ("not yet")
      phone.refresh();
    },
    update(dt: number) {
      t += dt; const P = h.player.pos;
      story.update(dt); // STORY: before the indoor early return (enter / room / decorate objectives)
      if (!firstMsgShown && t > 6 && story.active) firstMsgShown = true; // STORY: the story has its own texts
      if (!firstMsgShown && t > 6) { firstMsgShown = true; const cur = progress.current()[0]; if (cur) inbox.later({ kind: "mission", from: sender(cur.step.from), text: cur.step.sms, ...goalXZ(cur.step.goal) }, (m) => h.hud.toast(`📱 ${m.from}: ${m.text}`, 9000, "low")); }
      // audio (the engine samples sense() at 10 Hz)
      if (audio.ctx && (lampT -= dt) <= 0) { lampT = 0.4; lampDist = 99; const lp = h.world.props?.lampPos; if (lp && h.world.look.night > 0.6) for (let i = 0; i < lp.length; i += 3) { const d = Math.hypot(lp[i] - P.x, lp[i + 2] - P.z); if (d < lampDist) lampDist = d; } }
      audio.update(dt, Math.hypot(h.player.vel.x, h.player.vel.z), h.player.grounded, sense);
      // concerts at real times
      // (toLocaleString with a time zone is ~0.3 ms: twice a second is plenty for minute-resolution concerts)
      if ((concertT -= dt) <= 0) {
        concertT = 0.5;
        const ny = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
        const key = `${ny.toDateString()} ${ny.getHours()}:${ny.getMinutes()}`;
        // McGraw Tower strikes the real hour (a short change first by day); a concert at :00 follows it in the queue
        const hourKey = `${ny.toDateString()} ${ny.getHours()}`;
        // (not in the first ~20 s of sound: the bells wait until the world has faded in; within the minute they still ring)
        const settled = audio.running && audio.age >= BELL_QUIET_S;
        if (ny.getMinutes() === 0 && hourKey !== lastHour && settled) {
          lastHour = hourKey; chimeHour(ny.getHours());
          if (firstTime("gt_chime_caption")) caption("🔔 McGraw Tower chimes the hour", audio.lastQueuedIn * 1000, 6000);
        }
        if (CONCERTS.some(([hh, mm]) => ny.getHours() === hh && ny.getMinutes() === mm) && key !== lastConcert && ny.getDay() !== 0 && ny.getDay() !== 6 && settled) { lastConcert = key; concert(); }
      }
      // STORY: the orientation holds live events until campus opens (lock.ts "events"); free roam never locks
      const eventsOn = !featureLocked("events");
      if (eventsOn) trivia.update(dt); // before the indoor early return: trivia happens inside Willard Straight
      // STORY: a step waiting on Trivia Night / free food / a lost visitor gets it now, not at 9 pm or on a random roll (open world unchanged)
      if (eventsOn && storyRef?.active && (storyEvT -= dt) <= 0) {
        storyEvT = 1;
        if (storyRef.wantsEvent("trivia")) trivia.storyRound();
        // free food / a lost visitor (was a random roll every ~4 min): both wanted (two open quests) → they take turns
        const want = (["food", "tourist"] as const).filter((k) => storyRef!.wantsEvent(k === "food" ? "free_food" : k));
        if (want.length) events.request(want.find((k) => k !== events.last) ?? want[0]);
      }
      if (eventsOn) dragon.update(dt); // also before it: parade timing + toasts keep running while you're indoors
      life?.setVisible(!h.isInside());
      if (!h.isInside()) {
        life?.update(dt);
        // solid crowd: students, cars/buses, geese and other players push you out (then re-check walls so you can't be shoved into one)
        // (not while seated: the player is parked on the seat, and students sit on benches next to them)
        const P0 = h.player.pos, seated = !!h.player.sit; let shoved = !seated && (life?.pushOut(P0, 0.32) ?? false);
        if (!seated) for (const r of h.net.remotes.values()) {
          const q = r.avatar.root.position, dx = P0.x - q.x, dz = P0.z - q.z, d2 = dx * dx + dz * dz, R = 0.62;
          if (d2 < R * R && Math.abs(P0.y - q.y) < 1.6) { const d = Math.sqrt(d2) || 1e-4, k = (R - d) / d; P0.x += (d2 ? dx : 1) * k; P0.z += (d2 ? dz : 0) * k; shoved = true; }
        }
        if (shoved) h.world.collide(P0, 0.32);
      }
      if (h.isInside()) {
        if (eventsOn) events.update(dt); else events.stop(); // only the running event (the lost visitor waits outside); nothing new starts
        const fac = h.insideFac();
        if (fac && fac !== lastFac) { lastFac = fac; missionDone(progress.report({ enter: fac })); }
        return;
      }
      lastFac = null;
      // collectibles
      const ev = C?.update(dt, P.x, P.z);
      if (ev?.kind === "id") { track("collect", { kind: "id" }); if (!claim(ev.item.id, "id")) credited("id", ev.reward, ev.setBonus); }
      let pl = C?.plaqueNear(P.x, P.z, 2.4); // DECLUTTER: was 5 m — only when you're at it and facing it
      if (pl && !faces(P, h.player.ry, pl.x, pl.z, 1.0)) pl = null;
      // standing at a door, E opens the door: a plaque beside an entrance only wins when you're right at it (< 1.5 m)
      // (STORY: "walk to the door and press E" must not read the plaque instead)
      const dn = pl ? h.world.buildings.doorNear(P.x, P.z, 2.8) ?? h.world.buildings.nearest(P.x, P.z, 1.6) : null; // a door, or a doorless footprint edge
      if (pl && dn && Math.hypot(pl.x - P.x, pl.z - P.z) > 1.5) pl = null;
      if (pl && story.active && story.doorFocus(P.x, P.z)) pl = null; // STORY: the objective is that door
      if (pl && !plaqueOpen) h.setPromptOverride(`Read the plaque: ${pl.title}`, () => {
        plaqueOpen = true;
        h.hud.toast(`${pl.title}${pl.built ? " · " + pl.built : ""}: ${pl.text}`, 12000, "critical"); // you asked to read it
        const e = C!.read(pl); if (e && !claim(e.item.id, "plaque")) credited("plaque", e.reward, e.setBonus);
        setTimeout(() => (plaqueOpen = false), 1500);
      });
      else if (!pl && !plaqueOpen) h.setPromptOverride(null);
      // events
      if (eventsOn) events.update(dt); else events.stop(); // locked mid-event (Story orientation): its NPC / marker goes too
      if (eventsOn) snowball.update(dt);
      // missions with position goals (checked twice a second)
      if ((missionT += dt) > 0.5) {
        missionT = 0; const r = progress.report({ at: { x: P.x, z: P.z } });
        missionDone(r);
      }
      void nearT; void DEFAULT_LOOK;
    },
  };
}

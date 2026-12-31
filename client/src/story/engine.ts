/**
 * Story engine (docs/STORY.md): evaluates the current required quest + open side quests every frame, drives the
 * tracker, beacon, NPCs and cards, scores (points, grades, credits), pays rewards and syncs claims online.
 * The host (extras.ts) supplies world access; everything story-specific lives in client/src/story/**.
 */
import * as THREE from "three";
import type { Activity, ActivityResult } from "../activities/types";
import type { Building } from "../world/buildings";
import { gameNow, nudgeSky, setClockOverride, type Weather } from "../world/sky";
import { StoryClock, chapterYear, ithacaInstant, ithacaParts, objHour, questDay, type Ymd } from "./clock";
import { setLockSource, setStoryActiveSource, type Feature } from "./lock";
import { isStory, switchMode } from "../mode";
import { TUT_ACT, TUT_AREA, TUT_DOOR, TUT_ID, TUT_QUEST, TUT_SMS, TUT_SPOT, TUT_GROUPS, TUT_ROOM_GROUP, tutGroup, tutIndex } from "./quests/tutorial";
import { TUT_LOCK_MSG, Tutorial, type TutMotion } from "./tutorial";
import { TextQueue, type QueuedText } from "./texts";
import { forecastText, storyWeather } from "./climate";
import { HALLS, firstYearOk, hallKind, upperYearOk, type Hall } from "../dorm/halls";
import { roomNumber } from "../dorm/rooms";
import { CHAPTERS, ORD, QUEST_BY_ID } from "./quests";
import { SPOT } from "./quests/kit";
import type { ChoiceDef, Obj, Place, Quest, Track } from "./types";
import { COLLEGES, CLUBS, TRACKS, YEAR_NAME } from "./types";
import { CAST, cast, fromLabel } from "./cast";
import * as S from "./state";
import { StoryWorld } from "./world";
import { ArrivalBanner, ScreenPin, Tracker } from "./hud";
import * as UI from "./ui";
import { inbox } from "../ui/inbox";
import { esc } from "./ui";
import { playFinale } from "./finale";
import * as Sync from "./sync";
import { track } from "../analytics";
import { CineCam, UnpackCoach, cineOverlay, dolly, move, orbit } from "./cine";
import { ENC_BY_ID, rollEncounter } from "./encounters";
import * as YB from "./yearbook";
import { MATES } from "./types";
import { TRIVIA_VENUE } from "../../../shared/trivia";
/** DESTINATIONS: the Story "Trivia Night" step happens in Willard Straight (the round starts once you're inside), so it pins and Travels like entering it. */
const TRIVIA_ENTER: Extract<Obj, { k: "enter" }> = { k: "enter", fac: [TRIVIA_VENUE.fac] } as Extract<Obj, { k: "enter" }>;
import type { BranchKey } from "./types";
import { CALLBACKS, decisions, epilogue } from "./branches";
import { entranceEdge, markerAvoid, openSpot, spotHost, standSpot, usableDoor, venueSpot } from "./targets"; // DESTINATIONS
import { nextHop } from "../ui/route"; // A7 route-aware arrow
import { stinger } from "../audio/stingers"; // A11 music cues
import { Reach } from "./reach"; // P0.4: Travel only goes where you've been
import { activityUp, compact } from "../ui/clear"; // keep passing banners off the activity cards / phones

/** What the player should do for the focused objective (engine.guide). */
export interface Guide { how: string; wait?: string; point?: { x: number; y: number; z: number; label: string; indoor?: boolean }; here?: boolean }

export interface StoryHost {
  scene: THREE.Scene;
  floorAt(x: number, z: number): number;
  player(): { pos: THREE.Vector3; ry: number };
  toast(t: string, ms?: number): void;
  /** offline Bux credit (preview wallet) + lifetime stats; online the server pays via claims */
  pay(bux: number, reason: string): void;
  setBux(n: number): void;
  online(): boolean;
  inside(): boolean; insideFac(): string | null; inOwnRoom(): boolean;
  teleport(x: number, z: number): void;
  enterRoom(fac: string | null, room?: string): Promise<void>;
  setPrompt(text: string | null, act?: () => void): void;
  activities(): Activity[];
  building(fac: string): Building | undefined;
  /** DESTINATIONS: a building's doors — its near model's, else its main surveyed entrances on the footprint edge (Buildings.doorsOf). */
  doorsOf?(b: Building): { x: number; z: number; nx: number; nz: number; main?: boolean }[];
  collected(): number;
  placed(): number;
  home(): Hall | undefined;
  moveIn(fac: string): Hall | undefined;
  gift(ids: string[]): void;
  name(): string;
  changed(): void;
  openPhone(): void;
  /** Story weather (typical Ithaca climate for the story date) into the sky / ground / life; null = live weather. */
  setWeather?(w: Weather | null): void;
  /** The HUD clock chip: story date · time · term · weather; null = the normal clock + live weather. */
  setClockText?(t: string | null): void;
  /** Turn the player (and the camera behind them) to face x/z (Travel lands you looking at the target). */
  face?(x: number, z: number): void;
  /** Inside an interior: its activity hotspots and exits (room coordinates), for the indoor pin. */
  indoor?(): { hotspots: { id: string; pos: { x: number; y: number; z: number }; radius: number; label: string }[]; exits: { to: string; pos: { x: number; y: number; z: number }; label: string }[] } | null;
  /** Nearest collectible not yet found (an ID card to walk through, or a plaque to read). */
  /** A plaque within r of x/z (its "Read the plaque" prompt outranks doors up close). */
  plaqueNear?(x: number, z: number, r: number): { x: number; z: number } | null;
  /** Which building E would enter standing at x/z (its door, or a doorless footprint edge), null = none. */
  entryAt?(x: number, z: number): string | null;
  findNear?(x: number, z: number): { x: number; z: number; kind: "id" | "plaque"; name: string } | null;
  /** QA only: place n owned decor items in the home room through the real save path. */
  devPlace?(n: number): Promise<void>;
  /** The world camera (scripted shots: move-in sweep, last walk) — null if unavailable. */
  camera?(): THREE.PerspectiveCamera | null;
  /** Freeze / unfreeze player input during a scripted shot (unfreeze also snaps the camera back). */
  freeze?(on: boolean): void;
  /** Orientation checks (tutorial.ts): the player's speed, vertical speed, footing and camera yaw / pitch / zoom. */
  motion?(): TutMotion | null;
  /** The Phone's open tab (null = closed). */
  phoneTab?(): string | null;
  /** Close the HUD's sheets (map) and the Phone: Travel lands you in the world, not behind a panel. */
  closePanels?(): void;
  /** Snow on the ground where the snowball fight looks for it (events/snowball.ts): the guide follows what you see. */
  snowy?(): boolean;
}

/** Activity → track for the per-play bonus. */
const ACT_TRACK: Record<string, Track> = {
  prelim: "acad", shelver: "acad", stargazing: "explore", tour_guide: "explore", chimes: "social", dairy_scoop: "social", stir_fry: "social",
  fish_toss: "social", dragon_build: "social", swim_test: "ath", run_400: "ath", lynah_shootout: "ath", field_goal: "ath", slope_sprint: "ath",
  slope_sled: "ath", tcat_catch: "explore",
};
/** QA (dev.quests): an objective's kind, text and what completes it (event id, activity key, alternatives). */
type SlimObj = { k: Obj["k"]; t: string; id?: string; key?: string; of?: SlimObj[]; at?: Place; fac?: string[]; from?: number; to?: number };
const slimObj = (o: Obj): SlimObj => ({ k: o.k, t: o.t, ...(o.k === "event" ? { id: o.id } : o.k === "play" ? { key: o.key } : o.k === "any" ? { of: o.of.map(slimObj) }
  : o.k === "enter" ? { fac: o.fac } : o.k === "go" || o.k === "talk" ? { at: o.at } : o.k === "time" ? { from: o.from, to: o.to, ...(o.at ? { at: o.at } : {}) } : {}) });
const PAY_EVENT: Record<string, Extract<Obj, { k: "event" }>["id"]> = { free_food: "free_food", tourist_tip: "tourist", snowball_ko: "snowball", trivia_night: "trivia" };
const NORTH_SPAWN = { x: 500, z: -905 };
/** The classmate who texts you about your college's course quests (credits roll). */
const COLLEGE_FRIEND: Record<string, string[]> = { aap: ["lena", "crew"], bowers: ["omar"], humec: ["hana"], ilr: ["rosa"], brooks: ["eli"], dyson: ["ben"] };
const TOUR = [
  { name: "Schoellkopf Field", x: 440, z: 300 }, { name: "Libe Slope", x: -215, z: -118 }, { name: "McGraw Tower", x: -60, z: -55 },
  { name: "The Fall Creek suspension bridge", x: -162, z: -556 }, { name: "Beebe Lake", x: 290, z: -585 }, { name: "The Arts Quad", x: -40, z: -265 },
];

const nyHour = () => { const d = new Date(gameNow().toLocaleString("en-US", { timeZone: "America/New_York" })); return d.getHours() + d.getMinutes() / 60; };
const inWindow = (h: number, from: number, to: number) => (from <= to ? h >= from && h < to : h >= from || h < to);
const fmtHour = (h: number) => { const x = ((Math.floor(h) % 24) + 24) % 24; return `${x % 12 || 12} ${x < 12 ? "AM" : "PM"}`; };

export class Story {
  s = S.load();
  world: StoryWorld;
  tracker = new Tracker();
  private busy = false;
  private autoOpened = new Set<string>();
  private lastInside: string | null = null;
  private timeAt = new Map<string, number>();
  private promptNpc: string | null = null;
  /** Hide the NPC's "Talk to …" prompt (a text pop-up, a dialogue) AND forget it was shown: placeNpcs() puts it back
   *  when you're still standing there. (Hiding it alone left it gone — stale text, hidden button — until you walked
   *  3.4 m off and back: the Floor Meeting's "Talk to Maya" vanished when a text popped up beside her.) */
  private dropPrompt() { this.promptNpc = null; this.h.setPrompt(null); }
  private evalT = 0;
  /** The story clock (clock.ts): drives gameNow() while a story run is active. */
  clock = new StoryClock();
  private clockOn = false;
  private wxKey = ""; private hudKey = "";
  wx: Weather | null = null;
  /** Scripted camera shots (cine.ts) + the guided unpack coach. */
  cine: CineCam;
  private coach = new UnpackCoach();
  /** Objective guidance (docs/STORY.md §15): the exact action, an on-screen pin to the interaction point, arrival banner. */
  private pin = new ScreenPin();
  private banner = new ArrivalBanner();
  private guideNow: Guide | null = null;
  private arrivedKey = "";
  private settle: { fac: string; until: number; x: number; z: number } | null = null;
  /** Last move-in sweep timing (QA): camera time excluding the room load, and the load itself. */
  sweepMs: { planned: number; shots: number; roomLoad: number; skipped: boolean; captions: string[]; establish: number } | null = null;
  /** The guided opening (tutorial.ts) and the one-at-a-time text queue (texts.ts). */
  tut: Tutorial;
  texts = new TextQueue();
  private popping = false;
  /** Quests whose text has popped up since their current step started: the pop-up's answer decides, not the step's timer */
  private popped = new Set<string>();
  private lastSideAt = 0;
  private caughtUp = false;
  private lockToastAt = 0;
  private awayT = 0;
  /** ?enc=0 (QA bots that script chapter one): no random encounters. */
  private encOff = (() => { try { return new URLSearchParams(location.search).get("enc") === "0"; } catch { return false; } })();

  constructor(private h: StoryHost) {
    this.world = new StoryWorld({ scene: h.scene, floorAt: (x, z) => h.floorAt(x, z), player: () => h.player().pos });
    this.cine = new CineCam(() => h.camera?.() ?? null);
    this.tracker.onButton = (id) => void this.button(id);
    this.tracker.onOpen = () => { if (!this.lockReason("phone")) h.openPhone(); };
    try { const q = new URLSearchParams(location.search).get("story"); if (q === "0") this.s.mode = "free"; if (q === "1" && this.s.mode !== "story") this.s.mode = "story"; } catch { /* ignore */ }
    // ?tut=0 (QA bots that script chapter one): the orientation counts as done, as if skipped
    try { if (new URLSearchParams(location.search).get("tut") === "0" && this.s.tut !== "done") { this.s.tut = "done"; this.s.tutSkipped = true; } } catch { /* ignore */ }
    this.tut = new Tutorial({
      motion: () => h.motion?.() ?? null, phoneTab: () => h.phoneTab?.() ?? null, inside: () => h.inside(),
      player: () => { const P = h.player().pos; return { x: P.x, z: P.z }; },
    });
    this.tut.onSkip = () => void this.skipTutorial();
    if (h.online()) void this.resync();
    setStoryActiveSource(() => this.active); // the free-roam gate for story-persona text (lock.ts storyActive)
    setLockSource((f, arg) => this.lockReason(f, arg)); // the orientation's feature gates (lock.ts featureLocked)
    addEventListener("gt-locked", (e) => {
      const why = this.lockReason((e as CustomEvent<Feature>).detail);
      if (why && performance.now() - this.lockToastAt > 2500) { this.lockToastAt = performance.now(); h.toast(why, 4000); }
    });
  }

  get mode() { return this.s.mode; }
  get active() { return this.s.mode === "story" && isStory(); } // open world (mode.ts) never runs the story
  /** The guided opening is running (features gated): Story Mode, past the intro cards, campus not open yet. */
  get tutorial() { return this.active && this.s.intro && this.s.tut !== "done" && !this.s.gradAt; }

  // ───────────────────────── orientation (tutorial.ts) ─────────────────────────
  /** Why feature `f` is still locked by the orientation (null = open). Free roam and a finished orientation: null. */
  lockReason(f: Feature, arg?: string): string | null {
    if (!this.tutorial || this.s.tut === "done") return null;
    const o = this.s.prog[TUT_ID]?.o ?? 0;
    return this.tut.locked(this.s.tut === "home" ? "home" : "orient", o, f, arg) ? TUT_LOCK_MSG[f] || "Unlocks after orientation." : null;
  }
  /** The orientation's current objective index (null outside the "orient" stage). */
  private tutO() { return this.active && this.s.tut === "orient" ? this.s.prog[TUT_ID]?.o ?? 0 : null; }
  private lockKey = "";
  /** Locked controls look locked (dimmed, with a lock badge): body classes sy-lock-phone / sy-lock-map. */
  private lockClasses() {
    const ph = !!this.lockReason("phone"), mp = !!this.lockReason("map"), k = `${ph}${mp}`;
    if (k === this.lockKey) return; this.lockKey = k;
    document.body.classList.toggle("sy-lock-phone", ph); document.body.classList.toggle("sy-lock-map", mp);
  }
  /** Every frame during the orientation: measure the step, the control card, the soft boundary. */
  private tutFrame(dt: number) {
    const o = this.tutO();
    const calm = !this.busy && UI.overlays === 0 && !this.cine.playing && this.s.chShown >= this.s.ch;
    if (o === null || !calm) { this.tut.show(null); return; }
    this.tut.tick(dt, o);
    // the welcome text: one, as the orientation starts
    if (!this.s.sent.tut_welcome) { this.s.sent.tut_welcome = 1; this.queueText({ from: "maya", text: "Hiii, it's Maya, your RA! 🎉 Welcome to North Campus. Find your feet first — then come find me by the move-in carts on the lawn.", major: false, tut: true }); this.save(); }
    // soft boundary: past R the card says the way back and the pin points to the carts; well past it, a volunteer walks you back
    const A = this.tut.area(o), P = this.h.player().pos;
    let away = false;
    if (A && !this.h.inside()) {
      const d = Math.hypot(P.x - A.x, P.z - A.z);
      away = d > A.r;
      this.awayT = away ? this.awayT + dt : 0;
      if (d > A.r + 45 || (away && this.awayT > 25)) {
        const k = (A.r - 12) / (d || 1), x = A.x + (P.x - A.x) * k, z = A.z + (P.z - A.z) * k;
        this.h.teleport(x, z); this.h.face?.(TUT_SPOT.x, TUT_SPOT.z); this.awayT = 0;
        this.h.toast("A move-in volunteer waves you back toward the carts: orientation first, then the whole campus is yours.", 6000);
        track("story_tut_boundary", { o });
      }
    }
    this.tut.show(o, { away, low: this.tut.touch && o === tutIndex("travel") });
  }
  /** Orientation steps done: on to move-in (the real first quests), the rest still gated until your room's unpacked. */
  private finishOrientation() {
    this.s.tut = "home"; this.save();
    track("story_tut", { stage: "home", log: this.tut.log.map((l) => l.id).join(",") });
    this.tut.show(null);
  }
  /** Campus opens: everything unlocks (after Unpack, or on Skip). */
  private async campusOpens(card: boolean) {
    this.s.tut = "done"; S.markTutDone(); this.save(); this.tut.show(null);
    this.lastSideAt = performance.now() - 45000; // the first side-quest invite ~30 s from now
    track("story_tut", { stage: "done", skipped: !!this.s.tutSkipped });
    if (!card) return;
    while (this.busy) await new Promise((r) => setTimeout(r, 120));
    this.busy = true;
    try {
      await UI.infoCard(`ORIENTATION COMPLETE · ${TUT_GROUPS.length} OF ${TUT_GROUPS.length}`, "Campus is open", `<b>Everything's unlocked.</b> All 16 minigames (every glowing ring), live campus events — free food, lost visitors, Trivia Night — side quests from your friends, the Store and the rest of your Phone. In Story Mode the map's Go there is off. The first time you go somewhere, walk, hustle or grab a scooter at a station (dock it at any station to charge) — the tracker's arrow shows the way. After that, <b>Travel</b> in the tracker takes you back there in a tap. Maya's floor meeting is next.`, "Let's go");
    } finally { this.busy = false; }
  }
  /** "Skip tutorial" (the orientation card / tracker): confirm, then everything unlocks; never asked again here. */
  async skipTutorial(confirm = true) {
    if (!this.tutorial || this.busy) return;
    if (confirm) {
      this.busy = true;
      let yes = false;
      try { yes = await UI.confirmCard("STORY MODE · ORIENTATION", "Skip the tutorial?", "Everything unlocks now — the map, minigames, events, the Store and the whole Phone. You'll start move-in day by choosing your residence hall. (Controls are in <b>?</b> at the top right any time.)", "Skip tutorial", "Keep going"); }
      finally { this.busy = false; }
      if (!yes) return;
    }
    this.s.tutSkipped = true;
    track("story_tut_skip", { at: this.s.tut, o: this.s.prog[TUT_ID]?.o ?? 0 });
    await this.campusOpens(false);
    this.h.toast("Tutorial skipped — the whole campus is unlocked. Maya's text is next.", 5000);
  }

  // ───────────────────────── texts: one at a time (texts.ts) ─────────────────────────
  private queueText(t: QueuedText) { if (this.active) this.texts.push(t); }
  /** Deliver the next queued text when nothing else is on screen: a pop-up for a major text, a toast otherwise. */
  private flushTexts() {
    if (!this.texts.size || this.popping || this.busy || UI.overlays > 0 || this.cine.playing || document.body.classList.contains("sy-cine-on")) return;
    const o = this.tutO();
    const t = this.texts.next(performance.now(), o !== null && o < tutIndex("travel"));
    if (!t) return;
    if (!t.major) { this.text(t.from, t.text, "toast"); return; }
    void this.popText(t);
  }
  /** The phone pop-up for an important text; a reply or the quest's own action happens right there. */
  private async popText(t: QueuedText) {
    const q = t.q ? (t.q === TUT_ID ? TUT_QUEST : QUEST_BY_ID.get(t.q)?.q ?? null) : null;
    const o = q && q.id !== TUT_ID ? S.objOf(q, this.s) : null;
    const startsChoice = o?.k === "choice" && o.choice.options.length <= 6 ? o.choice : null;
    // a choice too long for replies whose card won't open on its own after this text (not the quest you're on, or an
    // activity is up): the pop-up asks — "Decide now" opens its card, "Later" leaves it for the tracker's Decide
    const asksChoice = o?.k === "choice" && !startsChoice && !(this.focus() === q && !activityUp());
    this.popping = true; if (q) this.popped.add(q.id); this.busy = true; this.h.freeze?.(true); this.dropPrompt();
    this.text(t.from, t.text, "none");
    let pick: string | null = null;
    try {
      const enc = q ? ENC_BY_ID.get(q.id) : undefined;
      pick = await UI.phonePop({
        who: cast(t.from), text: t.text,
        kicker: enc ? `CAMPUS ENCOUNTER · ${q!.title.toUpperCase()}` : q && q.id !== TUT_ID ? `NEW QUEST · ${q.title.toUpperCase()}` : "NEW TEXT",
        replies: t.replies ?? startsChoice?.options.map((x) => ({ id: x.id, label: x.label })),
        primary: o?.k === "dorm" ? "Choose your hall" : o?.k === "move" ? "Choose housing" : asksChoice ? "Decide now" : undefined,
        later: startsChoice || asksChoice || o?.k === "dorm" || o?.k === "move" ? "Later" : false,
      });
    } finally { this.h.freeze?.(false); this.busy = false; this.popping = false; }
    track("story_text_pop", { q: q?.id ?? "-", pick: pick ?? "later" });
    if (!q || !o || S.objOf(q, this.s) !== o) return;
    if (startsChoice && pick) { this.applyChoice(startsChoice, pick); this.advance(q); return; }
    if ((o.k === "dorm" || o.k === "move" || asksChoice) && pick) await this.act(q, o); // pressing "Decide now" is asking, even over an activity
    // a choice too long for the pop-up's replies (the college card's ten) offered no "Later": its card opens next
    // (onObjStart held it back for this text, so nothing else would) — only for the quest you're on, and never over an
    // activity such as a snowball fight (there the pop-up asked: "Decide now" / "Later")
    else if (o.k === "choice" && !startsChoice && !asksChoice && this.focus() === q && !activityUp()) await this.act(q, o);
  }

  private save() { S.save(this.s); this.h.changed(); }

  // ───────────────────────── mode + onboarding ─────────────────────────
  setMode(m: "story" | "free") {
    this.s.mode = m; this.save(); track("story_mode", { mode: m });
    if (m === "free") { this.tracker.hide(); this.world.setBeacon(null); this.world.setNpcs([]); this.dropPrompt(); this.tut.show(null); this.texts.clear(); }
  }
  /** Fresh story from move-in day. */
  async startNew() { if (!isStory()) return; this.s = S.reset(); YB.resetYearbook(); this.s.mode = "story"; this.rollMate(); this.save(); await this.intro(); }
  /** Riley's personality for this story (seeded by the save): night owl, neat freak, plant parent or music head. */
  private rollMate() { if (!this.s.choices.mate) this.s.choices.mate = MATES[Math.floor(this.s.startedAt / 997) % MATES.length].id; }
  async intro() {
    if (this.busy) return; this.busy = true;
    try {
      this.h.teleport(NORTH_SPAWN.x, NORTH_SPAWN.z);
      if (this.s.tut === "orient") this.h.face?.(TUT_SPOT.x, TUT_SPOT.z); // orientation: look toward the move-in carts
      // the premise first: you're a first-year, this is Riley, your choices shape the four years — and how to leave
      const mate = MATES.find((m) => m.id === this.s.choices.mate) ?? MATES[0];
      if ((await UI.storyIntro({ riley: cast("riley"), mate })) === "free") { switchMode("any"); return; } // "Not now": back to the title card ("Story Mode or Open World?")
      await UI.cinematic("MOVE-IN DAY · NORTH CAMPUS", [
        "August. Ithaca, New York.",
        "Move-in day on North Campus.",
        "Orange carts, a line for the elevator, and a roommate you haven't met yet.",
        "Four years start now.",
      ]);
      this.s.intro = true; this.save();
    } finally { this.busy = false; }
  }

  // ───────────────────────── frame ─────────────────────────
  update(dt: number) {
    this.cine.apply(); // after the player placed the camera, before this frame renders
    this.lockClasses();
    const on = this.active && !this.s.gradAt;
    if (on !== this.clockOn) {
      this.clockOn = on;
      setClockOverride(on ? () => this.clock.now() : null);
      if (!on) { this.h.setWeather?.(null); this.h.setClockText?.(null); this.wxKey = this.hudKey = this.clock.key = ""; this.wx = null; }
    }
    if (on) this.storyTime(dt);
    if (!this.active) { this.tracker.hide(); this.world.setBeacon(null); return; }
    if (!this.s.intro) { this.tracker.hide(); if (!this.busy) void this.intro(); return; }
    if (!this.s.choices.mate) { this.rollMate(); this.save(); } // saves from before roommate personalities
    this.world.setVisible(!this.h.inside());
    this.world.update(dt);
    this.pinTick();
    this.tutFrame(dt);
    if (this.busy || UI.overlays > 0) return;
    if (this.s.gradAt) { this.renderTracker(); return; }
    if (this.s.chShown < this.s.ch) { void this.chapterOpen(); return; }
    if (!this.caughtUp) { this.caughtUp = true; this.catchUp(); }
    this.deliver();
    this.flushTexts();
    // objective checks ~6×/s
    if ((this.evalT += dt) < 0.16) return; this.evalT = 0;
    this.walkTick();
    for (const q of S.available(this.s)) this.check(q);
    this.dripSide();
    this.expireEncounters();
    this.coachTick();
    this.placeNpcs();
    this.renderTracker();
  }

  // ───────────────────────── story clock, weather, HUD date ─────────────────────────
  private startYear() { return new Date(this.s.startedAt).getFullYear(); }
  /** Date + time of the current required objective; the clock time-lapses to it, then runs a gentle day cycle. */
  private storyTime(dt: number) {
    const c = S.chapter(this.s), cur = S.currentRequired(this.s), o = cur ? S.objOf(cur, this.s) : null;
    // a tracked encounter with its own hour (the 3 a.m. fire alarm) holds the clock there, today
    const f = this.s.tracked ? this.focus() : null, enc = f && f.id === this.s.tracked ? ENC_BY_ID.get(f.id) : undefined;
    const key = enc?.hour != null ? `enc|${f!.id}` : `${this.s.ch}|${cur?.id ?? "-"}|${cur ? this.s.prog[cur.id]?.o ?? 0 : -1}`;
    if (key !== this.clock.key && enc?.hour != null) {
      this.clock.key = key;
      const p = ithacaParts(this.clock.now());
      this.clock.set(ithacaInstant(p.y, p.m, p.d + (p.h > enc.hour ? 1 : 0), enc.hour));
    } else if (key !== this.clock.key) {
      const first = !this.clock.key; this.clock.key = key;
      const day = questDay(cur, chapterYear(this.startYear(), c.year, c.term), c.term, !cur);
      this.clock.set(ithacaInstant(day.y, day.m, day.d, objHour(cur, o)), first);
      if (this.s.intro && cur) this.forecast(day, cur === S.requiredOf(c, this.s)[0]);
    }
    this.clock.tick(dt, UI.overlays === 0 && !this.busy);
    if (this.clock.animating) nudgeSky();
    const p = ithacaParts(this.clock.now());
    const wk = `${p.y}-${p.m}-${p.d}-${Math.floor(p.h)}`;
    if (wk !== this.wxKey) { this.wxKey = wk; this.wx = storyWeather(p.y, p.m, p.d, p.h); this.h.setWeather?.(this.wx); }
    const hk = `${wk}:${Math.floor((p.h % 1) * 12)}`;
    if (hk !== this.hudKey && this.wx) {
      this.hudKey = hk;
      const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][p.m];
      const hh = Math.floor(p.h), mm = Math.floor((p.h % 1) * 12) * 5;
      const time = `${hh % 12 || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
      const term = c.term === "Commencement" ? "Commencement" : `${YEAR_NAME[c.year]} ${c.term}`;
      this.h.setClockText?.(`${p.wd} ${mon} ${p.d} · ${time} · ${term} · ${Math.round(this.wx.tempC * 9 / 5 + 32)}°F ${this.wx.label}`);
    }
  }
  /** The family chat sends the day's forecast when it's worth a text (and on the first day of each semester). */
  private forecast(day: Ymd, firstOfTerm: boolean) {
    const k = `wx:${day.y}-${day.m + 1}-${day.d}`; if (this.s.sent[k]) return;
    const f = forecastText(day.y, day.m, day.d);
    if (!f.notable && !firstOfTerm) return;
    this.s.sent[k] = 1; this.queueText({ from: "fam", text: f.text, major: false }); this.save();
  }
  /** QA / dev: the story date (ISO) and weather. */
  storyNow() { return { at: this.clock.now().toISOString(), parts: ithacaParts(this.clock.now()), wx: this.wx }; }

  /** The current required quest's opening text (a pop-up). Held during the orientation's own steps. */
  private deliver() {
    if (this.s.tut === "orient") return;
    const cur = S.currentRequired(this.s);
    if (cur && !this.s.sent[cur.id]) { this.s.sent[cur.id] = 1; this.queueText({ from: cur.from, text: (this.s.prog[TUT_ID] && !this.s.tutSkipped ? TUT_SMS[cur.id] : null) ?? cur.sms, major: true, q: cur.id }); this.onObjStart(cur); this.save(); }
  }
  /**
   * Put a text in the story inbox + the Phone Inbox now: "toast" also flashes it, "none" doesn't (the pop-up shows it),
   * "silent" files it as already read (catching an old save up). Everything else goes through queueText().
   */
  private text(from: string, text: string, how: "toast" | "none" | "silent") {
    if (!this.active) return; // free roam never hears from the story cast (an async step finishing after a mode switch)
    this.s.inbox.push({ from, text, at: Date.now(), ch: this.s.ch });
    if (this.s.inbox.length > 300) this.s.inbox.splice(0, this.s.inbox.length - 300);
    if (how === "toast") this.h.toast(`📱 ${cast(from).name}: ${text}`, 9000);
    inbox.push({ kind: "story", from: cast(from).name, text, read: how === "silent" }); // Phone Inbox
    S.save(this.s); // (not this.save(): a text arriving mustn't redraw an open Phone tab under your finger)
  }
  /** A save that is behind (side quests added to semesters already played): file their texts quietly, no toasts. */
  private catchUp() {
    let n = 0;
    for (let i = 0; i < Math.min(this.s.ch, CHAPTERS.length); i++) for (const q of S.sidesOf(CHAPTERS[i], this.s)) if (!this.s.sent[q.id]) { this.s.sent[q.id] = 1; this.text(q.from, q.sms, "silent"); n++; }
    if (n) this.save();
  }
  /** Side quests: one invite at a time (~75 s apart), once campus is open, never on top of another text. */
  private dripSide() {
    if (this.s.tut !== "done" || this.s.gradAt || this.texts.size || performance.now() - this.lastSideAt < 75000) return;
    const q = S.sidesOf(S.chapter(this.s), this.s).find((x) => !this.s.sent[x.id] && !this.s.done[x.id]);
    if (!q) return;
    this.lastSideAt = performance.now(); this.s.sent[q.id] = 1;
    this.queueText({ from: q.from, text: q.sms, major: false }); S.save(this.s);
  }

  private async chapterOpen() {
    this.busy = true;
    try {
      const c = S.chapter(this.s);
      await UI.titleCard(c, this.s.ch);
      this.s.chShown = this.s.ch;
      const sides = S.sidesOf(c, this.s);
      // side-quest invites come one at a time once the semester's first quest is under way (dripSide), not all at once
      this.lastSideAt = performance.now() - 30000;
      // "remember when…": earlier choices come back as texts when a semester opens (branches.ts)
      for (const cb of CALLBACKS) if (cb.ch === this.s.ch && !this.s.sent[cb.id] && cb.when(this.s)) { this.s.sent[cb.id] = 1; this.queueText({ from: cb.from, text: cb.text, major: false }); }
      for (const q of sides) this.onObjStart(q);
      track("story_chapter", { ch: c.id });
      this.save();
    } finally { this.busy = false; }
  }

  // ───────────────────────── objectives ─────────────────────────
  private prog(q: Quest) { return (this.s.prog[q.id] ??= { o: 0 }); }
  private leaves(o: Obj | null): Obj[] { return !o ? [] : o.k === "any" ? o.of : [o]; }

  /** Objective became current: baselines, auto-open cards. */
  private onObjStart(q: Quest) {
    const o = S.objOf(q, this.s); if (!o) return;
    const p = this.prog(q);
    for (const l of this.leaves(o)) if (l.k === "collect") p.base = this.h.collected();
    this.timeAt.delete(q.id);
    // keys in hand (A10): no pop-up and no Phone / Inbox / map chores — one toast says where they are as they unlock
    if (q.id === TUT_ID && o.k === "tut" && o.id === "travel" && !this.s.sent.tut_keys) {
      this.s.sent.tut_keys = 1;
      this.queueText({ from: "maya", text: "Keys ✓ 🔑 Texts like this one land in your Phone (📱 top right), next to the campus map. Next: the Dairy Bar — they're one scooper short.", major: false, tut: true });
    }
    // a choice / housing step opens its card — unless its quest's text is about to pop up (the pop-up's reply does it)
    // (re-checked until the screen is free: a dialogue closing, a pop-up or another card at that moment used to skip it
    // for good, leaving only the tracker's button)
    if (o.k === "choice" || o.k === "dorm" || o.k === "move") {
      let tries = 0;
      this.popped.delete(q.id);
      const open = () => {
        if (S.objOf(q, this.s) !== o || this.texts.has(q.id) || this.popped.has(q.id)) return; // its own pop-up decides ("Later" means later), also when it was answered before this timer ran
        if (!this.busy && !this.popping && UI.overlays === 0) { void this.act(q, o); return; }
        if (++tries < 120) setTimeout(open, 500);
      };
      setTimeout(open, o.k === "dorm" ? 600 : 1800);
    }
    if (o.k === "ceremony") setTimeout(() => void this.act(q, o), 400);
  }

  private check(q: Quest) {
    const o = S.objOf(q, this.s); if (!o) return;
    for (const l of this.leaves(o)) if (this.met(q, l)) return this.advance(q);
  }
  /** Continuous conditions (the event-driven kinds return false here). */
  private met(q: Quest, o: Obj): boolean {
    const P = this.h.player().pos;
    switch (o.k) {
      case "go": { const t = this.place(o.at); return !!t && !this.h.inside() && Math.hypot(P.x - t.x, P.z - t.z) < t.r; }
      case "enter": { const f = this.h.insideFac(); return !!f && o.fac.includes(f); }
      case "room": return this.h.inOwnRoom();
      case "decorate": return this.h.placed() >= o.n;
      case "collect": return this.h.collected() - (this.prog(q).base ?? this.h.collected()) >= o.n;
      case "reqs": return S.reqsMet(this.s);
      case "tut": return o.id === "travel" ? this.tut.met("travel") || (() => { const t = o.via ? this.target(o.via) : null; return !!t && !this.h.inside() && Math.hypot(P.x - t.x, P.z - t.z) < 40; })() : this.tut.met(o.id);
      case "time": {
        const here = !o.at || (() => { const t = this.place(o.at!); return !!t && !this.h.inside() && Math.hypot(P.x - t.x, P.z - t.z) < Math.max(t.r, 30); })();
        if (here) this.timeAt.set(q.id, (this.timeAt.get(q.id) ?? 0) + 0.16); else this.timeAt.delete(q.id);
        return here && inWindow(nyHour(), o.from, o.to);
      }
      default: return false;
    }
  }

  private advance(q: Quest) {
    const p = this.prog(q);
    this.remember(q, q.objs[p.o]);
    p.o++;
    if (q.id === TUT_ID && p.o >= q.objs.length) { this.h.toast(`✓ ${q.objs[p.o - 1].t}`, 3500); this.finishOrientation(); return; }
    if (p.o >= q.objs.length) { void this.completeQuest(q); return; }
    const next = q.objs[p.o];
    if (q.id !== TUT_ID) stinger("step"); // the orientation's control steps come too fast for a cue each
    this.h.toast(`✓ ${q.objs[p.o - 1].t} — next: ${next.t}`, 4000);
    this.onObjStart(q); this.save();
  }

  /** A tracker / prompt action for objective `o`. */
  private async act(q: Quest, o: Obj) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (o.k === "choice") { const pick = await UI.choiceCard(this.liveChoice(o.choice), cast(q.from).name.toUpperCase()); if (pick && S.objOf(q, this.s) === o) { this.applyChoice(o.choice, pick); this.advance(q); } }
      else if (o.k === "dorm") { const h = await this.pickNorth(); if (h && S.objOf(q, this.s) === o) { this.advance(q); if (this.s.ch === 0) await this.moveInSweep(h); } }
      else if (o.k === "move") { const h = await this.pickHousing(o.campus); if (h && S.objOf(q, this.s) === o) this.advance(q); }
      else if (o.k === "ceremony") { await this.ceremony(); if (S.objOf(q, this.s) === o) this.advance(q); }
    } finally { this.busy = false; }
  }

  private async talk(q: Quest, o: Extract<Obj, { k: "talk" }>) {
    if (this.busy) return; this.busy = true;
    try {
      this.dropPrompt();
      const pick = await UI.dialogue(cast(o.npc), o.lines, o.choice);
      if (o.choice && !pick) return;
      if (o.choice && pick) this.applyChoice(o.choice, pick);
      const cur = S.objOf(q, this.s);
      if (cur === o || (cur?.k === "any" && cur.of.includes(o))) this.advance(q);
    } finally { this.busy = false; }
  }

  /** A choice as shown now: "declare" drops the college you're already in (staying is its own option). */
  private liveChoice(c: ChoiceDef): ChoiceDef {
    if (c.id !== "declare") return c;
    const cur = S.college(this.s); return { ...c, options: c.options.filter((o) => o.id !== cur) };
  }
  private applyChoice(c: ChoiceDef, pick: string) {
    this.s.choices[c.id] = pick;
    if (c.id === "declare" && pick !== "stay") this.s.choices.college = pick;
    const opt = c.options.find((x) => x.id === pick);
    if (opt?.pts) this.s.pts[opt.track ?? "social"] += opt.pts;
    if (opt?.reply) { const who = opt.reply.split(":")[0]; const id = Object.values(CAST).find((m) => m.name === who)?.id; this.queueText({ from: id ?? "riley", text: opt.reply.replace(/^[^:]+:\s*/, ""), major: false }); }
    if (c.id === "college") { const col = COLLEGES.find((x) => x.id === pick); if (col) this.h.toast(`You're in the ${col.name}.`, 4000); }
    if (c.id === "club") { const cl = CLUBS.find((x) => x.id === pick); if (cl) this.h.toast(`Welcome to the ${cl.name}!`, 4000); }
    if (c.remember) setTimeout(() => this.h.toast(`◆ This will be remembered. ${c.remember}`, 6000), 600);
    track("story_choice", { id: c.id, pick });
    this.save();
  }

  // ───────────────────────── housing ─────────────────────────
  private async pickNorth(): Promise<Hall | null> {
    const north = HALLS.filter(firstYearOk);
    const h = await UI.dormPicker({
      halls: north, all: HALLS, kicker: "MOVE-IN DAY · HOUSING", title: "Where are you living?",
      lead: "Type your residence hall (nicknames work: CKB, RBG, LR7, JAM…), pick one from the list, or let the housing office surprise you. First-years live on North Campus: a first-year hall or a program house.",
      wrongCampus: (x) => `${x.name} is ${x.campus === "North" ? "for upper-years" : `on ${x.area ?? `${x.campus} Campus`}`} — that's for later years. First-years start on North.`,
    });
    if (!h) return null;
    this.doMove(h);
    // move-in day is scripted: the cart drops you at your hall's door
    const b = this.h.building(h.fac); const sp = b ? this.spotFor(b) : null;
    if (sp && !this.h.inside()) this.h.teleport(sp.x, sp.z);
    return h;
  }
  /** Lottery vibe (y1s_housing) → the kinds listed first in the sophomore picker. */
  private static VIBE: Record<string, string[]> = { gothic: ["gothic"], house: ["house"], north: ["sophomore", "program", "townhouse"], coop: ["coop"], ctown: ["collegetown"], greek: ["chapter"] };
  private async pickHousing(campus: "West" | "Collegetown" | "Any"): Promise<Hall | null> {
    const first = Story.VIBE[this.s.choices.west_vibe ?? ""] ?? [];
    const rank = (h: Hall) => (first.includes(hallKind(h)) ? 0 : 1);
    const list = HALLS.filter((h) => upperYearOk(h) && (campus === "Any" || h.campus === campus)).map((h, i) => ({ h, i })).sort((a, b) => rank(a.h) - rank(b.h) || a.i - b.i).map((x) => x.h);
    const cur = this.h.home() ?? null;
    const h = await UI.dormPicker({
      halls: list, all: HALLS, kicker: `${YEAR_NAME[S.chapter(this.s).year].toUpperCase()} YEAR · HOUSING`,
      title: campus === "West" ? "Pick your West Campus hall" : campus === "Collegetown" ? "Pick your Collegetown place" : "Where are you living this year?",
      lead: campus === "West" ? "The Gothics (Founders, McFaddin, Mennen, Baker, Boldt, Lyon) or one of the five Houses."
        : "West Campus (the Gothics or a House), North's sophomore halls, program houses and Townhouses, the eight co-ops, Collegetown, or a fraternity/sorority house. Or keep the room you have.",
      wrongCampus: (x) => (firstYearOk(x) && !upperYearOk(x) ? `${x.name} is a first-year hall.` : `${x.name} is on ${x.area ?? `${x.campus} Campus`}.`),
      current: campus === "Any" && cur && upperYearOk(cur) ? cur : null,
    });
    if (!h) return null;
    if (h.fac !== cur?.fac) {
      this.doMove(h);
      // moving day is a chapter transition: cut to the new hall's door
      const b = this.h.building(h.fac); const sp = b ? this.spotFor(b) : null;
      if (sp && !this.h.inside()) {
        await UI.infoCard("MOVING DAY", h.name, `Boxes, a borrowed hand truck and one more trip than you planned. ${esc(UI.hallLabel(h))}. Your whole setup came with you: it's already up in the new room (anything that doesn't fit waits in storage).`, "Move in");
        this.h.teleport(sp.x, sp.z);
      }
    }
    return h;
  }
  private doMove(h: Hall) { this.h.moveIn(h.fac); this.s.dorms.push(h.fac); this.save(); }

  // ───────────────────────── events from the host ─────────────────────────
  onActivity(a: Activity, r: ActivityResult) {
    if (!this.active || !this.s.intro || this.s.gradAt) return;
    const k = `${this.s.ch}:${a.key}`, n = this.s.plays[k] ?? 0;
    if (n < 3) { this.s.plays[k] = n + 1; this.s.pts[ACT_TRACK[a.key] ?? "explore"] += r.passed ? 15 : 10; }
    for (const q of S.available(this.s)) {
      const o = S.objOf(q, this.s);
      for (const l of this.leaves(o)) {
        if (l.k !== "play" || l.key !== a.key) continue;
        const g = (this.s.grades[q.id] ??= { tries: 0, best: 0, passed: false });
        g.tries++; g.best = Math.max(g.best, r.score); g.passed ||= r.passed; if (l.aplus) g.aplus = l.aplus;
        if ((!l.pass || r.passed) && (l.min == null || r.score >= l.min)) { this.advance(q); break; }
        this.h.toast(`${l.t}: not this time (${r.display}). Try again — it still counts, your grade just drops a step.`, 6000);
      }
    }
    this.save();
  }
  onPay(reason: string) {
    if (!this.active || !this.s.intro) return;
    const id = PAY_EVENT[reason]; if (!id) return;
    for (const q of S.available(this.s)) for (const l of this.leaves(S.objOf(q, this.s))) if (l.k === "event" && l.id === id) { this.advance(q); break; }
  }
  onCollect() { if (!this.active || !this.s.intro) return; this.s.pts.explore += 5; this.save(); }
  /** An available quest is waiting on this live event right now: the host brings it on promptly (free food spawns, the Straight runs a story trivia round) instead of the player waiting on the clock or a random roll. */
  wantsEvent(id: Extract<Obj, { k: "event" }>["id"]): boolean { if (!this.active || !this.s.intro) return false; for (const q of S.available(this.s)) for (const l of this.leaves(S.objOf(q, this.s))) if (l.k === "event" && l.id === id) return true; return false; }
  /** Snow on the ground in the story's weather, as the sky draws it (world/sky.ts) and the snowball fight reads it (> 0.2). */
  private snowOn() { if (this.h.snowy) return this.h.snowy(); const w = this.wx; return !!w && Math.max(w.snowDepth * 12, w.snowing ? 0.35 : 0) > 0.2; }
  /** Dragon parade seen (host checks proximity to a running parade). */
  onEvent(id: Extract<Obj, { k: "event" }>["id"]) { if (!this.active || !this.s.intro) return; for (const q of S.available(this.s)) for (const l of this.leaves(S.objOf(q, this.s))) if (l.k === "event" && l.id === id) { this.advance(q); break; } }

  // ───────────────────────── completion ─────────────────────────
  private async completeQuest(q: Quest) {
    if (this.s.done[q.id]) return;
    this.s.done[q.id] = Date.now();
    const r = q.reward;
    this.s.pts[r.track] += r.pts;
    if (!this.h.online()) { if (r.bux) this.h.pay(r.bux, `story:${q.id}`); if (r.gift?.length) this.h.gift(r.gift); }
    else void Sync.claimQuest(q.id).then((c) => { if (c.ok) { this.s.claimed[q.id] = 1; if (c.balance != null) this.h.setBux(c.balance); if (r.gift?.length) this.h.gift(r.gift); this.save(); } else console.warn("story claim", q.id, c.error); });
    stinger("quest");
    this.h.toast(`★ ${q.title} complete · +${r.pts} points${r.bux ? ` · +${r.bux} Bux` : ""}`, 5000);
    if (q.done) this.queueText({ from: q.from, text: q.done, major: false });
    track("story_quest", { id: q.id });
    if (this.s.tracked === q.id) this.s.tracked = null;
    this.save();
    if (q.photo) this.takePhoto(q.id, q.photo, this.lastSpot);
    if (q.walk) await this.lastWalk();
    if (q.id === "y1f_unpack" && this.s.tut === "home") await this.campusOpens(true); // orientation 7 of 7
    const side = QUEST_BY_ID.get(q.id)?.side;
    if (!side && S.currentRequired(this.s)) this.maybeEncounter(q.id);
    if (!side && !S.currentRequired(this.s)) await this.chapterDone();
  }

  private async chapterDone() {
    while (this.busy) await new Promise((r) => setTimeout(r, 120));
    this.busy = true;
    try {
      const ch = this.s.ch, c = CHAPTERS[ch];
      if (c.courses.length && !this.s.transcripts.some((t) => t.ch === ch)) {
        const t = S.makeTranscript(this.s, ch); this.s.transcripts.push(t); this.save();
        await new Promise((r) => setTimeout(r, 1500));
        await UI.transcriptCard(t, c, { gpa: S.cumulativeGpa(this.s), credits: S.credits(this.s).earned }, ch + 1 < CHAPTERS.length ? `On to ${CHAPTERS[ch + 1].term === "Commencement" ? "Commencement" : `${YEAR_NAME[CHAPTERS[ch + 1].year]} ${CHAPTERS[ch + 1].term}`}` : "Continue");
      }
      if (ch + 1 < CHAPTERS.length) { this.s.ch = ch + 1; this.save(); }
    } finally { this.busy = false; }
  }

  private async ceremony() {
    const gpa = S.cumulativeGpa(this.s), score = S.gradScore(this.s), hon = S.honors(score), col = COLLEGES.find((c) => c.id === S.college(this.s));
    const bux = 500 + 20 * Object.keys(this.s.done).filter((id) => QUEST_BY_ID.get(id)?.side).length; // mirrors graduate_story()
    const visited = Object.keys(this.s.done).length;
    const ep = epilogue(this.s);
    await playFinale({
      riley: ep.riley, epilogue: ep.lines, decisions: decisions(this.s),
      name: this.h.name(), college: col?.name ?? "Gorge Town", classYear: S.classYear(this.s), gpa, honors: hon, score, points: S.totalPts(this.s), credits: S.credits(this.s).earned, bux,
      cast: [...new Set(["maya", "riley", "jordan", "sam", "priya", "dev", "alvarez", "nia", "theo", ...(COLLEGE_FRIEND[S.college(this.s) ?? ""] ?? [])])].map((id) => ({ name: cast(id).name, role: cast(id).role })),
      tour: TOUR,
      yearbook: YB.yearbookHtml(YB.photos(), { name: this.h.name(), classYear: S.classYear(this.s), decisions: decisions(this.s) }),
      stats: [["Quests completed", String(visited)], ["Cumulative GPA", gpa?.toFixed(2) ?? "—"], ["Big Red Points", S.totalPts(this.s).toLocaleString()],
        ["Homes", this.s.dorms.map((f) => HALLS.find((h) => h.fac === f)?.name ?? f).join(" → ") || "—"], ["Club", CLUBS.find((c) => c.id === S.club(this.s))?.name ?? "—"]],
    }, (x, z) => this.h.teleport(x, z));
    this.s.gradAt = Date.now(); this.s.gradScore = score;
    if (!this.h.online()) this.h.pay(bux, "story:graduation");
    else void Sync.graduate(score).then((c) => { if (c.ok && c.balance != null) this.h.setBux(c.balance); });
    this.h.teleport(520, 300);
    track("story_graduate", { score, honors: hon ?? "none" });
    this.save();
  }

  // ───────────────────────── move-in sweep, unpack coach, memories ─────────────────────────
  /**
   * Move-in day (chapter one): letterboxed camera sweep — establishing shot of your actual hall, down to its doorway,
   * cut into your room — about 7.5 s, any key / click / tap skips. Then the guided unpack coach takes over.
   */
  private async moveInSweep(hl: Hall) {
    const b = this.h.building(hl.fac), cam = this.h.camera?.();
    if (!b || !cam) { await this.h.enterRoom(hl.fac, "dorm"); return; }
    const e = b.entrances.find((q) => q.main) ?? b.entrances[0] ?? { x: b.cx + b.radius, z: b.cz };
    let nx = e.x - b.cx, nz = e.z - b.cz; const m = Math.hypot(nx, nz) || 1; nx /= m; nz /= m;
    const rot = (a: number) => [nx * Math.cos(a) - nz * Math.sin(a), nx * Math.sin(a) + nz * Math.cos(a)] as const;
    const gy = this.h.floorAt(b.cx, b.cz), ey = this.h.floorAt(e.x, e.z), R = Math.max(12, b.radius);
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const [ax, az] = rot(-0.75), [bx, bz] = rot(-0.18);
    const P0 = V(b.cx + ax * (R + 60), gy + 42, b.cz + az * (R + 60)), L0 = V(b.cx, gy + 9, b.cz);
    const P1 = V(b.cx + bx * (R + 24), gy + 15, b.cz + bz * (R + 24)), L1 = V((b.cx + e.x) / 2, gy + 6, (b.cz + e.z) / 2);
    const P2 = V(e.x + nx * 6.5, ey + 2.1, e.z + nz * 6.5), L2 = V(e.x, ey + 1.7, e.z);
    const room = roomNumber(hl.fac); // the number on your door and in the corridor (dorm/rooms.ts)
    let entered = false, load = 0;
    const t0 = performance.now();
    const enter = async () => { if (entered) return; entered = true; const l0 = performance.now(); await this.h.enterRoom(hl.fac, "dorm"); load = performance.now() - l0; this.h.freeze?.(true); };
    const log: string[] = [];
    const ov0 = cineOverlay(() => { this.cine.stop(); });
    const ov = { ...ov0, caption: (k: string, l: string, sub = "") => { log.push(`${k} | ${l}`); ov0.caption(k, l, sub); }, get skipped() { return ov0.skipped; } };
    this.h.freeze?.(true);
    const head = () => { const P = this.h.player().pos; return new THREE.Vector3(P.x, P.y + 1.35, P.z); };
    try {
      ov.caption("MOVE-IN DAY · " + UI.hallLabel(hl).toUpperCase(), hl.name, "Your home for the year.");
      const a = this.cine.play([move(3.0, P0, L0, P1, L1)]);
      await a; if (ov.skipped) return;
      ov.caption("MOVE-IN DAY", `Room ${room}`, "Orange carts, one elevator, eleven boxes.");
      await this.cine.play([move(2.0, P1, L1, P2, L2)]); if (ov.skipped) return;
      await ov.fade(1, 420);
      await enter();
      if (ov.skipped) return;
      ov.caption("YOUR ROOM", "Empty — for now.", `${hl.name} · Room ${room}`);
      void ov.fade(0, 500);
      await this.cine.play([dolly(1.7, head, 0.3, 1)]);
      track("story_sweep", { ms: Math.round(performance.now() - t0 - load), skipped: false });
    } finally {
      if (ov.skipped) track("story_sweep", { skipped: true });
      this.cine.stop();
      await enter(); // skipping still lands you in your room
      ov.close();
      this.h.freeze?.(false);
      this.sweepMs = { planned: 3000 + 2000 + 420 + 1700, shots: Math.round(performance.now() - t0 - load), roomLoad: Math.round(load), skipped: ov.skipped, captions: log, establish: Math.round(P0.distanceTo(new THREE.Vector3(e.x, ey, e.z))) };
      // the first yearbook photo: the establishing shot, rendered offscreen once you're in (no hitch mid-sweep)
      setTimeout(() => this.takePhoto("movein", `Move-in day · ${hl.name}`, undefined, { from: P0, to: L0 }), 600);
    }
  }

  /** Guided unpack: while chapter one's Unpack asks you to place things in your room, point at the next button. */
  private coachTick() {
    const cur = S.currentRequired(this.s), o = cur && S.objOf(cur, this.s);
    if (cur?.id === "y1f_unpack" && o?.k === "decorate" && this.h.inOwnRoom() && UI.overlays === 0) this.coach.show(this.h.placed(), o.n);
    else if (this.coach.visible) this.coach.hide();
  }

  /** Where the last finished objective happened (the photo frames it if you've wandered off). */
  private lastSpot: { x: number; z: number } | undefined;
  private remember(q: Quest, o: Obj | undefined) {
    if (!o) return;
    for (const l of this.leaves(o)) {
      const t = l.k === "talk" ? (l.at === "home" ? null : this.place(l.at)) : l.k === "go" || l.k === "enter" || l.k === "play" ? this.target(l) : null;
      if (!t) continue;
      this.lastSpot = { x: t.x, z: t.z };
      if (!this.s.seen.some((x) => x.n === t.name)) { this.s.seen.push({ n: t.name, x: Math.round(t.x), z: Math.round(t.z), ch: this.s.ch, q: q.title }); if (this.s.seen.length > 60) this.s.seen.shift(); }
      return;
    }
  }

  /** A yearbook photo, rendered offscreen: of you if you're outdoors (near `at`), else of the place. */
  private takePhoto(id: string, caption: string, at?: { x: number; z: number }, shot?: { from: THREE.Vector3; to: THREE.Vector3 }) {
    const c = S.chapter(this.s), p = ithacaParts(this.clock.now());
    const mon = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][p.m];
    const sub = `${c.term === "Commencement" ? "Commencement" : `${YEAR_NAME[c.year]} ${c.term}`} · ${mon} ${p.d}, ${p.y}`;
    let img: string | null = null;
    const r = this.world.renderer;
    if (r) {
      let from: THREE.Vector3, to: THREE.Vector3;
      const P = this.h.player().pos, ry = this.h.player().ry;
      if (shot) ({ from, to } = shot);
      else if (!this.h.inside() && (!at || Math.hypot(P.x - at.x, P.z - at.z) < 90)) {
        const fx = -Math.sin(ry), fz = -Math.cos(ry); // the avatar faces -z at ry 0
        from = new THREE.Vector3(P.x + fx * 3.3 + fz * 0.9, P.y + 1.75, P.z + fz * 3.3 - fx * 0.9); to = new THREE.Vector3(P.x - fx * 1.5, P.y + 1.25, P.z - fz * 1.5);
      } else {
        const s = at ?? { x: P.x, z: P.z }, y = this.h.floorAt(s.x, s.z);
        from = new THREE.Vector3(s.x + 16, y + 7, s.z + 16); to = new THREE.Vector3(s.x, y + 3, s.z);
      }
      this.world.setBeacon(null); // no quest beacon in the memories (the tracker puts it back next check)
      img = YB.snap(r, this.h.scene, from, to);
    }
    YB.addPhoto({ id, caption, sub, img, at: Date.now() });
    if (id !== "movein") this.h.toast(`📸 Yearbook: “${caption}” saved (Phone → Story → Record).`, 4500);
  }

  /** After a required quest: maybe a random campus encounter (one open at a time, one a semester). */
  private maybeEncounter(after: string) {
    const c = S.chapter(this.s); if (c.term === "Commencement" || this.encOff || this.s.tut !== "done") return;
    const e = rollEncounter({ seed: this.s.startedAt, after, year: c.year, month: ithacaParts(this.clock.now()).m, done: this.s.done, open: this.s.enc, ch: this.s.ch });
    if (e) setTimeout(() => this.openEncounter(e.q.id), 2500);
  }
  /** A seasonal encounter left open past its season (a snow day in April) quietly closes; it may come back later. */
  private expireEncounters() {
    const m = ithacaParts(this.clock.now()).m, winter = m === 11 || m <= 2, warm = m >= 3 && m <= 9;
    for (const id of Object.keys(this.s.enc)) {
      const e = ENC_BY_ID.get(id); if (!e || this.s.done[id] || e.when === "any" || (e.when === "winter" ? winter : warm)) continue;
      delete this.s.enc[id]; if (this.s.tracked === id) this.s.tracked = null;
      this.h.toast(`${e.q.title}: the moment passed. (Campus has more where that came from.)`, 4500); this.save();
    }
  }
  private openEncounter(id: string) {
    const e = ENC_BY_ID.get(id); if (!e || this.s.done[id] || !this.active) return;
    this.s.enc[id] = this.s.ch;
    if (!this.s.tracked) this.s.tracked = id;
    this.queueText({ from: e.q.from, text: `${e.q.sms}\n\n(Campus encounter — the tracker follows it now. Phone → Story switches back.)`, major: true, q: id });
    this.onObjStart(e.q);
    track("story_encounter", { id });
    this.save();
  }

  /**
   * Senior year's last walk: a montage across the real places you went for quests (one per year where possible),
   * the camera circling each while the caption names the semester. Scripted moves, then back to where you stood.
   */
  private async lastWalk() {
    const cam = this.h.camera?.(); if (!cam) return;
    const stops: { n: string; x: number; z: number; label: string }[] = [];
    const first = HALLS.find((h) => h.fac === this.s.dorms[0]), fb = first && this.h.building(first.fac);
    if (first && fb) stops.push({ n: first.name, x: fb.cx, z: fb.cz, label: "Freshman Fall · Move-In Day" });
    const byCh = new Map<number, S.Save["seen"][number]>();
    for (const x of this.s.seen) if (!byCh.has(x.ch) && !stops.some((s) => s.n === x.n)) byCh.set(x.ch, x);
    const pick = [...byCh.values()].sort((a, b) => a.ch - b.ch);
    const want = 5, step = Math.max(1, pick.length / want);
    for (let i = 0; i < pick.length && stops.length < 6; i += step) { const x = pick[Math.floor(i)]; const c = CHAPTERS[x.ch]; stops.push({ n: x.n, x: x.x, z: x.z, label: `${YEAR_NAME[c.year]} ${c.term} · ${x.q}` }); }
    if (!stops.length) return;
    const P = this.h.player().pos, back = { x: P.x, z: P.z };
    const ov = cineOverlay(() => this.cine.stop());
    this.busy = true; this.h.freeze?.(true);
    try {
      for (let i = 0; i < stops.length && !ov.skipped; i++) {
        const s = stops[i];
        this.h.teleport(s.x + 30, s.z + 30); this.h.freeze?.(true);
        ov.caption(`THE LAST WALK · ${i + 1} OF ${stops.length}`, s.n, s.label);
        const c = new THREE.Vector3(s.x, this.h.floorAt(s.x, s.z), s.z), a0 = (i * 1.7) % (Math.PI * 2);
        await this.cine.play([orbit(1.9, c, 26, 10, a0, a0 + 0.45, 4)]);
      }
      if (!ov.skipped) {
        this.h.teleport(back.x, back.z); this.h.freeze?.(true);
        ov.caption("THE LAST WALK", "Four years. Same slope.", "Commencement is in a few weeks.");
        const c = new THREE.Vector3(back.x, this.h.floorAt(back.x, back.z), back.z);
        await this.cine.play([orbit(2.4, c, 14, 5, 0.3, 0.9, 1.6)]);
      }
    } finally {
      this.cine.stop(); this.h.teleport(back.x, back.z); ov.close(); this.h.freeze?.(false); this.busy = false;
    }
  }

  // ───────────────────────── places, NPCs, tracker ─────────────────────────
  /** Main-entrance spot of a building, a little outside the door. */
  spotFor(b: Building): { x: number; z: number } {
    // DESTINATIONS: a venue's own spot (Schoellkopf: the field), else 3.5 m out from the main door — the door the pin,
    // Travel and the near model all use (a surveyed entrance point can sit metres inside the walls: Barton's is 6 m in)
    const v = venueSpot(b.rec.fac); if (v) return { x: v.x, z: v.z };
    const d = this.entranceOut(b); if (!d) return { x: b.cx + b.radius + 4, z: b.cz };
    const p = { x: d.x + d.nx * 3.5, z: d.z + d.nz * 3.5 }, sh = spotHost();
    return sh ? openSpot(sh, p.x, p.z, { x: d.x, z: d.z }, sh.floorAt(d.x + d.nx * 0.8, d.z + d.nz * 0.8)) : p;
  }
  /**
   * DESTINATIONS: the main entrance on the footprint edge, facing out (story/targets.ts entranceEdge) — from the survey,
   * so a spot or NPC placed from it stays put when the near model (and its doors) streams in; else the door.
   */
  private entranceOut(b: Building): { x: number; z: number; nx: number; nz: number } | null {
    const e = entranceEdge(spotHost(), b.entrances, b.rec.ring); if (e) return e;
    // no entrance on the footprint edge: the surveyed point, facing away from the centre (never the near model's doors:
    // a building with no survey gets one invented door, on whichever side — the eHub's NPC jumped 50 m when it built)
    const s = b.entrances.find((q) => q.main) ?? b.entrances[0]; if (!s) return null;
    const nx = s.x - b.cx, nz = s.z - b.cz, m = Math.hypot(nx, nz) || 1;
    return { x: s.x, z: s.z, nx: nx / m, nz: nz / m };
  }
  place(p: Place): { x: number; z: number; r: number; name: string } | null {
    if (p === "home") { const hl = this.h.home(); const b = hl && this.h.building(hl.fac); if (!b || !hl) return null; const s = this.spotFor(b); return { ...s, r: 10, name: hl.name }; }
    if ("fac" in p) { const b = this.h.building(p.fac); if (!b) return null; const s = p.r && !venueSpot(p.fac) ? { x: b.cx, z: b.cz } : this.spotFor(b); return { ...s, r: p.r ?? 10, name: b.facts?.name ?? p.fac }; }
    return { x: p.x, z: p.z, r: p.r ?? 12, name: p.name };
  }
  /** Where an objective points (null: nowhere / indoors objective). */
  target(o: Obj): { x: number; z: number; r: number; name: string; fac?: string } | null {
    switch (o.k) {
      case "go": return this.place(o.at);
      case "talk": { const n = this.npcSpot(o); return n ? { ...n, r: 4, name: cast(o.npc).name } : null; }
      case "time": return o.at ? this.place(o.at) : null;
      case "enter": { const b = this.h.building(o.fac[0]); return b ? { ...this.spotFor(b), r: 6, name: b.facts?.name ?? o.fac[0], fac: o.fac[0] } : null; }
      case "room": case "decorate": { const hl = this.h.home(); const b = hl && this.h.building(hl.fac); return b && hl ? { ...this.spotFor(b), r: 6, name: hl.name, fac: hl.fac } : null; }
      case "play": {
        const a = this.h.activities().find((x) => x.key === o.key); if (!a) return null;
        if (a.venue.marker) return { x: a.venue.marker.x, z: a.venue.marker.z, r: 4, name: a.venue.marker.label };
        if (a.venue.fac) { const b = this.h.building(a.venue.fac); if (b) return { ...this.spotFor(b), r: 6, name: b.facts?.name ?? a.title, fac: a.venue.fac }; }
        return null;
      }
      case "tut": return o.via ? this.target(o.via) : null;
      case "event": return o.id === "trivia" ? this.target(TRIVIA_ENTER) : o.id === "snowball" ? this.place(SPOT.artsQuad) : null; // snow or not: events/snowball.ts stages the fight for the step
      case "any": { for (const l of o.of) { if (l.k === "play") { const a = this.h.activities().find((x) => x.key === l.key); if (a?.unavailable?.({ snow: Math.min(1, (this.wx?.snowDepth ?? 0) * 12), season: 0, night: 0 } as never, gameNow())) continue; } const t = this.target(l); if (t) return t; } return null; }
      default: return null;
    }
  }
  /** NPC stands a few metres off the place: out from a building's door (never against the wall), or around a spot. */
  private npcSpot(o: Extract<Obj, { k: "talk" }>) {
    const sp = this.npcSpot0(o); if (!sp) return null;
    // keep clear of activity markers: their "Play" prompt outranks every other prompt in main.ts
    for (const a of this.h.activities()) {
      const m = a.venue.marker; if (!m) continue;
      let dx = sp.x - m.x, dz = sp.z - m.z; const d = Math.hypot(dx, dz);
      if (d < 6) { if (d < 0.01) { dx = 1; dz = 0; } const k = 6.5 / (d || 1); sp.x = m.x + dx * k; sp.z = m.z + dz * k; }
    }
    // DESTINATIONS: never inside a wall / the stands, and on the level of the place it belongs to (on the bridge deck,
    // not down in the gorge beside it)
    const sh = spotHost(); if (sh) return openSpot(sh, sp.x, sp.z, { x: sp.ax, z: sp.az }, sh.floorAt(sp.ax, sp.az));
    return sp;
  }
  private npcSpot0(o: Extract<Obj, { k: "talk" }>) {
    const off = ([...o.npc].reduce((a, c) => a + c.charCodeAt(0), 0) % 5) - 2; // -2..2: side by side when several stand together
    const fac = o.at === "home" ? this.h.home()?.fac : typeof o.at === "object" && "fac" in o.at ? o.at.fac : null;
    const b = fac ? this.h.building(fac) : undefined;
    if (b) {
      // DESTINATIONS: a venue's spot (on the field, side by side), else out from the main door along its normal
      const v = venueSpot(b.rec.fac);
      if (v) { let dx = v.fx - v.x, dz = v.fz - v.z; const m = Math.hypot(dx, dz) || 1; dx /= m; dz /= m; return { x: v.x + dx * 4 - dz * off * 1.6, z: v.z + dz * 4 + dx * off * 1.6, ax: v.x, az: v.z }; }
      const s = this.spotFor(b), d = this.entranceOut(b);
      let dx = d ? d.nx : s.x - b.cx, dz = d ? d.nz : s.z - b.cz; const m = Math.hypot(dx, dz) || 1; dx /= m; dz /= m;
      return { x: s.x + dx * 2.5 - dz * off * 1.4, z: s.z + dz * 2.5 + dx * off * 1.4, ax: s.x, az: s.z };
    }
    const p = this.place(o.at); if (!p) return null;
    const ang = ((off + 2) / 5) * Math.PI * 2;
    return { x: p.x + Math.cos(ang) * 4.5, z: p.z + Math.sin(ang) * 4.5, ax: p.x, az: p.z };
  }
  private placeNpcs() {
    const list: { id: string; x: number; z: number; q: Quest; o: Extract<Obj, { k: "talk" }> }[] = [];
    for (const q of S.available(this.s)) for (const l of this.leaves(S.objOf(q, this.s))) if (l.k === "talk" && !list.some((n) => n.id === l.npc)) { const s = this.npcSpot(l); if (s) list.push({ id: l.npc, ...s, q, o: l }); }
    // orientation: Maya already waits at the carts while you follow the pin to her (no prompt until it's her step)
    const tg = this.tutO(), nx = tg !== null ? TUT_QUEST.objs[tg + 1] : null;
    const early = tg !== null && TUT_QUEST.objs[tg]?.k === "go" && nx?.k === "talk" ? (() => { const sp = this.npcSpot(nx); return sp ? { id: nx.npc, ...sp } : null; })() : null;
    this.world.setNpcs(early ? [...list, early] : list);
    if (this.h.inside()) { if (this.promptNpc) { this.promptNpc = null; this.h.setPrompt(null); } return; }
    const P = this.h.player().pos;
    const near = list.find((n) => Math.hypot(n.x - P.x, n.z - P.z) < 3.4);
    if (near) { if (this.promptNpc !== near.id) { this.promptNpc = near.id; this.h.setPrompt(`Talk to ${cast(near.id).name}`, () => void this.talk(near.q, near.o)); } }
    else if (this.promptNpc) { this.promptNpc = null; this.h.setPrompt(null); }
  }

  /** Quest the tracker follows: a tracked side quest, else the current required one, else the first side. */
  focus(): Quest | null {
    if (this.s.tut === "orient" && this.active) return TUT_QUEST;
    const av = S.available(this.s);
    return av.find((q) => q.id === this.s.tracked) ?? S.currentRequired(this.s) ?? av[0] ?? null;
  }
  private kicker() {
    if (this.tutorial) { const o = this.tutO(); const g = o === null ? TUT_ROOM_GROUP : tutGroup(o); return `ORIENTATION · ${g + 1} OF ${TUT_GROUPS.length}`; }
    const c = S.chapter(this.s); return c.term === "Commencement" ? "COMMENCEMENT" : `${YEAR_NAME[c.year]} ${c.term} · Ch. ${this.s.ch + 1}`.toUpperCase(); }
  // ───────────────────────── where you've been (reach.ts): Travel only goes there ─────────────────────────
  private reachObj: Reach | null = null;
  private reach() { if (!this.reachObj || this.reachObj.arr !== this.s.walked) this.reachObj = new Reach((this.s.walked ??= [])); return this.reachObj; }
  private walkPrev: { x: number; z: number; t: number } | null = null;
  /** After a teleport (Travel, a scripted move): the landing spot, which doesn't count until you walk ~30 m off it. */
  private landing: { x: number; z: number } | null = null;
  private walkSavedAt = 0;
  /** ~6×/s outdoors: mark the ground under you as reached, unless you just teleported there. */
  private walkTick() {
    if (this.h.inside()) return; // the last outdoor spot stays (you leave by the door you came in by)
    const P = this.h.player().pos, now = performance.now(), L = this.walkPrev;
    // a jump no walk, scooter or bus could make in the time since the last sample = a teleport
    if (L && Math.hypot(P.x - L.x, P.z - L.z) > 30 + 40 * ((now - L.t) / 1000)) this.landing = { x: P.x, z: P.z };
    this.walkPrev = { x: P.x, z: P.z, t: now };
    if (this.landing) { if (Math.hypot(P.x - this.landing.x, P.z - this.landing.z) < 30) return; this.landing = null; }
    if (this.reach().add(P.x, P.z) && now - this.walkSavedAt > 5000) { this.walkSavedAt = now; this.save(); }
  }
  /** Where Travel would take you for this objective (its target, else the guide's pin: the nearest find). */
  private travelPoint(o: Obj): { x: number; z: number } | null { return this.target(o) ?? this.guideNow?.point ?? null; }
  /** Travel may go to objective o: you've been there before — or it's the orientation's Travel lesson. */
  private reached(q: Quest, o: Obj): boolean {
    if (q.id === TUT_ID && o.k === "tut" && o.id === "travel") return true;
    const tp = this.travelPoint(o);
    return !tp || this.reach().near(tp.x, tp.z);
  }

  private renderTracker() {
    if (this.s.gradAt) { this.tracker.set({ kicker: "ALUM", quest: "You graduated!", obj: "Campus is yours. Phone → Story has your diploma and transcript.", buttons: [] }); this.world.setBeacon(null); return; }
    const q = this.focus(); if (!q) { this.tracker.hide(); this.world.setBeacon(null); return; }
    const o = S.objOf(q, this.s)!; const t = this.target(o);
    const P = this.h.player().pos, inside = this.h.inside();
    const buttons: { id: string; label: string; go?: boolean }[] = [];
    if (o.k === "choice") buttons.push({ id: "act", label: "Decide", go: true });
    if (o.k === "dorm") buttons.push({ id: "act", label: "Choose your dorm", go: true });
    if (o.k === "move") buttons.push({ id: "act", label: "Choose housing", go: true });
    if (o.k === "room" || o.k === "decorate") { if (!this.h.inOwnRoom() && this.h.home()) buttons.push({ id: "room", label: "Go to room", go: true }); }
    if (o.k === "decorate" && this.h.inOwnRoom() && !this.lockReason("store")) buttons.push({ id: "phone", label: "Decor store" });
    if (o.k === "time") {
      const hr = nyHour(); const tAt = this.timeAt.get(q.id) ?? 0;
      if (!inWindow(hr, o.from, o.to) && (tAt > 0 || !o.at)) buttons.push({ id: "wait", label: `Skip to ${fmtHour(o.from)}`, go: true });
    }
    const g = (this.guideNow = this.guide(q, o));
    const tp = t ?? g.point ?? null; // collect steps have no fixed target: the pin (nearest find) is where Travel goes
    let note: string | undefined;
    if (tp && !g.here && (inside || Math.hypot(tp.x - P.x, tp.z - P.z) > 25) && o.k !== "room" && o.k !== "decorate" && !this.lockReason("travel")) {
      // P0.4: Travel only to places you've reached yourself; the first time, you walk (the arrow takes the right bridge)
      if (this.reached(q, o)) buttons.push({ id: "travel", label: "Travel", go: !buttons.some((b) => b.go) });
      else note = inside ? "First time: head out and walk there — follow the arrow." : "First time: walk there — follow the arrow.";
    }
    if (this.tutorial) buttons.push({ id: "skiptut", label: "Skip tutorial" });
    let objText = o.t;
    if (o.k === "collect") objText += ` (${Math.max(0, Math.min(o.n, this.h.collected() - (this.prog(q).base ?? 0)))}/${o.n})`;
    if (o.k === "decorate") objText += ` (${Math.min(o.n, this.h.placed())}/${o.n})`;
    if (o.k === "time" && !inWindow(nyHour(), o.from, o.to)) objText += ` — it's ${fmtHour(nyHour())} in Ithaca`;
    const side = QUEST_BY_ID.get(q.id)?.side;
    if (q.id === TUT_ID) objText = o.t;
    this.tracker.set({ kicker: (side ? "SIDE QUEST · " : "") + this.kicker(), quest: q.title, obj: `${objText}${q.objs.length > 1 && q.id !== TUT_ID ? ` · ${(this.prog(q).o ?? 0) + 1}/${q.objs.length}` : ""}`, dist: t && !inside ? Math.hypot(t.x - P.x, t.z - P.z) : null, inside: inside && !!t, buttons, how: g.how, wait: g.wait, note });
    // phones: the orientation card stands in for the tracker (one card, not two) — except at Travel, which it teaches
    this.tracker.el.classList.toggle("sy-tk-off", q.id === TUT_ID && this.tut.touch && !(o.k === "tut" && o.id === "travel"));
    this.arrival(q, o, g, t);
    this.world.setBeacon(t && !inside ? t : null);
    // bearing relative to the camera's look direction (falls back to the avatar's facing)
    if (t && !inside) {
      const cam = this.world.camera; let fx: number, fz: number;
      if (cam) { const e = cam.matrixWorld.elements; fx = -e[8]; fz = -e[10]; } else { const ry = this.h.player().ry; fx = -Math.sin(ry); fz = -Math.cos(ry); }
      const h = nextHop(P, t), dx = h.x - P.x, dz = h.z - P.z; // ui/route.ts: via the bridge when a gorge is in the way
      // screen-up = forward; clockwise positive
      this.tracker.setArrow(Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz));
    } else this.tracker.setArrow(null);
  }

  private async button(id: string) {
    if (id === "skiptut") return this.skipTutorial();
    const q = this.focus(); if (!q) return; const o = S.objOf(q, this.s); if (!o) return;
    if (id === "act") return this.act(q, o);
    if (id === "room") { const hl = this.h.home(); if (hl) await this.h.enterRoom(hl.fac, "dorm"); return; }
    if (id === "phone") return this.h.openPhone();
    if (id === "travel") { if (this.lockReason("travel") || !this.reached(q, o)) return; return this.travel(q, o); }
    if (id === "wait" && o.k === "time") {
      this.busy = true;
      try { await UI.infoCard("TIME PASSES", `Hours later…`, `You wait it out until ${fmtHour(o.from)}. (Ithaca's real clock didn't move — the story did.)`); } finally { this.busy = false; }
      this.advance(q);
    }
  }

  // ───────────────────────── objective guidance ─────────────────────────
  /** The leaf of an `any` the tracker points at (the first available option with a target), else o itself. */
  private leafOf(o: Obj): Obj {
    if (o.k === "tut" && o.via) return o.via;
    if (o.k !== "any") return o;
    for (const l of o.of) { if (l.k === "play" && this.unavailable(l.key)) continue; if (this.target(l)) return l; }
    return o.of[0];
  }
  private act0(key: string) { return this.h.activities().find((a) => a.key === key); }
  private unavailable(key: string): string | null {
    const a = this.act0(key); if (!a?.unavailable) return null;
    try { return a.unavailable({ snow: Math.min(1, (this.wx?.snowDepth ?? 0) * 12), season: 0, night: 0 } as never, gameNow()); } catch { return null; }
  }
  /** A building's door to use: its main architectural door (once built near you), else the main entrance point. */
  private doorOf(b: Building): { x: number; z: number; nx: number; nz: number; real?: boolean } {
    // DESTINATIONS: the same door far and near (far: the main surveyed entrance on the footprint edge, facing out)
    const d = usableDoor(spotHost(), b.doors.length ? b.doors : this.h.doorsOf?.(b) ?? [], b.entrances, b.rec.ring);
    if (d) return { x: d.x, z: d.z, nx: d.nx, nz: d.nz, real: true };
    const e = b.entrances.find((q) => q.main) ?? b.entrances[0] ?? { x: b.cx + b.radius, z: b.cz };
    let nx = e.x - b.cx, nz = e.z - b.cz; const m = Math.hypot(nx, nz) || 1; nx /= m; nz /= m;
    return { x: e.x, z: e.z, nx, nz };
  }
  private bname(b: Building | undefined, fac: string) { return b?.facts?.name ?? fac; }
  /**
   * What to do right now, in words, and where exactly: the instruction line ("Press E at the glowing “The Prelim”
   * marker…"), what a gated step is waiting for, and the precise interaction point for the pin (indoors: the hotspot,
   * or the way through to it).
   */
  guide(q: Quest, o: Obj): Guide {
    const r = this.guide0(q, o);
    // indoors with an outdoor goal: pin the way out
    if (this.h.inside() && r.point && !r.point.indoor && !this.h.inOwnRoom()) {
      const ex = this.h.indoor?.()?.exits.find((e) => e.to === "outside");
      if (ex) return { ...r, point: { x: ex.pos.x, y: ex.pos.y + 1.8, z: ex.pos.z, label: `Exit · ${ex.label}`, indoor: true } };
    }
    return r;
  }
  private guide0(q: Quest, o: Obj): Guide {
    const P = this.h.player().pos, inside = this.h.inside(), here = this.h.insideFac();
    const L = this.leafOf(o);
    const alt = o.k === "any" && o.of.length > 1 ? ` (Or: ${o.of.filter((x) => x !== L).map((x) => x.t).join(" / ")}.)` : "";
    const closed = o.k === "any" ? o.of.map((x) => (x.k === "play" ? this.unavailable(x.key) : null)).find(Boolean) ?? undefined : undefined;
    const g = (x: Guide): Guide => ({ ...x, how: x.how + alt, wait: x.wait ?? (closed ? `${closed} Use the other option.` : undefined) });
    const lift = (x: number, z: number, y = 2.7) => this.h.floorAt(x, z) + y;
    const out = (fac: string | null) => (inside && here !== fac ? `You're inside ${this.bname(this.h.building(here ?? ""), here ?? "")}: walk out the way you came. ` : "");
    if (o.k === "tut") return o.via ? { how: `Press Travel (above) to go straight to ${this.target(o.via)?.name ?? "it"}.` } : { how: this.tut.touch ? "Follow the orientation card on screen." : "Follow the orientation card at the bottom of the screen.", here: true };
    switch (L.k) {
      case "go": { const t = this.place(L.at); if (!t) return { how: L.t };
        return g({ how: `${out(null)}Walk into the glowing ring at ${t.name}.`, point: { x: t.x, y: lift(t.x, t.z), z: t.z, label: t.name } }); }
      case "time": {
        const t = L.at ? this.place(L.at) : null, now = nyHour(), open = inWindow(now, L.from, L.to);
        const win = `${fmtHour(L.from)} and ${fmtHour(L.to)}`;
        return g({ how: t ? `Be at ${t.name} (pinned) between ${win}.` : `Wait for ${win}.`, wait: open ? undefined : `Unlocks at ${fmtHour(L.from)} (it's ${fmtHour(now)} in the story). ${t ? "Once you're there, press “Skip to " + fmtHour(L.from) + "”." : "Press “Skip to " + fmtHour(L.from) + "”."}`,
          point: t ? { x: t.x, y: lift(t.x, t.z), z: t.z, label: t.name } : undefined });
      }
      case "enter": {
        const b = this.h.building(L.fac[0]); const nm = this.bname(b, L.fac[0]); if (!b) return { how: L.t };
        const d = this.doorOf(b);
        if (!b.doors.length && !b.entrances.length) return g({ how: `${out(L.fac[0])}Walk right up to ${nm} (pinned) and press E when it says “Enter ${b.facts?.short ?? nm}”.`, point: (() => { const e = this.doorless(b) ?? this.doorOf(b); return { x: e.x, y: lift(e.x, e.z, 2.9), z: e.z, label: `${b.facts?.short ?? nm} · door` }; })() });
        return g({ how: `${out(L.fac[0])}Walk into ${nm} through the door under the pin (press E when it says “Enter”).`, point: { x: d.x, y: lift(d.x, d.z, 2.9), z: d.z, label: `${b.facts?.short ?? nm} · door` } });
      }
      case "talk": {
        const n = this.npcSpot(L); const who = cast(L.npc).name; if (!n) return { how: L.t };
        return g({ how: `${out(null)}Walk up to ${who} (pinned) and press E — or tap “Talk to ${who}”.`, point: { x: n.x, y: lift(n.x, n.z, 2.6), z: n.z, label: who } });
      }
      case "play": {
        const a = this.act0(L.key); if (!a) return { how: L.t, wait: "This activity isn't available in this build." };
        const need = L.pass ? " Pass it to finish this step (you can retry)." : L.min != null ? ` Score at least ${L.min}.` : "";
        const un = this.unavailable(L.key) ?? undefined;
        const fac = a.venue.fac ?? null, b = fac ? this.h.building(fac) : undefined, nm = this.bname(b, fac ?? "");
        if (a.venue.hotspot && fac && (!a.venue.marker || (inside && here === fac))) {
          if (inside && here === fac) {
            const io = this.h.indoor?.();
            const hs = io?.hotspots.find((h) => h.id === a.venue.hotspot);
            if (hs) return g({ how: `Walk to “${hs.label}” (pinned) and press E to start ${a.title}.${need}`, wait: un, point: { x: hs.pos.x, y: hs.pos.y + 1.6, z: hs.pos.z, label: hs.label, indoor: true }, here: true });
            const ex = io?.exits.find((e) => e.to !== "outside");
            if (ex) return g({ how: `${a.title} is further in: go through “${ex.label}” (pinned), then press E at “${a.title}”.`, wait: un, point: { x: ex.pos.x, y: ex.pos.y + 1.8, z: ex.pos.z, label: ex.label, indoor: true }, here: true });
            return g({ how: `Find the ${a.title} spot in here and press E.${need}`, wait: un, here: true });
          }
          if (!b) return { how: L.t };
          const d = this.doorOf(b);
          if (!b.doors.length && !b.entrances.length) return g({ how: `${out(fac)}Walk right up to ${nm} (pinned) and press E when it says “Enter ${b.facts?.short ?? nm}”; inside, the pin leads to ${a.title} — press E there.${need}`, wait: un, point: (() => { const e = this.doorless(b) ?? this.doorOf(b); return { x: e.x, y: lift(e.x, e.z, 2.9), z: e.z, label: `${b.facts?.short ?? nm} · door` }; })() });
          return g({ how: `${out(fac)}Walk into ${nm} (door pinned); inside, the pin leads to ${a.title} — press E there.${need}`, wait: un, point: { x: d.x, y: lift(d.x, d.z, 2.9), z: d.z, label: `${b.facts?.short ?? nm} · door` } });
        }
        const m = a.venue.marker;
        if (m) return g({ how: `${out(null)}Press E at the glowing “${m.label}” marker (pinned) to start ${a.title}.${need}`, wait: un, point: { x: m.x, y: lift(m.x, m.z, 2.4), z: m.z, label: m.label } });
        return g({ how: L.t, wait: un });
      }
      case "collect": {
        const c = this.h.findNear?.(P.x, P.z);
        const left = Math.max(0, L.n - (this.h.collected() - (this.prog(q).base ?? this.h.collected())));
        return g({ how: `Find ${left} more lost ID${left === 1 ? "" : "s"} or plaque${left === 1 ? "" : "s"} anywhere on campus — the pin shows the nearest. Walk through a floating ID card; press E at a bronze plaque.`,
          point: c && !inside ? { x: c.x, y: lift(c.x, c.z, 2.2), z: c.z, label: c.kind === "id" ? "Lost ID" : c.name } : undefined });
      }
      case "room": return { how: this.h.inOwnRoom() ? "You're in your room." : `Press “Go to room” in this panel (or walk into ${this.h.home()?.name ?? "your hall"}).` };
      case "decorate": return { how: this.h.inOwnRoom() ? "Press Decorate (bottom left), pick something you own, then click the floor or a wall and Place. Buy more in Phone → Store → Decor." : "Press “Go to room” in this panel, then Decorate.", here: this.h.inOwnRoom() };
      case "event": {
        const E: Record<string, [string, string]> = {
          free_food: ["A free-food alert goes out within a few seconds (outdoors): a toast says where — walk there and grab a plate.", "Waiting for the free-food alert (step outside if you're indoors)."],
          tourist: ["A lost visitor waves you down within a few seconds (outdoors): walk up, press the prompt and lead them to the building they ask for.", "Waiting for a lost visitor (step outside if you're indoors)."],
          snowball: ["Walk onto the Arts Quad (pinned): Dev and Omar are waiting with snowballs. Land 3 hits to win the fight.", "Walk onto the Arts Quad (pinned): no snow yet, so Dev and Omar hauled Lynah's Zamboni shavings over. Land 3 hits to win the fight."],
          trivia: ["Walk into Willard Straight Hall: a Trivia Night round starts for you a few seconds after you arrive.", "Head into Willard Straight Hall to play."],
          dragon: ["Dragon Day's parade crosses the Arts Quad: be there when it runs.", "Waiting for the Dragon Day parade."],
        };
        const [h, w] = E[L.id] ?? [L.t, "Waiting for a live campus event."];
        if (L.id === "trivia") { // DESTINATIONS: pin the Straight's door; inside, the round comes to you
          if (here === TRIVIA_VENUE.fac) return g({ how: "You're in Willard Straight Hall: the Trivia Night round starts in a few seconds.", here: true });
          const b = this.h.building(TRIVIA_VENUE.fac);
          if (b) { const d = (!b.doors.length && !b.entrances.length ? this.doorless(b) : null) ?? this.doorOf(b);
            return g({ how: `${out(TRIVIA_VENUE.fac)}${h}`, wait: w, point: { x: d.x, y: lift(d.x, d.z, 2.9), z: d.z, label: `${b.facts?.short ?? TRIVIA_VENUE.name} · Trivia Night` } }); }
        }
        if (L.id === "snowball") { // the fight comes to you on the quad (events/snowball.ts sparring partners) once there's snow
          const Q = SPOT.artsQuad;
          return g({ how: `${out(null)}${this.snowOn() ? h : w}`, point: { x: Q.x, y: lift(Q.x, Q.z, 2.4), z: Q.z, label: "Arts Quad · snowball fight" } });
        }
        return g({ how: h, wait: w });
      }
      case "choice": return { how: "Press “Decide” in this panel to choose.", here: true };
      case "dorm": return { how: "Press “Choose your dorm” in this panel.", here: true };
      case "move": return { how: "Press “Choose housing” in this panel.", here: true };
      case "reqs": {
        const miss = S.requirements(this.s).filter((r) => !r.ok);
        return { how: miss.length ? "Finish what's missing — side quests (Phone → Story) add points." : "All set — the registrar is checking.", wait: miss.length ? `Missing: ${miss.map((r) => `${r.label} (${r.detail.replace(/\.$/, "")})`).join("; ")}.` : undefined, here: true };
      }
      case "ceremony": return { how: "The ceremony starts on its own.", here: true };
      default: return { how: L.t };
    }
  }

  /** First time you're near the objective's spot (walking or Travel): a banner with exactly what to do. */
  private arrival(q: Quest, o: Obj, g: Guide, t: { x: number; z: number; r: number; name: string } | null) {
    if (q.id === TUT_ID) return; // the orientation card already says what to do here
    const key = `${q.id}:${this.s.prog[q.id]?.o ?? 0}`;
    if (this.arrivedKey === key) return;
    if (o.k === "decorate" && this.coach.visible) { this.arrivedKey = key; return; } // the unpack coach already guides it
    const P = this.h.player().pos;
    // the pinned interaction point (a door can be 30 m from the building's nominal spot), else the target
    const at = g.point && !g.point.indoor ? { ...g.point, r: t?.r && t.r > 12 ? t.r : 4 } : t;
    const near = g.here || (g.point?.indoor ?? false) || (!!at && !this.h.inside() && Math.hypot(at.x - P.x, at.z - P.z) < Math.max(at.r, 6) + 20);
    if (!near) return;
    this.arrivedKey = key;
    const where = t?.name ?? g.point?.label ?? this.h.building(this.h.insideFac() ?? "")?.facts?.name ?? "";
    // never a second copy of what's already on screen: an activity card (snowball scoreboard, challenge) is the guide
    // now; when the tracker card shows the action line, the banner is one line ("You're at …") — and none on a phone
    if (activityUp()) return;
    const tk = this.tracker.el, tkHow = !tk.hidden && !tk.classList.contains("sy-tk-off") && !tk.classList.contains("is-auto") && !!tk.querySelector(".sy-tk-how");
    if (tkHow && compact()) return;
    const kicker = where ? `YOU'RE AT ${where.toUpperCase()} · ${q.title.toUpperCase()}` : q.title.toUpperCase();
    if (tkHow) this.banner.show(kicker, "", "", 3000);
    else this.banner.show(kicker, g.how, compact() ? "" : g.wait ?? "", 4500);
  }

  /** Every frame: the on-screen pin (indoors too), and the post-Travel settle onto the real door once it's built. */
  private pinTick() {
    const g = this.guideNow, cam = this.h.camera?.() ?? this.world.camera;
    const show = !!g?.point && !this.busy && UI.overlays === 0 && !this.cine.playing && !this.s.gradAt && (!!g.point.indoor === this.h.inside());
    if (!show || !g?.point) this.pin.update(null, null);
    else { const P = this.h.player().pos, p = g.point; this.pin.update(cam, { ...p, dist: Math.hypot(p.x - P.x, p.z - P.z) }); }
    const st = this.settle;
    if (st) {
      const P = this.h.player().pos, b = this.h.building(st.fac);
      if (performance.now() > st.until || this.h.inside() || Math.hypot(P.x - st.x, P.z - st.z) > 0.8) this.settle = null;
      else if (b?.doors.length) { this.settle = null; const d = this.doorOf(b), l = this.doorLanding(d, st.fac); this.h.teleport(l.x, l.z); this.h.face?.(d.x, d.z); }
    }
  }

  /** Where Travel puts you: next to the exact interaction point, facing it (outside the right door for indoor goals). */
  approach(o: Obj): { x: number; z: number; fx: number; fz: number; fac?: string; name: string } | null {
    const L = this.leafOf(o), P = this.h.player().pos;
    const door = (fac: string) => { const b = this.h.building(fac); if (!b) return null; const d = this.doorOf(b), l = this.doorless(b) ?? this.doorLanding(d, fac); return { x: l.x, z: l.z, fx: d.x, fz: d.z, fac, name: this.bname(b, fac) }; };
    // DESTINATIONS (story/targets.ts): open ground ~3 m from the thing, facing it, nothing between it and the camera
    const sh = spotHost();
    const near = (x: number, z: number, from: { x: number; z: number }, k: number, name: string) => sh ? { ...standSpot(sh, x, z, { from, avoid: markerAvoid(this.h.activities().map((a) => a.venue.marker), x, z) }), name } : near0(x, z, from, k, name);
    const near0 = (x: number, z: number, from: { x: number; z: number }, k: number, name: string) => { let dx = from.x - x, dz = from.z - z; const m = Math.hypot(dx, dz); if (m < 0.01) { dx = 1; dz = 0; } else { dx /= m; dz /= m; } return { x: x + dx * k, z: z + dz * k, fx: x, fz: z, name }; };
    switch (L.k) {
      case "go": case "time": {
        const at = L.k === "go" ? L.at : L.at, t = at ? this.place(at) : null; if (!t) return null;
        // a building-sized place (a field, a quad by its building): stand outside its main door, inside the ring —
        // never at the footprint centre (that's inside the stands / walls)
        const b = at && typeof at === "object" && "fac" in at && at.r ? this.h.building(at.fac) : undefined;
        if (b) { const sp = this.spotFor(b); if (Math.hypot(sp.x - t.x, sp.z - t.z) < t.r - 2) return { x: sp.x, z: sp.z, fx: t.x, fz: t.z, name: t.name }; }
        return { x: t.x + 0.6, z: t.z + 0.6, fx: t.x + 5, fz: t.z, name: t.name };
      }
      case "enter": return door(L.fac[0]);
      case "event": return L.id === "trivia" ? door(TRIVIA_VENUE.fac) : null;
      case "room": case "decorate": { const hl = this.h.home(); return hl ? door(hl.fac) : null; }
      case "talk": {
        const n = this.npcSpot(L); if (!n) return null;
        const fac = L.at === "home" ? this.h.home()?.fac : typeof L.at === "object" && "fac" in L.at ? L.at.fac : null;
        const b = fac ? this.h.building(fac) : undefined, v = venueSpot(fac), c = v ? { x: v.fx, z: v.fz } : b ? this.doorOf(b) : this.place(L.at);
        // stand on the far side of the NPC from the building, so you see them with the place behind
        return near(n.x, n.z, c ? { x: n.x + (n.x - c.x), z: n.z + (n.z - c.z) } : P, 2.0, cast(L.npc).name);
      }
      case "play": {
        const a = this.act0(L.key); if (!a) return null;
        if (a.venue.hotspot && a.venue.fac && !a.venue.marker) return door(a.venue.fac);
        const m = a.venue.marker; if (!m) return a.venue.fac ? door(a.venue.fac) : null;
        const b = a.venue.fac ? this.h.building(a.venue.fac) : undefined;
        return near(m.x, m.z, b ? { x: m.x + (m.x - b.cx), z: m.z + (m.z - b.cz) } : P, 2.2, m.label);
      }
      case "collect": { const c = this.h.findNear?.(P.x, P.z); return c ? near(c.x, c.z, P, c.kind === "id" ? 2.6 : 2.0, c.kind === "id" ? "a lost ID" : c.name) : null; }
      default: return null;
    }
  }
  /**
   * A spot ~2.2 m out from a door where E means "enter": not within a plaque's read reach (1.6 m) nor an activity
   * marker's play reach (3.6 m) — those prompts outrank the door. Tries straight out, then sliding along the wall.
   */
  private doorLanding(d: { x: number; z: number; nx: number; nz: number; real?: boolean }, fac?: string) {
    // no architectural door (yet, or ever — a tower): the "Enter" prompt comes from the footprint edge (≤ 1.6 m)
    const k = d.real ? 1 : 0.45;
    const tx = -d.nz, tz = d.nx, marks = this.h.activities().map((a) => a.venue.marker).filter(Boolean) as { x: number; z: number }[];
    let best: { x: number; z: number } | null = null, bs = -1;
    for (const [out, side] of [[2.2, 0], [2.0, 1.5], [2.0, -1.5], [1.6, 2.2], [1.6, -2.2], [2.6, 0], [1.4, 3], [1.4, -3]]) {
      const x = d.x + d.nx * out * k + tx * side, z = d.z + d.nz * out * k + tz * side;
      // E here must mean "enter THIS building" — not a neighbour sharing the wall (McGraw Tower on Uris Library)
      if (fac && this.h.entryAt && this.h.entryAt(x, z) !== fac && this.h.entryAt(x, z) !== null) continue;
      const pl = this.h.plaqueNear?.(x, z, 1.7), mk = marks.some((m) => Math.hypot(m.x - x, m.z - z) < 3.6);
      if (!pl && !mk) return { x, z };
      const sc = (pl ? Math.hypot(pl.x - x, pl.z - z) : 9) + (mk ? 0 : 5);
      if (sc > bs) { bs = sc; best = { x, z }; }
    }
    return best ?? { x: d.x + d.nx * 2.2 * k, z: d.z + d.nz * 2.2 * k };
  }
  /**
   * A building with no door and no entrance point (McGraw Tower): E works within 1.6 m of its footprint. Ring-search
   * for a spot where E enters THIS building (not the library it's attached to) and no plaque is right there.
   */
  private doorless(b: Building): { x: number; z: number } | null {
    if (b.doors.length || b.entrances.length || !this.h.entryAt) return null;
    let best: { x: number; z: number } | null = null, bs = -1;
    for (let i = 0; i < 24; i++) for (const k of [1.0, 0.85, 1.12]) {
      const a = (i / 24) * Math.PI * 2, x = b.cx + Math.cos(a) * b.radius * k, z = b.cz + Math.sin(a) * b.radius * k;
      if (this.h.entryAt(x, z) !== b.rec.fac) continue;
      const pl = this.h.plaqueNear?.(x, z, 3), sc = pl ? Math.hypot(pl.x - x, pl.z - z) : 3;
      if (sc > bs) { bs = sc; best = { x, z }; }
    }
    return best;
  }
  private travel(q: Quest, o: Obj) {
    const ap = this.approach(o) ?? (() => { const t = this.target(o); return t ? { x: t.x + 1.5, z: t.z + 1.5, fx: t.x, fz: t.z, name: t.name } as { x: number; z: number; fx: number; fz: number; name: string; fac?: string } : null; })();
    if (!ap) return;
    this.h.closePanels?.();
    this.h.teleport(ap.x, ap.z); this.h.face?.(ap.fx, ap.fz);
    this.landing = { x: ap.x, z: ap.z }; this.walkPrev = { x: ap.x, z: ap.z, t: performance.now() }; // a teleport: the landing isn't "been here"
    this.settle = ap.fac ? { fac: ap.fac, until: performance.now() + 20000, x: ap.x, z: ap.z } : null;
    this.arrivedKey = ""; // the arrival banner says what to do here
    this.h.toast(`Travelled to ${ap.name}`, 2500);
    if (q.id === TUT_ID && o.k === "tut" && o.id === "travel") this.tut.travelled = true;
    track("story_travel", { q: q.id, k: o.k });
  }

  /** True when the objective right now is a building's door within 6 m of x/z (extras: a plaque beside it shouldn't steal E). */
  doorFocus(x: number, z: number) {
    const p = this.guideNow?.point;
    return !!p && !p.indoor && / · door$/.test(p.label) && Math.hypot(p.x - x, p.z - z) < 6;
  }

  /** Track a side quest in the HUD (null = back to the required one). */
  trackQuest(id: string | null) { this.s.tracked = id; this.save(); }

  // ───────────────────────── online catch-up ─────────────────────────
  private async resync() {
    const srv = await Sync.fetchProgress(); if (!srv) return;
    for (const id of srv.claimed) this.s.claimed[id] = 1;
    // this account already moved in (on another device): the orientation never locks it again
    if ((srv.ord > 0 || srv.claimed.length) && this.s.tut !== "done") { this.s.tut = "done"; S.markTutDone(); this.tut.show(null); }
    // claim locally-finished quests the server hasn't seen, required ones in order
    const pending = Object.keys(this.s.done).filter((id) => !this.s.claimed[id]).sort((a, b) => (ORD.get(a) ?? 1e9) - (ORD.get(b) ?? 1e9));
    for (const id of pending) { const c = await Sync.claimQuest(id); if (c.ok) { this.s.claimed[id] = 1; if (c.balance != null) this.h.setBux(c.balance); } }
    this.save();
  }

  // ───────────────────────── views for the Phone ─────────────────────────
  view() {
    const s = this.s, c = S.chapter(s), cur = S.currentRequired(s);
    return {
      s, chapter: c, kicker: this.kicker(), current: s.tut === "orient" ? TUT_QUEST : cur, focus: this.focus(),
      sides: S.available(s).filter((q) => QUEST_BY_ID.get(q.id)?.side),
      reqs: S.requirements(s), gpa: S.cumulativeGpa(s), credits: S.credits(s), pts: S.totalPts(s),
      college: COLLEGES.find((x) => x.id === S.college(s)) ?? null, club: CLUBS.find((x) => x.id === S.club(s)) ?? null,
      home: this.h.home() ?? null, tracks: TRACKS, fromLabel,
    };
  }

  // ───────────────────────── dev hooks (QA bots) ─────────────────────────
  dev = {
    state: () => JSON.parse(JSON.stringify(this.s)) as S.Save,
    /** QA (story_tutorial.cjs): orientation stage, step, what each check measured, and every feature gate now. */
    tut: () => ({ stage: this.s.tut, on: this.tutorial, o: this.s.prog[TUT_ID]?.o ?? 0, step: TUT_QUEST.objs[this.s.prog[TUT_ID]?.o ?? 0]?.t ?? null, log: this.tut.log, skipped: !!this.s.tutSkipped,
      locks: Object.fromEntries((["phone", "map", "travel", "store", "tabs", "activities", "events", "missions"] as Feature[]).map((f) => [f, !!this.lockReason(f)])), otherAct: !!this.lockReason("activities", "prelim"), tutAct: !!this.lockReason("activities", TUT_ACT),
      area: TUT_AREA, spot: TUT_SPOT, door: TUT_DOOR, card: this.tut.el.hidden ? null : this.tut.el.innerText }),
    /** QA: texts delivered so far (performance.now ms) and still queued. */
    texts: () => ({ log: this.texts.log.slice(), queued: this.texts.items.map((t) => ({ from: t.from, major: t.major })), now: performance.now(), popping: this.popping }),
    skipTut: () => this.skipTutorial(false),
    /** QA (story_choice_pop.cjs): queue quest `id`'s opening text as a pop-up again (as deliver() does). */
    pop: (id: string) => { const q = QUEST_BY_ID.get(id)?.q; if (!q) return false; this.queueText({ from: q.from, text: q.sms, major: true, q: q.id }); return true; },
    current: () => { const q = this.focus(); return q ? { id: q.id, obj: S.objOf(q, this.s), o: this.s.prog[q.id]?.o ?? 0, busy: this.busy, overlays: UI.overlays } : null; },
    /** Simulate a finished activity (same path as the runner's onActivity). */
    activity: (key: string, passed = true, score = 500) => this.onActivity({ key, title: key } as Activity, { score, passed, display: `${score}` }),
    /** Complete the focused quest's current objective. */
    skipObjective: () => { const q = this.focus(); if (q) this.advance(q); },
    target: () => { const q = this.focus(); const o = q && S.objOf(q, this.s); return o ? this.target(o) : null; },
    npcs: () => this.world.ids().map((id) => ({ id, ...this.world.npcAt(id)! })),
    talk: () => { const q = this.focus(); const o = q && S.objOf(q, this.s); const l = this.leaves(o).find((x) => x.k === "talk"); if (q && l?.k === "talk") return this.talk(q, l); },
    reset: () => { this.s = S.reset(); this.save(); },
    place: (n: number) => this.h.devPlace?.(n),
    ords: () => Object.fromEntries(ORD),
    /** Story date, Ithaca parts and weather. */
    now: () => this.storyNow(),
    /** Open a campus encounter now (QA / screenshots) and track it. */
    encounter: (id: string) => this.openEncounter(id),
    photos: () => YB.photos().map((p) => ({ id: p.id, caption: p.caption, sub: p.sub, img: p.img ? p.img.length : 0 })),
    photo: (id: string, caption: string) => this.takePhoto(id, caption),
    sweep: () => { const hl = this.h.home(); if (hl) return this.moveInSweep(hl); },
    walk: () => this.lastWalk(),
    cinePlaying: () => this.cine.playing,
    /** Guidance for the focused objective: instruction, wait reason, pin point, approach (QA: story_guide.cjs). */
    guide: () => { const q = this.focus(); const o = q && S.objOf(q, this.s); if (!q || !o) return null; const g = this.guide(q, o); return { id: q.id, o: this.s.prog[q.id]?.o ?? 0, k: o.k, t: o.t, ...g, approach: this.approach(o), target: this.target(o), banner: this.banner.text, banners: this.banner.count, lastBanner: this.banner.last, pin: !this.pin.el.hidden ? this.pin.el.textContent : null }; },
    /** QA: every quest (required in order, then sides) with its objectives' kinds and texts. */
    quests: () => CHAPTERS.flatMap((c, ch) => [...c.quests.map((q) => ({ q, side: false })), ...c.sides.map((q) => ({ q, side: true }))].map(({ q, side }) => ({ id: q.id, ch, side, title: q.title, only: q.only ?? null, objs: q.objs.map(slimObj) }))),
    /** QA (story_completable.cjs): the campus encounters' quests, same shape as quests(). */
    encounterQuests: () => [...ENC_BY_ID.values()].map(({ q }) => ({ id: q.id, ch: -1, side: true, title: q.title, only: q.only ?? null, objs: q.objs.map(slimObj) })),
    /** QA: jump the story to quest `id`, objective `o` (earlier required quests marked done; variant choices set). */
    jump: (id: string, o = 0) => {
      const e = QUEST_BY_ID.get(id); if (!e) return false;
      const s = this.s, only = e.q.only;
      if (only?.college) s.choices.college = only.college[0]; if (only?.club) s.choices.club = only.club[0];
      if (only?.mate) s.choices.mate = only.mate[0];
      for (const [k, v] of Object.entries(only?.branch ?? {})) if (v?.length) S.setBranch(s, k as BranchKey, v[0]);
      s.ch = e.ch; s.chShown = e.ch; s.tracked = e.side ? id : null; s.enc = {}; s.done = {}; s.prog = {};
      for (let c = 0; c <= e.ch; c++) { if (e.side && c === e.ch) break; for (const x of S.requiredOf(CHAPTERS[c], s)) { if (x.id === id) break; s.done[x.id] ||= 1; s.sent[x.id] = 1; } }
      delete s.done[id]; s.sent[id] = 1; s.prog[id] = { o };
      this.arrivedKey = ""; this.onObjStart(e.q); this.save(); return true;
    },
    /** Hold / release the current camera shot (docs screenshots on slow GPUs). */
    cinePause: (on: boolean) => { this.cine.paused = on; },
    cineSeek: (u: number) => this.cine.seek(u),
    cineNext: () => this.cine.next(),
    /** QA: door / landing diagnostics for a building. */
    door: (fac: string) => { const b = this.h.building(fac); if (!b) return null; const P = this.h.player().pos, d = this.doorOf(b), pl = this.h.plaqueNear?.(P.x, P.z, 5); return { P: { x: P.x, z: P.z }, d, doors: b.doors.length, near: !!b.near, entryAtP: this.h.entryAt?.(P.x, P.z), plaque: pl ? Math.hypot(pl.x - P.x, pl.z - P.z) : null, dDist: Math.hypot(d.x - P.x, d.z - P.z), landing: this.doorLanding(d, fac), ent: b.entrances }; },
    /** QA: move like a scripted cut (leaves any interior). */
    tp: (x: number, z: number) => this.h.teleport(x, z),
    /** QA (story_travel.cjs): ground covered (cells), whether the current objective counts as reached, the landing hold. */
    reach: () => { const q = this.focus(), o = q && S.objOf(q, this.s); return { cells: this.reach().size, reached: q && o ? this.reached(q, o) : null, point: o ? this.travelPoint(o) : null, landing: this.landing }; },
    /** QA: forget where you've been (this save). */
    /** QA (story_guide.cjs): count the current objective's spot as visited, so its Travel shows. */
    markReached: () => { const q = this.focus(), o = q && S.objOf(q, this.s), tp = o ? this.travelPoint(o) : null; if (tp) this.reach().add(tp.x, tp.z); return !!tp; },
    forgetReach: () => { this.s.walked = []; this.reachObj = null; this.landing = null; this.walkPrev = null; this.save(); },
    sweepMs: () => this.sweepMs,
    /** QA: put the story on a branch (riley close|mended|apart|drift, focus books|scene|none, summer intern|research|none, advice …). */
    branch: (k: BranchKey, v: string) => { S.setBranch(this.s, k, v); this.save(); return S.branchOf(this.s, k); },
    branches: () => Object.fromEntries((["riley", "focus", "summer", "advice"] as BranchKey[]).map((k) => [k, S.branchOf(this.s, k)])),
    /** QA: the key-decisions recap and Commencement epilogue for the current save. */
    decisions: () => ({ rows: decisions(this.s), epilogue: epilogue(this.s), riley: S.rileyAtGrad(this.s) }),
    /**
     * QA (story_guide.cjs): the route a player on these choices gets — every chapter's required quests in order (one
     * per slot) and side quests — computed on a scratch save (college, club, mate + branch values).
     */
    route: (o: { college?: string; club?: string; mate?: string } & Partial<Record<BranchKey, string>>) => {
      const t = S.blank(); t.mode = "story"; t.choices.college = o.college ?? "arts"; t.choices.club = o.club ?? "band"; t.choices.mate = o.mate ?? "owl";
      for (const k of ["riley", "focus", "summer", "advice"] as BranchKey[]) if (o[k]) S.setBranch(t, k, o[k]!);
      return CHAPTERS.map((c, ch) => {
        const seen = new Set<string>(), req: string[] = [];
        for (const q of S.requiredOf(c, t)) { const b = q.id.split(".")[0]; if (!seen.has(b)) { seen.add(b); req.push(q.id); } }
        return { ch, id: c.id, req, sides: S.sidesOf(c, t).map((q) => q.id) };
      });
    },
  };
}

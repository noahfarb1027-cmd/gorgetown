/**
 * Story engine (docs/STORY.md): evaluates the current required quest + open side quests every frame, drives the
 * tracker, beacon, NPCs and cards, scores (points, grades, credits), pays rewards and syncs claims online.
 * The host (extras.ts) supplies world access; everything story-specific lives in client/src/story/**.
 */
import type * as THREE from "three";
import type { Activity, ActivityResult } from "../activities/types";
import type { Building } from "../world/buildings";
import { gameNow, nudgeSky, setClockOverride, type Weather } from "../world/sky";
import { StoryClock, chapterYear, ithacaInstant, ithacaParts, objHour, questDay, type Ymd } from "./clock";
import { forecastText, storyWeather } from "./climate";
import { HALLS, firstYearOk, hallKind, upperYearOk, type Hall } from "../dorm/halls";
import { CHAPTERS, ORD, QUEST_BY_ID } from "./quests";
import type { ChoiceDef, Obj, Place, Quest, Track } from "./types";
import { COLLEGES, CLUBS, TRACKS, YEAR_NAME } from "./types";
import { CAST, cast, fromLabel } from "./cast";
import * as S from "./state";
import { StoryWorld } from "./world";
import { Tracker } from "./hud";
import * as UI from "./ui";
import { esc } from "./ui";
import { playFinale } from "./finale";
import * as Sync from "./sync";
import { track } from "../analytics";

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
  /** QA only: place n owned decor items in the home room through the real save path. */
  devPlace?(n: number): Promise<void>;
}

/** Activity → track for the per-play bonus. */
const ACT_TRACK: Record<string, Track> = {
  prelim: "acad", shelver: "acad", stargazing: "explore", tour_guide: "explore", chimes: "social", dairy_scoop: "social", stir_fry: "social",
  fish_toss: "social", dragon_build: "social", swim_test: "ath", run_400: "ath", lynah_shootout: "ath", field_goal: "ath", slope_sprint: "ath",
  slope_sled: "ath", tcat_catch: "explore",
};
const PAY_EVENT: Record<string, Extract<Obj, { k: "event" }>["id"]> = { free_food: "free_food", tourist_tip: "tourist", snowball_ko: "snowball", trivia_night: "trivia" };
const NORTH_SPAWN = { x: 500, z: -905 };
/** The classmate who texts you about your college's course quests (credits roll). */
const COLLEGE_FRIEND: Record<string, string[]> = { aap: ["lena", "crew"], bowers: ["omar"], humec: ["hana"], ilr: ["rosa"], brooks: ["eli"], dyson: ["ben"] };
const TOUR = [
  { name: "Schoellkopf Field", x: 520, z: 300 }, { name: "Libe Slope", x: -215, z: -118 }, { name: "McGraw Tower", x: -60, z: -55 },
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
  private evalT = 0;
  /** The story clock (clock.ts): drives gameNow() while a story run is active. */
  clock = new StoryClock();
  private clockOn = false;
  private wxKey = ""; private hudKey = "";
  wx: Weather | null = null;

  constructor(private h: StoryHost) {
    this.world = new StoryWorld({ scene: h.scene, floorAt: (x, z) => h.floorAt(x, z), player: () => h.player().pos });
    this.tracker.onButton = (id) => void this.button(id);
    this.tracker.onOpen = () => h.openPhone();
    try { const q = new URLSearchParams(location.search).get("story"); if (q === "0") this.s.mode = "free"; if (q === "1" && this.s.mode !== "story") this.s.mode = "story"; } catch { /* ignore */ }
    if (h.online()) void this.resync();
  }

  get mode() { return this.s.mode; }
  get active() { return this.s.mode === "story"; }
  private save() { S.save(this.s); this.h.changed(); }

  // ───────────────────────── mode + onboarding ─────────────────────────
  setMode(m: "story" | "free") {
    this.s.mode = m; this.save(); track("story_mode", { mode: m });
    if (m === "free") { this.tracker.hide(); this.world.setBeacon(null); this.world.setNpcs([]); this.h.setPrompt(null); }
  }
  /** Fresh story from move-in day. */
  async startNew() { this.s = S.reset(); this.s.mode = "story"; this.save(); await this.intro(); }
  async intro() {
    if (this.busy) return; this.busy = true;
    try {
      this.h.teleport(NORTH_SPAWN.x, NORTH_SPAWN.z);
      await UI.cinematic("MOVE-IN DAY · NORTH CAMPUS", [
        "August. Ithaca, New York.",
        "Move-in day on North Campus.",
        "Orange carts, a line for the elevator, and a goose that has seen this before.",
        "Four years start now.",
      ]);
      this.s.intro = true; this.save();
    } finally { this.busy = false; }
  }

  // ───────────────────────── frame ─────────────────────────
  update(dt: number) {
    const on = this.active && !this.s.gradAt;
    if (on !== this.clockOn) {
      this.clockOn = on;
      setClockOverride(on ? () => this.clock.now() : null);
      if (!on) { this.h.setWeather?.(null); this.h.setClockText?.(null); this.wxKey = this.hudKey = this.clock.key = ""; this.wx = null; }
    }
    if (on) this.storyTime(dt);
    if (!this.active) { this.tracker.hide(); this.world.setBeacon(null); return; }
    if (!this.s.intro) { this.tracker.hide(); if (!this.busy) void this.intro(); return; }
    this.world.setVisible(!this.h.inside());
    this.world.update(dt);
    if (this.busy || UI.overlays > 0) return;
    if (this.s.gradAt) { this.renderTracker(); return; }
    if (this.s.chShown < this.s.ch) { void this.chapterOpen(); return; }
    this.deliver();
    // objective checks ~6×/s
    if ((this.evalT += dt) < 0.16) return; this.evalT = 0;
    for (const q of S.available(this.s)) this.check(q);
    this.placeNpcs();
    this.renderTracker();
  }

  // ───────────────────────── story clock, weather, HUD date ─────────────────────────
  private startYear() { return new Date(this.s.startedAt).getFullYear(); }
  /** Date + time of the current required objective; the clock time-lapses to it, then runs a gentle day cycle. */
  private storyTime(dt: number) {
    const c = S.chapter(this.s), cur = S.currentRequired(this.s), o = cur ? S.objOf(cur, this.s) : null;
    const key = `${this.s.ch}|${cur?.id ?? "-"}|${cur ? this.s.prog[cur.id]?.o ?? 0 : -1}`;
    if (key !== this.clock.key) {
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
    this.s.sent[k] = 1; this.text("fam", f.text, f.notable); this.save();
  }
  /** QA / dev: the story date (ISO) and weather. */
  storyNow() { return { at: this.clock.now().toISOString(), parts: ithacaParts(this.clock.now()), wx: this.wx }; }

  private deliver() {
    const cur = S.currentRequired(this.s);
    if (cur && !this.s.sent[cur.id]) { this.s.sent[cur.id] = 1; this.text(cur.from, cur.sms, true); this.onObjStart(cur); this.save(); }
  }
  private text(from: string, text: string, toast: boolean) {
    this.s.inbox.push({ from, text, at: Date.now(), ch: this.s.ch });
    if (this.s.inbox.length > 300) this.s.inbox.splice(0, this.s.inbox.length - 300);
    if (toast) this.h.toast(`📱 ${cast(from).name}: ${text}`, 9000);
  }

  private async chapterOpen() {
    this.busy = true;
    try {
      const c = S.chapter(this.s);
      await UI.titleCard(c, this.s.ch);
      this.s.chShown = this.s.ch;
      const sides = S.sidesOf(c, this.s);
      for (const q of sides) if (!this.s.sent[q.id]) { this.s.sent[q.id] = 1; this.text(q.from, q.sms, false); }
      if (sides.length) this.h.toast(`${sides.length} side quest${sides.length > 1 ? "s" : ""} this semester — Phone → Story.`, 5000);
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
    if (o.k === "choice" || o.k === "dorm" || o.k === "move") setTimeout(() => { if (S.objOf(q, this.s) === o && !this.busy && UI.overlays === 0) void this.act(q, o); }, o.k === "dorm" ? 600 : 1800);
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
      case "time": {
        const here = !o.at || (() => { const t = this.place(o.at!); return !!t && !this.h.inside() && Math.hypot(P.x - t.x, P.z - t.z) < Math.max(t.r, 30); })();
        if (here) this.timeAt.set(q.id, (this.timeAt.get(q.id) ?? 0) + 0.16); else this.timeAt.delete(q.id);
        return here && inWindow(nyHour(), o.from, o.to);
      }
      default: return false;
    }
  }

  private advance(q: Quest) {
    const p = this.prog(q); p.o++;
    if (p.o >= q.objs.length) { void this.completeQuest(q); return; }
    const next = q.objs[p.o];
    this.h.toast(`✓ ${q.objs[p.o - 1].t} — next: ${next.t}`, 4000);
    this.onObjStart(q); this.save();
  }

  /** A tracker / prompt action for objective `o`. */
  private async act(q: Quest, o: Obj) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (o.k === "choice") { const pick = await UI.choiceCard(this.liveChoice(o.choice), cast(q.from).name.toUpperCase()); if (pick && S.objOf(q, this.s) === o) { this.applyChoice(o.choice, pick); this.advance(q); } }
      else if (o.k === "dorm") { const h = await this.pickNorth(); if (h && S.objOf(q, this.s) === o) this.advance(q); }
      else if (o.k === "move") { const h = await this.pickHousing(o.campus); if (h && S.objOf(q, this.s) === o) this.advance(q); }
      else if (o.k === "ceremony") { await this.ceremony(); if (S.objOf(q, this.s) === o) this.advance(q); }
    } finally { this.busy = false; }
  }

  private async talk(q: Quest, o: Extract<Obj, { k: "talk" }>) {
    if (this.busy) return; this.busy = true;
    try {
      this.h.setPrompt(null);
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
    if (opt?.reply) { const who = opt.reply.split(":")[0]; const id = Object.values(CAST).find((m) => m.name === who)?.id; this.text(id ?? "riley", opt.reply.replace(/^[^:]+:\s*/, ""), true); }
    if (c.id === "college") { const col = COLLEGES.find((x) => x.id === pick); if (col) this.h.toast(`You're in the ${col.name}.`, 4000); }
    if (c.id === "club") { const cl = CLUBS.find((x) => x.id === pick); if (cl) this.h.toast(`Welcome to the ${cl.name}!`, 4000); }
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
        await UI.infoCard("MOVING DAY", h.name, `Boxes, a borrowed hand truck and one more trip than you planned. ${esc(UI.hallLabel(h))}. Your decor is in storage until you place it again.`, "Move in");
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
  /** Dragon parade seen (host checks proximity to a running parade). */
  onEvent(id: Extract<Obj, { k: "event" }>["id"]) { for (const q of S.available(this.s)) for (const l of this.leaves(S.objOf(q, this.s))) if (l.k === "event" && l.id === id) { this.advance(q); break; } }

  // ───────────────────────── completion ─────────────────────────
  private async completeQuest(q: Quest) {
    if (this.s.done[q.id]) return;
    this.s.done[q.id] = Date.now();
    const r = q.reward;
    this.s.pts[r.track] += r.pts;
    if (!this.h.online()) { if (r.bux) this.h.pay(r.bux, `story:${q.id}`); if (r.gift?.length) this.h.gift(r.gift); }
    else void Sync.claimQuest(q.id).then((c) => { if (c.ok) { this.s.claimed[q.id] = 1; if (c.balance != null) this.h.setBux(c.balance); if (r.gift?.length) this.h.gift(r.gift); this.save(); } else console.warn("story claim", q.id, c.error); });
    this.h.toast(`★ ${q.title} complete · +${r.pts} points${r.bux ? ` · +${r.bux} Bux` : ""}`, 5000);
    if (q.done) setTimeout(() => this.text(q.from, q.done!, true), 1200);
    track("story_quest", { id: q.id });
    this.save();
    const side = QUEST_BY_ID.get(q.id)?.side;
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
    await playFinale({
      name: this.h.name(), college: col?.name ?? "Gorge Town", classYear: S.classYear(this.s), gpa, honors: hon, score, points: S.totalPts(this.s), credits: S.credits(this.s).earned, bux,
      cast: [...new Set(["maya", "riley", "jordan", "sam", "priya", "dev", "alvarez", "nia", "theo", ...(COLLEGE_FRIEND[S.college(this.s) ?? ""] ?? [])])].map((id) => ({ name: cast(id).name, role: cast(id).role })),
      tour: TOUR,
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

  // ───────────────────────── places, NPCs, tracker ─────────────────────────
  /** Main-entrance spot of a building, a little outside the door. */
  spotFor(b: Building): { x: number; z: number } {
    const e = b.entrances.find((q) => q.main) ?? b.entrances[0];
    if (e) { const dx = e.x - b.cx, dz = e.z - b.cz, m = Math.hypot(dx, dz) || 1; return { x: e.x + (dx / m) * 3.5, z: e.z + (dz / m) * 3.5 }; }
    return { x: b.cx + b.radius + 4, z: b.cz };
  }
  place(p: Place): { x: number; z: number; r: number; name: string } | null {
    if (p === "home") { const hl = this.h.home(); const b = hl && this.h.building(hl.fac); if (!b || !hl) return null; const s = this.spotFor(b); return { ...s, r: 10, name: hl.name }; }
    if ("fac" in p) { const b = this.h.building(p.fac); if (!b) return null; const s = p.r ? { x: b.cx, z: b.cz } : this.spotFor(b); return { ...s, r: p.r ?? 10, name: b.facts?.name ?? p.fac }; }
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
    return sp;
  }
  private npcSpot0(o: Extract<Obj, { k: "talk" }>) {
    const off = ([...o.npc].reduce((a, c) => a + c.charCodeAt(0), 0) % 5) - 2; // -2..2: side by side when several stand together
    const fac = o.at === "home" ? this.h.home()?.fac : typeof o.at === "object" && "fac" in o.at ? o.at.fac : null;
    const b = fac ? this.h.building(fac) : undefined;
    if (b) {
      const s = this.spotFor(b); let dx = s.x - b.cx, dz = s.z - b.cz; const m = Math.hypot(dx, dz) || 1; dx /= m; dz /= m;
      return { x: s.x + dx * 2.5 - dz * off * 1.4, z: s.z + dz * 2.5 + dx * off * 1.4 };
    }
    const p = this.place(o.at); if (!p) return null;
    const ang = ((off + 2) / 5) * Math.PI * 2;
    return { x: p.x + Math.cos(ang) * 4.5, z: p.z + Math.sin(ang) * 4.5 };
  }
  private placeNpcs() {
    const list: { id: string; x: number; z: number; q: Quest; o: Extract<Obj, { k: "talk" }> }[] = [];
    for (const q of S.available(this.s)) for (const l of this.leaves(S.objOf(q, this.s))) if (l.k === "talk" && !list.some((n) => n.id === l.npc)) { const s = this.npcSpot(l); if (s) list.push({ id: l.npc, ...s, q, o: l }); }
    this.world.setNpcs(list);
    if (this.h.inside()) { if (this.promptNpc) { this.promptNpc = null; this.h.setPrompt(null); } return; }
    const P = this.h.player().pos;
    const near = list.find((n) => Math.hypot(n.x - P.x, n.z - P.z) < 3.4);
    if (near) { if (this.promptNpc !== near.id) { this.promptNpc = near.id; this.h.setPrompt(`Talk to ${cast(near.id).name}`, () => void this.talk(near.q, near.o)); } }
    else if (this.promptNpc) { this.promptNpc = null; this.h.setPrompt(null); }
  }

  /** Quest the tracker follows: a tracked side quest, else the current required one, else the first side. */
  focus(): Quest | null {
    const av = S.available(this.s);
    return av.find((q) => q.id === this.s.tracked) ?? S.currentRequired(this.s) ?? av[0] ?? null;
  }
  private kicker() { const c = S.chapter(this.s); return c.term === "Commencement" ? "COMMENCEMENT" : `${YEAR_NAME[c.year]} ${c.term} · Ch. ${this.s.ch + 1}`.toUpperCase(); }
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
    if (o.k === "decorate" && this.h.inOwnRoom()) buttons.push({ id: "phone", label: "Decor store" });
    if (o.k === "time") {
      const hr = nyHour(); const tAt = this.timeAt.get(q.id) ?? 0;
      if (!inWindow(hr, o.from, o.to) && tAt > 20) buttons.push({ id: "wait", label: `Wait until ${fmtHour(o.from)}` });
    }
    if (t && (inside || Math.hypot(t.x - P.x, t.z - P.z) > 60) && o.k !== "room" && o.k !== "decorate") buttons.push({ id: "travel", label: "Travel" });
    let objText = o.t;
    if (o.k === "collect") objText += ` (${Math.max(0, Math.min(o.n, this.h.collected() - (this.prog(q).base ?? 0)))}/${o.n})`;
    if (o.k === "decorate") objText += ` (${Math.min(o.n, this.h.placed())}/${o.n})`;
    if (o.k === "time" && !inWindow(nyHour(), o.from, o.to)) objText += ` — it's ${fmtHour(nyHour())} in Ithaca`;
    const side = QUEST_BY_ID.get(q.id)?.side;
    this.tracker.set({ kicker: (side ? "SIDE QUEST · " : "") + this.kicker(), quest: q.title, obj: `${objText}${q.objs.length > 1 ? ` · ${(this.prog(q).o ?? 0) + 1}/${q.objs.length}` : ""}`, dist: t && !inside ? Math.hypot(t.x - P.x, t.z - P.z) : null, inside: inside && !!t, buttons });
    this.world.setBeacon(t && !inside ? t : null);
    // bearing relative to the camera's look direction (falls back to the avatar's facing)
    if (t && !inside) {
      const cam = this.world.camera; let fx: number, fz: number;
      if (cam) { const e = cam.matrixWorld.elements; fx = -e[8]; fz = -e[10]; } else { const ry = this.h.player().ry; fx = -Math.sin(ry); fz = -Math.cos(ry); }
      const dx = t.x - P.x, dz = t.z - P.z;
      // screen-up = forward; clockwise positive
      this.tracker.setArrow(Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz));
    } else this.tracker.setArrow(null);
  }

  private async button(id: string) {
    const q = this.focus(); if (!q) return; const o = S.objOf(q, this.s); if (!o) return;
    if (id === "act") return this.act(q, o);
    if (id === "room") { const hl = this.h.home(); if (hl) await this.h.enterRoom(hl.fac, "dorm"); return; }
    if (id === "phone") return this.h.openPhone();
    if (id === "travel") { const t = this.target(o); if (t) { this.h.teleport(t.x + 1.5, t.z + 1.5); this.h.toast(`Travelled to ${t.name}`); } return; }
    if (id === "wait" && o.k === "time") {
      this.busy = true;
      try { await UI.infoCard("TIME PASSES", `Hours later…`, `You wait it out until ${fmtHour(o.from)}. (Ithaca's real clock didn't move — the story did.)`); } finally { this.busy = false; }
      this.advance(q);
    }
  }

  /** Track a side quest in the HUD (null = back to the required one). */
  trackQuest(id: string | null) { this.s.tracked = id; this.save(); }

  // ───────────────────────── online catch-up ─────────────────────────
  private async resync() {
    const srv = await Sync.fetchProgress(); if (!srv) return;
    for (const id of srv.claimed) this.s.claimed[id] = 1;
    // claim locally-finished quests the server hasn't seen, required ones in order
    const pending = Object.keys(this.s.done).filter((id) => !this.s.claimed[id]).sort((a, b) => (ORD.get(a) ?? 1e9) - (ORD.get(b) ?? 1e9));
    for (const id of pending) { const c = await Sync.claimQuest(id); if (c.ok) { this.s.claimed[id] = 1; if (c.balance != null) this.h.setBux(c.balance); } }
    this.save();
  }

  // ───────────────────────── views for the Phone ─────────────────────────
  view() {
    const s = this.s, c = S.chapter(s), cur = S.currentRequired(s);
    return {
      s, chapter: c, kicker: this.kicker(), current: cur, focus: this.focus(),
      sides: S.available(s).filter((q) => QUEST_BY_ID.get(q.id)?.side),
      reqs: S.requirements(s), gpa: S.cumulativeGpa(s), credits: S.credits(s), pts: S.totalPts(s),
      college: COLLEGES.find((x) => x.id === S.college(s)) ?? null, club: CLUBS.find((x) => x.id === S.club(s)) ?? null,
      home: this.h.home() ?? null, tracks: TRACKS, fromLabel,
    };
  }

  // ───────────────────────── dev hooks (QA bots) ─────────────────────────
  dev = {
    state: () => JSON.parse(JSON.stringify(this.s)) as S.Save,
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
  };
}

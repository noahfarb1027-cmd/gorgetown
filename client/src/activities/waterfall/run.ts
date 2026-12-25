/**
 * WATERFALL RUN — the open-world controller (route + rules: ./route.ts; registry entry: ../games/waterfall_run.ts).
 *
 * Not a runner stage: you run the real campus with your own avatar, the scooter or Gorge moves. main.ts creates one
 * controller, routes the `waterfall_run` marker to open(), calls update(dt) every frame, and calls
 * waterfallTeleported() from its shared outdoor teleport (arrive: map travel, Phone "Go there", story travel, buses).
 *
 *   intro card    (at the start marker) the course, your best per mode, what it pays → Start / Not now
 *   3-2-1-Go      the avatar holds still; the clock starts on Go
 *   run           timer HUD (top left), the next checkpoint as the gold waypoint beam + minimap pin (ui/nav.ts),
 *                 rings on the checkpoints still to come, a split + delta vs your best at each one; hold L (or the
 *                 on-screen button) to give up
 *   mode tag      foot → wheels (the scooter) → Gorge mode: the run takes the fastest way you moved at any moment;
 *                 personal bests are kept per mode (localStorage gt_wfr_v1)
 *   void          fast travel / any teleport, going indoors, starting another activity, or standing in gorge water
 *                 (content rule: paths, bridges and rims only — never in the creeks)
 *   finish        plausibility floor (route.ts implausible: straight-line legs at the mode's speed ceiling), PB,
 *                 payout through the shared wallet (per-mode keys waterfall_run_<mode>), results card with splits
 */
import * as THREE from "three";
import "../activity.css";
import "./waterfall.css";
import { GAME } from "../../../../shared/config";
import { keymap } from "../../input/keymap";
import { nav, type Waypoint } from "../../ui/nav";
import { track } from "../../analytics";
import { featureLocked } from "../../story/lock";
import type { Activity, ActivityResult } from "../types";
import { ruleFor, REDUCED_MSG, type Outcome, type Wallet, type WalletSession } from "../wallet";
import {
  CHECKPOINTS, CP_DY, CP_RADIUS, COURSE_M, MODE_LABEL, MODE_RANK, MODES, START, VMAX,
  fmtTime, implausible, inRings, loadBests, minRunMs, recordRun, toScore, type Best, type RunMode,
} from "./route";

export interface WaterfallHost {
  scene: THREE.Scene;
  player: { pos: THREE.Vector3; vel: THREE.Vector3; frozen: boolean; faceToward(x: number, z: number, pitch?: number): void; rescues?: number; rescuedFrom?: number };
  floorAt(x: number, z: number, y: number): number;
  terrainAt(x: number, z: number): number;
  wallet: Wallet;
  toast(text: string, ms?: number, level?: "low" | "normal" | "critical"): void;
  /** Show a balance in the HUD chip. */
  setBux(n: number): void;
  /** Signed in with a profile (the HUD shows the server balance: preview Bux don't go there). */
  signedIn(): boolean;
  inside(): boolean;
  /** Another activity card / stage or a door transition is up. */
  busy(): boolean;
  /** On the scooter (a kick scooter or a station e-scooter). */
  riding(): boolean;
  /** Gorge moves made so far (moves/gorge.ts `used`): a run counts as Gorge mode once one is made during it. */
  gorgeMoves(): number;
  /** Outdoor travel next to (x, z) (main.ts approach + arrive). Only used between runs. */
  travelTo(x: number, z: number): void;
  sfx?(kind: string): void;
  /** Finished run (missions, Story): extras.onActivity. */
  onDone?(a: Activity, r: ActivityResult, payout: number): void;
}

type State = "idle" | "intro" | "count" | "run" | "results";
export type VoidReason = "teleport" | "indoors" | "activity" | "water";
const VOID_MSG: Record<VoidReason, string> = {
  teleport: "Run void: fast travel isn't allowed mid-run. Start again at the College Ave Bridge.",
  indoors: "Run void: the Waterfall Run stays outdoors.",
  activity: "Run void: you started another activity.",
  water: "Run void: stay out of the gorge water. The course is paths, bridges and rims only.",
};
const HOLD_S = 1.0; // give-up hold
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fmtM = (m: number) => (m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(1)} km`);
const DEV = import.meta.env.DEV || import.meta.env.MODE === "qa";

/** The controller that is mid-run (for waterfallTeleported). */
let live: WaterfallRun | null = null;
/** main.ts arrive() (every outdoor teleport / fast travel) calls this: a run in progress is void. */
export function waterfallTeleported() { live?.voidRun("teleport"); }

export class WaterfallRun {
  state: State = "idle";
  mode: RunMode = "foot";
  /** Next checkpoint index. */
  next = 0;
  /** Cumulative ms at each checkpoint reached. */
  splits: number[] = [];
  /** QA / UI readouts. */
  last: { result: ActivityResult; mode: RunMode; ms: number; splits: number[]; pb: boolean; outcome: Outcome | null; why: string | null } | null = null;
  lastVoid: VoidReason | null = null;
  stats = { voids: 0, finishes: 0, giveUps: 0 };
  /** Dev / QA only: fly the avatar along the course at `speed` m/s (still judged by every rule but the water one). */
  dev: { autopilot: number; minCount: boolean } = { autopilot: 0, minCount: false };
  /** QA: the pure rules (route.ts) and the water test this run uses. */
  readonly rules = { implausible, minRunMs, inWater: (x: number, z: number) => !!this.water && inRings(x, z, this.water) };

  private act: Activity | null = null;
  private t0 = 0; private elapsed = 0;
  private sess: WalletSession | null = null; private sessMode: RunMode = "foot";
  private pbAtStart: Best | null = null;
  private lastPos = new THREE.Vector3(); private lastT = 0;
  private wetT = 0; private rescues = 0; private holdT = 0; private holdKey = false; private holdBtn = false;
  private cpY: number[] = [];
  private savedWp: Waypoint | null = null; private ourWp: Waypoint | null = null;
  private water: [number, number][][] | null = null;
  private hud: HTMLDivElement | null = null; private layer: HTMLDivElement | null = null;
  private rings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private group = new THREE.Group();
  private hudT = 0; private pulse = 0;
  private timers: number[] = [];

  constructor(private h: WaterfallHost) {
    this.group.name = "waterfall-run"; this.group.visible = false; h.scene.add(this.group);
    addEventListener("keydown", (e) => {
      if (!keymap.matches("giveUp", e) || this.state !== "run") return; // keymap.ts (default L)
      const tag = (e.target as HTMLElement)?.tagName; if (tag === "INPUT" || tag === "TEXTAREA") return;
      this.holdKey = true;
    });
    addEventListener("keyup", (e) => { if (keymap.usesCode("giveUp", e.code)) this.holdKey = false; });
    addEventListener("blur", () => { this.holdKey = false; this.holdBtn = false; });
  }

  get running() { return this.state === "run" || this.state === "count"; }
  /** Per-mode Activity for the wallet (keys waterfall_run_foot / _bike / _gorge, lower time is better). */
  modeActivity(m: RunMode): Activity {
    const a = this.act!;
    return { ...a, key: `${a.key}_${m}`, title: `${a.title} · ${MODE_LABEL[m]}`, minDurationMs: minRunMs(m), higherIsBetter: false };
  }
  /** Gorge moves count at Go (the tag follows what you actually do, not whether the Gorge mode switch is on). */
  private gorge0 = 0;
  currentMode(): RunMode { return this.state === "run" && this.h.gorgeMoves() > this.gorge0 ? "gorge" : this.h.riding() ? "bike" : "foot"; }

  // ───────────────────────── intro ─────────────────────────
  /** The marker prompt (or Phone / dev). */
  open(a: Activity) {
    if (this.state !== "idle") return;
    const locked = featureLocked("activities", a.key); // STORY: the orientation opens one minigame at a time
    if (locked) { this.h.toast(locked, 4500); return; }
    this.act = a;
    const P = this.h.player.pos;
    if (this.h.inside() || Math.hypot(P.x - START.x, P.z - START.z) > 14) {
      // away from the start: point the way there (the run always starts at the marker)
      nav.set({ x: START.x, z: START.z, label: "Waterfall Run start" });
      this.h.toast("The Waterfall Run starts at the College Ave Bridge. Follow the gold waypoint.", 5000);
      return;
    }
    void this.loadWater();
    const bests = loadBests(), now = this.currentMode(); // foot or wheels: Gorge mode is tagged only once a Gorge move is made mid-run
    this.state = "intro";
    this.h.player.vel.set(0, 0, 0); this.h.player.frozen = true;
    const pays = ruleFor(this.modeActivity(now).key).cap;
    const card = this.card(`<article class="ga-card wfr-card" role="dialog" aria-label="${esc(a.title)}">
      <header class="ga-mast"><span>${esc(GAME.displayName)} · Activities</span><span>${esc(fmtM(COURSE_M))} course</span></header>
      <p class="ga-kicker">${esc(a.kicker)}</p>
      <h1 class="ga-h">${esc(a.headline)}</h1>
      <p class="ga-dek">${esc(a.dek)}</p>
      <ol class="wfr-course">${CHECKPOINTS.map((c) => `<li>${esc(c.name)}</li>`).join("")}</ol>
      <table class="ga-controls">
        <tr><th>${keymap.kbd("forward") + keymap.kbd("left") + keymap.kbd("back") + keymap.kbd("right")}</th><td>Run (hold ${esc(keymap.short("run"))}), or ride: <b>${esc(keymap.short("scooter"))}</b> the scooter (Story Mode: from a station)</td></tr>
        <tr><th>${keymap.kbd("giveUp")} hold</th><td>Give up the run</td></tr>
      </table>
      <div class="wfr-bests">${MODES.map((m) => { const b = bests.best[m]; return `<div class="${m === now ? "is-now" : ""}"><p class="ga-lbl">${esc(MODE_LABEL[m])}</p><b>${b ? esc(fmtTime(b.ms)) : "—"}</b></div>`; }).join("")}</div>
      <p class="ga-note">Starting <b>${esc(MODE_LABEL[now].toLowerCase())}</b>. Bests are kept per mode; hop on wheels mid-run and the run counts as wheels; use a Gorge move and it counts as Gorge mode. Fast travel or going indoors voids it. Pays <b>${pays} ${esc(GAME.currencyShort)}</b> when you finish.</p>
      <div class="ga-actions"><button type="button" class="ga-primary" data-a="go">Start</button><button type="button" class="ga-ghost" data-a="no">Not now</button></div>
    </article>`);
    card.querySelector<HTMLButtonElement>('[data-a="go"]')!.onclick = () => this.countdown();
    card.querySelector<HTMLButtonElement>('[data-a="no"]')!.onclick = () => this.closeCard();
    requestAnimationFrame(() => card.querySelector<HTMLButtonElement>('[data-a="go"]')?.focus({ preventScroll: true }));
    track("activity_intro", { key: a.key });
  }

  private onCardKey = (e: KeyboardEvent) => {
    if (!this.layer) return;
    const tag = (e.target as HTMLElement)?.tagName; if (tag === "INPUT" || tag === "TEXTAREA") return;
    e.stopPropagation(); // the world HUD (M, E, Tab…) must not react under the card
    if (e.repeat) return;
    if (e.code === "Escape") { e.preventDefault(); this.closeCard(); }
    else if (e.code === "Enter" || (e.code === "Space" && this.state === "intro")) {
      e.preventDefault();
      if (this.state === "intro") this.countdown(); else this.closeCard();
    }
  };
  private card(html: string): HTMLElement {
    this.dropLayer();
    const L = document.createElement("div"); L.className = "wfr-layer"; L.innerHTML = html;
    (document.getElementById("ui") ?? document.body).appendChild(L);
    this.layer = L;
    addEventListener("keydown", this.onCardKey, true);
    return L.firstElementChild as HTMLElement;
  }
  private dropLayer() {
    if (!this.layer) return;
    removeEventListener("keydown", this.onCardKey, true);
    this.layer.remove(); this.layer = null;
  }
  private closeCard() {
    this.dropLayer();
    if (this.state === "intro" || this.state === "results") { this.state = "idle"; this.h.player.frozen = false; }
  }

  // ───────────────────────── run ─────────────────────────
  private countdown() {
    if (this.state !== "intro") return;
    this.dropLayer();
    this.state = "count"; live = this;
    this.next = 0; this.splits = []; this.wetT = 0; this.holdT = 0; this.lastVoid = null;
    this.mode = this.currentMode();
    this.cpY = CHECKPOINTS.map((c) => this.h.floorAt(c.x, c.z, 999));
    this.buildRings();
    this.savedWp = nav.get();
    this.mountHud();
    const steps = ["3", "2", "1", "Go"]; let i = 0;
    const box = document.createElement("div"); box.className = "wfr-countbox"; (document.getElementById("ui") ?? document.body).appendChild(box);
    const step = () => {
      if (this.state !== "count") { box.remove(); return; }
      const s = steps[i++];
      box.innerHTML = `<div class="ga-count"><b class="${s === "Go" ? "is-go" : ""}">${s}</b></div>`;
      if (s === "Go") { this.h.sfx?.("go"); this.timers.push(window.setTimeout(() => box.remove(), 800)); void this.go(); }
      else { this.h.sfx?.("count"); this.timers.push(window.setTimeout(step, this.dev.minCount ? 120 : 700)); }
    };
    step();
  }

  private async go() {
    this.state = "run"; live = this;
    this.h.player.frozen = false;
    this.gorge0 = this.h.gorgeMoves();
    this.mode = this.currentMode(); this.sessMode = this.mode;
    this.pbAtStart = loadBests().best[this.mode] ?? null;
    this.t0 = performance.now(); this.elapsed = 0; this.lastT = this.t0; this.lastPos.copy(this.h.player.pos); this.rescues = this.h.player.rescues ?? 0;
    this.setWp();
    track("activity_start", { key: this.act!.key, mode: this.mode });
    const sess = await this.h.wallet.start(this.modeActivity(this.sessMode)).catch(() => null);
    if (this.state === "run") this.sess = sess;
  }

  private setWp() {
    const c = CHECKPOINTS[this.next]; if (!c) return;
    this.ourWp = { x: c.x, z: c.z, label: `${this.next + 1}/${CHECKPOINTS.length} ${c.short}` };
    nav.set(this.ourWp);
  }

  update(dt: number) {
    this.pulse += dt;
    if (this.rings.length) this.animRings();
    if (this.state !== "run") return;
    const now = performance.now(), P = this.h.player.pos;
    this.elapsed = now - this.t0;
    // rules that void the run
    if (this.h.inside()) return this.voidRun("indoors");
    if (this.h.busy()) return this.voidRun("activity");
    const auto = this.dev.autopilot > 0 && DEV;
    if (auto) this.autopilot(Math.min(1, (now - this.lastT) / 1000)); // real time: software-GL QA boxes draw ~1 fps
    // (real seconds: the game loop clamps dt to 50 ms, so slow frames would stretch the hold / water timers)
    const fdt = Math.max(1e-3, (now - this.lastT) / 1000), rdt = Math.min(0.5, fdt);
    // the rim safety net (Player.keepOut) put you back on good ground: out of gorge water that is the water rule (it acts
    // after 0.35 s, before the 1 s wet timer below can at a smooth frame rate); off a gorge wall it is the game's own
    // move, not a teleport
    const rescues = this.h.player.rescues ?? 0;
    if (rescues !== this.rescues) { this.rescues = rescues; if (this.h.player.rescuedFrom === 2 && !auto) return this.voidRun("water"); this.lastPos.copy(P); }
    if (Math.hypot(P.x - this.lastPos.x, P.z - this.lastPos.z) > VMAX.gorge * fdt * 1.6 + 6) return this.voidRun("teleport"); // any jump no movement can make
    this.lastPos.copy(P); this.lastT = now;
    // mode tag: only ever upgrades
    const m = this.currentMode();
    if (MODE_RANK[m] > MODE_RANK[this.mode]) { this.mode = m; this.h.toast(`Run tagged: ${MODE_LABEL[m]}. Your best for that mode is the one to beat now.`, 4000); this.pbAtStart = loadBests().best[m] ?? null; }
    // in the water (a creek / lake polygon, down at the water's level, not on a bridge above it)
    if (!auto && this.water) {
      const ter = this.h.terrainAt(P.x, P.z);
      const wet = P.y - ter < 0.8 && inRings(P.x, P.z, this.water) && Math.abs(this.h.floorAt(P.x, P.z, P.y + 1) - ter) < 0.5;
      this.wetT = wet ? this.wetT + rdt : 0;
      if (this.wetT > 1.0) return this.voidRun("water");
    }
    // give up (hold)
    this.holdT = this.holdKey || this.holdBtn ? this.holdT + rdt : 0;
    if (this.holdT >= HOLD_S) return this.giveUp();
    // checkpoint
    const c = CHECKPOINTS[this.next];
    if (c && Math.hypot(P.x - c.x, P.z - c.z) < CP_RADIUS && Math.abs(P.y - this.cpY[this.next]) < CP_DY) this.reach();
    // keep the waypoint on the next checkpoint (nav clears a waypoint within 8 m; another one may be set from the map)
    if (this.state === "run") { const w = nav.get(); if (!w || !this.ourWp || w.x !== this.ourWp.x || w.z !== this.ourWp.z) this.setWp(); }
    if ((this.hudT -= dt) <= 0) { this.hudT = 0.1; this.paintHud(); }
  }

  private reach() {
    const i = this.next, c = CHECKPOINTS[i], t = this.elapsed;
    this.splits.push(t);
    const pb = this.pbAtStart?.splits[i];
    const delta = pb != null ? ` (${fmtTime(t - pb, true)})` : "";
    this.next++;
    this.h.sfx?.("good");
    if (this.next >= CHECKPOINTS.length) { void this.finish(); return; }
    this.h.toast(`✓ ${i + 1}/${CHECKPOINTS.length} ${c.name} · ${fmtTime(t)}${delta}`, 3500, "critical"); // DECLUTTER: a split is time-critical: never queued
    this.setWp();
    this.paintHud(true);
  }

  private async finish() {
    const a = this.act!, ms = Math.round(this.elapsed), splits = this.splits.slice(), mode = this.mode;
    live = null; this.ap = null;
    this.state = "results";
    this.teardownRun();
    this.h.player.vel.set(0, 0, 0); this.h.player.frozen = true;
    this.stats.finishes++;
    const why = implausible(mode, splits);
    const pbPrev = this.pbAtStart;
    const pb = !why && recordRun(mode, ms, splits);
    const result: ActivityResult = {
      score: toScore(ms), passed: !why, display: fmtTime(ms),
      stats: [["Mode", MODE_LABEL[mode]], ["Course", fmtM(COURSE_M)], ["Checkpoints", `${splits.length} of ${CHECKPOINTS.length}`]],
    };
    this.last = { result, mode, ms, splits, pb, outcome: null, why };
    this.h.sfx?.(why ? "bad" : "fanfare");
    this.showResults(result, mode, ms, splits, pbPrev, pb, why);
    // payout: only a plausible run, through the session started on Go (an upgraded mode can't post to another board
    // online; offline the local wallet judges the final mode)
    let outcome: Outcome | null = null;
    const s = this.sess; this.sess = null;
    if (!why && s && !(s.online && this.sessMode !== mode)) {
      outcome = await this.h.wallet.finish(this.modeActivity(s.online ? this.sessMode : mode), s, result, ms).catch(() => null);
    }
    this.last.outcome = outcome;
    if (outcome && outcome.balance != null && (!outcome.preview || !this.h.signedIn())) this.h.setBux(outcome.balance);
    track("activity_finish", { key: a.key, mode, ms, passed: !why, payout: outcome?.payout ?? 0, pb });
    this.paintPayout(outcome, why, s?.online === true && this.sessMode !== mode);
    if (!why) this.h.onDone?.(a, result, outcome?.payout ?? 0);
  }

  private showResults(r: ActivityResult, mode: RunMode, ms: number, splits: number[], prev: Best | null, pb: boolean, why: string | null) {
    const rows = CHECKPOINTS.map((c, i) => {
      const t = splits[i], p = prev?.splits[i], leg = t - (i ? splits[i - 1] : 0);
      const d = t != null && p != null ? t - p : null;
      return `<tr><td>${i + 1}</td><th>${esc(c.short)}</th><td>${t != null ? esc(fmtTime(leg)) : "—"}</td><td>${t != null ? esc(fmtTime(t)) : "—"}</td><td class="${d == null ? "" : d <= 0 ? "is-up" : "is-down"}">${d == null ? "" : esc(fmtTime(d, true))}</td></tr>`;
    }).join("");
    const card = this.card(`<article class="ga-card ga-results wfr-card" role="dialog" aria-label="Results">
      <header class="ga-mast"><span>${esc(GAME.displayName)} · Results</span><span>${esc(MODE_LABEL[mode])}</span></header>
      <h1 class="ga-h" style="margin-top:14px">Waterfall Run <i>·</i> ${why ? "Not counted" : "Finished"}</h1>
      <div class="ga-score"><b class="ga-big wfr-time" data-time>${esc(fmtTime(ms))}</b></div>
      <div>${pb ? `<span class="ga-pb">Personal best · ${esc(MODE_LABEL[mode])}</span>` : ""}</div>
      <p class="ga-bestline">${why ? "That run was faster than the course allows, so it doesn't count." : prev && !pb ? `Your best ${esc(MODE_LABEL[mode].toLowerCase())}: <b>${esc(fmtTime(prev.ms))}</b> (${esc(fmtTime(ms - prev.ms, true))})` : pb && prev ? `Beat your old best by <b>${esc(fmtTime(prev.ms - ms))}</b>` : "First finish on record for this mode"}</p>
      <table class="wfr-splits"><thead><tr><td></td><th>Checkpoint</th><td>Leg</td><td>Split</td><td>vs best</td></tr></thead><tbody>${rows}</tbody></table>
      <div class="ga-bux" data-bux><i></i><b>+0</b><span>${esc(GAME.currency)}</span></div>
      <p class="ga-note" data-note>Counting your ${esc(GAME.currencyShort)}…</p>
      <div class="ga-actions"><button type="button" class="ga-primary" data-a="again">Back to the start</button><button type="button" class="ga-ghost" data-a="done">Done</button></div>
    </article>`);
    void r;
    card.querySelector<HTMLButtonElement>('[data-a="done"]')!.onclick = () => this.closeCard();
    card.querySelector<HTMLButtonElement>('[data-a="again"]')!.onclick = () => {
      const why = nav.travelBlock({ x: START.x, z: START.z });
      this.closeCard();
      if (why) { nav.set({ x: START.x, z: START.z, label: "Waterfall Run start" }); this.h.toast(why, 4500); }
      else this.h.travelTo(START.x, START.z);
    };
    requestAnimationFrame(() => card.querySelector<HTMLButtonElement>('[data-a="done"]')?.focus({ preventScroll: true }));
  }

  private paintPayout(o: Outcome | null, why: string | null, switched: boolean) {
    const L = this.layer; if (!L) return;
    const bux = L.querySelector<HTMLElement>("[data-bux]"), note = L.querySelector<HTMLElement>("[data-note]");
    if (!bux || !note) return;
    const b = bux.querySelector("b")!;
    const msgs: Record<string, string> = {
      implausible_time: "That run didn't pass the referee — no Bux this time.",
      score_ceiling: "Over an hour — the clock ran out on this one.",
      hourly_cap: `You've hit this hour's ${GAME.currencyShort} limit here — your time still counts.`,
      error: "Couldn't reach the scorekeeper. Your Bux weren't counted.",
    };
    if (why) { note.textContent = "No Bux for a run that doesn't count."; note.classList.add("is-warn"); bux.classList.add("is-zero"); return; }
    if (switched) { note.textContent = "You switched modes mid-run: this one counts for your personal best only."; bux.classList.add("is-zero"); return; }
    if (!o) { note.textContent = msgs.error; note.classList.add("is-warn"); bux.classList.add("is-zero"); return; }
    // WALLET: the new balance, and one line when diminishing returns cut the payout (wallet.ts)
    const bal = o.balance != null ? `Balance: <b>${Math.round(o.balance).toLocaleString("en-US")} ${esc(GAME.currencyShort)}</b>${o.preview ? " · saved on this device" : ""}` : "";
    note.innerHTML = o.rejected ? esc(msgs[o.rejected] ?? "This run didn't count.") + (bal ? `<br>${bal}` : "") : (o.full != null && o.payout < o.full ? `${esc(REDUCED_MSG)}<br>` : "") + bal;
    if (o.rejected) note.classList.add("is-warn");
    if (o.payout <= 0) { bux.classList.add("is-zero"); b.textContent = "+0"; return; }
    b.textContent = `+${o.payout}`; bux.classList.add("is-pop"); this.h.sfx?.("coin");
  }

  /** Fast travel, going indoors, another activity, the water: the run ends with nothing recorded. */
  voidRun(why: VoidReason) {
    if (!this.running) return;
    this.lastVoid = why; this.stats.voids++;
    this.endRun();
    this.h.sfx?.("bad");
    this.h.toast(VOID_MSG[why], 6000);
    track("activity_cancel", { key: this.act?.key ?? "waterfall_run", why });
  }
  giveUp() {
    if (!this.running) return;
    this.stats.giveUps++;
    this.endRun();
    this.h.toast("Run abandoned. The start marker is at the College Ave Bridge whenever you want another go.", 4500);
    track("activity_cancel", { key: this.act?.key ?? "waterfall_run", why: "give_up" });
  }
  private endRun() {
    live = null; this.ap = null;
    this.state = "idle"; this.sess = null;
    this.h.player.frozen = false;
    this.teardownRun();
  }
  private teardownRun() {
    this.timers.forEach(clearTimeout); this.timers = [];
    document.querySelectorAll(".wfr-countbox").forEach((e) => e.remove());
    this.hud?.remove(); this.hud = null;
    this.holdT = 0; this.holdKey = false; this.holdBtn = false;
    this.clearRings();
    // the player's own waypoint comes back (ours goes)
    const w = nav.get();
    if (this.ourWp && w && w.x === this.ourWp.x && w.z === this.ourWp.z) { if (this.savedWp) nav.set(this.savedWp); else nav.clear(); }
    this.ourWp = null; this.savedWp = null;
  }

  // ───────────────────────── HUD ─────────────────────────
  private mountHud() {
    this.hud?.remove();
    const el = document.createElement("div"); el.className = "wfr-hud"; el.setAttribute("aria-live", "off");
    el.innerHTML = `<p class="wfr-k"><span>Waterfall Run</span><span data-mode></span></p>
      <b class="wfr-clock" data-clock>0:00.0</b>
      <p class="wfr-next"><small data-of></small><span data-name></span><em data-dist></em></p>
      <ol class="wfr-hs" data-splits></ol>
      <button type="button" class="wfr-quit" data-quit><i data-fill></i><span>Hold to give up</span>${keymap.kbd("giveUp")}</button>`;
    const q = el.querySelector<HTMLButtonElement>("[data-quit]")!;
    const down = (e: PointerEvent) => { e.preventDefault(); this.holdBtn = true; try { q.setPointerCapture(e.pointerId); } catch { /* ignore */ } };
    const up = () => { this.holdBtn = false; };
    q.addEventListener("pointerdown", down); q.addEventListener("pointerup", up); q.addEventListener("pointercancel", up); q.addEventListener("lostpointercapture", up);
    q.addEventListener("click", (e) => e.preventDefault());
    (document.getElementById("ui") ?? document.body).appendChild(el);
    this.hud = el;
    this.paintHud(true);
  }
  private paintHud(full = false) {
    const el = this.hud; if (!el) return;
    const $ = (s: string) => el.querySelector<HTMLElement>(s)!;
    $("[data-clock]").textContent = fmtTime(this.state === "run" ? this.elapsed : 0);
    $("[data-mode]").textContent = MODE_LABEL[this.mode];
    el.dataset.mode = this.mode;
    const c = CHECKPOINTS[this.next], P = this.h.player.pos;
    if (c) {
      $("[data-of]").textContent = `Next · ${this.next + 1} of ${CHECKPOINTS.length}`;
      $("[data-name]").textContent = c.name;
      $("[data-dist]").textContent = fmtM(Math.hypot(c.x - P.x, c.z - P.z));
    }
    ($("[data-fill]")).style.transform = `scaleX(${Math.min(1, this.holdT / HOLD_S)})`;
    if (full) {
      const pb = this.pbAtStart;
      $("[data-splits]").innerHTML = this.splits.slice(-3).map((t, k) => {
        const i = this.splits.length - Math.min(3, this.splits.length) + k, d = pb ? t - pb.splits[i] : null;
        return `<li><span>${i + 1}. ${esc(CHECKPOINTS[i].short)}</span><b>${esc(fmtTime(t))}</b>${d == null ? "" : `<em class="${d <= 0 ? "is-up" : "is-down"}">${esc(fmtTime(d, true))}</em>`}</li>`;
      }).join("");
    }
  }

  // ───────────────────────── checkpoint rings ─────────────────────────
  private buildRings() {
    this.clearRings();
    const geo = new THREE.RingGeometry(CP_RADIUS - 0.7, CP_RADIUS, 48).rotateX(-Math.PI / 2);
    CHECKPOINTS.forEach((c, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: 0xbfe3ff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const mesh = new THREE.Mesh(geo, mat); mesh.position.set(c.x, this.cpY[i] + 0.12, c.z); mesh.renderOrder = 4; mesh.frustumCulled = false;
      this.group.add(mesh); this.rings.push({ mesh, mat });
    });
    this.group.visible = true;
  }
  private animRings() {
    this.rings.forEach((r, i) => {
      r.mesh.visible = i >= this.next;
      const isNext = i === this.next;
      r.mat.color.setHex(isNext ? 0xffc56a : 0xbfe3ff);
      r.mat.opacity = isNext ? 0.7 + Math.sin(this.pulse * 4) * 0.2 : 0.35;
      const s = isNext ? 1 + Math.sin(this.pulse * 2) * 0.04 : 0.6; r.mesh.scale.set(s, 1, s);
    });
  }
  private clearRings() {
    for (const r of this.rings) { this.group.remove(r.mesh); r.mat.dispose(); }
    this.rings[0]?.mesh.geometry.dispose();
    this.rings = []; this.group.visible = false;
  }

  private async loadWater() {
    if (this.water) return;
    try {
      const W = (await fetch("/campus/water.json").then((r) => r.json())) as { kind?: string; ring?: [number, number][] }[];
      this.water = W.filter((f) => (f.kind === "creek" || f.kind === "lake") && Array.isArray(f.ring) && f.ring.length > 2).map((f) => f.ring!);
    } catch { this.water = []; }
  }

  /** DEV / QA: move straight at the next checkpoint at dev.autopilot m/s, at the height of the course. */
  private ap: THREE.Vector3 | null = null;
  private autopilot(dt: number) {
    const c = CHECKPOINTS[this.next]; if (!c) return;
    // its own point, copied onto the avatar each frame (Player.tick's collisions would push a straight line off course)
    const P = (this.ap ??= this.h.player.pos.clone()), dx = c.x - P.x, dz = c.z - P.z, d = Math.hypot(dx, dz), step = Math.min(d, this.dev.autopilot * dt);
    if (d < 1e-3) return;
    P.x += (dx / d) * step; P.z += (dz / d) * step;
    const y0 = this.next ? this.cpY[this.next - 1] : this.h.floorAt(START.x, START.z, 999), k = 1 - Math.min(1, d / Math.max(1, Math.hypot(c.x - (this.next ? CHECKPOINTS[this.next - 1].x : START.x), c.z - (this.next ? CHECKPOINTS[this.next - 1].z : START.z))));
    P.y = y0 + (this.cpY[this.next] - y0) * k + 0.05;
    this.h.player.pos.copy(P); this.h.player.vel.set(0, 0, 0); // the move is ours: Player.tick must not add its own on top
  }
}

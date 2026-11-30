/**
 * Story Mode's guided opening (docs/STORY.md §3a; the steps are quests/tutorial.ts): the control prompt card with the
 * real key / tap glyphs, the checks that each step's action really happened (distance walked, camera turned, time at
 * a sprint, a jump, the phone on the right tab, the map open), the feature gates (lock.ts) and the soft boundary.
 * The engine drives it: it owns the save (`tut`, prog[TUT_ID]) and calls met() / lock() / tick().
 */
import { keymap, type ActionId } from "../input/keymap";
import "./story.css";
import type { Obj, TutId } from "./types";
import { TUT_ACT, TUT_AREA, TUT_GROUPS, TUT_QUEST, tutGroup, tutIndex } from "./quests/tutorial";
import type { Feature } from "./lock";
import { esc } from "./ui";

export interface TutMotion { speed: number; /** run key held (or sprinting) on foot, faster than a walk */ running: boolean; vy: number; grounded: boolean; yaw: number; pitch: number; zoom: number; frozen: boolean }
export interface TutHost {
  motion(): TutMotion | null;
  /** the Phone's open tab, null when closed */
  phoneTab(): string | null;
  inside(): boolean;
  player(): { x: number; z: number };
}

const touchDevice = () => { try { return matchMedia("(pointer: coarse)").matches; } catch { return false; } };
const k = (s: string) => `<kbd>${esc(s)}</kbd>`;
/** Current key cap of an action (keymap.ts: rebindable in Settings). */
const K = (id: ActionId) => keymap.short(id);
const NEED = { move: 5, look: 1.3, run: 1.4 } as const; // metres walked (≈3 s at the v3 1.7 m/s walk), radians turned, seconds running
export const TUT_LOCK_MSG: Record<Feature, string> = {
  phone: "Your Phone unlocks in a minute — Maya's about to text you.",
  map: "The campus map unlocks during orientation's Phone step.",
  travel: "Travel unlocks during orientation (step 5).",
  store: "The Store opens when you get to your room.",
  tabs: "The rest of the Phone opens once orientation is done.",
  activities: "Orientation first: minigames open once you've moved in. (Skip tutorial in the orientation card.)",
  events: "", missions: "",
};

export class Tutorial {
  /** accumulators for the current step (reset when the step changes) */
  private dist = 0; private turn = 0; private sprint = 0; private jumped = false;
  private last: { x: number; z: number; yaw: number; pitch: number; zoom: number; grounded: boolean } | null = null;
  private stepKey = -1;
  /** set by the engine: Maya's text answered, the tracker's Travel pressed */
  textAck = false; travelled = false;
  /** QA: what each step measured when it completed */
  log: { id: string; v: number; at: number }[] = [];
  el = document.createElement("div");
  private drawn = "";
  private hl: Element | null = null;
  onSkip: () => void = () => {};
  readonly touch = touchDevice();

  constructor(private h: TutHost) {
    this.el.className = "sy-tut" + (this.touch ? " is-touch" : ""); this.el.hidden = true;
    this.el.setAttribute("role", "status"); this.el.setAttribute("aria-live", "polite");
    (document.getElementById("ui") ?? document.body).appendChild(this.el);
    for (const ev of ["pointerdown", "wheel", "touchstart"]) this.el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("[data-skiptut]")) this.onSkip(); });
  }

  /** Measure the current step's action (every frame). `o` = objective index of TUT_QUEST. */
  tick(dt: number, o: number) {
    if (o !== this.stepKey) { this.stepKey = o; this.dist = this.turn = this.sprint = 0; this.jumped = false; this.last = null; this.drawn = ""; }
    const m = this.h.motion(); if (!m || m.frozen || this.h.inside()) { this.last = null; return; }
    const P = this.h.player();
    const L = this.last;
    if (L) {
      const step = Math.hypot(P.x - L.x, P.z - L.z);
      if (step < 3) this.dist += step; // a teleport isn't a walk
      let dy = m.yaw - L.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      if (Math.abs(dy) < 0.8) this.turn += Math.abs(dy) + Math.abs(m.pitch - L.pitch) * 0.6 + Math.min(0.15, Math.abs(m.zoom - L.zoom) * 0.05); // a scripted snap isn't a look
      if (m.running) this.sprint += dt;
      if (L.grounded && !m.grounded && m.vy > 2) this.jumped = true;
    }
    this.last = { x: P.x, z: P.z, yaw: m.yaw, pitch: m.pitch, zoom: m.zoom, grounded: m.grounded };
  }

  /** Did the tutorial-only step `id` happen? (world steps — go / talk / enter / play — the engine checks itself) */
  met(id: TutId): boolean {
    const v = this.value(id), ok = v >= 1;
    if (ok) this.log.push({ id, v: Math.round(v * 100) / 100, at: Date.now() });
    return ok;
  }
  /** 0..1 progress of the step */
  value(id: TutId): number {
    switch (id) {
      case "move": return this.dist / NEED.move;
      case "look": return this.turn / NEED.look;
      case "run": return this.sprint / NEED.run;
      case "jump": return this.jumped ? 1 : 0;
      case "text": return this.textAck ? 1 : 0;
      case "phone": return this.h.phoneTab() === "Story" ? 1 : 0;
      case "inbox": return this.h.phoneTab() === "Inbox" ? 1 : 0;
      case "map": return mapOpen() ? 1 : 0;
      case "travel": return this.travelled ? 1 : 0;
    }
  }

  /**
   * Is feature `f` still locked at objective `o` (stage "orient") / in the "home" stage? Unlocks with the step that
   * teaches it; everything is open once the stage is "done" (the engine doesn't ask then).
   */
  locked(stage: "orient" | "home", o: number, f: Feature, arg?: string): boolean {
    const at = (id: TutId) => stage === "home" || o >= tutIndex(id);
    switch (f) {
      case "phone": return !at("phone");
      case "map": return !at("map");
      case "travel": return !at("travel");
      case "store": return stage !== "home";
      case "activities": return !(stage === "orient" && o >= tutIndex("travel") && arg === TUT_ACT);
      default: return true; // tabs, events, missions: campus opens after the room
    }
  }

  /** The soft boundary for objective `o`: the North Campus steps (before Travel) stay near the move-in carts. */
  area(o: number) { return o < tutIndex("travel") ? TUT_AREA : null; }

  /** The control-prompt card for objective `o` (null hides it). `away` = outside the soft boundary. */
  show(o: number | null, extra: { away?: boolean; group?: number; low?: boolean } = {}): void {
    if (o === null) { if (!this.el.hidden) { this.el.hidden = true; this.drawn = ""; } this.highlight(null); return; }
    const obj = TUT_QUEST.objs[o]; if (!obj) { this.show(null); return; }
    const c = this.card(obj);
    const g = extra.group ?? tutGroup(o);
    const prog = obj.k === "tut" && (obj.id === "move" || obj.id === "look" || obj.id === "run") ? Math.min(1, this.value(obj.id)) : null;
    const key = JSON.stringify([o, g, c.title, c.keys, c.sub, prog == null ? null : Math.round(prog * 20), extra.away]);
    this.highlight(c.hl ? document.querySelector(c.hl) : null);
    this.el.classList.toggle("low", !!extra.low);
    if (key === this.drawn) return; this.drawn = key;
    this.el.hidden = false;
    this.el.innerHTML = `<div class="sy-tut-top"><span class="sy-k">ORIENTATION · ${g + 1} OF ${TUT_GROUPS.length} · ${esc(TUT_GROUPS[g].toUpperCase())}</span><button type="button" data-skiptut="1">Skip tutorial</button></div>
      <div class="sy-tut-t">${esc(c.title)}</div>
      <div class="sy-tut-keys">${c.keys}</div>
      ${c.sub ? `<p class="sy-tut-sub">${esc(c.sub)}</p>` : ""}
      ${prog != null ? `<div class="sy-tut-bar" aria-hidden="true"><i style="width:${Math.round(prog * 100)}%"></i></div>` : ""}
      ${extra.away ? `<p class="sy-tut-away">Orientation's back this way — follow the pin to the move-in carts.</p>` : ""}
      <div class="sy-tut-dots" aria-hidden="true">${TUT_GROUPS.map((_, i) => `<i class="${i < g ? "on" : i === g ? "now" : ""}"></i>`).join("")}</div>`;
  }
  /** Highlight the on-screen control being taught (the joystick, the phone button…). */
  private highlight(el: Element | null) {
    if (el === this.hl) return;
    this.hl?.classList.remove("sy-hl"); this.hl = el; el?.classList.add("sy-hl");
  }

  /** Title, glyph row, small print and the control to highlight, per step and device. */
  private card(o: Obj): { title: string; keys: string; sub?: string; hl?: string } {
    const T = this.touch;
    if (o.k === "tut") switch (o.id) {
      case "move": return T ? { title: "Walk: use the joystick", keys: `<span class="sy-tut-glyph">◉</span><span>Left thumb on the joystick (bottom left) — push the way you want to go.</span>`, hl: ".joy" }
        : { title: "Walk around", keys: `${k(K("forward"))}${k(K("left"))}${k(K("back"))}${k(K("right"))}<span>${keymap.binds("forward")[1] === "ArrowUp" ? "or the arrow keys" : ""}</span>`, sub: "Walk a few steps on the lawn." };
      case "look": return T ? { title: "Look around", keys: `<span class="sy-tut-glyph">☝</span><span>Drag a finger across the open screen (away from the joystick) to turn the camera.</span>` }
        : { title: "Look around", keys: `<span class="sy-tut-glyph">🖱</span><span>Hold the mouse button and drag to turn the camera · scroll to zoom</span>` };
      case "run": return T ? { title: "Hustle: run", keys: `${k("»")}<span>Hold the » button while you push the joystick.</span>`, sub: "Campus is big. The scooter button 🛴 is faster still.", hl: ".boost-btn" }
        : { title: "Hustle: run", keys: `${k(K("run"))}<span>+</span>${k(K("forward"))}<span>hold both</span>`, sub: `Campus is big. ${K("bike")} calls your bike, faster still (${K("scooter")}: kick scooter).` };
      case "jump": return T ? { title: "Jump", keys: `${k("⤒")}<span>Tap the jump button.</span>`, hl: ".jump-btn" }
        : { title: "Jump", keys: `${k(K("jump"))}<span>hop a curb, a step, a bench</span>` };
      case "text": return { title: "Maya's texting you", keys: `<span>Read it, then reply.</span>` };
      case "phone": return T ? { title: "Open your Phone", keys: `<span class="sy-tut-glyph">📱</span><span>Tap the phone button (top right). It opens on Story: your quest and what's next.</span>`, hl: ".gt-phone-btn" }
        : { title: "Open your Phone", keys: `${k(K("phone"))}<span>or click the phone button (top right). It opens on Story: your quest and what's next.</span>`, hl: ".gt-phone-btn" };
      case "inbox": return { title: "Check your Inbox", keys: `<span>${T ? "Tap" : "Click"} the <b>Inbox</b> tab in the Phone: every text you get lands there.</span>`, hl: '.gt-phone [data-tab="Inbox"]' };
      case "map": return T ? { title: "Open the campus map", keys: `<span class="sy-tut-glyph">🗺</span><span>Close the Phone, then tap <b>Campus map</b> (top right).</span>`, hl: '#ui [data-a="map"]' }
        : { title: "Open the campus map", keys: `${k(K("map"))}<span>or the Campus map button (top right). Close the Phone first (${k(K("phone"))}).</span>`, hl: '#ui [data-a="map"]' };
      case "travel": return { title: "Fast travel", keys: `<span>${T ? "Tap" : "Click"} <b>Travel</b> in the quest tracker (top left): it takes you straight to your objective.</span>`, sub: mapOpen() ? `Close the map first (${T ? "✕" : `${K("map")} or ✕`}).` : "Story Mode has no map teleports — Travel always goes to what you're doing now.", hl: '.sy-tracker [data-b="travel"]' };
    }
    if (o.k === "go") return { title: "Follow the pin", keys: `<span class="sy-tut-glyph sy-tut-pin">▼</span><span>Walk to the red pin and the light column. The arrow in the tracker (top left) points the way.</span>` };
    if (o.k === "talk") return T ? { title: "Talk to Maya", keys: `<span>Walk up to her and tap <b>Talk to Maya</b>.</span>`, hl: ".gt-prompt:not([hidden])" }
      : { title: "Talk to Maya", keys: `${k(K("interact"))}<span>walk up to her and press ${esc(K("interact"))} (or click the prompt)</span>`, hl: ".gt-prompt:not([hidden])" };
    if (o.k === "enter") return T ? { title: "Go through a door", keys: `<span>Walk into the door under the pin — or tap <b>Enter</b> when it appears.</span>` }
      : { title: "Go through a door", keys: `<span>Walk into the doors under the pin — or press</span>${k(K("interact"))}<span>at “Enter RPCC”</span>` };
    if (o.k === "play") return T ? { title: "Your first shift", keys: `<span>Walk into the glowing ring and tap <b>Play</b>. The game shows its own controls.</span>`, sub: "Any score counts." }
      : { title: "Your first shift", keys: `${k(K("interact"))}<span>at the glowing “Dairy Bar Scoop” ring. The game shows its own controls.</span>`, sub: "Any score counts." };
    return { title: o.t, keys: "" };
  }
}

export const mapOpen = () => !!document.querySelector('.gt-sheet[data-kind="map"][aria-hidden="false"]');

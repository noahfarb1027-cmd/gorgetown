/**
 * First-session onboarding for free roam (docs/BACKLOG.md P0 "core loop polish"): a brand-new player should try three
 * things in their first five minutes.
 *
 *  1. "Quick Tour" toast trail: three gentle goals, one at a time — try a minigame nearby → visit a landmark → ride the
 *     scooter or walk into a building. Each goal has an on-screen pin with distance (the story HUD's ScreenPin: label
 *     over the spot, arrow clamped to the screen edge when it is off-screen) and a small card with a bearing arrow and
 *     a Skip button. Shown once per device (localStorage `gt_onboard`), only to first-time players (no saved look at
 *     boot), never in Story Mode (it waits for the mode choice and hides whenever Story is active).
 *  2. Controls hint: WASD / joystick, E, B, M chips along the bottom; each one ticks and fades once that control has
 *     been used, and the row is gone for good once all four have (`gt_ctl`). Shown to first-time players in any mode.
 *
 * Self-contained: runs its own rAF tick and reads game state through the host; main.ts only calls setupOnboarding().
 */
import { keymap } from "../input/keymap";
import { isOpenWorld } from "../mode";
import * as THREE from "three";
import "./onboarding.css";
import { ScreenPin } from "../story/hud";
import { overlays } from "../story/ui";
import { activityUp, placeAside } from "./clear";
import type { Activity } from "../activities/types";
import type { Building } from "../world/buildings";
import type { World } from "../world/world";
import type { Hud } from "./index";

export interface OnboardHost {
  camera: THREE.Camera;
  world: World;
  hud: Hud;
  player: { pos: THREE.Vector3; vel: THREE.Vector3; indoor: boolean };
  input: { scooter: boolean; joy: THREE.Vector2; keys: Set<string>; /** a scooter was ridden (Story Mode: a station scooter, scooter/) */ rideUsed?: boolean };
  runner: { active: boolean; busy: boolean };
  story: { mode: "story" | "free" | null; active: boolean; /** Story Mode's orientation is teaching the controls itself */ tutorial?: boolean };
  /** First visit on this device for this character (the open world makes no creator stop; extras.ts firstVisit). */
  firstTime?: boolean;
  /** every loaded activity (markers are the ones with an exterior `venue.marker`) */
  activities: () => Activity[];
  inside: () => boolean;
}

export interface Onboarding {
  /** QA / dev: trail + hint state */
  state(): { trail: "off" | "waiting" | "active" | "done" | "skipped"; step: number; goal: string | null; target: { x: number; z: number; label: string } | null; hint: string[] | null };
  skip(): void;
}

const K_TRAIL = "gt_onboard", K_CTL = "gt_ctl";
const LANDMARKS: [string, string][] = [["2010T", "McGraw Tower"], ["2005", "Sage Chapel"], ["2047", "Olin Library"], ["2020", "Willard Straight Hall"], ["2001", "Goldwin Smith Hall"]];
const ENTER: string[] = ["2005", "2047", "2010", "2020", "2001", "2003"];
type Ctl = "move" | "e" | "b" | "m";
const CTLS: Ctl[] = ["move", "e", "b", "m"];

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

interface Goal { kicker: string; title: string; how: string; target: { x: number; z: number; y: number; label: string } | null; done: () => boolean }

export function setupOnboarding(h: OnboardHost): Onboarding {
  const B = h.world.buildings;
  const touch = matchMedia("(pointer: coarse)").matches;
  // first-time = no saved look at boot (the creator has not run yet). A trail already started resumes after a reload.
  const firstTime = h.firstTime ?? !get("gt_look_set");
  let saved: { s: number } | "done" | "skipped" | null = null;
  try { const raw = get(K_TRAIL); saved = raw === "done" || raw === "skipped" ? raw : raw ? JSON.parse(raw) : null; } catch { saved = null; }
  let trail: "off" | "waiting" | "active" | "done" | "skipped" = saved === "done" || saved === "skipped" ? saved : saved || firstTime ? "waiting" : "off";
  let step = saved && typeof saved === "object" ? Math.max(0, Math.min(2, saved.s | 0)) : 0;
  let goal: Goal | null = null, readyT = 0;

  // ── controls hint ──
  let used: Record<Ctl, boolean> = { move: false, e: false, b: false, m: false };
  let ctlRaw: string | null = get(K_CTL);
  try { if (ctlRaw) used = { ...used, ...JSON.parse(ctlRaw) }; } catch { /* ignore */ }
  let hintOn = (firstTime || !!ctlRaw) && !CTLS.every((c) => used[c]);
  let hintSeen = 0, calm = 0, placeT = 0;
  const CALM = 2.5;
  const hint = document.createElement("div");
  hint.className = "ob-keys" + (touch ? " is-touch" : ""); hint.hidden = true; hint.setAttribute("role", "note"); hint.setAttribute("aria-label", "Controls");
  const label: Record<Ctl, string> = touch
    ? { move: `<i class="ob-joy"></i><span>Joystick: move</span>`, e: `<kbd>Tap</kbd><span>prompts</span>`, b: isOpenWorld() ? `<kbd>🛴</kbd><span>Scooter</span>` : `<kbd>⚡</kbd><span>Scooter stations</span>`, m: `<kbd>Map</kbd><span>top right</span>` }
    : { move: `${keymap.kbd("forward")}${keymap.kbd("left")}${keymap.kbd("back")}${keymap.kbd("right")}<span>Move · drag to look</span>`, e: `${keymap.kbd("interact")}<span>Interact</span>`, b: isOpenWorld() ? `${keymap.kbd("scooter")}<span>Scooter</span>` : `${keymap.kbd("interact")}<span>Scooter at a station</span>`, m: `${keymap.kbd("map")}<span>Map</span>` }; // keymap.ts (rebindable)
  hint.innerHTML = CTLS.map((c) => `<div class="ob-key${used[c] ? " used" : ""}" data-c="${c}">${label[c]}</div>`).join("");
  const ui = document.getElementById("ui") ?? document.body;
  ui.appendChild(hint);
  const markUsed = (c: Ctl) => {
    if (!hintOn || used[c]) return;
    used[c] = true; ctlRaw = JSON.stringify(used); set(K_CTL, ctlRaw);
    hint.querySelector(`[data-c="${c}"]`)?.classList.add("used");
    if (CTLS.every((q) => used[q])) { hintOn = false; hint.classList.add("out"); setTimeout(() => hint.remove(), 900); }
  };
  const promptUp = () => { const p = document.querySelector<HTMLElement>(".gt-prompt"); return !!p && !p.hidden; };
  addEventListener("keydown", (e) => {
    if (keymap.matches("interact", e) && promptUp()) markUsed("e");
  }, true);
  document.addEventListener("click", (e) => { if ((e.target as HTMLElement)?.closest?.(".gt-prompt")) markUsed("e"); }, true);

  // ── trail card + pin ──
  const pin = new ScreenPin(); pin.el.classList.add("ob-pin");
  const card = document.createElement("div");
  card.className = "sy-tracker ob-trail"; card.hidden = true; card.setAttribute("aria-live", "polite");
  ui.appendChild(card);
  for (const ev of ["pointerdown", "wheel", "touchstart"]) card.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  card.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("[data-a=skip]")) skip(); });
  let cardKey = "", arrow: HTMLElement | null = null;

  const save = () => set(K_TRAIL, trail === "done" || trail === "skipped" ? trail : JSON.stringify({ s: step }));
  function skip() {
    if (trail !== "active" && trail !== "waiting") return;
    trail = "skipped"; save(); goal = null; card.hidden = true; pin.update(null, null);
    h.hud.toast("Tour skipped. Markers, the map (M) and the Phone have everything when you want it.", 5000);
  }

  const P = () => h.player.pos;
  const ground = (x: number, z: number) => h.world.terrain.heightAt(x, z);
  const bFac = (fac: string): Building | null => B.byFac.get(fac)?.[0] ?? null;
  const doorOf = (b: Building) => { const ds = B.doorsOf(b); const d = ds.find((q) => q.main) ?? ds[0]; return d ? { x: d.x + d.nx * 1.2, z: d.z + d.nz * 1.2, y: d.y } : null; };
  const nearestBy = <T>(xs: T[], at: (t: T) => { x: number; z: number } | null) => {
    let best: T | null = null, bd = Infinity; const p = P();
    for (const t of xs) { const q = at(t); if (!q) continue; const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = t; } }
    return best;
  };

  function makeGoal(i: number): Goal | null {
    if (i === 0) {
      const now = new Date(), look = h.world.look;
      const acts = h.activities().filter((a) => a.venue.marker && !a.unavailable?.(look, now));
      const a = nearestBy(acts, (q) => q.venue.marker ?? null);
      const m = a?.venue.marker;
      return {
        kicker: "Quick Tour · 1 of 3", title: "Try a minigame nearby",
        how: touch ? "Follow the pin to a glowing ring, then tap the prompt." : "Follow the pin to a glowing ring, then press E.",
        target: m ? { x: m.x, z: m.z, y: ground(m.x, m.z) + 3.2, label: m.label || a!.title } : null,
        done: () => h.runner.active,
      };
    }
    if (i === 1) {
      const p = P();
      const cands = LANDMARKS.map(([f, n]) => ({ b: bFac(f), n })).filter((c) => c.b && Math.hypot(c.b.cx - p.x, c.b.cz - p.z) > c.b.radius + 18) as { b: Building; n: string }[];
      const c = nearestBy(cands, (q) => ({ x: q.b.cx, z: q.b.cz }));
      if (!c) return { kicker: "Quick Tour · 2 of 3", title: "Visit a landmark", how: "", target: null, done: () => true };
      const b = c.b, top = Math.min(b.rec.h ?? 20, 60);
      return {
        kicker: "Quick Tour · 2 of 3", title: `Visit ${c.n}`, how: "Head for the pin — real buildings, real history.",
        target: { x: b.cx, z: b.cz, y: ground(b.cx, b.cz) + top + 4, label: c.n },
        done: () => !h.inside() && Math.hypot(b.cx - P().x, b.cz - P().z) < b.radius + 16,
      };
    }
    const bs = ENTER.map(bFac).filter((b): b is Building => !!b && b.facts?.enterable !== false);
    const b = nearestBy(bs, (q) => doorOf(q) ?? { x: q.cx, z: q.cz });
    const d = b ? doorOf(b) ?? { x: b.cx + b.radius, z: b.cz, y: ground(b.cx + b.radius, b.cz) } : null;
    const name = b ? b.facts?.short ?? b.facts?.name ?? "this building" : "";
    return {
      kicker: "Quick Tour · 3 of 3", title: "Ride the scooter or walk inside",
      how: touch ? `Tap the scooter button — or walk in through the door of ${name}.` : `Press ${keymap.short("scooter")} for the scooter — or walk in through the door of ${name}.`,
      target: d ? { x: d.x, z: d.z, y: d.y + 2.6, label: `Walk into ${name}` } : null,
      done: () => h.input.scooter || !!h.input.rideUsed || h.player.indoor,
    };
  }

  const fmt = (m: number) => (m < 15 ? "You're here" : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
  function drawCard(g: Goal, dist: number | null) {
    const d = h.inside() ? "Indoors" : dist == null ? "" : fmt(dist);
    const key = `${g.kicker}|${g.title}|${d}`;
    if (key === cardKey) return; cardKey = key;
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    card.innerHTML = `<div class="sy-tk-k"><span>${esc(g.kicker)}</span><span class="ob-dots">${[0, 1, 2].map((i) => `<i class="${i < step ? "on" : i === step ? "now" : ""}"></i>`).join("")}</span></div>
      <div class="sy-tk-q">${esc(g.title)}</div>
      ${g.how ? `<div class="sy-tk-o"><i></i><span>${esc(g.how)}</span></div>` : ""}
      ${d ? `<div class="sy-tk-d">${dist != null && !h.inside() ? `<span class="sy-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 3l6 15-6-4-6 4z" fill="#fff"/></svg></span>` : ""}<span>${esc(d)}</span></div>` : ""}
      <div class="sy-tk-b"><button data-a="skip">Skip tour</button></div>`;
    arrow = card.querySelector(".sy-arrow");
  }

  const DONE_TOAST = ["✓ Minigame tried — every glowing ring is another one.", "✓ Landmark visited — plaques nearby tell its story.", "✓ Done!"];
  const cv = new THREE.Vector3();
  let last = performance.now();
  const tick = () => {
    requestAnimationFrame(tick);
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    const modal = overlays > 0 || !!document.querySelector(".gt-creator, .sy-scrim, .sy-cine") || document.body.classList.contains("sy-cine-on");
    // controls hint
    if (hintOn) {
      const k = h.input.keys;
      if (!modal && !h.runner.busy && (h.input.joy.lengthSq() > 0.03 || (["forward", "back", "left", "right"] as const).some((a) => keymap.held(a, k))) && Math.hypot(h.player.vel.x, h.player.vel.z) > 0.8) markUsed("move");
      if (h.input.scooter || h.input.rideUsed) markUsed("b");
      if (document.querySelector('.gt-sheet[data-kind="map"][aria-hidden="false"]')) markUsed("m");
      // DECLUTTER: not while an activity card is up (ui/clear.ts) or the Story arrival banner shows — and only after
      // a calm moment (CALM s of none of that); never over the minimap, tracker, card or touch controls (moves, else waits)
      const blocked = !hintOn || modal || h.runner.busy || h.inside() || !!h.story.tutorial || activityUp() || !!document.querySelector(".sy-arrive:not([hidden])");
      calm = blocked ? 0 : calm + dt;
      const was = !hint.hidden;
      hint.hidden = blocked || calm < CALM;
      if (!hint.hidden && (!was || (placeT += dt) > 0.25)) { placeT = 0; if (!placeAside(hint, true)) { hint.hidden = true; calm = 0; } }
      // DECLUTTER: never a persistent chip row — after ~45 s on screen it has been seen; it retires for good
      if (hintOn && !hint.hidden && (hintSeen += dt) > 45) { for (const c of CTLS) markUsed(c); }
    }
    // trail
    if (trail === "waiting") {
      // in the open world only (mode.ts), with nothing modal up
      if (isOpenWorld() && !h.story.active && !modal && !h.runner.busy && !h.inside() && h.activities().length) readyT += dt; else readyT = 0;
      if (readyT > 1.5) {
        trail = "active"; save();
        if (step === 0) h.hud.toast("Welcome to campus! Three quick things to try — follow the red pin.", 6000);
      }
    }
    if (trail !== "active" || h.story.active) { card.hidden = true; pin.update(null, null); return; }
    if (!goal) goal = makeGoal(step);
    if (!goal) return;
    if (goal.done()) {
      const was = step;
      h.hud.toast(DONE_TOAST[was], 4500);
      goal = null; cardKey = "";
      if (++step > 2) {
        trail = "done"; save(); card.hidden = true; pin.update(null, null);
        setTimeout(() => h.hud.toast("Quick tour complete. The map (M) and your Phone have missions, events and 16 games.", 7000), 1200);
        return;
      }
      save();
      return;
    }
    const busy = modal || h.runner.busy;
    card.hidden = busy;
    const t = goal.target, p = P();
    const dist = t ? Math.hypot(t.x - p.x, t.z - p.z) : null;
    if (!busy) drawCard(goal, dist);
    if (t && !busy && !h.inside()) {
      pin.update(h.camera, { x: t.x, y: t.y, z: t.z, label: t.label, dist: dist! });
      // bearing in camera space (x right, -z ahead), level with the player: 0 = straight ahead, clockwise
      const v = cv.set(t.x, p.y, t.z).applyMatrix4(h.camera.matrixWorldInverse);
      if (arrow) arrow.style.transform = `rotate(${Math.atan2(v.x, -v.z)}rad)`;
    } else pin.update(null, null);
  };
  requestAnimationFrame(tick);

  return {
    state: () => ({ trail, step, goal: goal?.title ?? null, target: goal?.target ? { x: goal.target.x, z: goal.target.z, label: goal.target.label } : null, hint: hintOn ? CTLS.filter((c) => !used[c]) : null }),
    skip,
  };
}

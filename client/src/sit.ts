/**
 * Sitting (C key, or tap the chip): on a real campus bench, an interior chair / bench / pew / sofa, a stair step or
 * low wall edge, or on open grass. DECLUTTER: a small "Sit" chip only at a real seat you've stopped at and face (never
 * on grass or steps), retired on keyboard once you've sat with C; the seated pose (Avatar
 * anim 5 seat / 6 ground / 7 step) is broadcast through the existing anim field, so other players see it too.
 * Any movement, jump or the scooter stands back up (player.ts tickSit).
 */
import type { Player, SeatSpot } from "./player";
import type { World } from "./world/world";
import { keymap } from "./input/keymap";

/** Default sit key; the live binding is keymap "sit" (input/keymap.ts, rebindable in Settings). */
export const SIT_KEY = "KeyC";

interface Seat3 { x: number; y: number; z: number; ry: number; kind: string; taken?: boolean }
export interface SitHost {
  player: Player;
  world: World;
  /** Indoors: the room's seats (null outdoors). */
  interiorSeats(): Seat3[] | null;
  isInside(): boolean;
  /** Something else owns the controls (an activity, a door transition, a dialogue). */
  busy(): boolean;
  /** Pedestrians already sitting there. */
  seatTaken?(x: number, z: number): boolean;
}

const BENCH_SLOTS = [-0.5, 0, 0.5];
const DIRS = Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2);

export function setupSit(h: SitHost) {
  const chip = document.createElement("button");
  chip.type = "button"; chip.className = "gt-sit"; chip.hidden = true;
  chip.innerHTML = `<kbd>${keymap.short("sit")}</kbd><span></span>`;
  chip.setAttribute("aria-keyshortcuts", keymap.short("sit"));
  keymap.onChange(() => { chip.querySelector("kbd")!.textContent = keymap.short("sit"); chip.setAttribute("aria-keyshortcuts", keymap.short("sit")); });
  (document.getElementById("ui") ?? document.body).appendChild(chip);
  for (const ev of ["pointerdown", "touchstart"]) chip.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  if (matchMedia("(pointer: coarse)").matches) chip.classList.add("is-touch");

  let found: SeatSpot | null = null, scanT = 0, label = "", offered: SeatSpot | null = null, stillT = 0;
  const P = h.player;
  const touch = chip.classList.contains("is-touch");
  // DECLUTTER: once you've sat down with C, the key is learned (it is in Help and Settings → Controls): no more
  // prompts on this device. On touch the chip *is* the control, so it stays (at seats only).
  const K_LEARNED = "gt_sit_learned";
  let learnedNow = (() => { try { return localStorage.getItem(K_LEARNED) === "1"; } catch { return false; } })();
  const learned = () => learnedNow;
  const learn = () => { if (learnedNow) return; learnedNow = true; try { localStorage.setItem(K_LEARNED, "1"); } catch { /* ignore */ } };
  /** A real seat: interior furniture or a campus bench (not a step, ledge or the grass). */
  const isSeat = (s: SeatSpot) => /bench|chair|sofa|Sit down/.test(s.label ?? "");
  /** Right at it (≤ 0.7 m) or looking at it (within ~70° of where the player faces). */
  const facing = (s: SeatSpot) => {
    const dx = s.x - P.pos.x, dz = s.z - P.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.7) return true;
    const a = Math.atan2(-dx, -dz) - P.ry; // the player faces -z at ry = 0 (sit.ts DIRS convention)
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 1.22;
  };
  const promptUp = () => !!document.querySelector(".gt-prompt:not([hidden])");

  const toggle = () => {
    if (h.busy()) return;
    if (P.sit) { P.standUp(); return; }
    const s = found ?? find();
    if (s) { P.sitDown(s); if (!touch) learn(); }
  };
  chip.addEventListener("click", toggle);
  addEventListener("keydown", (e) => {
    if (!keymap.matches("sit", e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    toggle();
  });

  /** Best place to sit from where the player stands, or null. */
  function find(): SeatSpot | null {
    if (!P.grounded || P.frozen || P.auto) return null;
    const p = P.pos, inside = h.isInside();
    // 1. a real seat within reach: interior furniture, else a campus bench
    let best: SeatSpot | null = null, bd = 1.5;
    const iseats = h.interiorSeats();
    if (inside && iseats) {
      for (const s of iseats) {
        if (s.taken) continue;
        const d = Math.hypot(s.x - p.x, s.z - p.z);
        if (d >= bd || Math.abs(s.y - p.y) > 1.3) continue;
        let floor = P.space.floorAt(s.x, s.z, s.y - 0.3);
        if (!(s.y - floor > 0.25 && s.y - floor < 0.75)) floor = s.y - 0.45;
        bd = d; best = { kind: 5, x: s.x, y: floor, z: s.z, ry: s.ry + Math.PI, h: s.y - floor, label: s.kind === "sofa" ? "Sit on the sofa" : s.kind === "chair" ? "Sit on the chair" : "Sit down" };
      }
    } else if (!inside) {
      const T = h.world.terrain;
      for (const [bx, bz, deg] of h.world.props?.benches ?? []) {
        if (Math.abs(bx - p.x) > 3 || Math.abs(bz - p.z) > 3) continue;
        const th = -deg * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th), lz = 0.12;
        for (const lx of BENCH_SLOTS) {
          const sx = bx + lx * c + lz * sn, sz = bz - lx * sn + lz * c, d = Math.hypot(sx - p.x, sz - p.z);
          if (d >= bd || h.seatTaken?.(sx, sz)) continue;
          const y = T.heightAt(sx, sz);
          if (Math.abs(y - p.y) > 1.2) continue;
          bd = d; best = { kind: 5, x: sx, y, z: sz, ry: th, h: 0.46, label: "Sit on the bench" };
        }
      }
    }
    if (best) return best;
    // 2. an edge right in front: a stair step (0.1–0.32 m drop) or a low wall / ledge (0.32–0.7 m). One sample was
    //    fooled by terrain dips, plinth corners and kerb ends: the edge must run straight across the body (the same
    //    top and the same drop 0.3 m either side), and outdoors a step must be a real one — a building's stair tread
    //    or a venue's stand step on one side of the edge (World.stepAt), not a terrain or platform edge.
    const y0 = p.y, f = (x: number, z: number, cy: number) => P.space.floorAt(x, z, cy);
    let edge: SeatSpot | null = null, score = -1e9;
    for (const a of DIRS) {
      const dx = -Math.sin(a), dz = -Math.cos(a), lx = -dz, lz = dx;
      if (Math.abs(f(p.x + dx * 0.15, p.z + dz * 0.15, y0 + 0.2) - y0) > 0.05) continue;
      const fb = f(p.x - dx * 0.3, p.z - dz * 0.3, y0 + 0.2);
      if (fb < y0 - 0.08) continue; // on a slope going down behind: not an edge
      if (y0 - f(p.x + dx * 0.5, p.z + dz * 0.5, y0 + 0.2) < 0.1) continue;
      // find the edge between 0.15 and 0.5 m
      let lo = 0.15, hi = 0.5;
      for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (y0 - f(p.x + dx * m, p.z + dz * m, y0 + 0.2) > 0.05) hi = m; else lo = m; }
      // the level just past the edge (not 0.5 m on, which on a stair is often the tread after next)
      const dl = hi + 0.12, drop = y0 - f(p.x + dx * dl, p.z + dz * dl, y0 + 0.2);
      if (drop < 0.1 || drop > 0.7) continue;
      let straight = true;
      for (const o of [-0.3, 0.3]) {
        const tx = p.x + dx * Math.max(0.05, lo - 0.08) + lx * o, tz = p.z + dz * Math.max(0.05, lo - 0.08) + lz * o;
        const bx = p.x + dx * dl + lx * o, bz = p.z + dz * dl + lz * o;
        if (Math.abs(f(tx, tz, y0 + 0.2) - y0) > 0.05 || Math.abs(y0 - f(bx, bz, y0 + 0.2) - drop) > 0.06) { straight = false; break; }
      }
      if (!straight) continue;
      if (drop <= 0.32 && !inside) {
        const W = h.world, ex = p.x + dx * lo, ez = p.z + dz * lo;
        if (!W.stepAt?.(ex - dx * 0.08, ez - dz * 0.08, y0) && !W.stepAt?.(p.x + dx * dl, p.z + dz * dl, y0 - drop)) continue;
      }
      // facing as the player already faces wins ties
      let rel = a - P.ry; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const sc = -Math.abs(rel) - (drop > 0.32 ? 0.2 : 0);
      if (sc <= score) continue;
      score = sc;
      const back = drop > 0.32 ? 0.12 : 0.1, x = p.x + dx * Math.max(0, lo - back), z = p.z + dz * Math.max(0, lo - back);
      edge = drop > 0.32
        ? { kind: 5, x, y: y0 - drop, z, ry: a, h: drop, label: "Sit on the ledge" }
        : { kind: 7, x, y: y0, z, ry: a, h: 0, label: "Sit on the step" };
    }
    if (edge) {
      // kind 5 on a ledge: the root goes to the lower floor so the seat height is the drop (the hips stay at the edge)
      if (edge.kind === 5) edge.y = y0 - edge.h;
      return edge;
    }
    // 3. outdoors on open grass: sit on the ground where you stand
    if (!inside) {
      const T = h.world.terrain, g = T.heightAt(p.x, p.z);
      const surf = h.world.ground?.surfaceAt?.(p.x, p.z);
      if ((surf === "grass" || surf === "turf" || surf === "dirt") && Math.abs(p.y - g) < 0.08) {
        const sl = Math.max(Math.abs(T.heightAt(p.x + 0.5, p.z) - T.heightAt(p.x - 0.5, p.z)), Math.abs(T.heightAt(p.x, p.z + 0.5) - T.heightAt(p.x, p.z - 0.5)));
        if (sl < 0.45 && h.world.look.snow < 0.3) return { kind: 6, x: p.x, y: g, z: p.z, ry: P.ry, h: 0, label: "Sit on the grass" };
      }
    }
    return null;
  }

  return {
    chip,
    /** The current candidate (debug / QA). */
    get found() { return found; },
    find,
    toggle,
    /** The seat the "Sit" prompt would offer right now (QA), or null. */
    get offered() { return offered; },
    update(dt: number) {
      if ((scanT -= dt) <= 0) {
        scanT = 0.25;
        found = !P.sit && !h.busy() && P.speed < 2.5 ? find() : null;
        // DECLUTTER: the prompt is only for a real seat (bench / chair / sofa / pew) you've stopped at and are facing;
        // C still sits anywhere (grass, steps, ledges) without one. Nothing more important (an E prompt) may be up.
        const seat = found && found.kind === 5 && isSeat(found) && P.speed < 0.35 && facing(found) && !promptUp() ? found : null;
        stillT = seat ? stillT + 0.25 : 0;
        offered = seat && stillT >= 0.5 ? seat : null; // ~0.25–0.5 s at it: not when walking past
      }
      const want = h.busy() || (!touch && learned()) ? "" : P.sit ? (touch ? "Stand up" : "") : offered ? offered.label : "";
      if (want !== label) { label = want; chip.hidden = !want; if (want) chip.querySelector("span")!.textContent = want; }
    },
  };
}

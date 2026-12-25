/**
 * Gorge mode (docs/REFERENCE_SSIM.md "(f) Fun mode", spec "Gorge mode"): optional traversal toys for open play.
 *
 *   Gorge glider  G in the air (≥ 0.6 m up: a double jump's apex): a wing opens; glide ratio ≈ 6:1 (11 m/s ahead, sinking 1.85 m/s), steer
 *                 with the move keys; over a deep drop (≥ 14 m clear: the gorges) the air lifts and the sink drops
 *                 to 0.6 m/s; out over ground falling away ahead (Libe Slope, a gorge rim) ridge lift holds it to
 *                 0.75 m/s, so a glide follows a hillside down. G again, or landing, folds it.
 *   Ledge mantle  automatic: push into a ledge 0.45–1.6 m above your feet (a plinth, a terrace, a stair block, a deck)
 *                 and you climb onto it, if there is room to stand up there; push into a low wall, railing or sill of
 *                 that height with the same ground behind it and you vault over it.
 *   Double jump   Space again in the air, once per jump.
 *   Slope slide   hold X while moving down a slope: you crouch and surf, gaining speed on steep grass, losing it on
 *                 the flat (top 18 m/s); release X or stop to stand up.
 *   Tower hop     hold R on the ground to charge (up to 0.9 s), release to jump 2–9 m high.
 *
 * The gorges (world/edges.ts): every move but the glider is held back at a gorge rim like everyone else (Player's rim
 * rule). The glider may fly out over a gorge, but over one it never sinks below the rim it took off from (the gorge's
 * updraft holds it level) and G will not fold it there: it can only come down on the far rim or back on its own side,
 * never in the water or on the gorge floor. A mantle never lands you on a gorge wall.
 * On by default since A8 (`?nogorge` restores the old off default; Phone → Settings → Gorge mode, a master switch and one per move; saved as gt_gorge). It only works in
 * open play: never in Story Mode, during a challenge, indoors, in an activity or a cutscene (main.ts
 * `allowed`). Speeds stay under the server's horizontal cap (NET.maxSpeed 26 m/s: the glider 11, the slide 18), and
 * every move goes through Player's own collision, floors and substeps (player.ts MoveExt hooks).
 */
import { keymap } from "../input/keymap";
import { stinger } from "../audio/stingers"; // A11: a short cue as the wing opens
import * as THREE from "three";
import { SPEED, type MoveExt, type Player, type WalkSpace } from "../player";
import { FEEL } from "../feel";

export type MoveId = "glider" | "mantle" | "double" | "slide" | "hop";
export const MOVES: readonly { id: MoveId; label: string; key: string; hint: string }[] = [
  { id: "glider", label: "Gorge glider", key: "G", hint: "In the air: open a wing and glide; gorges give lift." },
  { id: "mantle", label: "Ledge mantle", key: "auto", hint: "Run into a waist-to-chest-high ledge to climb onto it." },
  { id: "double", label: "Double jump", key: "Space ×2", hint: "Jump again in the air." },
  { id: "slide", label: "Slope slide", key: "X", hint: "Hold while running downhill to surf the grass." },
  { id: "hop", label: "Tower hop", key: "hold R", hint: "Charge on the ground, release to jump up to 9 m." },
];
/** The key cap a move uses now (keymap.ts; MOVES[].key holds the defaults). */
export function moveKey(id: MoveId): string {
  return id === "glider" ? keymap.short("glide") : id === "double" ? `${keymap.short("jump")} ×2` : id === "slide" ? keymap.short("slide") : id === "hop" ? `hold ${keymap.short("hop")}` : "auto";
}
export interface GorgeSettings { on: boolean; moves: Record<MoveId, boolean> }
const KEY = "gt_gorge";
export const GORGE = {
  GLIDE_SPEED: 11, GLIDE_SINK: 1.85, LIFT_SINK: 0.6, LIFT_CLEAR: 14, RIDGE_SINK: 0.75, GLIDE_MIN_CLEAR: 0.6,
  DOUBLE_V: 5.2, SLIDE_MAX: 18, HOP_MIN: 2, HOP_MAX: 9, HOP_FULL_S: 0.9, GRAV: 20,
  MANTLE_MIN: 0.45, MANTLE_MAX: 1.6, MANTLE_S: 0.42,
  /** A jump pressed from this far through a mantle (0..1) is kept and fires once you stand on top; earlier presses are dropped. */
  MANTLE_BUF: 0.5,
} as const;

export interface GorgeHost {
  /** Open play right now (not Story Mode, a challenge, indoors, an activity or a cutscene). */
  allowed(): boolean;
  /** Why not, for a toast when a key is pressed ("" = allowed). */
  whyNot(): string;
  /** `why` = the answer to a key the player pressed while the moves are off here (waits its turn behind other toasts
   *  instead of being dropped as ambient feedback). */
  toast(t: string, ms?: number, why?: boolean): void;
  floorAt(x: number, z: number, y: number): number;
  collide(pos: THREE.Vector3, radius: number): void;
  /** A bridge railing stands between the two points at feet height y (World.railBetween): never climb or vault it. */
  railBetween?(x0: number, z0: number, x1: number, z1: number, y: number): boolean;
}

export function loadGorge(): GorgeSettings {
  const d: GorgeSettings = { on: !/[?&]nogorge\b/.test(location.search), moves: { glider: true, mantle: true, double: true, slide: true, hop: true } };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<GorgeSettings> | null;
    if (s && typeof s.on === "boolean") d.on = s.on;
    if (s?.moves) for (const m of MOVES) if (typeof s.moves[m.id] === "boolean") d.moves[m.id] = s.moves[m.id];
  } catch { /* defaults */ }
  return d;
}

const _p = new THREE.Vector3();

export class GorgeMoves implements MoveExt {
  settings = loadGorge();
  gliding = false;
  sliding = false;
  /** Seconds the hop has been charging (null = not charging). */
  charge: number | null = null;
  private hopV = 0;
  private doubleUsed = false;
  private mantle: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; t: number; peak?: number; /** A5: speed going in */ v?: number } | null = null;
  private keys = new Set<string>();
  private prev = new THREE.Vector3(); private blockedT = 0;
  private wing: THREE.Mesh | null = null;
  /** Height of the last good ground the player stood on (the rim a glide over a gorge holds to). */
  private rimY = NaN;
  private meter: HTMLDivElement | null = null;
  private lastActive = false;
  /** QA: counters of what happened (scripts/qa/gorge_mode.cjs). */
  probe: { reach: number; rise: number; blockedT: number } | null = null;
  stats = { glides: 0, mantles: 0, doubles: 0, slides: 0, hops: 0, maxH: 0, mantleJumps: 0 };
  /** A jump pressed near the end of a mantle: it waits for the climb to finish, then fires from the top. */
  private mantleJump = false;
  /** Climbing a ledge / vaulting a wall right now (QA). */
  get mantling() { return this.mantle !== null; }
  /** Gorge moves made so far (glides, mantles, double jumps, slides, hops): the Waterfall Run tags a run "Gorge mode"
   *  only when this grows during it, not merely because the switch is on (A8 turned it on for everyone). */
  get used() { const s = this.stats; return s.glides + s.mantles + s.doubles + s.slides + s.hops; }

  constructor(private h: GorgeHost) {
    addEventListener("keydown", this.onDown);
    addEventListener("keyup", (e) => this.onUp(e));
    addEventListener("blur", () => { this.keys.clear(); this.charge = null; });
  }

  /** The master switch is on and open play allows it now. */
  get active() { return this.settings.on && this.h.allowed(); }
  private can(m: MoveId) { return this.active && this.settings.moves[m]; }

  setOn(on: boolean) { this.settings.on = on; this.save(); if (!on) this.stop(); }
  setMove(m: MoveId, on: boolean) { this.settings.moves[m] = on; this.save(); }
  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* private mode */ } }
  /** Fold everything (the gate closed, a teleport, the switch went off). */
  stop() { this.gliding = false; this.sliding = false; this.charge = null; this.hopV = 0; this.mantle = null; this.mantleJump = false; this.showWing(false); this.showMeter(null); }

  private onDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    this.keys.add(e.code); // every code: keymap.held() also checks Shift+ bindings
    // keymap.ts (rebindable; defaults G glide, X slide, R hop)
    const glide = keymap.matches("glide", e), hop = keymap.matches("hop", e);
    if (!glide && !hop && !keymap.matches("slide", e)) return;
    if (e.repeat || !this.settings.on) return; // off: these keys do nothing at all
    if (!this.h.allowed()) { const w = glide ? this.h.whyNot() : ""; if (w) this.h.toast(w, 2600, true); return; }
    if (glide) this.wantGlide = true;
    if (hop && this.settings.moves.hop) this.wantCharge = true;
  };
  private onUp(e: KeyboardEvent) {
    this.keys.delete(e.code);
    if (keymap.usesCode("hop", e.code) && this.charge !== null) this.release = true;
  }
  private wantGlide = false; private wantCharge = false; private release = false;

  /** Out over a gorge now: near gorge water, off the decks and paths, the ground ≥ 2 m below the rim we left. */
  private overGorge(p: Player): boolean {
    const S = p.space as WalkSpace & { nearGorge?(x: number, z: number): boolean };
    if (!S.nearGorge?.(p.pos.x, p.pos.z)) return false;
    if (S.groundAt && S.groundAt(p.pos.x, p.pos.z, p.pos.y) !== 0) return true;
    return Number.isFinite(this.rimY) && this.h.floorAt(p.pos.x, p.pos.z, p.pos.y) < this.rimY - 2;
  }

  // ── MoveExt hooks (player.ts tick) ──
  /** The glider is the one move the gorge rims don't hold back (fall() keeps it up at rim height instead). */
  free(): boolean { return this.gliding; }

  own(p: Player, dt: number): boolean {
    const on = this.active;
    if (!on) { if (this.lastActive || this.gliding || this.sliding || this.charge !== null || this.mantle) this.stop(); this.lastActive = false; this.wantGlide = this.wantCharge = this.release = false; return false; }
    this.lastActive = true;
    if (this.mantle) {
      const M = this.mantle; M.t += dt / GORGE.MANTLE_S;
      // a jump pressed during the climb never cuts its finish short: one in the last stretch is buffered and fires once
      // you stand on top (a mantle → jump chain); one pressed early (still on the way up) is dropped, never a stale jump
      if (p.input.jumpPressed) { if (M.t >= GORGE.MANTLE_BUF) this.mantleJump = true; p.input.jumpPressed = false; }
      const t = Math.min(1, M.t), up = Math.min(1, t / 0.6), fwd = Math.max(0, (t - 0.45) / 0.55);
      // onto a ledge: up, then forward onto it; over a low wall (peak): up to its top, then forward and down beyond
      const y = M.peak == null ? M.y0 + (M.y1 + 0.02 - M.y0) * Math.sin((up * Math.PI) / 2)
        : t < 0.45 ? M.y0 + (M.peak - M.y0) * Math.sin(((t / 0.45) * Math.PI) / 2) : M.peak + (M.y1 - M.peak) * fwd * fwd;
      p.pos.set(M.x0 + (M.x1 - M.x0) * fwd, y, M.z0 + (M.z1 - M.z0) * fwd);
      p.vel.set(0, 0, 0);
      if (t >= 1) {
        p.pos.set(M.x1, M.y1, M.z1); p.grounded = true; this.mantle = null;
        // A5 (?oldslope = a dead stop): run on at the speed you came in with, along the climb
        const l = Math.hypot(M.x1 - M.x0, M.z1 - M.z0);
        if (FEEL.slope && l > 0.05) { const v = Math.min(M.v ?? 0, SPEED.SPRINT); p.vel.x = ((M.x1 - M.x0) / l) * v; p.vel.z = ((M.z1 - M.z0) / l) * v; }
      }
      return true;
    }
    // the climb has finished (last tick put you on top, grounded): now the buffered jump goes, as a normal ground jump
    if (this.mantleJump) { this.mantleJump = false; p.input.jumpPressed = true; this.stats.mantleJumps++; }
    // start a mantle: pressing into a ledge within reach (on the ground or in the air)
    // (only when actually stopped by it: walking up a flight of steps never turns into a climb)
    const moved = dt > 0 ? Math.hypot(p.pos.x - this.prev.x, p.pos.z - this.prev.z) / dt : 0;
    this.prev.copy(p.pos);
    const blocked = p.speed > 1 && moved < p.speed * 0.35;
    this.blockedT = blocked ? this.blockedT + dt : 0;
    if (this.settings.moves.mantle && !p.input.scooter && p.vel.y < 2.5 && this.blockedT > 0.08) {
      const mv = p.input.move(), push = Math.hypot(mv.x, mv.y) > 0.4;
      if (push) {
        const fx = -Math.sin(p.ry), fz = -Math.cos(p.ry), y = p.pos.y;
        for (const reach of [0.5, 0.75]) {
          const ax = p.pos.x + fx * reach, az = p.pos.z + fz * reach;
          const top = this.h.floorAt(ax, az, y + GORGE.MANTLE_MAX), rise = top - y;
          this.probe = { reach, rise, blockedT: this.blockedT };
          if (rise < GORGE.MANTLE_MIN || rise > GORGE.MANTLE_MAX) continue;
          // room to stand up there: 0.35 m further in, the same top, and nothing solid pushes us off it
          const bx = ax + fx * 0.35, bz = az + fz * 0.35, top2 = this.h.floorAt(bx, bz, top + 0.3);
          if (Math.abs(top2 - top) > 0.25) continue;
          _p.set(bx, top + 0.05, bz); this.h.collide(_p, 0.3);
          if (Math.hypot(_p.x - bx, _p.z - bz) > 0.05) continue;
          if ((p.space as WalkSpace).groundAt?.(bx, bz, top2) ?? 0) continue; // never onto a gorge wall
          if (this.h.railBetween?.(p.pos.x, p.pos.z, bx, bz, y)) continue; // never up over a bridge railing
          this.mantle = { x0: p.pos.x, y0: y, z0: p.pos.z, x1: bx, y1: top2, z1: bz, t: 0, v: p.speed };
          this.gliding = false; this.showWing(false); this.stats.mantles++;
          return true;
        }
        // a low wall / railing / sill (a solid with a top, the same ground beyond): find its top by probing upward
        // (solids stop blocking once the feet are above them), then vault over onto the ground behind it
        let wall = -1;
        const wx = p.pos.x + fx * 0.55, wz = p.pos.z + fz * 0.55;
        for (let hh = 0.35; hh <= GORGE.MANTLE_MAX - 0.25 + 1e-6; hh += 0.15) {
          _p.set(wx, y + hh, wz); this.h.collide(_p, 0.25);
          if (Math.hypot(_p.x - wx, _p.z - wz) < 0.02) { wall = hh + 0.25; break; }
        }
        if (wall >= GORGE.MANTLE_MIN) {
          for (const far of [1.15, 1.5]) {
            const bx = p.pos.x + fx * far, bz = p.pos.z + fz * far, fb = this.h.floorAt(bx, bz, y + 0.5);
            if (Math.abs(fb - y) > 0.6) continue;
            _p.set(bx, fb + 0.05, bz); this.h.collide(_p, 0.3);
            if (Math.hypot(_p.x - bx, _p.z - bz) > 0.05) continue;
            if ((p.space as WalkSpace).groundAt?.(bx, bz, fb) ?? 0) continue; // never vault down onto a gorge wall
            if (this.h.railBetween?.(p.pos.x, p.pos.z, bx, bz, y)) continue; // a bridge railing is not a low wall: it keeps you on the deck
            this.probe = { reach: far, rise: wall, blockedT: this.blockedT };
            this.mantle = { x0: p.pos.x, y0: y, z0: p.pos.z, x1: bx, y1: fb, z1: bz, t: 0, peak: y + wall + 0.08, v: p.speed };
            this.gliding = false; this.showWing(false); this.stats.mantles++;
            return true;
          }
        }
      }
    }
    return false;
  }

  steer(p: Player, dt: number, dx: number, dz: number, mag: number): boolean {
    if (!this.active) return false;
    const floor = this.h.floorAt(p.pos.x, p.pos.z, p.pos.y), clear = p.pos.y - floor;
    if (p.grounded) { this.doubleUsed = false; if (this.gliding) { this.gliding = false; this.showWing(false); } }
    if (p.grounded && !((p.space as WalkSpace).groundAt?.(p.pos.x, p.pos.z, p.pos.y) ?? 0)) this.rimY = p.pos.y;
    // glider: open / fold
    if (this.wantGlide) {
      this.wantGlide = false;
      if (this.gliding && this.overGorge(p)) this.h.toast("Not over the gorge — glide back to a rim first.", 2200);
      else if (this.gliding) { this.gliding = false; this.showWing(false); }
      else if (this.settings.moves.glider && !p.grounded && clear >= GORGE.GLIDE_MIN_CLEAR) {
        this.gliding = true; this.showWing(true, p); this.stats.glides++; stinger("glide");
        // the wing bites: straight to a flying speed along the way you're heading (never faster than the glide speed)
        const hs = Math.hypot(p.vel.x, p.vel.z), want = GORGE.GLIDE_SPEED * 0.8;
        if (hs < want) { const hx = hs > 0.5 ? p.vel.x / hs : -Math.sin(p.ry), hz = hs > 0.5 ? p.vel.z / hs : -Math.cos(p.ry); p.vel.x = hx * want; p.vel.z = hz * want; }
      }
      else if (this.settings.moves.glider) this.h.toast("Get some height first — double jump or jump off a ledge, then G.", 2200);
    }
    if (this.gliding) {
      // ahead: the move keys steer (camera-relative), else keep the current heading
      let hx = dx, hz = dz, l = Math.hypot(hx, hz);
      if (mag < 0.2 || l < 1e-4) { hx = -Math.sin(p.ry); hz = -Math.cos(p.ry); l = 1; }
      const k = Math.min(1, dt * 1.6);
      p.vel.x += ((hx / l) * GORGE.GLIDE_SPEED - p.vel.x) * k;
      p.vel.z += ((hz / l) * GORGE.GLIDE_SPEED - p.vel.z) * k;
      this.stats.maxH = Math.max(this.stats.maxH, clear);
      return true;
    }
    // tower hop: charging holds you still (a crouch); release launches
    if (this.wantCharge) { this.wantCharge = false; if (p.grounded && !p.input.scooter) { this.charge = 0; this.sliding = false; } }
    if (this.charge !== null) {
      if (!p.grounded) { this.charge = null; this.showMeter(null); return false; }
      this.charge += dt; this.showMeter(Math.min(1, this.charge / GORGE.HOP_FULL_S));
      if (this.release || !keymap.held("hop", this.keys)) {
        this.release = false;
        const f = Math.min(1, this.charge / GORGE.HOP_FULL_S), hgt = GORGE.HOP_MIN + (GORGE.HOP_MAX - GORGE.HOP_MIN) * f;
        this.hopV = Math.sqrt(2 * GORGE.GRAV * hgt); this.charge = null; this.showMeter(null); this.stats.hops++;
      }
      const k = Math.min(1, dt * 8); p.vel.x -= p.vel.x * k; p.vel.z -= p.vel.z * k;
      return true;
    }
    // slope slide
    if (this.settings.moves.slide && keymap.held("slide", this.keys) && p.grounded && !p.input.scooter) {
      const y = p.pos.y, e = 0.6;
      const gx = (this.h.floorAt(p.pos.x + e, p.pos.z, y + 1) - this.h.floorAt(p.pos.x - e, p.pos.z, y + 1)) / (2 * e);
      const gz = (this.h.floorAt(p.pos.x, p.pos.z + e, y + 1) - this.h.floorAt(p.pos.x, p.pos.z - e, y + 1)) / (2 * e);
      const grade = Math.hypot(gx, gz), hs = Math.hypot(p.vel.x, p.vel.z);
      if (!this.sliding && (grade > 0.08 || hs > 3)) { this.sliding = true; this.stats.slides++; }
      if (this.sliding) {
        // gravity along the fall line, a little grass friction, the move keys lean the line
        const a = grade > 1e-3 ? (GORGE.GRAV * 0.85 * grade) / Math.sqrt(1 + grade * grade) : 0;
        if (grade > 1e-3) { p.vel.x += (-gx / grade) * a * dt; p.vel.z += (-gz / grade) * a * dt; }
        if (mag > 0.2) { const l = Math.hypot(dx, dz) || 1; p.vel.x += (dx / l) * 2.5 * dt; p.vel.z += (dz / l) * 2.5 * dt; }
        const s = Math.hypot(p.vel.x, p.vel.z), fr = Math.max(0, s - 1.4 * dt) / Math.max(1e-4, s), cap = Math.min(1, GORGE.SLIDE_MAX / Math.max(1e-4, s * fr));
        p.vel.x *= fr * cap; p.vel.z *= fr * cap;
        if (Math.hypot(p.vel.x, p.vel.z) < 1.2 && grade < 0.05) this.sliding = false;
        return this.sliding;
      }
    } else { if (this.sliding && FEEL.slope) p.carryT = 0.6; this.sliding = false; } // A5: the slide's speed carries into a run
    return false;
  }

  jump(p: Player): boolean {
    if (!this.active) { this.hopV = 0; return false; }
    if (this.hopV > 0) { p.vel.y = this.hopV; p.grounded = false; this.hopV = 0; this.doubleUsed = false; return true; }
    if (p.input.jumpPressed && !p.grounded && !this.gliding && !this.doubleUsed && this.settings.moves.double) {
      p.vel.y = Math.max(p.vel.y, GORGE.DOUBLE_V); this.doubleUsed = true; this.stats.doubles++; return true;
    }
    if (p.input.jumpPressed && this.gliding) return true; // Space under the wing does nothing
    return false;
  }

  fall(p: Player) {
    if (!this.gliding) return;
    const fl = this.h.floorAt(p.pos.x, p.pos.z, p.pos.y), clear = p.pos.y - fl;
    // ridge lift: flying out over ground that falls away ahead (Libe Slope, a gorge rim) — the air rising up the slope
    // holds you up, so a glide follows a hillside down instead of meeting it
    const hs = Math.hypot(p.vel.x, p.vel.z) || 1, ax = p.pos.x + (p.vel.x / hs) * 10, az = p.pos.z + (p.vel.z / hs) * 10;
    const grade = (fl - this.h.floorAt(ax, az, p.pos.y)) / 10;
    const sink = clear >= GORGE.LIFT_CLEAR ? GORGE.LIFT_SINK : grade > 0.06 ? GORGE.RIDGE_SINK : GORGE.GLIDE_SINK;
    if (p.vel.y < -sink) p.vel.y = -sink;
    // over a gorge the updraft holds the wing at the rim it left: it never comes down into the gorge or the water
    if (Number.isFinite(this.rimY) && this.overGorge(p)) {
      const hold = this.rimY + 0.4;
      if (p.pos.y < hold + 1) p.vel.y = Math.max(p.vel.y, Math.min(2, (hold - p.pos.y) * 2));
    }
  }

  pose(p: Player) {
    const av = p.avatar;
    av.funPose = this.mantle ? "mantle" : this.gliding ? "glide" : this.charge !== null ? "charge" : this.sliding ? "slide" : null;
    if (this.gliding || this.mantle) av.anim = 3; // airborne clip until the v3 pose code fills funPose
    if (this.wing) {
      if (this.wing.parent !== av.root) av.root.add(this.wing);
      this.wing.scale.x = Math.min(1, this.wing.scale.x + 0.12);
    }
  }

  /** A simple wing (Cornell red canopy) above the avatar while gliding; the v3 rig can replace it via funPose. */
  private showWing(on: boolean, p?: Player) {
    if (on && !this.wing) {
      const g = new THREE.BoxGeometry(2.6, 0.05, 0.85); g.translate(0, 2.25, 0.05);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: "#b31b1b", roughness: 0.6, side: THREE.DoubleSide }));
      m.name = "gorge-wing"; m.castShadow = true; m.scale.x = 0.2; this.wing = m;
      p?.avatar.root.add(m);
    } else if (!on && this.wing) {
      this.wing.removeFromParent(); this.wing.geometry.dispose(); (this.wing.material as THREE.Material).dispose(); this.wing = null;
    }
  }
  private showMeter(v: number | null) {
    if (v === null) { if (this.meter) this.meter.hidden = true; return; }
    if (!this.meter) { const d = document.createElement("div"); d.className = "gt-hop"; d.innerHTML = "<i></i>"; document.body.appendChild(d); this.meter = d; }
    this.meter.hidden = false; (this.meter.firstChild as HTMLElement).style.transform = `scaleX(${v.toFixed(3)})`;
  }

  /** Phone → Settings: the Gorge mode section. `note`: why it can't be used here (Story Mode), "" = it can. */
  renderSettings(el: HTMLElement, note: () => string) {
    const box = document.createElement("div"); box.className = "gt-gorge";
    const paint = () => {
      const n = note(), S = this.settings;
      box.innerHTML = `
        <div class="ph-stat"><span>Gorge mode <small class="ph-s">(traversal toys, open play only)</small></span><span class="ph-seg"><button data-g="1" class="${S.on ? "on" : ""}"${n && !S.on ? " disabled" : ""}>On</button><button data-g="0" class="${!S.on ? "on" : ""}">Off</button></span></div>
        ${n ? `<p class="ph-s">${n}</p>` : ""}
        ${S.on ? MOVES.map((m) => `<div class="ph-stat sub"><span>${m.label}<kbd>${moveKey(m.id)}</kbd></span><span class="ph-seg"><button data-mv="${m.id}" data-v="1" class="${S.moves[m.id] ? "on" : ""}">On</button><button data-mv="${m.id}" data-v="0" class="${!S.moves[m.id] ? "on" : ""}">Off</button></span></div>`).join("") : ""}
        ${S.on ? `<p class="ph-s">${MOVES.map((m) => `${m.label}: ${m.hint}`).join(" ")} Off in Story Mode, challenges and indoors; leaderboards record it.</p>` : ""}`;
      box.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) => (b.onclick = () => { this.setOn(b.dataset.g === "1"); paint(); }));
      box.querySelectorAll<HTMLButtonElement>("[data-mv]").forEach((b) => (b.onclick = () => { this.setMove(b.dataset.mv as MoveId, b.dataset.v === "1"); paint(); }));
    };
    paint(); el.appendChild(box);
  }
}

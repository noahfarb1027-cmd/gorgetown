/**
 * Big Red Bikes (docs/REFERENCE_SSIM.md "(b) Bike riding", spec "Big Red Bikes") — the bike system:
 *
 *   your bike     B calls it: after a short beat it rolls in riderless along a clear line (never through a building)
 *                 and stops beside you on its kickstand; it stays parked where you leave it (remembered across
 *                 visits). Phone → Settings picks its colour. Shift+B is the kick scooter (kept for activities).
 *   bike share    docks on real bike racks (docks.ts): E takes a bike out of the slot; ride up to any dock with a
 *                 free slot and E docks it.
 *   riding        E gets on / off (mount and dismount are animated; at speed E brakes first). W pedals, S brakes
 *                 (then walks it back), A / D steer, Shift stands on the pedals, Space hops, H rings the bell.
 *                 physics.ts is the ride model; collisions bump or stop you (no clipping); stairs can't be ridden
 *                 (you stop at the top with a prompt to get off); doors: you get off and park by the door (no bikes
 *                 indoors). Teleports (map travel, story travel, buses) park your bike where it was.
 *   rider         rider.ts poses the Avatar v3 on the bike (IK feet on pedals, hands on grips).
 *   camera        while riding the follow camera sits a little higher and further back and looks further ahead as
 *                 the speed builds (Player.setRig: pivotY / lookY / distK / ahead), and turns in behind the bike.
 *   network       no server change: MoveMsg.s carries the bike state in its low nibble (7 ride, 8 mounting,
 *                 9 dismounting) and flags (0x10 standing, 0x20 / 0x80 colour, 0x40 bell); MoveMsg.v carries the lean
 *                 (degrees × 4); `a` = 4 so older clients show their scooter. Remote riders pedal from their measured
 *                 speed, lean from v, and you hear their bell within 30 m.
 */
import * as THREE from "three";
import { Avatar } from "../avatar";
import { DEFAULT_RIG, Player, type Input } from "../player";
import type { World } from "../world/world";
import type { Net } from "../net";
import { BIKE, newRide, rideStep, type RideState } from "./physics";
import { BikeRig, GEO, PAINTS, SHARE_PAINT } from "./mesh";
import { poseRider, newRiderState, fitSaddle, heightK, riderDbg, type RiderState } from "./rider";
import { Docks, bikeFits, type Dock, type DockWorld } from "./docks";
import * as sfx from "./sfx";
import "./bike.css";
import { keymap } from "../input/keymap";
import { FEEL } from "../feel";

/** Wire codes (MoveMsg.s low nibble) and flags. */
export const BIKE_NET = { ride: 7, mount: 8, dismount: 9, STAND: 0x10, SHARE: 0x20, BELL: 0x40, ALT: 0x80 } as const;
const isBikeState = (s: number) => { const n = s & 0x0f; return n === 7 || n === 8 || n === 9; };
/** Paint index ↔ the two colour bits. */
const paintBits = (p: number) => (p === SHARE_PAINT ? BIKE_NET.SHARE : p === 1 ? BIKE_NET.ALT : p === 2 ? BIKE_NET.SHARE | BIKE_NET.ALT : 0);
const bitsPaint = (s: number) => { const a = (s & BIKE_NET.SHARE) !== 0, b = (s & BIKE_NET.ALT) !== 0; return a && b ? 2 : a ? SHARE_PAINT : b ? 1 : 0; };

export interface BikeHost {
  scene: THREE.Scene; world: World; player: Player; input: Input; net: Net;
  toast(text: string, ms?: number, level?: "low" | "normal" | "critical"): void;
  /** Indoors / a door or activity transition running. */
  inside(): boolean; busy(): boolean;
  /** Why bikes are locked right now (Story Mode's orientation), or null. */
  locked(): string | null;
}

type Mode = "none" | "approach" | "mount" | "ride" | "dismount";
interface Parked { rig: BikeRig; x: number; y: number; z: number; ry: number; share: boolean; home: Dock | null }
interface Roll { bike: Parked; pts: THREE.Vector3[]; ry1: number; t: number; dur: number; delay: number; wheel: number; pop: boolean; kick: number; done?: () => void }
interface RemoteRide { rig: BikeRig; R: RiderState; paint: number; wheel: number; gear: number; mountT: number; lastBell: boolean; px: number; pz: number; py: number; v: number; ry: number; yawRate: number; init: boolean }

const KEY = "gt_bike";
const STEP = 1 / 90;
const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _a = new THREE.Vector3();
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = THREE.MathUtils.clamp;

export class Bikes {
  readonly docks: Docks;
  /** Your own bike (always exists once placed). */
  own: Parked | null = null;
  /** A bike-share bike you have out of a dock (parked or ridden). */
  share: Parked | null = null;
  /** The bike being ridden / mounted. */
  cur: Parked | null = null;
  mode: Mode = "none";
  ride: RideState = newRide();
  rider: RiderState = newRiderState();
  paint = 0;
  /** QA / UI readouts. */
  readonly stats = { bumps: 0, stairs: 0, doorStops: 0, hops: 0, bells: 0, shifts: 0, calls: 0, docked: 0, undocked: 0, maxLean: 0, lastBump: 0 };
  private rolls: Roll[] = [];
  private wantOff = false; private offThen: (() => void) | null = null;
  private approachT = 0;
  private lastEnd = new THREE.Vector3(NaN, 0, 0);
  private bellT = 0; private stairT = 0; private blocked = "";
  private chip: HTMLDivElement | null = null; private btn: HTMLButtonElement | null = null; private bellBtn: HTMLButtonElement | null = null;
  private remotes = new WeakMap<Avatar, RemoteRide>();
  private saddleFor = new WeakMap<object, number>();
  private camYawFollow = true;
  private stillT = 0;

  constructor(private h: BikeHost) {
    const W = h.world;
    const dw: DockWorld = {
      floorAt: (x, z, y) => W.floorAt(x, z, y), collideAt: (p, r) => W.collideAt(p, r), stepAt: (x, z, y) => W.stepAt(x, z, y),
      building: (fac) => { const b = W.buildings.byFac.get(fac)?.[0]; return b ? { cx: b.cx, cz: b.cz } : null; },
      addSolid: (x, z, hx, hz, rot) => W.obstacles.addBox(x, z, hx, hz, rot, "bike-dock"),
    };
    this.docks = new Docks(dw);
    h.scene.add(this.docks.group);
    this.docks.load().catch((e) => console.warn("bike docks", e));
    try { const p = Number(JSON.parse(localStorage.getItem(KEY) ?? "{}").p); if (p >= 0 && p < SHARE_PAINT) this.paint = p; } catch { /* private mode */ }
    // hooks: Player movement, Avatar posing (local + remote riders), the B key
    h.player.vehicle = { tick: (p, dt) => this.tick(p, dt), riding: () => this.mode !== "none" && this.mode !== "approach" };
    Avatar.vehicle = { tick: (a, dt) => this.poseAvatar(a, dt) };
    h.input.onRideKey = (shift) => { if (shift) return false; this.call(); return true; };
    addEventListener("keydown", (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (keymap.matches("bell", e) && this.riding) this.ringBell(); // keymap.ts (default H)
      // DECLUTTER: the "Get off" prompt only shows once you slow down; E still brakes and gets you off at speed
      // (no prompt up yet: by a dock with a share bike, E docks it rather than getting you off — the dock prompt wins)
      else if (keymap.matches("interact", e) && this.mode === "ride" && !h.busy() && !document.querySelector(".gt-prompt:not([hidden])")) { const d = this.dockHere(); if (d) this.dockIt(d); else this.getOff(); }
    });
    this.mountUi();
    this.placeOwnAtStart();
  }

  get riding() { return this.mode === "ride" || this.mode === "mount" || this.mode === "dismount"; }

  // ─────────────────────────── own bike: placing, saving, calling ───────────────────────────
  private dw(): DockWorld { const W = this.h.world; return { floorAt: (x, z, y) => W.floorAt(x, z, y), collideAt: (p, r) => W.collideAt(p, r), stepAt: (x, z, y) => W.stepAt(x, z, y), building: () => null, addSolid: () => {} }; }

  private placeOwnAtStart() {
    let saved: { x?: number; z?: number; ry?: number } = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { /* ignore */ }
    const P = this.h.player.pos;
    if (Number.isFinite(saved.x) && Number.isFinite(saved.z)) {
      const y = bikeFits(this.dw(), saved.x!, saved.z!, saved.ry ?? 0, this.h.world.floorAt(saved.x!, saved.z!, 999));
      if (y !== null) { this.own = this.park(new BikeRig(this.paint), saved.x!, y, saved.z!, saved.ry ?? 0, false, null); return; }
    }
    // first visit: parked beside you where you start
    const spot = this.spotNear(P.x, P.z, this.h.player.ry);
    if (spot) { this.own = this.park(new BikeRig(this.paint), spot.x, spot.y, spot.z, spot.ry, false, null); this.save(); }
  }
  private save() {
    const o = this.own; if (!o) return;
    try { localStorage.setItem(KEY, JSON.stringify({ x: +o.x.toFixed(2), z: +o.z.toFixed(2), ry: +o.ry.toFixed(3), p: this.paint })); } catch { /* private mode */ }
  }
  /** Phone → Settings colour. */
  setPaint(p: number) {
    if (p < 0 || p >= SHARE_PAINT || p === this.paint) return;
    this.paint = p;
    const o = this.own;
    if (o) {
      const nr = new BikeRig(p);
      const parent = o.rig.group.parent;
      nr.group.position.copy(o.rig.group.position); nr.group.rotation.copy(o.rig.group.rotation); nr.setSaddle(o.rig.saddleS);
      o.rig.dispose(); o.rig = nr; parent?.add(nr.group);
    }
    this.save();
  }

  /** A clear, level spot for a bike near (x, z) beside a person facing ry (right side first), with a clear line to it. */
  private spotNear(x: number, z: number, ry: number): { x: number; y: number; z: number; ry: number } | null {
    const B = this.h.world.buildings, y0 = this.h.world.floorAt(x, z, this.h.player.pos.y + 1);
    const fx = -Math.sin(ry), fz = -Math.cos(ry), rx = Math.cos(ry), rz = -Math.sin(ry);
    for (const [s, f] of [[1.25, 0.3], [-1.25, 0.3], [1.4, 1.4], [-1.4, 1.4], [0, 2.2], [2.0, -0.8], [-2.0, -0.8], [0, -2.2]]) {
      const px = x + rx * s + fx * f, pz = z + rz * s + fz * f;
      if (B.segmentHit(x, z, px, pz, y0 + 0.3) < 1) continue;
      const y = bikeFits(this.dw(), px, pz, ry, y0);
      if (y !== null && Math.abs(y - y0) < 0.8) return { x: px, y, z: pz, ry };
    }
    return null;
  }
  /** Line from a to b clear for a rolling bike (buildings, solids, steps, no big drops). */
  private lineClear(ax: number, az: number, bx: number, bz: number, y: number): boolean {
    const W = this.h.world;
    if (W.buildings.segmentHit(ax, az, bx, bz, y + 0.3) < 1) return false;
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.4));
    let py = W.floorAt(ax, az, y + 0.6);
    for (let i = 1; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n, fy = W.floorAt(x, z, py + 0.6);
      if (Math.abs(fy - py) > 0.25 || W.stepAt(x, z, fy)) return false;
      _a.set(x, fy, z); W.collideAt(_a, 0.3); if (Math.hypot(_a.x - x, _a.z - z) > 0.03) return false;
      py = fy;
    }
    return true;
  }

  /** B: call your bike to you (it rolls in from nearby). */
  call() {
    const H = this.h, P = H.player.pos;
    if (this.riding || this.mode === "approach") return;
    if (H.busy()) return;
    const lock = H.locked(); if (lock) { H.toast(lock, 4000, "critical"); return; }
    if (H.inside() || H.player.indoor) { H.toast("Bikes wait outside — call it once you're out the door.", 3200); return; }
    if (this.rolls.some((r) => r.bike === this.own)) return;
    H.input.rideUsed = true;
    const o = this.own;
    if (o && Math.hypot(o.x - P.x, o.z - P.z) < 3) { H.toast(`Your bike's right here — press ${keymap.short("interact")} to ride.`, 2600, "low"); return; }
    const spot = this.spotNear(P.x, P.z, H.player.ry);
    if (!spot) { H.toast("No room for your bike here — try a more open spot.", 3200); return; }
    this.stats.calls++;
    // where it rolls in from: where it is (if close with a clear line), else a clear start 7–15 m away, in view
    let from: THREE.Vector3 | null = null;
    if (o && Math.hypot(o.x - spot.x, o.z - spot.z) < 40 && this.lineClear(o.x, o.z, spot.x, spot.z, spot.y)) from = new THREE.Vector3(o.x, o.y, o.z);
    if (!from) {
      const cy = H.input.yaw, best: { p: THREE.Vector3; s: number }[] = [];
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2, dx = -Math.sin(a), dz = -Math.cos(a);
        const view = Math.cos(wrap(a - cy)); // ahead of the camera scores higher
        for (const d of [14, 10, 7]) {
          const x = spot.x + dx * d, z = spot.z + dz * d, y = H.world.floorAt(x, z, spot.y + 1);
          if (Math.abs(y - spot.y) > 2.5 || !this.lineClear(x, z, spot.x, spot.z, spot.y)) continue;
          best.push({ p: new THREE.Vector3(x, y, z), s: view + d * 0.02 }); break;
        }
      }
      best.sort((a, b) => b.s - a.s);
      from = best[0]?.p ?? null;
    }
    const bike = o ?? this.park(new BikeRig(this.paint), spot.x, spot.y, spot.z, spot.ry, false, null);
    this.own = bike;
    if (bike.rig.group.parent !== H.scene) H.scene.add(bike.rig.group);
    const pts = from ? [from, new THREE.Vector3(spot.x, spot.y, spot.z)] : [new THREE.Vector3(spot.x, spot.y, spot.z)];
    const dist = from ? from.distanceTo(pts[1]) : 0;
    this.rolls.push({ bike, pts, ry1: spot.ry, t: 0, dur: from ? Math.max(1.2, dist / 4.2) : 0.5, delay: 0.55, wheel: 0, pop: !from, kick: 1, done: () => { this.save(); sfx.clack(); } });
    if (from) { bike.rig.group.visible = true; this.place(bike, from.x, from.y, from.z, Math.atan2(-(spot.x - from.x), -(spot.z - from.z)), 0); }
    else bike.rig.group.visible = false;
    H.toast(from ? "Your bike's on its way." : "Here's your bike.", 2000, "low");
  }

  // ─────────────────────────── parked bikes ───────────────────────────
  private park(rig: BikeRig, x: number, y: number, z: number, ry: number, share: boolean, home: Dock | null): Parked {
    const b: Parked = { rig, x, y, z, ry, share, home };
    this.h.scene.add(rig.group);
    this.place(b, x, y, z, ry, 1);
    return b;
  }
  /** Put a parked bike at (x, y, z) facing ry; kick 1 = on its kickstand (leaning a little left), 0 upright. */
  private place(b: Parked, x: number, y: number, z: number, ry: number, kick: number) {
    b.x = x; b.y = y; b.z = z; b.ry = ry;
    const g = b.rig.group, W = this.h.world, fx = -Math.sin(ry), fz = -Math.cos(ry);
    const yF = W.floorAt(x + fx * 0.53, z + fz * 0.53, y + 0.6), yR = W.floorAt(x - fx * 0.53, z - fz * 0.53, y + 0.6);
    g.rotation.order = "YXZ";
    g.position.set(x, (yF + yR) / 2, z); g.rotation.set(Math.atan2(yF - yR, BIKE.WHEELBASE), ry, 0.1 * kick);
    b.rig.pose(0, Math.PI, 0, kick);
  }

  private nearBike(r: number): Parked | null {
    const P = this.h.player.pos; let best: Parked | null = null, bd = r;
    for (const b of [this.own, this.share]) if (b && !this.rolls.some((q) => q.bike === b) && b.rig.group.parent === this.h.scene) { const d = Math.hypot(b.x - P.x, b.z - P.z); if (d < bd && Math.abs(b.y - P.y) < 1.5) { bd = d; best = b; } }
    return best;
  }

  // ─────────────────────────── prompts (main.ts updateContext) ───────────────────────────
  /** The E prompt for bikes right now; `hi` = wins over activity markers and doors. */
  prompt(): { text: string; act?: () => void; hi: boolean } | null {
    const H = this.h, P = H.player.pos;
    if (H.inside() || H.busy()) return null;
    if (this.mode === "ride") {
      const d = this.dockHere();
      if (d) return { text: `Dock the bike at ${d.name}`, act: () => this.dockIt(d), hi: true };
      if (this.blocked) return { text: `${this.blocked} — get off`, act: () => this.getOff(), hi: true };
      // DECLUTTER: not on screen for the whole ride — "Get off" appears once you slow down ("" = no prompt at all)
      return Math.abs(this.ride.v) > 1.2 ? { text: "", act: () => this.getOff(), hi: true } : { text: "Get off", act: () => this.getOff(), hi: true };
    }
    if (this.mode !== "none") return null;
    const b = this.nearBike(2.3);
    // not hi: a door you stand at and face wins (you often park right by one: a door stop leaves the bike there)
    if (b) return { text: b.share ? "Ride the Big Red Bike" : "Ride your bike", act: () => this.getOn(b), hi: false };
    const d = this.docks.nearest(P.x, P.z, 3.6);
    if (d) {
      const n = this.docks.count(d);
      if (!n) return { text: `${d.name} dock is empty`, hi: false };
      // bikes come out backwards: take one from behind the row
      if ((P.x - d.x) * -Math.sin(d.ry) + (P.z - d.z) * -Math.cos(d.ry) > 0.3) return { text: "Big Red Bikes — take one from behind the row", hi: false };
      return { text: `Take a Big Red Bike (${n} here)`, act: () => this.undock(d), hi: false };
    }
    return null;
  }

  // ─────────────────────────── share docks ───────────────────────────
  /** Riding a share bike by a dock with a free slot: that dock (the E prompt and E itself dock it, not "Get off"). */
  private dockHere(): Dock | null {
    if (this.mode !== "ride" || !this.share || this.cur !== this.share) return null;
    const P = this.h.player.pos, d = this.docks.nearest(P.x, P.z, 4.5);
    return d && d.full.includes(false) ? d : null;
  }
  undock(d: Dock) {
    const H = this.h;
    if (this.mode !== "none" || H.busy()) return;
    const lock = H.locked(); if (lock) { H.toast(lock, 4000, "critical"); return; }
    // one share bike at a time: the one you had out goes back to its home dock
    if (this.share) { const s = this.share; if (s.home) this.docks.put(s.home); s.rig.dispose(); this.share = null; }
    const slot = this.docks.take(d); if (!slot) return;
    this.stats.undocked++;
    H.input.rideUsed = true;
    const rig = new BikeRig(SHARE_PAINT);
    const b = this.park(rig, slot.x, slot.y, slot.z, d.ry, true, d);
    this.share = b;
    sfx.clack();
    // it rolls back out of the slot, then you get on
    const bx = -Math.sin(d.ry), bz = -Math.cos(d.ry), to = new THREE.Vector3(slot.x - bx * 1.5, slot.y, slot.z - bz * 1.5);
    to.y = H.world.floorAt(to.x, to.z, slot.y + 0.6);
    this.place(b, slot.x, slot.y, slot.z, d.ry, 0);
    this.rolls.push({ bike: b, pts: [new THREE.Vector3(slot.x, slot.y, slot.z), to], ry1: d.ry, t: 0, dur: 0.7, delay: 0, wheel: 0, pop: false, kick: 0, done: () => this.getOn(b) });
    H.toast(`Big Red Bike from ${d.name} — dock it at any station.`, 3000, "low");
  }
  /** Riding a share bike up to a dock: get off and it locks into a free slot. */
  dockIt(d: Dock) {
    const s = this.share; if (!s || this.cur !== s) return;
    this.getOff(() => {
      const i = d.full.indexOf(false); if (i < 0) return;
      const slot = d.slots[i];
      this.rolls.push({ bike: s, pts: [new THREE.Vector3(s.x, s.y, s.z), new THREE.Vector3(slot.x, slot.y, slot.z)], ry1: d.ry, t: 0, dur: 0.8, delay: 0.1, wheel: 0, pop: false, kick: 0, done: () => {
        this.docks.put(d); s.rig.dispose(); if (this.share === s) this.share = null; this.stats.docked++; sfx.clack();
        this.h.toast(`Docked at ${d.name}.`, 2200, "low");
      } });
    });
  }

  // ─────────────────────────── mount / dismount ───────────────────────────
  getOn(b: Parked) {
    const H = this.h, p = H.player;
    if (this.mode !== "none" || H.inside() || p.indoor || p.frozen) return;
    if (p.sit) p.standUp();
    H.input.setScooter(false);
    this.cur = b; this.mode = "approach"; this.approachT = 0;
  }
  /** E while riding: brake to a crawl, then the dismount; `then` runs once you're standing. */
  getOff(then?: () => void) {
    if (this.mode !== "ride") return;
    this.wantOff = true; this.offThen = then ?? null;
  }
  /** Off at once (teleports, going indoors, an activity): no animation; the bike stays where it was. */
  private dropNow() {
    const b = this.cur, H = this.h, av = H.player.avatar;
    if (b && this.riding) {
      H.scene.add(b.rig.group);
      const P = this.lastEnd.x === this.lastEnd.x ? this.lastEnd : H.player.pos;
      this.place(b, P.x, H.world.floorAt(P.x, P.z, P.y + 0.5), P.z, this.ride.yaw, 1);
      if (b === this.own) this.save();
    }
    this.endRide(av);
  }
  private endRide(av: Avatar) {
    this.mode = "none"; this.cur = null; this.wantOff = false;
    av.root.rotation.x = 0; av.root.rotation.z = 0; av.netOverride = null;
    this.h.player.grounded = true;
    Player.setRig({ ...Player.rig, pivotY: DEFAULT_RIG.pivotY, lookY: DEFAULT_RIG.lookY, ahead: 0, distK: 1 });
    this.lastEnd.set(NaN, 0, 0);
    this.paintUi();
  }

  ringBell() {
    if (!this.riding) return;
    sfx.bell(); this.bellT = 0.7; this.stats.bells++;
  }

  // ─────────────────────────── per frame ───────────────────────────
  /** main.ts, every frame (also when not riding): rolling bikes, dock boards, HUD chip. */
  update(dt: number) {
    for (const r of [...this.rolls]) this.stepRoll(r, dt);
    this.docks.update(this.h.player.pos);
    this.paintUi();
  }

  private stepRoll(r: Roll, dt: number) {
    if (r.delay > 0) { r.delay -= dt; return; }
    r.t = Math.min(1, r.t + dt / r.dur);
    const b = r.bike, W = this.h.world;
    if (r.pop) {
      // nowhere to roll in from: it appears with a little bounce
      const s = 1 + Math.sin(Math.min(1, r.t) * Math.PI) * 0.12;
      b.rig.group.visible = true; this.place(b, r.pts[0].x, r.pts[0].y, r.pts[0].z, r.ry1, r.t > 0.7 ? r.kick : 0); b.rig.group.scale.setScalar(s * Math.min(1, r.t * 3));
    } else {
      const a = r.pts[0], c = r.pts[1], e = 1 - Math.pow(1 - r.t, 2.2); // eases to a stop
      const x = a.x + (c.x - a.x) * e, z = a.z + (c.z - a.z) * e, y = W.floorAt(x, z, Math.max(a.y, c.y) + 0.6);
      const dist = Math.hypot(c.x - a.x, c.z - a.z), heading = dist > 0.05 ? Math.atan2(-(c.x - a.x), -(c.z - a.z)) : r.ry1;
      // a share bike leaving its slot rolls backwards (keeps facing the dock); otherwise it faces its way, then turns
      const back = Math.abs(wrap(heading - r.ry1)) > Math.PI / 2 && dist < 3;
      const face = back ? r.ry1 : r.t < 0.8 ? heading : heading + wrap(r.ry1 - heading) * ((r.t - 0.8) / 0.2);
      this.place(b, x, y, z, face, r.t >= 0.97 ? r.kick : 0);
      const v = dist * 2.2 * Math.pow(1 - r.t, 1.2) / r.dur;
      r.wheel += ((back ? -v : v) / BIKE.WHEEL_R) * dt;
      b.rig.pose(r.wheel, Math.PI, 0, r.t >= 0.97 ? r.kick : 0);
      b.rig.group.rotation.z += Math.sin(r.t * 18) * 0.015 * (1 - r.t); // a riderless wobble
    }
    if (r.t >= 1) {
      b.rig.group.scale.setScalar(1);
      const e = r.pts[r.pts.length - 1]; this.place(b, e.x, e.y, e.z, r.ry1, r.kick);
      this.rolls.splice(this.rolls.indexOf(r), 1);
      r.done?.();
    }
  }

  /** Player.vehicle.tick: owns the player's movement while mounting / riding / dismounting. */
  private tick(p: Player, dt: number): boolean {
    const H = this.h;
    if (this.mode === "none") return false;
    if (this.mode === "approach") return this.approach(p, dt);
    // pulled away (map travel, story travel, a bus, server correction) or taken indoors: off at once
    if (this.lastEnd.x === this.lastEnd.x && Math.hypot(p.pos.x - this.lastEnd.x, p.pos.z - this.lastEnd.z) > 6) { const b = this.cur; this.dropNow(); if (b) this.parkAway(b); return false; }
    if (p.indoor || H.inside() || p.auto) { this.dropNow(); return false; }
    if (H.input.scooter) { this.dropNow(); return false; }
    const av = p.avatar, R = this.rider, S = this.ride, b = this.cur!;
    R.t += dt;
    // a shove from the crowd (extras.ts pushes the player out of students, cars and other players): lose speed
    if (this.lastEnd.x === this.lastEnd.x) {
      const sx = p.pos.x - this.lastEnd.x, sz = p.pos.z - this.lastEnd.z, sh = Math.hypot(sx, sz);
      if (sh > 0.01) { const into = -(sx * -Math.sin(S.yaw) + sz * -Math.cos(S.yaw)) / sh; if (into > 0.3 && S.v > 1) { S.v *= 0.55; if (S.v > 3) { sfx.thud(0.5); this.stats.bumps++; } } }
    }
    let speedNow = 0;
    if (this.mode === "mount") {
      R.mount = Math.min(1, R.mount + dt / 0.95);
      if (R.mount >= 1) { this.mode = "ride"; R.footDown = 1; }
      this.holdStill(p);
    } else if (this.mode === "dismount") {
      R.mount = Math.max(0, R.mount - dt / 0.85);
      R.footDown = Math.max(0, R.footDown - dt * 3);
      this.holdStill(p);
      if (R.mount <= 0) { this.finishDismount(p); return false; }
    } else {
      speedNow = this.physics(p, dt);
    }
    // ── avatar + bike pose ──
    const fx = -Math.sin(S.yaw), fz = -Math.cos(S.yaw), W = H.world;
    const yF = W.floorAt(p.pos.x + fx * 0.53, p.pos.z + fz * 0.53, p.pos.y + 0.5), yR = W.floorAt(p.pos.x - fx * 0.53, p.pos.z - fz * 0.53, p.pos.y + 0.5);
    const pitch = S.h > 0 ? av.root.rotation.x * 0.9 : Math.atan2(clamp(yF - yR, -0.5, 0.5), BIKE.WHEELBASE);
    p.ry = S.yaw;
    const footLean = R.footDown * 0.09 * R.mount; // stopped with a foot down: the bike tips toward it
    av.root.rotation.order = "YXZ";
    av.root.position.copy(p.pos);
    av.root.rotation.set(pitch, S.yaw, (S.lean + S.counter) * (this.mode === "ride" ? 1 : 0) + footLean);
    if (b.rig.group.parent !== av.root) { av.root.add(b.rig.group); b.rig.group.position.set(0, 0, 0); b.rig.group.rotation.set(0, 0, 0); b.rig.group.scale.setScalar(1); }
    b.rig.pose(S.wheel, S.crank, S.steer, this.mode === "ride" ? 0 : 1 - R.mount);
    R.crank = S.crank; R.steer = S.steer;
    R.stand += ((this.standing ? 1 : 0) - R.stand) * Math.min(1, dt * 6);
    const stopped = this.mode === "ride" && Math.abs(S.v) < 0.25 && !S.pedalling && S.h <= 0;
    this.stillT = stopped ? this.stillT + dt : 0;
    R.footDown += ((this.mode === "ride" && this.stillT > 0.25 ? 1 : 0) - R.footDown) * Math.min(1, dt * 5);
    R.look += (clamp(wrap(H.input.yaw - S.yaw), -1.2, 1.2) * (Math.abs(wrap(H.input.yaw - S.yaw)) > 2.2 ? 0 : 1) - R.look) * Math.min(1, dt * 3);
    av.ground = (x, z, y) => W.floorAt(x, z, y);
    av.lookYaw = null; av.anim = 4;
    const leanDeg = ((S.lean + S.counter) * 180) / Math.PI;
    this.stats.maxLean = Math.max(this.stats.maxLean, Math.abs(leanDeg));
    av.netOverride = {
      s: (this.mode === "ride" ? BIKE_NET.ride : this.mode === "mount" ? BIKE_NET.mount : BIKE_NET.dismount) | (this.standing ? BIKE_NET.STAND : 0) | paintBits(b.rig.paint) | (this.bellT > 0 ? BIKE_NET.BELL : 0),
      a: 4, v: clamp(Math.round(leanDeg * 4), -127, 127),
    };
    this.bellT = Math.max(0, this.bellT - dt);
    av.tick(dt, Math.abs(speedNow));
    sfx.freewheel(dt, Math.abs(S.v) / BIKE.WHEEL_R, !S.pedalling && this.mode === "ride");
    // ── camera: higher, further back and looking further ahead with speed; swings in behind the bike ──
    const k = clamp(Math.abs(S.v) / 11, 0, 1);
    Player.setRig({ ...Player.rig, pivotY: DEFAULT_RIG.pivotY + 0.1, lookY: DEFAULT_RIG.lookY - 0.05, ahead: 1 + 6 * k, distK: 1.08 + 0.22 * k });
    if (this.camYawFollow && Math.abs(S.v) > 0.8 && this.mode === "ride") {
      const d = wrap(S.yaw - H.input.yaw);
      H.input.yaw += d * Math.min(1, dt * 1.6 * clamp(Math.abs(S.v) / 5, 0.3, 1.2));
    }
    this.lastEnd.copy(p.pos);
    this.speedNow = speedNow;
    return true;
  }
  /** Current ground speed (m/s, signed) for the HUD / QA. */
  speedNow = 0;
  private get standing() { return this.mode === "ride" && this.wantStand; }
  private wantStand = false;
  /** A1: a buffered hop press and the coyote time after rolling off a ledge (s). */
  private hopBuf = 0; private hopCoy = 0;

  private holdStill(p: Player) {
    p.vel.set(0, 0, 0); p.speed = 0; p.grounded = false;
    this.ride.v = 0;
    const b = this.cur!;
    if (this.mode === "mount" && b.rig.group.parent !== p.avatar.root) { p.pos.set(b.x, b.y, b.z); this.ride.yaw = b.ry; }
  }

  /** Walk to the bike's left side, then start the mount. Returns false: the normal walk runs this frame. */
  private approach(p: Player, dt: number): boolean {
    const b = this.cur!;
    this.approachT += dt;
    const lx = b.x + Math.cos(b.ry) * -0.45, lz = b.z - Math.sin(b.ry) * -0.45; // the bike's left (right = (cos ry, −sin ry))
    const dx = lx - p.pos.x, dz = lz - p.pos.z, d = Math.hypot(dx, dz);
    // moved away meanwhile (a teleport, a door): forget it
    if (d > 4 || p.indoor || this.h.inside()) { this.mode = "none"; this.cur = null; p.auto = null; p.faceLock = null; return false; }
    if (d < 0.12 || this.approachT > 1.1 || p.frozen) {
      p.auto = null; p.vel.set(0, 0, 0);
      this.startMount(p, b);
      return this.tick(p, dt);
    }
    p.auto = _v.set(dx, 0, dz).multiplyScalar(Math.min(2.2, d / 0.2) / d).clone();
    p.faceLock = b.ry;
    return false;
  }
  private startMount(p: Player, b: Parked) {
    p.faceLock = null; p.auto = null;
    this.mode = "mount";
    const S = this.ride = newRide(b.ry);
    S.crank = Math.PI; S.gear = 0;
    this.rider = newRiderState(); this.rider.mount = 0;
    // saddle to the rider's leg length (once per look)
    let s = this.saddleFor.get(p.avatar.look);
    if (s === undefined) { s = fitSaddle(heightK(p.avatar)); this.saddleFor.set(p.avatar.look, s); }
    b.rig.setSaddle(s);
    p.pos.set(b.x, b.y, b.z); p.ry = b.ry; p.vel.set(0, 0, 0);
    p.avatar.root.add(b.rig.group); b.rig.group.position.set(0, 0, 0); b.rig.group.rotation.set(0, 0, 0);
    this.lastEnd.copy(p.pos);
    this.wantOff = false; this.blocked = "";
    this.h.world.resetSweep?.();
    sfx.clack();
    this.paintUi();
  }
  private finishDismount(p: Player) {
    const b = this.cur!, av = p.avatar, H = this.h;
    // the bike stays on its kickstand where it stopped; you stand on its left
    H.scene.add(b.rig.group);
    this.place(b, p.pos.x, p.pos.y, p.pos.z, this.ride.yaw, 1);
    const lx = p.pos.x - Math.cos(this.ride.yaw) * 0.5, lz = p.pos.z + Math.sin(this.ride.yaw) * 0.5;
    _v.set(lx, p.pos.y, lz); H.world.collideAt(_v, 0.32);
    if (H.world.buildings.segmentHit(p.pos.x, p.pos.z, _v.x, _v.z, p.pos.y + 0.3) >= 1) p.pos.set(_v.x, H.world.floorAt(_v.x, _v.z, p.pos.y + 0.5), _v.z);
    H.world.resetSweep?.();
    p.vel.set(0, 0, 0); p.speed = 0;
    if (b === this.own) this.save();
    const then = this.offThen; this.offThen = null;
    this.endRide(av);
    then?.();
  }
  /** After a teleport while riding: your own bike waits where you left it; a share bike goes back to its dock. */
  private parkAway(b: Parked) {
    if (b.share) { if (b.home) this.docks.put(b.home); b.rig.dispose(); if (this.share === b) this.share = null; }
  }

  /** The ride: input → physics (substeps) → move with collisions, slopes, stairs, doors. Returns the speed. */
  private physics(p: Player, dt: number): number {
    const H = this.h, W = H.world, I = H.input, S = this.ride;
    const m = p.frozen ? { x: 0, y: 0, boost: false } : I.move();
    let pedal = Math.max(0, m.y), brake = Math.max(0, -m.y), steer = -m.x;
    if (this.wantOff) { pedal = 0; brake = 1; if (Math.abs(S.v) < 1.2) { this.wantOff = false; this.mode = "dismount"; S.v = 0; return 0; } }
    let hop = I.jumpPressed && !p.frozen; I.jumpPressed = false;
    if (FEEL.buffer) {
      // A1 (?nobuffer = off): a hop pressed just before the wheels touch down fires on landing; one pressed just after
      // rolling off a ledge still hops (coyote time, never after a hop)
      this.hopBuf = hop ? 0.12 : p.frozen ? 0 : Math.max(0, this.hopBuf - dt);
      this.hopCoy = S.h <= 0 ? 0.1 : S.vy > 0.5 ? 0 : Math.max(0, this.hopCoy - dt);
      hop = this.hopBuf > 0 && (S.h <= 0 || this.hopCoy > 0);
      if (hop) {
        this.hopBuf = 0;
        if (S.h > 0) { S.vy = this.wantStand ? BIKE.HOP_V_STAND : BIKE.HOP_V; this.hopCoy = 0; hop = false; this.stats.hops++; } // coyote hop: off the ledge's height
      }
    }
    if (hop && S.h <= 0) this.stats.hops++;
    // slope under the wheels (terrain, decks, paths): sin of the pitch along the heading
    const fx0 = -Math.sin(S.yaw), fz0 = -Math.cos(S.yaw);
    const yF = W.floorAt(p.pos.x + fx0 * 0.53, p.pos.z + fz0 * 0.53, p.pos.y + 0.5), yR = W.floorAt(p.pos.x - fx0 * 0.53, p.pos.z - fz0 * 0.53, p.pos.y + 0.5);
    const dy = clamp(yF - yR, -0.4, 0.4), slope = dy / Math.hypot(BIKE.WHEELBASE, dy);
    // stand on the pedals with Shift, or on a steep climb when pushing hard
    this.wantStand = (m.boost && pedal > 0.2) || (slope > 0.07 && pedal > 0.6 && S.v < 6.5);
    const n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n;
    const startX = p.pos.x, startZ = p.pos.z;
    this.blocked = "";
    for (let i = 0; i < n; i++) {
      rideStep(S, { pedal, brake, steer, stand: this.wantStand, hop: hop && i === 0 }, slope, h);
      if (S.shifted) { sfx.click(); this.stats.shifts++; }
      const fx = -Math.sin(S.yaw), fz = -Math.cos(S.yaw);
      // stairs / a kerb too tall to roll up, just ahead of the front wheel: stop at the edge
      if (S.v > 0.05) {
        const ax = p.pos.x + fx * (0.75 + S.v * h), az = p.pos.z + fz * (0.75 + S.v * h);
        const ay = W.floorAt(ax, az, p.pos.y + 0.6);
        const air = S.h > 0.12;
        const stairs = W.stepAt(ax, az, ay) && Math.abs(ay - p.pos.y) > 0.05;
        if (stairs || (!air && ay - p.pos.y > 0.2)) {
          if (S.v > 2.5 && !this.stairT) { sfx.thud(0.4); }
          S.v = 0; this.stairT = 0.6; this.blocked = stairs ? "Stairs ahead" : "Too high to ride up";
          if (stairs) this.stats.stairs++;
        }
      }
      // doors: bikes stay outside — get off and park by the door
      if (S.v > 0.3) {
        const d = W.buildings.doorNear(p.pos.x + fx * 1.2, p.pos.z + fz * 1.2, 2.2);
        if (d && d.b.rec.kind !== "bridge" && W.doorAtLevel(d, p.pos.y) && -(fx * d.nx + fz * d.nz) > 0.4) {
          S.v = 0; this.mode = "dismount"; this.stats.doorStops++;
          H.toast("Bikes stay outside — parked by the door.", 2600, "low");
          return 0;
        }
      }
      // move, then collide the frame (centre) and both wheels; a hard hit bounces you back
      const ox = p.pos.x, oz = p.pos.z;
      const tx = p.pos.x + fx * S.v * h, tz = p.pos.z + fz * S.v * h;
      p.pos.x = tx; p.pos.z = tz;
      W.collide(p.pos, 0.3);
      // the gorge rims (world/edges.ts): the same rule as on foot — the rim stops the bike like a wall
      if (W.edgeGuard(ox, oz, p.pos.y, p.pos)) {
        if (Math.abs(S.v) > 2.5 && performance.now() - this.stats.lastBump > 400) { sfx.thud(Math.abs(S.v) / 8); this.stats.bumps++; this.stats.lastBump = performance.now(); }
        S.v = Math.abs(S.v) > 2.5 ? -Math.sign(S.v) * Math.min(1.2, Math.abs(S.v) * 0.18) : 0; S.lean *= 0.5;
        this.blocked = "Gorge edge";
      }
      for (const k of [0.62, -0.62]) { // wheel probes: r 0.25 at ±0.62 m covers the tyres (±0.87 m)
        _f.set(p.pos.x + fx * k, p.pos.y, p.pos.z + fz * k); _r.copy(_f);
        W.collideAt(_f, 0.25);
        p.pos.x += _f.x - _r.x; p.pos.z += _f.z - _r.z;
      }
      const px = p.pos.x - tx, pz = p.pos.z - tz, push = Math.hypot(px, pz);
      if (push > 0.004) {
        const nx = px / push, nz = pz / push, into = -(fx * nx + fz * nz) * Math.sign(S.v || 1);
        if (into > 0.25) {
          if (Math.abs(S.v) > 2.5 && into > 0.55) {
            if (performance.now() - this.stats.lastBump > 400) { sfx.thud(Math.abs(S.v) / 8); this.stats.bumps++; this.stats.lastBump = performance.now(); }
            S.v = -Math.sign(S.v) * Math.min(1.2, Math.abs(S.v) * 0.18); // a bump back
            S.lean *= 0.5;
          } else S.v *= Math.max(0, 1 - into * 1.2) ** h; // scrape along it
          if (into > 0.85 && Math.abs(S.v) < 2.5) S.v *= 0.9;
        }
      }
      // ground: follow it; off a ledge it drops (the hop gravity); a hop lifts it
      const floor = W.floorAt(p.pos.x, p.pos.z, p.pos.y + 0.5);
      if (S.h <= 0 && floor < p.pos.y - 0.35) { S.h = p.pos.y - floor; S.vy = 0; }
      p.pos.y = floor + Math.max(0, S.h);
    }
    if (this.stairT > 0) this.stairT = Math.max(0, this.stairT - dt);
    const fx = -Math.sin(S.yaw), fz = -Math.cos(S.yaw);
    p.vel.set(fx * S.v, S.vy, fz * S.v);
    p.speed = Math.abs(S.v); p.grounded = false;
    const moved = Math.hypot(p.pos.x - startX, p.pos.z - startZ) / Math.max(dt, 1e-4);
    return moved * Math.sign(S.v || 1);
  }

  // ─────────────────────────── avatars (local + remote) ───────────────────────────
  /** Avatar.vehicle.tick: pose any avatar that is on a bike. */
  private poseAvatar(a: Avatar, dt: number): boolean {
    const P = this.h.player;
    if (a === P.avatar) {
      if (!this.riding || !this.cur) return false;
      poseRider(a, this.cur.rig, this.rider, a.ground);
      return true;
    }
    const st = a.netState | 0;
    let rr = this.remotes.get(a);
    if (!isBikeState(st)) {
      if (rr) {
        // remote got off: the bike fades away with them (their own client keeps it parked)
        rr.rig.dispose(); this.remotes.delete(a); a.root.rotation.x = 0; a.root.rotation.z = 0;
      }
      return false;
    }
    const paint = bitsPaint(st);
    if (!rr || rr.paint !== paint) {
      rr?.rig.dispose();
      rr = { rig: new BikeRig(paint), R: newRiderState(), paint, wheel: 0, gear: 0, mountT: (st & 0x0f) === BIKE_NET.mount ? 0 : 1, lastBell: false, px: 0, pz: 0, py: 0, v: 0, ry: a.root.rotation.y, yawRate: 0, init: false };
      rr.rig.setSaddle(fitSaddle(heightK(a)));
      a.root.add(rr.rig.group);
      this.remotes.set(a, rr);
    }
    const R = rr.R, rt = a.root, ns = st & 0x0f;
    // measured motion (the net code eases the root toward the server position)
    if (!rr.init) { rr.px = rt.position.x; rr.pz = rt.position.z; rr.py = rt.position.y; rr.init = true; }
    const dx = rt.position.x - rr.px, dz = rt.position.z - rr.pz, yaw = rt.rotation.y;
    const along = dt > 0 ? (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / dt : 0;
    rr.v += (clamp(along, -2, 18) - rr.v) * Math.min(1, dt * 6);
    const yr = dt > 0 ? wrap(yaw - rr.ry) / dt : 0; rr.yawRate += (clamp(yr, -3, 3) - rr.yawRate) * Math.min(1, dt * 5);
    rr.px = rt.position.x; rr.pz = rt.position.z; rr.py = rt.position.y; rr.ry = yaw;
    // mount / dismount timelines run locally from the state
    if (ns === BIKE_NET.mount) rr.mountT = Math.min(1, rr.mountT + dt / 0.95);
    else if (ns === BIKE_NET.dismount) rr.mountT = Math.max(0, rr.mountT - dt / 0.85);
    else rr.mountT = 1;
    R.mount = rr.mountT; R.t += dt;
    // pedals from the speed through an auto gear (they coast when slowing)
    const v = Math.abs(rr.v);
    if (v / BIKE.GEARS[rr.gear] > BIKE.SHIFT_UP && rr.gear < 2) rr.gear++; else if (v / BIKE.GEARS[rr.gear] < BIKE.SHIFT_DOWN && rr.gear > 0) rr.gear--;
    const pedalling = ns === BIKE_NET.ride && v > 0.4;
    if (pedalling) R.crank += (v / BIKE.GEARS[rr.gear]) * Math.PI * 2 * dt;
    else { const lvl = Math.round(R.crank / Math.PI) * Math.PI; R.crank += clamp(lvl - R.crank, -dt * 3, dt * 3); }
    rr.wheel += (rr.v / BIKE.WHEEL_R) * dt;
    R.steer += (clamp(v > 0.6 ? Math.atan((rr.yawRate * BIKE.WHEELBASE) / v) : 0, -0.6, 0.6) - R.steer) * Math.min(1, dt * 8);
    R.stand += (((st & BIKE_NET.STAND) && ns === BIKE_NET.ride ? 1 : 0) - R.stand) * Math.min(1, dt * 6);
    R.footDown += ((ns === BIKE_NET.ride && v < 0.25 ? 1 : 0) - R.footDown) * Math.min(1, dt * 4);
    // lean from the sender (MoveMsg.v = degrees × 4; net.ts hands us v / 4), pitch from the ground
    const lean = ns === BIKE_NET.ride && a.vy != null ? (a.vy * Math.PI) / 180 : 0;
    const gnd = a.ground, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let pitch = 0;
    if (gnd) { const yF = gnd(rt.position.x + fx * 0.53, rt.position.z + fz * 0.53, rt.position.y + 0.5), yR = gnd(rt.position.x - fx * 0.53, rt.position.z - fz * 0.53, rt.position.y + 0.5); if (Number.isFinite(yF) && Number.isFinite(yR)) pitch = Math.atan2(clamp(yF - yR, -0.5, 0.5), BIKE.WHEELBASE); }
    rt.rotation.order = "YXZ"; rt.rotation.x = pitch; rt.rotation.z = lean + R.footDown * 0.09 * R.mount;
    rr.rig.pose(rr.wheel, R.crank, R.steer, ns === BIKE_NET.ride ? 0 : 1 - R.mount);
    // their bell, within 30 m of you
    const bellOn = (st & BIKE_NET.BELL) !== 0;
    if (bellOn && !rr.lastBell) {
      const d = rt.position.distanceTo(P.pos);
      if (d < 30) { const cam = this.h.input.yaw, ang = Math.atan2(-(rt.position.x - P.pos.x), -(rt.position.z - P.pos.z)); sfx.bell(Math.max(0, 1 - d / 30) ** 1.5, clamp(-Math.sin(wrap(ang - cam)), -1, 1)); }
    }
    rr.lastBell = bellOn;
    poseRider(a, rr.rig, R, gnd);
    return true;
  }

  // ─────────────────────────── UI ───────────────────────────
  private mountUi() {
    const touch = matchMedia("(pointer: coarse)").matches;
    const b = document.createElement("button");
    b.className = "gt-bike-btn" + (touch ? "" : " desk"); b.type = "button";
    const paintBtn = () => { // key caps follow the keymap (rebindable in Settings)
      b.setAttribute("aria-label", `Call your bike (${keymap.short("bike")})`);
      b.title = `Call your bike (${keymap.short("bike")}) — ${keymap.short("interact")} to ride, ${keymap.short("bell")} bell, ${keymap.short("jump")} hop`;
      b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="16" r="3.6"/><circle cx="18.5" cy="16" r="3.6"/><path d="M5.5 16 9.5 8.5h6.5M12 16l-2.5-7.5M12 16l4-7.5 2.5 7.5M8.2 6.5h3"/></svg>${touch ? "" : keymap.kbd("bike")}`;
    };
    paintBtn(); keymap.onChange(paintBtn);
    b.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); if (this.riding) this.getOff(); else this.call(); });
    document.body.appendChild(b); this.btn = b;
    if (touch) {
      const bell = document.createElement("button");
      bell.className = "gt-bell-btn"; bell.type = "button"; bell.setAttribute("aria-label", "Ring the bell"); bell.hidden = true;
      bell.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>`;
      bell.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); this.ringBell(); });
      document.body.appendChild(bell); this.bellBtn = bell;
    }
    const chip = document.createElement("div"); chip.className = "gt-bike-chip"; chip.hidden = true; chip.setAttribute("aria-live", "off");
    document.body.appendChild(chip); this.chip = chip;
  }
  private uiKey = "";
  private paintUi() {
    const riding = this.riding, out = !this.h.inside() && !this.h.player.indoor;
    if (this.btn) { this.btn.classList.toggle("off", !out); this.btn.classList.toggle("on", riding); }
    if (this.bellBtn) this.bellBtn.hidden = !riding;
    if (!this.chip) return;
    const mph = Math.round(Math.abs(this.speedNow) * 2.237), key = riding ? `${mph}|${this.ride.gear}|${this.standing ? 1 : 0}` : "";
    if (key === this.uiKey) return;
    this.uiKey = key;
    this.chip.hidden = !riding;
    if (riding) this.chip.innerHTML = `<b>${mph}</b><span>mph</span><i></i><span>gear ${this.ride.gear + 1}${this.standing ? " · standing" : ""}</span>`;
  }
  /** Hide the on-screen buttons (activities, photo mode). */
  setShown(v: boolean) { if (this.btn) this.btn.hidden = !v; if (!v && this.bellBtn) this.bellBtn.hidden = true; if (!v && this.chip) this.chip.hidden = true; }

  /** Phone → Settings: your bike's colour. */
  renderSettings(el: HTMLElement) {
    const box = document.createElement("div"); box.className = "gt-bike-set";
    const paint = () => {
      box.innerHTML = `<div class="ph-stat"><span>Your bike</span><span class="ph-seg">${PAINTS.filter((p) => !p.share).map((p, i) => `<button data-bp="${i}" class="${i === this.paint ? "on" : ""}" aria-label="${p.label}"><i style="background:${p.paint}"></i>${p.label}</button>`).join("")}</span></div>
        <p class="ph-s">${keymap.short("bike")} calls your bike, ${keymap.short("interact")} rides it. Big Red Bike docks around campus lend you one too.</p>`;
      box.querySelectorAll<HTMLButtonElement>("[data-bp]").forEach((b) => (b.onclick = () => { this.setPaint(+b.dataset.bp!); paint(); }));
    };
    paint(); el.appendChild(box);
  }

  /** QA: measure the rider IK error every pose (riderDbg.foot / .hand). */
  setMeasure(v: boolean) { riderDbg.measure = v; }
  /** QA: is the straight line from a to b clear for a rolling bike? */
  qaLineClear(ax: number, az: number, bx: number, bz: number, y: number) { return this.lineClear(ax, az, bx, bz, y); }
  /** QA readouts (scripts/qa/bike.cjs). */
  debug() {
    const S = this.ride;
    return {
      mode: this.mode, v: S.v, yaw: S.yaw, lean: ((S.lean + S.counter) * 180) / Math.PI, gear: S.gear, crank: S.crank, wheel: S.wheel, steer: S.steer, h: S.h, pedalling: S.pedalling,
      stand: this.rider.stand, mount: this.rider.mount, footDown: this.rider.footDown, blocked: this.blocked,
      own: this.own ? { x: this.own.x, z: this.own.z, ry: this.own.ry, rolling: this.rolls.some((r) => r.bike === this.own) } : null,
      share: this.share ? { x: this.share.x, z: this.share.z } : null, docks: this.docks.list.map((d) => ({ name: d.name, x: d.x, z: d.z, ry: d.ry, n: this.docks.count(d) })),
      stats: { ...this.stats }, rider: { ...riderDbg },
    };
  }
}
void GEO;

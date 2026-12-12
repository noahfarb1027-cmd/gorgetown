/**
 * Scooters. Open World: the kick scooter is a free toggle (B / the scooter button; player.ts), unlimited.
 *
 * Story Mode: no free toggle. Electric scooters stand at stations on real bike racks (stations.ts; 3 scooters and 5
 * docks per station). Walk up and press E (or tap the prompt on a phone) to take one; ride it with the scooter
 * controls (player.ts, no kicking: it's electric). The battery lasts RANGE_M of riding: a small HUD gauge shows it;
 * under LOW it turns amber and the top speed drops; at 0 it rolls to a stop and you step off (it stays there). Riding
 * up to any station with a free dock, E docks it (the ride ends, it charges there over CHARGE_MS). B or the scooter
 * button steps off anywhere: the scooter stays where you left it and is collected back to its home station after
 * RETURN_MS, so stations never stay empty. Station contents are local per player (each player sees their own fleet),
 * saved on the device (Story scope, mode.ts) as gt_scoot_v1 and carried with the story save (story/account.ts).
 *
 * Activities that hand you the scooter (the Waterfall Run, a challenge race with wheels) keep the free kick scooter in
 * both modes and never touch a battery. `?nobattery` switches the drain off. QA hooks: window.__gt.scooters.qa.
 *
 * Remote players: your rented scooter goes out as the scooter state with NET_STATE.electric (avatar.ts); clients from
 * before bikes were removed may still send bike states, shown as the scooter or standing (avatar.ts legacyNetState).
 */
import * as THREE from "three";
import type { Input, Player } from "../player";
import type { World } from "../world/world";
import { Stations, SLOTS, scooterFits, type Station, type StationWorld, type Standing } from "./stations";
import { keymap } from "../input/keymap";
import { bump } from "../feel/juice";
import "./scooter.css";

/** Design numbers (Story Mode e-scooters). */
export const SCOOT = {
  /** Metres of riding on a full battery (the scooter's 20 m/s top speed: ~100 s flat out — a trip across central
   *  campus, Arts Quad → Engineering Quad and back, is ~1.4 km). */
  RANGE_M: 2000,
  /** Below this charge the gauge turns amber and the top speed drops, down to LOW_K of full at empty. */
  LOW: 0.2, LOW_K: 0.55,
  /** A docked scooter charges from empty to full in this long (ms). */
  CHARGE_MS: 3 * 60_000,
  /** A scooter left away from a station is collected back to its home station after this long (ms). */
  RETURN_MS: 5 * 60_000,
  /** Scooters per station at the start (of SLOTS docks). */
  PER_STATION: 3,
  /** Below this charge a docked scooter can't be taken. */
  MIN_TAKE: 0.08,
} as const;

const KEY = "gt_scoot_v1";
const NOBATTERY = (() => { try { return new URLSearchParams(location.search).has("nobattery"); } catch { return false; } })();

/** One scooter of the fleet: docked at a station, out (left somewhere), or ridden. */
interface Scoot { id: number; home: number; bat: number; at: "dock" | "out" | "ride"; st: number; slot: number; x: number; y: number; z: number; ry: number; left: number }

export interface ScooterHost {
  scene: THREE.Scene; world: World; player: Player; input: Input;
  /** Story Mode (stations); false = Open World (free kick scooter). */
  story(): boolean;
  toast(text: string, ms?: number, level?: "low" | "normal" | "critical"): void;
  inside(): boolean; busy(): boolean;
  /** Why riding is locked right now (Story Mode's orientation), or null. */
  locked(): string | null;
  /** An activity that hands out the free kick scooter (Waterfall Run, a race with wheels): no stations, no battery. */
  freeRide(): boolean;
}

export class Scooters {
  readonly stations: Stations;
  private fleet: Scoot[] = [];
  /** The station scooter you're riding (null: none). */
  ride: Scoot | null = null;
  private skew = 0; private lastNow = 0; private saveT = 0;
  private last = new THREE.Vector3(NaN, 0, 0);
  private emptyT = 0;
  /** The station you just took one from: no "Dock" offer there until you've ridden off (8 m). */
  private from: Station | null = null;
  private ready = false;
  private gauge: HTMLDivElement | null = null; private gaugeKey = "";
  readonly stats = { taken: 0, docked: 0, returned: 0, flat: 0, metres: 0 };

  constructor(private h: ScooterHost) {
    const W = h.world;
    const sw: StationWorld = {
      floorAt: (x, z, y) => W.floorAt(x, z, y), collideAt: (p, r) => W.collideAt(p, r), stepAt: (x, z, y) => W.stepAt(x, z, y),
      building: (fac) => { const b = W.buildings.byFac.get(fac)?.[0]; return b ? { cx: b.cx, cz: b.cz } : null; },
      addSolid: (x, z, hx, hz, rot) => W.obstacles.addBox(x, z, hx, hz, rot, "scooter-station"),
    };
    this.stations = new Stations(sw);
    this.stations.group.visible = h.story();
    h.scene.add(this.stations.group);
    // stations exist in Story Mode only (the open world has the free kick scooter)
    if (h.story()) this.stations.load((n) => n * SLOTS + n * SCOOT.PER_STATION).then(() => { this.restore(); this.ready = true; this.redraw(); }).catch((e) => console.warn("scooter stations", e));
    h.input.scooterGate = () => this.gate();
    addEventListener("pagehide", () => this.save());
    this.mountUi();
  }

  private now() { return Date.now() + this.skew; }
  get story() { return this.h.story(); }

  // ─────────────────────────── the fleet ───────────────────────────
  private fresh() {
    this.fleet = [];
    for (const s of this.stations.list) for (let i = 0; i < SCOOT.PER_STATION; i++) this.fleet.push(this.mk(s.id, 1 - ((s.id * 3 + i * 5) % 4) * 0.08, s, i));
  }
  private mk(home: number, bat: number, s: Station, slot: number): Scoot {
    const p = s.slots[slot];
    return { id: this.fleet.length, home, bat, at: "dock", st: s.id, slot, x: p.x, y: p.y, z: p.z, ry: s.ry, left: 0 };
  }
  private docked(s: Station) { return this.fleet.filter((q) => q.at === "dock" && q.st === s.id); }
  count(s: Station) { const d = this.docked(s); return { here: d.length, free: SLOTS - d.length, best: d.reduce((m, q) => Math.max(m, q.bat), 0) }; }
  private freeSlot(s: Station): number { const used = new Set(this.docked(s).map((q) => q.slot)); for (let i = 0; i < SLOTS; i++) if (!used.has(i)) return i; return -1; }
  private dockInto(q: Scoot, s: Station, slot: number) { const p = s.slots[slot]; q.at = "dock"; q.st = s.id; q.slot = slot; q.x = p.x; q.y = p.y; q.z = p.z; q.ry = s.ry; q.left = 0; }

  /** Saved shape: per scooter [home name, battery, "d", station name, slot] or [home, battery, "o", x, z, ry, left]. */
  private save() {
    if (!this.ready || !this.story) return;
    const L = this.stations.list, P = this.h.player.pos;
    const s = this.fleet.map((q) => {
      if (q.at === "ride") return [L[q.home].name, +q.bat.toFixed(4), "o", +P.x.toFixed(2), +P.z.toFixed(2), +this.h.player.ry.toFixed(2), this.now()];
      if (q.at === "out") return [L[q.home].name, +q.bat.toFixed(4), "o", +q.x.toFixed(2), +q.z.toFixed(2), +q.ry.toFixed(2), q.left];
      return [L[q.home].name, +q.bat.toFixed(4), "d", L[q.st].name, q.slot];
    });
    try { localStorage.setItem(KEY, JSON.stringify({ v: 1, t: this.now(), s })); } catch { /* private mode */ }
  }
  private restore() {
    const L = this.stations.list, byName = new Map(L.map((s) => [s.name, s]));
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as { v?: number; t?: number; s?: unknown[][] } | null;
      if (!raw || raw.v !== 1 || !Array.isArray(raw.s) || raw.s.length !== L.length * SCOOT.PER_STATION) throw 0;
      const fleet: Scoot[] = [], taken = new Set<string>();
      for (const e of raw.s) {
        const home = byName.get(String(e[0])); if (!home) throw 0;
        const bat = Math.max(0, Math.min(1, Number(e[1]) || 0));
        const q: Scoot = { id: fleet.length, home: home.id, bat, at: "out", st: -1, slot: -1, x: 0, y: 0, z: 0, ry: 0, left: 0 };
        if (e[2] === "d") {
          const s = byName.get(String(e[3])), slot = Number(e[4]) | 0;
          if (!s || slot < 0 || slot >= SLOTS || taken.has(`${s.id}:${slot}`)) throw 0;
          taken.add(`${s.id}:${slot}`); this.dockInto(q, s, slot);
        } else {
          q.x = Number(e[3]); q.z = Number(e[4]); q.ry = Number(e[5]) || 0; q.left = Number(e[6]) || 0;
          if (!Number.isFinite(q.x) || !Number.isFinite(q.z)) throw 0;
          q.y = this.h.world.floorAt(q.x, q.z, 999);
        }
        fleet.push(q);
      }
      this.fleet = fleet;
      // time away: docked scooters charged, left ones collected (tick() below does both from lastNow)
      this.lastNow = Number(raw.t) || this.now();
    } catch { this.fresh(); this.lastNow = this.now(); }
    this.tickFleet();
  }
  /** Charge the docked ones for the time since the last call; collect scooters left out past RETURN_MS. */
  private tickFleet() {
    const now = this.now(), el = Math.max(0, now - this.lastNow); this.lastNow = now;
    let moved = false;
    for (const q of this.fleet) {
      if (q.at === "dock" && q.bat < 1) q.bat = Math.min(1, q.bat + el / SCOOT.CHARGE_MS);
      if (q.at === "out" && now - q.left >= SCOOT.RETURN_MS) { this.collect(q); moved = true; }
    }
    if (moved) this.redraw();
  }
  /** Back to its home station (or the nearest one with a free dock): it charges there from where it was. */
  private collect(q: Scoot) {
    const L = this.stations.list;
    let s: Station | null = L[q.home], slot = s ? this.freeSlot(s) : -1;
    if (slot < 0) { s = null; let bd = Infinity; for (const c of L) { const f = this.freeSlot(c), d = Math.hypot(c.x - q.x, c.z - q.z); if (f >= 0 && d < bd) { bd = d; s = c; slot = f; } } }
    if (!s || slot < 0) return;
    this.dockInto(q, s, slot); this.stats.returned++;
  }
  private redraw() {
    if (!this.ready) return;
    const all: Standing[] = [];
    for (const q of this.fleet) if (q.at !== "ride") all.push(q);
    this.stations.draw(all);
  }

  // ─────────────────────────── B / the scooter button ───────────────────────────
  /** Input.scooterGate: true = handled (no free toggle). */
  private gate(): boolean {
    const H = this.h;
    if (!this.story || H.freeRide()) return false; // Open World / an activity's free kick scooter
    if (this.ride) { const s = this.dockHere(); if (s) this.dock(s); else this.stepOff(); return true; }
    if (H.input.scooter) { H.input.setScooter(false); return true; } // an activity's scooter left on
    if (H.inside() || H.busy() || H.player.indoor) return true; // no scooters indoors (nothing to say)
    // walking: take one if a station or a scooter is right here, else say where they are
    const p = this.prompt(); if (p?.act) { p.act(); return true; }
    H.toast("Scooters are at the stations (⚡ on the minimap) — walk up and press " + keymap.short("interact") + ".", 3200, "low");
    return true;
  }

  // ─────────────────────────── prompts (main.ts updateContext) ───────────────────────────
  /** The E prompt for scooters right now; `hi` = wins over activity markers and doors. */
  prompt(): { text: string; act?: () => void; hi: boolean } | null {
    const H = this.h, P = H.player.pos;
    if (!this.story || !this.ready || H.inside() || H.busy() || H.player.indoor) return null;
    if (this.ride) {
      const s = this.dockHere();
      return s ? { text: `Dock the scooter at ${s.name}`, act: () => this.dock(s), hi: true } : null;
    }
    if (H.input.scooter) return null;
    const q = this.nearOut(2.2);
    if (q) return { text: `Ride the scooter (${pct(q.bat)})`, act: () => this.take(q), hi: false };
    const s = this.stations.nearest(P.x, P.z, 3.4);
    if (!s) return null;
    const c = this.count(s);
    if (!c.here) return { text: `${s.name} station is empty — scooters come back here`, hi: false };
    if (c.best < SCOOT.MIN_TAKE) return { text: `Scooters charging (${pct(c.best)})`, hi: false };
    return { text: `Take a scooter (${c.here} here · ${pct(c.best)})`, act: () => this.takeAt(s), hi: false };
  }
  private nearOut(r: number): Scoot | null {
    const P = this.h.player.pos; let best: Scoot | null = null, bd = r;
    for (const q of this.fleet) if (q.at === "out") { const d = Math.hypot(q.x - P.x, q.z - P.z); if (d < bd && Math.abs(q.y - P.y) < 1.5) { bd = d; best = q; } }
    return best;
  }
  /** Riding by a station with a free dock: that station. */
  private dockHere(): Station | null {
    if (!this.ride) return null;
    const P = this.h.player.pos, s = this.stations.nearest(P.x, P.z, 4.5);
    if (this.from && Math.hypot(this.from.x - P.x, this.from.z - P.z) > 8) this.from = null;
    return s && s !== this.from && this.freeSlot(s) >= 0 ? s : null;
  }

  // ─────────────────────────── take / dock / step off ───────────────────────────
  takeAt(s: Station) {
    const d = this.docked(s).sort((a, b) => b.bat - a.bat)[0];
    if (d && d.bat >= SCOOT.MIN_TAKE) { this.take(d); if (this.ride === d) this.from = s; }
  }
  private take(q: Scoot) {
    const H = this.h, p = H.player;
    if (this.ride || H.busy() || H.inside() || p.indoor || p.frozen) return;
    const lock = H.locked(); if (lock) { H.toast(lock, 4000, "critical"); return; }
    if (p.sit) p.standUp();
    q.at = "ride"; q.st = -1; q.slot = -1; this.ride = q; this.from = null;
    this.stats.taken++; this.emptyT = 0;
    H.input.rideUsed = true; H.input.electric = true; H.input.scootK = this.speedK(q.bat);
    H.input.setScooter(true);
    this.last.copy(p.pos);
    this.redraw(); this.save();
  }
  /** Ride into a station's free dock: the ride ends and it charges there. */
  dock(s: Station) {
    const q = this.ride; if (!q) return;
    const slot = this.freeSlot(s); if (slot < 0) return;
    this.endRide();
    this.dockInto(q, s, slot); this.stats.docked++;
    this.h.toast(`Docked at ${s.name} — it charges here.`, 2200, "low");
    this.redraw(); this.save();
  }
  /** Off the station scooter here: it stays where you leave it (collected back to its station after RETURN_MS). */
  stepOff() {
    const q = this.ride; if (!q) return;
    this.leave(q, this.h.player.pos.x, this.h.player.pos.z, this.h.player.ry);
    this.endRide();
    this.redraw(); this.save();
  }
  private leave(q: Scoot, x: number, z: number, ry: number) {
    const W = this.h.world, y0 = this.h.player.pos.y;
    // beside you (right, then left, then where you stand) on clear ground
    const rx = Math.cos(ry), rz = -Math.sin(ry);
    const sw: StationWorld = { floorAt: (a, b, c) => W.floorAt(a, b, c), collideAt: (p, r) => W.collideAt(p, r), stepAt: (a, b, c) => W.stepAt(a, b, c), building: () => null, addSolid: () => {} };
    let at = { x, z, y: W.floorAt(x, z, y0 + 0.5) };
    for (const k of [0.6, -0.6]) { const px = x + rx * k, pz = z + rz * k, y = scooterFits(sw, px, pz, ry, y0); if (y !== null) { at = { x: px, z: pz, y }; break; } }
    q.at = "out"; q.x = at.x; q.y = Number.isFinite(at.y) ? at.y : y0; q.z = at.z; q.ry = ry; q.left = this.now();
  }
  private endRide() {
    const I = this.h.input;
    this.ride = null; I.electric = false; I.scootK = 1;
    if (I.scooter) I.setScooter(false);
    this.last.set(NaN, 0, 0);
  }

  private speedK(bat: number) { return NOBATTERY || bat >= SCOOT.LOW ? 1 : SCOOT.LOW_K + (1 - SCOOT.LOW_K) * (bat / SCOOT.LOW); }

  // ─────────────────────────── per frame ───────────────────────────
  /** main.ts, every frame. */
  update(dt: number) {
    const H = this.h, I = H.input, p = H.player;
    if (!this.story) { this.paintGauge(); return; }
    if (!this.ready) return;
    // no free kick scooter in Story Mode once an activity that lent it is over
    if (!this.ride && I.scooter && !H.freeRide()) I.setScooter(false);
    this.setButton();
    const q = this.ride;
    if (q) {
      const L = this.last, moved = Number.isNaN(L.x) ? 0 : Math.hypot(p.pos.x - L.x, p.pos.z - L.z);
      if (!I.scooter || p.indoor || H.inside()) {
        // the scooter was put away by something else (a door, sitting down, an activity): it stays where you were
        const at = Number.isNaN(L.x) ? p.pos : L;
        this.leave(q, at.x, at.z, p.ry); this.endRide(); this.redraw(); this.save();
      } else if (moved > 6) {
        // pulled away (Travel, a bus, a server correction): it stays where it was
        this.leave(q, L.x, L.z, p.ry); this.endRide(); this.redraw(); this.save();
      } else {
        if (!H.busy() && !p.frozen && !NOBATTERY) { q.bat = Math.max(0, q.bat - moved / SCOOT.RANGE_M); this.stats.metres += moved; }
        I.scootK = q.bat <= 0 ? 0 : this.speedK(q.bat);
        if (q.bat <= 0) {
          // flat: it rolls to a stop (scootK 0), then you step off
          this.emptyT += dt;
          if (Math.hypot(p.vel.x, p.vel.z) < 0.6 || this.emptyT > 3) {
            this.stats.flat++; bump(0.3);
            this.stepOff();
            H.toast("Battery's flat — the scooter stays here. Grab another at a station.", 3200, "low");
          }
        }
        this.last.copy(p.pos);
      }
    }
    if ((this.saveT += dt) > 10) { this.saveT = 0; this.tickFleet(); this.save(); }
    this.stations.update(p.pos, (s) => this.count(s));
    this.paintGauge();
  }
  private setButton() {
    // Story Mode: the scooter button only while a scooter is under you (tap = step off); activities lend the free one
    this.h.input.setScooterButtonHidden(!(this.ride || this.h.input.scooter || this.h.freeRide()));
  }

  // ─────────────────────────── HUD: the battery gauge ───────────────────────────
  private mountUi() {
    const g = document.createElement("div"); g.className = "gt-batt" + (matchMedia("(pointer: coarse)").matches ? "" : " desk"); g.hidden = true; g.setAttribute("role", "status"); g.setAttribute("aria-live", "off");
    g.innerHTML = `<i class="gt-batt-cell"><b></b></i><span></span>`;
    document.body.appendChild(g); this.gauge = g;
  }
  private paintGauge() {
    const g = this.gauge; if (!g) return;
    const q = this.ride, on = !!q && !this.h.busy();
    const v = q ? Math.round(q.bat * 100) : 0, low = !!q && q.bat < SCOOT.LOW, key = on ? `${v}|${low ? 1 : 0}|${NOBATTERY ? 1 : 0}` : "";
    if (key === this.gaugeKey) return;
    this.gaugeKey = key; g.hidden = !on;
    if (!on) return;
    g.classList.toggle("low", low); g.classList.toggle("empty", v <= 0);
    (g.querySelector(".gt-batt-cell b") as HTMLElement).style.width = `${Math.max(0, Math.min(100, v))}%`;
    (g.querySelector("span") as HTMLElement).textContent = NOBATTERY ? "∞" : low ? `${v}% · low` : `${v}%`;
    g.setAttribute("aria-label", `Scooter battery ${v} percent`);
  }

  /** Minimap marks (Story Mode): every station. */
  marks(): { x: number; z: number }[] { return this.story && this.ready ? this.stations.list.map((s) => ({ x: s.x, z: s.z })) : []; }

  /** QA (scripts/qa/scooter_stations.cjs). */
  readonly qa = {
    /** Set the ridden scooter's battery (0–1). */
    drain: (bat: number) => { if (this.ride) this.ride.bat = Math.max(0, Math.min(1, bat)); },
    /** Jump the fleet clock forward (charging, collection). */
    skip: (ms: number) => { this.skew += ms; this.tickFleet(); },
    state: () => ({
      ready: this.ready, story: this.story, nobattery: NOBATTERY, riding: !!this.ride, bat: this.ride?.bat ?? null, scootK: this.h.input.scootK,
      scooter: this.h.input.scooter, electric: this.h.input.electric,
      stations: this.stations.list.map((s) => ({ id: s.id, name: s.name, x: s.x, z: s.z, ry: s.ry, ...this.count(s) })),
      out: this.fleet.filter((q) => q.at === "out").map((q) => ({ id: q.id, home: q.home, x: q.x, z: q.z, bat: q.bat, left: q.left })),
      gauge: this.gauge && !this.gauge.hidden ? this.gauge.textContent : null, stats: { ...this.stats },
    }),
    takeAt: (id: number) => { const s = this.stations.list[id]; if (s) this.takeAt(s); },
    dockAt: (id: number) => { const s = this.stations.list[id]; if (s) this.dock(s); },
    stepOff: () => this.stepOff(),
    /** After a QA teleport while riding: measure from here (no 'pulled away'). */
    rebase: () => this.last.copy(this.h.player.pos),
    save: () => this.save(),
  };
}

const pct = (b: number) => `${Math.round(b * 100)}%`;

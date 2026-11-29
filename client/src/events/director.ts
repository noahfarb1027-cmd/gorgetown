import * as THREE from "three";
import { Avatar } from "../avatar";
import type { Building } from "../world/buildings";
import type { World } from "../world/world";
import { gameNow } from "../world/sky";
import { inbox } from "../ui/inbox";

/**
 * Random events (docs/SPECS.md §2): short emergent moments near the player, at most one at a time,
 * one every ~4 minutes. Debug: ?event=food|tourist|bus starts one immediately.
 * (The goose blockade was retired: real geese live by Beebe Lake and the creeks, world/life/wildlife.ts.)
 */
export interface EventHost {
  world: World;
  scene: THREE.Scene;
  player(): THREE.Vector3;
  toast(text: string, ms?: number): void;
  prompt(text: string | null, act?: () => void): void;
  pay(bux: number, reason: string): void;
  rand(): number;
  /** Fast travel (bus): move the player to x,z. */
  travel?(x: number, z: number, label: string): void;
  /** Story Mode: offer "Wait for the next bus" at any real stop (a bus then arrives within ~20 s). */
  busOnDemand?(): boolean;
}

interface GameEvent { id: string; update(dt: number): boolean /* false = finished */; dispose(): void }

const COOLDOWN = 240, FIRST = 75;

export class EventDirector {
  private active: GameEvent | null = null;
  private wait = FIRST;
  constructor(private h: EventHost) {
    const q = new URLSearchParams(location.search).get("event");
    if (q) this.wait = 2, (this.forced = q);
  }
  private forced: string | null = null;
  private offered = false; private called = false;
  /** Story Mode bus stops: standing within 14 m of one offers a bus; it pulls in 6–18 s after you ask. */
  private busOffer() {
    const at = this.h.busOnDemand?.() && !this.called ? nearStop(this.h, 14) : null;
    if (at) { // re-asserted every frame: the plaque prompt clears the shared prompt slot when no plaque is near
      this.offered = true;
      this.h.prompt(`Wait for the next bus at ${at.name}`, () => {
        this.called = true; this.offered = false; this.h.prompt(null);
        this.forced = "bus"; this.wait = 6 + this.h.rand() * 12;
        this.h.toast(`🚌 Next bus at ${at.name} in about ${Math.round(this.wait)} s.`, 4000);
      });
    } else if (!at && this.offered) { this.offered = false; this.h.prompt(null); }
    if (this.called && this.forced === "bus" && !nearStop(this.h, 60)) { this.forced = null; this.wait = 30; } // walked off: cancel
    if (this.called && this.forced !== "bus") this.called = false;
  }

  update(dt: number) {
    if (this.active) {
      if (!this.active.update(dt)) { this.active.dispose(); this.active = null; this.wait = COOLDOWN * (0.7 + 0.6 * this.h.rand()); }
      return;
    }
    this.busOffer();
    if ((this.wait -= dt) > 0) return;
    const hour = +new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(gameNow());
    const pool = ["tourist", ...(nearStop(this.h) ? ["bus", "bus"] : []), ...((hour >= 11 && hour < 14) || (hour >= 17 && hour < 21) || this.forced ? ["food"] : [])];
    const wasForced = this.forced, pick = this.forced ?? pool[Math.floor(this.h.rand() * pool.length)];
    this.forced = null;
    if (this.offered) { this.offered = false; this.h.prompt(null); }
    this.active = pick === "food" ? food(this.h) : pick === "bus" ? bus(this.h) : tourist(this.h);
    if (!this.active) { this.wait = wasForced ? 0.3 : 30; this.forced = wasForced; } // a forced event retries until its conditions hold
  }
}

// ───────────────────── Free food alert ─────────────────────
function food(h: EventHost): GameEvent | null {
  const P = h.player();
  const cands = h.world.buildings.list.filter((b) => b.facts?.enterable !== false && b.facts && b.rec.kind === "cu")
    .map((b) => ({ b, d: Math.hypot(b.cx - P.x, b.cz - P.z) })).filter((q) => q.d > 120 && q.d < 450);
  if (!cands.length) return null;
  const { b } = cands[Math.floor(h.rand() * cands.length)];
  const foods = ["pizza", "bagels", "cookies", "dumplings", "apple cider donuts"], what = foods[Math.floor(h.rand() * foods.length)]; // (was * 6: "Free undefined" 1 in 6)
  const marker = beacon(); marker.position.set(b.cx, h.world.terrain.heightAt(b.cx, b.cz), b.cz); h.scene.add(marker);
  h.toast(`📱 Free ${what} outside ${b.facts!.name}! First ones there get it. 3:00 left.`, 6000);
  inbox.push({ kind: "event", from: "Campus alert", text: `Free ${what} outside ${b.facts!.name}! First ones there get it.`, x: b.cx, z: b.cz });
  let t = 180;
  return {
    id: "food",
    update(dt) {
      t -= dt; marker.rotation.y += dt; (marker.children[0] as THREE.Mesh).scale.setScalar(1 + 0.15 * Math.sin(t * 4));
      const p = h.player(), d = Math.hypot(p.x - b.cx, p.z - b.cz) - b.radius;
      if (d < 8) { h.pay(40, "free_food"); h.toast(`You got free ${what}. +40 Bux`); return false; }
      if (t <= 0) { h.toast(`The free ${what} is gone. Next time.`); return false; }
      return true;
    },
    dispose() { h.scene.remove(marker); },
  };
}

function beacon(): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(6, 0.18, 8, 48), new THREE.MeshBasicMaterial({ color: "#ffb347", transparent: true, opacity: 0.85 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.3; g.add(ring);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 60, 12, 1, true), new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
  col.position.y = 30; g.add(col);
  return g;
}

// ───────────────────── Lost tourist ─────────────────────
function tourist(h: EventHost): GameEvent | null {
  const P = h.player(), B = h.world.buildings;
  const famous = ["2010T", "2013", "2020", "2005", "2047", "1001", "2004", "2086", "3009", "2016"].map((f) => B.byFac.get(f)?.[0]).filter(Boolean) as Building[];
  const dest = famous.filter((b) => { const d = Math.hypot(b.cx - P.x, b.cz - P.z); return d > 80 && d < 600; });
  if (!dest.length) return null;
  const target = dest[Math.floor(h.rand() * dest.length)];
  const npc = new Avatar({ hoodie: "#2f6db3", pants: "#c9b89a", skin: "#c68c5e", hat: 2, goose: false, jersey: 0 }, "Visitor", true);
  const a = h.rand() * 6.28, nx = P.x + Math.sin(a) * 4, nz = P.z + Math.cos(a) * 4;
  npc.root.position.set(nx, h.world.floorAt(nx, nz, 999), nz); h.scene.add(npc.root);
  let following = false, t = 0, done = false;
  const name = target.facts?.name ?? target.rec.name ?? "that building";
  h.toast(`A lost visitor waves you down: "Excuse me, where's ${name}?"`, 6000);
  inbox.push({ kind: "event", from: "Lost visitor", text: `"Excuse me, where's ${name}?" Walk them there for a tip.`, x: target.cx, z: target.cz });
  return {
    id: "tourist",
    update(dt) {
      t += dt; const p = h.player(), r = npc.root;
      const dPlayer = Math.hypot(p.x - r.position.x, p.z - r.position.z);
      if (!following) {
        r.lookAt(p.x, r.position.y, p.z);
        if (dPlayer < 3) h.prompt(`Show them to ${name}`, () => { following = true; h.prompt(null); h.toast(`Lead the way to ${name}. Open the map (M) if you need it.`); });
        else h.prompt(null);
        if (t > 45 && !following) { h.toast("The visitor found a campus map sign instead."); return false; }
        return true;
      }
      // follow ~2.5 m behind the player
      if (dPlayer > 2.5) {
        const k = Math.min(1, (dPlayer - 2.5) / dPlayer) * Math.min(1, dt * 3.5);
        r.position.x += (p.x - r.position.x) * k; r.position.z += (p.z - r.position.z) * k;
        r.position.y = h.world.floorAt(r.position.x, r.position.z, r.position.y + 1);
        r.lookAt(p.x, r.position.y, p.z); npc.anim = 1;
      } else npc.anim = 0;
      npc.tick(dt, 1);
      const dGoal = Math.hypot(r.position.x - target.cx, r.position.z - target.cz) - target.radius;
      if (dGoal < 15 && !done) { done = true; const tip = 30 + Math.floor(h.rand() * 31); h.pay(tip, "tourist_tip"); h.toast(`"Thank you! Go Big Red!" They tip you ${tip} Bux.`); t = 0; following = false; return false; }
      if (t > 240) { h.toast("The visitor got tired and called a cab."); return false; }
      return true;
    },
    dispose() { h.scene.remove(npc.root); h.prompt(null); },
  };
}

// ───────────────────── TCAT about to leave (fast travel) ─────────────────────
// A generic campus bus (white/blue, no TCAT branding) pulls into the real stop nearest the player; board within 20 s
// to ride to a real stop across campus. Free — it's a convenience, not a reward.
function nearStop(h: EventHost, r = 45) {
  const p = h.player(); let best: { x: number; z: number; name: string } | null = null, bd = r;
  for (const s of h.world.props?.busStops ?? []) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < bd) { bd = d; best = s; } }
  return best;
}
function busMesh(): THREE.Group {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: "#eef0f2", roughness: 0.5 }), blue = new THREE.MeshStandardMaterial({ color: "#2c5aa0", roughness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: "#1d2a36", roughness: 0.15, metalness: 0.3 }), tire = new THREE.MeshStandardMaterial({ color: "#1a1a1a", roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.55, 2.6, 12), white); body.position.y = 1.75;
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.57, 0.35, 12.02), blue); stripe.position.y = 1.0;
  const win = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.95, 10.4), glass); win.position.set(0, 2.25, -0.3);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.3, 0.05), glass); shield.position.set(0, 2.1, 6.01);
  g.add(body, stripe, win, shield);
  for (const [x, z] of [[-1.2, 3.8], [1.2, 3.8], [-1.2, -3.6], [1.2, -3.6]]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 14), tire); t.rotation.z = Math.PI / 2; t.position.set(x, 0.5, z); g.add(t); }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}
function bus(h: EventHost): GameEvent | null {
  const stop = nearStop(h); if (!stop || !h.travel) return null;
  const stops = (h.world.props?.busStops ?? []).filter((s) => Math.hypot(s.x - stop.x, s.z - stop.z) > 500 && Math.hypot(s.x, s.z) < 1800);
  if (!stops.length) return null;
  const dest = stops[Math.floor(h.rand() * stops.length)];
  const p = h.player(), away = Math.atan2(stop.x - p.x, stop.z - p.z); // arrive from beyond the stop, heading past it
  const dir = new THREE.Vector3(Math.sin(away + Math.PI / 2), 0, Math.cos(away + Math.PI / 2));
  const o = busMesh(); h.scene.add(o);
  const stopAt = new THREE.Vector3(stop.x + Math.sin(away) * 3.2, 0, stop.z + Math.cos(away) * 3.2);
  const start = stopAt.clone().addScaledVector(dir, -70), end = stopAt.clone().addScaledVector(dir, 90);
  o.rotation.y = Math.atan2(dir.x, dir.z);
  let t = 0, phase: "arrive" | "wait" | "leave" = "arrive", boarded = false;
  h.toast(`🚌 Bus to ${dest.name} pulling into ${stop.name}. Board within 20 s.`, 5000);
  const place = (v: THREE.Vector3) => { o.position.set(v.x, h.world.floorAt(v.x, v.z, 999), v.z); };
  place(start);
  return {
    id: "bus",
    update(dt) {
      t += dt;
      if (phase === "arrive") { const k = Math.min(1, t / 6), e = 1 - (1 - k) * (1 - k); place(start.clone().lerp(stopAt, e)); if (k >= 1) { phase = "wait"; t = 0; } }
      else if (phase === "wait") {
        const pp = h.player(), d = Math.hypot(pp.x - stopAt.x, pp.z - stopAt.z);
        if (d < 9 && !boarded) h.prompt(`Board the bus to ${dest.name} (${Math.max(0, Math.ceil(20 - t))} s)`, () => {
          boarded = true; h.prompt(null);
          h.travel!(dest.x + 2.5, dest.z + 2.5, dest.name); h.toast(`You rode the bus to ${dest.name}.`, 4000);
          phase = "leave"; t = 0;
        });
        else if (!boarded) h.prompt(null);
        if (t > 20) { phase = "leave"; t = 0; h.prompt(null); }
      } else { const k = Math.min(1, t / 6); place(stopAt.clone().lerp(end, k * k)); if (k >= 1) return false; }
      return true;
    },
    dispose() { h.scene.remove(o); h.prompt(null); },
  };
}

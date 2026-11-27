import * as THREE from "three";
import { Avatar } from "../avatar";
import type { Building } from "../world/buildings";
import type { World } from "../world/world";

/**
 * Random events (docs/SPECS.md §2): short emergent moments near the player, at most one at a time,
 * one every ~4 minutes. Debug: ?event=goose|food|tourist starts one immediately.
 */
export interface EventHost {
  world: World;
  scene: THREE.Scene;
  player(): THREE.Vector3;
  toast(text: string, ms?: number): void;
  prompt(text: string | null, act?: () => void): void;
  pay(bux: number, reason: string): void;
  rand(): number;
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

  update(dt: number) {
    if (this.active) {
      if (!this.active.update(dt)) { this.active.dispose(); this.active = null; this.wait = COOLDOWN * (0.7 + 0.6 * this.h.rand()); }
      return;
    }
    if ((this.wait -= dt) > 0) return;
    const hour = new Date().getHours();
    const pool = ["goose", "tourist", ...((hour >= 11 && hour < 14) || (hour >= 17 && hour < 21) || this.forced ? ["food"] : [])];
    const pick = this.forced ?? pool[Math.floor(this.h.rand() * pool.length)];
    this.forced = null;
    this.active = pick === "goose" ? goose(this.h) : pick === "food" ? food(this.h) : tourist(this.h);
    if (!this.active) this.wait = 30;
  }
}

// ───────────────────── Goose blockade ─────────────────────
function gooseMesh(): THREE.Group {
  const g = new THREE.Group();
  const brown = new THREE.MeshStandardMaterial({ color: "#6d5a45", roughness: 0.8 }), black = new THREE.MeshStandardMaterial({ color: "#151515", roughness: 0.6 });
  const white = new THREE.MeshStandardMaterial({ color: "#efe9df", roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), brown); body.scale.set(1, 0.8, 1.6); body.position.y = 0.32;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.38, 8), black); neck.position.set(0, 0.55, 0.26); neck.rotation.x = 0.25;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), black); head.position.set(0, 0.74, 0.31); head.scale.z = 1.4;
  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), white); chin.position.set(0, 0.71, 0.3);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.09, 6), black); beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.73, 0.4);
  for (const m of [body, neck, head, chin, beak]) { m.castShadow = true; g.add(m); }
  return g;
}

function goose(h: EventHost): GameEvent | null {
  const p = h.player(), ang = h.rand() * Math.PI * 2;
  const cx = p.x + Math.sin(ang) * 14, cz = p.z + Math.cos(ang) * 14;
  const n = 3 + Math.floor(h.rand() * 4), birds: { o: THREE.Group; ph: number }[] = [];
  for (let i = 0; i < n; i++) {
    const o = gooseMesh(), x = cx + (h.rand() - 0.5) * 6, z = cz + (h.rand() - 0.5) * 6;
    o.position.set(x, h.world.floorAt(x, z, 999), z); o.rotation.y = h.rand() * 6.28; h.scene.add(o); birds.push({ o, ph: h.rand() * 6 });
  }
  h.toast("Goose blockade ahead. Cornell's real rulers. Walk around them.");
  let t = 0, hissed = false;
  return {
    id: "goose",
    update(dt) {
      t += dt; const P = h.player();
      for (const b of birds) {
        b.ph += dt; const d = Math.hypot(P.x - b.o.position.x, P.z - b.o.position.z);
        if (d < 3.2) { b.o.lookAt(P.x, b.o.position.y, P.z); b.o.children[1].rotation.x = 0.9; if (!hissed) { hissed = true; h.toast("HONK. The geese do not yield."); } }
        else { b.o.rotation.y += Math.sin(b.ph * 0.7) * dt * 0.5; b.o.children[1].rotation.x = 0.25 + Math.sin(b.ph * 3) * 0.15; }
        if (d < 1.0) { const k = 1.0 / Math.max(d, 0.01); P.x = b.o.position.x + (P.x - b.o.position.x) * k; P.z = b.o.position.z + (P.z - b.o.position.z) * k; }
      }
      const far = Math.hypot(P.x - cx, P.z - cz) > 90;
      if (t > 90 || far) { if (!far) h.toast("The geese wander off toward Beebe Lake."); return false; }
      return true;
    },
    dispose() { for (const b of birds) h.scene.remove(b.o); },
  };
}

// ───────────────────── Free food alert ─────────────────────
function food(h: EventHost): GameEvent | null {
  const P = h.player();
  const cands = h.world.buildings.list.filter((b) => b.facts?.enterable !== false && b.facts && b.rec.kind === "cu")
    .map((b) => ({ b, d: Math.hypot(b.cx - P.x, b.cz - P.z) })).filter((q) => q.d > 120 && q.d < 450);
  if (!cands.length) return null;
  const { b } = cands[Math.floor(h.rand() * cands.length)];
  const what = ["pizza", "bagels", "cookies", "dumplings", "apple cider donuts"][Math.floor(h.rand() * 6)];
  const marker = beacon(); marker.position.set(b.cx, h.world.terrain.heightAt(b.cx, b.cz), b.cz); h.scene.add(marker);
  h.toast(`📱 Free ${what} outside ${b.facts!.name}! First ones there get it. 3:00 left.`, 6000);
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

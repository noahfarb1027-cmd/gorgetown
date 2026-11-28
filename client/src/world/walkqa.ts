/**
 * Outdoor walk QA (dev hook, `__gt.world.qa`; driven by scripts/qa/outdoor_walk.cjs). Simulated bots use the
 * world's own collide/floorAt with the player's physics (radius 0.32, gravity, step snapping) and report any
 * penetration of what is drawn:
 *   ring     inside a solid footprint (not in a passage) below its roof
 *   mesh     body within 0.15 m of a rendered steep surface in its body band (feet + STEP .. head)
 *   collider inside a feature collider (column, pier, post, bay…) at its height
 *   block    inside a stair block / platform more than a step below its top (tunnelled into the stairs)
 *   prop     inside a bench / rack / lamp / bus-stop post / statue plinth / tree trunk
 *   rail     crossed a bridge railing / parapet; `fall` dropped through a deck
 */
import * as THREE from "three";
import type { World } from "./world";
import { COLLIDE, STEP, pointInRing, SolidMap, type Building, type Surface } from "./buildings";

const RADIUS = 0.32, GRAV = 20;
export interface Pen { sx?: number; sz?: number; kind: string; depth: number; x: number; z: number; y: number; speed: number; dt: number; ang: number; b?: string; nx?: number; nz?: number }
interface Bot { x: number; z: number; dx: number; dz: number; speed: number; dt: number; secs: number; ang?: number; trace?: number[] }

function local(s: { x: number; z: number; rot?: number }, x: number, z: number): [number, number] {
  const co = Math.cos(s.rot ?? 0), si = Math.sin(s.rot ?? 0), rx = x - s.x, rz = z - s.z;
  return [rx * co + rz * si, -rx * si + rz * co];
}
function ringDist(x: number, z: number, r: [number, number][]) {
  let best = Infinity;
  for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
    const ax = r[j][0], az = r[j][1], dx = r[k][0] - ax, dz = r[k][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
  }
  return best;
}
let lastYield = 0;
/** Yield to the page now and then (each yield lets a frame render, which is slow under software GL). */
const tick = () => { if (performance.now() - lastYield < 2000) return Promise.resolve(); lastYield = performance.now(); return new Promise<void>((r) => setTimeout(r, 0)); };

export class WalkQA {
  flags = COLLIDE;
  constructor(private w: World) {}

  /** Build every near building around (x,z) now (as if the player stood there). */
  async ensureNear(x: number, z: number) {
    const B = this.w.buildings;
    B.syncNear = true; // build on this thread now (in play the near-build worker makes them over the next frames)
    for (let i = 0; i < 400; i++) { B.update(x, z, 1); if (!B.pendingNear && i > 1) break; }
    B.update(x, z, 0); B.finishSolids(x, z); // solid maps (time-sliced in play)
    B.syncNear = false;
  }

  /** Solid buildings with a near build, centre within R of (x,z). */
  around(x: number, z: number, R: number) {
    return this.w.buildings.list.map((b, i) => ({ b, i })).filter(({ b }) => b.solid && b.style && b.rec.kind !== "bridge" && Math.hypot(b.cx - x, b.cz - z) - b.radius < R)
      .map(({ b, i }) => ({ i, id: b.rec.id, fac: b.rec.fac ?? "", name: b.facts?.name ?? b.rec.name ?? b.rec.id, cx: b.cx, cz: b.cz, r: b.radius }));
  }

  private check(x: number, z: number, y: number, out: (kind: string, depth: number, b?: Building) => void) {
    const B = this.w.buildings;
    for (const b of B.around(x, z)) {
      if (b.solid && y < b.rec.top - 0.3 && Math.hypot(x - b.cx, z - b.cz) < b.radius + 1 && pointInRing(x, z, b.rec.ring) && !B.inPassage(b, x, z, y + 0.5))
        out("ring", ringDist(x, z, b.rec.ring), b);
      const n = b.near; if (!n) continue;
      for (const c of n.colliders ?? []) {
        if (y + 1.7 < c.y0 || y > c.y1 - 0.25) continue;
        if (c.r !== undefined) { const d = c.r - Math.hypot(x - c.x, z - c.z); if (d > 0.02) out("collider", d, b); }
        else { const [lx, lz] = local(c, x, z), d = Math.min(c.hx! - Math.abs(lx), c.hz! - Math.abs(lz)); if (d > 0.02) out("collider", d, b); }
      }
      for (const s of n.surfaces ?? []) {
        const [lx, lz] = local(s, x, z), d = Math.min(s.hx - Math.abs(lx), s.hz - Math.abs(lz));
        if (d > 0.05 && y < s.y - (s.climb ?? STEP) - 0.05 && y > s.y0) out("block", Math.min(d, s.y - y), b);
      }
      const m = n.solid;
      if (m) {
        const C = SolidMap.C, R = 0.3, near: Surface[] = (n.surfaces ?? []).filter((s) => Math.hypot(s.x - x, s.z - z) < Math.hypot(s.hx, s.hz) + 1);
        let best = Infinity;
        for (let i = Math.floor((x - R) / C); i <= Math.floor((x + R) / C); i++) for (let j = Math.floor((z - R) / C); j <= Math.floor((z + R) / C); j++) {
          const c = m.cellAt(i, j); if (c === undefined) continue;
          const cx = m.sx[c] / m.sn[c], cz = m.sz[c] / m.sn[c];
          let lo = y + STEP + 0.05;
          for (const s of near) { const [lx, lz] = local(s, cx, cz); if (Math.abs(lx) <= s.hx + 0.12 && Math.abs(lz) <= s.hz + 0.12) lo = Math.max(lo, s.y + 0.17); }
          if (!m.hits(c, lo, y + 1.6)) continue;
          best = Math.min(best, Math.hypot(x - cx, z - cz));
        }
        if (best < 0.15) out("mesh", 0.32 - best, b);
      }
    }
    for (const o of this.w.obstacles.at(x, z)) {
      if (o.legacy) continue;
      let d: number;
      if (o.r !== undefined) d = (o.kind === "tree" ? o.r * 0.7 : o.r) - Math.hypot(x - o.x, z - o.z);
      else { const [lx, lz] = local(o, x, z); d = Math.min(o.hx! - Math.abs(lx), o.hz! - Math.abs(lz)); }
      if (d > 0.02) out("prop:" + (o.kind ?? "?"), d);
    }
  }

  /** One bot: walks (dx,dz) at speed with fixed dt for secs; returns penetrations, end state and floor trace stats. */
  run(bot: Bot, startY?: number) {
    const w = this.w, pos = new THREE.Vector3(bot.x, 0, bot.z);
    const ground = w.terrain.heightAt(bot.x, bot.z);
    pos.y = startY ?? w.floorAt(bot.x, bot.z, ground + 0.05);
    w.resetSweep(); w.collide(pos, RADIUS);
    let vy = 0, grounded = true, maxRise = 0, prevY = pos.y, minY = pos.y, maxY = pos.y;
    const pens: Pen[] = [];
    const steps = Math.ceil(bot.secs / bot.dt);
    let still = 0;
    for (let k = 0; k < steps; k++) {
      const px = pos.x, pz = pos.z;
      pos.x += bot.dx * bot.speed * bot.dt; pos.z += bot.dz * bot.speed * bot.dt;
      vy -= GRAV * bot.dt; pos.y += vy * bot.dt;
      w.collide(pos, RADIUS);
      const floor = w.floorAt(pos.x, pos.z, pos.y);
      if (pos.y <= floor) { pos.y = floor; vy = 0; grounded = true; }
      else if (pos.y - floor > 0.25) grounded = false;
      if (grounded && pos.y - floor < 0.25) pos.y = floor;
      bot.trace?.push(+pos.x.toFixed(2), +pos.z.toFixed(2), +pos.y.toFixed(2));
      maxRise = Math.max(maxRise, pos.y - prevY); prevY = pos.y; minY = Math.min(minY, pos.y); maxY = Math.max(maxY, pos.y);
      this.check(pos.x, pos.z, pos.y, (kind, depth, b) => pens.push({ sx: bot.x, sz: bot.z, kind, depth, x: pos.x, z: pos.z, y: pos.y, speed: bot.speed, dt: bot.dt, ang: bot.ang ?? 0, b: b ? b.facts?.name ?? b.rec.name ?? b.rec.id : undefined, nx: bot.dx, nz: bot.dz }));
      if (Math.hypot(pos.x - px, pos.z - pz) < bot.speed * bot.dt * 0.05) { if (++still > 20) break; } else still = 0;
    }
    return { pens, x: pos.x, z: pos.z, y: pos.y, maxRise, minY, maxY };
  }

  /** Distance from (x,z) to the nearest rendered steep surface of b in the body band (stop-short gap). */
  meshGap(b: Building, x: number, z: number, y: number, R = 2.5) {
    const m = b.near?.solid; if (!m) return Infinity;
    const C = SolidMap.C; let best = Infinity;
    for (let i = Math.floor((x - R) / C); i <= Math.floor((x + R) / C); i++) for (let j = Math.floor((z - R) / C); j <= Math.floor((z + R) / C); j++) {
      const c = m.cellAt(i, j); if (c === undefined || !m.hits(c, y + 0.6, y + 1.6)) continue;
      best = Math.min(best, Math.hypot(x - m.sx[c] / m.sn[c], z - m.sz[c] / m.sn[c]));
    }
    return best;
  }

  /** Bots push into every facade of building i from outside (several angles and speeds). */
  async facadeTest(i: number, o: { speeds?: number[]; angles?: number[]; dts?: number[]; maxProbes?: number } = {}) {
    const b = this.w.buildings.list[i];
    await this.ensureNear(b.cx, b.cz);
    const speeds = o.speeds ?? [3.6, 7, 16], angles = o.angles ?? [0, 35, -35, 65, -65], dts = o.dts ?? [1 / 60];
    const r = b.rec.ring, probes: { x: number; z: number; nx: number; nz: number }[] = [];
    let per = 0; for (let k = 0, j = r.length - 1; k < r.length; j = k++) per += Math.hypot(r[k][0] - r[j][0], r[k][1] - r[j][1]);
    const spacing = Math.max(4, per / (o.maxProbes ?? 28));
    for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
      const ax = r[j][0], az = r[j][1], ex = r[k][0] - ax, ez = r[k][1] - az, L = Math.hypot(ex, ez);
      if (L < 1.5) continue;
      const n = Math.max(1, Math.round(L / spacing));
      for (let q = 0; q < n; q++) {
        const t = (q + 0.5) / n, x = ax + ex * t, z = az + ez * t;
        let nx = -ez / L, nz = ex / L;
        if (pointInRing(x + nx * 0.3, z + nz * 0.3, r)) { nx = -nx; nz = -nz; }
        if (pointInRing(x + nx * 0.3, z + nz * 0.3, r)) continue;
        probes.push({ x, z, nx, nz });
      }
    }
    const pens: Pen[] = []; let bots = 0, hitBots = 0, gapMax = 0, gapAt: number[] | null = null;
    for (const p of probes) {
      for (const ang of angles) {
        const a = (ang * Math.PI) / 180, ix = -p.nx, iz = -p.nz;
        const dx = ix * Math.cos(a) - iz * Math.sin(a), dz = ix * Math.sin(a) + iz * Math.cos(a);
        const sx = p.x - dx * 6, sz = p.z - dz * 6;
        if (this.w.buildings.around(sx, sz).some((q) => q.solid && pointInRing(sx, sz, q.rec.ring))) continue;
        for (const speed of speeds) for (const dt of dts) {
          const res = this.run({ x: sx, z: sz, dx, dz, speed, dt, secs: Math.min(2.5, 9 / speed + 0.6), ang });
          bots++;
          if (res.pens.length) { hitBots++; pens.push(res.pens.reduce((m, q) => (q.depth > m.depth ? q : m))); }
          if (ang === 0 && speed === 3.6) {
            const g = this.meshGap(b, res.x, res.z, res.y) - RADIUS;
            if (Number.isFinite(g) && g > gapMax && ringDist(res.x, res.z, r) < RADIUS + 0.05) { gapMax = g; gapAt = [res.x, res.z, p.nx, p.nz]; }
          }
        }
      }
      await tick();
    }
    pens.sort((a, c) => c.depth - a.depth);
    return { i, name: b.facts?.name ?? b.rec.name ?? b.rec.id, fac: b.rec.fac ?? "", probes: probes.length, bots, hitBots, worst: pens[0] ?? null, kinds: [...new Set(pens.map((q) => q.kind))], gapMax, gapAt,
      flights: new Set((b.near?.surfaces ?? []).map((s) => s.flight).filter((f) => f !== undefined)).size, surfaces: b.near?.surfaces?.length ?? 0, solidCells: b.near?.solid?.size ?? 0 };
  }

  /** Bots walk up every step flight of building i (straight on, at speeds) and into its sides. */
  async flightTest(i: number, speeds = [3.6, 7, 16]) {
    const b = this.w.buildings.list[i];
    await this.ensureNear(b.cx, b.cz);
    const fl = new Map<number, Surface[]>();
    for (const s of b.near?.surfaces ?? []) if (s.flight !== undefined) { let a = fl.get(s.flight); if (!a) fl.set(s.flight, (a = [])); a.push(s); }
    const out: { flight: number; treads: number; rise: number; speed: number; reached: boolean; maxRise: number; pens: number; worst: Pen | null; x: number; z: number; side: number; first: number }[] = [];
    // the stairs themselves: street furniture that happens to stand on a flight (a bike rack) is the prop test's business
    const obst = COLLIDE.obstacles; COLLIDE.obstacles = false;
    try {
    for (const [f, ss0] of fl) {
      // a yield (tick) lets the live game stream buildings: make sure b is still near and use its current surfaces
      if (!b.near) await this.ensureNear(b.cx, b.cz);
      const ss = (b.near?.surfaces ?? []).filter((s) => s.flight === f);
      if (!ss.length) { void ss0; continue; }
      const top = ss.reduce((m, s) => (s.y > m.y ? s : m)), low = ss.reduce((m, s) => (s.y < m.y ? s : m));
      const ox = -Math.sin(low.rot), oz = Math.cos(low.rot); // outward (+hz) = down the flight
      const sx = low.x + ox * (low.hz + 2.5), sz = low.z + oz * (low.hz + 2.5);
      const g = this.w.terrain.heightAt(sx, sz);
      for (const speed of speeds) {
        const res = this.run({ x: sx, z: sz, dx: -ox, dz: -oz, speed, dt: 1 / 60, secs: (low.hz + 2.5 + (top.hz * 2) + Math.hypot(top.x - low.x, top.z - low.z)) / speed + 0.8 });
        // side push into the landing at ground level (cheek wall)
        const tx = Math.cos(top.rot), tz = Math.sin(top.rot);
        const side = this.run({ x: top.x + tx * (top.hx + 3), z: top.z + tz * (top.hx + 3), dx: -tx, dz: -tz, speed, dt: 1 / 60, secs: 3 / speed + 0.8 });
        const pens = [...res.pens, ...side.pens];
        const first = low.y - this.w.terrain.heightAt(low.x + ox * (low.hz + 0.25), low.z + oz * (low.hz + 0.25));
        out.push({ flight: f, treads: ss.length, rise: top.y - g, speed, reached: res.maxY >= top.y - 0.05, maxRise: res.maxRise, pens: pens.length, worst: pens.sort((a, c) => c.depth - a.depth)[0] ?? null, x: top.x, z: top.z, side: side.pens.length, first });
      }
      await tick();
    }
    } finally { COLLIDE.obstacles = obst; }
    return { i, name: b.facts?.name ?? b.rec.name ?? b.rec.id, flights: out };
  }

  /** Bots charge every prop near (x,z) from 4 sides. */
  async propTest(x: number, z: number, R: number, speeds = [7, 16]) {
    const seen = new Set<object>(), rows: Record<string, { n: number; bots: number; hit: number; worst: Pen | null }> = {};
    const list = this.w.obstacles.list.filter((o) => !o.legacy && Math.hypot(o.x - x, o.z - z) < R);
    for (const o of list) {
      if (seen.has(o)) continue; seen.add(o);
      const k = o.kind ?? "?", row = (rows[k] ??= { n: 0, bots: 0, hit: 0, worst: null }); row.n++;
      for (let a = 0; a < 4; a++) {
        const ang = a * Math.PI / 2 + 0.3, dx = Math.cos(ang), dz = Math.sin(ang);
        for (const speed of speeds) {
          const res = this.run({ x: o.x - dx * 4, z: o.z - dz * 4, dx, dz, speed, dt: 1 / 60, secs: 6 / speed + 0.3, ang });
          row.bots++;
          const mine = res.pens.filter((p) => p.kind.startsWith("prop"));
          if (mine.length) { row.hit++; const wv = mine.reduce((m, q) => (q.depth > m.depth ? q : m)); if (!row.worst || wv.depth > row.worst.depth) row.worst = wv; }
        }
      }
      if (row.bots % 64 === 0) await tick();
    }
    return rows;
  }

  /** Bridges near (x,z): bots charge each railing from the deck, and walk the deck's length (no falling through). */
  async bridgeTest(x: number, z: number, R: number) {
    const out: { fac: string; len: number; rail: number; fall: number; bots: number; worst: string }[] = [];
    for (const D of this.w.bridges?.decks ?? []) {
      if (Math.hypot(D.x - x, D.z - z) > R) continue;
      const ux = Math.cos(D.rot), uz = Math.sin(D.rot), vx = -uz, vz = ux;
      let rail = 0, fall = 0, bots = 0, worst = "";
      for (let q = 1; q < 6; q++) {
        const t = -D.hx + (2 * D.hx * q) / 6;
        for (const sg of [-1, 1]) for (const speed of [7, 16]) for (const a of [0, 0.5]) {
          const dx = vx * sg * Math.cos(a) + ux * Math.sin(a), dz = vz * sg * Math.cos(a) + uz * Math.sin(a);
          const res = this.run({ x: D.x + ux * t, z: D.z + uz * t, dx, dz, speed, dt: 1 / 60, secs: 1.5 }, D.y);
          bots++;
          const [, lv] = local(D, res.x, res.z), [lu] = local(D, res.x, res.z);
          if (Math.abs(lv) > D.hz && Math.abs(lu) < D.hx) { rail++; worst = `crossed rail at ${res.x.toFixed(1)},${res.z.toFixed(1)} v=${lv.toFixed(2)}`; }
          if (res.minY < D.y - 0.3 && Math.abs(lu) < D.hx - 0.5) { fall++; worst ||= `fell to ${res.minY.toFixed(1)} (deck ${D.y.toFixed(1)})`; }
        }
        // along the deck
        for (const speed of [7, 16]) {
          const res = this.run({ x: D.x + ux * (-D.hx + 0.6) + vx * (D.hz * (q - 3) / 4), z: D.z + uz * (-D.hx + 0.6) + vz * (D.hz * (q - 3) / 4), dx: ux, dz: uz, speed, dt: 1 / 60, secs: Math.min(3, (2 * D.hx - 1.2) / speed) }, D.y);
          bots++;
          if (res.minY < D.y - 0.3) { fall++; worst ||= `fell along deck to ${res.minY.toFixed(1)}`; }
        }
      }
      out.push({ fac: D.fac, len: 2 * D.hx, rail, fall, bots, worst });
    }
    return out;
  }
}

export function installWalkQA(w: World) { (w as unknown as { qa: WalkQA }).qa = new WalkQA(w); }

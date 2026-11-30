import type { Client, Room } from "colyseus";
import { SNOW, SNOW_ZONES, snowZoneAt, type SnowMsg, type SnowZone, type ThrowMsg } from "../../shared/snowball.js";
import { awardSnowball, type Identity } from "./auth.js";

/**
 * Server-authoritative snowball fight (docs/SPECS.md §11). Clients only send `throw {dir, power}`;
 * the server spawns the ball at the thrower's server-side position, integrates the arc at 20 Hz
 * (with sub-steps), and is the only thing that decides hits, "out" state, the scoreboard and payouts.
 */
interface PlayerPos { name: string; x: number; y: number; z: number }
interface Ball { id: number; by: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; floor: number; age: number }
interface Row { name: string; hits: number; kos: number; taken: number }

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const SUB = 4; // sub-steps per tick → ≤ 0.18 m travel per step at full power

export class SnowballSim {
  private balls: Ball[] = [];
  private nextId = 1;
  private lastThrow = new Map<string, number>();
  private hits = new Map<string, number>(); // hits taken toward "out"
  private outUntil = new Map<string, number>();
  private boards = new Map<SnowZone, Map<string, Row>>();
  private payouts = new Map<string, number[]>(); // identity key → payout timestamps (in-memory; DB enforces too for signed-in)

  constructor(private room: Room, private players: () => Map<string, PlayerPos>) {
    room.clock.setInterval(() => this.step(1 / SNOW.tickHz), 1000 / SNOW.tickHz);
    room.onMessage("throw", (c: Client, m: ThrowMsg) => this.onThrow(c, m));
    room.onMessage("snow_board", (c: Client) => {
      const p = this.players().get(c.sessionId);
      const z = p && snowZoneAt(p.x, p.z);
      if (z) c.send("snow", this.board(z));
      const until = this.outUntil.get(c.sessionId);
      if (until) c.send("snow", { k: "out", target: c.sessionId, by: "", until } satisfies SnowMsg);
    });
  }

  private send(m: SnowMsg) { this.room.broadcast("snow", m); }

  isOut(id: string) { return (this.outUntil.get(id) ?? 0) > Date.now(); }

  private onThrow(c: Client, m: ThrowMsg) {
    const p = this.players().get(c.sessionId);
    const reject = (reason: Extract<SnowMsg, { k: "reject" }>["reason"]) => c.send("snow", { k: "reject", reason } satisfies SnowMsg);
    if (!p || !m || !m.dir || ![m.dir.x, m.dir.y, m.dir.z, m.power].every(finite)) return reject("bad");
    const now = Date.now();
    if (now - (this.lastThrow.get(c.sessionId) ?? 0) < SNOW.throwGapMs) return reject("rate");
    const zone = snowZoneAt(p.x, p.z);
    if (!zone) return reject("zone");
    if (this.isOut(c.sessionId)) return reject("out");
    if (this.balls.filter((b) => b.by === c.sessionId).length >= SNOW.maxInFlight) return reject("busy");
    const len = Math.hypot(m.dir.x, m.dir.y, m.dir.z);
    if (len < 1e-3) return reject("bad");
    this.lastThrow.set(c.sessionId, now);
    const power = Math.min(1, Math.max(SNOW.minPower, m.power));
    const dx = m.dir.x / len, dy = m.dir.y / len, dz = m.dir.z / len, sp = SNOW.speed * power;
    // Release slightly in front of the thrower so the ball never starts inside their own capsule.
    const h = Math.hypot(dx, dz) || 1;
    const b: Ball = {
      id: this.nextId++, by: c.sessionId,
      x: p.x + (dx / h) * 0.7, y: p.y + SNOW.release, z: p.z + (dz / h) * 0.7,
      vx: dx * sp, vy: dy * sp, vz: dz * sp, floor: p.y, age: 0,
    };
    this.balls.push(b);
    this.send({ k: "throw", id: b.id, by: b.by, x: r2(b.x), y: r2(b.y), z: r2(b.z), vx: r2(b.vx), vy: r2(b.vy), vz: r2(b.vz), t: now });
    this.row(zone, c.sessionId, p.name);
  }

  private step(dt: number) {
    if (!this.balls.length) return;
    const players = this.players(), h = dt / SUB, now = Date.now();
    const alive: Ball[] = [];
    outer: for (const b of this.balls) {
      for (let s = 0; s < SUB; s++) {
        b.vy -= SNOW.gravity * h;
        b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h; b.age += h;
        for (const [id, p] of players) {
          if (id === b.by || this.isOut(id)) continue;
          const ry = b.y - p.y;
          if (ry < SNOW.bodyLow || ry > SNOW.bodyHigh) continue;
          if ((b.x - p.x) ** 2 + (b.z - p.z) ** 2 > SNOW.hitRadius ** 2) continue;
          this.onHit(b, id, p, now);
          continue outer;
        }
        const ground = b.age < SNOW.groundGrace && b.y < b.floor;
        if (ground || b.age > SNOW.maxLife || outside(b.x, b.z, 15)) {
          this.send({ k: "miss", id: b.id, x: r2(b.x), y: r2(Math.max(b.y, b.floor)), z: r2(b.z) });
          continue outer;
        }
      }
      alive.push(b);
    }
    this.balls = alive;
  }

  private onHit(b: Ball, target: string, tp: PlayerPos, now: number) {
    const n = (this.hits.get(target) ?? 0) + 1;
    this.hits.set(target, n);
    this.send({ k: "hit", id: b.id, by: b.by, target, hits: n, x: r2(b.x), y: r2(b.y), z: r2(b.z), t: now });
    const zone = snowZoneAt(tp.x, tp.z) ?? snowZoneAt(b.x, b.z) ?? "arts_quad";
    const thrower = this.players().get(b.by);
    const tr = this.row(zone, b.by, thrower?.name ?? "?"); tr.hits++;
    const vr = this.row(zone, target, tp.name); vr.taken++;
    if (n >= SNOW.hitsToOut) {
      const until = now + SNOW.outMs;
      this.outUntil.set(target, until);
      this.hits.set(target, 0);
      tr.kos++;
      this.send({ k: "out", target, by: b.by, until });
      this.room.clock.setTimeout(() => {
        if ((this.outUntil.get(target) ?? 0) <= Date.now()) { this.outUntil.delete(target); this.send({ k: "in", target }); }
      }, SNOW.outMs);
      this.payout(b.by, target);
    }
    this.send(this.board(zone));
  }

  /** Knockout payout: ≤ SNOW.payPerHour per identity per hour, never for knocking out yourself (two tabs). */
  private payout(by: string, target: string) {
    const c = this.room.clients.find((x) => x.sessionId === by);
    const v = this.room.clients.find((x) => x.sessionId === target);
    if (!c) return;
    const id = c.auth as Identity | undefined, vid = v?.auth as Identity | undefined;
    if (id?.userId && vid?.userId && id.userId === vid.userId) return;
    const key = id?.userId || `guest:${by}`;
    const now = Date.now(), recent = (this.payouts.get(key) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= SNOW.payPerHour) { this.payouts.set(key, recent); return; }
    recent.push(now); this.payouts.set(key, recent);
    if (id?.userId) {
      awardSnowball(id.userId).then((bal) => { if (bal !== null) c.send("snow", { k: "pay", bux: SNOW.payBux, guest: false } satisfies SnowMsg); }).catch(() => {});
    } else {
      // Open-world (anonymous) players have no server economy: the client credits its local preview wallet.
      c.send("snow", { k: "pay", bux: SNOW.payBux, guest: true } satisfies SnowMsg);
    }
  }

  private row(zone: SnowZone, id: string, name: string): Row {
    let b = this.boards.get(zone);
    if (!b) this.boards.set(zone, (b = new Map()));
    let r = b.get(id);
    if (!r) b.set(id, (r = { name, hits: 0, kos: 0, taken: 0 }));
    r.name = name;
    return r;
  }

  private board(zone: SnowZone): SnowMsg {
    const rows = [...(this.boards.get(zone) ?? new Map<string, Row>()).entries()]
      .map(([id, r]) => ({ id, ...r }))
      .sort((a, b) => b.kos - a.kos || b.hits - a.hits || a.taken - b.taken)
      .slice(0, 8);
    return { k: "board", zone, rows };
  }

  leave(id: string) {
    this.lastThrow.delete(id); this.hits.delete(id); this.outUntil.delete(id);
    this.balls = this.balls.filter((b) => b.by !== id);
    for (const [zone, b] of this.boards) if (b.delete(id)) this.send(this.board(zone));
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100;
function outside(x: number, z: number, margin: number) {
  return Object.values(SNOW_ZONES).every((r) => x < r.x0 - margin || x > r.x1 + margin || z < r.z0 - margin || z > r.z1 + margin);
}

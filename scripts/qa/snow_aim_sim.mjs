#!/usr/bin/env node
// STORY snowball sparring: hit rate of the aim assist (client/src/events/snowAim.ts) against a swaying partner, flown
// like events/snowball.ts flies it (partner moves, then the ball in ≤ 0.2 m sub-steps; same capsule, ground drop) at
// 20 and 60 fps. "old" mirrors the assist before snowAim.ts (fixed power, chest-height loft). Exits 1 below 90 %.
// Usage: node scripts/qa/snow_aim_sim.mjs [trials=6000]
import { sparAim, palSway, SPAWN_AHEAD } from "../../client/src/events/snowAim.ts";
const SNOW = { gravity: 9.8, speed: 14, minPower: 0.3, release: 1.4, hitRadius: 0.6, bodyLow: -0.1, bodyHigh: 1.4, maxLife: 3, groundGrace: 2 }; // shared/snowball.ts
const N = +process.argv[2] || 6000;
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

function oldAim(P, pal, power) {
  const v = SNOW.speed * Math.max(SNOW.minPower, power), g = SNOW.gravity; let tx = pal.x, tz = pal.z, th = Math.PI / 4;
  for (let it = 0; it < 3; it++) {
    const d = Math.max(0.5, Math.hypot(tx - P.x, tz - P.z) - 0.7), dy = pal.y + 0.8 - (P.y + SNOW.release);
    const disc = v ** 4 - g * (g * d * d + 2 * dy * v * v);
    th = disc >= 0 ? Math.atan((v * v - Math.sqrt(disc)) / (g * d)) : Math.PI / 4;
    const t = d / Math.max(0.1, v * Math.cos(th)), k = palSway(pal.phase + t); tx = pal.hx + pal.lx * k; tz = pal.hz + pal.lz * k;
  }
  const dd = Math.hypot(tx - P.x, tz - P.z); return { x: (tx - P.x) / dd * Math.cos(th), y: Math.sin(th), z: (tz - P.z) / dd * Math.cos(th), power };
}
function trial(dt, which, dist, power) {
  const P = { x: 0, y: 0, z: 0 }, a = rnd() * 2 * Math.PI;
  const pal = { hx: Math.cos(a) * dist, hz: Math.sin(a) * dist, lx: -Math.sin(a), lz: Math.cos(a), phase: rnd() * 20, y: (rnd() - 0.5) * 0.6, x: 0, z: 0 };
  const upd = () => { const k = palSway(pal.phase); pal.x = pal.hx + pal.lx * k; pal.z = pal.hz + pal.lz * k; }; upd();
  const d = which === "old" ? oldAim(P, pal, power) : sparAim(P, pal, power, SNOW);
  const hl = Math.hypot(d.x, d.z) || 1, sp = SNOW.speed * Math.max(SNOW.minPower, d.power);
  const b = { x: P.x + d.x / hl * SPAWN_AHEAD, y: P.y + SNOW.release, z: P.z + d.z / hl * SPAWN_AHEAD, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp }; let age = 0;
  while (age < SNOW.maxLife + 0.5) {
    pal.phase += dt; upd();
    const n = Math.max(1, Math.min(24, Math.ceil((Math.hypot(b.vx, b.vy, b.vz) * dt) / 0.2))), h = dt / n;
    for (let i = 0; i < n; i++) {
      age += h; b.vy -= SNOW.gravity * h; b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      const ry = b.y - pal.y;
      if (ry >= SNOW.bodyLow && ry <= SNOW.bodyHigh && (b.x - pal.x) ** 2 + (b.z - pal.z) ** 2 <= SNOW.hitRadius ** 2) return 1;
      if (age < SNOW.groundGrace + 1 && b.y < P.y - 0.6) return 0;
    }
  }
  return 0;
}
const CASES = [["d 5–17 m, power 0.6–1.0", 5, 17, 0.6, 1], ["d 6–13 m (partners' spots), power 0.45–1.0 (any hold)", 6, 13, 0.45, 1]];
let worst = 100;
for (const [label, d0, d1, p0, p1] of CASES) for (const fps of [20, 60]) {
  const r = {};
  for (const which of ["old", "new"]) { seed = 7; let h = 0; for (let i = 0; i < N; i++) h += trial(1 / fps, which, d0 + rnd() * (d1 - d0), p0 + rnd() * (p1 - p0)); r[which] = (100 * h) / N; }
  worst = Math.min(worst, r.new);
  console.log(`${label} @ ${fps} fps: old ${r.old.toFixed(1)} %  →  new ${r.new.toFixed(1)} %`);
}
console.log(worst >= 90 ? `OK (worst ${worst.toFixed(1)} %)` : `FAIL: worst ${worst.toFixed(1)} % < 90 %`);
process.exit(worst >= 90 ? 0 : 1);

#!/usr/bin/env node
/**
 * Schoellkopf Field Goal pass-rate model. Loads the game's OWN kick physics and judge
 * (client/src/activities/games/field_goal_sim.ts, transpiled with esbuild) and plays 10-kick runs with simulated
 * players, in calm air and in an 8 m/s wind from several directions (the live Ithaca wind is capped in-game).
 *
 * A player: puts the aim ring somewhere in the green zone (error σ_aim m around their pick, and sometimes ignores the
 * wind and aims dead centre), then holds KICK and lets go aiming for the middle of the green band — release timing
 * error σ_t seconds with a lateness bias. The button-masher aims anywhere and lets go whenever.
 * Target: casual players pass (≥ 6/10) about 70–80% of runs; skilled ~always; mashers rarely.
 * The in-browser bot (node scripts/qa/games.cjs --only=field_goal) checks the real game end-to-end.
 * Usage: node scripts/qa/field_goal_model.cjs [runs=4000]
 */
const fs = require("fs"), path = require("path");
const esbuild = require("esbuild");
const src = fs.readFileSync(path.join(__dirname, "../../client/src/activities/games/field_goal_sim.ts"), "utf8");
const { code } = esbuild.transformSync(src, { loader: "ts", format: "cjs" });
const m = { exports: {} }; new Function("module", "exports", code)(m, m.exports);
const S = m.exports;

const N = +(process.argv[2] || 4000);
let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const gauss = () => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };

const BOTS = {
  "skilled (aim σ0.25 m, release σ45 ms)": { aim: 0.25, spread: 0.3, ignoreWind: 0, sigma: 0.045, bias: 0.01 },
  "casual (aim σ0.6 m, release σ110 ms, +40 ms late, 15% ignore wind)": { aim: 0.6, spread: 0.7, ignoreWind: 0.15, sigma: 0.11, bias: 0.04 },
  "first-timer (aim σ0.9 m, release σ150 ms, +60 ms late, 30% ignore wind)": { aim: 0.9, spread: 0.9, ignoreWind: 0.3, sigma: 0.15, bias: 0.06 },
  "button-masher (aims anywhere, lets go any time)": { mash: true },
};
const WINDS = [["calm", 0, 0], ["8 m/s crosswind (from W)", 8, 270], ["8 m/s headwind (from N)", 8, 0], ["8 m/s tailwind (from S)", 8, 180], ["8 m/s quartering (from NE)", 8, 45]];

function run(bot, ms, dir) {
  const w = S.windVec(ms, dir); let made = 0; const per = [];
  for (let k = 0; k < S.DIST_YD.length; k++) {
    const dist = S.DIST_YD[k], sx = (r() - 0.5) * 8, z = S.aimZone(sx, dist, w);
    let aimX, hold;
    if (bot.mash) { aimX = (r() - 0.5) * 8; hold = r() * 2.6; }
    else {
      const pick = (r() < bot.ignoreWind ? 0 : z.c) + (r() - 0.5) * bot.spread * z.half; // somewhere in the green
      aimX = pick + gauss() * bot.aim;
      const target = ((z.need + z.top) / 2) * S.FILL_S; // middle of the green band on the way up
      hold = target + bot.bias + gauss() * bot.sigma;
    }
    const f = S.fly(sx, dist, aimX, S.meter(hold), w, z.top, 0);
    if (f.result === "good") made++;
    per.push(f.result === "good");
  }
  return { made, per };
}

console.log(`Field Goal model: ${N} runs per row, pass = ${S.PASS}/10 · kicks ${S.DIST_YD.join(", ")} yd · wind capped at ${S.WIND_CAP} m/s`);
// the green band per kick (calm and worst headwind) — the power window a player has
for (const [name, ms, dir] of [WINDS[0], WINDS[2], WINDS[1]]) {
  const w = S.windVec(ms, dir);
  console.log(`  green band ${name.padEnd(26)} ${S.DIST_YD.map((d) => { const z = S.aimZone(0, d, w); return `${d}:${z.need.toFixed(2)}–${z.top.toFixed(2)}${Math.abs(z.c) > 0.05 ? ` aim ${z.c > 0 ? "+" : ""}${z.c.toFixed(1)}m` : ""}`; }).join("  ")}`);
}
for (const [wn, ms, dir] of WINDS) {
  console.log(`\n${wn}`);
  for (const [bn, bot] of Object.entries(BOTS)) {
    let pass = 0, made = 0; const byKick = Array(10).fill(0);
    for (let i = 0; i < N; i++) { const o = run(bot, ms, dir); pass += o.made >= S.PASS; made += o.made; o.per.forEach((g, k) => (byKick[k] += g)); }
    console.log(`  ${bn.padEnd(72)} pass ${String(Math.round((100 * pass) / N)).padStart(3)}%  avg ${(made / N).toFixed(1)}/10  by kick ${byKick.map((v) => Math.round((100 * v) / N)).join(" ")}`);
  }
}

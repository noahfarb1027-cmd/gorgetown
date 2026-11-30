/**
 * Big Red Bikes ride-model tests (client/src/bike/physics.ts), pure functions under node:
 *   npx tsx scripts/qa/bike_physics.ts
 * Flat top speed seated / standing, stopping distance, coasting down Libe Slope's grade, a 10 % climb, lean limit,
 * steady-turn lean vs atan(v²/(g·r)), speed-dependent turn radius, wheel / crank sync, gears, hop height, walk-back.
 */
import { BIKE, newRide, rideStep, leanFor, minRadius, maxYawRate, development, type RideIn } from "../../client/src/bike/physics";

let fails = 0;
const ok = (name: string, cond: boolean, info = "") => { if (!cond) fails++; console.log(`${cond ? "✓" : "✗"} ${name}${info ? `  (${info})` : ""}`); };
const DT = 1 / 120;
const IN = (o: Partial<RideIn> = {}): RideIn => ({ pedal: 0, brake: 0, steer: 0, stand: false, hop: false, ...o });
const deg = (r: number) => (r * 180) / Math.PI;

// flat top speed
{
  const s = newRide();
  for (let t = 0; t < 60; t += DT) rideStep(s, IN({ pedal: 1 }), 0, DT);
  ok("flat top speed seated 8.5 ± 0.2 m/s", Math.abs(s.v - 8.5) <= 0.2, `${s.v.toFixed(2)} m/s`);
  const s2 = newRide();
  for (let t = 0; t < 60; t += DT) rideStep(s2, IN({ pedal: 1, stand: true }), 0, DT);
  ok("flat top speed standing 11.5 ± 0.3 m/s", Math.abs(s2.v - 11.5) <= 0.3, `${s2.v.toFixed(2)} m/s`);
  // acceleration feel: 0 → 7 m/s seated
  const s3 = newRide(); let t7 = 0;
  for (let t = 0; t < 30 && s3.v < 7; t += DT) { rideStep(s3, IN({ pedal: 1 }), 0, DT); t7 = t; }
  ok("0 → 7 m/s seated in 3–8 s", t7 >= 3 && t7 <= 8, `${t7.toFixed(2)} s`);
}
// braking
{
  const s = newRide(); s.v = 8.5; let d = 0, t = 0;
  while (s.v > 0.01 && t < 10) { rideStep(s, IN({ brake: 1 }), 0, DT); d += s.v * DT; t += DT; }
  ok("stopping distance from 8.5 m/s ≤ 7 m", d <= 7, `${d.toFixed(2)} m in ${t.toFixed(2)} s`);
  ok("braking never reverses at speed", s.v >= -0.01, `${s.v.toFixed(3)}`);
  // held at a stop: walks it back slowly
  for (let k = 0; k < 240; k++) rideStep(s, IN({ brake: 1 }), 0, DT);
  ok("S at a stop walks it back ≤ 1.2 m/s", s.v < -0.3 && s.v >= -BIKE.REVERSE - 1e-6, `${s.v.toFixed(2)} m/s`);
}
// slopes: Libe Slope's steep path (≈ 12 % here: 30 m drop over 250 m) coasting from rest; a 10 % climb
{
  const grade = 0.12, sin = grade / Math.hypot(1, grade);
  const s = newRide(); let x = 0, t = 0;
  while (x < 250 && t < 120) { rideStep(s, IN(), -sin, DT); x += s.v * DT; t += DT; }
  ok("coasting down a 12 % grade reaches ≥ 12 m/s within 250 m", s.v >= 12, `${s.v.toFixed(2)} m/s after ${x.toFixed(0)} m`);
  ok("downhill cap 16 m/s", s.v <= BIKE.VMAX + 1e-6);
  const c = newRide();
  for (let k = 0; k < 120 / DT; k++) rideStep(c, IN({ pedal: 1 }), 0.1 / Math.hypot(1, 0.1), DT);
  ok("10 % climb seated settles at 3.5–6 m/s", c.v > 3.5 && c.v < 6, `${c.v.toFixed(2)} m/s, gear ${c.gear + 1}`);
  ok("climb shifts into the low gears", c.gear <= 1, `gear ${c.gear + 1}`);
  const c2 = newRide();
  for (let k = 0; k < 120 / DT; k++) rideStep(c2, IN({ pedal: 1, stand: true }), 0.1 / Math.hypot(1, 0.1), DT);
  ok("standing climbs faster than seated", c2.v > c.v + 0.8, `${c2.v.toFixed(2)} vs ${c.v.toFixed(2)} m/s`);
  // a foot down holds it on a gentle hill
  const h = newRide();
  for (let k = 0; k < 240; k++) rideStep(h, IN(), 0.05, DT);
  ok("stopped on a 5 % hill: held by a foot down", Math.abs(h.v) < 0.2, `${h.v.toFixed(3)} m/s`);
}
// lean
{
  const s = newRide(); s.v = 12;
  let worst = 0;
  for (let k = 0; k < 600; k++) { s.v = 12; rideStep(s, IN({ steer: 1, pedal: 1 }), 0, DT); worst = Math.max(worst, Math.abs(s.lean + s.counter)); }
  ok("lean clamped to ±25°", worst <= BIKE.LEAN_MAX + 0.061 && Math.abs(s.lean) <= BIKE.LEAN_MAX + 1e-9, `max ${deg(worst).toFixed(1)}°, settled ${deg(s.lean).toFixed(1)}°`);
  // steady turn: r = 15 m at 7 m/s → atan(v²/(g r)) = 18.4°
  const v = 7, r = 15, w = v / r, want = Math.atan((v * v) / (9.81 * r));
  const st = newRide(); st.v = v;
  const steer = w / maxYawRate(v);
  for (let k = 0; k < 600; k++) { st.v = v; rideStep(st, IN({ steer }), 0, DT); }
  ok("steady turn r=15 m at 7 m/s: lean within 10 % of atan(v²/gr)", Math.abs(st.lean - want) <= 0.1 * want, `${deg(st.lean).toFixed(2)}° vs ${deg(want).toFixed(2)}°, ω ${st.yawRate.toFixed(3)} vs ${w.toFixed(3)}`);
  ok("leanFor matches the formula", Math.abs(leanFor(7, w) - want) < 1e-9);
  const sl = newRide(); sl.v = 6;
  for (let k = 0; k < 600; k++) { sl.v = 6; rideStep(sl, IN({ steer: -1 }), 0, DT); }
  ok("right turn leans right (negative)", sl.lean < -0.1 && sl.yawRate < 0, `${deg(sl.lean).toFixed(1)}°`);
}
// turn radius grows with speed
{
  const r3 = minRadius(3), r6 = minRadius(6), r10 = minRadius(10);
  ok("tightest turn radius grows with speed", r3 < r6 && r6 < r10, `3 m/s ${r3.toFixed(1)} m · 6 m/s ${r6.toFixed(1)} m · 10 m/s ${r10.toFixed(1)} m`);
  ok("slow pivot when stopped", maxYawRate(0) > 0.5);
}
// wheels and cranks in sync with speed
{
  const s = newRide(); let dist = 0; const w0 = s.wheel;
  for (let k = 0; k < 20 / DT; k++) { rideStep(s, IN({ pedal: 1 }), 0, DT); dist += s.v * DT; }
  ok("wheel angle = distance / r", Math.abs((s.wheel - w0) * BIKE.WHEEL_R - dist) < 1e-6, `${dist.toFixed(1)} m`);
  // steady cruise: crank turns = distance / development
  const c = newRide(); c.v = 6; c.gear = 1; for (let k = 0; k < 60; k++) rideStep(c, IN({ pedal: 0.9 }), 0, DT);
  const cr0 = c.crank; let exp = 0;
  for (let k = 0; k < 240; k++) { rideStep(c, IN({ pedal: 0.9 }), 0, DT); exp += (c.v * DT) / development(c.gear); }
  const turns = (c.crank - cr0) / (2 * Math.PI);
  ok("crank turns = distance / development (gear)", Math.abs(turns - exp) < 0.01, `${turns.toFixed(3)} vs ${exp.toFixed(3)} turns, gear ${c.gear + 1}, ${(c.cadence * 60).toFixed(0)} rpm`);
  ok("cadence 50–95 rpm at cruise", c.cadence * 60 > 50 && c.cadence * 60 < 95, `${(c.cadence * 60).toFixed(0)} rpm`);
  // coasting: the pedals stop and settle level
  for (let k = 0; k < 240; k++) rideStep(c, IN(), 0, DT);
  ok("coasting settles the cranks level", Math.abs(Math.sin(c.crank)) < 0.02 && !c.pedalling);
}
// hop
{
  const s = newRide(); s.v = 5; let top = 0, air = 0;
  rideStep(s, IN({ hop: true }), 0, DT);
  for (let k = 0; k < 120; k++) { rideStep(s, IN({ steer: 1 }), 0, DT); top = Math.max(top, s.h); if (s.h > 0) air += DT; }
  ok("bunny hop 0.25–0.45 m", top > 0.25 && top < 0.45, `${top.toFixed(2)} m, ${air.toFixed(2)} s in the air`);
  ok("hop lands", s.h === 0);
}
console.log(fails ? `\n${fails} FAILED` : "\nall bike physics tests passed");
process.exit(fails ? 1 : 0);

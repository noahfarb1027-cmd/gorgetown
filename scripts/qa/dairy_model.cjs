#!/usr/bin/env node
/**
 * Dairy Bar Scoop pass-rate model: replays the rules of client/src/activities/games/dairy_scoop.ts (DAIRY constants,
 * makeOrder, orderTime, swingRate, drop window, toss, serve, pass rule) for simulated players, BEFORE (the old
 * flavour-only tickets: 6 cones, drop timing, wrong flavour = lost scoop) and AFTER the clarity pass (holder → scoops →
 * topping → Serve, a guided practice order, tub hints, toss). 3000 shifts per player type.
 * A "casual first-timer" should pass about 70–80% of the time.
 * The in-browser bot (node scripts/qa/games.cjs --only=dairy_scoop) checks the real game end to end.
 * Usage: node scripts/qa/dairy_model.cjs [--n=3000]
 */
const N = +((process.argv.find((a) => a.startsWith("--n=")) || "").slice(4) || 3000);
let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function gauss() { let u = 0; while (!u) u = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * R()); }
/** a human delay: mean m, ±30 % log-normal spread, never under 0.15 s */
const human = (m) => Math.max(0.15, m * Math.exp(0.3 * gauss() - 0.045));

// ── AFTER: mirrors dairy_scoop.ts ──
const DAIRY = { SHIFT: 75, PASS: +((process.argv.find((a) => a.startsWith("--pass=")) || "").slice(7) || 6), TOL: 0.15, AMP: 0.5, GUIDE_T: 40, HINT_ORDERS: 3 };
const NF = 6, NC = 3, NT = 3;
function makeOrder(k, r, guided) {
  r(); // customer name
  if (guided) return { cont: 1, scoops: [Math.floor(r() * NF)], top: 0 };
  const maxS = k < 2 ? 1 : k < 5 ? 2 : 3, n = 1 + Math.floor(r() * maxS);
  const pool = [...Array(NF).keys()], scoops = [];
  for (let i = 0; i < n; i++) scoops.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  const cont = Math.floor(r() * NC), top = k >= 1 && r() < 0.5 ? Math.floor(r() * NT) : -1;
  return { cont, scoops, top };
}
const orderTime = (o, k) => 11 + 3.5 * o.scoops.length + (o.top >= 0 ? 2 : 0) - Math.min(3, 0.3 * k);
const swingRate = (k, guided) => (guided ? 1.3 : Math.min(2.3, 1.8 + 0.07 * k));

/**
 * One shift. Player: read (s, per new ticket), act (s per pick), conf (chance a pick is the wrong item without the tub
 * hint; ×hintMul with it), notice (chance a wrong pick is caught from the "That's X, order wants Y" line before
 * dropping), mu/sigma (drop timing error, s), lead (min time to the crossing they aim for), newbie (hints all shift),
 * learn (first-timer slowness: reading and picks take ×(1 + learn·e^(−order/3)), i.e. +50 % on order 1, +13 % by order 5).
 */
function after(P) {
  let t = DAIRY.SHIFT, served = 0, failed = 0, k = 0, guided = true, ph = 0, wrongs = 0, missed = 0, score = 0;
  let order = makeOrder(0, R, true), orderMax = DAIRY.GUIDE_T, orderT = orderMax, expired = false;
  const hint = () => guided || k < DAIRY.HINT_ORDERS || P.newbie;
  const wait = (d) => { if (!guided) t -= d; orderT -= d; ph += d * swingRate(k, guided); if (orderT <= 0) expired = true; return t > 0 && !expired; };
  const A = () => P.act * (1 + (P.learn ?? 0) * Math.exp(-k / 3)); // first-timers speed up over the first orders
  const conf = () => P.conf * (hint() ? P.hintMul : 1);
  const next = () => { if (guided) guided = false; else k++; order = makeOrder(k, R, false); orderMax = orderTime(order, k); orderT = orderMax; expired = false; };
  // pick an item from a group of n: returns the picked index (maybe wrong), after the act delay
  const pick = (want, n) => (R() < conf() ? (want + 1 + Math.floor(R() * (n - 1))) % n : want);
  while (t > 0) {
    let ok = wait(human(P.read * (guided ? 1.5 : 1 + (P.learn ?? 0) * Math.exp(-k / 3))));
    // holder
    while (ok) { const c = pick(order.cont, NC); ok = wait(human(A())); if (!ok) break; if (c === order.cont) break; ok = wait(human(A() * 0.6)); /* reads the line, re-picks */ }
    // scoops
    for (let i = 0; ok && i < order.scoops.length; ) {
      const w = order.scoops[i]; let f = pick(w, NF); ok = wait(human(A())); if (!ok) break;
      if (f !== w && R() < P.notice) { ok = wait(human(A() * 0.5)); if (!ok) break; f = w; } // caught it at pick time
      // aim at the first crossing of the cone at least `lead` s ahead; press with timing error
      const om = swingRate(k, guided), nextCross = Math.ceil((ph + P.lead * om) / Math.PI) * Math.PI;
      ok = wait((nextCross - ph) / om); if (!ok) break;
      const e = P.mu + P.sigma * gauss(), x = DAIRY.AMP * Math.sin(om * e); // error around the crossing
      if (Math.abs(x) > DAIRY.TOL) { missed++; orderT -= 1.5; ok = wait(0.3); continue; } // splat: re-load
      if (f !== w) { wrongs++; ok = wait(human(A() * 1.2)); /* sees the red verdict, tosses */ continue; }
      score += Math.round(30 + 50 * (1 - Math.abs(x) / DAIRY.TOL)); i++;
    }
    // topping
    while (ok && order.top >= 0) { const tp = pick(order.top, NT); ok = wait(human(A())); if (!ok) break; if (tp === order.top) break; ok = wait(human(A() * 0.6)); }
    // serve
    if (ok) ok = wait(human(A() * 0.8));
    if (t <= 0) break;
    if (ok) { if (!guided) { served++; score += 30 * (1 + order.scoops.length + (order.top >= 0 ? 1 : 0)) + Math.round(70 * Math.max(0, orderT / orderMax)); } }
    else if (expired && !guided) failed++;
    next();
  }
  return { passed: served >= DAIRY.PASS, served, failed, wrongs, missed, score: Math.min(3000, score) };
}

// ── BEFORE: the old flavour-only tickets (tutorial counted, 6 to pass, wrong flavour or miss = scoop lost −2 s) ──
function before(P) {
  const SHIFT = 75, TOL = 0.13, AMP = 0.5;
  let t = SHIFT, served = 0, tutorial = true, ph = 0, order, orderT, expired;
  const newOrder = () => { const n = tutorial ? 1 : 1 + Math.floor(R() * Math.min(3, 1 + served / 2)); order = Array.from({ length: n }, () => Math.floor(R() * 6)); orderT = tutorial ? 30 : Math.max(8, 9 + n * 3 - served * 0.4); expired = false; };
  const rate = () => (tutorial ? 1.6 : 2.1 + served * 0.12);
  const wait = (d) => { if (!tutorial) t -= d; orderT -= d; ph += d * rate(); if (orderT <= 0) expired = true; return t > 0 && !expired; };
  const A = () => P.act * (1 + (P.learn ?? 0) * Math.exp(-served / 3));
  newOrder();
  while (t > 0) {
    let ok = wait(human(P.read * (1 + (P.learn ?? 0) * Math.exp(-served / 3))));
    for (let i = 0; ok && i < order.length; ) {
      const w = order[i]; let f = R() < P.conf * (tutorial ? P.hintMul : 1) * 1.3 ? (w + 1 + Math.floor(R() * 5)) % 6 : w; // tubs unlabelled in 3D, coffee ≈ chocolate
      ok = wait(human(A())); if (!ok) break;
      if (f !== w && R() < P.notice * 0.5) { ok = wait(human(A() * 0.5)); f = w; if (!ok) break; } // only the tutorial coached a wrong pick
      const om = rate(), nextCross = Math.ceil((ph + P.lead * om) / Math.PI) * Math.PI;
      ok = wait((nextCross - ph) / om); if (!ok) break;
      const e = P.mu + P.sigma * gauss(), x = AMP * Math.sin(om * e);
      if (Math.abs(x) > TOL || f !== w) { orderT -= 2; ok = wait(0.3); continue; }
      i++;
    }
    if (t <= 0) break;
    if (ok) served++;
    if (tutorial) tutorial = false;
    newOrder();
  }
  return { passed: served >= 6, served };
}

const PLAYERS = {
  "expert (fast, precise)": { read: 0.6, act: 0.35, conf: 0.01, hintMul: 0.5, notice: 0.95, mu: 0, sigma: 0.04, lead: 0.3 },
  "returning casual (no hints after order 3)": { read: 1.6, act: 0.9, conf: 0.1, hintMul: 0.35, notice: 0.7, mu: 0.04, sigma: 0.11, lead: 0.45 },
  "casual first-timer (learning, σ 120 ms)": { read: 2.0, act: 1.0, learn: 0.5, conf: 0.12, hintMul: 0.35, notice: 0.7, mu: 0.04, sigma: 0.12, lead: 0.45, newbie: true },
  "slow first-timer (σ 150 ms, 1.3 s/pick)": { read: 2.5, act: 1.3, learn: 0.5, conf: 0.16, hintMul: 0.4, notice: 0.6, mu: 0.05, sigma: 0.15, lead: 0.5, newbie: true },
  "lost (σ 220 ms, 30 % wrong picks)": { read: 3, act: 1.6, learn: 0.5, conf: 0.3, hintMul: 0.7, notice: 0.4, mu: 0.08, sigma: 0.22, lead: 0.5, newbie: true },
};
for (const [ver, fn] of [["before", before], ["after", after]]) {
  console.log(`\n${ver}${ver === "after" ? ` (pass = ${DAIRY.PASS} right orders in ${DAIRY.SHIFT} s)` : " (pass = 6 cones in 75 s)"}`);
  for (const [name, P] of Object.entries(PLAYERS)) {
    let pass = 0, sv = 0, fl = 0, sc = 0;
    for (let i = 0; i < N; i++) { const o = fn(P); pass += o.passed; sv += o.served; fl += o.failed ?? 0; sc += o.score ?? 0; }
    console.log(`  ${name.padEnd(44)} pass ${(100 * pass / N).toFixed(0).padStart(3)}%  served ${(sv / N).toFixed(1).padStart(4)}${ver === "after" ? `  failed ${(fl / N).toFixed(1)}  score ${Math.round(sc / N)}` : ""}`);
  }
}

// 3 · The Waterfall Run (activities/waterfall/run.ts) on a Big Red Bike, at 4× speed: across the Stewart Ave Bridge
// over Fall Creek (checkpoint 3), along the north rim and onto the suspension bridge (checkpoint 4), with the run's
// timer, next-checkpoint line and splits on screen and the checkpoint toasts.
// The run is started for real (marker → intro card → 3-2-1); the first two legs are crossed off screen by a carrier
// that moves the runner at a bike's pace (like the game's own DEV autopilot, within the run's anti-teleport rule), so
// the recorded part starts on Stewart Ave just south of the bridge, on the bike, with real riding from there on.
const AP = require("./ap.cjs");
const ROUTE = [[-515, -541], [-497, -545], [-482, -552], [-471, -563], [-466, -578], [-464, -604], [-463, -628], [-462, -642], [-452, -648], [-420, -649], [-380, -648], [-330, -648], [-280, -648], [-230, -647], [-195, -646], [-178, -641], [-170, -630], [-163, -612], [-161, -590], [-162, -564], [-162, -540], [-161, -524]];
const until = async (K, test, max = 900, every = 4) => { for (let i = 0; i < max; i++) { if (await K.ev(test)) return true; await K.L.frame(K.page, 1 / 30, { render: i % every === every - 1 }); } return false; };
module.exports = {
  date: "2026-10-15", hour: 16.2,
  seconds: 14,
  poster: 3.6,
  caps: (fmt) => [{ a: 0.4, b: 3.4, k: "Fall Creek gorge · 4× speed", t: "Waterfall Run", s: "Seven bridges and overlooks against the clock" }],
  async setup(K) {
    await K.ev(AP);
    await K.ev(() => { const g = window.__gt, av = g.player.avatar; av.showTag(false); av.showTag = () => {}; localStorage.removeItem("gt_wfr_v1"); });
    // the start marker at the College Ave bridge: E → intro card → Enter → 3-2-1
    await K.ev(() => { window.__gt.tp(-112, 399); window.__gt.player.faceToward(-112, 430, 0.3); });
    await K.settle(60);
    await K.ev(() => { window.__gt.play("waterfall_run"); });
    if (!(await until(K, () => !!document.querySelector(".wfr-layer .wfr-card")))) throw new Error("no intro card");
    await K.press("Enter");
    if (!(await until(K, () => window.__gt.wfr.state === "run", 600))) throw new Error("run did not start");
    // carrier: straight legs at 10 m/s, at the course's height (never in the water), through checkpoints 1 and 2, then
    // to Stewart Ave south of the Fall Creek bridge
    await K.ev(() => {
      const g = window.__gt, W = g.world, P = g.player.pos;
      const legs = [[-540, -600], [-515, -562], [-515, -541]];
      window.__carry = { legs, i: 0, y0: P.y, from: [P.x, P.z], q: P.clone() };
      window.__carryStep = (dt) => {
        const C = window.__carry; if (!C || C.i >= C.legs.length) return true;
        const Q = C.q; // its own point, copied onto the runner (collisions would push a straight line off course)
        const [tx, tz] = C.legs[C.i], dx = tx - Q.x, dz = tz - Q.z, d = Math.hypot(dx, dz), st = Math.min(d, 10 * dt);
        const y1 = W.floorAt(tx, tz, 999), L = Math.hypot(tx - C.from[0], tz - C.from[1]) || 1, k = 1 - d / L;
        const nx = Q.x + (d ? dx / d * st : 0), nz = Q.z + (d ? dz / d * st : 0);
        const y = Math.max(C.y0 + (y1 - C.y0) * Math.min(1, Math.max(0, k)), W.terrain.heightAt(nx, nz) + 2.5);
        Q.set(nx, y + 0.05, nz); P.copy(Q); g.player.vel.set(0, 0, 0); g.player.ry = Math.atan2(-dx, -dz);
        if (d < 0.5) { C.i++; C.y0 = y1; C.from = [tx, tz]; }
        return C.i >= C.legs.length;
      };
    });
    // checkpoints 1 and 2 with the game's own DEV autopilot (QA builds: straight at the next checkpoint at the course's
    // height, at 10 m/s — a bike's pace), then the carrier for the last bit, around the house below the falls
    await K.ev(() => { window.__gt.wfr.dev.autopilot = 10; });
    for (let i = 0; i < 20000; i++) {
      const s = await K.ev(() => ({ next: window.__gt.wfr.next, st: window.__gt.wfr.state }));
      if (s.next >= 2 || s.st !== "run") break;
      await K.L.frame(K.page, 1 / 30, { render: i % 40 === 39 });
      if (i % 300 === 0) console.log("  auto", JSON.stringify(await K.ev(() => ({ s: window.__gt.wfr.state, next: window.__gt.wfr.next, p: window.__gt.player.pos.toArray().map(Math.round), v: window.__gt.wfr.lastVoid }))));
    }
    await K.ev(() => { const g = window.__gt; g.wfr.dev.autopilot = 0; const C = window.__carry, P = g.player.pos; C.q.copy(P); C.y0 = P.y; C.from = [P.x, P.z]; });
    for (let i = 0; i < 20000; i++) {
      const done = await K.ev(() => window.__carryStep(1 / 30));
      if (done) break;
      await K.L.frame(K.page, 1 / 30, { render: i % 40 === 39 });
      if (i % 300 === 0) console.log("  carry", JSON.stringify(await K.ev(() => ({ s: window.__gt.wfr.state, next: window.__gt.wfr.next, p: window.__gt.player.pos.toArray().map(Math.round), v: window.__gt.wfr.lastVoid }))));
    }
    const st = await K.ev(() => ({ s: window.__gt.wfr.state, next: window.__gt.wfr.next, splits: window.__gt.wfr.splits.slice() }));
    console.log("after carry", JSON.stringify(st));
    if (st.s !== "run" || st.next !== 2) throw new Error("run lost");
    await K.ev(() => { window.__carry = null; });
    await K.sim(1);
    // a personal best on wheels to race against (a little slower than this run will be): green splits
    await K.ev(([s1, s2]) => {
      const sp = [s1 * 1.04, s2 * 1.04, s2 + 31000, s2 + 76000, s2 + 140000, s2 + 150000, s2 + 230000];
      localStorage.setItem("gt_wfr_v1", JSON.stringify({ v: 1, best: { bike: { ms: sp[6], splits: sp, at: Date.now() - 864e5 * 3 } }, runs: 4 }));
    }, st.splits);
    await K.ev(() => window.__gt.bikes.call());
    await K.sim(4);
    await K.ev(() => { const b = window.__gt.bikes; if (b.own) b.getOn(b.own); });
    for (let i = 0; i < 20 && (await K.ev(() => window.__gt.bikes.mode)) !== "ride"; i++) await K.sim(0.5);
    if ((await K.ev(() => window.__gt.bikes.mode)) !== "ride") throw new Error("not riding");
    await K.key("ShiftLeft");
    await K.ev(([R]) => window.__apSet(R, { side: 1.2, pedal: 1, reach: 5 }), [ROUTE]);
    for (let i = 0; i < 600; i++) {
      const p = await K.ev(() => [window.__gt.player.pos.x, window.__gt.player.pos.z]);
      if (Math.hypot(p[0] + 482, p[1] + 552) < 5) break;
      await K.L.frame(K.page, 1 / 30, { render: i % 3 === 2, before: "() => window.__apStep()" });
    }
    console.log("record start", JSON.stringify(await K.ev(() => ({ v: window.__gt.bikes.ride.v, mode: window.__gt.wfr.mode, s: window.__gt.wfr.state }))));
    await K.keep(".wfr-hud"); await K.keep(".gt-toasts");
    await K.ev(() => { const s = document.createElement("style"); s.textContent = ".wfr-hud { zoom: 1.7; } .wfr-quit { display: none !important; } .gt-toasts { zoom: 1.5; }"; document.head.appendChild(s); });
    await K.ev((V) => {
      const g = window.__gt, G = window.__gtClip.game, T = G.THREE, sm = window.__smooth(5);
      G.t = 0;
      const P = new T.Vector3(), C = new T.Vector3(), L = new T.Vector3();
      G.cam = (c, t) => {
        P.copy(g.player.pos); const yaw = g.bikes.ride.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        C.set(P.x - fx * 7.5, P.y + 3.6, P.z - fz * 7.5); L.set(P.x + fx * 9, P.y + 0.6, P.z + fz * 9);
        C.y = Math.max(C.y, g.world.floorAt(C.x, C.z, C.y + 2) + 1.5);
        sm(c, C, L, t);
      };
    }, K.V);
  },
  async record(K, total) {
    while (K.t * 30 < total) {
      await K.rec({ speed: 4, before: "() => window.__apStep()" });
      if (Math.round(K.t * 30) % 30 === 0) console.log("   ", JSON.stringify(await K.ev(() => ({ p: window.__gt.player.pos.toArray().map(Math.round), v: +window.__gt.bikes.ride.v.toFixed(1), next: window.__gt.wfr.next, s: window.__gt.wfr.state, i: window.__ap?.i }))));
    }
  },
};

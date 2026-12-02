// 1 · A bike ride north up Feeney Way and across the Thurston Ave Bridge over Fall Creek gorge: the real bike physics
// steered by a joystick autopilot (standing on the pedals), a chase camera that swings out over the gorge's west side
// while the rider crosses (looking upstream toward Triphammer Falls), then back behind.
const AP = require("./ap.cjs");
// Feeney Way → Thurston Ave (client/public/campus/ground/roads.json centre lines), south to north
const ROUTE = [[97, -379], [98, -401], [101, -414], [108, -429], [117, -441], [123, -448], [133, -455], [139, -460], [154, -469], [166, -474], [177, -480], [181, -484], [203, -508], [225, -531], [230, -538], [236, -550], [239, -564], [244, -590], [248, -615], [252, -654]];
module.exports = {
  date: "2026-10-15", hour: 16.6,
  query: "life=0", // no traffic on the ride (cars would share the lane with the autopilot)
  vfov: 74,
  seconds: 14,
  poster: 5.4,
  caps: (fmt) => [{ a: 3.2, b: 8.6, k: "North Campus / Fall Creek", t: "Thurston Ave Bridge", s: "Ride the real campus on a Big Red Bike" }],
  async setup(K) {
    await K.ev(AP);
    await K.ev(([R]) => {
      const g = window.__gt, av = g.player.avatar; av.showTag(false); av.showTag = () => {};
      g.tp(R[0][0], R[0][1]); g.player.faceToward(R[2][0], R[2][1], 0.25); g.world.resetSweep?.();
    }, [ROUTE]);
    await K.settle(120);
    await K.ev(() => window.__gt.bikes.call());
    await K.sim(4);
    await K.ev(() => { const b = window.__gt.bikes; if (b.own) b.getOn(b.own); });
    for (let i = 0; i < 20 && (await K.ev(() => window.__gt.bikes.mode)) !== "ride"; i++) await K.sim(0.5);
    if ((await K.ev(() => window.__gt.bikes.mode)) !== "ride") throw new Error("not riding");
    await K.key("ShiftLeft"); // stand on the pedals
    await K.ev(([R]) => window.__apSet(R.slice(1), { side: 2.2, pedal: 1, reach: 6 }), [ROUTE]);
    // pre-roll to speed: until the rider is at Feeney Way's last bend (≈ 30 m before the bridge)
    for (let i = 0; i < 400; i++) {
      const p = await K.ev(() => [window.__gt.player.pos.x, window.__gt.player.pos.z]);
      if (Math.hypot(p[0] - 154, p[1] + 469) < 7 || p[0] > 154) break;
      await K.L.frame(K.page, 1 / 30, { render: i % 3 === 2, before: "() => window.__apStep()" });
    }
    console.log("speed at record start", await K.ev(() => window.__gt.bikes.ride.v.toFixed(1)));
    await K.ev((V) => {
      const g = window.__gt, G = window.__gtClip.game, T = G.THREE, sm = window.__smooth(5);
      const ss = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
      G.t = 0;
      const P = new T.Vector3(), C = new T.Vector3(), L = new T.Vector3();
      // the bridge (fac 4411): deck 15.4 m, centre line from its south end (180.8, −482.6) to its north end (224.8, −531.5)
      const BC = [202.8, -507.1], ax = 0.669, az = -0.743, rx = -az, rz = ax; // along the bridge (north) · its upstream side (east: Triphammer Falls)
      // fixed for the cut: 20 m out from the middle of the span, along the gorge, set at deck height when the cut comes
      const G2 = window.__gorgeCam = { x: BC[0] + rx * 20, z: BC[1] + rz * 20, y: null };
      const CUT1 = 2.4, CUT2 = 8.7;
      G.cam = (c, t) => {
        P.copy(g.player.pos); const yaw = g.bikes.ride.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        if (t >= CUT1 && t < CUT2) {
          // out over the gorge on its upstream side, a little below the deck: the rider crosses above Fall Creek, the
          // camera panning with them (a hard cut in and out, like a second camera)
          if (G2.y == null) G2.y = Math.max(P.y + 1.2, g.world.floorAt(G2.x, G2.z, 999) + 2);
          c.position.set(G2.x, G2.y, G2.z);
          c.lookAt(P.x + ax * 2, P.y - 2.6, P.z + az * 2);
          sm.reset = true;
          return;
        }
        // chase: behind and above, looking ahead down the road
        C.set(P.x - fx * 7.2, P.y + 3.0, P.z - fz * 7.2); L.set(P.x + fx * 7, P.y + 1.1, P.z + fz * 7);
        C.y = Math.max(C.y, g.world.floorAt(C.x, C.z, C.y + 2) + 1.5);
        sm(c, C, L, t);
      };    }, K.V);
  },
  async record(K, total) { while (K.t * 30 < total) await K.rec({ before: "() => window.__apStep()" }); },
};

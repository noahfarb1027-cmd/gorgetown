// 4 · Inside White Hall (2002, interiors/rooms/stonerow.ts whiteAtrium): in through the Arts Quad doors, a walk down the
// double-height stair atrium under the bowed mezzanine (the camera tilts up to it), then up the slate stair along the
// west wall to the landing over the doors, toward the mezzanine. Real door entry, real walking and stairs.
// Room frame (local, metres): doors at z = 0, the hall runs to z = −15.7, x = ±2.7; flight 1 up the west wall rises
// toward the doors (foot at z ≈ −7.6) to the landing (y 3.0) over the entry; flight 2 climbs the east wall to the
// mezzanine (y 5.1) over z −6 … −10.6.
const AP = require("./ap.cjs");
const until = async (K, test, max = 900) => { for (let i = 0; i < max; i++) { if (await K.ev(test)) return true; await K.L.frame(K.page, 1 / 30, { render: i % 4 === 3 }); } return false; };
module.exports = {
  date: "2026-10-15", hour: 15.5,
  indoor: true,
  seconds: 14,
  poster: 5.2,
  caps: (fmt) => [{ a: 0.6, b: 4.4, k: "Arts Quad / White Hall", t: "White Hall", s: "Every building on campus, inside and out" }],
  async setup(K) {
    await K.ev(AP);
    await K.ev(() => { const g = window.__gt; g.player.avatar.showTag(false); g.player.avatar.showTag = () => {}; if (g.bikes.own) g.bikes.own.rig.group.visible = false; });
    // wait for the interiors module, then in through the main door (the same path as walking into it)
    if (!(await until(K, () => window.__gt.hasInteriors()))) throw new Error("no interiors module");
    await K.ev(() => { window.__gt.enterDoor("2002"); });
    if (!(await until(K, () => { const i = window.__gt.inside(); return !!i && !window.__gt.doors().transit; }, 1800))) throw new Error("did not get inside");
    const info = await K.ev(() => { const g = window.__gt, P = g.player.pos; return { inside: g.inside(), pos: [P.x, P.y, P.z], exits: g.exits().map((e) => [e.label, e.pos.x, e.pos.y, e.pos.z]) }; });
    console.log("inside", JSON.stringify(info));
    await K.ev(() => { const g = window.__gt; g.player.pos.set(0, g.player.pos.y, -4.5); g.player.face(0, 0.2); });
    await K.sim(1.5, { every: 2 });
    await K.ev((V) => {
      const g = window.__gt, G = window.__gtClip.game, T = G.THREE, sm = window.__smooth(2.4);
      const ss = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
      G.t = 0;
      const P = new T.Vector3(), A = new T.Vector3(), AL = new T.Vector3(), B = new T.Vector3(), BL = new T.Vector3(), C = new T.Vector3(), CL = new T.Vector3();
      G.cam = (c, t) => {
        P.copy(g.player.pos);
        if (c.fov !== (V ? 78 : 66)) { c.fov = V ? 78 : 66; c.updateProjectionMatrix(); }
        // A: in from the doors, behind and above, looking down the hall
        A.set(P.x * 0.5 + 0.3, P.y + 2.3, Math.min(-2.75, P.z + 2.8)); AL.set(P.x * 0.6, P.y + 2.0, P.z - 6);
        // B: low beside the walker, looking up at the bowed mezzanine and the height of the hall
        B.set(1.5, 1.3, -3.3); BL.set(-0.3, 4.7, -10.0);
        // C: up the slate stair behind the climber, toward the landing over the doors
        C.set(Math.max(-2.3, Math.min(2.3, P.x + 1.0)), P.y + 1.9, Math.max(-14.8, P.z - 3.2)); CL.set(P.x - 0.2, P.y + 1.6, P.z + 4);
        const b = ss(2.8, 4.4, t), cc = ss(6.4, 8.0, t);
        A.lerp(B, b).lerp(C, cc); AL.lerp(BL, b).lerp(CL, cc);
        sm(c, A, AL, t);
      };
    }, K.V);
  },
  async record(K, total) {
    let phase = 0;
    while (K.t * 30 < total) {
      const t = K.t;
      if (phase === 0 && t >= 0.3) { phase = 1; await K.ev(() => window.__apSet([[0, -4], [0, -7.0]], { bike: false, pedal: 0.75, reach: 0.5 })); }
      if (phase === 1 && (await K.ev(() => window.__ap && window.__ap.i === window.__ap.wps.length - 1 && Math.hypot(window.__gt.player.pos.x, window.__gt.player.pos.z + 7) < 0.6))) { phase = 2; await K.ev(() => window.__apStop()); }
      if (phase <= 2 && t >= 5.6) { phase = 3; await K.ev(() => window.__apSet([[-0.8, -8.2], [-2.0, -8.7], [-2.0, -7.2], [-2.0, -4.5], [-2.0, -2.5], [-1.0, -1.5], [0.6, -1.4]], { bike: false, pedal: 0.9, reach: 0.45 })); }
      if (phase === 3 && t >= 11.2) { phase = 4; await K.ev(() => window.__apStop()); } // stop on the stair: past here the chase camera slips under the upper flight
      await K.rec({ before: "() => window.__apStep()" });
      if (Math.round(K.t * 30) % 30 === 0) console.log("   ", JSON.stringify(await K.ev(() => { const P = window.__gt.player.pos; return { t: +window.__gtClip.game.t.toFixed(1), p: [P.x, P.y, P.z].map((v) => +v.toFixed(2)), i: window.__ap?.i }; })));
    }
    await K.ev(() => window.__apStop());
  },
};

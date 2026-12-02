// 2 · Gorge mode at the top of Libe Slope (moves/gorge.ts, switched on through its own setting gt_gorge): a tower hop
// in front of McGraw Tower (hold R, release), the glider opened at the top of the jump (G), then a long glide down Libe
// Slope toward West Campus with Cayuga Lake ahead. Real keys, real Gorge-mode physics; the camera is scripted.
const AP = require("./ap.cjs");
module.exports = {
  date: "2026-10-15", hour: 16.9,
  ls: { gt_gorge: JSON.stringify({ on: true, moves: { glider: true, mantle: true, double: true, slide: true, hop: true } }) },
  vfov: 74,
  seconds: 14,
  poster: 6.5,
  caps: (fmt) => [
    { a: 0.5, b: 3.4, k: "Gorge mode", t: "Tower hop", s: "" },
    { a: 4.6, b: 10.4, k: "Central Campus / Libe Slope", t: "Glide to West Campus", s: "Gorge mode: hop, glide, slide" },
  ],
  async setup(K) {
    await K.ev(AP);
    const libe = await K.ev(() => {
      const g = window.__gt, t = g.world.buildings.byFac.get("2010T")[0];
      const H = (x, z) => g.world.terrain.heightAt(x, z), B = g.world.buildings;
      let best = null;
      for (let k = 0; k < 64; k++) {
        const a = (k / 64) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
        if (dx > -0.5 || dz > 0.4) continue; // westward only (toward West Campus and the lake), not toward Collegetown
        for (let r = 25; r < 120; r += 5) {
          const x = t.cx + dx * r, z = t.cz + dz * r;
          if (B.nearest(x, z, 4)) continue;
          if (H(x, z) - H(x + dx * 25, z + dz * 25) < 3) continue;
          const drop = H(x, z) - H(x + dx * 220, z + dz * 220);
          if (!best || drop > best.drop) best = { x, z, dx, dz, drop, tx: t.cx, tz: t.cz };
          break;
        }
      }
      return best;
    });
    console.log("Libe lip", JSON.stringify(libe));
    await K.ev((L) => {
      const g = window.__gt; g.player.avatar.showTag(false); g.player.avatar.showTag = () => {}; if (g.bikes.own) g.bikes.own.rig.group.visible = false;
      window.__libe = L;
      const sx = L.x + L.dx * 14, sz = L.z + L.dz * 14; // on the open lawn just over the lip
      g.tp(sx, sz); g.player.faceToward(L.x + L.dx * 60, L.z + L.dz * 60, 0.25); g.world.resetSweep?.();
    }, libe);
    if (!(await K.ev(() => window.__gt.gorge.active))) throw new Error("gorge mode not active");
    await K.settle(160);
    await K.sim(2);
    await K.ev((V) => {
      const g = window.__gt, G = window.__gtClip.game, T = G.THREE, L = window.__libe, sm = window.__smooth(4);
      const ss = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
      G.t = 0;
      const P = new T.Vector3(), C = new T.Vector3(), Lk = new T.Vector3(), C2 = new T.Vector3(), L2 = new T.Vector3();
      const lx = L.dz, lz = -L.dx; // left of the glide direction
      // the glide is framed looking a little north of its line (35°): out over West Campus and the lake, the camera
      // following the glider; the old Collegetown side of the hill stays out of the frame
      const a = 0.25, vx = L.dx * Math.cos(a) - L.dz * Math.sin(a), vz = L.dx * Math.sin(a) + L.dz * Math.cos(a);
      G.cam = (c, t) => {
        P.copy(g.player.pos);
        // opening: down the slope in front of the player, low, looking back up at them with McGraw Tower behind
        C.set(P.x + L.dx * 10 + lx * 4, Math.max(P.y - 2, g.world.floorAt(P.x, P.z, P.y)) + 1.4, P.z + L.dz * 10 + lz * 4); Lk.set(P.x - L.dx * 3, P.y + 2.6, P.z - L.dz * 3);
        // glide: behind and above, looking ahead and down toward the lake
        C2.set(P.x - vx * 5.8 + lx * 1.2, P.y + 2.0, P.z - vz * 5.8 + lz * 1.2); L2.set(P.x + vx * 24, P.y - 4.5, P.z + vz * 24);
        const w = ss(2.2, 4.2, t);
        C.lerp(C2, w); Lk.lerp(L2, w);
        C.y = Math.max(C.y, g.world.floorAt(C.x, C.z, C.y + 2) + 1.2);
        sm(c, C, Lk, t);
      };
    }, K.V);
  },
  async record(K, total) {
    const S = { rDown: 0.5, rUp: 1.45, wDown: 1.45, glide: 2.3 };
    while (K.t * 30 < total) {
      const t = K.t, at = (x) => t >= x && t < x + 1 / 30;
      if (at(S.rDown)) await K.key("KeyR");
      if (at(S.rUp)) { await K.key("KeyR", false); await K.key("KeyW"); }
      if (at(S.glide)) { await K.page.keyboard.press("KeyG"); }
      await K.rec();
      if (Math.round(K.t * 30) % 30 === 0) console.log("   ", JSON.stringify(await K.ev(() => { const g = window.__gt, P = g.player.pos; return { t: +window.__gtClip.game.t.toFixed(1), p: [P.x, P.y, P.z].map(Math.round), up: +(P.y - g.world.floorAt(P.x, P.z, P.y)).toFixed(1), gl: g.gorge.gliding, st: { ...g.gorge.stats } }; })));
    }
    await K.key("KeyW", false);
  },
};

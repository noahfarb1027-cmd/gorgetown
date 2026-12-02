// 6 · Day to night over the Arts Quad: a time-lapse from late afternoon to night (sun down behind Libe Slope and the
// lake, sky through dusk, path lamps and windows coming on), the camera drifting slowly over the east side of the quad
// looking west across Stone Row. Game clock driven through the story clock override (clipdrive clock()).
module.exports = {
  date: "2026-10-15", hour: 17,
  seconds: 14,
  poster: 7.5,
  caps: (fmt) => [
    { a: 0.6, b: 4.6, k: "Central Campus / Arts Quad", t: "Golden hour", s: "" },
    { a: 7.2, b: 11.6, k: "Central Campus / Arts Quad", t: "Lamps on", s: "Real sunset times for Ithaca, every day" },
  ],
  async setup(K) {
    await K.ev((V) => {
      const g = window.__gt, G = window.__gtClip.game, T = G.THREE, W = g.world;
      // the player stays out of the shot (quietly on the quad's far side), the parked bike too
      g.player.avatar.root.visible = false; if (g.bikes.own) g.bikes.own.rig.group.visible = false;
      g.player.avatar.showTag(false); g.player.avatar.showTag = () => {};
      const q = (f) => W.buildings.byFac.get(f)[0];
      const gs = q("2013"), mc = q("2003");
      // look across the quad from above its east lawn, west toward McGraw Hall / Stone Row and the sunset
      const H = (x, z) => W.terrain.heightAt(x, z);
      const tx = mc.cx + 10, tz = mc.cz - 10, ty = H(tx, tz) + 8;
      const x0 = gs.cx - 55, z0 = gs.cz - 70, x1 = gs.cx - 70, z1 = gs.cz - 10;
      window.__d2n = { x0, z0, x1, z1, tx, tz, ty, y: H(gs.cx - 60, gs.cz - 40) + (V ? 40 : 36) };
      G.focus = new T.Vector3((x0 + tx) / 2, ty, (z0 + tz) / 2);
      g.tp((x0 + tx) / 2, (z0 + tz) / 2); g.player.frozen = true;
      G.cam = (c, t) => {
        const d = window.__d2n, u = Math.min(1, t / 14), e = u * u * (3 - 2 * u);
        c.position.set(d.x0 + (d.x1 - d.x0) * e, d.y - 3 * e, d.z0 + (d.z1 - d.z0) * e);
        c.lookAt(d.tx, d.ty + 6 * (1 - e), d.tz + 30 * e);
      };
      // 17:27 → 19:12 (sunset ≈ 18:25 on Oct 15), easing in and out
      G.clock("2026-10-15", (t) => { const u = Math.min(1, Math.max(0, (t - 0.3) / 12.8)); return 17.45 + 1.75 * (u * u * (3 - 2 * u)); });
    }, K.V);
    await K.settle();
    await K.sim(3);
    await K.ev(() => { window.__gtClip.game.t = 0; });
  },
  async record(K, total) { while (K.page && (await K.rec(), true) && K.t * 30 < total); },
};

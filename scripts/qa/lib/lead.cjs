// Lead the lost visitor (scripts/qa/visitor.cjs, story_completable.cjs) to a building's main door.
// Finds a walking route first: a 3 m grid where a cell is walkable if walls/props don't push its centre and the ground
// is plain (not the gorge wall or water), searched with A*. Greedy steering got stuck behind buildings on a fast runner.
// Then follows it 8 m per GAME TICK, hooked on world.update so it doesn't depend on the runner's frame rate
// (> 18 m a tick counts as travelling off), carrying the visitor 2.5 m behind.
module.exports = async function leadVisitor(page, t) {
  return page.evaluate((t) => new Promise((res) => {
    const g = window.__gt, W = g.world, b = W.buildings.byFac.get(t.fac)?.[0], ds = b ? W.buildings.doorsOf(b) : [], e = ds.find((q) => q.main) ?? ds[0];
    const gx = e ? e.x + e.nx * 4 : t.x, gz = e ? e.z + e.nz * 4 : t.z;
    const C = 3, P0 = g.player.pos, M = 80, x0 = Math.min(P0.x, gx) - M, z0 = Math.min(P0.z, gz) - M;
    const NX = Math.ceil((Math.max(P0.x, gx) + M - x0) / C), NZ = Math.ceil((Math.max(P0.z, gz) + M - z0) / C);
    const free = new Int8Array(NX * NZ).fill(-1), q = P0.clone();
    const ok = (i, j) => {
      if (i < 0 || j < 0 || i >= NX || j >= NZ) return false;
      const k = j * NX + i;
      if (free[k] < 0) {
        const x = x0 + (i + 0.5) * C, z = z0 + (j + 0.5) * C; q.set(x, P0.y, z); W.buildings.collide(q, 0.6); W.obstacles?.collide?.(q, 0.6);
        free[k] = Math.hypot(q.x - x, q.z - z) < 0.05 && (!W.groundAt || W.groundAt(x, z, W.floorAt(x, z, 999)) === 0) ? 1 : 0;
      }
      return free[k] === 1;
    };
    const ti = Math.floor((gx - x0) / C), tj = Math.floor((gz - z0) / C), s = Math.floor((P0.z - z0) / C) * NX + Math.floor((P0.x - x0) / C);
    const dist = new Float32Array(NX * NZ).fill(Infinity), from = new Int32Array(NX * NZ).fill(-1), open = [[0, s]];
    dist[s] = 0; let found = -1, it = 0;
    while (open.length && it++ < 300000) {
      let m = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[m][0]) m = k;
      const c = open[m][1]; open[m] = open[open.length - 1]; open.pop();
      const ci = c % NX, cj = (c / NX) | 0;
      if (Math.abs(ci - ti) <= 1 && Math.abs(cj - tj) <= 1) { found = c; break; }
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const ni = ci + di, nj = cj + dj;
        if (!ok(ni, nj) || (di && dj && (!ok(ci + di, cj) || !ok(ci, cj + dj)))) continue; // no cutting wall corners
        const nk = nj * NX + ni, nd = dist[c] + Math.hypot(di, dj);
        if (nd >= dist[nk]) continue;
        dist[nk] = nd; from[nk] = c; open.push([nd + Math.hypot(ni - ti, nj - tj), nk]);
      }
    }
    const way = [];
    for (let c = found; c >= 0; c = from[c]) way.unshift([x0 + ((c % NX) + 0.5) * C, z0 + (((c / NX) | 0) + 0.5) * C]);
    way.push([gx, gz]); // no route found: head straight for the door and let the test report it
    let n = 0, w = 0, ux = 0, uz = 1;
    const orig = W.update;
    W.update = function (...a) {
      const r = orig.apply(this, a), P = g.player.pos;
      let left = 8, x = P.x, z = P.z;
      while (left > 0 && w < way.length) {
        const dx = way[w][0] - x, dz = way[w][1] - z, d = Math.hypot(dx, dz);
        if (d > 1e-6) { ux = dx / d; uz = dz / d; }
        if (d <= left) { x = way[w][0]; z = way[w][1]; left -= d; w++; } else { x += ux * left; z += uz * left; left = 0; }
      }
      g.tp(x, z);
      const v = window.__visitor?.pos; if (v) { v.set(x - ux * 2.5, v.y, z - uz * 2.5); v.y = W.floorAt(v.x, v.z, 999); }
      if (Math.hypot(gx - P.x, gz - P.z) < 1.5 || ++n > 1500) { W.update = orig; res({ routed: found >= 0, ticks: n }); }
      return r;
    };
  }), t);
};

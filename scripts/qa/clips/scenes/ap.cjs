// Shared page-side helpers for the clip scenes (installed with K.ev(AP)): a bike / walking autopilot that steers the
// real input (the joystick, as bike.cjs does) through waypoints, and camera smoothing.
module.exports = () => {
  const g = window.__gt, I = g.player.input;
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  window.__ap = null;
  /** Ride / walk through `pts` ([x, z]), keeping `side` m right of the line; pedal 0..1; reach (m). */
  window.__apSet = (pts, o = {}) => {
    const side = o.side ?? 0, out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      out.push([pts[i][0] + (-dz / l) * side, pts[i][1] + (dx / l) * side]);
    }
    window.__ap = { wps: out, i: 0, pedal: o.pedal ?? 1, reach: o.reach ?? 6, bike: o.bike ?? true, gain: o.gain ?? 2.2 };
  };
  window.__apStep = () => {
    const A = window.__ap; if (!A) return;
    const P = g.player.pos;
    while (A.i < A.wps.length - 1) { const w = A.wps[A.i]; if (Math.hypot(w[0] - P.x, w[1] - P.z) < A.reach) A.i++; else break; }
    const w = A.wps[A.i], dx = w[0] - P.x, dz = w[1] - P.z;
    const yaw = A.bike ? g.bikes.ride.yaw : g.player.ry;
    const want = Math.atan2(-dx, -dz), err = wrap(want - yaw);
    if (A.bike) I.joy.set(Math.max(-1, Math.min(1, -err * A.gain)), A.pedal);
    else { I.yaw = want; I.joy.set(0, A.pedal); }
  };
  window.__apStop = () => { window.__ap = null; I.joy.set(0, 0); };
  /** Exponential camera smoothing: returns a function (target pos, target look, t) → sets camera. */
  window.__smooth = (rate = 3) => {
    const s = { p: null, l: null, t: 0 };
    const fn = (c, P, Lk, t) => {
      const dt = Math.max(0, t - s.t); s.t = t;
      if (fn.reset) { fn.reset = false; s.p = null; } // after a cut: start from the target
      if (!s.p) { s.p = P.clone(); s.l = Lk.clone(); }
      const k = 1 - Math.exp(-dt * rate);
      s.p.lerp(P, k); s.l.lerp(Lk, k);
      c.position.copy(s.p); c.lookAt(s.l);
    };
    fn.reset = false;
    return fn;
  };
};

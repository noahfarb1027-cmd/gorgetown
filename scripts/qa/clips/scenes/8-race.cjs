// 8 · Race to the Pin (client/src/challenge/, server/src/challenge.ts) between two players. Rendered offline, so the
// game server is stood in for locally: clipdrive fakeRoom() gives the challenge client a room, the challenge messages
// are the ones the server sends (start · state with both distances twice a second · finish event · end with the rows),
// and the rival is a remote player on the normal remote-avatar path (net.ts), fed a sprint along the same paths. The
// local player really runs it: real input (sprint + joystick autopilot), real collisions.
const AP = require("./ap.cjs");
const PIN = { name: "McGraw Hall", x: -91, z: -275 };
// across the Arts Quad lawn from the middle of the quad toward McGraw Hall (≈ 60 m, a sprint of eight seconds)
const PATH = [[-34, -262], [-37.5, -269], [-64, -273], [-91, -275]];
const RIVAL = { id: "rival", name: "Slope Runner", look: { hoodie: "#2f5d8a", pants: "#3a3f4a", skin: "#8d5524", hat: 2, goose: false, jersey: 0, hair: 3, hairColor: "#1c1410", top: 0, bottom: 1, shoes: "#f2f2f2" } };
module.exports = {
  date: "2026-10-15", hour: 16.4,
  query: "life=0", // no passers-by walking through the shot (the two racers are the only people on the quad)
  vfov: 74,
  seconds: 14,
  poster: 6.0,
  caps: (fmt) => [{ a: 0.3, b: 3.6, k: "Challenges / Two players", t: "Race to the Pin", s: "Challenge anyone on campus" }],
  async setup(K) {
    await K.ev(AP);
    await K.ev(([PATH, PIN, RIVAL]) => {
      const g = window.__gt, G = window.__gtClip.game, T = G.THREE, av = g.player.avatar;
      av.showTag(false); av.showTag = () => {}; if (g.bikes.own) g.bikes.own.rig.group.visible = false;
      const [s, n] = PATH, dx = n[0] - s[0], dz = n[1] - s[1], l = Math.hypot(dx, dz), fx = dx / l, fz = dz / l, lx = fz, lz = -fx;
      g.tp(s[0] - lx * 1.0, s[1] - lz * 1.0); g.player.faceToward(n[0], n[1], 0.2); g.world.resetSweep?.();
      const room = G.fakeRoom();
      const rv = G.remote(RIVAL.id, RIVAL.name, RIVAL.look, { x: s[0] + lx * 1.0, z: s[1] + lz * 1.0 });
      // the rival's own line: the same walk 1.9 m to the left of ours, a sprint that fades a little at the end
      const pts = PATH.map((p, i) => { const a = PATH[Math.max(0, i - 1)], b = PATH[Math.min(PATH.length - 1, i + 1)], ex = b[0] - a[0], ez = b[1] - a[1], el = Math.hypot(ex, ez) || 1; return [p[0] + (ez / el) * 1.9, p[1] + (-ex / el) * 1.9]; });
      window.__race = { room, rv, pts, s: 0, x: pts[0][0], z: pts[0][1], ry: Math.atan2(-fx, -fz), go: 0, done: false, lastState: 0, PIN, RIVAL };
      rv.feed({ x: pts[0][0], y: g.world.floorAt(pts[0][0], pts[0][1], 999), z: pts[0][1], ry: window.__race.ry, a: 0, s: 1 });
    }, [PATH, PIN, RIVAL]);
    await K.settle(160);
    await K.sim(1.5);
    // the rival steps along its line at its own speed; state messages carry both distances (as the server sends)
    await K.ev(() => {
      const g = window.__gt, R = window.__race, W = g.world;
      window.__raceStep = (dt) => {
        if (!R.go) return;
        const now = Date.now(), tg = (now - R.go) / 1000;
        if (tg >= 0 && !R.done) {
          const v = tg < 0.8 ? 7.5 * (tg / 0.8) : tg < 4 ? 7.5 : 6.9; // fast off the line, fades late
          let d = v * dt;
          while (d > 0 && R.s < R.pts.length - 1) { const b = R.pts[R.s + 1], ex = b[0] - R.x, ez = b[1] - R.z, el = Math.hypot(ex, ez); if (el <= d) { R.x = b[0]; R.z = b[1]; R.s++; d -= el; } else { R.x += (ex / el) * d; R.z += (ez / el) * d; R.ry = Math.atan2(-ex, -ez); d = 0; } }
        }
        const moving = tg >= 0 && !R.done;
        R.rv.feed({ x: R.x, y: W.floorAt(R.x, R.z, 999), z: R.z, ry: R.ry, a: moving ? 2 : 0, s: moving ? 0x11 : 1 });
        const P = g.player.pos, dm = Math.hypot(P.x - R.PIN.x, P.z - R.PIN.z), dr = Math.hypot(R.x - R.PIN.x, R.z - R.PIN.z);
        if (now - R.lastState >= 500) { R.lastState = now; R.room.deliver("ch", { k: "state", gid: 7, now, dist: { me: Math.round(dm), [R.RIVAL.id]: Math.round(dr) } }); }
        if (!R.done && tg > 0 && dm <= 5) {
          R.done = true; const ms = now - R.go, s = Math.round(ms / 1000), clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
          R.room.deliver("ch", { k: "event", gid: 7, kind: "finish", id: "me", ms });
          R.room.deliver("ch", { k: "end", gid: 7, game: "race", reason: "finish", winner: "me", pay: { bux: 0, status: "free" },
            rows: [{ id: "me", name: "Big Red", place: 1, score: ms, label: clock }, { id: R.RIVAL.id, name: R.RIVAL.name, place: 2, score: Math.round(dr), label: `${Math.round(dr)} m to go` }] });
          window.__apStop(); window.__raceFinished = true;
        }
      };
    });
    await K.keep('[class*="gt-ch-"]');
    await K.ev((V) => {
      document.querySelector(".gt-ch-pill")?.classList.remove("clip-keep");
      const st = document.createElement("style");
      st.textContent = `.gt-ch-strip { transform: translateX(-50%) scale(${V ? 1.9 : 1.8}) !important; transform-origin: top center; top: ${V ? 230 : 40}px !important; }
        .gt-ch-res { transform: translate(-50%, -50%) scale(${V ? 2.1 : 1.7}) !important; }
        .gt-ch-big { transform: translate(-50%, -50%) scale(1.5) !important; }
        .gt-ch-mk { transform-origin: bottom center; scale: 1.5; }
        .gt-ch-strip .quit, .gt-ch-strip .hold { display: none !important; }`;
      document.head.appendChild(st);
    }, K.V);
    await K.ev((V) => {
      const g = window.__gt, G = window.__gtClip.game, T = G.THREE, sm = window.__smooth(3), R = window.__race;
      G.t = 0;
      const P = new T.Vector3(), C = new T.Vector3(), L = new T.Vector3();
      G.cam = (c, t) => {
        P.copy(g.player.pos); const yaw = g.player.ry, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = -fz, rz = fx;
        // behind and a little right of the local runner, low enough to see the rival alongside and the pin's beam ahead
        C.set(P.x - fx * 4.6 + rx * 1.3, P.y + 2.0, P.z - fz * 4.6 + rz * 1.3); L.set(P.x + fx * 8 - rx * 0.9, P.y + 1.3, P.z + fz * 8 - rz * 0.9);
        sm(c, C, L, t);
      };
      // the challenge starts: the countdown runs on the clip clock (Date is the fake clock)
      const now = Date.now(); R.go = now + 2300;
      R.room.deliver("ch", { k: "start", gid: 7, game: "race", players: [{ id: "me", name: "Big Red" }, { id: R.RIVAL.id, name: R.RIVAL.name }], now, goAt: R.go, endsAt: R.go + 240000, pin: R.PIN, wheels: false });
    }, K.V);
  },
  async record(K, total) {
    let started = false;
    while (K.t * 30 < total) {
      if (!started && K.t >= 2.3) { started = true; await K.ev((P) => window.__apSet(P.slice(1), { bike: false, pedal: 1, reach: 2.5 }), PATH); }
      await K.rec({ before: "(G, dt) => { const pl = window.__gt.player; if (window.__ap) { pl.input.sprintLatch = true; pl.input.keys.add('ShiftLeft'); pl.stamina = 1; } else pl.input.keys.delete('ShiftLeft'); window.__apStep(); window.__raceStep(dt); }" });
    }
  },
};

// Multiplayer check with two players: both land in the same room, each sees the other, and movement syncs.
//   node scripts/qa/two_players.mjs [wss://gorgetown-game-server.fly.dev]
//     LIVE server, two signed-in test accounts (needs network access to the game server and the Supabase project).
//   npx tsx scripts/qa/two_players.mjs ws://localhost:4879 --anon [--jitter] [--interest]
//     Any server that lets open-world (anonymous) players in, e.g. a local one: `cd server && PORT=4879 npx tsx src/index.ts`.
//     --jitter    B1: remote-player smoothness, old smoothing (?oldnet) vs the jitter buffer (client/src/netinterp.ts),
//                 on the same traffic, with simulated network jitter (lan / wifi / mobile). Needs tsx (imports the .ts).
//                 --nostamp: the moving player sends no clock (a client from before B1): arrival-time fallback.
//     --interest  B2: a far player is not sent, appears when near, disappears when far again; the live count stays global.
// Needs @colyseus/sdk resolvable (run from a folder that has it, or SDK_DIR).
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(process.env.SDK_DIR ? path.join(process.env.SDK_DIR, "x.js") : import.meta.url);
const argv = process.argv.slice(2), flag = (f) => argv.includes(f);
const URL = argv.find((a) => !a.startsWith("--")) || "wss://gorgetown-game-server.fly.dev";
const ANON = flag("--anon"), JITTER = flag("--jitter"), INTEREST = flag("--interest"), NOSTAMP = flag("--nostamp");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const token = (n) => JSON.parse(execFileSync("python3", [path.join(here, "test_account.py"), String(n)], { encoding: "utf8" })).access_token;
const kill = setTimeout(() => { console.log("✗ TIMEOUT"); process.exit(2); }, JITTER || INTEREST ? 240000 : 90000);
const ok = (name, v) => { console.log(`${v ? "✓" : "✗"} ${name}`); if (!v) process.exitCode = 1; };

// Simulated network jitter on received messages (order kept, like TCP): each message is held until
// max(previous release, arrival + delay), delay drawn from the active profile.
const PROFILES = {
  lan: () => 0,
  wifi: () => Math.random() * 30 + (Math.random() < 0.03 ? 120 : 0),
  mobile: () => Math.random() * 70 + (Math.random() < 0.05 ? 250 : 0),
};
let profile = PROFILES.lan;
const NativeWS = globalThis.WebSocket;
class JitterWS extends NativeWS {
  constructor(...a) {
    super(...a);
    let release = 0, handler = null, timer = null;
    const q = [];
    const drain = () => {
      timer = null;
      while (q.length && q[0].at <= performance.now() + 0.5) handler?.(q.shift().ev);
      if (q.length) timer = setTimeout(drain, Math.max(0, q[0].at - performance.now()));
    };
    super.onmessage = (ev) => {
      release = Math.max(release, performance.now() + profile());
      q.push({ at: release, ev });
      if (!timer) drain();
    };
    Object.defineProperty(this, "onmessage", { get: () => handler, set: (h) => { handler = h; } });
  }
}
globalThis.WebSocket = JitterWS;
const { Client } = require("@colyseus/sdk");

const join = (n, x, z) => new Client(URL).joinOrCreate("campus", ANON ? { name: `QA ${n}`, x, z } : { token: token(n), x, z });

if (!JITTER && !INTEREST) {
  const a = await join(1, 10, 10);
  const b = await join(2, 12, 10);
  ok(`both ${ANON ? "open-world" : "signed-in"} players joined (room ${a.roomId})`, true);
  ok("same room", a.roomId === b.roomId);
  await sleep(2000);
  const pa = () => b.state.players?.get(a.sessionId), pb = () => a.state.players?.get(b.sessionId);
  ok(`B sees A (${pa()?.name ?? "—"})`, !!pa());
  ok(`A sees B (${pb()?.name ?? "—"})`, !!pb());
  const x0 = pa()?.x ?? 0, y0 = pa()?.y ?? 0, z0 = pa()?.z ?? 0;
  for (let i = 1; i <= 15; i++) { a.send("move", { x: +(x0 + i * 0.2).toFixed(2), y: y0, z: z0, ry: 0, a: 1 }); await sleep(120); }
  await sleep(1200);
  const x1 = pa()?.x ?? NaN;
  ok(`B sees A walk 3 m (${x0.toFixed(1)} → ${x1.toFixed(1)})`, Math.abs(x1 - (x0 + 3)) < 0.6);
  b.leave(); await sleep(1500);
  ok("A sees B leave", !pb());
  a.leave(); clearTimeout(kill); await sleep(300);
  console.log(process.exitCode ? "FAIL" : `PASS: multiplayer works for ${ANON ? "open-world" : "signed-in"} players`);
  process.exit(process.exitCode ?? 0);
}

if (JITTER) {
  const { PatchClock, SampleBuf, SenderClock } = await import(path.join(here, "../../client/src/netinterp.ts"));
  // A runs a 12 m circle at 5.2 m/s (run speed), sending at a steady 20 Hz like the game; B draws A at 60 fps both ways.
  const CX = 40, CZ = 40, RAD = 12, SPEED = 5.2, W = SPEED / RAD;
  const a = await join(1, CX + RAD, CZ), b = await join(2, CX, CZ + 3);
  await sleep(800);
  const t0 = performance.now();
  const at = (ms) => { const th = ((ms - t0) / 1000) * W; return { x: CX + RAD * Math.cos(th), z: CZ + RAD * Math.sin(th), ry: th }; };
  const mover = setInterval(() => { const p = at(performance.now()); a.send("move", { x: +p.x.toFixed(2), y: 0, z: +p.z.toFixed(2), ry: +p.ry.toFixed(3), a: 2, s: 1, v: 0, ...(NOSTAMP ? {} : { t: Math.round(performance.now()) & 0xffff }) }); }, 50);
  let clock = new PatchClock(50), buf = new SampleBuf(), sc = new SenderClock(), last = null, arr = 0;
  b.onStateChange(() => {
    const s = b.state.players?.get(a.sessionId); if (!s) return;
    const now = performance.now(); clock.patch(now);
    if (!last || s.x !== last.x || s.z !== last.z || s.ry !== last.ry) {
      const ts = sc.stamp(s.t, now, clock), t = ts === ts ? ts : buf.arrivalStamp(now);
      last = { x: s.x, z: s.z, ry: s.ry }; arr = now; buf.push(t, s.x, s.y, s.z, s.ry);
    }
  });
  const run = async (name, ms) => {
    profile = PROFILES[name];
    clock = new PatchClock(50); buf = new SampleBuf(); sc = new SenderClock(); last = null;
    await sleep(1500); // settle on this profile
    const old = { x: NaN, z: NaN }, frames = { old: [], neu: [] };
    let prev = performance.now(), pOld = null, pNew = null, stall = NaN;
    const end = prev + ms;
    while (performance.now() < end) {
      await sleep(16);
      const now = performance.now(), dt = (now - prev) / 1000; prev = now;
      const s = b.state.players?.get(a.sessionId); if (!s) continue;
      // old (?oldnet): ease toward the newest sample, k = min(1, dt * 12)
      if (old.x !== old.x) { old.x = s.x; old.z = s.z; }
      const k = Math.min(1, dt * 12); old.x += (s.x - old.x) * k; old.z += (s.z - old.z) * k;
      // new: the jitter buffer, exactly as net.ts drives it
      const R = clock.renderTime(now, dt * 1000);
      if (buf.sample(R, !(clock.lastArr > arr)) && stall !== clock.lastArr) { stall = clock.lastArr; clock.underrun(); }
      for (const [key, p, cur] of [["old", pOld, old], ["neu", pNew, { x: buf.x, z: buf.z }]]) {
        if (p) frames[key].push({ v: Math.hypot(cur.x - p.x, cur.z - p.z) / dt, r: Math.abs(Math.hypot(cur.x - CX, cur.z - CZ) - RAD) });
      }
      pOld = { x: old.x, z: old.z }; pNew = { x: buf.x, z: buf.z };
    }
    const stats = (f) => {
      const v = f.map((e) => e.v), n = v.length, mean = v.reduce((s, x) => s + x, 0) / n;
      const rms = Math.sqrt(v.reduce((s, x) => s + (x - SPEED) ** 2, 0) / n);
      const stut = v.filter((x) => Math.abs(x - SPEED) > 0.3 * SPEED).length / n;
      const rErr = f.reduce((s, e) => s + e.r, 0) / n;
      return { n, mean: mean.toFixed(2), rms: rms.toFixed(2), stutter: (stut * 100).toFixed(1) + "%", pathErr: rErr.toFixed(3) };
    };
    const so = stats(frames.old), sn = stats(frames.neu);
    console.log(`${name.padEnd(6)} old: speed ${so.mean} m/s, RMS speed error ${so.rms} m/s, stutter frames ${so.stutter}, path error ${so.pathErr} m   (${so.n} frames)`);
    console.log(`${"".padEnd(6)} new: speed ${sn.mean} m/s, RMS speed error ${sn.rms} m/s, stutter frames ${sn.stutter}, path error ${sn.pathErr} m   delay ${clock.delay.toFixed(0)} ms, jitter ${clock.jitter.toFixed(1)} ms, underruns ${clock.underruns}`);
    return { so, sn };
  };
  console.log(`A runs a ${RAD} m circle at ${SPEED} m/s; B draws it at ~60 fps. Speed error / stutter = per-frame drawn speed vs the true ${SPEED} m/s.`);
  const res = {};
  for (const p of ["lan", "wifi", "mobile"]) res[p] = await run(p, 12000);
  clearInterval(mover);
  for (const p of ["wifi", "mobile"]) ok(`${p}: jitter buffer smoother than the old easing`, +res[p].sn.rms < +res[p].so.rms);
  a.leave(); b.leave(); clearTimeout(kill); await sleep(300);
  if (!INTEREST) process.exit(process.exitCode ?? 0);
}

if (INTEREST) {
  profile = PROFILES.lan;
  // A stands still; B starts 600 m away, walks in to 20 m, then back out.
  const a = await join(1, 100, 100), b = await join(2, 700, 100);
  await sleep(1500);
  const seesB = () => !!a.state.players?.get(b.sessionId);
  const count = () => a.state.roster?.size || a.state.players?.size || 0; // (as net.ts counts)
  ok(`far: A is not sent B (600 m away)`, !seesB());
  ok(`far: the live count is still global (${count()})`, count() === 2);
  const walk = async (from, to) => {
    const steps = Math.ceil(Math.abs(to - from) / 1.2);
    for (let i = 1; i <= steps; i++) { b.send("move", { x: +(from + ((to - from) * i) / steps).toFixed(2), y: 0, z: 100, ry: 0, a: 2, s: 1, v: 0 }); await sleep(50); }
  };
  await walk(700, 120); await sleep(600);
  ok(`near: B appears for A (20 m)`, seesB());
  const pb = a.state.players?.get(b.sessionId);
  ok(`near: B's position is current (${pb?.x?.toFixed(1)})`, pb && Math.abs(pb.x - 120) < 0.5);
  await walk(120, 700); await sleep(600);
  ok(`far again: B is gone for A`, !seesB());
  ok(`far again: count still ${count()}`, count() === 2);
  b.leave(); await sleep(800);
  ok(`B left: count ${count()}`, count() === 1);
  a.leave(); clearTimeout(kill); await sleep(300);
  process.exit(process.exitCode ?? 0);
}

// B2 bandwidth check: N headless open-world players walk around for a while; prints the server→client bytes per
// second (all clients together, and per client). Needs a server that lets anonymous players in with a high enough
// ANON_PER_IP, e.g. locally: `cd server && PORT=4879 ANON_PER_IP=500 npx tsx src/index.ts` (GT_INTEREST=0: B2 off).
//   node scripts/qa/net_load.mjs ws://localhost:4879 [--n 50] [--spread | --cluster] [--secs 10]
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(process.env.SDK_DIR ? path.join(process.env.SDK_DIR, "x.js") : import.meta.url);
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const URL = argv.find((a) => !a.startsWith("--") && !/^\d+$/.test(a)) || "ws://localhost:4879";
const N = +opt("--n", 50), SECS = +opt("--secs", 10), CLUSTER = argv.includes("--cluster");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let bytes = 0;
const NativeWS = globalThis.WebSocket;
globalThis.WebSocket = class extends NativeWS {
  constructor(...a) {
    super(...a);
    this.addEventListener("message", (ev) => { bytes += ev.data?.byteLength ?? ev.data?.length ?? 0; });
  }
};
const { Client } = require("@colyseus/sdk");

// spread: over a 2 km × 2 km square of campus; cluster: all within 30 m
const R = CLUSTER ? 30 : 1000, C = { x: 300, z: -200 };
const bots = [];
for (let i = 0; i < N; i++) {
  const x = C.x + (Math.random() * 2 - 1) * R, z = C.z + (Math.random() * 2 - 1) * R;
  const room = await new Client(URL).joinOrCreate("campus", { name: `Load ${i}`, x, z });
  room.onMessage("correct", () => {}); // (quiet the SDK: a bot never gets corrected walking its circle)
  const th = Math.random() * 6.28;
  bots.push({ room, x, z, th, cx: x - 6 * Math.cos(th), cz: z - 6 * Math.sin(th) }); // (the join spot is on its circle)
}
await sleep(1500);
// everyone walks a 6 m circle at ~2 m/s, sending at 20 Hz like the game
const t0 = performance.now();
const iv = setInterval(() => {
  const s = (performance.now() - t0) / 1000;
  for (const b of bots) {
    const th = b.th + s / 3;
    b.room.send("move", { x: +(b.cx + 6 * Math.cos(th)).toFixed(2), y: 0, z: +(b.cz + 6 * Math.sin(th)).toFixed(2), ry: +th.toFixed(3), a: 1, s: 1, v: 0, t: Math.round(performance.now()) & 0xffff });
  }
}, 50);
await sleep(2000);
bytes = 0;
const m0 = performance.now();
await sleep(SECS * 1000);
const secs = (performance.now() - m0) / 1000, total = bytes / secs;
const seen = bots.reduce((s, b) => s + (b.room.state.players?.size ?? 0), 0) / N;
const count = bots[0].room.state.roster?.size ?? bots[0].room.state.players?.size;
console.log(`${N} players, ${CLUSTER ? "clustered (30 m)" : "spread (2 km)"}: ${(total / 1024).toFixed(1)} KB/s to all clients, ${(total / N / 1024).toFixed(2)} KB/s per client; each client is sent ${seen.toFixed(1)} players on average; live count ${count}`);
clearInterval(iv);
for (const b of bots) b.room.leave();
await sleep(500);
process.exit(0);

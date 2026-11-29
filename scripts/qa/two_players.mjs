// Multiplayer check against the LIVE game server with two signed-in test accounts: both land in the same room,
// each sees the other, and movement syncs. Needs @colyseus/sdk resolvable (run from a folder that has it, or
// NODE_PATH) and network access to the game server and the Supabase project.
//   node scripts/qa/two_players.mjs [wss://gorgetown-game-server.fly.dev]
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(process.env.SDK_DIR ? path.join(process.env.SDK_DIR, "x.js") : import.meta.url);
const { Client } = require("@colyseus/sdk");
const URL = process.argv[2] || "wss://gorgetown-game-server.fly.dev";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const token = (n) => JSON.parse(execFileSync("python3", [path.join(here, "test_account.py"), String(n)], { encoding: "utf8" })).access_token;
const kill = setTimeout(() => { console.log("✗ TIMEOUT"); process.exit(2); }, 90000);
const ok = (name, v) => { console.log(`${v ? "✓" : "✗"} ${name}`); if (!v) process.exitCode = 1; };

const [ta, tb] = [token(1), token(2)];
const a = await new Client(URL).joinOrCreate("campus", { token: ta, x: 10, z: 10 });
const b = await new Client(URL).joinOrCreate("campus", { token: tb, x: 12, z: 10 });
ok(`both signed-in players joined (room ${a.roomId})`, true);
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
console.log(process.exitCode ? "FAIL" : "PASS: multiplayer works for signed-in players");
process.exit(process.exitCode ?? 0);

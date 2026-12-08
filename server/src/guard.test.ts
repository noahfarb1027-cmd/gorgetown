/**
 * Unit checks for the movement / teleport guard (guard.ts, used by CampusRoom). Run: cd server && npx tsx src/guard.test.ts
 */
import { moveOk, tpOk, destinations, footprints, TpQuiet, positionRows, TP_QUIET } from "./guard.js";
import { NET } from "../../shared/config.js";
let fails = 0;
const ok = (k: string, v: boolean) => { console.log(`${v ? "✓" : "✗"} ${k}`); if (!v) fails++; };

const D = destinations();
ok("building footprints load from client/public/campus", !!D && D.length > 500);
const dest = D ?? [];
const b = dest.reduce((a, d) => (d.r > a.r ? d : a), dest[0] ?? { x: 0, z: 0, r: 0 }); // some real building
const here = { x: b.x + 2000, z: b.z + 2000 };

// tp
ok("far arbitrary tp is rejected (off campus)", !tpOk({ x: 0, z: 0 }, { x: 50_000, z: -40_000 }, dest));
ok("far tp to empty terrain is rejected", !tpOk({ x: 0, z: 0 }, { x: 4000, z: 4000 }, dest));
ok("short hop (≤ 60 m) is accepted anywhere", tpOk({ x: 4000, z: 4000 }, { x: 4040, z: 4040 }, dest));
ok("legit tp to a building door / centroid is accepted", tpOk(here, { x: b.x, z: b.z }, dest) && tpOk(here, { x: b.x + b.r + 4, z: b.z }, dest));
// story / travel spots that aren't building doors (client/src/story/engine.ts NORTH_SPAWN, TUT_SPOT, the 50-yard line,
// the Fall Creek gorge stop) — all must pass
for (const [n, x, z] of [["north spawn", 500, -905], ["move-in carts", 522, -936], ["Schoellkopf field", 520, 300], ["gorge stop", -215, -118], ["waterfall run", -620, -622]] as const)
  ok(`legit story / travel spot: ${n}`, tpOk({ x: 2000, z: 2000 }, { x, z }, dest));
ok("no destination data: tp passes (quiet window still applies)", tpOk({ x: 0, z: 0 }, { x: 50_000, z: 0 }, null));
ok("footprints parse string + nested rings", footprints(["[[0,0],[10,0],[10,10],[0,10]]", [[[0, 0], [2, 0], [2, 2]]]]).length === 2);

// move
const p = { x: 100, z: 100 };
ok("normal step accepted", moveOk(p, { x: 101, z: 100 }, 50, NET.maxSpeed, false));
ok("idle 60 s then a 300 m jump is corrected (dt clamps to 2 s)", !moveOk(p, { x: 400, z: 100 }, 60_000, NET.maxSpeed, false));
ok("idle 60 s then a 2 s-worth step is fine", moveOk(p, { x: 100 + NET.maxSpeed * 2, z: 100 }, 60_000, NET.maxSpeed, false));
ok("origin no longer exempt once placed", !moveOk({ x: 0, z: 0 }, { x: 500, z: 500 }, 50, NET.maxSpeed, false));
ok("first move after join-at-origin / reconnect is free", moveOk({ x: 0, z: 0 }, { x: 500, z: 500 }, 50, NET.maxSpeed, true));

// position recording after a tp
const q = new TpQuiet(), t0 = 1_000_000;
const seats = [{ sessionId: "a", userId: "u1", x: 1, z: 2 }, { sessionId: "b", userId: "u2", x: 3, z: 4 }, { sessionId: "c", x: 5, z: 6 }];
q.mark("a", t0);
ok("position isn't recorded within 5 s of a tp", !positionRows(seats, q, t0 + TP_QUIET - 1).some((r) => r.user_id === "u1"));
ok("others still recorded; anonymous never", JSON.stringify(positionRows(seats, q, t0 + 1000)) === JSON.stringify([{ user_id: "u2", x: 3, z: 4 }]));
ok("recorded again after 5 s", positionRows(seats, q, t0 + TP_QUIET).some((r) => r.user_id === "u1"));
q.drop("a");
ok("drop forgets the session", !q.quiet("a", t0));

console.log(fails ? `${fails} FAILED` : "all guard checks passed");
process.exit(fails ? 1 : 0);

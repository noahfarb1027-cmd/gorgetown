/**
 * Unit checks for interest management (interest.ts, used by CampusRoom). Run: cd server && npx tsx src/interest.test.ts
 */
import { InterestGrid, INTEREST, type XZ } from "./interest.js";
let fails = 0;
const ok = (k: string, v: boolean) => { console.log(`${v ? "✓" : "✗"} ${k}`); if (!v) fails++; };

const players = new Map<string, XZ>([["me", { x: 0, z: 0 }], ["near", { x: 100, z: -50 }], ["edge", { x: 0, z: 180 }], ["far", { x: 900, z: 900 }], ["neg", { x: -150, z: -10 }]]);
const grid = new InterestGrid();
const vis = new Set<string>(), added: string[] = [], removed: string[] = [];
const pass = () => {
  added.length = 0; removed.length = 0;
  grid.build(players);
  grid.update("me", players.get("me")!, vis, (id) => players.get(id), (id) => added.push(id), (id) => removed.push(id));
};
pass();
ok(`within ${INTEREST.enter} m sent, across cell borders and negative cells (${[...vis].sort()})`, vis.has("near") && vis.has("neg"));
ok("never yourself", !vis.has("me"));
ok(`not sent: 180 m (between enter and leave) and 1.3 km`, !vis.has("edge") && !vis.has("far"));
pass();
ok("a second pass changes nothing", !added.length && !removed.length);
players.get("near")!.z = -170; // now ~197 m: inside the hysteresis band, stays
pass();
ok("hysteresis: still sent at ~197 m", vis.has("near") && !removed.length);
players.get("near")!.z = -250; // ~270 m: out
pass();
ok("beyond leave distance: removed", !vis.has("near") && removed.includes("near"));
players.get("far")!.x = 20; players.get("far")!.z = 20;
pass();
ok("came close: added", vis.has("far") && added.includes("far"));
players.delete("far");
pass();
ok("left the room: forgotten without a remove call", !vis.has("far") && !removed.includes("far"));

console.log(fails ? `${fails} FAILED` : "all interest checks passed");
process.exit(fails ? 1 : 0);

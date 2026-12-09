// Headless check of the server-side collectible claim (CampusRoom "collect", guard.ts WalkIn): starts the room
// in-process on a local port with test identities (no Supabase: collect_for is stubbed) and drives it with the SDK.
//   cd server && npx tsx ../scripts/qa/collect_e2e.ts
import { defineServer, defineRoom, type Client as RoomClient } from "colyseus";
import { Client } from "@colyseus/sdk";
import { CampusRoom } from "../../server/src/CampusRoom.js";
import { collectRpc, type Identity } from "../../server/src/auth.js";
import { collectibles, TP_QUIET } from "../../server/src/guard.js";

class TestRoom extends CampusRoom {
  async onAuth(_c: RoomClient, o: { as?: string }) {
    return (o?.as ? { userId: o.as, name: "Tester", guest: false } : { userId: "", name: "Visitor", guest: true }) satisfies Identity;
  }
}
const paid = new Set<string>(); let calls = 0, bal = 100;
collectRpc.call = async (uid, item) => { calls++; if (paid.has(uid + item)) return { reward: 0, balance: bal, total: paid.size, setBonus: 0 }; paid.add(uid + item); bal += 10; return { reward: 10, balance: bal, total: paid.size, setBonus: 0 }; };

const PORT = 2599, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (k: string, v: boolean) => { console.log(`${v ? "✓" : "✗"} ${k}`); if (!v) fails++; };
const kill = setTimeout(() => { console.log("✗ TIMEOUT"); process.exit(2); }, 60000);
const server = defineServer({ rooms: { campus: defineRoom(TestRoom) } });
await server.listen(PORT);

const S = collectibles(), id1 = S.get("id001")!, id2 = S.get("id002")!;
const a = await new Client(`ws://localhost:${PORT}`).joinOrCreate("campus", { as: "u1", x: id1.x + 1, z: id1.z });
const replies: { k: string; m: any }[] = [];
a.onMessage("collect_ok", (m) => replies.push({ k: "ok", m })); a.onMessage("collect_no", (m) => replies.push({ k: "no", m }));
const ask = async (item: unknown) => { replies.length = 0; a.send("collect", { item }); await sleep(300); return replies[0]; };
let pos = { x: id1.x + 1, z: id1.z };
const walk = async (dx: number, steps: number) => { for (let i = 0; i < steps; i++) { pos = { x: pos.x + dx, z: pos.z }; a.send("move", { ...pos, y: 0, ry: 0, a: 1 }); await sleep(110); } };

let r = await ask("id001");
ok(`joined next to an ID: refused "walk" (${r?.m?.reason})`, r?.k === "no" && r.m.reason === "walk");
r = await ask("id002");
ok(`ID far away: refused "far" (${r?.m?.reason})`, r?.k === "no" && r.m.reason === "far");
await walk(4, 17); // 68 m out
await walk(-4, 17); // and back
await sleep(Math.max(0, TP_QUIET - 4000));
r = await ask("id001");
ok(`walked 68 m out and back: paid (${JSON.stringify(r?.m)})`, r?.k === "ok" && r.m.reward === 10 && r.m.balance === 110 && r.m.item === "id001");
await sleep(600);
r = await ask("id001");
ok(`second claim: "done" (${r?.m?.reason})`, r?.k === "no" && r.m.reason === "done");
const before = calls;
for (const junk of [5, null, "nope", "x".repeat(100), { id: "id001" }]) { await sleep(600); r = await ask(junk); ok(`junk ${JSON.stringify(junk).slice(0, 20)}: no reply`, !r); }
ok("junk never reached the RPC", calls === before);
replies.length = 0; for (let i = 0; i < 6; i++) a.send("collect", { item: "id001" }); await sleep(400);
ok(`burst of 6: rate-limited to ≤ 2 replies (${replies.length})`, replies.length <= 2);
// teleport next to another ID, wait out the quiet window: still refused
await sleep(1100);
a.send("tp", { x: id2.x + 1, y: 0, z: id2.z }); pos = { x: id2.x + 1, z: id2.z };
await sleep(TP_QUIET + 500);
r = await ask("id002");
ok(`tp next to an ID, waited ${TP_QUIET / 1000 + 0.5} s: refused "walk" (${r?.m?.reason})`, r?.k === "no" && r.m.reason === "walk");
// guest: nothing
const g = await new Client(`ws://localhost:${PORT}`).joinOrCreate("campus", { x: id2.x, z: id2.z });
let gr = 0; g.onMessage("collect_ok", () => gr++); g.onMessage("collect_no", () => gr++);
const c0 = calls; g.send("collect", { item: "id002" }); await sleep(400);
ok("guest claim: no reply, no RPC", gr === 0 && calls === c0);
a.leave(); g.leave(); await sleep(200); clearTimeout(kill);
console.log(fails ? `${fails} FAILED` : "PASS: collect claims are server-checked");
process.exit(fails ? 1 : 0);

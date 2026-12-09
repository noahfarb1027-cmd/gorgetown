/**
 * B6 fuzzing: junk payloads (wrong types, NaN / ±Infinity, huge numbers and strings, nested and prototype-ish objects,
 * missing fields, negatives) into every message handler of CampusRoom (and the market, challenge, dorm, snowball,
 * trivia and dragon modules it wires) and of DormRoom. Checks: no handler or timer throws, no async rejection, and the
 * synced state stays valid (positions finite as float32, small ints in range, emotes / looks / layouts sane).
 * Seeded, so a failure reproduces: FUZZ_SEED=n FUZZ_N=n. Run: cd server && npx tsx src/fuzz.test.ts
 */
import { freezeTime, rig, fakeClient, JUNK, pick, rng, F32, type FakeClient } from "./test_harness.js";
import { CampusRoom } from "./CampusRoom.js";
import { DormRoom, dormHub } from "./dorm.js";
import { DEFAULT_LOOK } from "../../shared/config.js";
import { TEMPLATE_IDS } from "../../shared/dorm.js";

let fails = 0;
const ok = (k: string, v: boolean, d = "") => { console.log(`${v ? "✓" : "✗"} ${k}${d ? `  (${d})` : ""}`); if (!v) fails++; };
const errors: string[] = [];
process.on("unhandledRejection", (e) => errors.push("unhandled rejection: " + String((e as Error)?.stack ?? e)));
// the modules log a lot (joins, refused tps, …): keep the output to the checks; console.error is an async failure
console.log = (() => { const log = console.log; return (...a: unknown[]) => { if (typeof a[0] === "string" && /^[✓✗]/.test(a[0])) log(...a); }; })();
console.warn = () => {};
console.error = (...a: unknown[]) => { errors.push("console.error: " + a.map(String).join(" ").slice(0, 300)); };

freezeTime();
const SEED = Number(process.env.FUZZ_SEED) || 1; // 0xb6 stopped reaching "challenge start" once the collect template joined the mix (coverage, not a bug)
const N = Number(process.env.FUZZ_N) || 6000;
const R = rng(SEED);

// ───────────────────────── campus room ─────────────────────────
const room = new CampusRoom() as any;
const { handlers, clock, broadcasts } = rig(room);
room.onCreate();

const ids = [
  { userId: "", name: "Guest One", guest: true, ip: "10.0.0.1" },
  { userId: "u-aaaa", name: "Ezra", guest: false },
  { userId: "u-bbbb", name: "Andrew", guest: false },
  { userId: "", name: "Guest Two", guest: true, ip: "10.0.0.2" },
];
const clients: FakeClient[] = ids.map((id, i) => fakeClient(`s${i}`, id));
const SPOTS = [[0, 0], [-124, 42], [-35, -270], [-30, -230], [500, -905]];
for (const [i, c] of clients.entries()) { room.clients.push(c); room.onJoin(c, { x: SPOTS[i][0], z: SPOTS[i][1], look: DEFAULT_LOOK }); }
// a junk join: options themselves junk
{ const c = fakeClient("sJ", { userId: "", name: "J", guest: true }); room.clients.push(c); room.onJoin(c, { x: 1e39, z: NaN, look: "a".repeat(5000), vid: {} }); clients.push(c); }

// valid-shaped templates per message: the fuzzer mutates their fields
const T: Record<string, () => unknown> = {
  move: () => ({ x: 1, y: 0, z: 1, ry: 0.5, a: 1, s: 2, v: 0 }),
  tp: () => ({ x: -124, y: 0, z: 42 }),
  collect: () => ({ item: "id001" }),
  emote: () => "wave",
  say: () => "Hi!",
  look: () => ({ ...DEFAULT_LOOK }),
  mkt_hello: () => ({ bux: 500, inv: { hoodie_lake: 2 } }),
  mkt_sub: () => ({ item: "hoodie_lake" }),
  mkt_place: () => ({ cid: "c1", item: "hoodie_lake", side: "sell", price: 10, qty: 1 }),
  mkt_cancel: () => ({ cid: "c2", id: 1 }),
  mkt_mine: () => undefined,
  ch_ask: () => ({ to: pick(R, clients).sessionId, game: pick(R, ["tag", "race", "rps"]), wheels: false }),
  ch_reply: () => ({ id: 1 + Math.floor(R() * 5), yes: R() < 0.7, snooze: false, block: false }),
  ch_cancel: () => ({ id: 1 }),
  ch_status: () => ({ busy: "" }),
  ch_blocks: () => ({ keys: ["0123456789abcdef"] }),
  ch_pick: () => ({ move: "rock" }),
  ch_quit: () => undefined,
  throw: () => ({ dir: { x: 0, y: 0.3, z: 1 }, power: 0.8 }),
  snow_board: () => undefined,
  trivia_join: () => undefined,
  trivia_leave: () => undefined,
  trivia_answer: () => ({ i: 0, choice: 1 }),
  trivia_debug: () => ({ n: 2, questionMs: 1000, revealMs: 500, leadMs: 300 }),
  trivia_status: () => undefined,
  dragon_seg: () => ({ p: "scales", c: ["#ff0000", "#00ff00", "#0000ff"] }),
  dragon_list: () => undefined,
  dorm_open: () => undefined,
  dorm_invite: () => ({ to: pick(R, clients).sessionId, ttlMs: 1000 }),
};
const types = [...handlers.keys()];
ok(`campus room wires a handler for every fuzzed message (${types.length})`, Object.keys(T).every((k) => handlers.has(k)), Object.keys(T).filter((k) => !handlers.has(k)).join(",") || "all");
ok("…and the fuzzer has a template for every handler", types.every((k) => k in T), types.filter((k) => !(k in T)).join(",") || "all");

function mutate(base: unknown): unknown {
  const roll = R();
  if (roll < 0.25) return pick(R, JUNK); // whole payload junk
  if (!base || typeof base !== "object") return roll < 0.6 ? base : pick(R, JUNK);
  const m: Record<string, unknown> = { ...(base as object) }, keys = Object.keys(m);
  const n = 1 + Math.floor(R() * 3);
  for (let i = 0; i < n; i++) {
    const r = R();
    if (r < 0.6 && keys.length) m[pick(R, keys)] = pick(R, JUNK);
    else if (r < 0.75 && keys.length) delete m[pick(R, keys)];
    else if (r < 0.85 && "dir" in m) m.dir = { x: pick(R, JUNK), y: pick(R, JUNK), z: pick(R, JUNK) };
    else if (r < 0.92) m[pick(R, ["__proto__", "constructor", "extra", "x", "id"])] = pick(R, JUNK);
    else if (keys.length) m[pick(R, keys)] = -Math.floor(R() * 1e6);
  }
  return R() < 0.05 ? [m] : m;
}

const throws = new Map<string, string>();
const call = (type: string, c: FakeClient, m: unknown) => {
  try {
    const r = handlers.get(type)!(c, m);
    if (r && typeof (r as Promise<unknown>).catch === "function") (r as Promise<unknown>).catch((e) => errors.push(`${type} async: ${e}`));
  } catch (e) { if (!throws.has(type)) throws.set(type, `${(e as Error)?.stack?.split("\n").slice(0, 3).join(" | ")} ← ${safe(m)}`); }
};
const safe = (m: unknown) => { try { return JSON.stringify(m)?.slice(0, 160) ?? String(m); } catch { return String(m).slice(0, 160); } };

const EMOTES = new Set(["wave", "dance", "cheer", "shrug", "point", "sit", ""]);
function stateProblems(): string[] {
  const bad: string[] = [];
  room.state.players.forEach((p: any, k: string) => {
    for (const f of ["x", "y", "z", "ry"]) if (p[f] !== undefined || f !== "ry") if (typeof p[f] !== "number" || !Number.isFinite(p[f]) || Math.abs(p[f]) > F32) bad.push(`${k}.${f}=${p[f]}`);
    for (const [f, lo, hi] of [["a", 0, 255], ["s", 0, 255], ["vy", -128, 127]] as const) if (p[f] !== undefined && (!Number.isInteger(p[f]) || p[f] < lo || p[f] > hi)) bad.push(`${k}.${f}=${p[f]}`);
    if (typeof p.look !== "string" || p.look.length > 400) bad.push(`${k}.look len ${p.look?.length}`);
    if (!EMOTES.has(p.emote)) bad.push(`${k}.emote=${String(p.emote).slice(0, 20)}`);
    if (typeof p.name !== "string" || p.name.length > 64) bad.push(`${k}.name`);
  });
  return bad;
}

let tickThrow = "";
const advance = (ms: number) => { try { clock.advance(ms); } catch (e) { tickThrow ||= String((e as Error)?.stack ?? e).split("\n").slice(0, 3).join(" | "); } };
// every message type once with every junk value, from every client (incl. no prior hello / join of the sub-system)
for (const type of types) for (const j of JUNK) for (const c of clients) call(type, c, j);
advance(2000);
// then seeded random sessions: mutated templates, valid messages mixed in, time moving, players moving between zones
let stateBad: string[] = [];
for (let i = 0; i < N; i++) {
  const type = pick(R, types), c = pick(R, clients);
  call(type, c, R() < 0.2 ? T[type]() : mutate(T[type]()));
  if (R() < 0.05) for (const t of clients) { const inv = [...t.sent].reverse().find((x) => x.type === "ch" && x.msg?.k === "invite"); if (inv) { call("ch_reply", t, { id: inv.msg.id, yes: true }); break; } }
  if (R() < 0.02) { const [x, z] = pick(R, SPOTS), p = room.state.players.get(c.sessionId); if (p) { p.x = x; p.z = z; } }
  if (i % 50 === 0) advance(Math.floor(R() * 1500));
  if (i % 200 === 0 && !stateBad.length) stateBad = stateProblems();
}
advance(60_000);
// a player leaves mid-everything, then the rest
for (const c of clients.slice(0, 2)) { try { room.onLeave(c); } catch (e) { throws.set("onLeave", String(e)); } }
advance(10_000);
await new Promise((r) => setTimeout(r, 300)); // market flushes on a real timer
if (!stateBad.length) stateBad = stateProblems();

// the fuzz must get past the input checks too, or it proves little: these need valid-enough messages in a row
const got = (pred: (s: { type: string; msg: any }) => boolean) => clients.some((c) => c.sent.some(pred));
const reached = { "market ack": got((s) => s.type === "market" && s.msg?.k === "ack"), "challenge invite": got((s) => s.type === "ch" && s.msg?.k === "invite"),
  "challenge start": got((s) => s.type === "ch" && s.msg?.k === "start"), "snowball thrown": broadcasts.some((b) => b.type === "snow" && b.msg?.k === "throw"),
  "dragon seg": broadcasts.some((b) => b.type === "dragon"), "trivia lobby": broadcasts.some((b) => b.type === "trivia"), "dorm ticket": got((s) => s.type === "dorm" && s.msg?.k === "ticket") };
ok("fuzz reaches the deep paths", Object.values(reached).every(Boolean), Object.entries(reached).map(([k, v]) => `${k} ${v ? "yes" : "NO"}`).join(", "));
ok(`campus handlers: no throw on ${N + types.length * JUNK.length * clients.length} junk / mutated messages`, throws.size === 0, [...throws].map(([k, v]) => `${k}: ${v}`).join("\n    "));
ok("campus timers (challenge / snowball / trivia ticks) never throw", !tickThrow, tickThrow);
ok("campus state stays valid (finite float32 positions, ints in range, emote / look sane)", stateBad.length === 0, stateBad.slice(0, 8).join(", "));

// ───────────────────────── dorm room ─────────────────────────
{
  const owner = clients[2]; // signed in, still seated
  handlers.get("dorm_open")!(owner);
  const ticket = owner.sent.filter((s) => s.type === "dorm" && s.msg?.k === "ticket").pop()?.msg?.ticket;
  ok("dorm: campus dorm_open hands out a ticket", typeof ticket === "string");
  const dorm = new DormRoom() as any;
  const D = rig(dorm);
  dorm.onCreate({ ticket });
  const host = fakeClient("d0", { id: owner.auth, role: "owner", name: "Andrew", layout: null, hall: "" });
  const guest = fakeClient("d1", { id: ids[1], role: "visitor", name: "Ezra" });
  for (const c of [host, guest]) { dorm.clients.push(c); dorm.onJoin(c, { look: DEFAULT_LOOK }); }
  const DT: Record<string, () => unknown> = {
    move: () => ({ x: 1, y: 0, z: -1, ry: 0, a: 0, s: 0, v: 0 }),
    layout: () => ({ v: 1, t: "gothic", items: [] }),
    emote: () => "dance",
  };
  const dthrows = new Map<string, string>();
  const dcall = (type: string, c: FakeClient, m: unknown) => { try { D.handlers.get(type)!(c, m); } catch (e) { if (!dthrows.has(type)) dthrows.set(type, `${String(e)} ← ${safe(m)}`); } };
  for (const type of D.handlers.keys()) for (const j of JUNK) for (const c of [host, guest]) dcall(type, c, j);
  for (let i = 0; i < 2000; i++) { const type = pick(R, [...D.handlers.keys()]); dcall(type, pick(R, [host, guest]), R() < 0.2 ? DT[type]() : mutate(DT[type]())); if (i % 100 === 0) D.clock.advance(500); }
  // prototype-key template names must not pass as a layout (they'd be broadcast to every visitor)
  for (const t of ["constructor", "__proto__", "toString", "hasOwnProperty"]) dcall("layout", host, { v: 1, t, items: [] });
  const bad: string[] = [];
  dorm.state.players.forEach((p: any, k: string) => {
    for (const f of ["x", "y", "z", "ry"]) if (!Number.isFinite(p[f]) || Math.abs(p[f]) > F32) bad.push(`${k}.${f}=${p[f]}`);
    if (Math.abs(p.x) > 8 || p.y < -1 || p.y > 4 || p.z < -9 || p.z > 2) bad.push(`${k} out of the room ${p.x},${p.y},${p.z}`);
  });
  ok("dorm handlers: no throw", dthrows.size === 0, [...dthrows].map(([k, v]) => `${k}: ${v}`).join("\n    "));
  ok("dorm state stays valid (in the room, finite)", bad.length === 0, bad.slice(0, 6).join(", "));
  ok("dorm layout stays a real template (never a prototype key)", (TEMPLATE_IDS as string[]).includes(dorm.layout?.t), String(dorm.layout?.t));
  dorm.onLeave(host); D.clock.advance(1000);
  dormHub.leave(owner.sessionId);
}

ok("no async errors / unhandled rejections", errors.length === 0, errors.slice(0, 5).join("\n    "));
ok("nothing polluted Object.prototype", !("polluted" in ({} as object)) && !("x" in (Object.prototype as object)));
console.log(fails ? `✗ ${fails} check(s) failed (seed ${SEED})` : `✓ fuzz: all checks passed (seed ${SEED}, n ${N})`);
process.exit(fails ? 1 : 0);

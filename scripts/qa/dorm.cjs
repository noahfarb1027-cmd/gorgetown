#!/usr/bin/env node
/**
 * Dorm room QA (docs/SPECS.md §10) — real Colyseus clients against a running server, no browser.
 * Invites are Story Mode only (client/src/mode.ts): host and visitors are signed in (QA accounts 9–12 from
 * scripts/qa/test_account.py); an anonymous open-world player can open and look around their own room but can neither
 * invite nor be invited.
 *   cd server && SUPABASE_URL=https://njnwdjligpigmzkamfgz.supabase.co ALLOW_GUESTS=1 DORM_DEBUG=1 NODE_USE_ENV_PROXY=1 npx tsx src/index.ts &
 *   NODE_USE_ENV_PROXY=1 node scripts/qa/dorm.cjs [ws://localhost:2567]
 * Owner A opens a ticket on the campus room and creates dorm_<owner> with a layout; A invites B; B joins with the token
 * and receives the layout read-only; B's layout edit is denied; A's edit reaches B; uninvited C, forged tokens, a
 * reused token, a stolen ticket and an expired invite (debug ttl) are refused; self-invite refused; 6-visitor cap;
 * the room closes for visitors when the owner leaves.
 */
const path = require("path");
const { Client } = require(path.join(__dirname, "../../node_modules/@colyseus/sdk/build/index.cjs"));

const URL = process.argv[2] || process.env.GT_SERVER || "ws://localhost:2567";
const { execFileSync } = require("child_process");
const account = (n) => JSON.parse(execFileSync("python3", [path.join(__dirname, "test_account.py"), String(n)], { encoding: "utf8" }));
const TOK = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) failed++; };
const waitFor = async (log, pred, ms = 2000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = log.find(pred); if (m) return m; await sleep(5); } return null; };
const MUTE = ["snow", "trivia", "correct", "say", "dragon", "market"];

/** A campus session: signed in (token) for Story players, anonymous (name only) for open-world players. */
async function campus(name, token) {
  const c = new Client(URL);
  const room = await c.joinOrCreate("campus", token ? { token, x: 0, z: 0 } : { name, x: 0, z: 0 });
  const log = [];
  room.onMessage("dorm", (m) => log.push(m));
  for (const t of MUTE) room.onMessage(t, () => {});
  await sleep(100);
  return { c, room, log, sid: room.sessionId, name: room.state.players.get(room.sessionId)?.name ?? name, token };
}
async function dormJoin(P, opts) {
  const r = await P.c.joinById(opts.roomId, { token: P.token, name: P.name, look: {}, ...opts.join });
  const log = [];
  r.onMessage("dorm", (m) => log.push(m));
  return { r, log };
}
const refused = async (P, roomId, join) => { try { const d = await dormJoin(P, { roomId, join }); await d.r.leave(); return null; } catch (e) { return String(e && e.message || e); } };

const LAYOUT = { v: 1, t: "gothic", items: [{ d: "rug_round_cream", x: 0, y: 0, z: -1.8, r: 0 }, { d: "poster_lake", x: 0.5, y: 1.6, z: -3.6, r: 0, s: "n" }, { d: "beanbag_red", x: -0.9, y: 0, z: -2.5, r: 1 }] };

(async () => {
  for (const n of [9, 10, 11, 12]) TOK[n] = account(n);
  const A = await campus("Alice", TOK[9].access_token), B = await campus("Bob", TOK[10].access_token), C = await campus("Carol", TOK[11].access_token);
  const O = await campus("Olive"), O2 = await campus("Oscar"); // open world: anonymous

  // 0) open world: an anonymous player opens and looks around their own room, but never invites or gets invited
  O.room.send("dorm_open", {});
  const otk = await waitFor(O.log, (m) => m.k === "ticket");
  ok(otk && otk.owner === "g_" + O.sid && otk.roomId === "dorm_g_" + O.sid, `open world: a ticket for their own room (${otk?.roomId})`);
  const OD = otk && await O.c.create("dorm", { name: "Olive", ticket: otk.ticket, layout: LAYOUT }).catch(() => null);
  ok(!!OD, "open world: can open their own room and look around");
  O.room.send("dorm_invite", { to: O2.sid });
  ok(!!(await waitFor(O.log, (m) => m.k === "error" && m.reason === "mode")) && !O2.log.some((m) => m.k === "invite"), "open world → open world invite refused (mode)");
  O.room.send("dorm_invite", { to: A.sid });
  ok(!!(await waitFor(O.log, (m) => m.k === "error" && m.reason === "mode", 2000)) && !A.log.some((m) => m.k === "invite"), "open world → Story invite refused (mode)");
  await OD?.leave().catch(() => {});

  // 1) A opens: ticket for her own owner key; creates dorm_<owner> with a layout
  A.room.send("dorm_open", {});
  const tk = await waitFor(A.log, (m) => m.k === "ticket");
  ok(tk && tk.owner === TOK[9].user.id && tk.roomId === "dorm_" + TOK[9].user.id && tk.ticket.length > 16, `A gets a ticket for her own room (${tk?.roomId})`);
  // a forged ticket can't create anybody's room
  let err = null; try { await C.c.create("dorm", { token: C.token, ticket: "nope", layout: LAYOUT }); } catch (e) { err = String(e.message || e); }
  ok(!!err, `create with a forged ticket refused (${err})`);
  const AD = await (async () => { const r = await A.c.create("dorm", { token: A.token, ticket: tk.ticket, layout: LAYOUT, hall: "3009" }); const log = []; r.onMessage("dorm", (m) => log.push(m)); return { r, log }; })();
  const wA = await waitFor(AD.log, (m) => m.k === "welcome");
  ok(AD.r.roomId === tk.roomId && wA?.role === "owner" && wA.layout.items.length === 3, `A owns ${AD.r.roomId} (multiplayer room id = owner id), layout stored (${wA?.layout.items.length} items)`);
  // the ticket is not a key to someone else's room: C can't use A's ticket on a second create
  err = null; try { await C.c.create("dorm", { token: C.token, ticket: tk.ticket }); } catch (e) { err = String(e.message || e); }
  ok(!!err, `second room for the same owner refused (${err})`);

  // 2) uninvited C refused
  let why = await refused(C, tk.roomId, {});
  ok(!!why, `uninvited C refused (${why})`);
  why = await refused(C, tk.roomId, { invite: "forged-token", sid: C.sid });
  ok(!!why, `forged invite token refused (${why})`);

  // 3) A invites B; B joins and receives the layout
  A.room.send("dorm_invite", { to: O.sid });
  ok(!!(await waitFor(A.log, (m) => m.k === "error" && m.reason === "mode")) && !O.log.some((m) => m.k === "invite"), "Story → open world invite refused (mode)");
  A.room.send("dorm_invite", { to: A.sid });
  ok(!!(await waitFor(A.log, (m) => m.k === "error" && m.reason === "self")), "self-invite refused");
  A.room.send("dorm_invite", { to: B.sid });
  const inv = await waitFor(B.log, (m) => m.k === "invite");
  const ack = await waitFor(A.log, (m) => m.k === "invited");
  ok(inv && inv.from === A.name && inv.roomId === tk.roomId && inv.hall === "3009" && inv.exp - Date.now() > 110_000 && inv.exp - Date.now() <= 120_500, `B receives the invite (from ${inv?.from}, hall ${inv?.hall}, expires in ${Math.round((inv?.exp - Date.now()) / 1000)} s)`);
  ok(ack && ack.to === B.sid, "A gets the invited ack");
  ok(!C.log.some((m) => m.k === "invite"), "C never sees B's invite token");
  // C can't use B's token (addressed to B's session)
  why = await refused(C, tk.roomId, { invite: inv.token, sid: C.sid });
  ok(!!why, `C can't use B's token (${why})`);
  const BDj = await dormJoin(B, { roomId: tk.roomId, join: { invite: inv.token, sid: B.sid } });
  const wB = BDj && await waitFor(BDj.log, (m) => m.k === "welcome");
  ok(wB && wB.role === "visitor" && wB.ownerName === A.name && JSON.stringify(wB.layout) === JSON.stringify(wA.layout), `B joins as a visitor and receives A's layout (${wB?.layout?.items?.length} items)`);
  await sleep(150);
  ok(BDj && BDj.r.state.players.size === 2, `B sees both avatars in the room (players ${BDj?.r.state.players.size})`);
  // a used token can't be replayed
  why = await refused(B, tk.roomId, { invite: inv.token, sid: B.sid });
  ok(!!why, `used invite token can't be replayed (${why})`);

  // 4) visitor cannot edit; owner edits reach visitors
  BDj.r.send("layout", { v: 1, t: "gothic", items: [] });
  const den = await waitFor(BDj.log, (m) => m.k === "denied");
  ok(den && den.what === "layout", "visitor's layout edit denied");
  ok(!AD.log.some((m) => m.k === "layout"), "owner never received a layout from the visitor");
  const L2 = { ...LAYOUT, items: [...LAYOUT.items, { d: "goose_plush", x: 1.0, y: 0, z: -2.0, r: 2 }] };
  AD.r.send("layout", L2);
  const up = await waitFor(BDj.log, (m) => m.k === "layout");
  ok(up && up.layout.items.length === 4 && up.layout.items[3].d === "goose_plush", "owner's edit reaches the visitor");
  AD.r.send("layout", { v: 1, t: "gothic", items: [{ d: "not_a_thing", x: 0, y: 0, z: -1, r: 0 }] });
  ok(!!(await waitFor(AD.log, (m) => m.k === "denied" && m.what === "bad")), "invalid layout (unknown item) rejected");
  AD.r.send("layout", { v: 1, t: "gothic", items: [{ d: "beanbag_red", x: 40, y: 0, z: -1, r: 0 }] });
  await sleep(200);
  ok(AD.log.filter((m) => m.k === "denied" && m.what === "bad").length === 2 && !BDj.log.some((m) => m.k === "layout" && m.layout.items.some((i) => i.x === 40)), "out-of-room coordinates rejected");

  // 5) invite expiry (debug ttl)
  A.room.send("dorm_invite", { to: C.sid, ttlMs: 300 });
  const invC = await waitFor(C.log, (m) => m.k === "invite");
  ok(invC && invC.exp - Date.now() < 400, `C gets a short debug invite (${invC && invC.exp - Date.now()} ms)`);
  await sleep(500);
  why = await refused(C, tk.roomId, { invite: invC.token, sid: C.sid });
  ok(why && /expired|not invited/.test(why), `expired invite refused (${why})`);

  // 6) visitor cap: 6 visitors max
  const extra = [];
  for (let i = 0; i < 6; i++) extra.push(await campus("Visitor" + i, TOK[12].access_token)); // one account, six sessions
  const joined = [];
  for (const G of extra) { A.room.send("dorm_invite", { to: G.sid }); }
  await sleep(300);
  for (const G of extra) {
    const iv = G.log.find((m) => m.k === "invite") || null;
    if (!iv) { joined.push(null); continue; }
    try { joined.push(await dormJoin(G, { roomId: tk.roomId, join: { invite: iv.token, sid: G.sid } })); } catch (e) { joined.push(String(e.message || e)); }
  }
  const nOk = joined.filter((j) => j && typeof j === "object").length, last = joined[5];
  const fullErr = A.log.some((m) => m.k === "error" && m.reason === "full");
  ok(nOk === 5 && (typeof last === "string" || last === null), `room holds B + 5 more = 6 visitors; the 7th is refused (${typeof last === "string" ? last : last ? "joined!" : "no invite"})`);
  void fullErr;

  // 7) owner leaves → room closes for visitors
  await AD.r.leave();
  const closed = await waitFor(BDj.log, (m) => m.k === "closed", 2000);
  ok(!!closed, "visitors are told when the host leaves");
  await sleep(400);
  why = await refused(C, tk.roomId, {});
  ok(!!why, `closed room can't be joined (${why})`);

  for (const P of [A, B, C, O, O2, ...extra]) await P.room.leave().catch(() => {});
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

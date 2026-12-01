import type { Client, Room } from "colyseus";
import { createHash } from "node:crypto";
import {
  CH, CH_CAPS, CH_PINS, blockKeyOf, nyDay, rpsBeats,
  type BusyReason, type ChAsk, type ChGame, type ChMsg, type ChReply, type ChRow, type PayStatus, type RefuseReason, type RpsMove,
} from "../../shared/challenge.js";
import { NET } from "../../shared/config.js";
import type { Identity } from "./auth.js";

/**
 * Challenges hub (docs/REFERENCE_SSIM.md §e): invites between two nearby players IN THE SAME MODE and three short games —
 * Tag, Race to the Pin, Rock Paper Scissors — simulated here at 10 Hz from the room's own (speed-checked) player
 * positions. Clients only ask, answer, pick (rps) or quit; this hub alone decides tags, arrivals, rounds, winners,
 * forfeits and payouts. Payouts: CH.pay amounts, in-memory daily caps (CH_CAPS) and then the service-role-only
 * `challenge_award` RPC (supabase/migrations/0013_challenges.sql), which re-checks the caps against the ledger.
 * Modes (client/src/mode.ts): Story players are signed in, open-world players anonymous. Open world vs open world plays
 * for fun and is never paid ("free"); a Story player and an open-world player can't challenge each other ("mode").
 * Payment needs BOTH players to hold a verified account (a userId from the JWT) — the client is never asked.
 */
interface Pos { name: string; guest: boolean; x: number; y: number; z: number; a: number }
interface Invite { id: number; from: string; to: string; game: ChGame; wheels: boolean; expires: number; timer: { clear(): void } }
interface Game {
  gid: number; game: ChGame; ids: [string, string]; names: Record<string, string>; uids: Record<string, string>;
  goAt: number; endsAt: number; wheels: boolean;
  anchor: Map<string, { x: number; z: number; t: number }>; // travel / speed check (1 s windows)
  // tag
  it?: string; itMs: Record<string, number>; immune?: string; immuneUntil: number; ring?: { x: number; z: number; r: number }; outsideSince: Map<string, number>;
  // race
  pin?: { name: string; x: number; z: number };
  // rps
  round: number; roundStart: number; roundEnds: number; picks: Map<string, RpsMove>; wins: Record<string, number>;
  lastState: number;
}

const FAST = process.env.CHALLENGE_FAST === "1";
const TUNE = {
  tagMs: FAST ? CH.fast.tagMs : CH.tag.durationMs,
  raceLimitMs: FAST ? CH.fast.raceLimitMs : CH.race.limitMs,
  declineCooldownMs: FAST ? CH.fast.declineCooldownMs : CH.declineCooldownMs,
  minPaidMs: FAST ? CH.fast.minPaidMs : CH.race.minPaidMs,
};
const GAMES = new Set<ChGame>(["tag", "race", "rps"]);
const MOVES = new Set<RpsMove>(["rock", "paper", "scissors"]);
const BUSY = new Set<BusyReason>(["", "scene", "activity", "inside"]);
const SUPABASE_URL = process.env.SUPABASE_URL, SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

export function challengeKey(userId: string) { return blockKeyOf(createHash("sha256").update("gt-ch:" + userId).digest("hex")); }

export class ChallengeHub {
  private nextId = 1;
  private invites = new Map<number, Invite>();
  private games = new Map<number, Game>();
  private inGame = new Map<string, Game>(); // session → game
  private busy = new Map<string, BusyReason>();
  private blocks = new Map<string, Set<string>>(); // session → blocked challenge keys
  private snoozed = new Map<string, number>(); // identity → until
  private cooldown = new Map<string, number>(); // "fromIdentity>toIdentity" → until
  private lastAskAt = new Map<string, number>(); // target session → last invite time (any sender)
  private lastMsg = new Map<string, number>(); // sender session → last ch_ask (rate)
  private paid = new Map<string, number>(); // "day|uid" and "day|uid|opp" → paid count today (in memory; the RPC is the real cap)

  constructor(private room: Room, private players: () => Map<string, Pos>) {
    room.onMessage("ch_ask", (c: Client, m: ChAsk) => this.onAsk(c, m));
    room.onMessage("ch_reply", (c: Client, m: ChReply) => this.onReply(c, m));
    room.onMessage("ch_cancel", (c: Client, m: { id?: number }) => this.onCancel(c, m));
    room.onMessage("ch_status", (c: Client, m: { busy?: BusyReason }) => { const b = m?.busy ?? ""; if (BUSY.has(b)) this.busy.set(c.sessionId, b); });
    room.onMessage("ch_blocks", (c: Client, m: { keys?: unknown }) => {
      const keys = Array.isArray(m?.keys) ? m.keys.filter((k): k is string => typeof k === "string" && /^[0-9a-f]{16}$/.test(k)).slice(0, 200) : [];
      this.blocks.set(c.sessionId, new Set(keys));
    });
    room.onMessage("ch_pick", (c: Client, m: { move?: RpsMove }) => this.onPick(c, m));
    room.onMessage("ch_quit", (c: Client) => { const g = this.inGame.get(c.sessionId); if (g) this.forfeit(g, c.sessionId, "forfeit"); });
    room.clock.setInterval(() => this.step(), 1000 / CH.tick);
  }

  // ───────────────────────── helpers ─────────────────────────
  private client(id: string) { return this.room.clients.find((c) => c.sessionId === id); }
  private ident(id: string) { return this.client(id)?.auth as Identity | undefined; }
  /** Identity key for cooldowns / snooze (survives a reconnect for signed-in players). */
  private who(id: string) { return this.ident(id)?.userId || `s:${id}`; }
  private send(id: string, m: ChMsg) { this.client(id)?.send("ch", m); }
  /** Anonymous = open world (no verified account). Server truth only: the identity from onAuth. */
  private isAnon(id: string) { return !this.ident(id)?.userId; }
  /** The key a player can be blocked by: their account, or (anonymous) this connection. */
  private blockKey(id: string) { return challengeKey(this.ident(id)?.userId || `s:${id}`); }
  private pendingFor(id: string) { for (const v of this.invites.values()) if (v.to === id || v.from === id) return v; return null; }

  // ───────────────────────── invites ─────────────────────────
  private onAsk(c: Client, m: ChAsk) {
    const from = c.sessionId, now = Date.now();
    const to = typeof m?.to === "string" ? m.to : "";
    const refuse = (reason: RefuseReason, extra: { waitMs?: number; busy?: BusyReason } = {}) => this.send(from, { k: "refused", to, reason, ...extra });
    if (now - (this.lastMsg.get(from) ?? 0) < 600) return; // key-mash guard (silent)
    this.lastMsg.set(from, now);
    if (!m || !GAMES.has(m.game)) return refuse("bad");
    const P = this.players(), p = P.get(from), t = P.get(to);
    if (!p) return refuse("bad");
    if (!t || !this.client(to)) return refuse("offline");
    if (to === from) return refuse("self");
    if (this.isAnon(from) !== this.isAnon(to)) return refuse("mode"); // open world and Story Mode never play each other
    const fu = this.ident(from)?.userId, tu = this.ident(to)?.userId;
    if (fu && fu === tu) return refuse("self"); // the same account in two tabs
    if (this.inGame.has(from) || (this.busy.get(from) ?? "")) return refuse("you_busy");
    if (this.inGame.has(to)) return refuse("ingame");
    const tb = this.busy.get(to) ?? "";
    if (tb) return refuse("busy", { busy: tb });
    if (Math.hypot(t.x - p.x, t.z - p.z) > CH.askRange || Math.abs(t.y - p.y) > 6) return refuse("far");
    if ((this.snoozed.get(this.who(to)) ?? 0) > now) return refuse("snoozed");
    if (this.blocks.get(to)?.has(this.blockKey(from))) return refuse("blocked");
    const cd = (this.cooldown.get(`${this.who(from)}>${this.who(to)}`) ?? 0) - now;
    if (cd > 0) return refuse("cooldown", { waitMs: cd });
    if (this.pendingFor(from)) return refuse("pending");
    if (this.pendingFor(to)) return refuse("busy", { busy: "" });
    const gap = CH.askGapMs - (now - (this.lastAskAt.get(to) ?? 0));
    if (gap > 0) return refuse("cooldown", { waitMs: gap });
    const id = this.nextId++, wheels = !!m.wheels;
    const inv: Invite = { id, from, to, game: m.game, wheels, expires: now + CH.inviteMs, timer: this.room.clock.setTimeout(() => this.expire(id), CH.inviteMs) };
    this.invites.set(id, inv);
    this.lastAskAt.set(to, now);
    this.send(from, { k: "sent", id, to, toName: clean(t.name), game: m.game, expires: inv.expires });
    this.send(to, { k: "invite", id, from, fromName: clean(p.name), fromKey: this.blockKey(from), game: m.game, wheels, expires: inv.expires });
  }

  private close(inv: Invite) { inv.timer.clear(); this.invites.delete(inv.id); }
  private coolDown(inv: Invite) { this.cooldown.set(`${this.who(inv.from)}>${this.who(inv.to)}`, Date.now() + TUNE.declineCooldownMs); }

  private expire(id: number) {
    const inv = this.invites.get(id); if (!inv) return;
    this.close(inv); this.coolDown(inv);
    this.send(inv.from, { k: "declined", id, by: inv.to, name: clean(this.players().get(inv.to)?.name ?? ""), why: "timeout" });
    this.send(inv.to, { k: "closed", id, why: "timeout" });
  }

  private onCancel(c: Client, m: { id?: number }) {
    const inv = this.invites.get(Number(m?.id));
    if (!inv || inv.from !== c.sessionId) return;
    this.close(inv);
    this.send(inv.to, { k: "closed", id: inv.id, why: "cancelled" });
  }

  private onReply(c: Client, m: ChReply) {
    const inv = this.invites.get(Number(m?.id));
    if (!inv || inv.to !== c.sessionId) return;
    this.close(inv);
    const name = clean(this.players().get(inv.to)?.name ?? "");
    if (m.snooze) this.snoozed.set(this.who(inv.to), Date.now() + CH.snoozeMs);
    if (m.block) { let s = this.blocks.get(inv.to); if (!s) this.blocks.set(inv.to, (s = new Set())); s.add(this.blockKey(inv.from)); }
    if (!m.yes) {
      this.coolDown(inv);
      this.send(inv.from, { k: "declined", id: inv.id, by: inv.to, name, why: "no" });
      return;
    }
    // re-validate at accept time: both still here, free, and still close-ish (they may have shuffled a few metres)
    const P = this.players(), a = P.get(inv.from), b = P.get(inv.to);
    if (!a || !b || !this.client(inv.from)) { this.send(inv.to, { k: "closed", id: inv.id, why: "cancelled" }); return; }
    if (this.inGame.has(inv.from) || this.inGame.has(inv.to) || (this.busy.get(inv.from) ?? "") || Math.hypot(a.x - b.x, a.z - b.z) > CH.askRange * 2) {
      this.send(inv.from, { k: "declined", id: inv.id, by: inv.to, name, why: "busy" });
      this.send(inv.to, { k: "closed", id: inv.id, why: "cancelled" });
      return;
    }
    this.send(inv.to, { k: "closed", id: inv.id, why: "answered" });
    this.start(inv, a, b);
  }

  // ───────────────────────── games ─────────────────────────
  private start(inv: Invite, a: Pos, b: Pos) {
    const now = Date.now(), goAt = now + CH.countdownMs, ids: [string, string] = [inv.from, inv.to];
    const g: Game = {
      gid: inv.id, game: inv.game, ids, names: { [inv.from]: clean(a.name), [inv.to]: clean(b.name) },
      uids: { [inv.from]: this.ident(inv.from)?.userId ?? "", [inv.to]: this.ident(inv.to)?.userId ?? "" },
      goAt, endsAt: goAt, wheels: inv.wheels, anchor: new Map(), itMs: { [inv.from]: 0, [inv.to]: 0 }, immuneUntil: 0, outsideSince: new Map(),
      round: 0, roundStart: 0, roundEnds: 0, picks: new Map(), wins: { [inv.from]: 0, [inv.to]: 0 }, lastState: 0,
    };
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    if (g.game === "tag") {
      g.it = ids[Math.random() < 0.5 ? 0 : 1];
      g.endsAt = goAt + TUNE.tagMs;
      g.ring = { x: r1(mx), z: r1(mz), r: CH.tag.ringR };
    } else if (g.game === "race") {
      g.pin = pickPin(mx, mz);
      g.endsAt = goAt + TUNE.raceLimitMs;
    } else {
      g.round = 1; g.roundStart = goAt; g.roundEnds = goAt + CH.rps.roundMs;
      g.endsAt = goAt + CH.rps.maxRounds * (CH.rps.roundMs + CH.rps.revealMs);
    }
    for (const id of ids) {
      this.inGame.set(id, g);
      const p = this.players().get(id)!; g.anchor.set(id, { x: p.x, z: p.z, t: now });
      // any other invite involving either player is void now
      for (const v of [...this.invites.values()]) if (v.from === id || v.to === id) {
        this.close(v);
        const other = v.from === id ? v.to : v.from;
        if (v.from === other) this.send(other, { k: "declined", id: v.id, by: id, name: g.names[id], why: "busy" });
        else this.send(other, { k: "closed", id: v.id, why: "cancelled" });
      }
    }
    this.games.set(g.gid, g);
    const msg: ChMsg = {
      k: "start", gid: g.gid, game: g.game, players: ids.map((id) => ({ id, name: g.names[id] })), now, goAt, endsAt: g.endsAt,
      it: g.it, ring: g.ring, pin: g.pin, wheels: g.wheels,
    };
    for (const id of ids) this.send(id, msg);
  }

  private step() {
    if (!this.games.size) return;
    const now = Date.now(), P = this.players(), dt = 1000 / CH.tick;
    for (const g of [...this.games.values()]) {
      const [A, B] = g.ids, pa = P.get(A), pb = P.get(B);
      if (!pa || !pb) { this.forfeit(g, pa ? B : A, "left"); continue; }
      // travel / speed check: map travel ("tp") and speed hacks forfeit — positions over each 1 s window
      let cheat: string | null = null;
      for (const id of g.ids) {
        const p = P.get(id)!, an = g.anchor.get(id)!, el = now - an.t, d = Math.hypot(p.x - an.x, p.z - an.z);
        if (d > NET.maxSpeed * Math.max(el, 100) / 1000 + 8) { cheat = id; break; }
        if (el >= 1000) g.anchor.set(id, { x: p.x, z: p.z, t: now });
      }
      if (cheat) { this.forfeit(g, cheat, "travel"); continue; }
      if (now < g.goAt) continue;
      if (g.game === "tag") { if (this.stepTag(g, P, now, dt)) continue; }
      else if (g.game === "race") { if (this.stepRace(g, P, now)) continue; }
      else if (this.stepRps(g, now)) continue;
      if (now - g.lastState >= 1000 / CH.stateHz) { g.lastState = now; this.sendState(g, P, now); }
    }
  }

  /** Returns true when the game ended. */
  private stepTag(g: Game, P: Map<string, Pos>, now: number, dt: number): boolean {
    if (now >= g.endsAt) { this.finish(g, "time"); return true; }
    const it = g.it!, other = g.ids[0] === it ? g.ids[1] : g.ids[0];
    g.itMs[it] += dt;
    const pi = P.get(it)!, po = P.get(other)!;
    const immune = g.immune === other && now < g.immuneUntil;
    if (!immune && Math.hypot(pi.x - po.x, pi.z - po.z) <= CH.tag.touch + CH.tag.tolerance && Math.abs(pi.y - po.y) <= CH.tag.dy) {
      g.it = other; g.immune = it; g.immuneUntil = now + CH.tag.noTagBackMs;
      for (const id of g.ids) this.send(id, { k: "event", gid: g.gid, kind: "tag", by: it, target: other, at: now });
    }
    for (const id of g.ids) {
      const p = P.get(id)!, out = Math.hypot(p.x - g.ring!.x, p.z - g.ring!.z) > g.ring!.r;
      if (!out) { g.outsideSince.delete(id); continue; }
      const since = g.outsideSince.get(id) ?? now; g.outsideSince.set(id, since);
      if (now - since > CH.tag.outsideMs) { this.forfeit(g, id, "outside"); return true; }
    }
    return false;
  }

  private stepRace(g: Game, P: Map<string, Pos>, now: number): boolean {
    const pin = g.pin!;
    const arrived = g.ids.filter((id) => { const p = P.get(id)!; return Math.hypot(p.x - pin.x, p.z - pin.z) <= CH.race.arriveR && (g.wheels || p.a !== 4); });
    if (arrived.length) {
      // both inside on the same tick: the one nearer the pin wins
      const w = arrived.sort((a, b) => dist(P.get(a)!, pin) - dist(P.get(b)!, pin))[0];
      for (const id of g.ids) this.send(id, { k: "event", gid: g.gid, kind: "finish", id: w, ms: now - g.goAt });
      this.finish(g, "finish", w);
      return true;
    }
    if (now >= g.endsAt) { this.finish(g, "limit"); return true; }
    return false;
  }

  private stepRps(g: Game, now: number): boolean {
    if (now < g.roundStart) return false; // reveal pause between rounds
    if (g.picks.size < 2 && now < g.roundEnds) return false;
    const [A, B] = g.ids, a = g.picks.get(A), b = g.picks.get(B);
    let w: string | null = null;
    if (a && !b) w = A; else if (b && !a) w = B; else if (a && b && a !== b) w = rpsBeats(a, b) ? A : B;
    if (w) g.wins[w]++;
    for (const id of g.ids) this.send(id, { k: "event", gid: g.gid, kind: "round", round: g.round, picks: { [A]: a ?? "", [B]: b ?? "" }, winner: w, wins: { ...g.wins } });
    const need = Math.ceil(CH.rps.rounds / 2);
    if (g.wins[A] >= need || g.wins[B] >= need || g.round >= CH.rps.maxRounds || (!a && !b && g.round >= 2)) {
      this.room.clock.setTimeout(() => { if (this.games.get(g.gid) === g) this.finish(g, "rounds"); }, CH.rps.revealMs);
      g.roundStart = Infinity; // frozen until the end message
      return false;
    }
    g.round++; g.picks.clear();
    g.roundStart = now + CH.rps.revealMs; g.roundEnds = g.roundStart + CH.rps.roundMs;
    return false;
  }

  private onPick(c: Client, m: { move?: RpsMove }) {
    const g = this.inGame.get(c.sessionId), now = Date.now();
    if (!g || g.game !== "rps" || !m?.move || !MOVES.has(m.move)) return;
    if (now < g.roundStart || now > g.roundEnds + 250 || g.picks.has(c.sessionId)) return;
    g.picks.set(c.sessionId, m.move);
  }

  private sendState(g: Game, P: Map<string, Pos>, now: number) {
    const m: Extract<ChMsg, { k: "state" }> = { k: "state", gid: g.gid, now };
    if (g.game === "tag") {
      m.it = g.it; m.itMs = { ...g.itMs }; if (now < g.immuneUntil) { m.immune = g.immune; m.immuneUntil = g.immuneUntil; }
      if (g.outsideSince.size) m.outside = Object.fromEntries([...g.outsideSince].map(([id, t]) => [id, t + CH.tag.outsideMs]));
    } else if (g.game === "race") {
      m.dist = Object.fromEntries(g.ids.map((id) => [id, Math.round(dist(P.get(id)!, g.pin!))]));
    } else { m.round = g.round; m.wins = { ...g.wins }; m.roundEnds = g.roundEnds; }
    for (const id of g.ids) this.send(id, m);
  }

  private forfeit(g: Game, by: string, reason: "forfeit" | "left" | "travel" | "outside") {
    const winner = g.ids[0] === by ? g.ids[1] : g.ids[0];
    this.finish(g, reason, winner, by);
  }

  private finish(g: Game, reason: Extract<ChMsg, { k: "end" }>["reason"], winnerIn: string | null = null, by?: string) {
    if (this.games.get(g.gid) !== g) return;
    this.games.delete(g.gid);
    for (const id of g.ids) if (this.inGame.get(id) === g) this.inGame.delete(id);
    const P = this.players(), now = Date.now();
    let winner = winnerIn, rows: ChRow[];
    const names = g.names;
    if (by) {
      const why = { forfeit: "Gave up", left: "Left the game", travel: "Travelled away", outside: "Left the play area" }[reason as "forfeit"] ?? "Out";
      rows = [{ id: winner!, name: names[winner!], place: 1, score: 0, label: "Wins by forfeit" }, { id: by, name: names[by], place: 2, score: 0, label: why }];
    } else if (g.game === "tag") {
      const [A, B] = g.ids, a = g.itMs[A], b = g.itMs[B];
      winner = a === b ? null : a < b ? A : B;
      rows = g.ids.map((id) => ({ id, name: names[id], score: Math.round(g.itMs[id]), label: `${clock(g.itMs[id])} as "it"`, place: winner === null ? 1 : id === winner ? 1 : 2 }));
    } else if (g.game === "race") {
      if (!winner) { // time limit: nearer the pin ranks first, but nobody "won"
        const [A, B] = g.ids, da = P.get(A) ? dist(P.get(A)!, g.pin!) : Infinity, db = P.get(B) ? dist(P.get(B)!, g.pin!) : Infinity;
        rows = g.ids.map((id) => { const d = id === A ? da : db; return { id, name: names[id], score: Math.round(d), label: Number.isFinite(d) ? `${Math.round(d)} m to go` : "—", place: d <= (id === A ? db : da) ? 1 : 2 }; });
      } else {
        rows = g.ids.map((id) => {
          const p = P.get(id), d = p ? Math.round(dist(p, g.pin!)) : 0;
          return id === winner ? { id, name: names[id], place: 1, score: now - g.goAt, label: clock(now - g.goAt) } : { id, name: names[id], place: 2, score: d, label: `${d} m to go` };
        });
      }
    } else {
      const [A, B] = g.ids;
      winner = g.wins[A] === g.wins[B] ? null : g.wins[A] > g.wins[B] ? A : B;
      rows = g.ids.map((id) => ({ id, name: names[id], score: g.wins[id], label: `${g.wins[id]} ${g.wins[id] === 1 ? "round" : "rounds"}`, place: winner === null || id === winner ? 1 : 2 }));
    }
    rows.sort((x, y) => x.place - y.place);
    const played = now - g.goAt;
    for (const id of g.ids) {
      const won = winner === id;
      const decision = this.payDecision(g, id, won, reason, played);
      this.send(id, { k: "end", gid: g.gid, game: g.game, reason, rows, winner, by, pay: { bux: decision.bux, status: decision.status } });
      if (decision.status === "pending") {
        const uid = g.uids[id], opp = g.uids[g.ids[0] === id ? g.ids[1] : g.ids[0]];
        awardChallenge(uid, opp, g.game, won).then((bal) => {
          this.send(id, bal === null ? { k: "pay", gid: g.gid, bux: decision.bux, status: "capped" } : { k: "pay", gid: g.gid, bux: decision.bux, status: "paid", balance: bal });
        }).catch(() => this.send(id, { k: "pay", gid: g.gid, bux: decision.bux, status: "off" }));
      }
    }
    console.log(`[challenge] ${g.game} #${g.gid} ${reason} winner=${winner ? names[winner] : "—"}`);
  }

  /** Who gets paid: finished games only, two distinct signed-in players, CH.pay amounts, daily caps (in memory, then the RPC). */
  private payDecision(g: Game, id: string, won: boolean, reason: string, played: number): { bux: number; status: PayStatus } {
    const bux = CH.pay[g.game][won ? 0 : 1];
    if (!["time", "finish", "rounds"].includes(reason)) return { bux: 0, status: "short" };
    if (g.game === "race" && played < TUNE.minPaidMs) return { bux: 0, status: "short" };
    const uid = g.uids[id], opp = g.uids[g.ids[0] === id ? g.ids[1] : g.ids[0]];
    if (!uid || !opp) return { bux: 0, status: "free" }; // open world: never paid (both must be signed in)
    if (uid === opp) return { bux: 0, status: "none" };
    if (bux <= 0) return { bux: 0, status: "none" };
    const day = nyDay(), ku = `${day}|${uid}`, kp = `${day}|${uid}|${opp}`;
    if ((this.paid.get(ku) ?? 0) >= CH_CAPS.perUserDay || (this.paid.get(kp) ?? 0) >= CH_CAPS.perPairDay) return { bux, status: "capped" };
    this.paid.set(ku, (this.paid.get(ku) ?? 0) + 1); this.paid.set(kp, (this.paid.get(kp) ?? 0) + 1);
    if (this.paid.size > 5000) for (const k of this.paid.keys()) if (!k.startsWith(day)) this.paid.delete(k);
    if (!SUPABASE_URL || !SERVICE_KEY) return { bux, status: "off" }; // local dev: decided and counted, no wallet to credit
    return { bux, status: "pending" };
  }

  leave(id: string) {
    for (const v of [...this.invites.values()]) {
      if (v.from !== id && v.to !== id) continue;
      this.close(v);
      if (v.from === id) this.send(v.to, { k: "closed", id: v.id, why: "cancelled" });
      else this.send(v.from, { k: "declined", id: v.id, by: id, name: clean(this.players().get(id)?.name ?? ""), why: "gone" });
    }
    const g = this.inGame.get(id);
    if (g) this.forfeit(g, id, "left");
    this.busy.delete(id); this.blocks.delete(id); this.lastAskAt.delete(id); this.lastMsg.delete(id);
  }
}

/** Payout via the service-role-only `challenge_award` RPC (0013_challenges.sql). New balance, or null when refused. */
async function awardChallenge(userId: string, opponent: string, game: ChGame, won: boolean): Promise<number | null> {
  if (!SUPABASE_URL || !SERVICE_KEY || !userId || !opponent) return null;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/challenge_award`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ p_user: userId, p_opponent: opponent, p_game: game, p_won: won }),
  });
  if (!r.ok) throw new Error(`challenge_award ${r.status}`);
  const v = (await r.json()) as number | null;
  return typeof v === "number" ? v : null;
}

function pickPin(x: number, z: number) {
  const ok = CH_PINS.filter((p) => { const d = Math.hypot(p.x - x, p.z - z); return d >= CH.race.minDist && d <= CH.race.maxDist; });
  if (ok.length) return { ...ok[Math.floor(Math.random() * ok.length)] };
  // far from the main campus: the landmark closest to the band
  const band = (p: { x: number; z: number }) => Math.abs(Math.hypot(p.x - x, p.z - z) - (CH.race.minDist + CH.race.maxDist) / 2);
  return { ...[...CH_PINS].sort((a, b) => band(a) - band(b))[0] };
}
const dist = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);
const r1 = (n: number) => Math.round(n * 10) / 10;
const clean = (s: string) => s.replace(/ \(guest\)$/, ""); // names from before the two modes carried the suffix
function clock(ms: number) { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }

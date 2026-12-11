import { Room, Client, CloseCode, type AuthContext, type RoomException, type RoomMethodName } from "colyseus";
import { schema, t, StateView } from "@colyseus/schema";
import { Player } from "./schema.js";
import { NET, type MoveMsg, DEFAULT_LOOK } from "../../shared/config.js";
import { verify, ALLOW_GUESTS, ANON_PER_IP, anonIdentity, type Identity, recordPositions, collectRpc } from "./auth.js";
import { SnowballSim } from "./snowball.js";
import { TriviaSim } from "./trivia.js";
import { DragonBoard } from "./dragon.js";
import { market } from "./market.js";
import { dormHub } from "./dorm.js";
import { ChallengeHub } from "./challenge.js";
import { seen, seenKey } from "./stats.js";
import { moveOk, tpOk, destinations, TpQuiet, positionRows, WalkIn, collectibles, nearItem } from "./guard.js";
import { INTEREST, InterestGrid } from "./interest.js";

export { Player };

/** Everyone online, for the live count / Friends / map dots, when players are sent by interest (interest.ts). */
export const RosterEntry = schema({ name: t.string(), guest: t.boolean(), x: t.int16(), z: t.int16() }, "RosterEntry");
/** B2 (interest.ts): with interest management on, `players` entries reach a client only once its view holds them. */
export const CampusState = schema({ players: INTEREST.enabled ? t.map(Player).view() : t.map(Player), roster: t.map(RosterEntry) }, "CampusState");

type PlayerT = InstanceType<typeof Player>;

/** A usable coordinate: finite AND small (|n| ≤ 1e6; campus is ±2.2 km) — 1e39 is finite as a double but ±Infinity as the
 *  schema's float32, which every other client would receive (B6 fuzz). */
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e6;
const EMOTES = new Set(["wave", "dance", "cheer", "shrug", "point", "sit", ""]);
const PHRASES = new Set([
  "Hi!", "Go Big Red!", "Race you!", "Nice!", "GG", "Follow me", "Brb", "Help?", "LOL", "Thanks!",
]);

/** Anonymous (open-world) campus seats per IP, across every room instance in this process. */
const anonByIp = new Map<string, number>();
/** Per-connection token bucket for chatty messages (emote / say / look): `burst` at once, refilling `perSec`. */
class Bucket { private t = new Map<string, { n: number; at: number }>(); constructor(private burst: number, private perSec: number) {}
  take(id: string) { const now = Date.now(), b = this.t.get(id) ?? { n: this.burst, at: now }; b.n = Math.min(this.burst, b.n + ((now - b.at) / 1000) * this.perSec); b.at = now; this.t.set(id, b); if (b.n < 1) return false; b.n -= 1; return true; }
  drop(id: string) { this.t.delete(id); } }

export class CampusRoom extends Room {
  maxClients = NET.maxClientsPerZone;
  state = new CampusState();
  private lastMove = new Map<string, number>();
  private snow!: SnowballSim;
  private trivia!: TriviaSim;
  private dragon!: DragonBoard;
  private challenge!: ChallengeHub;
  private chatty = new Bucket(4, 1); // emote / say: 4 at once, then one a second
  private looks = new Bucket(3, 0.2); // look changes: 3 at once, then one every 5 s
  /** Relocations (tp / join / reconnect) in the last 5 s: positions not recorded (guard.ts). */
  readonly quiet = new TpQuiet();
  /** Sessions whose next move is taken as-is: joined at the origin (no spawn yet) or just reconnected. */
  private free = new Set<string>();
  /** Collectibles: "walked in, not teleported in" per session (guard.ts WalkIn), and ≤ 2 claims a second. */
  readonly walk = new WalkIn(this.quiet);
  private claims = new Bucket(2, 2);
  /** B2: per session, the other players its view holds. */
  private visible = new Map<string, Set<string>>();
  private grid = new InterestGrid();

  onCreate() {
    this.patchRate = NET.patchRateMs;
    this.snow = new SnowballSim(this, () => this.state.players as unknown as Map<string, PlayerT>);
    this.trivia = new TriviaSim(this, () => this.state.players as unknown as Map<string, PlayerT>);
    this.dragon = new DragonBoard(this);
    this.challenge = new ChallengeHub(this, () => this.state.players as unknown as Map<string, PlayerT>); // Challenges (REFERENCE_SSIM §e)
    market.attach(this); // Eco-Market (SPECS §14): one global book shared by every room instance
    dormHub.attach(this); // Dorm rooms (SPECS §10): dorm_open tickets + invites to other campus sessions
    // Every 5 s, store signed-in players' positions (server-trusted) so collect() can validate proximity.
    this.clock.setInterval(() => {
      // (not within 5 s of a relocation: collect() then still sees the old spot, so a teleport can't become a pickup)
      const seats: { sessionId: string; userId?: string; x: number; z: number }[] = [];
      this.clients.forEach((c) => { const id = c.auth as Identity, p = this.state.players.get(c.sessionId) as PlayerT | undefined; if (p && id?.userId) seats.push({ sessionId: c.sessionId, userId: id.userId, x: p.x, z: p.z }); });
      const rows = positionRows(seats, this.quiet);
      if (rows.length) recordPositions(rows).catch(() => {});
    }, 5000);

    if (INTEREST.enabled) {
      this.clock.setInterval(() => this.updateInterest(), INTEREST.everyMs);
      this.clock.setInterval(() => this.updateRoster(), INTEREST.rosterMs);
    }

    const pendingTp = new Map<string, { clear(): void }>();
    this.onMessage("move", (client, m: MoveMsg) => {
      const p = this.state.players.get(client.sessionId) as PlayerT | undefined;
      if (!p || !m || ![m.x, m.y, m.z, m.ry].every(finite)) return;
      // Server-side speed sanity check: reject teleports (dt clamped to 2 s in guard.ts, so idling banks no distance).
      const now = Date.now();
      if (pendingTp.has(client.sessionId)) return; // a relocation is queued; positions until then are from the new spot
      const free = this.free.has(client.sessionId);
      if (!moveOk(p, m, now - (this.lastMove.get(client.sessionId) ?? now - 100), NET.maxSpeed, free)) {
        client.send("correct", { x: p.x, y: p.y, z: p.z });
        return;
      }
      if (free) { this.free.delete(client.sessionId); this.quiet.mark(client.sessionId, now); }
      this.lastMove.set(client.sessionId, now);
      p.x = m.x; p.y = m.y; p.z = m.z; p.ry = m.ry; p.a = (m.a | 0) & 7; p.s = (m.s! | 0) & 0xff; p.vy = Math.max(-127, Math.min(127, m.v! | 0));
      if (finite(m.t)) p.t = (m.t! | 0) & 0xffff;
    });

    // Explicit relocation (map "Go there", leaving a building, story Travel): accepted when short or landing near a
    // building (guard.ts tpOk), else corrected; rate-limited; and positions aren't recorded for 5 s after it.
    const lastTp = new Map<string, number>();
    this.onMessage("tp", (client, m: { x: number; y: number; z: number }) => {
      const p = this.state.players.get(client.sessionId) as PlayerT | undefined;
      if (!p || !m || ![m.x, m.y, m.z].every(finite)) return;
      const others: { x: number; z: number }[] = []; this.state.players.forEach((o, k) => { if (k !== client.sessionId) others.push(o); });
      if (!tpOk(p, m, destinations(), others, !!(client.auth as Identity | undefined)?.guest)) { console.warn(`[tp] refused ${p.name} -> ${m.x.toFixed(0)},${m.z.toFixed(0)}`); client.send("correct", { x: p.x, y: p.y, z: p.z }); return; }
      this.quiet.mark(client.sessionId);
      const now = Date.now(), wait = 800 - (now - (lastTp.get(client.sessionId) ?? 0));
      const apply = () => {
        pendingTp.delete(client.sessionId);
        const q = this.state.players.get(client.sessionId) as PlayerT | undefined; if (!q) return;
        lastTp.set(client.sessionId, Date.now());
        q.x = m.x; q.y = m.y; q.z = m.z;
        this.quiet.mark(client.sessionId);
        this.free.delete(client.sessionId);
        this.lastMove.set(client.sessionId, Date.now());
      };
      // too soon: don't drop it (the client already moved and would be snapped back) — apply once the window opens
      if (wait > 0) { pendingTp.get(client.sessionId)?.clear(); pendingTp.set(client.sessionId, this.clock.setTimeout(apply, wait)); return; }
      apply();
    });

    // ── collectibles (0024_collect_server.sql): signed-in players claim a lost ID / plaque; the server checks it's
    // within 4 m / 6 m of its live position and that the player walked there (guard.ts WalkIn), then pays via collect_for.
    this.clock.setInterval(() => this.state.players.forEach((p, k) => this.walk.see(k, p as PlayerT)), 250);
    this.onMessage("collect", (client, m: { item?: unknown }) => {
      const uid = (client.auth as Identity | undefined)?.userId, item = typeof m?.item === "string" ? m.item : "";
      const it = item.length <= 16 ? collectibles().get(item) : undefined;
      const p = this.state.players.get(client.sessionId) as PlayerT | undefined;
      if (!uid || !it || !p || !this.claims.take(client.sessionId)) return; // guests / junk / flood: no reply
      const no = (reason: "walk" | "far" | "done" | "limit" | "error") => client.send("collect_no", { item, reason });
      if (!nearItem(p, it)) return no("far");
      if (!this.walk.ok(client.sessionId, p)) return no("walk");
      collectRpc.call(uid, item).then((r) => {
        if ("error" in r) return no(r.error);
        if (r.reward <= 0) return no("done");
        client.send("collect_ok", { item, reward: r.reward, balance: r.balance, total: r.total, setBonus: r.setBonus });
      }).catch(() => no("error"));
    });

    this.onMessage("emote", (client, e: string) => {
      const p = this.state.players.get(client.sessionId) as PlayerT | undefined;
      if (!p || !EMOTES.has(e) || !this.chatty.take(client.sessionId)) return;
      p.emote = e;
      this.clock.setTimeout(() => { if (p.emote === e) p.emote = ""; }, 3000);
    });

    this.onMessage("say", (client, phrase: string) => {
      if (!PHRASES.has(phrase) || !this.chatty.take(client.sessionId)) return; // preset phrases only at launch
      this.broadcast("say", { id: client.sessionId, text: phrase });
    });

    this.onMessage("look", (client, look: unknown) => {
      const p = this.state.players.get(client.sessionId) as PlayerT | undefined;
      if (!p || !this.looks.take(client.sessionId)) return;
      const s = JSON.stringify(look ?? {});
      if (s.length < 400) p.look = s;
    });
  }

  /**
   * Story players join with their Supabase token; open-world players anonymously (`name`, or `guestName` from clients
   * before the two modes) when ALLOW_GUESTS is on. A token that doesn't verify never falls back to a Story identity.
   */
  async onAuth(_client: Client, options: { token?: string; name?: string; guestName?: string }, context?: AuthContext) {
    const id = await verify(options?.token);
    if (id) return id;
    if (!ALLOW_GUESTS) throw new Error("Sign in with your cornell.edu email to play.");
    const ip = context?.headers?.get?.("fly-client-ip") || context?.ip || "";
    if (ip && (anonByIp.get(ip) ?? 0) >= ANON_PER_IP) throw new Error("Too many open-world players from this network right now. Try again in a bit.");
    return anonIdentity(options?.name ?? options?.guestName, ip || undefined);
  }

  onJoin(client: Client, options: { x?: number; z?: number; look?: unknown; vid?: unknown }) {
    const id = client.auth as Identity;
    const p = new Player();
    p.name = id.name;
    p.guest = id.guest; // = anonymous (open world): clients colour the name tag and never offer cross-mode challenges / invites
    if (id.ip) anonByIp.set(id.ip, (anonByIp.get(id.ip) ?? 0) + 1);
    seen.add(seenKey(id.userId, options?.vid, client.sessionId)); // /stats "today" (stats.ts): counts only, never sent
    p.look = JSON.stringify(options?.look ?? DEFAULT_LOOK).slice(0, 400);
    p.x = finite(options?.x) ? options.x! : 0;
    p.z = finite(options?.z) ? options.z! : 0;
    p.y = 0;
    this.state.players.set(client.sessionId, p);
    if (INTEREST.enabled) {
      // B2: this client sees itself now and the players near it from the next pass (≤ 200 ms); everyone sees it in the roster
      client.view = new StateView();
      client.view.add(p);
      this.visible.set(client.sessionId, new Set());
      this.state.roster.set(client.sessionId, new RosterEntry({ name: p.name, guest: p.guest, x: 0, z: 0 }));
      this.updateInterest();
    }
    this.quiet.mark(client.sessionId); // the join spot is the client's word: don't record it straight away
    if (p.x === 0 && p.z === 0) this.free.add(client.sessionId); // no spawn yet: the first move places the player
    dormHub.join(client);
    console.log(`[join] ${p.name} (${this.clients.length} in ${this.roomId})`);
  }

  /** Dropped without consent (network blip, tab asleep): keep the seat 20 s for the SDK's automatic reconnection.
   *  A client the server itself threw out (CloseCode.WITH_ERROR: a forged or malformed message) gets no seat: returning
   *  without allowReconnection makes Colyseus run onLeave now, so its body never lingers in the world (soaking up
   *  snowballs, standing in the roster) for 20 s. */
  onDrop(client: Client, code?: number) {
    if (code === CloseCode.WITH_ERROR) { console.log(`[kick] ${(client.auth as Identity | undefined)?.name ?? client.sessionId}: removed now (no seat held)`); return; }
    console.log(`[drop] ${(client.auth as Identity | undefined)?.name ?? client.sessionId}: holding seat 20 s`);
    // not awaited: on timeout the deferred rejects and Colyseus runs onLeave itself (awaiting it surfaced as an OnDropException)
    this.allowReconnection(client, 20).catch(() => {});
  }

  /** Back on the same session: the client kept moving while we weren't listening, so take its next position as-is. */
  onReconnect(client: Client) {
    this.free.add(client.sessionId);
    this.quiet.mark(client.sessionId);
    console.log(`[reconnect] ${(client.auth as Identity | undefined)?.name ?? client.sessionId}`);
  }

  /** B2: re-bucket everyone and bring each client's view up to date (players within 160 m in, beyond 200 m out). */
  private updateInterest() {
    const players = this.state.players as unknown as Map<string, PlayerT>;
    this.grid.build(players);
    const get = (id: string) => players.get(id);
    for (const c of this.clients) {
      const view = c.view, p = players.get(c.sessionId), vis = this.visible.get(c.sessionId);
      if (!view || !p || !vis) continue;
      this.grid.update(c.sessionId, p, vis, get, (id) => view.add(players.get(id)!), (id) => view.remove(players.get(id)!));
    }
  }

  /** B2: roster positions to the metre (only entries that moved change, so idle players cost nothing). */
  private updateRoster() {
    this.state.players.forEach((p, id) => {
      const r = this.state.roster.get(id); if (!r) return;
      const x = Math.max(-32768, Math.min(32767, Math.round(p.x))), z = Math.max(-32768, Math.min(32767, Math.round(p.z)));
      if (r.x !== x) r.x = x;
      if (r.z !== z) r.z = z;
    });
  }

  /** Errors thrown in handlers / timers: log with context and keep the room running. */
  onUncaughtException(error: RoomException, methodName: RoomMethodName) {
    console.error(`[room ${this.roomId}] uncaught in ${methodName}:`, error);
  }

  onLeave(client: Client) {
    const id = client.auth as Identity | undefined;
    if (id?.ip) { const n = (anonByIp.get(id.ip) ?? 1) - 1; if (n > 0) anonByIp.set(id.ip, n); else anonByIp.delete(id.ip); }
    this.chatty.drop(client.sessionId); this.looks.drop(client.sessionId);
    this.state.players.delete(client.sessionId); // (also out of every view: their clients get the DELETE)
    if (INTEREST.enabled) {
      this.state.roster.delete(client.sessionId);
      this.visible.delete(client.sessionId);
      for (const v of this.visible.values()) v.delete(client.sessionId);
      client.view?.dispose();
    }
    this.lastMove.delete(client.sessionId);
    this.quiet.drop(client.sessionId); this.free.delete(client.sessionId);
    this.walk.drop(client.sessionId); this.claims.drop(client.sessionId);
    this.snow.leave(client.sessionId);
    this.trivia.leave(client.sessionId);
    this.dragon.leave(client.sessionId);
    this.challenge.leave(client.sessionId);
    market.leave(client.sessionId);
    dormHub.leave(client.sessionId);
  }
}

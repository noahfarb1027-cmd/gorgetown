import { Room, Client, type AuthContext } from "colyseus";
import { schema, t } from "@colyseus/schema";
import { Player } from "./schema.js";
import { NET, type MoveMsg, DEFAULT_LOOK } from "../../shared/config.js";
import { verify, ALLOW_GUESTS, ANON_PER_IP, anonIdentity, type Identity, recordPositions } from "./auth.js";
import { SnowballSim } from "./snowball.js";
import { TriviaSim } from "./trivia.js";
import { DragonBoard } from "./dragon.js";
import { market } from "./market.js";
import { dormHub } from "./dorm.js";
import { ChallengeHub } from "./challenge.js";
import { seen, seenKey } from "./stats.js";

export { Player };

export const CampusState = schema({ players: t.map(Player) }, "CampusState");

type PlayerT = InstanceType<typeof Player>;

const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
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
      const rows: { user_id: string; x: number; z: number }[] = [];
      this.clients.forEach((c) => { const id = c.auth as Identity, p = this.state.players.get(c.sessionId) as PlayerT | undefined; if (p && id?.userId) rows.push({ user_id: id.userId, x: p.x, z: p.z }); });
      if (rows.length) recordPositions(rows).catch(() => {});
    }, 5000);

    const pendingTp = new Map<string, { clear(): void }>();
    this.onMessage("move", (client, m: MoveMsg) => {
      const p = this.state.players.get(client.sessionId) as PlayerT | undefined;
      if (!p || !m || ![m.x, m.y, m.z, m.ry].every(finite)) return;
      // Server-side speed sanity check: reject teleports.
      const now = Date.now();
      const dt = Math.max(0.05, (now - (this.lastMove.get(client.sessionId) ?? now - 100)) / 1000);
      const dist = Math.hypot(m.x - p.x, m.z - p.z);
      if (pendingTp.has(client.sessionId)) return; // a relocation is queued; positions until then are from the new spot
      if (dist > NET.maxSpeed * dt + 2 && !(p.x === 0 && p.z === 0)) {
        client.send("correct", { x: p.x, y: p.y, z: p.z });
        return;
      }
      this.lastMove.set(client.sessionId, now);
      p.x = m.x; p.y = m.y; p.z = m.z; p.ry = m.ry; p.a = (m.a | 0) & 7; p.s = (m.s! | 0) & 0xff; p.vy = Math.max(-127, Math.min(127, m.v! | 0));
    });

    // Explicit relocation (map "Go there", leaving a building): position isn't tied to the economy, so
    // accept it, but rate-limit so it can't be used to spam movement.
    const lastTp = new Map<string, number>();
    this.onMessage("tp", (client, m: { x: number; y: number; z: number }) => {
      const p = this.state.players.get(client.sessionId) as PlayerT | undefined;
      if (!p || !m || ![m.x, m.y, m.z].every(finite)) return;
      const now = Date.now(), wait = 800 - (now - (lastTp.get(client.sessionId) ?? 0));
      const apply = () => {
        pendingTp.delete(client.sessionId);
        const q = this.state.players.get(client.sessionId) as PlayerT | undefined; if (!q) return;
        lastTp.set(client.sessionId, Date.now());
        q.x = m.x; q.y = m.y; q.z = m.z;
        this.lastMove.set(client.sessionId, Date.now());
      };
      // too soon: don't drop it (the client already moved and would be snapped back) — apply once the window opens
      if (wait > 0) { pendingTp.get(client.sessionId)?.clear(); pendingTp.set(client.sessionId, this.clock.setTimeout(apply, wait)); return; }
      apply();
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
    dormHub.join(client);
    console.log(`[join] ${p.name} (${this.clients.length} in ${this.roomId})`);
  }

  onLeave(client: Client) {
    const id = client.auth as Identity | undefined;
    if (id?.ip) { const n = (anonByIp.get(id.ip) ?? 1) - 1; if (n > 0) anonByIp.set(id.ip, n); else anonByIp.delete(id.ip); }
    this.chatty.drop(client.sessionId); this.looks.drop(client.sessionId);
    this.state.players.delete(client.sessionId);
    this.lastMove.delete(client.sessionId);
    this.snow.leave(client.sessionId);
    this.trivia.leave(client.sessionId);
    this.dragon.leave(client.sessionId);
    this.challenge.leave(client.sessionId);
    market.leave(client.sessionId);
    dormHub.leave(client.sessionId);
  }
}

/**
 * Dorm rooms (docs/SPECS.md §10): private "dorm" Colyseus rooms keyed by owner, joined only by invitation.
 *
 * Authorization is entirely by secrets issued over the campus room (whose sessions we know):
 *  - `dorm_open` (campus) → the server mints a ticket for that session's owner key (user id, or g_<campus session> for
 *    open-world players, who are anonymous). Only the ticket holder can create / own `dorm_<owner>`; the room id IS the
 *    owner id. Anyone can open and look around their own room.
 *  - `dorm_invite {to}` (campus) → the owner (who must hold a ticket) invites another live campus session. The server
 *    sends that session — and only it — a single-use token that expires in 2 minutes (DORM.inviteTtlMs).
 *  - A visitor joins `dorm_<owner>` by id with {invite, sid}; onAuth checks token, owner, recipient session, expiry,
 *    that the owner is present, and the visitor cap (DORM.maxVisitors). Visitors must be the same account the invite
 *    was addressed to.
 *  - Invites are Story Mode only (client/src/mode.ts): both the host and the invited player must be signed in. An
 *    anonymous (open-world) identity can neither send nor receive one, so nothing about it reaches dorm_invites.
 * Inside, the owner alone may send "layout" (validated by shared/dorm.ts sanitizeLayout); visitors get it read-only.
 * When the owner leaves, the room closes and visitors are told ("closed").
 */
import { randomBytes } from "node:crypto";
import { Room, type Client } from "colyseus";
import { schema, t } from "@colyseus/schema";
import { DORM, dormRoomId, sanitizeLayout, emptyLayout, type DormCampusMsg, type DormInviteMsg, type DormJoinOpts, type DormLayout, type DormRoomMsg } from "../../shared/dorm.js";
import { DEFAULT_LOOK, type MoveMsg } from "../../shared/config.js";
import { verify, ALLOW_GUESTS, anonIdentity, recordDormInvite, type Identity } from "./auth.js";
import { Player } from "./schema.js";

type PlayerT = InstanceType<typeof Player>;
export const DORM_DEBUG = process.env.TRIVIA_DEBUG === "1" || process.env.DORM_DEBUG === "1" || process.env.NODE_ENV !== "production";
const secret = () => randomBytes(18).toString("base64url");
/** A usable coordinate: finite AND small (|n| ≤ 1e6; campus is ±2.2 km) — 1e39 is finite as a double but ±Infinity as the
 *  schema's float32, which every other client would receive (B6 fuzz). */
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e6;

interface CampusSeat { client: Client; id: Identity }
interface Ticket { owner: string; sid: string; name: string; ticket: string }
interface Invite { token: string; owner: string; roomId: string; to: string; toUser: string; exp: number }

/** Process-wide registry shared by every CampusRoom instance and every DormRoom. */
class DormHub {
  seats = new Map<string, CampusSeat>();
  tickets = new Map<string, Ticket>(); // ticket secret → ticket
  bySid = new Map<string, Ticket>(); // campus session → its ticket
  invites = new Map<string, Invite>(); // token → invite
  rooms = new Map<string, DormRoom>(); // owner key → live room
  private sent = new Map<string, number[]>();

  ownerKey(sid: string, id: Identity) { return id.userId ? id.userId : "g_" + sid; }

  /** Wire the campus room's dorm messages. */
  attach(room: Room) {
    room.onMessage("dorm_open", (c) => this.open(c));
    room.onMessage("dorm_invite", (c, m: DormInviteMsg) => this.invite(c, m));
  }
  join(c: Client) { this.seats.set(c.sessionId, { client: c, id: c.auth as Identity }); }
  leave(sid: string) {
    this.seats.delete(sid); this.sent.delete(sid);
    const tk = this.bySid.get(sid); if (tk) { this.bySid.delete(sid); this.tickets.delete(tk.ticket); }
    for (const [k, v] of this.invites) if (v.to === sid) this.invites.delete(k);
  }

  private send(c: Client, m: DormCampusMsg) { c.send("dorm", m); }
  private open(c: Client) {
    const seat = this.seats.get(c.sessionId); if (!seat) return;
    let tk = this.bySid.get(c.sessionId);
    if (!tk) {
      tk = { owner: this.ownerKey(c.sessionId, seat.id), sid: c.sessionId, name: seat.id.name, ticket: secret() };
      this.bySid.set(c.sessionId, tk); this.tickets.set(tk.ticket, tk);
    }
    this.send(c, { k: "ticket", owner: tk.owner, roomId: dormRoomId(tk.owner), ticket: tk.ticket });
  }
  private invite(c: Client, m: DormInviteMsg) {
    const tk = this.bySid.get(c.sessionId);
    if (!tk) return this.send(c, { k: "error", reason: "no_ticket" });
    if (!m || typeof m.to !== "string") return this.send(c, { k: "error", reason: "bad" });
    if (m.to === c.sessionId) return this.send(c, { k: "error", reason: "self" });
    const to = this.seats.get(m.to);
    if (!to) return this.send(c, { k: "error", reason: "offline" });
    // Story Mode only: signed in on both sides (open-world players are anonymous and never invite or get invited)
    if (!this.seats.get(c.sessionId)?.id.userId || !to.id.userId) return this.send(c, { k: "error", reason: "mode" });
    const now = Date.now(), hist = (this.sent.get(c.sessionId) ?? []).filter((t0) => now - t0 < 60_000);
    if (hist.length >= DORM.invitesPerMinute) return this.send(c, { k: "error", reason: "rate" });
    hist.push(now); this.sent.set(c.sessionId, hist);
    const room = this.rooms.get(tk.owner);
    if (room && room.visitorCount() >= DORM.maxVisitors) return this.send(c, { k: "error", reason: "full" });
    // one live invite per (owner, recipient): a re-invite replaces the old token
    for (const [k, v] of this.invites) if (v.owner === tk.owner && v.to === m.to) this.invites.delete(k);
    const ttl = DORM_DEBUG && finite(m.ttlMs) ? Math.max(50, Math.min(DORM.inviteTtlMs, m.ttlMs!)) : DORM.inviteTtlMs;
    const inv: Invite = { token: secret(), owner: tk.owner, roomId: dormRoomId(tk.owner), to: m.to, toUser: to.id.userId, exp: now + ttl };
    this.invites.set(inv.token, inv);
    this.sweep();
    const ownerUser = this.seats.get(c.sessionId)?.id.userId;
    if (ownerUser && inv.toUser) recordDormInvite(ownerUser, inv.toUser, inv.exp).catch(() => {});
    this.send(to.client, { k: "invite", from: tk.name, roomId: inv.roomId, token: inv.token, exp: inv.exp, hall: room?.hall ?? "" });
    this.send(c, { k: "invited", to: m.to, name: to.id.name, exp: inv.exp });
  }
  sweep() { const now = Date.now(); for (const [k, v] of this.invites) if (v.exp < now) this.invites.delete(k); }
}
export const dormHub = new DormHub();

export const DormState = schema({ players: t.map(Player) }, "DormState");

export class DormRoom extends Room {
  maxClients = DORM.maxVisitors + 1;
  state = new DormState();
  owner = "";
  ownerSid = "";
  ownerName = "";
  hall = "";
  layout: DormLayout = emptyLayout("gothic");
  private roles = new Map<string, "owner" | "visitor">();

  visitorCount() { let n = 0; for (const r of this.roles.values()) if (r === "visitor") n++; return n; }

  onCreate(o: DormJoinOpts) {
    // Only a ticket holder can create a dorm room, and only their own (room id = owner id).
    const tk = typeof o?.ticket === "string" ? dormHub.tickets.get(o.ticket) : undefined;
    if (!tk) throw new Error("not your room");
    if (dormHub.rooms.has(tk.owner)) throw new Error("room already open");
    this.owner = tk.owner; this.roomId = dormRoomId(tk.owner);
    dormHub.rooms.set(this.owner, this);
    this.setPrivate(true);
    this.patchRate = 50;
    const bound = (p: PlayerT, m: MoveMsg) => { p.x = Math.max(-8, Math.min(8, m.x)); p.y = Math.max(-1, Math.min(4, m.y)); p.z = Math.max(-9, Math.min(2, m.z)); p.ry = m.ry; p.a = (m.a | 0) & 7; p.s = (m.s! | 0) & 0xff; p.vy = Math.max(-127, Math.min(127, m.v! | 0)); };
    this.onMessage("move", (c, m: MoveMsg) => { const p = this.state.players.get(c.sessionId) as PlayerT | undefined; if (p && m && [m.x, m.y, m.z, m.ry].every(finite)) bound(p, m); });
    this.onMessage("layout", (c, raw: unknown) => {
      if (this.roles.get(c.sessionId) !== "owner") return this.tell(c, { k: "denied", what: "layout" });
      const L = sanitizeLayout(raw);
      if (!L) return this.tell(c, { k: "denied", what: "bad" });
      this.layout = L;
      for (const cl of this.clients) if (cl.sessionId !== c.sessionId) this.tell(cl, { k: "layout", layout: L });
    });
    this.onMessage("emote", (c, e: string) => {
      const p = this.state.players.get(c.sessionId) as PlayerT | undefined;
      if (!p || !["wave", "dance", "cheer", "shrug", "point", "sit", ""].includes(e)) return;
      p.emote = e; this.clock.setTimeout(() => { if (p.emote === e) p.emote = ""; }, 3000);
    });
  }

  private tell(c: Client, m: DormRoomMsg) { c.send("dorm", m); }

  async onAuth(_c: Client, o: DormJoinOpts) {
    const id: Identity | null = (await verify(o?.token)) ?? (ALLOW_GUESTS ? anonIdentity(o?.name ?? o?.guestName) : null);
    if (!id) throw new Error("sign in to visit");
    // owner: ticket for this room
    if (typeof o?.ticket === "string") {
      const tk = dormHub.tickets.get(o.ticket);
      if (!tk || tk.owner !== this.owner) throw new Error("not your room");
      if (this.ownerSid) throw new Error("already in your room");
      const L = sanitizeLayout(o.layout);
      return { id, role: "owner" as const, name: tk.name, layout: L, hall: typeof o.hall === "string" ? o.hall.replace(/[^A-Za-z0-9]/g, "").slice(0, 8) : "" };
    }
    // visitor: a live, unexpired invite addressed to the presenting campus session
    const inv = typeof o?.invite === "string" ? dormHub.invites.get(o.invite) : undefined;
    if (!inv || inv.owner !== this.owner) throw new Error("not invited");
    if (inv.exp < Date.now()) { dormHub.invites.delete(inv.token); throw new Error("invite expired"); }
    if (o.sid !== inv.to) throw new Error("not invited");
    if (!inv.toUser || inv.toUser !== id.userId) throw new Error("not invited"); // signed-in visitors only (Story Mode)
    if (!this.ownerSid) throw new Error("host is not in their room");
    if (this.visitorCount() >= DORM.maxVisitors) throw new Error("room is full");
    dormHub.invites.delete(inv.token); // single use
    dormHub.sweep();
    return { id, role: "visitor" as const, name: id.name };
  }

  onJoin(c: Client, o: DormJoinOpts) {
    const a = c.auth as { id: Identity; role: "owner" | "visitor"; name: string; layout?: DormLayout | null; hall?: string };
    this.roles.set(c.sessionId, a.role);
    if (a.role === "owner") { this.ownerSid = c.sessionId; this.ownerName = a.name; if (a.layout) this.layout = a.layout; if (a.hall) this.hall = a.hall; }
    const p = new Player();
    p.name = a.id.name; p.guest = a.id.guest;
    p.look = JSON.stringify(o?.look ?? DEFAULT_LOOK).slice(0, 400);
    p.x = 0; p.y = 0; p.z = -1.2;
    this.state.players.set(c.sessionId, p);
    this.tell(c, { k: "welcome", role: a.role, ownerName: this.ownerName, hall: this.hall, layout: this.layout });
    console.log(`[dorm] ${a.role} ${p.name} → ${this.roomId} (${this.visitorCount()} visitors)`);
  }

  onLeave(c: Client) {
    this.state.players.delete(c.sessionId);
    const role = this.roles.get(c.sessionId); this.roles.delete(c.sessionId);
    if (role === "owner") { // host left: close the room for everyone
      this.ownerSid = "";
      for (const cl of this.clients) this.tell(cl, { k: "closed" });
      this.clock.setTimeout(() => this.disconnect(), 150);
    }
  }

  onDispose() { if (dormHub.rooms.get(this.owner) === this) dormHub.rooms.delete(this.owner); }
}

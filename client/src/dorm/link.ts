/**
 * Dorm multiplayer (docs/SPECS.md §10; server/src/dorm.ts). Invitations travel over the campus room ("dorm" channel);
 * the visit itself is a separate private Colyseus room `dorm_<owner>` that only the owner (ticket) and invitees
 * (single-use token, 2 min) can join. The owner sends the layout; visitors receive it read-only and see each other's
 * avatars (same interpolation as net.ts remotes, kept minimal).
 */
import * as THREE from "three";
import { Client, type Room } from "@colyseus/sdk";
import { serverUrl, type Net } from "../net";
import { Avatar } from "../avatar";
import { DEFAULT_LOOK, type Look } from "../../../shared/config";
import { DORM, type DormCampusMsg, type DormLayout, type DormRoomMsg } from "../../../shared/dorm";

export interface Invite { from: string; roomId: string; token: string; exp: number; hall: string }
export interface Welcome { role: "owner" | "visitor"; ownerName: string; hall: string; layout: DormLayout }
interface Remote { avatar: Avatar; target: THREE.Vector3; ry: number; lookStr: string }

export class DormLink {
  private client: Client | null = null;
  private ticket: { owner: string; roomId: string; ticket: string } | null = null;
  private ticketWait: ((t: DormLink["ticket"]) => void)[] = [];
  /** The dorm room we're in (as owner or visitor), if any. */
  room: Room | null = null;
  role: "owner" | "visitor" | null = null;
  private remotes = new Map<string, Remote>();
  private scene: THREE.Scene | null = null;
  private acc = 0;
  private last = { x: NaN, z: NaN, ry: NaN, a: -1 };
  onInvite?: (inv: Invite) => void;
  onInvited?: (name: string) => void;
  onError?: (reason: string) => void;
  onLayout?: (L: DormLayout) => void;
  onClosed?: () => void;
  /** Who's in the room right now (names), for the room HUD. */
  onPeople?: (names: string[]) => void;

  constructor(private net: Net, private look: () => Look) {
    net.onRoom(() => {
      this.ticket = null;
      net.room?.onMessage("dorm", (m: DormCampusMsg) => this.campus(m));
    });
  }
  get online() { return !!this.net.room; }

  private campus(m: DormCampusMsg) {
    if (m.k === "ticket") { this.ticket = { owner: m.owner, roomId: m.roomId, ticket: m.ticket }; for (const cb of this.ticketWait.splice(0)) cb(this.ticket); }
    else if (m.k === "invite") this.onInvite?.({ from: m.from, roomId: m.roomId, token: m.token, exp: m.exp, hall: m.hall });
    else if (m.k === "invited") this.onInvited?.(m.name);
    else if (m.k === "error") this.onError?.(m.reason);
  }
  private getTicket(): Promise<DormLink["ticket"]> {
    if (this.ticket) return Promise.resolve(this.ticket);
    return new Promise((res) => {
      this.ticketWait.push(res); this.net.send("dorm_open", {});
      setTimeout(() => { const i = this.ticketWait.indexOf(res); if (i >= 0) { this.ticketWait.splice(i, 1); res(null); } }, 4000);
    });
  }
  private sdk() { return (this.client ??= new Client(serverUrl())); }
  private auth() { return { token: this.net.joinOpts?.token, name: this.net.joinOpts?.name, guestName: this.net.joinOpts?.name, look: this.look() }; }

  /** Open (create) our own dorm room so friends can be invited. Idempotent. */
  async host(layout: DormLayout, hall: string): Promise<boolean> {
    if (this.room && this.role === "owner") return true;
    if (this.room) await this.leave();
    const tk = await this.getTicket(); if (!tk) return false;
    try {
      const r = await this.sdk().create(DORM.roomName, { ...this.auth(), ticket: tk.ticket, layout, hall });
      this.bind(r, "owner");
      return true;
    } catch (e) { console.warn("dorm host failed", e); return false; }
  }
  /** Invite another campus session (their Net session id). */
  invite(sid: string) { this.net.send("dorm_invite", { to: sid }); }

  /** Accept an invitation: join the owner's room and wait for the layout. */
  async accept(inv: Invite): Promise<Welcome | null> {
    if (this.room) await this.leave();
    let r: Room;
    try { r = await this.sdk().joinById(inv.roomId, { ...this.auth(), invite: inv.token, sid: this.net.sessionId }); }
    catch (e) { console.warn("dorm join refused", e); return null; }
    const w = await new Promise<Welcome | null>((res) => {
      const to = setTimeout(() => res(null), 4000);
      r.onMessage("dorm", (m: DormRoomMsg) => { if (m.k === "welcome") { clearTimeout(to); res(m); } });
    });
    if (!w) { await r.leave().catch(() => {}); return null; }
    this.bind(r, "visitor");
    return w;
  }

  private bind(r: Room, role: "owner" | "visitor") {
    this.room = r; this.role = role;
    r.onMessage("dorm", (m: DormRoomMsg) => {
      if (m.k === "layout" && role === "visitor") this.onLayout?.(m.layout);
      else if (m.k === "closed") this.onClosed?.();
    });
    r.onLeave(() => { if (this.room === r) { this.room = null; this.role = null; this.clearRemotes(); if (role === "visitor") this.onClosed?.(); } });
  }
  sendLayout(L: DormLayout) { if (this.role === "owner") this.room?.send("layout", L); }
  async leave() {
    const r = this.room; this.room = null; this.role = null; this.clearRemotes();
    if (r) await r.leave().catch(() => {});
  }

  /** Render other people in this dorm room into `scene` (the room's interior scene); null to detach. */
  bindScene(scene: THREE.Scene | null) { if (scene !== this.scene) { this.clearRemotes(); this.scene = scene; } }
  private clearRemotes() { for (const r of this.remotes.values()) r.avatar.root.removeFromParent(); this.remotes.clear(); this.onPeople?.([]); }

  /** Per frame while inside a dorm room: send our room-local position (10 Hz), interpolate everyone else. */
  tick(dt: number, me: { pos: THREE.Vector3; ry: number; anim: number }) {
    const room = this.room; if (!room || !this.scene) return;
    if ((this.acc += dt) >= 0.1) {
      this.acc = 0; const L = this.last, p = me.pos;
      if (Math.abs(p.x - L.x) > 0.02 || Math.abs(p.z - L.z) > 0.02 || Math.abs(me.ry - L.ry) > 0.02 || me.anim !== L.a) {
        room.send("move", { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), ry: +me.ry.toFixed(3), a: me.anim });
        Object.assign(L, { x: p.x, z: p.z, ry: me.ry, a: me.anim });
      }
    }
    const players = (room.state as { players?: Map<string, any> }).players; if (!players) return;
    const seen = new Set<string>(); let changed = false;
    players.forEach((s: any, id: string) => {
      if (id === room.sessionId) return;
      seen.add(id);
      let r = this.remotes.get(id);
      if (!r) {
        let look: Look = DEFAULT_LOOK; try { look = { ...DEFAULT_LOOK, ...JSON.parse(s.look || "{}") }; } catch { /* default */ }
        const avatar = new Avatar(look, s.name, s.guest); avatar.root.position.set(s.x, s.y, s.z); this.scene!.add(avatar.root);
        r = { avatar, target: new THREE.Vector3(s.x, s.y, s.z), ry: s.ry, lookStr: s.look }; this.remotes.set(id, r); changed = true;
      }
      r.target.set(s.x, s.y, s.z); r.ry = s.ry; r.avatar.anim = s.a; r.avatar.emote = s.emote;
    });
    for (const [id, r] of this.remotes) if (!seen.has(id)) { r.avatar.root.removeFromParent(); this.remotes.delete(id); changed = true; }
    const k = Math.min(1, dt * 12);
    for (const r of this.remotes.values()) {
      const root = r.avatar.root; root.position.lerp(r.target, k);
      let d = r.ry - root.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); root.rotation.y += d * k;
      r.avatar.tick(dt, 0);
    }
    if (changed) { const names: string[] = []; players.forEach((s: any, id: string) => { if (id !== room.sessionId) names.push(s.name); }); this.onPeople?.(names); }
  }
}

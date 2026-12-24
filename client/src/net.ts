import * as THREE from "three";
import { Client, CloseCode, type Room } from "@colyseus/sdk";
import { NET, DEFAULT_LOOK, type Look } from "../../shared/config";
import { Avatar, NET_STATE, legacyNetState, migrateLook } from "./avatar";
import type { Player } from "./player";
import type { SnowMsg } from "../../shared/snowball";
import type { TriviaMsg, TriviaDebugMsg } from "../../shared/trivia";
import type { MarketMsg, MktHelloMsg, MktPlaceMsg } from "../../shared/market";
import { PatchClock, SampleBuf, SenderClock } from "./netinterp";
import { supabase } from "./supabase";

/** `?oldnet`: the pre-B1 remote smoothing (ease toward the newest sample) and instant server corrections. */
const OLDNET = typeof location !== "undefined" && new URLSearchParams(location.search).has("oldnet");
/** Own-position corrections from the server are blended in over this long (B1); further than SNAP_CORR m: snap. */
const CORR_MS = 150, SNAP_CORR2 = 6 * 6;

interface Remote {
  avatar: Avatar;
  target: THREE.Vector3;
  ry: number;
  name: string;
  lookStr: string;
  /** An open-world player (anonymous on the server: no account). Story players are signed in. */
  anon: boolean;
  /** B1: timed samples, drawn ~100 ms behind (netinterp.ts), on the sender's clock. */
  buf: SampleBuf;
  sc: SenderClock;
  /** Arrival time of the newest sample. */
  arr: number;
  /** Last sampled server position (a new sample only when it changes). */
  sx: number; sy: number; sz: number; sry: number;
  /** A QA stand-in (debugRemote): sampled per frame, not per patch. */
  fake: boolean;
}

export function serverUrl() {
  // dev / QA builds only: `?server=ws://127.0.0.1:4943` points the page at any local server (scripts/qa/reconnect.cjs).
  // Never in production: a link could otherwise send a Story player's access token to someone else's server.
  if (import.meta.env.MODE !== "production" && typeof location !== "undefined") {
    const q = new URLSearchParams(location.search).get("server");
    if (q && /^wss?:\/\/[^/?#]+$/.test(q)) return q;
  }
  const env = import.meta.env.VITE_GAME_SERVER_URL as string | undefined;
  if (env) return env;
  if (location.hostname === "localhost" || location.hostname.startsWith("192.168.")) return `ws://${location.hostname}:2567`;
  return "";
}

/** Reply to a "collect" claim: paid (balance = the account's new Bux), or refused and why. */
export type CollectReply =
  | { ok: true; item: string; reward: number; balance: number; total: number; setBonus: number }
  | { ok: false; item: string; reason: "walk" | "far" | "done" | "limit" | "error" };

export class Net {
  room: Room | null = null;
  remotes = new Map<string, Remote>();
  online = 0;
  onCount?: (n: number) => void;
  onSay?: (name: string, text: string) => void;
  private acc = 0;
  /** Credentials we joined with (reused to join private dorm rooms, SPECS §10). Open world: a name, never a token. */
  joinOpts: { token?: string; name?: string } | null = null;
  /** While inside a building: broadcast this (the doorway) instead of interior-local coordinates, and ignore server corrections. */
  holdAt: THREE.Vector3 | null = null;
  private last = { x: NaN, z: NaN, ry: NaN, a: -1, y: NaN, s: -1, v: 0 };
  /** QA stand-ins for remote players (debugRemote): fed fake server states, drawn by the same remote code. */
  private fakes = new Map<string, Record<string, unknown>>();
  private snowCbs = new Set<(m: SnowMsg) => void>();
  private triviaCbs = new Set<(m: TriviaMsg) => void>();
  private marketCbs = new Set<(m: MarketMsg) => void>();
  private collectCbs = new Set<(m: CollectReply) => void>();
  private roomCbs = new Set<() => void>();

  /** Reconnecting (P0.3): a dropped socket first resumes the same session (the SDK's reconnection token; the server
   *  holds the seat 20 s), and if that fails we join afresh with backoff 1, 2, 4, 8, then every 15 s. `?noreconnect`
   *  turns both off (QA: see what a lost connection looks like). */
  private connectOpts: { token?: string; name?: string; look: Look } | null = null;
  private rejoinTries = 0;
  private rejoinTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly noReconnect = typeof location !== "undefined" && new URLSearchParams(location.search).has("noreconnect");

  /** B1 jitter buffer: patch timeline, measured jitter and the adaptive render delay (QA reads it). */
  clock = new PatchClock(NET.patchRateMs);
  /** B1: the rest of a server correction still to blend into our own position. */
  private corr = new THREE.Vector3();
  private corrLeft = 0;
  private stallAt = NaN;

  constructor(private scene: THREE.Scene, private me: Player) {
    if (typeof window === "undefined") return;
    // Closing or reloading the tab is a real leave: tell the server (consented), else it holds our seat 20 s for a resume
    // that never comes and everyone nearby sees a frozen copy of us (plus one on the live count) next to the reloaded tab.
    window.addEventListener("pagehide", () => { void this.room?.leave(true); });
    // back from the back/forward cache after that leave: join again
    window.addEventListener("pageshow", (e) => { if (e.persisted && !this.room) { this.rejoinTries = 0; this.scheduleRejoin(); } });
  }

  async connect(opts: { token?: string; name?: string; look: Look }) {
    const url = serverUrl();
    if (!url) throw new Error("No game server configured");
    const client = new Client(url);
    this.connectOpts = opts;
    this.joinOpts = { token: opts.token, name: opts.name };
    // (`guestName` too: servers from before the two modes read the anonymous name from there)
    this.room = await client.joinOrCreate(NET.roomName, {
      token: opts.token, name: opts.name, guestName: opts.name, look: opts.look, x: this.me.pos.x, z: this.me.pos.z, vid: visitorId(),
    });
    this.rejoinTries = 0;
    this.room.reconnection.enabled = !this.noReconnect;
    this.room.reconnection.maxDelay = 4000; // retries within the server's 20 s seat hold
    // Resume even a session that is only seconds old. The SDK's default (5 s) gives up on those and we rejoin as a NEW
    // session while the server still holds the old one for 20 s: everyone else sees us twice (a frozen ghost) and the
    // count reads one too many. A session the server won't resume (kicked, expired) fails the resume → rejoin as before.
    this.room.reconnection.minUptime = 0;
    if (this.pendingTp) { this.room.send("tp", this.pendingTp); this.pendingTp = null; }
    this.room.onMessage("correct", (p: { x: number; y: number; z: number }) => this.correct(p));
    if (!OLDNET) { this.clock = new PatchClock(NET.patchRateMs); this.room.onStateChange(this.ingest); }
    this.room.onMessage("say", (m: { id: string; text: string }) => {
      const r = this.remotes.get(m.id);
      if (r) { r.avatar.say(m.text); this.onSay?.(r.name, m.text); }
      else if (m.id === this.room?.sessionId) this.me.avatar.say(m.text);
    });
    this.room.onMessage("snow", (m: SnowMsg) => { for (const cb of this.snowCbs) cb(m); });
    this.room.onMessage("trivia", (m: TriviaMsg) => { for (const cb of this.triviaCbs) cb(m); });
    this.room.onMessage("market", (m: MarketMsg) => { for (const cb of this.marketCbs) cb(m); });
    for (const k of ["collect_ok", "collect_no"] as const) this.room.onMessage(k, (m: CollectReply) => { for (const cb of this.collectCbs) cb({ ...m, ok: k === "collect_ok" } as CollectReply); });
    this.room.onDrop((code) => console.warn(`[net] connection dropped (${code}); resuming…`));
    this.room.onReconnect(() => console.info("[net] connection resumed"));
    this.room.onLeave((code) => {
      for (const id of this.remotes.keys()) this.drop(id);
      this.room = null;
      this.online = 0; // the next tick after a rejoin reports the count again
      this.onCount?.(1); // meanwhile it's just us (the HUD would otherwise keep the last count while we're offline)
      if (code !== CloseCode.CONSENTED) this.scheduleRejoin();
    });
    for (const cb of this.roomCbs) cb();
  }

  /** The session is gone (resume failed, server restarted): join again with backoff, as the same player at the same spot. */
  private scheduleRejoin() {
    if (this.noReconnect || this.rejoinTimer || !this.connectOpts) return;
    const wait = [1, 2, 4, 8][this.rejoinTries] ?? 15;
    this.rejoinTries++;
    console.warn(`[net] rejoining in ${wait} s (attempt ${this.rejoinTries})`);
    this.rejoinTimer = setTimeout(() => {
      this.rejoinTimer = null;
      if (this.room || !this.connectOpts) return;
      this.freshOpts(this.connectOpts).then((o) => this.connect(o)).then(() => console.info("[net] rejoined"), (e) => { console.warn("[net] rejoin failed:", e?.message ?? e); this.scheduleRejoin(); });
    }, wait * 1000);
  }

  /** A full rejoin after a Story session's access token (1 h) may have expired: join with the current one (getSession()
   *  refreshes it when due). Open-world players have no token and join as before; if the lookup fails, keep the old one. */
  private async freshOpts(o: { token?: string; name?: string; look: Look }) {
    if (!o.token || !supabase) return o;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token && token !== o.token) return { ...o, token };
    } catch { /* keep the old token */ }
    return o;
  }

  /** Run cb whenever we (re)join the server — immediately if already connected. Returns an unsubscribe function. */
  onRoom(cb: () => void) { this.roomCbs.add(cb); if (this.room) cb(); return () => { this.roomCbs.delete(cb); }; }

  /** Eco-Market (SPECS §14). hello: join the market (open-world players also claim their local preview balance + inventory). */
  marketHello(claims: MktHelloMsg) { this.room?.send("mkt_hello", claims); }
  /** Follow one item's book (depth, trades, candles) — or null for just the summary list. */
  marketSub(item: string | null) { this.room?.send("mkt_sub", { item }); }
  /** Place a limit order; the server matches it (price-time priority) and replies on the "market" channel. */
  marketPlace(o: MktPlaceMsg) { this.room?.send("mkt_place", o); }
  marketCancel(id: number, cid?: string) { this.room?.send("mkt_cancel", { id, cid }); }
  /** Subscribe to server market events; returns an unsubscribe function. Survives reconnects. */
  onMarket(cb: (m: MarketMsg) => void) { this.marketCbs.add(cb); return () => { this.marketCbs.delete(cb); }; }

  send(type: string, payload: unknown) { this.room?.send(type, payload); }

  /** Our server session id ("" while offline). */
  get sessionId() { return this.room?.sessionId ?? ""; }

  /** Snowball fight (SPECS §11): ask the server to throw; it alone simulates the arc and decides hits. */
  throwSnowball(dir: { x: number; y: number; z: number }, power: number) {
    this.room?.send("throw", { dir: { x: +dir.x.toFixed(4), y: +dir.y.toFixed(4), z: +dir.z.toFixed(4) }, power: +power.toFixed(3) });
  }

  /** Collectible claims (server/src/CampusRoom.ts "collect"): the server's verdict; returns an unsubscribe function. */
  onCollect(cb: (m: CollectReply) => void) { this.collectCbs.add(cb); return () => { this.collectCbs.delete(cb); }; }

  /** Subscribe to server snowball events; returns an unsubscribe function. Survives reconnects. */
  onSnow(cb: (m: SnowMsg) => void) { this.snowCbs.add(cb); return () => { this.snowCbs.delete(cb); }; }

  /** Trivia Night (SPECS §13): we're inside Willard Straight (re-sent every few seconds; the server checks our recorded position). */
  triviaJoin() { this.room?.send("trivia_join", {}); }
  triviaLeave() { this.room?.send("trivia_leave", {}); }
  triviaStatus() { this.room?.send("trivia_status", {}); }
  /** Answer question i with option index 0–3. The server timestamps receipt and scores; one answer per question. */
  triviaAnswer(i: number, choice: number) { this.room?.send("trivia_answer", { i, choice }); }
  /** Debug (?trivia=now): ask the server to start a round within 10 s. Refused unless the server allows debug. */
  triviaDebugStart(opts: TriviaDebugMsg = {}) { this.room?.send("trivia_debug", opts); }
  /** Subscribe to server trivia events; returns an unsubscribe function. Survives reconnects. */
  onTrivia(cb: (m: TriviaMsg) => void) { this.triviaCbs.add(cb); return () => { this.triviaCbs.delete(cb); }; }

  /** Tell the server we jumped somewhere (map travel, leaving a building) so its speed check doesn't snap us back. */
  private pendingTp: { x: number; y: number; z: number } | null = null;
  teleport(x: number, y: number, z: number) {
    // joining is async: a teleport made before the room exists is sent once it does (else the server's join
    // position wins and the next move is "corrected" straight back)
    if (this.room) this.room.send("tp", { x, y, z }); else this.pendingTp = { x, y, z };
    this.corrLeft = 0; this.corr.set(0, 0, 0);
    Object.assign(this.last, { x, y, z });
  }

  private drop(id: string) {
    const r = this.remotes.get(id);
    if (r) { this.scene.remove(r.avatar.root); r.avatar.dispose(); }
    this.remotes.delete(id);
  }

  /** Feet of remote avatars: the outdoor floor (remotes live in the campus scene; nothing to probe while we're inside). */
  private remoteGround = (x: number, z: number, y: number) => (this.me.indoor ? NaN : this.me.space.floorAt(x, z, y));

  private ensure(id: string, s: any): Remote {
    let r = this.remotes.get(id);
    if (!r) {
      let look: Look = DEFAULT_LOOK;
      try { look = migrateLook(JSON.parse(s.look || "{}")); } catch { /* default */ }
      const avatar = new Avatar(look, s.name, s.guest);
      avatar.root.position.set(s.x, s.y, s.z);
      avatar.root.rotation.y = s.ry ?? 0;
      avatar.ground = this.remoteGround;
      this.scene.add(avatar.root);
      r = { avatar, target: new THREE.Vector3(s.x, s.y, s.z), ry: s.ry, name: String(s.name ?? "").replace(/ \(guest\)$/, ""), lookStr: s.look, anon: !!s.guest,
        buf: new SampleBuf(), sc: new SenderClock(), arr: performance.now(), sx: s.x, sy: s.y, sz: s.z, sry: s.ry ?? 0, fake: this.fakes.has(id) };
      r.buf.push(r.arr, s.x, s.y, s.z, s.ry ?? 0);
      this.remotes.set(id, r);
    }
    return r;
  }
  /** One server state → the remote's targets and animation: legacy `a` (0–7) plus, from v3 clients, `s` (Avatar
   *  NET_STATE) and `vy` (vertical speed × 4) so jumps and falls pose the same as on the sender's screen. */
  private applyState(r: Remote, s: any) {
    if (s.look !== r.lookStr) {
      r.lookStr = s.look;
      try { r.avatar.setLook(migrateLook(JSON.parse(s.look))); } catch { /* ignore */ }
    }
    r.target.set(s.x, s.y, s.z);
    r.ry = s.ry;
    const raw = (s.s | 0) & 0xff, st = legacyNetState(raw), legacy = st !== raw; // an older client on a bike: the scooter / standing
    r.avatar.anim = legacy && st !== NET_STATE.scooter ? 0 : (s.a | 0) & 7;
    r.avatar.netState = st;
    r.avatar.vy = st && !legacy && typeof s.vy === "number" ? s.vy / 4 : null;
    r.avatar.emote = s.emote ?? "";
  }

  /** QA: a fake remote player driven by feed({ x, y, z, ry, a, s, v }) through the normal remote path. */
  debugRemote() {
    const id = "qa-" + Math.random().toString(36).slice(2, 8), P = this.me.pos;
    const st: Record<string, unknown> = { name: "QA remote", guest: true /* = anonymous (open world) on the wire */, look: "{}", x: P.x, y: P.y, z: P.z, ry: 0, a: 0, s: 0, vy: 0, emote: "" };
    this.fakes.set(id, st);
    const r = this.ensure(id, st);
    return { avatar: r.avatar, feed: (m: { x: number; y: number; z: number; ry: number; a: number; s?: number; v?: number }) => Object.assign(st, { ...m, vy: m.v ?? 0 }), drop: () => { this.fakes.delete(id); this.drop(id); } };
  }

  private seen = new Set<string>();
  private selfId = "";
  private visit = (s: any, id: string) => {
    if (id === this.selfId) return;
    this.seen.add(id);
    this.applyState(this.ensure(id, s), s);
  };

  tick(dt: number) {
    const room = this.room;
    if (!room && !this.fakes.size) return;
    if (this.corrLeft > 0) this.blendCorrection(dt);
    // Outbound: 20 Hz, only when something changed.
    this.acc += dt;
    if (room && this.acc >= NET.patchRateMs / 1000) {
      // (B1: keep the 20 Hz phase so samples are evenly spaced; ?oldnet: restart the count, as before)
      this.acc = OLDNET ? 0 : Math.min(this.acc - NET.patchRateMs / 1000, NET.patchRateMs / 1000);
      const p = this.holdAt ?? this.me.pos, av = this.me.avatar, a = this.holdAt ? 0 : av.anim, ry = this.me.ry;
      const st = this.holdAt ? 1 : av.netCode, v = st === 2 ? Math.max(-127, Math.min(127, Math.round(this.me.vel.y * 4))) : 0;
      const L = this.last;
      if (Math.abs(p.x - L.x) > 0.02 || Math.abs(p.z - L.z) > 0.02 || Math.abs(p.y - L.y) > 0.02 || Math.abs(ry - L.ry) > 0.02 || a !== L.a || st !== L.s || Math.abs(v - L.v) > 2) {
        // (t: our ms clock, 16 bits: remotes interpolate on it — B1; servers from before it ignore it)
        if (OLDNET) room.send("move", { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), ry: +ry.toFixed(3), a, s: st, v });
        else room.send("move", { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), ry: +ry.toFixed(3), a, s: st, v, t: Math.round(performance.now()) & 0xffff });
        L.x = p.x; L.y = p.y; L.z = p.z; L.ry = ry; L.a = a; L.s = st; L.v = v;
      }
    }
    if (OLDNET) { this.tickOld(dt, room); return; }
    // Inbound (B1): server players are sampled per patch (ingest); QA fakes per frame. Draw everyone ~100 ms behind.
    if (this.fakes.size) { this.selfId = ""; this.fakes.forEach(this.visitFake); }
    const now = performance.now(), R = this.clock.renderTime(now, dt * 1000), lastArr = this.clock.lastArr;
    let under = false;
    for (const r of this.remotes.values()) {
      const root = r.avatar.root, b = r.buf;
      // stalled: no patch at all since this remote's newest sample and its animation is a moving one (walk, sprint, air,
      // scooter): it may still be moving. Otherwise it stopped there.
      const anim = r.avatar.anim;
      if (b.sample(R, !r.fake && !(lastArr > r.arr) && anim >= 1 && anim <= 4)) under = true;
      root.position.set(b.x, b.y, b.z);
      root.rotation.y = b.ry;
      r.avatar.tick(dt, 0);
    }
    if (under && this.stallAt !== lastArr) { this.stallAt = lastArr; this.clock.underrun(); }
    this.countOnline(room);
  }

  /** The live count: the server's roster (everyone, B2) when it sends one, else the players we're sent plus us. */
  private countOnline(room: Room | null) {
    if (!room) return;
    const roster = (room.state as { roster?: Map<string, unknown> }).roster;
    const n = roster?.size ? roster.size : this.remotes.size + 1;
    if (n !== this.online) { this.online = n; this.onCount?.(n); }
  }

  /** Everyone else online, for the phone's Friends list and the map dots: players near us (drawn, exact) plus, from
   *  the roster, the ones too far away to be sent (B2; position to the metre, refreshed each second). */
  others(): { id: string; name: string; x: number; z: number; anon: boolean }[] {
    const out: { id: string; name: string; x: number; z: number; anon: boolean }[] = [];
    for (const [id, r] of this.remotes) out.push({ id, name: r.name, x: r.avatar.root.position.x, z: r.avatar.root.position.z, anon: r.anon });
    const room = this.room, roster = room ? (room.state as { roster?: Map<string, any> }).roster : undefined;
    roster?.forEach((e, id) => {
      if (id === room!.sessionId || this.remotes.has(id)) return;
      out.push({ id, name: String(e.name ?? "").replace(/ \(guest\)$/, ""), x: e.x, z: e.z, anon: !!e.guest });
    });
    return out;
  }

  /** B1: one patch arrived: sample every changed remote, stamped on its sender's clock (or on arrival, from older clients). */
  private patchNow = 0;
  private ingest = () => {
    const room = this.room;
    if (!room) return;
    const players = (room.state as { players?: Map<string, any> }).players;
    this.patchNow = performance.now();
    this.clock.patch(this.patchNow);
    this.seen.clear();
    this.selfId = room.sessionId;
    players?.forEach(this.visitPatch);
    for (const id of this.remotes.keys()) if (!this.seen.has(id) && !this.remotes.get(id)!.fake) this.drop(id);
  };
  private visitPatch = (s: any, id: string) => {
    if (id === this.selfId) return;
    this.seen.add(id);
    const r = this.ensure(id, s);
    this.applyState(r, s);
    if (s.x !== r.sx || s.y !== r.sy || s.z !== r.sz || s.ry !== r.sry) {
      const t = r.sc.stamp(s.t, this.patchNow, this.clock);
      this.sample(r, s, t === t ? t : r.buf.arrivalStamp(this.patchNow), this.patchNow);
    }
  };
  private visitFake = (s: any, id: string) => {
    const r = this.ensure(id, s), now = performance.now();
    this.applyState(r, s);
    if (s.x !== r.sx || s.y !== r.sy || s.z !== r.sz || s.ry !== r.sry) this.sample(r, s, now, now);
  };
  private sample(r: Remote, s: any, t: number, now: number) {
    r.sx = s.x; r.sy = s.y; r.sz = s.z; r.sry = s.ry; r.arr = now;
    r.buf.push(t, s.x, s.y, s.z, s.ry ?? 0);
  }

  /** The server refused a move and says where we are. B1: blend that in over CORR_MS (snap if it's far); ?oldnet: snap. */
  private correct(p: { x: number; y: number; z: number }) {
    if (this.holdAt) return;
    const P = this.me.pos;
    if (OLDNET) { P.set(p.x, p.y, p.z); return; }
    this.corr.set(p.x - P.x, p.y - P.y, p.z - P.z);
    if (this.corr.lengthSq() > SNAP_CORR2) { P.set(p.x, p.y, p.z); this.corrLeft = 0; this.corr.set(0, 0, 0); return; }
    this.corrLeft = CORR_MS;
  }
  private blendCorrection(dt: number) {
    if (this.holdAt) { this.corrLeft = 0; return; }
    const ms = dt * 1000, f = Math.min(1, ms / this.corrLeft), c = this.corr;
    this.me.pos.x += c.x * f; this.me.pos.y += c.y * f; this.me.pos.z += c.z * f;
    c.multiplyScalar(1 - f);
    this.corrLeft -= ms;
  }

  /** ?oldnet: the remote smoothing from before B1, unchanged. */
  private tickOld(dt: number, room: Room | null) {
    // Inbound: diff state map against remotes, then interpolate.
    const players = room ? (room.state as { players?: Map<string, any> }).players : undefined;
    if (!players && !this.fakes.size) return;
    // (allocation-free per frame: one reused Set and a bound visitor; deleting the current key while iterating a Map is safe)
    const seen = this.seen;
    seen.clear();
    this.selfId = room ? room.sessionId : "";
    players?.forEach(this.visit);
    this.fakes.forEach(this.visit);
    for (const id of this.remotes.keys()) if (!seen.has(id)) this.drop(id);
    const k = Math.min(1, dt * 12);
    for (const r of this.remotes.values()) {
      const root = r.avatar.root;
      if (root.position.distanceToSquared(r.target) > 400) root.position.copy(r.target);
      else root.position.lerp(r.target, k);
      let d = r.ry - root.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      root.rotation.y += d * k;
      r.avatar.tick(dt, 0);
    }
    this.countOnline(room);
  }
}

/** A random id this browser keeps, so the server's "players today" count (server/src/stats.ts) counts a returning
 *  open-world visitor once. Random, not derived from anything about the person; the server only stores its hash. */
function visitorId(): string | undefined {
  try {
    let v = localStorage.getItem("gt.vid");
    if (!v || !/^[A-Za-z0-9_-]{8,64}$/.test(v)) { v = crypto.randomUUID().replace(/-/g, ""); localStorage.setItem("gt.vid", v); }
    return v;
  } catch { return undefined; }
}

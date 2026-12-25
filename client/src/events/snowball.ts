import * as THREE from "three";
import type { World } from "../world/world";
import type { Player } from "../player";
import { keymap } from "../input/keymap";
import type { Net } from "../net";
import { SNOW, SNOW_ZONES, snowZoneAt, type SnowMsg, type SnowZone } from "../../../shared/snowball";
import { Avatar } from "../avatar";
import { DEFAULT_LOOK } from "../../../shared/config";
import { cast } from "../story/cast";
import { keepClearOfMinimap, placeClear } from "../ui/clear";
import { sparAim, palSway } from "./snowAim";

/**
 * Snowball fight on the Arts Quad (docs/SPECS.md §11). Active only when the world has snow (look.snow > 0.2,
 * or ?force=1 / ?wx=snow) and you're inside the zone. Hold Z (keymap "throw"; or the Throw button) to charge, release to throw.
 *
 * Between players the client has no hit authority: it sends `throw {dir, power}` and renders whatever the server
 * broadcasts — every arc is drawn from the server's spawn message, and balls vanish where the server says they hit or missed.
 *
 * STORY sparring: a story step waiting on a snowball fight (host.spar.wanted()) can't depend on another real player
 * being on the quad, so two story friends (Dev and Omar) show up and fight back. They are local: their throws and your
 * hits on them are simulated here (no Bux — the server pays only for knocking out real players), and three hits on
 * them completes the step (host.spar.done()). Works offline too (your throws then fly locally).
 */
export interface SnowballHost {
  scene: THREE.Scene;
  world: World;
  player: Player;
  net: Net;
  toast(text: string, ms?: number): void;
  prompt(text: string | null, act?: () => void): void;
  pay(bux: number, reason: string): void;
  /** STORY: a step is waiting on a snowball fight (sparring partners come), and it's done (three hits on them). */
  spar?: { wanted(): boolean; done(): void };
}

/** kind: "net" = drawn from the server (by = session id), "mine" = my local throw (offline sparring), "npc" = a sparring partner's. */
/** ox/oz: where the thrower stood (a ball released 0.7 m out can start inside a wall the thrower is hugging). */
interface Ball { id: number; mesh: THREE.Mesh; vel: THREE.Vector3; age: number; by: string; kind: "net" | "mine" | "npc"; floor: number; ox: number; oz: number }
interface Pal { id: string; name: string; av: Avatar; x: number; z: number; hx: number; hz: number; lx: number; lz: number; phase: number; hits: number; landed: number; next: number; outT: number }
/** Sparring partners (story cast ids) and when they throw (s between throws). */
const PALS = ["dev", "omar"] as const, PAL_GAP: [number, number] = [2.4, 3.8], SPAR_HITS = 3;
interface Puff { g: THREE.Group; mat: THREE.MeshBasicMaterial; age: number; dirs: THREE.Vector3[] }
type BoardRow = Extract<SnowMsg, { k: "board" }>["rows"][number];

const AV_A = new THREE.Vector3(), AV_B = new THREE.Vector3();
const POOL = 24, PUFFS = 10, PUFF_BITS = 7, PUFF_LIFE = 0.55;
const CSS = `
.gt-snow { position: fixed; right: max(18px, env(safe-area-inset-right)); top: calc(168px + env(safe-area-inset-top)); width: 236px; z-index: 4; pointer-events: none;
  background: #f3efe7; color: var(--ink, #1e1f1b); border-top: 3px solid var(--red, #b31b1b); border-radius: 4px; padding: 11px 14px 10px;
  box-shadow: 0 14px 40px rgba(0,0,0,.28); font-family: var(--sans); font-size: calc(13px * var(--ts, 1)); line-height: 1.3; transition: opacity .2s ease, transform .2s ease; }
.gt-snow[hidden] { display: block; opacity: 0; transform: translateY(-4px); visibility: hidden; }
.gt-snow-k { margin: 0; font-size: calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)); font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: #7b7568; }
.gt-snow h3 { margin: 2px 0 7px; font-family: var(--serif); font-weight: 400; font-size: calc(24px * var(--ts, 1)); line-height: 1.05; letter-spacing: -.01em; }
.gt-snow ol { list-style: none; margin: 0; padding: 0; font-variant-numeric: tabular-nums; }
.gt-snow li { display: grid; grid-template-columns: 1fr auto auto; gap: 10px; padding: 3px 0; border-top: 1px solid #e2dccf; }
.gt-snow li.me { font-weight: 600; } .gt-snow li.out span:first-child { text-decoration: line-through; color: #8a8475; }
.gt-snow li span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt-snow li span + span { color: #5d594f; min-width: 3ch; text-align: right; }
.gt-snow li.hd { border-top: 0; font-size: calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)); letter-spacing: .1em; text-transform: uppercase; color: #8a8475; padding-bottom: 1px; }
.gt-snow-me { margin: 8px 0 0; font-size: calc(12.5px * var(--ts, 1)); color: #35362f; }
.gt-snow-me b { color: var(--red, #b31b1b); font-weight: 600; }
.gt-snow-me kbd { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 3px; background: var(--ink, #1e1f1b); color: #f3efe7; font: 600 calc(11px * var(--ts, 1)) var(--sans); }
.gt-snow-bar { height: 4px; margin-top: 6px; background: #e2dccf; border-radius: 2px; overflow: hidden; }
.gt-snow-bar i { display: block; height: 100%; width: 0; background: var(--ink, #1e1f1b); }
.gt-snow-btn { position: fixed; right: calc(max(22px, var(--sar, 0px)) + 88px); bottom: calc(max(12px, var(--sab, 0px)) + 142px); z-index: 4; width: 66px; height: 66px; border-radius: 50%;
  background: rgba(30,31,27,.92); color: #fff; border: 1px solid rgba(255,255,255,.4); font: 600 calc(14px * var(--ts, 1)) var(--sans); letter-spacing: .02em; touch-action: none; user-select: none;
  -webkit-user-select: none; box-shadow: 0 6px 22px rgba(0,0,0,.3); }
.gt-snow-btn[hidden] { display: none; } .gt-snow-btn.is-charging { background: #f3efe7; color: #1e1f1b; }
@media (max-height: 500px) { .gt-snow { width: 210px; padding: 8px 11px 8px; } .gt-snow h3 { display: none; } .gt-snow-k { margin-bottom: 4px; }
}
/* portrait: over the run button, left of the scooter button (it sat on the scooter button). Landscape phones: over
   jump in the control column left of the minimap (styles.css --tl-r; scripts/qa/touch_layout.cjs) */
@media (max-height: 500px) and (pointer: coarse) { .gt-snow-btn { right: calc(var(--tl-r) + 4px); bottom: calc(var(--tl-b) + 78px); width: 60px; height: 60px; } }
.gt-snow.is-tight { padding: 8px 11px 8px; } .gt-snow.is-tight h3 { display: none; } /* ui/clear.ts: no room at full size */
/* compact (landscape phones): the kicker drops the zone name (you are standing in it) and never truncates — it wraps if it must */
.gt-snow.is-tight .gt-snow-k { margin-bottom: 4px; letter-spacing: .05em; } .gt-snow.is-tight .gt-snow-z { display: none; }
.gt-snow.is-tight li { padding: 2px 0; } .gt-snow.is-tight .gt-snow-me { margin-top: 5px; } /* landscape phones: fits beside your avatar */
@media (max-width: 560px) { .gt-snow { top: calc(132px + env(safe-area-inset-top)); width: 196px; font-size: calc(12px * var(--ts, 1)); } .gt-snow h3 { font-size: calc(20px * var(--ts, 1)); } }
`;

export class SnowballFight {
  private geo = new THREE.SphereGeometry(0.11, 10, 8);
  private mat = new THREE.MeshStandardMaterial({ color: "#fbfdff", roughness: 0.85 });
  private puffGeo = new THREE.IcosahedronGeometry(0.09, 0);
  private free: THREE.Mesh[] = [];
  private balls = new Map<number, Ball>();
  private puffs: Puff[] = [];
  private puffNext = 0;
  private board: BoardRow[] = [];
  private outUntil = new Map<string, number>();
  private myHits = 0;
  private zone: SnowZone | null = null;
  private active = false;
  private charge: number | null = null; // seconds held
  private chargeT0 = 0;
  private lastThrow = 0;
  private lastSeen = 0;
  private card: HTMLElement;
  private btn: HTMLButtonElement;
  private touch = matchMedia("(pointer: coarse)").matches;
  private forced: boolean;
  private noNetToast = false;
  private promptShown = false;
  private tmp = new THREE.Vector3();
  private unsub: () => void;
  // STORY sparring (see the class comment)
  private pals: Pal[] = [];
  private sparOn = false;
  private sparLanded = 0;
  private sparDone = false;
  /** The won fight's step is over (the story stopped wanting a fight since): the next step that wants one gets a fresh
   * fight once the partners have left — even if nothing ran in between (a story card up, the next step at once). */
  private sparSpent = false;
  private sparLeaveT = 0;
  private npcHits = 0;
  private localId = -1;
  private thrown = { mine: 0, npc: 0, net: 0 }; // QA counters
  private lastAim: "pal" | "player" | null = null; // QA: what the aim assist turned the last throw toward

  constructor(private h: SnowballHost) {
    const q = new URLSearchParams(location.search);
    this.forced = q.get("force") === "1" || q.get("wx") === "snow";
    for (let i = 0; i < POOL; i++) this.free.push(this.makeBall());
    for (let i = 0; i < PUFFS; i++) this.puffs.push(this.makePuff());

    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    this.card = document.createElement("div");
    this.card.className = "gt-snow";
    this.card.hidden = true;
    this.card.setAttribute("aria-live", "polite");
    document.body.appendChild(this.card);
    keepClearOfMinimap(this.card, () => this.avatarBox()); // the scoreboard never sits over the minimap, nor (phones) over you (ui/clear.ts)
    this.btn = document.createElement("button");
    this.btn.className = "gt-snow-btn";
    this.btn.type = "button";
    this.btn.textContent = "Throw";
    this.btn.hidden = true;
    this.btn.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); this.startCharge(); this.btn.setPointerCapture?.(e.pointerId); });
    const release = (e: PointerEvent) => { e.preventDefault(); e.stopPropagation(); this.release(); };
    this.btn.addEventListener("pointerup", release);
    this.btn.addEventListener("pointercancel", () => { this.charge = null; this.btn.classList.remove("is-charging"); });
    document.body.appendChild(this.btn);

    addEventListener("keydown", (e) => {
      if (!keymap.matches("throw", e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return; // keymap.ts (default Z: its own key)
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (this.startCharge()) e.preventDefault();
    });
    addEventListener("keyup", (e) => { if (keymap.usesCode("throw", e.code)) this.release(); });
    addEventListener("blur", () => { this.charge = null; });

    this.unsub = h.net.onSnow((m) => this.onMsg(m));
    // Hide the HUD bits when update() stops being called (inside a building / activity).
    setInterval(() => { if (performance.now() - this.lastSeen > 1500 && (this.active || !this.card.hidden)) this.setActive(false); }, 250);
  }

  // ───────────────────────── input ─────────────────────────
  private canThrow() {
    const online = !!this.h.net.room;
    return this.active && (online || this.sparOn) && !this.h.player.frozen && !document.body.classList.contains("gt-shooting") && !(online && this.isOut(this.h.net.sessionId));
  }
  private startCharge(): boolean {
    if (!this.canThrow() || this.charge !== null) return false;
    this.charge = 0; this.chargeT0 = performance.now();
    this.btn.classList.add("is-charging");
    return true;
  }
  private release() {
    if (this.charge === null) return;
    const held = (performance.now() - this.chargeT0) / 1000; // a held key is real time, whatever the frame rate
    this.charge = null;
    this.btn.classList.remove("is-charging");
    if (!this.canThrow()) return;
    const now = performance.now();
    if (now - this.lastThrow < SNOW.throwGapMs) return; // server enforces this too
    this.lastThrow = now;
    const { dir, power } = this.aim(0.45 + 0.55 * Math.min(1, held / 0.7));
    if (this.h.net.room) { this.h.net.throwSnowball(dir, power); return; }
    // offline sparring: the same arc the server would spawn, flown here
    const P = this.h.player.pos, hl = Math.hypot(dir.x, dir.z) || 1, sp = SNOW.speed * Math.max(SNOW.minPower, power);
    this.spawn(this.localId--, "mine", "me", P.x + (dir.x / hl) * 0.7, P.y + SNOW.release, P.z + (dir.z / hl) * 0.7, dir.x * sp, dir.y * sp, dir.z * sp, P.y, P.x, P.z);
  }

  private spawn(id: number, kind: Ball["kind"], by: string, x: number, y: number, z: number, vx: number, vy: number, vz: number, floor: number, ox = x, oz = z) {
    this.thrown[kind]++;
    const mesh = this.free.pop() ?? this.makeBall();
    mesh.position.set(x, y, z);
    mesh.visible = true;
    this.h.scene.add(mesh);
    this.balls.set(id, { id, mesh, vel: new THREE.Vector3(vx, vy, vz), age: 0, by, kind, floor, ox, oz });
  }

  /** Camera forward (player yaw), with a small aim assist toward a player inside a narrow cone (with line of sight), lofted by power. */
  private aim(power: number) {
    const input = (this.h.player as unknown as { input?: { yaw?: number } }).input;
    const yaw = typeof input?.yaw === "number" ? input.yaw : this.h.player.ry;
    let fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const P = this.h.player.pos;
    let best = Math.cos(0.17), pick: THREE.Vector3 | null = null, palPick = false;
    for (const [id, r] of this.h.net.remotes) {
      if (this.isOut(id)) continue;
      const p = r.avatar.root.position, dx = p.x - P.x, dz = p.z - P.z, d = Math.hypot(dx, dz);
      if (d < 1 || d > 22) continue;
      const c = (dx * fx + dz * fz) / d;
      if (c > best && this.clearShot(P, p)) { best = c; pick = p; }
    }
    let palT: Pal | null = null;
    for (const pal of this.pals) {
      if (pal.outT > 0) continue;
      const dx = pal.x - P.x, dz = pal.z - P.z, d = Math.hypot(dx, dz);
      if (d < 1 || d > 22) continue;
      const c = (dx * fx + dz * fz) / d;
      if (c > best && this.clearShot(P, pal.av.root.position)) { best = c; pick = pal.av.root.position; palPick = true; palT = pal; }
    }
    this.lastAim = pick ? (palPick ? "pal" : "player") : null;
    if (pick) { const dx = pick.x - P.x, dz = pick.z - P.z, d = Math.hypot(dx, dz); fx = dx / d; fz = dz / d; }
    if (pick && palPick && palT) {
      // STORY sparring: the assist also picks the loft (and, when the held power can't carry that far, just enough
      // power) and leads the partner's sway — events/snowAim.ts. Between real players the loft and power stay yours.
      const a = sparAim(P, { y: pick.y, hx: palT.hx, hz: palT.hz, lx: palT.lx, lz: palT.lz, phase: palT.phase }, power, SNOW);
      return { dir: { x: a.x, y: a.y, z: a.z }, power: a.power };
    }
    const up = 0.12 + 0.2 * power;
    const n = Math.hypot(fx, up, fz);
    return { dir: { x: fx / n, y: up / n, z: fz / n }, power };
  }

  /**
   * Your avatar's box on screen (feet a little below the ground to a jump above the head, ~0.3 m each side), through the
   * game camera; null in first person or off screen. ui/clear.ts keeps the scoreboard off it on phones.
   */
  private avatarBox(): DOMRect | null {
    const pl = this.h.player, cam = (pl as unknown as { camera?: THREE.Camera }).camera;
    if (!cam || pl.avatar.firstPerson) return null;
    const P = pl.pos, W = innerWidth, H = innerHeight;
    const a = AV_A.set(P.x, P.y - 0.15, P.z).project(cam), b = AV_B.set(P.x, P.y + 2.3, P.z).project(cam);
    if (Math.abs(a.z) > 1 || Math.abs(b.z) > 1) return null;
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), top = (1 - b.y) / 2 * H, bot = (1 - a.y) / 2 * H;
    if (bot < 0 || top > H) return null;
    const hw = Math.max(24, (bot - top) * 0.13);
    return new DOMRect((x0 + 1) / 2 * W - hw, top, (x1 - x0) / 2 * W + 2 * hw, bot - top);
  }
  /** Line of sight (aim assist, the partners' throws): no building between thrower and target (the camera's wall clip, world.ts clipCamera). */
  private clearShot(a: THREE.Vector3, b: THREE.Vector3) {
    const B = this.h.world.buildings;
    if (!B) return true;
    return B.segmentHit(a.x, a.z, b.x, b.z, Math.min(a.y, b.y) + 1.2) >= 1; // ~chest height: a low wall or rail doesn't block
  }

  private isOut(id: string) { return (this.outUntil.get(id) ?? 0) > Date.now(); }
  private nameOf(id: string) { return id === this.h.net.sessionId ? "You" : this.h.net.remotes.get(id)?.name ?? this.board.find((r) => r.id === id)?.name ?? "Someone"; }

  // ───────────────────────── server events ─────────────────────────
  private onMsg(m: SnowMsg) {
    const me = this.h.net.sessionId;
    switch (m.k) {
      case "throw": this.spawn(m.id, "net", m.by, m.x, m.y, m.z, m.vx, m.vy, m.vz, m.y - SNOW.release); break;
      case "hit": {
        this.drop(m.id);
        this.puff(m.x, m.y, m.z);
        if (m.target === me) { this.myHits = m.hits; if (m.hits < SNOW.hitsToOut) this.h.toast(`❄ Hit by ${this.nameOf(m.by)} · ${m.hits} of ${SNOW.hitsToOut}`, 1800); }
        else if (m.by === me) this.h.toast(`❄ Direct hit on ${this.nameOf(m.target)}`, 1400);
        break;
      }
      case "miss": {
        // sparring: my balls fly on here until they hit a partner or the ground (the server only knows real players)
        const b = this.balls.get(m.id);
        if (b && this.pals.length && b.by === me) break;
        this.drop(m.id); this.puff(m.x, m.y + 0.05, m.z); break;
      }
      case "out":
        this.outUntil.set(m.target, m.until);
        if (m.target === me) { this.myHits = 0; this.h.toast(`You're out! Back in the fight in ${Math.round((m.until - Date.now()) / 1000)} s.`, 3500); }
        else if (m.by === me) this.h.toast(`You knocked out ${this.nameOf(m.target)}!`, 3000);
        this.render();
        break;
      case "in":
        this.outUntil.delete(m.target);
        if (m.target === me) this.h.toast(`You're back in. Hold ${keymap.short("throw")} to throw.`, 2500);
        this.render();
        break;
      case "board": if (m.zone === this.zone || !this.zone) { this.board = m.rows; this.render(); } break;
      case "pay": this.h.pay(m.bux, "snowball_ko"); this.h.toast(`Knockout bonus · +${m.bux} Bux`, 3000); break;
      case "reject":
        if (m.reason === "out") this.h.toast("You're out — wait for the timer.", 1500);
        else if (m.reason === "zone") this.h.toast("Snowball fights are on the Arts Quad.", 1800);
        break;
    }
  }

  // ───────────────────────── per frame ─────────────────────────
  /** Snow on the ground (or forced): the fight runs on the quads. The Story guide asks this too. */
  get snowy() { return this.forced || (this.h.world.look?.snow ?? 0) > 0.2; }

  update(dt: number) {
    this.lastSeen = performance.now();
    const P = this.h.player.pos;
    const snowy = this.snowy;
    // STORY: no snow on the ground (story weather is by date — a fall or late-spring step could wait for months):
    // Dev and Omar haul Lynah's Zamboni shavings onto the quad, so the step's sparring fight runs anyway (staged)
    const staged = !snowy && (this.sparOn || this.sparLeaveT > 0 || (!this.sparDone && !!this.h.spar?.wanted()));
    const zone = snowy || staged ? snowZoneAt(P.x, P.z) : null;
    const online = !!this.h.net.room;
    // STORY: a step waits on a snowball fight → sparring partners (until it's done and they've walked off)
    // a won fight only counts for the step it was for: once the story stops waiting (step done) the next step that wants one (Y3) gets a fresh fight
    if (this.sparDone && !this.h.spar?.wanted()) this.sparSpent = true;
    if (this.sparDone && this.sparLeaveT <= 0 && !this.sparOn && this.sparSpent) { this.sparDone = false; this.sparSpent = false; }
    const spar = !!zone && (this.sparLeaveT > 0 || (!this.sparDone && !!this.h.spar?.wanted()));
    if (spar !== this.sparOn) { this.sparOn = spar; if (spar) this.startSpar(); else this.endSpar(); }
    if (zone !== this.zone) {
      this.zone = zone;
      if (zone) {
        const how = this.touch ? "hold Throw" : `hold ${keymap.short("throw")} to throw`;
        // story sparring: no toast — the scoreboard card already names Dev and Omar and says "Hold Throw · 3 more hits to win"
        if (!spar && !online) { if (!this.noNetToast) { this.noNetToast = true; this.h.toast("Snowball fights need multiplayer — the server is offline.", 3500); } }
        else if (!spar) this.h.toast(`❄ Snowball fight on the ${SNOW_ZONES[zone].name}: ${how}. Three hits and you're out for 10 s.`, 4000);
        if (online) this.h.net.send("snow_board", {});
      }
    }
    this.setActive(!!zone && ((online && snowy) || spar));
    if (this.charge !== null) this.charge = (performance.now() - this.chargeT0) / 1000;
    // (no prompt hint: the card says which key throws — E stays "interact" only, never a throw)
    if (this.promptShown) { this.h.prompt(null); this.promptShown = false; }

    if (this.sparOn) this.updatePals(dt);
    // Arcs: server ones are drawn (the server decides hits between players); my throws are also tested against the
    // sparring partners, and the partners' throws against me (local, story only).
    const me = this.h.net.sessionId;
    for (const b of [...this.balls.values()]) {
      const mineSpar = this.pals.length > 0 && (b.kind === "mine" || b.by === me);
      const n = Math.max(1, Math.min(24, Math.ceil((b.vel.length() * dt) / 0.2))), h = dt / n; // ≤ 0.2 m a step: no tunnelling at low frame rates
      for (let i = 0; i < n && this.balls.has(b.id); i++) {
        const p = b.mesh.position, px = b.age === 0 ? b.ox : p.x, pz = b.age === 0 ? b.oz : p.z; // first step: from the thrower
        b.age += h;
        b.vel.y -= SNOW.gravity * h;
        p.addScaledVector(b.vel, h);
        // the balls flown here (mine, the partners') stop at a wall: no throwing through Goldwin Smith (between real
        // players the server's arc is drawn as sent)
        if ((b.kind !== "net" || mineSpar) && this.wallHit(px, pz, p)) { this.drop(b.id); this.puff(p.x, p.y, p.z); break; }
        if (b.kind === "npc") {
          if (this.bodyHit(p, P)) { this.drop(b.id); this.puff(p.x, p.y, p.z); this.onNpcHit(b.by); break; }
        } else if (mineSpar) {
          const pal = this.pals.find((q) => q.outT <= 0 && this.bodyHit(p, q.av.root.position));
          if (pal) { this.drop(b.id); this.puff(p.x, p.y, p.z); this.onPalHit(pal); break; }
        }
        if ((b.kind !== "net" || mineSpar) && b.age < SNOW.groundGrace + 1 && p.y < b.floor - (mineSpar ? 0.6 : 0)) { this.drop(b.id); this.puff(p.x, b.floor + 0.05, p.z); break; }
      }
      if (this.balls.has(b.id) && b.age > SNOW.maxLife + 0.5) this.drop(b.id);
    }
    for (const p of this.puffs) {
      if (p.age >= PUFF_LIFE) continue;
      p.age += dt;
      const k = Math.min(1, p.age / PUFF_LIFE);
      p.g.children.forEach((c, i) => { c.position.copy(p.dirs[i]).multiplyScalar(0.15 + 0.55 * Math.sqrt(k)); c.scale.setScalar(1 + 1.6 * k); });
      p.mat.opacity = 0.9 * (1 - k);
      if (k >= 1) { p.g.visible = false; this.h.scene.remove(p.g); }
    }
    if (this.active) this.renderMe();
  }

  /** The step from (ax, az) to p (at the ball's height) runs into a building: the ball is left where it hit. */
  private wallHit(ax: number, az: number, p: THREE.Vector3) {
    const B = this.h.world.buildings;
    if (!B) return false;
    const t = B.segmentHit(ax, az, p.x, p.z, p.y);
    if (t >= 1) return false;
    p.x = ax + (p.x - ax) * t; p.z = az + (p.z - az) * t;
    return true;
  }
  /** Same capsule as the server (shared/snowball.ts): feet-relative height band, horizontal radius. */
  private bodyHit(b: THREE.Vector3, feet: THREE.Vector3) {
    const ry = b.y - feet.y;
    return ry >= SNOW.bodyLow && ry <= SNOW.bodyHigh && (b.x - feet.x) ** 2 + (b.z - feet.z) ** 2 <= SNOW.hitRadius ** 2;
  }

  // ───────────────────────── STORY sparring partners ─────────────────────────
  private startSpar() {
    this.endSpar();
    PALS.forEach((id, i) => {
      const c = cast(id);
      const av = new Avatar({ ...DEFAULT_LOOK, ...(c.look ?? {}) }, c.name);
      av.root.name = "snow-pal:" + id;
      this.h.scene.add(av.root);
      this.pals.push({ id, name: c.name, av, x: 0, z: 0, hx: 0, hz: 0, lx: 1, lz: 0, phase: i * 2.1, hits: 0, landed: 0, next: 0.8 + i * 1.2, outT: 0 });
    });
    this.homePals();
    this.sparLanded = 0; this.npcHits = 0;
    this.render();
  }
  /** Stand the partners ~9 m ahead of the camera, side by side, inside the quad (again when you wander far off). */
  private homePals() {
    const P = this.h.player.pos, Z = SNOW_ZONES.arts_quad;
    const input = (this.h.player as unknown as { input?: { yaw?: number } }).input;
    const yaw = typeof input?.yaw === "number" ? input.yaw : this.h.player.ry;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), lx = -fz, lz = fx;
    this.pals.forEach((p, i) => {
      const side = i ? 1 : -1;
      p.hx = p.x = Math.min(Z.x1 - 4, Math.max(Z.x0 + 4, P.x + fx * 9 + lx * 3.5 * side));
      p.hz = p.z = Math.min(Z.z1 - 4, Math.max(Z.z0 + 4, P.z + fz * 9 + lz * 3.5 * side));
      p.lx = lx; p.lz = lz;
      p.av.root.position.set(p.x, this.h.world.floorAt(p.x, p.z, P.y + 2), p.z);
    });
  }
  private endSpar() {
    for (const p of this.pals) { this.h.scene.remove(p.av.root); p.av.dispose(); }
    this.pals = [];
    for (const b of [...this.balls.values()]) if (b.kind !== "net") this.drop(b.id);
    this.sparLeaveT = 0;
  }
  private updatePals(dt: number) {
    const P = this.h.player.pos;
    if (this.sparLeaveT > 0 && (this.sparLeaveT -= dt) <= 0) { this.sparLeaveT = 0; this.sparOn = false; this.endSpar(); this.render(); return; }
    if (this.pals.length && !this.sparDone && Math.hypot(this.pals[0].hx - P.x, this.pals[0].hz - P.z) > 22) this.homePals(); // you ran off: they come along
    for (const p of this.pals) {
      p.phase += dt;
      const ox = p.x, oz = p.z, k = palSway(p.phase); // shuffle side to side (snowAim.ts leads this)
      p.x = p.hx + p.lx * k; p.z = p.hz + p.lz * k;
      const r = p.av.root;
      r.position.set(p.x, this.h.world.floorAt(p.x, p.z, r.position.y + 1), p.z);
      const want = Math.atan2(-(P.x - p.x), -(P.z - p.z)), da = want - r.rotation.y;
      r.rotation.y += Math.atan2(Math.sin(da), Math.cos(da)) * Math.min(1, dt * 6);
      p.av.anim = 0; p.av.tick(dt, Math.hypot(p.x - ox, p.z - oz) / Math.max(dt, 1e-3));
      if (p.outT > 0) { p.outT -= dt; continue; }
      if (this.sparDone || this.h.player.frozen || (p.next -= dt) > 0) continue;
      p.next = PAL_GAP[0] + Math.random() * (PAL_GAP[1] - PAL_GAP[0]);
      // a lob at you, a little off (about half of them land)
      const y0 = r.position.y + SNOW.release, tx = P.x + (Math.random() - 0.5) * 1.2, tz = P.z + (Math.random() - 0.5) * 1.2, ty = P.y + 0.8;
      const ax = tx - p.x, az = tz - p.z, a = Math.hypot(ax, az);
      if (a < 2 || a > 24 || !this.clearShot(r.position, P)) continue; // no lobbing through a building at you
      const sx = p.x + (ax / a) * 0.7, sz = p.z + (az / a) * 0.7, dx = tx - sx, dz = tz - sz, d = Math.hypot(dx, dz); // released 0.7 m out, like yours
      const T = Math.max(0.4, d / 10), vy = (ty - y0 + 0.5 * SNOW.gravity * T * T) / T;
      this.spawn(this.localId--, "npc", p.id, sx, y0, sz, dx / T, vy, dz / T, Math.min(r.position.y, P.y) - 0.3, p.x, p.z);
    }
  }
  private onPalHit(p: Pal) {
    p.hits++; this.sparLanded++;
    if (p.hits >= SNOW.hitsToOut) { p.hits = 0; p.outT = 6; }
    if (this.sparLanded >= SPAR_HITS && !this.sparDone) {
      this.sparDone = true; this.sparLeaveT = 3.5;
      this.h.toast(`${p.name}: "Okay, okay — truce! Good arm."`, 3500);
      this.h.spar?.done();
      this.sparSpent = !this.h.spar?.wanted(); // the story advances at once (story/engine.ts onEvent)
    }
    this.render();
  }
  private onNpcHit(by: string) {
    this.npcHits = (this.npcHits + 1) % SNOW.hitsToOut; // a friendly fight: no time-out, the count just starts over
    this.myHits = this.npcHits;
    const p = this.pals.find((q) => q.id === by); if (p) p.landed++;
    this.render();
  }

  private setActive(on: boolean) {
    if (!on && this.sparOn) { this.sparOn = false; this.endSpar(); }
    if (on === this.active && this.card.hidden === !on) return;
    this.active = on;
    this.card.hidden = !on;
    this.btn.hidden = !on || !this.touch;
    if (!on) { this.charge = null; if (this.promptShown) { this.h.prompt(null); this.promptShown = false; } }
    else this.render();
  }

  // ───────────────────────── DOM ─────────────────────────
  private meEl: HTMLElement | null = null;
  private barEl: HTMLElement | null = null;
  private render() {
    if (!this.active) return;
    const me = this.h.net.sessionId, z = this.zone ? SNOW_ZONES[this.zone].name : "Arts Quad";
    const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    let board = this.board.map((r) => ({ ...r, cls: `${r.id === me ? "me" : ""}${this.isOut(r.id) ? " out" : ""}`, nm: r.id === me ? "You" : r.name }));
    if (this.pals.length) { // STORY sparring: you and the partners first
      const mine = board.find((r) => r.id === me);
      board = [{ id: me, name: "You", hits: (mine?.hits ?? 0) + this.sparLanded, kos: mine?.kos ?? 0, taken: 0, cls: "me", nm: "You" },
        ...this.pals.map((p) => ({ id: p.id, name: p.name, hits: p.landed, kos: 0, taken: 0, cls: p.outT > 0 ? "out" : "", nm: p.name })),
        ...board.filter((r) => r.id !== me)];
    }
    const rows = board.length
      ? board.map((r) => `<li class="${r.cls}"><span>${esc(r.nm)}</span><span>${r.hits}</span><span>${r.kos}</span></li>`).join("")
      : `<li><span>No throws yet.</span><span></span><span></span></li>`;
    this.card.innerHTML = `<p class="gt-snow-k"><span class="gt-snow-z">${esc(z)} · </span>Snowball fight</p><h3>Scoreboard</h3>
      <ol><li class="hd"><span>Player</span><span>Hits</span><span>KOs</span></li>${rows}</ol>
      <p class="gt-snow-me"></p><div class="gt-snow-bar"><i></i></div>`;
    this.lastMe = ""; // a fresh (empty) line: write it again
    this.meEl = this.card.querySelector(".gt-snow-me");
    this.barEl = this.card.querySelector(".gt-snow-bar i");
    this.renderMe();
    placeClear(this.card); // its height may have changed (rows)
  }
  private lastMe = "";
  private renderMe() {
    if (!this.meEl || !this.barEl) return;
    const until = this.outUntil.get(this.h.net.sessionId) ?? 0, left = until - Date.now();
    const how = this.touch ? "Hold Throw" : `Hold <kbd>${keymap.short("throw")}</kbd> to throw`;
    const text = left > 0 ? `<b>Out</b> · back in ${Math.ceil(left / 1000)} s`
      : this.pals.length && !this.sparDone ? `${this.charge !== null ? "Charging…" : how} · <b>${Math.max(0, SPAR_HITS - this.sparLanded)}</b> more hit${SPAR_HITS - this.sparLanded === 1 ? "" : "s"} to win`
      : this.charge !== null ? `Hits taken ${this.myHits} of ${SNOW.hitsToOut} · charging` : `Hits taken ${this.myHits} of ${SNOW.hitsToOut} · ${how}`;
    if (text !== this.lastMe) { this.lastMe = text; this.meEl.innerHTML = text; }
    const pct = left > 0 ? left / SNOW.outMs : this.charge !== null ? Math.min(1, this.charge / 0.7) : 0;
    this.barEl.style.width = `${(pct * 100).toFixed(1)}%`;
  }

  // ───────────────────────── pools ─────────────────────────
  private makeBall() {
    const m = new THREE.Mesh(this.geo, this.mat);
    m.castShadow = true;
    m.visible = false;
    return m;
  }
  private drop(id: number) {
    const b = this.balls.get(id);
    if (!b) return;
    this.balls.delete(id);
    b.mesh.visible = false;
    this.h.scene.remove(b.mesh);
    this.free.push(b.mesh);
  }
  private makePuff(): Puff {
    const mat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false });
    const g = new THREE.Group(), dirs: THREE.Vector3[] = [];
    for (let i = 0; i < PUFF_BITS; i++) {
      const a = (i / PUFF_BITS) * Math.PI * 2;
      dirs.push(new THREE.Vector3(Math.cos(a), 0.35 + 0.5 * ((i * 37) % 7) / 7, Math.sin(a)).normalize());
      g.add(new THREE.Mesh(this.puffGeo, mat));
    }
    g.visible = false;
    return { g, mat, age: PUFF_LIFE, dirs };
  }
  private puff(x: number, y: number, z: number) {
    const p = this.puffs[this.puffNext++ % this.puffs.length];
    p.age = 0;
    p.g.position.copy(this.tmp.set(x, y, z));
    p.g.rotation.y = Math.random() * Math.PI;
    p.g.visible = true;
    this.h.scene.add(p.g);
  }

  /** QA (scripts/qa/snowball_story.cjs): what the fight looks like right now. */
  qa() {
    return { active: this.active, zone: this.zone, spar: this.sparOn, done: this.sparDone, landed: this.sparLanded, npcHits: this.npcHits, balls: this.balls.size,
      pals: this.pals.map((p) => ({ id: p.id, x: p.x, z: p.z, y: p.av.root.position.y, out: p.outT > 0, next: p.next })), ballsAt: [...this.balls.values()].map((b) => ({ k: b.kind, age: +b.age.toFixed(2), x: +b.mesh.position.x.toFixed(1), y: +b.mesh.position.y.toFixed(2), z: +b.mesh.position.z.toFixed(1), f: +b.floor.toFixed(2) })), lastAim: this.lastAim, frozen: this.h.player.frozen, me: { x: this.h.player.pos.x, y: this.h.player.pos.y, z: this.h.player.pos.z }, thrown: this.thrown, card: this.card.hidden ? null : this.card.innerText };
  }

  dispose() {
    this.endSpar();
    this.unsub();
    for (const id of [...this.balls.keys()]) this.drop(id);
    for (const p of this.puffs) this.h.scene.remove(p.g);
    this.card.remove(); this.btn.remove();
    this.geo.dispose(); this.mat.dispose(); this.puffGeo.dispose();
    for (const p of this.puffs) p.mat.dispose();
  }
}

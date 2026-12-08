import * as THREE from "three";
import type { World } from "../world/world";
import type { Player } from "../player";
import { keymap } from "../input/keymap";
import type { Net } from "../net";
import { SNOW, SNOW_ZONES, snowZoneAt, type SnowMsg, type SnowZone } from "../../../shared/snowball";

/**
 * Snowball fight on the Arts Quad (docs/SPECS.md §11). Active only when the world has snow (look.snow > 0.2,
 * or ?force=1 / ?wx=snow) and you're inside the zone. Hold F (or the Throw button) to charge, release to throw.
 *
 * The client has no hit authority: it sends `throw {dir, power}` and renders whatever the server broadcasts —
 * every arc is drawn from the server's spawn message, and balls vanish where the server says they hit or missed.
 */
export interface SnowballHost {
  scene: THREE.Scene;
  world: World;
  player: Player;
  net: Net;
  toast(text: string, ms?: number): void;
  prompt(text: string | null, act?: () => void): void;
  pay(bux: number, reason: string): void;
}

interface Ball { id: number; mesh: THREE.Mesh; vel: THREE.Vector3; age: number }
interface Puff { g: THREE.Group; mat: THREE.MeshBasicMaterial; age: number; dirs: THREE.Vector3[] }
type BoardRow = Extract<SnowMsg, { k: "board" }>["rows"][number];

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
.gt-snow-bar { height: 4px; margin-top: 6px; background: #e2dccf; border-radius: 2px; overflow: hidden; }
.gt-snow-bar i { display: block; height: 100%; width: 0; background: var(--ink, #1e1f1b); }
.gt-snow-btn { position: fixed; right: max(18px, env(safe-area-inset-right)); bottom: calc(176px + env(safe-area-inset-bottom)); z-index: 4; width: 76px; height: 76px; border-radius: 50%;
  background: rgba(30,31,27,.92); color: #fff; border: 1px solid rgba(255,255,255,.4); font: 600 calc(14px * var(--ts, 1)) var(--sans); letter-spacing: .02em; touch-action: none; user-select: none;
  -webkit-user-select: none; box-shadow: 0 6px 22px rgba(0,0,0,.3); }
.gt-snow-btn[hidden] { display: none; } .gt-snow-btn.is-charging { background: #f3efe7; color: #1e1f1b; }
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
  private lastThrow = 0;
  private lastSeen = 0;
  private card: HTMLElement;
  private btn: HTMLButtonElement;
  private touch = matchMedia("(pointer: coarse)").matches;
  private forced: boolean;
  private noNetToast = false;
  private promptShown = false;
  private hintT = 0;
  private tmp = new THREE.Vector3();
  private unsub: () => void;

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
      if (!keymap.matches("throw", e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return; // keymap.ts (default F)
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
    return this.active && !!this.h.net.room && !this.h.player.frozen && !document.body.classList.contains("gt-shooting") && !this.isOut(this.h.net.sessionId);
  }
  private startCharge(): boolean {
    if (!this.canThrow() || this.charge !== null) return false;
    this.charge = 0;
    this.btn.classList.add("is-charging");
    return true;
  }
  private release() {
    if (this.charge === null) return;
    const held = this.charge;
    this.charge = null;
    this.btn.classList.remove("is-charging");
    if (!this.canThrow()) return;
    const now = performance.now();
    if (now - this.lastThrow < SNOW.throwGapMs) return; // server enforces this too
    this.lastThrow = now;
    const power = 0.45 + 0.55 * Math.min(1, held / 0.7);
    this.h.net.throwSnowball(this.aim(power), power);
  }

  /** Camera forward (player yaw), with a small aim assist toward a player inside a narrow cone (with line of sight), lofted by power. */
  private aim(power: number) {
    const input = (this.h.player as unknown as { input?: { yaw?: number } }).input;
    const yaw = typeof input?.yaw === "number" ? input.yaw : this.h.player.ry;
    let fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const P = this.h.player.pos;
    let best = Math.cos(0.17), pick: THREE.Vector3 | null = null;
    for (const [id, r] of this.h.net.remotes) {
      if (this.isOut(id)) continue;
      const p = r.avatar.root.position, dx = p.x - P.x, dz = p.z - P.z, d = Math.hypot(dx, dz);
      if (d < 1 || d > 22) continue;
      const c = (dx * fx + dz * fz) / d;
      if (c > best && this.clearShot(P, p)) { best = c; pick = p; }
    }
    if (pick) { const dx = pick.x - P.x, dz = pick.z - P.z, d = Math.hypot(dx, dz); fx = dx / d; fz = dz / d; }
    const up = 0.12 + 0.2 * power;
    const n = Math.hypot(fx, up, fz);
    return { x: fx / n, y: up / n, z: fz / n };
  }

  /** Line of sight for the aim assist: no building between thrower and target (the camera's wall clip, world.ts clipCamera). */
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
      case "throw": {
        const mesh = this.free.pop() ?? this.makeBall();
        mesh.position.set(m.x, m.y, m.z);
        mesh.visible = true;
        this.h.scene.add(mesh);
        this.balls.set(m.id, { id: m.id, mesh, vel: new THREE.Vector3(m.vx, m.vy, m.vz), age: 0 });
        break;
      }
      case "hit": {
        this.drop(m.id);
        this.puff(m.x, m.y, m.z);
        if (m.target === me) { this.myHits = m.hits; if (m.hits < SNOW.hitsToOut) this.h.toast(`❄ Hit by ${this.nameOf(m.by)} · ${m.hits} of ${SNOW.hitsToOut}`, 1800); }
        else if (m.by === me) this.h.toast(`❄ Direct hit on ${this.nameOf(m.target)}`, 1400);
        break;
      }
      case "miss": this.drop(m.id); this.puff(m.x, m.y + 0.05, m.z); break;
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
  update(dt: number) {
    this.lastSeen = performance.now();
    const P = this.h.player.pos;
    const snowy = this.forced || (this.h.world.look?.snow ?? 0) > 0.2;
    const zone = snowy ? snowZoneAt(P.x, P.z) : null;
    if (zone !== this.zone) {
      this.zone = zone;
      if (zone) {
        if (!this.h.net.room) { if (!this.noNetToast) { this.noNetToast = true; this.h.toast("Snowball fights need multiplayer — the server is offline.", 3500); } }
        else { this.h.toast(`❄ Snowball fight on the ${SNOW_ZONES[zone].name}. Three hits and you're out for 10 s.`, 4000); this.h.net.send("snow_board", {}); this.hintT = 5; }
      }
    }
    this.setActive(!!zone && !!this.h.net.room);
    if (this.charge !== null) this.charge += dt;

    // Short prompt hint after entering the zone (E / tapping it also throws at medium power). Kept brief so it
    // doesn't hide plaque prompts on the quad; extras.ts clears overrides each frame once we stop setting it.
    if (this.active && this.hintT > 0 && !this.isOut(this.h.net.sessionId)) {
      this.hintT -= dt;
      this.h.prompt(this.touch ? "Snowball fight · hold Throw" : `Hold ${keymap.short("throw")} to throw a snowball`, () => { this.charge = 0.35; this.release(); });
      this.promptShown = true;
    } else if (this.promptShown) { this.h.prompt(null); this.promptShown = false; }

    // Visual integration of server-spawned arcs (no collision here: the server decides).
    for (const b of this.balls.values()) {
      b.age += dt;
      b.vel.y -= SNOW.gravity * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      if (b.age > SNOW.maxLife + 0.5) this.drop(b.id);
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

  private setActive(on: boolean) {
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
    const rows = this.board.length
      ? this.board.map((r) => `<li class="${r.id === me ? "me" : ""}${this.isOut(r.id) ? " out" : ""}"><span>${esc(r.id === me ? "You" : r.name)}</span><span>${r.hits}</span><span>${r.kos}</span></li>`).join("")
      : `<li><span>No throws yet.</span><span></span><span></span></li>`;
    this.card.innerHTML = `<p class="gt-snow-k">${esc(z)} · Snowball fight</p><h3>Scoreboard</h3>
      <ol><li class="hd"><span>Player</span><span>Hits</span><span>KOs</span></li>${rows}</ol>
      <p class="gt-snow-me"></p><div class="gt-snow-bar"><i></i></div>`;
    this.meEl = this.card.querySelector(".gt-snow-me");
    this.barEl = this.card.querySelector(".gt-snow-bar i");
    this.renderMe();
  }
  private lastMe = "";
  private renderMe() {
    if (!this.meEl || !this.barEl) return;
    const until = this.outUntil.get(this.h.net.sessionId) ?? 0, left = until - Date.now();
    const text = left > 0 ? `<b>Out</b> · back in ${Math.ceil(left / 1000)} s`
      : `Hits taken ${this.myHits} of ${SNOW.hitsToOut}${this.charge !== null ? " · charging" : ""}`;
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

  dispose() {
    this.unsub();
    for (const id of [...this.balls.keys()]) this.drop(id);
    for (const p of this.puffs) this.h.scene.remove(p.g);
    this.card.remove(); this.btn.remove();
    this.geo.dispose(); this.mat.dispose(); this.puffGeo.dispose();
    for (const p of this.puffs) p.mat.dispose();
  }
}

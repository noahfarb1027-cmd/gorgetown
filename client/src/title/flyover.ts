/**
 * Title flyover (docs/REFERENCE_SSIM.md "Live title flyover with landmark captions"): behind the landing / sign-in card
 * the camera drifts over real landmarks, cutting through black between slow shots, each captioned the way the game
 * titles places in play (small spaced capitals for the area, a serif name, one plain fact line).
 *
 * Shot 0 is the existing attract orbit of McGraw Tower (main.ts attractPose): the backdrop photo in index.html is taken
 * at that pose, so the live view still cross-fades in over a matching picture and nothing is added before the card is
 * usable. Only once the live view is revealed does the flyover cut to the other shots, through the world that is already
 * streaming around the camera (no extra downloads; world.update streams around each shot's focus).
 *
 * No hitches at the cuts: while a shot plays, the next shot's buildings are generated in the near-build worker
 * (host.prefetch → buildings.prefetchAt), and a cut holds on black until the new area is assembled and the ground is
 * in (host.ready, at most HOLD_MAX), so the assembly, GPU uploads and any new shader happen under the veil.
 *
 * Fallbacks, decided once at start:
 * - reduced motion (system setting, or the game's own Reduced motion = On, gt_cam): one still shot of McGraw Tower,
 *   captioned; no orbit, no cuts.
 * - low-end (≤ 2 cores, ≤ 2 GB, Save-Data) or a slow first shot (< ~6 fps once revealed): the current behaviour, the
 *   slow orbit over the static backdrop photo, captioned; no cuts.
 * - ?shot (QA backdrop capture): untouched, no caption.
 * ?flyover=1 forces the cuts (QA on software GL), ?flyover=0 turns them off.
 *
 * It does not duplicate the one-time intro fly-in (intro.ts, after you enter): that one flies from Cayuga Lake down to
 * your character; these shots are fixed landmark views and stop the moment you enter (stop()).
 *
 * No online count: the only source is the game server's room state, which needs a joined connection, and the client
 * opens none before you enter (Colyseus exposes no public room listing here).
 */
import * as THREE from "three";
import "./flyover.css";

export interface FlyFacts { name: string; built?: number | null; architect?: string | null }
export interface FlyHost {
  heightAt(x: number, z: number): number;
  /** Fact-checked building facts (places.json) by facilities code, for captions. */
  facts(fac: string): FlyFacts | null;
  /** McGraw Tower's base (the attract orbit's centre). */
  tower: THREE.Vector3;
  /** Stream the area around (x, z) ahead of a cut there (called every frame of the shot before it). */
  prefetch?(x: number, z: number): void;
  /** The world around the current focus is in (a cut holds on black until then, at most HOLD_MAX). */
  ready?(): boolean;
}

interface Shot {
  crumbs: string[]; title: string; line: string;
  /** Seconds on screen (excluding the fades). */
  dur: number;
  /** Where the look target sits across the screen on wide screens: 1 right third (default), 0 centre. */
  frame?: number;
  /** Camera position and look target at u ∈ [0, 1] of the shot. */
  pose?(u: number, pos: THREE.Vector3, look: THREE.Vector3): void;
}

const UP = new THREE.Vector3(0, 1, 0);
const FADE_OUT = 0.7, HOLD = 0.35, FADE_IN = 0.9, SHOT0 = 11;
/** Longest a cut stays on black waiting for the new area to stream in (s); fading into a half-built view is the hitch. */
const HOLD_MAX = 1.6;
const ease = (u: number) => u * u * (3 - 2 * u);

export class TitleFlyover {
  /** Cuts between landmarks are on (else: orbit / still shot with its caption). */
  readonly moving: boolean;
  /** Reduced motion: hold the first pose, no orbit. */
  readonly still: boolean;
  readonly mode: "flyover" | "orbit" | "still" | "off";
  private shots: Shot[] = [];
  private i = 0; private t = 0;
  private phase: "show" | "out" | "hold" | "in" = "show";
  private veil: HTMLDivElement | null = null;
  private cap: HTMLDivElement | null = null;
  private capFor = -1;
  private stopped = false;
  private slow = { n: 0, sum: 0, last: 0 };
  private lowFps = false;
  private _p = new THREE.Vector3(); private _l = new THREE.Vector3(); private _d = new THREE.Vector3();
  /** QA: shots shown so far (scripts/qa/title.cjs). */
  readonly seen: string[] = [];
  /** QA: how long each cut held on black (s), HOLD … HOLD_MAX. */
  readonly holds: number[] = [];

  constructor(private h: FlyHost) {
    const q = new URLSearchParams(location.search);
    const forced = q.get("flyover");
    let reduce = false;
    try { reduce = matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* old browsers */ }
    try { const c = JSON.parse(localStorage.getItem("gt_cam") ?? "null"); if (c?.reduce === "on") reduce = true; else if (c?.reduce === "off") reduce = false; } catch { /* ignore */ }
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    const lowEnd = (nav.hardwareConcurrency ?? 8) <= 2 || (nav.deviceMemory ?? 8) <= 2 || !!nav.connection?.saveData;
    this.mode = q.has("shot") ? "off" : reduce ? "still" : forced === "0" || (lowEnd && forced !== "1") ? "orbit" : "flyover";
    this.still = this.mode === "still";
    this.moving = this.mode === "flyover";
    this.forced = forced === "1";
    this.shots = this.build();
  }
  private forced: boolean;

  private build(): Shot[] {
    const H = this.h, T = this.h.tower;
    const at = (x: number, z: number, up: number) => H.heightAt(x, z) + up;
    const fact = (fac: string, fallback: string) => {
      const f = H.facts(fac);
      return { name: f?.name ?? fallback, line: [f?.built ? String(f.built) : "", f?.architect ?? ""].filter(Boolean).join(" · ") };
    };
    const tower = fact("2010T", "McGraw Tower"), sage = fact("2005", "Sage Chapel");
    const dolly = (a: [number, number, number], b: [number, number, number], la: [number, number, number], lb: [number, number, number] = la) =>
      (u: number, pos: THREE.Vector3, look: THREE.Vector3) => {
        const e = ease(u);
        pos.set(a[0] + (b[0] - a[0]) * e, 0, a[2] + (b[2] - a[2]) * e);
        pos.y = at(a[0], a[2], a[1]) + (at(b[0], b[2], b[1]) - at(a[0], a[2], a[1])) * e;
        look.set(la[0] + (lb[0] - la[0]) * e, at(la[0], la[2], la[1]) + (at(lb[0], lb[2], lb[1]) - at(la[0], la[2], la[1])) * e, la[2] + (lb[2] - la[2]) * e);
      };
    // game coordinates: x east, z south; heights are metres above the ground under each point. Every shot puts its
    // landmark in the right third (frame()), clear of the centred sign-in card and the caption at bottom left.
    const quad: [number, number] = [-25, -228];
    const bridge: [number, number] = [-162, -560]; // Fall Creek runs east–west here, the bridge spans it north–south
    const rim = Math.max(H.heightAt(bridge[0], bridge[1] - 45), H.heightAt(bridge[0], bridge[1] + 45));
    const lakeY = H.heightAt(480, -530);
    const fixed = (a: [number, number, number], b: [number, number, number], look: [number, number, number]) =>
      (u: number, pos: THREE.Vector3, l: THREE.Vector3) => { const e = ease(u); pos.set(a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e); l.set(look[0], look[1], look[2]); };
    return [
      // 0: the attract orbit (main.ts) around McGraw Tower, matching the backdrop photo; the tower sits behind the card
      { crumbs: ["Ithaca, N.Y."], title: "Central Campus", line: "Above Libe Slope, with McGraw Tower at its centre", dur: SHOT0 },
      { crumbs: ["Central Campus"], title: "Arts Quad", line: "Morrill, White and McGraw halls, 1868–1872: the first buildings on campus", dur: 9, frame: 0,
        pose: dolly([quad[0] - 10, 34, quad[1] + 125], [quad[0] + 8, 28, quad[1] + 85], [quad[0], 2, quad[1] - 60], [quad[0] - 4, 2, quad[1] - 80]) },
      { crumbs: ["Central Campus", "Arts Quad"], title: tower.name, line: tower.line || "The chimes tower above Libe Slope", dur: 9,
        pose: dolly([T.x + 95, 30, T.z - 105], [T.x + 80, 26, T.z - 80], [T.x, 30, T.z]) },
      { crumbs: ["Central Campus"], title: "Libe Slope", line: "From the tower down to West Campus, facing Cayuga Lake", dur: 9,
        pose: dolly([T.x - 235, 16, T.z + 25], [T.x - 205, 18, T.z + 12], [T.x, 26, T.z]) },
      { crumbs: ["Fall Creek Gorge"], title: "Suspension Bridge", line: "A footbridge strung across Fall Creek, between Central and North Campus", dur: 9,
        pose: fixed([bridge[0] + 80, rim - 5, bridge[1] + 5], [bridge[0] + 58, rim - 6, bridge[1] + 3], [bridge[0], rim - 3, bridge[1]]) },
      { crumbs: ["North Campus"], title: "Beebe Lake", line: "Fall Creek, dammed just above its gorge", dur: 9,
        pose: fixed([395, lakeY + 26, -560], [440, lakeY + 22, -545], [700, lakeY + 4, -430]) },
      { crumbs: ["Central Campus", "Ho Plaza"], title: sage.name, line: sage.line || "The university chapel", dur: 8,
        pose: dolly([22, 20, 22], [8, 18, 30], [-35, 8, -26]) },
    ];
  }

  /**
   * One title frame (main.ts attract loop). Returns true when it placed the camera (shots 1+), false to let the
   * attract orbit place it (shot 0, still shot, fallbacks). `focus` is where the world streams around.
   */
  frame(dt: number, revealed: boolean, camera: THREE.PerspectiveCamera, focus: THREE.Vector3): boolean {
    if (this.stopped || this.mode === "off" || !revealed) return false;
    this.caption(this.i);
    if (!this.moving) return false;
    this.watchFps();
    if (this.lowFps && this.i === 0 && this.phase === "show") return false; // too slow to cut: stay on the orbit
    this.t += dt;
    const s = this.shots[this.i];
    if (this.phase === "show" && this.t >= s.dur) { this.phase = "out"; this.t = 0; }
    else if (this.phase === "out" && this.t >= FADE_OUT) { this.phase = "hold"; this.t = 0; this.i = this.i + 1 < this.shots.length ? this.i + 1 : 1; } // the orbit opens; the loop is the landmarks
    else if (this.phase === "hold" && this.t >= HOLD && (this.t >= HOLD_MAX || (this.h.ready?.() ?? true))) { this.holds.push(+this.t.toFixed(2)); this.phase = "in"; this.t = 0; }
    else if (this.phase === "in" && this.t >= FADE_IN) { this.phase = "show"; this.t = 0; }
    // through the fade-out too, so the prefetch never lapses before the cut's streaming takes it over (a slow device's
    // fade-out can outlast the prefetch's 1 s wall-clock lease)
    if (this.phase === "show" || this.phase === "out") this.prefetchNext();
    const v = this.phase === "out" ? this.t / FADE_OUT : this.phase === "hold" ? 1 : this.phase === "in" ? 1 - this.t / FADE_IN : 0;
    this.veilTo(v);
    const cur = this.shots[this.i];
    if (!cur.pose) return false; // shot 0: the orbit
    // the shot's clock: fades are part of the motion, so the camera never stops dead
    const span = cur.dur + FADE_IN + FADE_OUT;
    const el = this.phase === "hold" ? 0 : this.phase === "in" ? this.t : this.phase === "show" ? FADE_IN + this.t : FADE_IN + cur.dur + this.t;
    cur.pose(Math.min(1, el / span), this._p, this._l);
    camera.position.copy(this._p);
    focus.set(this._l.x, this.h.heightAt(this._l.x, this._l.z), this._l.z);
    // the landmark in the right third on wide screens: turn the view left of it (the card covers the centre)
    const k = cur.frame ?? 1;
    if (k && camera.aspect > 1.2) {
      const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
      this._d.subVectors(this._l, this._p).applyAxisAngle(UP, Math.atan(0.46 * k * Math.tan(half)));
      this._l.copy(this._p).add(this._d);
    }
    camera.lookAt(this._l);
    return true;
  }

  /** Entering the game: fade the caption and veil away, never touch the camera again. */
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    const c = this.cap, v = this.veil;
    c?.classList.add("is-out");
    if (v) { v.style.transition = "opacity .5s ease"; v.style.opacity = "0"; }
    setTimeout(() => { c?.remove(); v?.remove(); }, 700);
  }

  /** QA: cut straight to shot i, `u` of the way through it (screenshots on software GL, where a shot takes minutes). */
  jump(i: number, u = 0.5) { this.i = ((i % this.shots.length) + this.shots.length) % this.shots.length; this.phase = "show"; this.t = this.shots[this.i].dur * u; this.veilTo(0); }
  /** QA: the number of shots. */
  get count() { return this.shots.length; }
  /** QA: what is on screen. */
  debug() { return { mode: this.mode, shot: this.i, phase: this.phase, title: this.shots[this.i]?.title, seen: [...this.seen], stopped: this.stopped, lowFps: this.lowFps, frameMs: this.slow.n ? Math.round(this.slow.sum / this.slow.n) : 0, frames: this.slow.n, holds: [...this.holds], caption: this.cap?.textContent ?? null }; }

  /** While a shot is on screen, have the next one's area streamed in (its look point is where the world streams). */
  private prefetchNext() {
    const n = this.i + 1 < this.shots.length ? this.i + 1 : 1, s = this.shots[n];
    if (!s?.pose || !this.h.prefetch) return;
    if (this.preShot !== s) { this.preShot = s; s.pose(0, this._p2, this._l2); }
    this.h.prefetch(this._l2.x, this._l2.z);
  }
  private preShot: Shot | null = null;
  private _p2 = new THREE.Vector3(); private _l2 = new THREE.Vector3();

  private watchFps() {
    if (this.forced || this.lowFps || this.i !== 0 || this.seen.length > 1) return;
    const now = performance.now(), S = this.slow;
    if (S.last) { S.sum += now - S.last; S.n++; }
    S.last = now;
    if (S.n >= 8 && S.sum / S.n > 160) this.lowFps = true; // ~8 drawn frames are enough to tell
  }

  private veilTo(v: number) {
    if (!this.veil) {
      if (v <= 0) return;
      const d = document.createElement("div"); d.className = "gt-fly-veil"; d.setAttribute("aria-hidden", "true");
      const ui = document.getElementById("ui"); if (ui) ui.before(d); else document.body.appendChild(d);
      this.veil = d;
    }
    this.veil.style.opacity = v.toFixed(3);
  }

  private caption(i: number) {
    if (this.capFor !== i) {
      const fresh = !this.cap;
      if (!this.cap) {
        const c = document.createElement("div"); c.className = "gt-fly is-out"; c.setAttribute("aria-hidden", "true");
        (document.getElementById("ui") ?? document.body).appendChild(c);
        this.cap = c;
        addEventListener("resize", () => this.fit());
      }
      const s = this.shots[i];
      this.capFor = i; this.seen.push(s.title);
      const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
      this.cap.innerHTML = `<p class="gt-fly-k">${s.crumbs.map(esc).join("<i>/</i>")}</p><h2 class="gt-fly-t">${esc(s.title)}</h2><p class="gt-fly-s">${esc(s.line)}</p>`;
      this.fit();
      if (fresh) return; // first paint hidden, so it fades in on the next frame
    }
    // hidden through the cut, back in once the new shot is mostly up
    const out = this.phase === "out" || this.phase === "hold" || (this.phase === "in" && this.t < FADE_IN * 0.4);
    this.cap!.classList.toggle("is-out", out);
  }

  /** Hide the caption where the sign-in card would cover it (narrow screens). */
  private fit() {
    const c = this.cap, card = document.querySelector<HTMLElement>(".landing-card");
    if (!c) return;
    c.classList.remove("is-covered");
    if (!card) return;
    const a = c.getBoundingClientRect(), b = card.getBoundingClientRect();
    const hit = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    c.classList.toggle("is-covered", hit);
  }
}

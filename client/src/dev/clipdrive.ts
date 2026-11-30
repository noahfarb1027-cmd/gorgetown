/**
 * CLIP DRIVE (dev / QA builds only: main.ts loads it behind `import.meta.env.DEV || MODE === "qa"` and `?clip=1`).
 *
 * Offline, deterministic gameplay renders for promo clips (scripts/qa/clips/): software GL draws ~2 fps here, so
 * instead of recording in real time the clip script advances the page's fake clock (Playwright page.clock) by exactly
 * one frame, then calls `__gtClip.game.step(dt)`: the in-game loop (player, bikes, NPCs, activities, sky, water,
 * challenge UI…) runs once with that dt and draws one frame, which is screenshotted. Everything here is a hook for that
 * script: a scripted camera, a fixed time of day / time-lapse, CSS animations stepped on the clip clock, a bot for
 * rhythm activities, a stand-in server room for a scripted challenge, and a check that a building stays off screen.
 * Nothing here changes how the shipped game plays: production builds never include this module.
 */
import * as THREE from "three";
import { nudgeSky, setClockOverride } from "../world/sky";
import { loadActivity } from "../activities/registry";

export interface ClipDriveHost {
  /** Run the main loop body once with this dt (main.ts: the loop with a fixed dt; it draws unless veiled). */
  step(dt: number): void;
  pipe: { render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): void };
  camera: THREE.PerspectiveCamera;
  scene: THREE.Scene;
}

type CamFn = (camera: THREE.PerspectiveCamera, t: number) => void;
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export function installClipDrive(h: ClipDriveHost) {
  const W = window as Any, g = W.__gt;
  const world = g.world;
  let t = 0, draw = true, lapse = false;
  let cam: CamFn | null = null;
  /** World streaming / LOD centre while a scripted camera flies (null = the game's own: the player). */
  let focus: THREE.Vector3 | null = null;

  // a scripted camera wins over the player's chase camera, both for streaming (world.update) and for the frame drawn
  const wu = world.update.bind(world);
  world.update = (dt: number, f: THREE.Vector3, c: THREE.PerspectiveCamera) => { if (cam && c === h.camera) cam(c, t); wu(dt, focus ?? f, c); };
  const render = h.pipe.render.bind(h.pipe);
  h.pipe.render = (s, c, dt) => { if (!draw) return; if (cam && c === h.camera) cam(c, t); render(s, c, dt); };

  // ── CSS animations / transitions on the clip clock (their own timeline is real time: seconds per frame here) ──
  const anim = new WeakMap<Animation, number>();
  function stepAnims(ms: number) {
    for (const a of document.getAnimations()) {
      let at = anim.get(a);
      if (at === undefined) { at = 0; try { a.pause(); } catch { /* ignore */ } }
      else at += ms;
      anim.set(a, at);
      try {
        a.currentTime = at;
        const end = (a.effect?.getComputedTiming().endTime as number) ?? Infinity;
        if (Number.isFinite(end) && at >= end) a.finish();
      } catch { /* ignore */ }
    }
  }

  // ── time of day ──
  /** Fix the game clock to an Ithaca-local date and hour, or time-lapse it: hourAt(t) gives the hour at clip time t. */
  function clock(date: string, hourAt: number | ((t: number) => number)) {
    const day0 = new Date(date + "T00:00:00-04:00").getTime();
    setClockOverride(() => new Date(day0 + (typeof hourAt === "number" ? hourAt : hourAt(t)) * 3600e3));
    lapse = typeof hourAt === "function";
    world.env.dirty = true;
  }

  // ── a bot for activities that ship one (run.autoplay(dt) → key codes, e.g. the Chimes) ──
  async function bot(key: string, opts: { miss?: number[] } = {}) {
    const a = await loadActivity(key);
    if (!a) return false;
    const start = a.start.bind(a);
    a.start = async (ctx: Any) => {
      const run: Any = await start(ctx);
      W.__clipRun = run;
      if (typeof run.autoplay === "function") {
        const up = run.update.bind(run);
        let n = 0;
        run.update = (dt: number) => {
          for (const code of run.autoplay(dt) as string[]) {
            n++;
            if (opts.miss?.includes(n)) continue; // a deliberate near-perfect run: skip these notes
            dispatchEvent(new KeyboardEvent("keydown", { code, key: code.replace(/^Key/, "").toLowerCase(), bubbles: true }));
            dispatchEvent(new KeyboardEvent("keyup", { code, key: code.replace(/^Key/, "").toLowerCase(), bubbles: true }));
          }
          up(dt);
        };
      }
      return run;
    };
    return true;
  }

  // ── a stand-in game-server room (no network): remote players and challenge messages fed from the clip script ──
  type Feed = { x: number; y: number; z: number; ry: number; a: number; s?: number; v?: number };
  function fakeRoom() {
    const net = g.net;
    if (net.room) return net.room;
    const subs = new Map<string, ((m: unknown) => void)[]>();
    const room: Any = {
      sessionId: "me", roomId: "clip", state: { players: new Map() },
      send() { /* nowhere to send */ }, onLeave() { /* never */ },
      onMessage(type: string, cb: (m: unknown) => void) { subs.set(type, [...(subs.get(type) ?? []), cb]); return () => {}; },
      deliver(type: string, m: unknown) { for (const cb of subs.get(type) ?? []) cb(m); },
    };
    net.room = room;
    for (const cb of net.roomCbs as Set<() => void>) cb();
    return room;
  }
  /** A remote player on the normal remote path (net.ts), with its own name and look. */
  function remote(id: string, name: string, look: object, at: { x: number; z: number }) {
    const net = g.net, y = world.floorAt(at.x, at.z, 999);
    const st: Record<string, unknown> = { name, guest: true, look: JSON.stringify(look), x: at.x, y, z: at.z, ry: 0, a: 0, s: 0, vy: 0, emote: "" };
    net.fakes.set(id, st);
    return { st, feed: (m: Feed) => Object.assign(st, { ...m, vy: m.v ?? 0 }) };
  }

  // ── keep a building out of the shot ──
  const v = new THREE.Vector3();
  /** Whether any part of building `fac` is on screen (frustum test of its footprint prism), and how far it is. */
  function inView(fac: string, margin = 1.05): { visible: boolean; dist: number; ndc?: [number, number] } {
    const b = world.buildings.byFac.get(fac)?.[0];
    if (!b) return { visible: false, dist: Infinity };
    const c = h.camera; c.updateMatrixWorld(); c.updateProjectionMatrix();
    const y0 = world.terrain.heightAt(b.cx, b.cz), top = (b.rec.top ?? y0 + 15) as number;
    let vis = false, best: [number, number] | undefined;
    for (const [x, z] of b.rec.ring as [number, number][]) for (const y of [y0, Math.max(y0 + 3, top)]) {
      v.set(x, y, z).project(c);
      if (v.z < 1 && Math.abs(v.x) <= margin && Math.abs(v.y) <= margin) { vis = true; best = [v.x, v.y]; }
    }
    return { visible: vis, dist: Math.hypot(b.cx - c.position.x, b.cz - c.position.z), ndc: best };
  }

  const api = {
    /** Advance the game by dt seconds and draw one frame (render: false = a simulation-only sub-step). */
    step(dt: number, o: { render?: boolean } = {}) {
      draw = o.render !== false;
      if (lapse) { nudgeSky(); world.env.lastBake = 0; } // a time-lapse: sky, light and the environment bake every frame
      h.step(dt); t += dt;
      draw = true;
    },
    get t() { return t; }, set t(v: number) { t = v; },
    get cam() { return cam; }, set cam(f: CamFn | null) { cam = f; },
    get focus() { return focus; }, set focus(f: THREE.Vector3 | null) { focus = f; },
    stepAnims, clock, bot, fakeRoom, remote, inView,
    /** Pending near-detail buildings (streaming); 0 = settled. */
    pending: () => world.buildings.pendingNear as number,
    THREE,
  };
  W.__gtClip = Object.assign(W.__gtClip ?? {}, { game: api });
  return api;
}

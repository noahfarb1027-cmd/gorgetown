/**
 * Activity runner: intro card → 3-2-1 → activity.start(ctx) … ctx.finish(result) → results card → share card → back.
 * While a stage is up, the host game loop must call `runner.frame(dt)` instead of rendering its world
 * (`runner.active`), and skip player movement while `runner.busy` (any card is up).
 */
import type * as THREE from "three";
import "./activity.css";
import { GAME } from "../../../shared/config";
import { logError, logInfo, track } from "../analytics";
import type { WorldLook } from "../world/types";
import { gameNow } from "../world/sky";
import type { Activity, ActivityContext, ActivityInput, ActivityResult, ActivityRun } from "./types";
import { createSfx, type Sfx } from "./sfx";
import { createWallet, type Outcome, type Standing, type Wallet, type WalletSession } from "./wallet";
import { drawShareCard, isTimeLike, shareSheet, type ShareInput } from "./share";

type Data = ActivityContext["data"];
export interface RunnerOptions {
  renderer: THREE.WebGLRenderer;
  quality: "high" | "low";
  look: WorldLook | (() => WorldLook);
  data?: Data | (() => Data);
  worldStage?: ActivityContext["world"];
  /** How to draw a stage (e.g. the game's post-processing pipeline). Default: plain renderer.render. */
  render?(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): void;
  /** Player display name for share cards ("Noah F"). */
  name?: string | (() => string);
  referral?: string | null | (() => string | null | undefined);
  /** Force the touch layout. Default: (pointer: coarse). */
  touch?: boolean;
  /** Where to mount the UI. Default #ui. */
  root?: HTMLElement;
  /** Called after every finished run (also for "Play again"). */
  onOutcome?(a: Activity, result: ActivityResult, outcome: Outcome): void;
  /** Dev harness: skip the intro (`auto`) and/or auto-open a step after results. */
  auto?: { skipIntro?: boolean; afterResults?: "share" | "again" | "back" };
  wallet?: Wallet;
  sfx?: Sfx;
}
export interface Runner {
  /** A stage is being rendered: call frame(dt) instead of rendering the world. */
  readonly active: boolean;
  /** Any activity UI is up (intro/stage/results): don't move the player. */
  readonly busy: boolean;
  /** True while the stage is the real campus (`ctx.world`) — keep updating the world. */
  readonly usesWorld: boolean;
  readonly sfx: Sfx;
  readonly wallet: Wallet;
  run(a: Activity): Promise<ActivityResult | null>;
  frame(dt: number): void;
  /** Leave immediately (no payout). */
  cancel(): void;
}

type State = "idle" | "intro" | "loading" | "count" | "play" | "paused" | "results";

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const val = <T,>(v: T | (() => T)): T => (typeof v === "function" ? (v as () => T)() : v);
const shortTitle = (t: string) => t.replace(/^The /, "");
const today = () => new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" });
const STICK_KEYS: Record<string, [number, number]> = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const GAME_KEYS = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "Enter"]);

/** Render "Space / tap" as key caps where it looks like keys. */
const KEYLIKE = /^([A-Z0-9]|Space|Shift|Enter|Esc|Tab|←|→|↑|↓|WASD|[←→↑↓]{2,4})$/i;
function keyCaps(k: string) {
  const parts = k.split(/\s*\/\s*/);
  // only typeset as key caps when every part reads as keys or a short word ("Space / tap"); otherwise keep the author's text
  if (parts.length > 3 || !parts.some((p) => p.trim().split(/\s+/).every((t) => KEYLIKE.test(t))) || parts.some((p) => p.length > 14)) return esc(k);
  return parts.map((p) => {
    const toks = p.trim().split(/\s+/);
    return toks.every((t) => KEYLIKE.test(t)) ? toks.map((t) => `<kbd>${esc(t)}</kbd>`).join("") : esc(p);
  }).join(` <span style="color:var(--muted);font-weight:400">/</span> `);
}

export function createRunner(opts: RunnerOptions): Runner {
  const sfx = opts.sfx ?? createSfx(), wallet = opts.wallet ?? createWallet();
  const touch = opts.touch ?? matchMedia("(pointer: coarse)").matches;
  let state: State = "idle", act: Activity | null = null, run: ActivityRun | null = null, sess: WalletSession | null = null;
  let resolveRun: ((r: ActivityResult | null) => void) | null = null, lastResult: ActivityResult | null = null;
  let startT = 0, finished = false, standing: Standing | null = null, outcomeP: Promise<Outcome> | null = null, lastOutcome: Outcome | null = null;
  let resultsShownAt = 0, timers: number[] = [], curHud: HTMLElement | null = null;
  const presses = new Set<(code: string) => void>();
  const unmounts: (() => void)[] = [];

  // ── DOM ──
  const root = document.createElement("div");
  root.className = "ga" + (touch ? " is-touch" : "");
  root.innerHTML = `<div class="ga-stage"></div><div class="ga-hud"></div><div class="ga-btns"></div><div class="ga-stick"><i></i></div>
    <div class="ga-bar"><button type="button" class="ga-x" aria-label="Pause">${"<svg viewBox='0 0 24 24' width='20' height='20' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round'><path d='M9 6v12M15 6v12'/></svg>"}</button></div>
    <div class="ga-count"></div><div class="ga-layer"></div>`;
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const stageEl = $(".ga-stage"), hudEl = $(".ga-hud"), btnsEl = $(".ga-btns"), stickEl = $(".ga-stick"), countEl = $(".ga-count"), layer = $(".ga-layer");
  $(".ga-x").addEventListener("click", () => pause());
  root.addEventListener("pointerdown", () => sfx.unlock(), true);

  function setState(s: State) { state = s; root.dataset.state = s; }

  // ── input ──
  const input: ActivityInput = {
    keys: new Set(),
    onPress(cb) { presses.add(cb); return () => presses.delete(cb); },
    pointer: { x: 0, y: 0, down: false },
    stick: { x: 0, y: 0 },
    touch,
  };
  const emit = (code: string) => { if (state !== "play") return; for (const cb of [...presses]) { try { cb(code); } catch (e) { console.error(e); } } };
  let tstick: { id: number; ox: number; oy: number; x: number; y: number; shown: boolean } | null = null;
  function recomputeStick() {
    if (tstick) { input.stick.x = tstick.x; input.stick.y = tstick.y; return; }
    let x = 0, y = 0;
    for (const k of input.keys) { const v = STICK_KEYS[k]; if (v) { x += v[0]; y += v[1]; } }
    const m = Math.hypot(x, y); input.stick.x = m > 1 ? x / m : x; input.stick.y = m > 1 ? y / m : y;
  }
  const downPointers = new Set<number>();
  const ndc = (e: PointerEvent) => { input.pointer.x = (e.clientX / innerWidth) * 2 - 1; input.pointer.y = -(e.clientY / innerHeight) * 2 + 1; };
  stageEl.addEventListener("pointerdown", (e) => {
    sfx.unlock();
    ndc(e); downPointers.add(e.pointerId); input.pointer.down = true;
    try { stageEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (touch && !tstick && e.clientX < innerWidth * 0.5) tstick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0, shown: false };
    emit("Tap");
  });
  stageEl.addEventListener("pointermove", (e) => {
    ndc(e);
    if (tstick && e.pointerId === tstick.id) {
      const dx = e.clientX - tstick.ox, dy = e.clientY - tstick.oy, R = 56, m = Math.hypot(dx, dy);
      if (!tstick.shown && m > 8) { tstick.shown = true; stickEl.style.left = `${tstick.ox}px`; stickEl.style.top = `${tstick.oy}px`; stickEl.classList.add("is-on"); }
      const k = m > R ? R / m : 1;
      tstick.x = (dx * k) / R; tstick.y = (-dy * k) / R;
      (stickEl.firstElementChild as HTMLElement).style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      recomputeStick();
    }
  });
  const up = (e: PointerEvent) => {
    downPointers.delete(e.pointerId); input.pointer.down = downPointers.size > 0;
    if (tstick && e.pointerId === tstick.id) { tstick = null; stickEl.classList.remove("is-on"); (stickEl.firstElementChild as HTMLElement).style.transform = ""; recomputeStick(); }
  };
  stageEl.addEventListener("pointerup", up); stageEl.addEventListener("pointercancel", up);
  stageEl.addEventListener("contextmenu", (e) => e.preventDefault());

  function onKeyDown(e: KeyboardEvent) {
    if (!root.isConnected) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    e.stopPropagation(); // the world HUD (M, P, E…) must not react while an activity is up
    sfx.unlock();
    const c = e.code;
    if (state === "intro") { if (c === "Escape") { e.preventDefault(); leave(null); } else if (c === "Enter" || c === "Space") { e.preventDefault(); if (!e.repeat) play(); } return; }
    if (state === "results") {
      if (c === "Escape") { e.preventDefault(); if (layer.querySelector(".ga-share")) showResults(); else leave(lastResult); }
      else if (c === "Enter" && !e.repeat && performance.now() - resultsShownAt > 700 && !layer.querySelector(".ga-share")) { e.preventDefault(); again(); }
      return;
    }
    if (state === "paused") { if (c === "Escape") { e.preventDefault(); cancel(); } else if ((c === "Enter" || c === "Space") && !e.repeat) { e.preventDefault(); resume(); } return; }
    if (state === "play" || state === "count") {
      if (c === "Escape") { e.preventDefault(); pause(); return; }
      if (GAME_KEYS.has(c) || STICK_KEYS[c]) e.preventDefault();
      input.keys.add(c); recomputeStick();
      if (!e.repeat) emit(c);
    }
  }
  function onKeyUp(e: KeyboardEvent) { if (!root.isConnected) return; e.stopPropagation(); input.keys.delete(e.code); recomputeStick(); }
  function clearInput() { input.keys.clear(); downPointers.clear(); input.pointer.down = false; tstick = null; stickEl.classList.remove("is-on"); recomputeStick(); btnsEl.querySelectorAll(".is-down").forEach((b) => b.classList.remove("is-down")); }
  const onBlur = () => clearInput();
  const onVis = () => { if (document.hidden && (state === "play" || state === "count")) pause(); };
  let pushed = false, ignorePop = false;
  const onPop = () => {
    if (ignorePop) { ignorePop = false; return; }
    if (!pushed) return;
    pushed = false;
    if (state === "play" || state === "count" || state === "paused" || state === "loading") cancel();
    else leave(state === "results" ? lastResult : null);
  };

  function mount() {
    (opts.root ?? document.getElementById("ui") ?? document.body).appendChild(root);
    document.body.classList.add("ga-on");
    addEventListener("keydown", onKeyDown, true); addEventListener("keyup", onKeyUp, true);
    addEventListener("blur", onBlur); document.addEventListener("visibilitychange", onVis); addEventListener("popstate", onPop);
    try { history.pushState({ ga: 1 }, ""); pushed = true; } catch { /* ignore */ }
  }
  function unmount() {
    removeEventListener("keydown", onKeyDown, true); removeEventListener("keyup", onKeyUp, true);
    removeEventListener("blur", onBlur); document.removeEventListener("visibilitychange", onVis);
    if (pushed) { pushed = false; ignorePop = true; history.back(); setTimeout(() => { ignorePop = false; if (state === "idle") removeEventListener("popstate", onPop); }, 400); }
    else removeEventListener("popstate", onPop);
    root.remove(); document.body.classList.remove("ga-on");
    unmounts.splice(0).forEach((f) => f());
  }

  // ── context ──
  function makeCtx(a: Activity, seed: number): ActivityContext {
    // each run gets its own HUD layer: on "Play again" the previous run is disposed only after the new one has
    // started, and its dispose() (which usually empties its hud) must not wipe the new run's HUD
    btnsEl.innerHTML = ""; presses.clear();
    const runHud = document.createElement("div"); runHud.className = "ga-run"; hudEl.appendChild(runHud); curHud = runHud;
    let done = false;
    return {
      renderer: opts.renderer, hud: runHud, input,
      button(id, label, keyHint) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "ga-btn"; b.dataset.id = id;
        b.innerHTML = `<span>${esc(label)}</span>${keyHint && !touch ? `<kbd>${esc(keyHint)}</kbd>` : ""}`;
        const code = `Btn:${id}`;
        b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); sfx.unlock(); b.classList.add("is-down"); input.keys.add(code); emit(code); try { b.setPointerCapture(e.pointerId); } catch { /* ignore */ } });
        const rel = () => { b.classList.remove("is-down"); input.keys.delete(code); };
        b.addEventListener("pointerup", rel); b.addEventListener("pointercancel", rel); b.addEventListener("lostpointercapture", rel);
        b.addEventListener("click", (e) => e.preventDefault());
        btnsEl.appendChild(b);
        return b;
      },
      rand: mulberry32(seed), seed,
      look: val(opts.look), quality: opts.quality,
      data: { ...(opts.data ? val(opts.data) : {}) },
      world: opts.worldStage,
      sfx: (k) => sfx.play(k),
      finish(r) {
        if (done) { console.warn(`${a.key}: ctx.finish called twice`); return; }
        done = true;
        queueMicrotask(() => onFinish(a, r));
      },
    };
  }

  // ── flow ──
  async function runActivity(a: Activity) {
    if (state !== "idle") return null;
    act = a; lastResult = null; lastOutcome = null;
    mount();
    return await new Promise<ActivityResult | null>((res) => {
      resolveRun = res;
      if (opts.auto?.skipIntro) { showIntro(a); play(); } else showIntro(a);
    });
  }

  const playerName = () => (opts.name ? val(opts.name) : "") || "A Cornellian";
  const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

  function showIntro(a: Activity) {
    setState("intro");
    const reason = a.unavailable?.(val(opts.look), gameNow()) ?? null;
    layer.innerHTML = `<article class="ga-card ga-intro" role="dialog" aria-label="${esc(a.title)}">
      <header class="ga-mast"><span>${esc(GAME.displayName)} · Activities</span><span>${esc(today())}</span></header>
      <p class="ga-kicker">${esc(a.kicker)}</p>
      <h1 class="ga-h">${esc(a.headline)}</h1>
      <p class="ga-dek">${esc(a.dek)}</p>
      ${a.goal ? `<p class="ga-goal"><b>Goal</b>${esc(a.goal)}</p>` : ""}
      <table class="ga-controls">${a.controls.map((c) => `<tr><th>${keyCaps(c.key)}</th><td>${esc(c.does)}</td></tr>`).join("")}</table>
      <div class="ga-cols">
        <div class="ga-best"><p class="ga-lbl">Your best</p><p class="ga-num" data-best>—</p><small>${esc(a.units)}</small></div>
        <div class="ga-leaders"><p class="ga-lbl" data-ll>Today's leaders</p><ol data-leaders><li><span>Loading…</span></li></ol></div>
      </div>
      <p class="ga-note${reason ? " is-warn" : ""}" data-note>${reason ? esc(reason) : ""}</p>
      <div class="ga-actions"><button type="button" class="ga-primary" data-a="play"${reason ? " disabled" : ""}>Play</button><button type="button" class="ga-ghost" data-a="no">Not now</button></div>
    </article>`;
    layer.querySelector<HTMLButtonElement>('[data-a="play"]')!.onclick = () => play();
    layer.querySelector<HTMLButtonElement>('[data-a="no"]')!.onclick = () => leave(null);
    wallet.standing(a, playerName()).then((st) => {
      standing = st;
      if (state !== "intro" || act !== a) return;
      const best = layer.querySelector("[data-best]"), ol = layer.querySelector("[data-leaders]"), note = layer.querySelector("[data-note]"), ll = layer.querySelector("[data-ll]");
      if (best) best.textContent = st.best === null ? "—" : fmt(st.best);
      if (ll) ll.textContent = st.leadersLabel;
      if (ol) ol.outerHTML = st.leaders.length
        ? `<ol>${st.leaders.slice(0, 3).map((l) => `<li class="${l.me ? "is-me" : ""}"><span>${esc(l.name)}${l.year ? ` ’${String(l.year).slice(2)}` : ""}</span><b>${fmt(l.score)}</b></li>`).join("")}</ol>`
        : `<p class="ga-empty">No scores yet today. Be the first.</p>`;
      if (note && !reason) note.innerHTML = `Pays up to <b>${st.payoutCap} ${esc(GAME.currencyShort)}</b>.` + (st.preview ? ` Preview ${esc(GAME.currencyShort)} — sign in with Cornell to keep them.` : "");
    }).catch(() => {});
    if (!touch) requestAnimationFrame(() => layer.querySelector<HTMLButtonElement>('[data-a="play"]')?.focus({ preventScroll: true }));
  }

  async function play() {
    const a = act; if (!a || (state !== "intro" && state !== "results")) return;
    if (a.unavailable?.(val(opts.look), gameNow())) return;
    setState("loading");
    const btn = layer.querySelector<HTMLButtonElement>('[data-a="play"], [data-a="again"]');
    if (btn) { btn.disabled = true; btn.textContent = "Loading…"; }
    timers.forEach(clearTimeout); timers = [];
    finished = false; outcomeP = null; lastOutcome = null;
    const old = run, oldHud = curHud; // keep drawing the last stage behind the card until the new one is ready
    try {
      sess = await wallet.start(a);
      if ((state as State) !== "loading") return;
      const ctx = makeCtx(a, sess.seed);
      const next = await a.start(ctx);
      if (old) { try { old.dispose(); } catch (e) { console.error(e); } }
      if (oldHud && oldHud !== curHud) oldHud.remove();
      run = next;
      if ((state as State) !== "loading") { disposeRun(); return; }
    } catch (e) {
      if (old && run === old) { try { old.dispose(); } catch { /* ignore */ } run = null; }
      hudEl.innerHTML = ""; curHud = null; btnsEl.innerHTML = "";
      console.error(`activity ${a.key} failed to start`, e);
      logError("activity_initialization_failed", { activity_key: a.key });
      setState("intro"); showIntro(a);
      const note = layer.querySelector("[data-note]"); if (note) { note.className = "ga-note is-warn"; note.textContent = "That didn't load. Try again in a moment."; }
      return;
    }
    track("activity_start", { key: a.key });
    logInfo("activity_run_started", { activity_key: a.key });
    layer.innerHTML = "";
    countdown();
  }

  function countdown() {
    setState("count");
    clearInput();
    const steps = ["3", "2", "1", "Go"];
    let i = 0;
    const step = () => {
      if (state !== "count") return;
      if (i >= steps.length) { countEl.innerHTML = ""; return; }
      const s = steps[i++];
      countEl.innerHTML = `<b class="${s === "Go" ? "is-go" : ""}">${s}</b>${act?.goal ? `<p class="ga-count-goal">${esc(act.goal)}</p>` : ""}`;
      if (s === "Go") { sfx.play("go"); setState("play"); startT = performance.now(); timers.push(window.setTimeout(() => { if (countEl.firstChild) countEl.innerHTML = ""; }, 800)); }
      else { sfx.play("count"); timers.push(window.setTimeout(step, 700)); }
    };
    step();
  }

  let pausedFrom: State | null = null;
  function pause() {
    if (state !== "play" && state !== "count") return;
    pausedFrom = state; setState("paused");
    timers.forEach(clearTimeout); timers = []; countEl.innerHTML = "";
    clearInput();
    layer.innerHTML = `<article class="ga-card ga-pause" role="dialog" aria-label="Paused">
      <header class="ga-mast"><span>${esc(shortTitle(act!.title))}</span><span>Paused</span></header>
      <h1 class="ga-h" style="margin-top:18px">Take a breather.</h1>
      <p class="ga-dek">Leaving now ends this run — no ${esc(GAME.currencyShort)} for it.</p>
      <div class="ga-actions"><button type="button" class="ga-primary" data-a="resume">Resume</button><button type="button" data-a="quit">Leave run</button></div>
    </article>`;
    layer.querySelector<HTMLButtonElement>('[data-a="resume"]')!.onclick = () => resume();
    layer.querySelector<HTMLButtonElement>('[data-a="quit"]')!.onclick = () => cancel();
  }
  function resume() {
    if (state !== "paused") return;
    layer.innerHTML = "";
    if (pausedFrom === "count") countdown();
    else { setState("play"); }
  }

  function onFinish(a: Activity, r: ActivityResult) {
    if (finished || a !== act || !sess) return;
    if (state !== "play" && state !== "paused") return;
    finished = true;
    const result: ActivityResult = { ...r, score: Math.max(0, Math.round(r.score)) };
    if (result.score > a.maxScore) console.warn(`${a.key}: score ${result.score} exceeds maxScore ${a.maxScore} (server will reject)`);
    lastResult = result;
    const duration = performance.now() - startT;
    timers.forEach(clearTimeout); timers = []; countEl.innerHTML = "";
    clearInput();
    const s = sess;
    outcomeP = wallet.finish(a, s, result, duration).then((o) => {
      lastOutcome = o;
      track("activity_finish", { key: a.key, score: result.score, passed: result.passed, payout: o.payout, preview: o.preview, rejected: o.rejected });
      logInfo("activity_run_completed", { activity_key: a.key, passed: result.passed, preview: o.preview, outcome: o.rejected ?? "accepted", duration_ms: Math.round(duration) });
      try { if (!localStorage.getItem("gt.first_activity")) { localStorage.setItem("gt.first_activity", a.key); track("first_activity", { key: a.key }); } } catch { /* ignore */ }
      opts.onOutcome?.(a, result, o);
      return o;
    });
    sfx.play(result.passed ? "fanfare" : "bad");
    setState("results"); resultsShownAt = performance.now(); // an in-game Enter (e.g. Dairy Bar "Serve") at the buzzer must not trigger "Play again"
    timers.push(window.setTimeout(() => { if (state === "results" && lastResult === result) showResults(); }, 650));
  }

  function showResults() {
    const a = act!, r = lastResult!;
    resultsShownAt = performance.now();
    const status = r.passed ? (a.key === "swim_test" ? "Passed" : "Finished") : (a.key === "swim_test" ? "Not passed" : "Run over");
    const showDisplay = r.display && r.display.replace(/[,\s]/g, "") !== String(r.score) && r.display.replace(/[,\s]/g, "") !== `${r.score}${a.units}`.replace(/\s/g, "");
    layer.innerHTML = `<article class="ga-card ga-results" role="dialog" aria-label="Results">
      <header class="ga-mast"><span>${esc(GAME.displayName)} · Results</span><span>${esc(today())}</span></header>
      <h1 class="ga-h" style="margin-top:14px">${esc(shortTitle(a.title))} <i>·</i> ${esc(status)}</h1>
      <div class="ga-score"><b class="ga-big" data-score>0</b><span class="ga-units">${esc(a.units)}</span></div>
      ${showDisplay ? `<p class="ga-display">${esc(r.display)}</p>` : ""}
      <div data-pb></div>
      <p class="ga-bestline" data-bestline>${standing?.best != null ? `Your best: <b>${fmt(standing.best)}</b> ${esc(a.units)}` : "First run on record"}</p>
      ${r.stats?.length ? `<dl class="ga-stats">${r.stats.slice(0, 3).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
      <p class="ga-pct" data-pct hidden></p>
      <div class="ga-bux" data-bux><i></i><b>+0</b><span>${esc(GAME.currency)}</span></div>
      <p class="ga-note" data-note>Counting your ${esc(GAME.currencyShort)}…</p>
      <div class="ga-actions"><button type="button" class="ga-primary" data-a="again">Play again</button><button type="button" data-a="share">Share</button><button type="button" class="ga-ghost" data-a="back">Done</button></div>
    </article>`;
    layer.querySelector<HTMLButtonElement>('[data-a="again"]')!.onclick = () => again();
    layer.querySelector<HTMLButtonElement>('[data-a="share"]')!.onclick = () => openShare();
    layer.querySelector<HTMLButtonElement>('[data-a="back"]')!.onclick = () => leave(r);
    const card = layer.firstElementChild;
    // count the score up
    const big = layer.querySelector<HTMLElement>("[data-score]")!, target = r.score, dur = Math.min(1100, 450 + target * 4);
    const t0 = performance.now(); let lastTick = 0;
    const tick = () => {
      if (!big.isConnected) return;
      const now = performance.now(), k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3), v = Math.round(target * e);
      if (big.textContent !== fmt(v)) { big.textContent = fmt(v); if (now - lastTick > 65) { lastTick = now; sfx.play("tick"); } }
      if (k < 1) requestAnimationFrame(tick);
      else { big.classList.add("is-pop"); if (r.passed) sfx.play("cheer"); }
    };
    requestAnimationFrame(tick);
    // then the Bux
    const paint = (o: Outcome) => {
      if (layer.firstElementChild !== card) return;
      const bux = layer.querySelector<HTMLElement>("[data-bux]")!, note = layer.querySelector<HTMLElement>("[data-note]")!, b = bux.querySelector("b")!;
      if (o.newBest) layer.querySelector("[data-pb]")!.innerHTML = `<span class="ga-pb">Personal best</span>`;
      const bl = layer.querySelector<HTMLElement>("[data-bestline]");
      if (bl && o.best != null) bl.innerHTML = o.newBest ? `New best: <b>${fmt(o.best)}</b> ${esc(a.units)}` : `Your best: <b>${fmt(o.best)}</b> ${esc(a.units)}`;
      if (o.rankPct != null && !o.rejected) {
        const pct = layer.querySelector<HTMLElement>("[data-pct]")!;
        const verb = /sec|time/i.test(a.units) || isTimeLike(r.display) ? "Faster" : "Better";
        pct.innerHTML = `${verb} than <b>${Math.round(o.rankPct)}%</b> of Cornell`; pct.hidden = false;
      }
      const msgs: Record<string, string> = {
        implausible_time: "That run didn't pass the referee — no Bux this time.",
        score_ceiling: "That score is off the charts — no Bux this time.",
        hourly_cap: `You've hit this hour's ${GAME.currencyShort} limit here — scores still count.`,
        error: "Couldn't reach the scorekeeper. Your Bux weren't counted.",
      };
      if (o.rejected === "implausible_time" && !r.passed) msgs.implausible_time = "Over too quickly to count — no Bux this time. Give it another go!"; // an honest early fail, not a cheat
      note.innerHTML = o.rejected ? esc(msgs[o.rejected] ?? "This run didn't count.") : o.preview ? `<b>Preview ${esc(GAME.currencyShort)}</b> — sign in with Cornell to keep them.` : o.balance != null ? `Balance: <b>${fmt(o.balance)} ${esc(GAME.currencyShort)}</b>` : "";
      if (o.rejected) note.classList.add("is-warn");
      if (o.payout <= 0) { bux.classList.add("is-zero"); b.textContent = "+0"; return; }
      const t1 = performance.now(), d = 900; let shown = 0;
      const step = () => {
        if (!b.isConnected) return;
        const k = Math.min(1, (performance.now() - t1) / d), v = Math.round(o.payout * (1 - Math.pow(1 - k, 2)));
        if (v !== shown && (v - shown >= Math.max(1, o.payout / 12) || k >= 1)) { shown = v; b.textContent = `+${v}`; sfx.play("coin"); }
        if (k < 1) requestAnimationFrame(step); else { b.textContent = `+${o.payout}`; bux.classList.add("is-pop"); }
      };
      step();
    };
    const wait = Math.max(0, dur + 150);
    outcomeP?.then((o) => setTimeout(() => paint(o), Math.max(0, wait - (performance.now() - t0))));
    if (!touch) requestAnimationFrame(() => layer.querySelector<HTMLButtonElement>('[data-a="again"]')?.focus({ preventScroll: true }));
    if (opts.auto?.afterResults) {
      const nxt = opts.auto.afterResults; opts.auto.afterResults = undefined;
      setTimeout(() => { if (state !== "results") return; if (nxt === "share") openShare(); else if (nxt === "again") again(); else leave(r); }, dur + 1500);
    }
  }

  async function openShare() {
    const a = act, r = lastResult; if (!a || !r) return;
    const btn = layer.querySelector<HTMLButtonElement>('[data-a="share"]'); if (btn) { btn.disabled = true; btn.textContent = "Drawing…"; }
    const o = lastOutcome ?? (outcomeP ? await outcomeP.catch(() => null) : null);
    const inp: ShareInput = { activity: a, result: r, outcome: o, name: playerName(), referral: opts.referral ? val(opts.referral) : null };
    const blob = await drawShareCard(inp);
    if (state !== "results" || lastResult !== r) return;
    if (!blob) { if (btn) { btn.disabled = false; btn.textContent = "Share"; } return; }
    track("activity_share_open", { key: a.key });
    shareSheet(layer, blob, inp, () => showResults());
  }

  function again() { if (state === "results") play(); }

  function disposeRun() {
    timers.forEach(clearTimeout); timers = [];
    (window as unknown as { __act?: unknown }).__act = null;
    if (run) { try { run.dispose(); } catch (e) { console.error(e); } run = null; }
    hudEl.innerHTML = ""; btnsEl.innerHTML = ""; presses.clear(); countEl.innerHTML = "";
  }
  function leave(r: ActivityResult | null) {
    if (state === "idle") return;
    disposeRun();
    layer.innerHTML = "";
    setState("idle");
    act = null; sess = null;
    unmount();
    const res = resolveRun; resolveRun = null;
    res?.(r);
  }
  function cancel() {
    if (state === "idle") return;
    if (act && state !== "intro" && state !== "results") track("activity_cancel", { key: act.key });
    leave(state === "results" ? lastResult : null);
  }

  let lastW = 0, lastH = 0;
  function frame(dt: number) {
    if (!run) return;
    dt = Math.min(0.05, Math.max(0, dt));
    if (state === "play") { try { run.update(dt); } catch (e) { console.error(`${act?.key} update`, e); } }
    const cam = run.camera;
    if (innerWidth !== lastW || innerHeight !== lastH || Math.abs(cam.aspect - innerWidth / innerHeight) > 1e-3) {
      lastW = innerWidth; lastH = innerHeight; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
    }
    if (!run) return; // update() may have finished + disposed
    if (opts.render) opts.render(run.scene, cam, dt);
    else { opts.renderer.setRenderTarget(null); opts.renderer.render(run.scene, cam); }
  }

  return {
    get active() { return !!run && state !== "idle" && state !== "intro"; },
    get busy() { return state !== "idle"; },
    get usesWorld() { return !!run && !!opts.worldStage && run.scene === opts.worldStage.scene; },
    sfx, wallet,
    run: runActivity,
    frame,
    cancel,
  };
}

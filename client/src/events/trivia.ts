import type { Net } from "../net";
import { TRIVIA, TRIVIA_VENUE, nextTriviaStart, type TriviaMsg, type TriviaRow, type TriviaYou } from "../../../shared/trivia";
import { inbox } from "../ui/inbox";
import { track } from "../analytics";

/**
 * Cornell Trivia Night (docs/SPECS.md §13). Nightly at 9 pm (Ithaca time) in Willard Straight Hall. While you're inside
 * the Straight the client tells the server (`trivia_join`, re-sent every few seconds; the server checks the doorway
 * position net.holdAt reports). The server pushes each question to everyone present at once — without its answer —
 * and alone scores answers by its own receipt time. Spectators elsewhere on campus only get toasts.
 * Debug: `?trivia=now` asks the server to start a round within 10 s (refused on production servers).
 */
export interface TriviaHost {
  net: Net;
  toast(text: string, ms?: number): void;
  prompt(text: string | null, act?: () => void): void;
  pay(bux: number, reason: string): void;
  /** Story Mode round: opens (begin) and settles (storyPay) its Bux. Signed in, the server decides the credit (story_trivia activity). */
  storyBegin(): void;
  storyPay(correct: number): void;
  insideFac(): string | null;
}

interface LocalQ { q: string; options: string[]; answer: number; source?: string; cat?: string }
const LOCAL_N = 5, LOCAL_Q_MS = 15_000, LOCAL_REVEAL_MS = 3500, LOCAL_LOBBY_MS = 4000;
let bank: Promise<LocalQ[]> | null = null;
const loadBank = () => (bank ??= fetch("/campus/trivia.json").then((r) => r.json()).then((j) => (j.questions as LocalQ[]).filter((q) => q.options?.length === 4)).catch(() => { bank = null; return []; }));

type View = "none" | "lobby" | "question" | "reveal" | "end";
type RevealMsg = Extract<TriviaMsg, { k: "reveal" }>;
type EndMsg = Extract<TriviaMsg, { k: "end" }>;
type QMsg = Extract<TriviaMsg, { k: "q" }>;

const RING = 2 * Math.PI * 19;
const CSS = `
.gt-tv { position: fixed; z-index: 20; left: 50%; transform: translateX(-50%); top: calc(70px + env(safe-area-inset-top)); width: min(640px, calc(100vw - 24px));
  max-height: calc(100dvh - 70px - env(safe-area-inset-top) - 12px); overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box;
  background: #f3efe7; color: var(--ink, #1e1f1b); border-top: 3px solid var(--red, #b31b1b); border-radius: 4px; padding: 14px 18px 14px;
  box-shadow: 0 18px 50px rgba(0,0,0,.32); font-family: var(--sans); font-size: calc(14px * var(--ts, 1)); line-height: 1.35; pointer-events: auto; transition: opacity .2s ease; }
.gt-tv[hidden] { display: none; }
.gt-tv.is-small { width: min(360px, calc(100vw - 24px)); }
.gt-tv-top { display: flex; align-items: flex-start; gap: 12px; }
.gt-tv-top > div { flex: 1; min-width: 0; }
.gt-tv-k { margin: 0; font-size: calc(max(10.5px, var(--fs-min, 0px)) * var(--ts, 1)); font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: #7b7568; }
.gt-tv-k b { color: var(--red, #b31b1b); font-weight: 600; }
.gt-tv h2 { margin: 4px 0 0; font-family: var(--serif); font-weight: 400; font-size: calc(27px * var(--ts, 1)); line-height: 1.12; letter-spacing: -.01em; text-wrap: balance; }
.gt-tv-ring { flex: none; position: relative; width: 46px; height: 46px; }
.gt-tv-ring svg { width: 46px; height: 46px; transform: rotate(-90deg); }
.gt-tv-ring circle { fill: none; stroke-width: 3; }
.gt-tv-ring .bg { stroke: #e2dccf; } .gt-tv-ring .fg { stroke: var(--red, #b31b1b); stroke-linecap: round; }
.gt-tv-ring span { position: absolute; inset: 0; display: grid; place-items: center; font-size: calc(15px * var(--ts, 1)); font-weight: 600; font-variant-numeric: tabular-nums; }
.gt-tv-opts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 14px 0 0; padding: 0; list-style: none; }
.gt-tv-opt { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 52px; padding: 8px 12px; box-sizing: border-box; text-align: left; cursor: pointer;
  background: #fffdf9; color: inherit; border: 1px solid #d8d1c2; border-radius: 4px; font: 500 calc(14.5px * var(--ts, 1))/1.25 var(--sans); touch-action: manipulation; }
.gt-tv-opt:hover:not(:disabled) { border-color: var(--ink, #1e1f1b); }
.gt-tv-opt:focus-visible { outline: 2px solid var(--red, #b31b1b); outline-offset: 2px; }
.gt-tv-opt kbd { flex: none; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 3px; background: #e9e4d8; font: 600 calc(12px * var(--ts, 1)) var(--sans); color: #5d594f; }
.gt-tv-opt:disabled { cursor: default; }
.gt-tv-opt.is-pick { border-color: var(--ink, #1e1f1b); box-shadow: inset 0 0 0 1px var(--ink, #1e1f1b); }
.gt-tv-opt.is-pick kbd { background: var(--ink, #1e1f1b); color: #f3efe7; }
.gt-tv-opt.is-right { background: #1e1f1b; color: #f3efe7; border-color: #1e1f1b; }
.gt-tv-opt.is-right kbd { background: #f3efe7; color: #1e1f1b; }
.gt-tv-opt.is-wrong { border-color: var(--red, #b31b1b); box-shadow: inset 0 0 0 1px var(--red, #b31b1b); color: var(--red, #b31b1b); }
.gt-tv-opt.is-dim { opacity: .55; }
.gt-tv-foot { margin: 11px 0 0; font-size: calc(13px * var(--ts, 1)); color: #35362f; min-height: 1.35em; }
.gt-tv-foot b { color: var(--red, #b31b1b); font-weight: 600; }
.gt-tv-src { margin: 8px 0 0; font-size: calc(max(11.5px, var(--fs-min, 0px)) * var(--ts, 1)); color: #7b7568; font-style: italic; }
.gt-tv-board { margin: 12px 0 0; border-top: 1px solid var(--ink, #1e1f1b); padding-top: 8px; }
.gt-tv-board h3 { margin: 0 0 4px; font-family: var(--serif); font-weight: 400; font-size: calc(21px * var(--ts, 1)); }
.gt-tv-board ol { list-style: none; margin: 0; padding: 0; font-variant-numeric: tabular-nums; }
.gt-tv-board li { display: grid; grid-template-columns: 2.2ch 1fr auto auto; gap: 10px; padding: 4px 0; border-top: 1px solid #e2dccf; font-size: calc(13.5px * var(--ts, 1)); }
.gt-tv-board li:first-child { border-top: 0; }
.gt-tv-board li.me { font-weight: 600; } .gt-tv-board li.me span:nth-child(2) { color: var(--red, #b31b1b); }
.gt-tv-board li span:nth-child(1) { color: #8a8475; }
.gt-tv-board li span:nth-child(2) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt-tv-board li span:nth-child(3) { color: #8a8475; font-size: calc(12px * var(--ts, 1)); align-self: center; }
.gt-tv-board li span:nth-child(4) { min-width: 4ch; text-align: right; }
.gt-tv-board li.gap { border-top: 1px dashed #cfc7b6; }
.gt-tv-actions { display: flex; justify-content: flex-end; margin-top: 12px; }
.gt-tv-actions button { min-height: 44px; padding: 0 18px; border-radius: 4px; border: 1px solid var(--ink, #1e1f1b); background: var(--ink, #1e1f1b); color: #f3efe7; font: 600 calc(14px * var(--ts, 1)) var(--sans); cursor: pointer; }
.gt-tv-big { margin: 6px 0 0; font-family: var(--serif); font-size: calc(44px * var(--ts, 1)); line-height: 1; font-variant-numeric: tabular-nums; }
@media (max-width: 560px) {
  .gt-tv { top: calc(62px + env(safe-area-inset-top)); max-height: calc(100dvh - 62px - env(safe-area-inset-top) - 10px); padding: 12px 14px; }
  .gt-tv h2 { font-size: calc(22px * var(--ts, 1)); }
  .gt-tv-opts { grid-template-columns: 1fr; gap: 6px; margin-top: 12px; }
  .gt-tv-opt { min-height: 48px; font-size: calc(14px * var(--ts, 1)); }
  .gt-tv-board li { font-size: calc(13px * var(--ts, 1)); padding: 3px 0; }
}
`;

const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { timeZone: TRIVIA.tz, hour: "numeric", minute: "2-digit" });

export class TriviaNight {
  private el: HTMLElement;
  private view: View = "none";
  private present = false;
  private joinT = 0;
  private lastRoom: unknown = null;
  private debugAsked = false;
  private wantDebug: boolean;
  private startLocal = 0; // Date.now() at which the lobby ends (corrected for server clock)
  private q: QMsg | null = null;
  private qDeadline = 0; // performance.now() when the question closes
  private pick: number | null = null;
  private locked = false;
  private reveal: RevealMsg | null = null;
  private end: EndMsg | null = null;
  private endHideAt = 0;
  private visitToast = false;
  private offlineToast = false;
  private ringEl: SVGCircleElement | null = null;
  private secEl: HTMLElement | null = null;
  private lastSec = -1;
  private revealAt = 0;
  private lastSeen = 0;
  /** Story Mode's own round (client-side questions, no server): set while it runs. */
  private local: { qs: LocalQ[]; i: number; score: number; correct: number; timer: number } | null = null;
  private synth = false; // onMsg is handling one of the local round's own messages
  private localAsk = 0; // performance.now() of the last local-round start, so a left-and-returned player isn't spammed

  constructor(private h: TriviaHost) {
    this.wantDebug = new URLSearchParams(location.search).get("trivia") === "now";
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    this.el = document.createElement("section");
    this.el.className = "gt-tv";
    this.el.hidden = true;
    this.el.setAttribute("aria-live", "polite");
    this.el.setAttribute("aria-label", "Trivia Night");
    // Keep taps on the card from reaching the game's camera / joystick handlers.
    for (const ev of ["pointerdown", "touchstart", "wheel"]) this.el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener("click", (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>("[data-c],[data-close]");
      if (!t) return;
      if (t.dataset.close) { this.end = null; this.setView("none"); return; }
      this.answer(Number(t.dataset.c));
    });
    document.body.appendChild(this.el);

    addEventListener("keydown", (e) => {
      if (this.view !== "question" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const m = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
      if (!m) return;
      e.preventDefault();
      this.answer(Number(m[1]) - 1);
    });

    h.net.onTrivia((m) => this.onMsg(m));
    // update() isn't called while an activity runs: drop out (the server stops counting us after ~12 s anyway).
    setInterval(() => {
      if (this.present && performance.now() - this.lastSeen > 1500) { this.present = false; this.h.net.triviaLeave(); this.q = null; this.reveal = null; this.setView("none"); }
    }, 500);
  }

  // ───────────────────────── server events ─────────────────────────
  private onMsg(m: TriviaMsg) {
    if (this.local && !this.synth && (m.k === "lobby" || m.k === "q")) this.stopLocal();
    switch (m.k) {
      case "lobby":
        this.startLocal = Date.now() + (m.startAt - m.now);
        this.end = null;
        if (this.present) this.setView("lobby");
        else this.h.toast(m.debug ? `Trivia Night (test round) starts in Willard Straight in ${Math.round((m.startAt - m.now) / 1000)} s.`
          : `Cornell Trivia Night starts at ${clock(m.startAt)} in Willard Straight Hall. Head over to play.`, 6000);
        if (!this.present && !m.debug) inbox.push({ kind: "event", from: "Trivia Night", text: `Cornell Trivia Night starts at ${clock(m.startAt)} in Willard Straight Hall. Head over to play.`, x: TRIVIA_VENUE.x, z: TRIVIA_VENUE.z });
        break;
      case "status":
        if (m.phase === "lobby") { this.startLocal = Date.now() + (m.startAt - m.now); if (this.present && this.view === "none") this.setView("lobby"); }
        else if (m.phase === "idle" && this.present && !this.visitToast) {
          this.visitToast = true;
          this.h.toast(`Trivia Night is here in the Straight every night at ${clock(m.startAt)}. 10 questions, live leaderboard.`, 5500);
        }
        break;
      case "q":
        if (!this.present) return;
        this.q = m; this.reveal = null; this.pick = null; this.locked = false;
        this.qDeadline = performance.now() + m.ms;
        this.setView("question", true);
        break;
      case "ack":
        if (this.q && m.i === this.q.i) { this.pick = m.choice; this.locked = true; this.renderFoot(); this.renderOpts(); }
        break;
      case "reveal":
        if (!this.present && !m.you) return;
        this.reveal = m;
        if (this.q && this.q.i !== m.i) this.q = null;
        if (!this.present) return;
        this.setView("reveal", true);
        break;
      case "end":
        this.q = null; this.reveal = null;
        if (this.present || m.you) {
          this.end = m; this.endHideAt = performance.now() + 45_000;
          if (this.present) this.setView("end", true);
          else if (m.you) this.h.toast(`Trivia Night final: you finished ${ord(m.you.rank)} of ${m.players} with ${m.you.score} points.`, 6000);
        } else this.setView("none");
        break;
      case "live":
        if (!this.present && m.i === 0) this.h.toast("Cornell Trivia Night is live in Willard Straight Hall. Walk in to join mid-round.", 5000);
        break;
      case "pay":
        this.h.pay(m.bux, "trivia_night");
        this.h.toast(m.place <= 3 ? `Trivia Night · ${ord(m.place)} place · +${m.bux} Bux` : `Trivia Night · thanks for playing · +${m.bux} Bux`, 4500);
        break;
      case "reject":
        if (m.reason === "where") { if (this.present) this.h.toast("The server doesn't place you in Willard Straight yet. Step out and back in.", 3500); }
        else if (m.reason === "late") { if (this.view === "question") this.h.toast("Time's up for that one.", 1500); }
        else if (m.reason === "debug") this.h.toast("Test rounds are disabled on this server.", 3000);
        break;
    }
  }

  private answer(c: number) {
    if (this.view !== "question" || !this.q || this.locked || this.pick !== null || !(c >= 0 && c < 4)) return;
    if (performance.now() > this.qDeadline) return;
    if (this.local) { this.pick = c; this.locked = true; this.localPick(c); this.renderOpts(); this.renderFoot(); return; }
    this.pick = c; // optimistic; the server's ack confirms
    track("trivia_answer_submitted", { question_number: this.q.i + 1, category: this.q.cat ?? "uncategorized" });
    this.h.net.triviaAnswer(this.q.i, c);
    this.renderOpts(); this.renderFoot();
  }

  // ───────────────────────── per frame ─────────────────────────
  update(dt: number) {
    this.lastSeen = performance.now();
    const net = this.h.net;
    const inside = this.h.insideFac() === TRIVIA_VENUE.fac;
    const roomChanged = net.room !== this.lastRoom;
    this.lastRoom = net.room;
    if (net.room && this.wantDebug && (!this.debugAsked || roomChanged)) {
      this.debugAsked = true; net.triviaDebugStart();
    }
    if (inside !== this.present || (inside && roomChanged)) {
      const was = this.present;
      this.present = inside;
      if (inside) {
        this.joinT = 0;
        if (!net.room && !this.offlineToast) { this.offlineToast = true; this.h.toast("Trivia Night needs multiplayer — the server is offline.", 3500); }
      } else if (was) {
        net.triviaLeave();
        this.visitToast = false;
        this.stopLocal();
        if (this.view !== "none") { this.setView("none"); if (this.q || this.reveal) this.h.toast("You left Trivia Night. Walk back into Willard Straight to keep playing.", 3500); }
        this.q = null; this.reveal = null;
      }
    }
    if (this.present && net.room) {
      this.joinT -= dt;
      if (this.joinT <= 0) { this.joinT = 4; net.triviaJoin(); }
    }
    if (this.view === "lobby" || this.view === "question" || this.view === "reveal") this.tickClock();
    if (this.view === "end" && performance.now() > this.endHideAt) { this.end = null; this.setView("none"); }
  }

  // ───────────────────────── Story Mode round ─────────────────────────
  /** Story Mode: start a short client-side round for the player in the Straight now (no-op if they're not there or a round is already showing).
   *  Ends with storyPay(correct), which completes the story's Trivia Night step and pays what the server credits. Server rounds still win if one starts. */
  storyRound() {
    if (!this.present || this.local || this.view !== "none" || performance.now() - this.localAsk < 20_000) return;
    this.localAsk = performance.now();
    void loadBank().then((all) => {
      if (!this.present || this.local || this.view !== "none" || !all.length) return;
      const pool = [...all], qs: LocalQ[] = [];
      while (qs.length < LOCAL_N && pool.length) qs.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      this.local = { qs, i: -1, score: 0, correct: 0, timer: 0 };
      this.h.storyBegin();
      const now = Date.now();
      this.localMsg({ k: "lobby", startAt: now + LOCAL_LOBBY_MS, now, n: qs.length, debug: true });
      this.local.timer = window.setTimeout(() => this.localNext(), LOCAL_LOBBY_MS);
    });
  }
  private localMsg(m: TriviaMsg) { this.synth = true; try { this.onMsg(m); } finally { this.synth = false; } }
  private stopLocal() { if (this.local) { clearTimeout(this.local.timer); this.local = null; } }
  private localYou(right: boolean | null, choice: number | null, gained: number): TriviaYou {
    const L = this.local!; return { rank: 1, score: L.score, correct: L.correct, gained, choice, right };
  }
  private localBoard(): TriviaRow[] { const L = this.local!; return [{ id: this.h.net.sessionId, name: "You", score: L.score, correct: L.correct }]; }
  private localNext() {
    const L = this.local; if (!L || !this.present) return this.stopLocal();
    L.i++;
    if (L.i >= L.qs.length) {
      const you = this.localYou(null, null, 0);
      this.localMsg({ k: "end", board: this.localBoard(), you, players: 1, nextStart: nextTriviaStart() });
      const correct = L.correct; this.stopLocal();
      this.h.toast(`Trivia Night · ${correct} of ${L.qs.length} right. The full round is nightly at ${clock(nextTriviaStart())}.`, 5000);
      this.h.storyPay(correct);
      return;
    }
    const q = L.qs[L.i], now = Date.now();
    this.localMsg({ k: "q", i: L.i, n: L.qs.length, q: q.q, options: q.options, cat: q.cat ?? "", endsAt: now + LOCAL_Q_MS, now, ms: LOCAL_Q_MS, dur: LOCAL_Q_MS });
    L.timer = window.setTimeout(() => this.localReveal(null), LOCAL_Q_MS);
  }
  private localPick(c: number) {
    const L = this.local; if (!L) return;
    clearTimeout(L.timer);
    L.timer = window.setTimeout(() => this.localReveal(c), 600);
  }
  private localReveal(choice: number | null) {
    const L = this.local; if (!L || !this.present) return this.stopLocal();
    const q = L.qs[L.i], right = choice == null ? null : choice === q.answer;
    const gained = right ? TRIVIA.base + Math.round(TRIVIA.speedBonus * Math.max(0, this.qDeadline - performance.now()) / LOCAL_Q_MS) : 0;
    if (right) { L.score += gained; L.correct++; }
    const now = Date.now();
    this.localMsg({ k: "reveal", i: L.i, n: L.qs.length, answer: q.answer, source: q.source ?? "", board: this.localBoard(), you: this.localYou(right, choice, gained), players: 1, nextAt: now + LOCAL_REVEAL_MS, now });
    L.timer = window.setTimeout(() => this.localNext(), LOCAL_REVEAL_MS);
  }

  private secsLeft(): [number, number] {
    if (this.view === "lobby") { const ms = Math.max(0, this.startLocal - Date.now()); return [ms / 1000, Math.min(1, ms / TRIVIA.lobbyMs)]; }
    if (this.view === "question" && this.q) { const ms = Math.max(0, this.qDeadline - performance.now()); return [ms / 1000, ms / this.q.dur]; }
    if (this.view === "reveal" && this.reveal) { const d = this.reveal.nextAt - this.reveal.now, ms = Math.max(0, d - (performance.now() - this.revealAt)); return [ms / 1000, d > 0 ? ms / d : 0]; }
    return [0, 0];
  }

  private tickClock() {
    const [s, frac] = this.secsLeft();
    if (this.ringEl) this.ringEl.style.strokeDashoffset = String((RING * (1 - Math.max(0, Math.min(1, frac)))).toFixed(1));
    const sec = Math.ceil(s);
    if (sec !== this.lastSec && this.secEl) {
      this.lastSec = sec;
      this.secEl.textContent = this.view === "lobby" && sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : String(sec);
      if (this.view === "lobby") { const big = this.el.querySelector(".gt-tv-big"); if (big) big.textContent = this.secEl.textContent; }
    }
    if (this.view === "question" && s <= 0 && !this.locked && this.pick === null) this.renderFoot();
  }

  // ───────────────────────── DOM ─────────────────────────
  private setView(v: View, force = false) {
    if (v === this.view && !force) return;
    this.view = v;
    document.body.classList.toggle("gt-trivia-q", v === "question"); // 1–4 answer trivia now (challenge/index.ts leaves them alone)
    this.lastSec = -1;
    if (v === "reveal") this.revealAt = performance.now();
    this.el.hidden = v === "none";
    this.el.classList.toggle("is-small", v === "lobby");
    if (v === "none") { this.el.innerHTML = ""; this.ringEl = null; this.secEl = null; return; }
    this.render();
  }

  private ring() {
    return `<div class="gt-tv-ring" aria-hidden="true"><svg viewBox="0 0 46 46"><circle class="bg" cx="23" cy="23" r="19"/><circle class="fg" cx="23" cy="23" r="19" stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="0"/></svg><span></span></div>`;
  }

  private render() {
    const v = this.view;
    let html = "";
    if (v === "lobby") {
      html = `<div class="gt-tv-top"><div><p class="gt-tv-k">${esc(TRIVIA_VENUE.name)} · <b>Trivia Night</b></p>
        <h2>Starting soon</h2><p class="gt-tv-big"></p></div>${this.ring()}</div>
        <p class="gt-tv-foot">10 questions about Cornell, 15 seconds each. Faster right answers score more. Stay in the Straight to play.</p>`;
    } else if ((v === "question" || v === "reveal") && this.q) {
      const q = this.q, r = this.reveal;
      html = `<div class="gt-tv-top"><div><p class="gt-tv-k">Trivia Night · <b>Q ${q.i + 1} of ${q.n}</b>${q.cat ? ` · ${esc(q.cat)}` : ""}</p>
        <h2>${esc(q.q)}</h2></div>${this.ring()}</div>
        <ul class="gt-tv-opts"></ul><p class="gt-tv-foot"></p>
        ${r ? `<p class="gt-tv-src">Source: ${esc(r.source || "Gorge Town campus data")}</p>${this.boardHtml(r.board, r.you, r.players, "Leaderboard")}` : ""}`;
    } else if (v === "reveal" && this.reveal) {
      // joined between question and reveal: no question text, just the board
      const r = this.reveal;
      html = `<div class="gt-tv-top"><div><p class="gt-tv-k">Trivia Night · <b>Q ${r.i + 1} of ${r.n}</b></p><h2>Next question coming up</h2></div>${this.ring()}</div>
        ${this.boardHtml(r.board, r.you, r.players, "Leaderboard")}`;
    } else if (v === "end" && this.end) {
      const e = this.end, y = e.you;
      html = `<p class="gt-tv-k">${esc(TRIVIA_VENUE.name)} · <b>Trivia Night</b></p>
        <h2>${y ? `You finished ${ord(y.rank)} of ${e.players}` : "Final standings"}</h2>
        <p class="gt-tv-foot">${y ? `${y.score} points · ${y.correct} of 10 right. ` : ""}Top three win 60, 40 and 25 Bux; everyone with a right answer gets 10. Next round ${esc(clock(e.nextStart))} tomorrow.</p>
        ${this.boardHtml(e.board, y, e.players, "Final standings")}
        <div class="gt-tv-actions"><button type="button" data-close="1">Close</button></div>`;
    }
    this.el.innerHTML = html;
    this.ringEl = this.el.querySelector(".gt-tv-ring .fg");
    this.secEl = this.el.querySelector(".gt-tv-ring span");
    this.renderOpts(); this.renderFoot(); this.tickClock();
  }

  private renderOpts() {
    const ul = this.el.querySelector(".gt-tv-opts");
    if (!ul || !this.q) return;
    const r = this.view === "reveal" ? this.reveal : null;
    const mine = r?.you?.choice ?? this.pick;
    const closed = !!r || this.locked || this.pick !== null;
    ul.innerHTML = this.q.options.map((o, i) => {
      const cls = r ? (i === r.answer ? "is-right" : i === mine ? "is-wrong" : "is-dim") : i === mine ? "is-pick" : "";
      return `<li><button type="button" class="gt-tv-opt ${cls}" data-c="${i}" ${closed ? "disabled" : ""} aria-label="Answer ${i + 1}: ${esc(o)}"><kbd>${i + 1}</kbd><span>${esc(o)}</span></button></li>`;
    }).join("");
  }

  private renderFoot() {
    const f = this.el.querySelector(".gt-tv-foot");
    if (!f || this.view === "lobby" || this.view === "end") return;
    const r = this.reveal, y: TriviaYou | null | undefined = r?.you;
    let t: string;
    if (this.view === "reveal" && r) {
      t = y?.right ? `<b>Right · +${y.gained}</b> · ${y.score} pts · ${ord(y.rank)} of ${r.players}`
        : y?.choice != null ? `Not quite · ${y.score} pts · ${ord(y.rank)} of ${r.players}`
        : y ? `No answer · ${y.score} pts · ${ord(y.rank)} of ${r.players}` : `${r.players} playing`;
      if (r.i + 1 >= r.n) t += " · final results next";
    } else if (this.locked) t = "Locked in. Answer revealed when the clock runs out.";
    else if (this.pick !== null) t = "Sending…";
    else if (this.qDeadline < performance.now()) t = "Time's up.";
    else t = `Tap an answer${matchMedia("(pointer: fine)").matches ? " or press 1–4" : ""}. Quicker right answers score up to ${TRIVIA.base + TRIVIA.speedBonus}.`;
    f.innerHTML = t;
  }

  private boardHtml(rows: TriviaRow[], you: TriviaYou | null | undefined, players: number, title: string) {
    const me = this.h.net.sessionId;
    const li = (r: TriviaRow, rank: number) => `<li class="${r.id === me ? "me" : ""}"><span>${rank}</span><span>${esc(r.id === me ? "You" : r.name)}</span><span>${r.correct}✓</span><span>${r.score}</span></li>`;
    let body = rows.map((r, k) => li(r, k + 1)).join("");
    if (you && !rows.some((r) => r.id === me)) body += `<li class="me gap"><span>${you.rank}</span><span>You</span><span>${you.correct}✓</span><span>${you.score}</span></li>`;
    if (!rows.length) body = `<li><span></span><span>No players yet.</span><span></span><span></span></li>`;
    return `<div class="gt-tv-board"><h3>${esc(title)}${players > rows.length ? ` <span class="gt-tv-k">top 10 of ${players}</span>` : ""}</h3><ol>${body}</ol></div>`;
  }
}

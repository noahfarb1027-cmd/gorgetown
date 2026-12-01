import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { Client, Room } from "colyseus";
import {
  TRIVIA, inTriviaVenue, nextTriviaStart, nyDate,
  type TriviaMsg, type TriviaRow, type TriviaYou, type TriviaAnswerMsg, type TriviaDebugMsg,
} from "../../shared/trivia.js";
import { awardTrivia, type Identity } from "./auth.js";

/**
 * Server-authoritative Cornell Trivia Night (docs/SPECS.md §13). Nightly at 21:00 America/New_York in Willard Straight
 * Hall: a 5-minute lobby countdown, then 10 questions (15 s each + 5 s reveal) pushed to every present player at once.
 * Clients only send `trivia_join` (while inside the Straight) and `trivia_answer {i, choice}`; the server timestamps
 * receipt, scores, keeps the leaderboard and pays out. Questions go out without their answer, options shuffled.
 */
interface PlayerPos { name: string; x: number; z: number }
interface Q { q: string; options: string[]; answer: number; source: string; cat?: string }
interface Live { q: Q; options: string[]; answer: number; t0: number; endsAt: number }
interface Score { name: string; score: number; correct: number; ms: number; answers: Map<number, { choice: number; gained: number }> }
type Phase = "idle" | "lobby" | "question" | "reveal" | "done";

export const TRIVIA_DEBUG = process.env.TRIVIA_DEBUG === "1" || process.env.NODE_ENV !== "production";

let BANK: Q[] | null = null;
function bank(): Q[] {
  if (BANK) return BANK;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const cands = [
    process.env.TRIVIA_FILE,
    path.resolve(here, "../../client/public/campus/trivia.json"),
    path.resolve(here, "../../../client/public/campus/trivia.json"), // dist/server/src
    path.resolve(process.cwd(), "../client/public/campus/trivia.json"),
    path.resolve(process.cwd(), "client/public/campus/trivia.json"),
  ].filter(Boolean) as string[];
  for (const f of cands) {
    if (!existsSync(f)) continue;
    try {
      const raw = JSON.parse(readFileSync(f, "utf8")) as { questions: Q[] };
      BANK = raw.questions.filter((q) => q && typeof q.q === "string" && Array.isArray(q.options) && q.options.length === 4 && q.answer >= 0 && q.answer < 4);
      console.log(`[trivia] ${BANK.length} questions from ${f}`);
      return BANK;
    } catch (e) { console.error(`[trivia] bad ${f}`, e); }
  }
  console.error("[trivia] trivia.json not found; Trivia Night disabled");
  return (BANK = []);
}

const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const clamp = (v: unknown, lo: number, hi: number, d: number) => (finite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export class TriviaSim {
  private phase: Phase = "idle";
  private startAt = nextTriviaStart();
  private debug = false;
  private night = "";
  private cfg = { n: TRIVIA.questions as number, questionMs: TRIVIA.questionMs as number, revealMs: TRIVIA.revealMs as number };
  private set: Q[] = [];
  private i = -1;
  private live: Live | null = null;
  private phaseEnds = 0;
  private scores = new Map<string, Score>();
  private present = new Map<string, number>(); // sessionId → last trivia_join
  private ranNight = new Set<string>(); // NY dates whose scheduled round already ran in this room
  private paid = new Set<string>(); // `${night}|${identity}` (DB enforces too for signed-in)
  private recent: Q[] = []; // avoid repeats across nights

  constructor(private room: Room, private players: () => Map<string, PlayerPos>) {
    room.clock.setInterval(() => this.tick(), 250);
    room.onMessage("trivia_join", (c: Client) => this.onJoin(c));
    room.onMessage("trivia_leave", (c: Client) => { this.present.delete(c.sessionId); });
    room.onMessage("trivia_answer", (c: Client, m: TriviaAnswerMsg) => this.onAnswer(c, m));
    room.onMessage("trivia_debug", (c: Client, m: TriviaDebugMsg) => this.onDebug(c, m));
    room.onMessage("trivia_status", (c: Client) => this.sendStatus(c));
  }

  // ───────────────────────── presence ─────────────────────────
  private inVenue(id: string) {
    const p = this.players().get(id);
    return !!p && inTriviaVenue(p.x, p.z);
  }
  isPresent(id: string, now = Date.now()) {
    return now - (this.present.get(id) ?? 0) < TRIVIA.presenceMs && this.inVenue(id);
  }
  private presentClients(now = Date.now()) { return this.room.clients.filter((c) => this.isPresent(c.sessionId, now)); }

  private onJoin(c: Client) {
    if (!this.inVenue(c.sessionId)) { this.present.delete(c.sessionId); return this.reject(c, "where"); }
    const first = !this.present.has(c.sessionId);
    this.present.set(c.sessionId, Date.now());
    if (!first) return;
    this.sendStatus(c);
    if (this.phase === "question" && this.live) c.send("trivia", this.qMsg());
    if (this.phase === "question" || this.phase === "reveal") this.score(c.sessionId); // shows up on the board
  }

  private sendStatus(c: Client) {
    const now = Date.now();
    const phase = this.phase === "idle" || this.phase === "done" ? "idle" : this.phase === "lobby" ? "lobby" : "live";
    c.send("trivia", { k: "status", phase, startAt: this.phase === "done" ? nextTriviaStart(now + 60_000) : this.startAt, now, present: this.isPresent(c.sessionId, now) } satisfies TriviaMsg);
  }

  // ───────────────────────── schedule ─────────────────────────
  private tick() {
    const now = Date.now();
    if (this.phase === "idle" || this.phase === "done") {
      if (this.phase === "done" && now < this.phaseEnds) return;
      if (this.phase === "done") this.phase = "idle";
      if (!this.debug && now > this.startAt + 60_000) this.startAt = nextTriviaStart(now); // missed (server was down)
      if (now >= this.startAt - TRIVIA.lobbyMs && !this.ranNight.has(nyDate(this.startAt))) this.openLobby(false);
      return;
    }
    if (now < this.phaseEnds) return;
    if (this.phase === "lobby") this.ask(0);
    else if (this.phase === "question") this.reveal();
    else if (this.phase === "reveal") { if (this.i + 1 < this.set.length) this.ask(this.i + 1); else this.finish(); }
  }

  private openLobby(debug: boolean) {
    if (!bank().length) return;
    this.phase = "lobby";
    this.debug = debug;
    this.night = nyDate(debug ? Date.now() : this.startAt);
    if (!debug) { this.ranNight.add(this.night); this.cfg = { n: TRIVIA.questions, questionMs: TRIVIA.questionMs, revealMs: TRIVIA.revealMs }; }
    this.phaseEnds = this.startAt;
    this.scores.clear();
    this.i = -1; this.live = null;
    // Pick n questions, preferring ones not asked in the last few nights.
    const avoid = new Set(this.recent.map((q) => q.q));
    const pool = shuffle(bank().filter((q) => !avoid.has(q.q)));
    this.set = (pool.length >= this.cfg.n ? pool : shuffle([...bank()])).slice(0, this.cfg.n);
    this.recent = [...this.recent, ...this.set].slice(-60);
    this.room.broadcast("trivia", { k: "lobby", startAt: this.startAt, now: Date.now(), n: this.set.length, debug } satisfies TriviaMsg);
    console.log(`[trivia] lobby open (${debug ? "debug" : this.night}), starts ${new Date(this.startAt).toISOString()}, ${this.set.length} q`);
  }

  private onDebug(c: Client, m: TriviaDebugMsg) {
    if (!TRIVIA_DEBUG) return this.reject(c, "debug");
    if (this.phase !== "idle" && this.phase !== "done") return this.sendStatus(c); // already running
    this.cfg = {
      n: Math.round(clamp(m?.n, 1, TRIVIA.questions, TRIVIA.questions)),
      questionMs: clamp(m?.questionMs, 1000, TRIVIA.questionMs, TRIVIA.questionMs),
      revealMs: clamp(m?.revealMs, 500, TRIVIA.revealMs, TRIVIA.revealMs),
    };
    this.startAt = Date.now() + clamp(m?.leadMs, 300, 10_000, TRIVIA.debugLeadMs);
    this.openLobby(true);
  }

  // ───────────────────────── rounds ─────────────────────────
  private qMsg(): TriviaMsg {
    const L = this.live!, now = Date.now();
    return { k: "q", i: this.i, n: this.set.length, q: L.q.q, options: L.options, cat: L.q.cat ?? "", endsAt: L.endsAt, now, ms: Math.max(0, L.endsAt - now), dur: this.cfg.questionMs };
  }

  private ask(i: number) {
    this.i = i;
    const q = this.set[i];
    const order = shuffle([0, 1, 2, 3]);
    const t0 = Date.now();
    this.live = { q, options: order.map((k) => q.options[k]), answer: order.indexOf(q.answer), t0, endsAt: t0 + this.cfg.questionMs };
    this.phase = "question";
    this.phaseEnds = this.live.endsAt;
    const msg = this.qMsg();
    for (const c of this.presentClients(t0)) { this.score(c.sessionId); c.send("trivia", msg); }
    for (const c of this.room.clients) if (!this.isPresent(c.sessionId, t0)) c.send("trivia", { k: "live", i, n: this.set.length } satisfies TriviaMsg);
  }

  private onAnswer(c: Client, m: TriviaAnswerMsg) {
    const now = Date.now(); // server receipt time is the only clock that counts
    if (!m || !finite(m.i) || !finite(m.choice) || m.choice < 0 || m.choice > 3 || (m.choice | 0) !== m.choice) return this.reject(c, "bad");
    if (this.phase !== "question" || !this.live || m.i !== this.i) return this.reject(c, "late");
    if (!this.isPresent(c.sessionId, now)) return this.reject(c, "where");
    const s = this.score(c.sessionId);
    if (s.answers.has(this.i)) return this.reject(c, "dup");
    const L = this.live, dt = now - L.t0;
    if (dt > this.cfg.questionMs) return this.reject(c, "late");
    let gained = 0;
    if (m.choice === L.answer) {
      gained = TRIVIA.base + Math.round(TRIVIA.speedBonus * Math.max(0, 1 - dt / this.cfg.questionMs));
      s.correct++; s.ms += dt;
    }
    s.score += gained;
    s.answers.set(this.i, { choice: m.choice, gained });
    c.send("trivia", { k: "ack", i: this.i, choice: m.choice } satisfies TriviaMsg);
  }

  private reveal() {
    const L = this.live!;
    this.phase = "reveal";
    const now = Date.now();
    this.phaseEnds = now + this.cfg.revealMs;
    const rows = this.ranked(), board = this.top(rows);
    for (const c of this.room.clients) {
      if (!this.isPresent(c.sessionId, now) && !this.scores.has(c.sessionId)) continue;
      c.send("trivia", {
        k: "reveal", i: this.i, n: this.set.length, answer: L.answer, source: L.q.source ?? "", board, you: this.you(c.sessionId, rows),
        players: rows.length, nextAt: this.phaseEnds, now,
      } satisfies TriviaMsg);
    }
  }

  private finish() {
    this.phase = "done";
    this.live = null;
    this.phaseEnds = Date.now() + 2000;
    const rows = this.ranked(), board = this.top(rows), nextStart = nextTriviaStart(Date.now() + 60_000);
    for (const c of this.room.clients) {
      c.send("trivia", { k: "end", board, you: this.scores.has(c.sessionId) ? this.you(c.sessionId, rows) : null, players: rows.length, nextStart } satisfies TriviaMsg);
    }
    console.log(`[trivia] done: ${board.slice(0, 3).map((r) => `${r.name} ${r.score}`).join(", ") || "no players"}`);
    this.payout(rows);
    if (this.debug) { this.debug = false; this.startAt = nextTriviaStart(); }
  }

  /** Top 3 (with ≥ 1 correct) get 60/40/25 Bux; everyone else with ≥ 1 correct gets 10. Once per identity per night. */
  private payout(rows: (TriviaRow & { ms: number })[]) {
    let place = 0;
    for (const r of rows) {
      if (r.correct < 1) continue;
      const c = this.room.clients.find((x) => x.sessionId === r.id);
      const id = c?.auth as Identity | undefined;
      const key = `${this.night}|${id?.userId || `guest:${r.id}`}`;
      if (this.paid.has(key)) continue; // same account in two tabs, or a second (debug) round tonight
      const bux = place < TRIVIA.pay.length ? TRIVIA.pay[place] : TRIVIA.payCorrect;
      const p = ++place;
      this.paid.add(key);
      if (!c) continue; // left before the end: no payout
      if (id?.userId) {
        awardTrivia(id.userId, bux, this.night).then((bal) => { if (bal !== null) c.send("trivia", { k: "pay", bux, guest: false, place: p } satisfies TriviaMsg); }).catch(() => {});
      } else {
        c.send("trivia", { k: "pay", bux, guest: true, place: p } satisfies TriviaMsg); // open world (anonymous): client credits its local preview wallet
      }
    }
  }

  // ───────────────────────── scores ─────────────────────────
  private score(id: string): Score {
    let s = this.scores.get(id);
    const name = this.players().get(id)?.name ?? s?.name ?? "Player";
    if (!s) this.scores.set(id, (s = { name, score: 0, correct: 0, ms: 0, answers: new Map() }));
    s.name = name;
    return s;
  }
  private ranked() {
    return [...this.scores.entries()]
      .map(([id, s]) => ({ id, name: s.name, score: s.score, correct: s.correct, ms: s.ms }))
      .sort((a, b) => b.score - a.score || b.correct - a.correct || a.ms - b.ms || a.name.localeCompare(b.name));
  }
  private top(rows: (TriviaRow & { ms: number })[]): TriviaRow[] { return rows.slice(0, 10).map(({ id, name, score, correct }) => ({ id, name, score, correct })); }
  private you(id: string, rows: (TriviaRow & { ms: number })[]): TriviaYou | null {
    const k = rows.findIndex((r) => r.id === id);
    if (k < 0) return null;
    const s = this.scores.get(id)!, a = this.i >= 0 ? s.answers.get(this.i) : undefined;
    return { rank: k + 1, score: s.score, correct: s.correct, gained: a?.gained ?? 0, choice: a ? a.choice : null, right: a ? a.gained > 0 : null };
  }

  private reject(c: Client, reason: Extract<TriviaMsg, { k: "reject" }>["reason"]) { c.send("trivia", { k: "reject", reason } satisfies TriviaMsg); }

  leave(id: string) {
    this.present.delete(id);
    // keep their score row until the round ends (no payout if gone), but drop it from the board if they never scored
    const s = this.scores.get(id);
    if (s && s.score === 0) this.scores.delete(id);
  }
}


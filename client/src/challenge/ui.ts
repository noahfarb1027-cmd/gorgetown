/**
 * Challenges UI (docs/REFERENCE_SSIM.md §e) — our own editorial look (docs/ART_DIRECTION.md: paper, ink, Cornell red,
 * serif headings): the "T Challenge …" pill, the game picker, the invite card with its ring timer, the in-game strip,
 * edge-of-screen markers, the rock-paper-scissors pad and the results board. Pure DOM; index.ts drives it.
 */
import { CH_GAMES, type ChGame, type ChRow, type RpsMove } from "../../../shared/challenge";
import { keepClearOfMinimap, labelUnderCard, labelHalfW } from "../ui/clear";
import { keymap } from "../input/keymap";

const CSS = `
.gt-ch-pill { position: fixed; left: 50%; bottom: calc(132px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 35;
  display: flex; align-items: center; gap: 8px; padding: 7px 14px 7px 8px; border: 0; border-radius: 999px; cursor: pointer;
  background: #f3efe7; color: var(--ink, #1e1f1b); font: 500 calc(14px * var(--ts, 1)) var(--sans, system-ui); box-shadow: 0 8px 26px rgba(0,0,0,.28); }
.gt-ch-pill[hidden], .gt-ch-pick[hidden], .gt-ch-inv[hidden], .gt-ch-strip[hidden], .gt-ch-res[hidden], .gt-ch-rps[hidden], .gt-ch-mk[hidden] { display: none; }
.gt-ch-pill kbd, .gt-ch kbd { display: inline-grid; place-items: center; min-width: 22px; height: 22px; padding: 0 5px; border-radius: 4px;
  background: var(--ink, #1e1f1b); color: #f3efe7; font: 600 calc(12px * var(--ts, 1)) var(--sans, system-ui); }
.gt-ch-pill b { color: var(--red, #b31b1b); font-weight: 600; }
.is-touch-ch .gt-ch-pill kbd { display: none; }
.gt-ch-card { position: fixed; z-index: 40; background: #f3efe7; color: var(--ink, #1e1f1b); border-top: 3px solid var(--red, #b31b1b); border-radius: 4px;
  box-shadow: 0 18px 50px rgba(0,0,0,.32); font: calc(14px * var(--ts, 1))/1.35 var(--sans, system-ui); padding: 14px 16px 12px; width: min(330px, calc(100vw - 32px)); }
.gt-ch-card .k { margin: 0; font-size: calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)); font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: #7b7568; }
.gt-ch-card h3 { margin: 3px 0 4px; font: 400 calc(24px * var(--ts, 1))/1.08 var(--serif, Georgia, serif); letter-spacing: -.01em; }
.gt-ch-card p.r { margin: 0 0 10px; color: #5d594f; font-size: calc(13px * var(--ts, 1)); }
.gt-ch-row { display: flex; gap: 8px; flex-wrap: wrap; }
.gt-ch-card button { font: 600 calc(14px * var(--ts, 1)) var(--sans, system-ui); border-radius: 4px; padding: 9px 14px; cursor: pointer; border: 1px solid #cfc8b8; background: #fff; color: inherit;
  display: inline-flex; align-items: center; gap: 8px; }
.gt-ch-card button.go { background: var(--red, #b31b1b); border-color: var(--red, #b31b1b); color: #fff; }
.gt-ch-card button.go kbd { background: #fff; color: var(--red, #b31b1b); }
.gt-ch-card .links { display: flex; gap: 14px; margin-top: 9px; font-size: calc(12px * var(--ts, 1)); }
.gt-ch-card .links a { color: #6b665a; text-decoration: underline; cursor: pointer; }
.gt-ch-pick { left: 50%; bottom: calc(180px + env(safe-area-inset-bottom)); transform: translateX(-50%); }
.gt-ch-pick ol { list-style: none; margin: 8px 0 6px; padding: 0; display: grid; gap: 6px; }
.gt-ch-pick li button { width: 100%; justify-content: flex-start; text-align: left; }
.gt-ch-pick li button span { display: block; font-weight: 400; font-size: calc(12px * var(--ts, 1)); color: #6b665a; }
.gt-ch-pick label { font-size: calc(12.5px * var(--ts, 1)); color: #5d594f; display: flex; gap: 6px; align-items: center; }
.gt-ch-inv { right: max(16px, env(safe-area-inset-right)); top: calc(114px + env(safe-area-inset-top)); }
.gt-ch-bar { height: 4px; background: #e2dccf; border-radius: 2px; overflow: hidden; margin: 2px 0 12px; }
.gt-ch-bar i { display: block; height: 100%; width: 100%; background: var(--red, #b31b1b); transform-origin: left; }
.gt-ch-strip { position: fixed; left: 50%; top: calc(72px + env(safe-area-inset-top)); transform: translateX(-50%); z-index: 30; text-align: center; pointer-events: none;
  background: #f3efe7; color: var(--ink, #1e1f1b); border-radius: 4px; padding: 8px 18px 9px; box-shadow: 0 12px 36px rgba(0,0,0,.28); font: calc(13px * var(--ts, 1)) var(--sans, system-ui); min-width: 220px; }
.gt-ch-strip h4 { margin: 0; font: 400 calc(26px * var(--ts, 1))/1.05 var(--serif, Georgia, serif); }
.gt-ch-strip.it h4 { color: var(--red, #b31b1b); }
.gt-ch-strip p { margin: 3px 0 0; color: #5d594f; font-variant-numeric: tabular-nums; }
.gt-ch-strip .quit { pointer-events: auto; margin-top: 6px; font: 500 calc(max(11.5px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans, system-ui); background: none; border: 0; color: #7b7568; text-decoration: underline; cursor: pointer; }
.gt-ch-strip .hold { height: 3px; background: #e2dccf; margin-top: 4px; } .gt-ch-strip .hold i { display: block; height: 100%; width: 0; background: var(--ink, #1e1f1b); }
.gt-ch-big { position: fixed; left: 50%; top: 38%; transform: translate(-50%, -50%); z-index: 30; pointer-events: none; font: 400 calc(64px * var(--ts, 1))/1 var(--serif, Georgia, serif);
  color: #fff; text-shadow: 0 4px 24px rgba(0,0,0,.45); transition: opacity .25s ease; }
.gt-ch-mk { position: fixed; left: 0; top: 0; z-index: 30; pointer-events: none; transform: translate(-50%, -50%); text-align: center; font: 600 calc(12px * var(--ts, 1)) var(--sans, system-ui);
  color: #fff; text-shadow: 0 1px 4px rgba(0,0,0,.6); white-space: nowrap; }
.gt-ch-mk i { display: block; width: 0; height: 0; margin: 0 auto 2px; border-left: 9px solid transparent; border-right: 9px solid transparent; border-top: 14px solid #f3efe7;
  filter: drop-shadow(0 1px 3px rgba(0,0,0,.5)); }
.gt-ch-mk.it i { border-top-color: var(--red, #b31b1b); } .gt-ch-mk.it b { color: #ffd7d2; }
.gt-ch-mk.pin i { border-top-color: #e8b34a; }
.gt-ch-mk { transition: opacity .15s ease; } .gt-ch-mk.is-under { opacity: 0; }
.gt-ch-mk.edge i { transform: rotate(var(--a, 0deg)); }
.gt-ch-rps { left: 50%; bottom: calc(110px + env(safe-area-inset-bottom)); transform: translateX(-50%); text-align: center; }
.gt-ch-rps .row { justify-content: center; }
.gt-ch-rps button { font-size: calc(15px * var(--ts, 1)); min-width: 88px; justify-content: center; flex-direction: column; gap: 4px; }
.gt-ch-rps button.on { outline: 3px solid var(--red, #b31b1b); }
.gt-ch-rps .reveal { font: 400 calc(20px * var(--ts, 1)) var(--serif, Georgia, serif); margin: 4px 0 8px; min-height: 26px; }
.gt-ch-res { left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(360px, calc(100vw - 32px)); }
.gt-ch-res ol { list-style: none; margin: 8px 0 8px; padding: 0; font-variant-numeric: tabular-nums; }
.gt-ch-res li { display: grid; grid-template-columns: 22px 1fr auto; gap: 8px; padding: 6px 0; border-top: 1px solid #e2dccf; }
.gt-ch-res li.me { font-weight: 600; } .gt-ch-res li span:last-child { color: #5d594f; }
.gt-ch-res .pay { margin: 2px 0 12px; font-size: calc(13px * var(--ts, 1)); color: #35362f; } .gt-ch-res .pay b { color: var(--red, #b31b1b); }
@media (max-width: 560px) { .gt-ch-inv { left: 16px; right: 16px; width: auto; top: calc(84px + env(safe-area-inset-top)); } .gt-ch-big { font-size: calc(46px * var(--ts, 1)); } .gt-ch-strip h4 { font-size: calc(22px * var(--ts, 1)); } }
`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
function make<T extends HTMLElement = HTMLElement>(tag: string, cls: string, html = ""): T {
  const e = document.createElement(tag) as T; e.className = cls; if (html) e.innerHTML = html; e.hidden = true; document.body.appendChild(e); return e;
}
export const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

export const RPS_LABEL: Record<RpsMove, string> = { rock: "Rock", paper: "Paper", scissors: "Scissors" };
const RPS_ICON: Record<RpsMove, string> = { rock: "✊", paper: "✋", scissors: "✌" };

export class ChallengeUI {
  pill = make<HTMLButtonElement>("button", "gt-ch gt-ch-pill");
  pick = make("div", "gt-ch gt-ch-card gt-ch-pick");
  inv = make("div", "gt-ch gt-ch-card gt-ch-inv");
  strip = make("div", "gt-ch gt-ch-strip");
  big = make("div", "gt-ch-big");
  rps = make("div", "gt-ch gt-ch-card gt-ch-rps");
  res = make("div", "gt-ch gt-ch-card gt-ch-res");
  mkOpp = make("div", "gt-ch-mk", "<i></i><b></b>");
  mkPin = make("div", "gt-ch-mk pin", "<i></i><b></b>");
  private bigT = 0;

  constructor(touch: boolean) {
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    if (touch) document.body.classList.add("is-touch-ch");
    this.pill.type = "button";
    for (const e of [this.inv, this.strip]) keepClearOfMinimap(e); // top cards: never over the minimap (ui/clear.ts)
    this.inv.setAttribute("role", "alertdialog"); this.res.setAttribute("role", "dialog"); this.strip.setAttribute("aria-live", "polite");
  }

  showPill(name: string | null) {
    if (!name) { this.pill.hidden = true; return; }
    const html = `${keymap.kbd("challenge")}Challenge <b>${esc(name)}</b>`;
    if (this.pill.innerHTML !== html) this.pill.innerHTML = html;
    this.pill.hidden = false;
  }

  showPicker(name: string, blocked: number, choose: (g: ChGame, wheels: boolean) => void, close: () => void, unblock: () => void) {
    const games: ChGame[] = ["tag", "race", "rps"];
    this.pick.innerHTML = `<p class="k">Challenge</p><h3>${esc(name)}</h3>
      <ol>${games.map((g, i) => `<li><button type="button" data-g="${g}"><kbd>${i + 1}</kbd><div>${esc(CH_GAMES[g].title)}<span>${esc(CH_GAMES[g].rules)}</span></div></button></li>`).join("")}</ol>
      <label><input type="checkbox" data-w> Scooters allowed in the race</label>
      <div class="links"><a data-x>Cancel (Esc)</a>${blocked ? `<a data-u>Unblock ${blocked} player${blocked > 1 ? "s" : ""}</a>` : ""}</div>`;
    const wheels = () => !!this.pick.querySelector<HTMLInputElement>("[data-w]")?.checked;
    this.pick.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) => (b.onclick = () => choose(b.dataset.g as ChGame, wheels())));
    this.pick.querySelector<HTMLElement>("[data-x]")!.onclick = close;
    const u = this.pick.querySelector<HTMLElement>("[data-u]"); if (u) u.onclick = () => { unblock(); close(); };
    this.pick.hidden = false;
    return wheels;
  }
  hidePicker() { this.pick.hidden = true; }

  showInvite(o: { from: string; game: ChGame; wheels: boolean; ms: number }, act: { yes(): void; no(): void; snooze(): void; block(): void }) {
    const g = CH_GAMES[o.game];
    this.inv.innerHTML = `<p class="k">Challenge</p><h3>${esc(o.from)} challenges you to ${esc(g.verb)}</h3>
      <p class="r">${esc(g.rules)}${o.game === "race" ? (o.wheels ? " · scooters allowed" : " · on foot") : ""}</p>
      <div class="gt-ch-bar"><i></i></div>
      <div class="gt-ch-row"><button type="button" class="go" data-y>${keymap.kbd("challenge")}Accept</button><button type="button" data-n>Not now</button></div>
      <div class="links"><a data-s>Don't ask me for 10 min</a><a data-b>Block ${esc(o.from)}</a></div>`;
    this.inv.querySelector<HTMLElement>("[data-y]")!.onclick = act.yes;
    this.inv.querySelector<HTMLElement>("[data-n]")!.onclick = act.no;
    this.inv.querySelector<HTMLElement>("[data-s]")!.onclick = act.snooze;
    this.inv.querySelector<HTMLElement>("[data-b]")!.onclick = act.block;
    const bar = this.inv.querySelector<HTMLElement>(".gt-ch-bar i")!;
    bar.style.transition = "none"; bar.style.transform = "scaleX(1)";
    this.inv.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.transition = `transform ${o.ms}ms linear`; bar.style.transform = "scaleX(0)"; }));
  }
  hideInvite() { this.inv.hidden = true; }

  setStrip(o: { title: string; line: string; it?: boolean; quit?: () => void; hold?: number } | null) {
    if (!o) { this.strip.hidden = true; return; }
    if (!this.strip.querySelector("h4")) {
      this.strip.innerHTML = `<h4></h4><p></p><div class="hold"><i></i></div><button type="button" class="quit">Give up (hold Esc)</button>`;
    }
    this.strip.querySelector("h4")!.textContent = o.title;
    this.strip.querySelector("p")!.textContent = o.line;
    this.strip.classList.toggle("it", !!o.it);
    (this.strip.querySelector(".hold i") as HTMLElement).style.width = `${Math.round((o.hold ?? 0) * 100)}%`;
    const q = this.strip.querySelector<HTMLButtonElement>(".quit")!; q.hidden = !o.quit; if (o.quit) q.onclick = o.quit;
    this.strip.hidden = false;
  }

  flash(text: string, ms = 1400) {
    this.big.textContent = text; this.big.hidden = false; this.big.style.opacity = "1";
    clearTimeout(this.bigT); this.bigT = window.setTimeout(() => { this.big.style.opacity = "0"; this.bigT = window.setTimeout(() => (this.big.hidden = true), 260); }, ms);
  }

  /** Place an edge marker at screen point (x, y); edge = clamped to the border (angle in degrees points toward the target). */
  marker(el: HTMLElement, at: { x: number; y: number; edge: boolean; angle: number } | null, label = "", cls = "") {
    if (!at) { el.hidden = true; return; }
    el.hidden = false;
    // never over the snowball scoreboard / a card / the Story tracker: fade out there (ui/clear.ts)
    const under = labelUnderCard(at.x, at.y - 22, at.y + 22, labelHalfW(label.length, 110));
    el.className = `gt-ch-mk${cls ? " " + cls : ""}${at.edge ? " edge" : ""}${under ? " is-under" : ""}`;
    el.style.left = `${at.x}px`; el.style.top = `${at.y}px`;
    el.style.setProperty("--a", `${at.angle}deg`);
    const b = el.querySelector("b")!; if (b.textContent !== label) b.textContent = label;
  }

  showRps(o: { round: number; wins: string; left: number; mine: RpsMove | null; reveal: string; canPick: boolean }, pick: (m: RpsMove) => void) {
    const moves: RpsMove[] = ["rock", "paper", "scissors"];
    if (!this.rps.querySelector(".gt-ch-row")) {
      this.rps.innerHTML = `<p class="k"></p><div class="reveal"></div><div class="gt-ch-row row">${moves.map((m, i) => `<button type="button" data-m="${m}"><span style="font-size:calc(24px * var(--ts, 1))">${RPS_ICON[m]}</span><span><kbd>${i + 1}</kbd> ${RPS_LABEL[m]}</span></button>`).join("")}</div>`;
      this.rps.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => (b.onclick = () => pick(b.dataset.m as RpsMove)));
    }
    this.rps.querySelector(".k")!.textContent = `Round ${o.round} · ${o.wins}${o.canPick && !o.mine ? ` · ${Math.ceil(o.left / 1000)} s` : ""}`;
    this.rps.querySelector(".reveal")!.textContent = o.reveal || (o.mine ? `You picked ${RPS_LABEL[o.mine]} — waiting…` : o.canPick ? "Pick one" : "");
    this.rps.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => { b.disabled = !o.canPick || !!o.mine; b.classList.toggle("on", b.dataset.m === o.mine); });
    this.rps.hidden = false;
  }
  hideRps() { this.rps.hidden = true; this.rps.innerHTML = ""; }

  showResults(o: { title: string; sub: string; rows: ChRow[]; me: string; pay: string }, act: { rematch?: () => void; done(): void }) {
    this.res.innerHTML = `<p class="k">${esc(o.sub)}</p><h3>${esc(o.title)}</h3>
      <ol>${o.rows.map((r) => `<li class="${r.id === o.me ? "me" : ""}"><span>${r.place}</span><span>${esc(r.name)}${r.id === o.me ? " (you)" : ""}</span><span>${esc(r.label)}</span></li>`).join("")}</ol>
      <p class="pay">${o.pay}</p>
      <div class="gt-ch-row">${act.rematch ? `<button type="button" data-r>Rematch</button>` : ""}<button type="button" class="go" data-d>Done</button></div>`;
    const r = this.res.querySelector<HTMLElement>("[data-r]"); if (r && act.rematch) r.onclick = act.rematch;
    this.res.querySelector<HTMLElement>("[data-d]")!.onclick = act.done;
    this.res.hidden = false;
  }
  setPayLine(html: string) { const p = this.res.querySelector(".pay"); if (p) p.innerHTML = html; }
  hideResults() { this.res.hidden = true; }
}

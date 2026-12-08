/**
 * Dorm room DOM bits (docs/SPECS.md §10): styles for the in-room decorate HUD, and the invitation card a friend's
 * invite pops up (Join / Not now, live 2-minute countdown).
 */
import type { Invite } from "./link";

let injected = false;
export function dormCss() {
  if (injected) return; injected = true;
  const s = document.createElement("style");
  s.textContent = `
.dm-ui { position: absolute; left: max(18px, var(--sal, 0px)); bottom: calc(150px + var(--sab, 0px)); display: flex; flex-direction: column; align-items: flex-start; gap: 8px; max-width: min(340px, calc(100vw - 36px)); z-index: 5; pointer-events: none; font-family: var(--sans, system-ui); }
.dm-ui > * { pointer-events: auto; }
.dm-btn, .dm-tool button, .dm-chips button, .dm-inv button { min-height: 40px; padding: 0 14px; border-radius: 3px; border: 1px solid rgba(255,255,255,.34); background: rgba(30,31,27,.92); color: #fff; font: 500 calc(14px * var(--ts, 1)) var(--sans, system-ui); cursor: pointer; }
.dm-btn.on, .dm-tool .dm-go, .dm-inv .dm-go { background: var(--paper, #f3efe7); color: var(--ink, #1e1f1b); border-color: var(--paper, #f3efe7); }
.dm-tool { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px; background: rgba(30,31,27,.94); border-radius: 4px; color: #fff; font-size: calc(14px * var(--ts, 1)); }
.dm-tool span { margin: 0 6px 0 4px; font-weight: 500; }
.dm-panel, .dm-card, .dm-inv { background: var(--paper, #f3efe7); color: var(--ink, #1e1f1b); border-radius: 4px; padding: 12px; box-shadow: 0 18px 50px rgba(0,0,0,.35); border-top: 3px solid var(--red, #b31b1b); }
.dm-panel { width: min(340px, calc(100vw - 36px)); max-height: 46vh; display: flex; flex-direction: column; }
.dm-k { font-size: calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)); font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: var(--muted, #6c675c); }
.dm-t { font-family: var(--serif, Georgia); font-size: calc(24px * var(--ts, 1)); line-height: 1.1; margin-top: 2px; }
.dm-chips { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0; }
.dm-chips button { min-height: 30px; padding: 0 9px; font-size: calc(12.5px * var(--ts, 1)); background: var(--field, #fffdf9); color: var(--ink, #1e1f1b); border-color: #cbc4b4; }
.dm-chips button.on { background: var(--ink, #1e1f1b); color: #fff; border-color: var(--ink, #1e1f1b); }
.dm-list { overflow-y: auto; display: grid; gap: 4px; }
.dm-item { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; text-align: left; min-height: 40px; padding: 6px 10px; border: 1px solid #d9d3c5; border-radius: 3px; background: var(--field, #fffdf9); color: var(--ink, #1e1f1b); font: calc(14px * var(--ts, 1)) var(--sans, system-ui); cursor: pointer; }
.dm-item:hover:not(:disabled) { border-color: var(--ink, #1e1f1b); } .dm-item:disabled { opacity: .45; cursor: default; }
.dm-item b { font-weight: 500; } .dm-item i { font-style: normal; font-size: calc(12px * var(--ts, 1)); color: var(--muted, #6c675c); white-space: nowrap; }
.dm-hint, .dm-empty { font-size: calc(12.5px * var(--ts, 1)); line-height: 1.45; color: var(--muted, #6c675c); margin: 8px 0 0; }
.dm-people { padding: 6px 10px; background: rgba(30,31,27,.86); color: #fff; border-radius: 3px; font-size: calc(13px * var(--ts, 1)); }
.dm-inv { position: absolute; right: max(18px, var(--sar, 0px)); top: calc(96px + var(--sat, 0px)); width: min(320px, calc(100vw - 36px)); z-index: 30; font-family: var(--sans, system-ui); animation: gt-rise .25s ease both; }
.dm-inv p { margin: 6px 0 10px; font-size: calc(14px * var(--ts, 1)); line-height: 1.4; }
.dm-inv .dm-row { display: flex; gap: 8px; } .dm-inv button { flex: 1; }
.dm-inv button:not(.dm-go) { background: var(--field, #fffdf9); color: var(--ink, #1e1f1b); border-color: #cbc4b4; }
`;
  document.head.appendChild(s);
}

/** Show an invitation; resolves when accepted (true) or dismissed / expired (false). */
export function inviteCard(inv: Invite, hallName: string, onAccept: () => void) {
  dormCss();
  const el = document.createElement("div"); el.className = "dm-inv"; el.setAttribute("role", "dialog");
  (document.getElementById("ui") ?? document.body).appendChild(el);
  for (const ev of ["pointerdown", "wheel", "touchstart"]) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const left = () => Math.max(0, Math.round((inv.exp - Date.now()) / 1000));
  const fmt = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  el.innerHTML = `<div class="dm-k">INVITATION · <span data-t>${fmt(left())}</span></div><div class="dm-t">${esc(inv.from)}</div>
      <p>invited you to their room${hallName ? ` in ${esc(hallName)}` : ""}.</p><div class="dm-row"><button class="dm-go" data-a="y">Join</button><button data-a="n">Not now</button></div>`;
  const tEl = el.querySelector<HTMLElement>("[data-t]")!;
  const t = setInterval(() => { const n = left(); tEl.textContent = fmt(n); if (n <= 0) close(); }, 1000);
  const close = () => { clearInterval(t); el.remove(); };
  el.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest("button"); if (!b) return; close(); if (b.dataset.a === "y") onAccept(); });
  return close;
}

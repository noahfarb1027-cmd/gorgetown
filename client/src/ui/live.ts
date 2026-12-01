/**
 * The live player count (server/src/stats.ts GET /stats → { online, today }): one plain HTTP request, no websocket.
 * Honest by construction: the numbers are shown as the server gives them, never padded; with 0–1 online it leads with
 * "today" (and hides "playing now"); with nothing to show, or when the request fails, the line is hidden — never a
 * placeholder.
 */
import { serverUrl } from "../net";

export interface Stats { online: number; today: number }
let last: Stats | null = null;

/** http(s)://<game server>/stats, from the game-server websocket URL. */
export function statsUrl() { const ws = serverUrl(); return ws ? ws.replace(/^ws/, "http").replace(/\/+$/, "") + "/stats" : ""; }

export async function fetchStats(): Promise<Stats | null> {
  const url = statsUrl(); if (!url) return null;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(url, { signal: ctl.signal, cache: "no-store" }); clearTimeout(t);
    if (!r.ok) return (last = null);
    const v = (await r.json()) as Partial<Stats>;
    if (!Number.isFinite(v.online) || !Number.isFinite(v.today)) return (last = null);
    return (last = { online: Math.max(0, Math.floor(v.online!)), today: Math.max(0, Math.floor(v.today!)) });
  } catch { return (last = null); }
}
/** The last good numbers (the landing card's), or null. */
export const lastStats = () => last;

/** "23 playing now · 140 today" / "38 played today" (≤ 1 online: lead with today) / null (nothing honest to say). */
export function liveText(s: Stats | null): string | null {
  if (!s) return null;
  if (s.online >= 2) return `${s.online.toLocaleString()} playing now${s.today > s.online ? ` · ${s.today.toLocaleString()} today` : ""}`;
  if (s.today >= 1) return `${s.today.toLocaleString()} ${s.today === 1 ? "person played" : "played"} today`;
  return null;
}
/** Just after entering: "You're one of 24 people on campus right now" (only when there really are others). */
export function enteredText(online: number): string | null {
  return online >= 2 ? `You're one of ${online.toLocaleString()} people on campus right now.` : null;
}

/** Keep `el` showing the live line, refreshed every 20 s until stop(). */
export function liveLine(el: HTMLElement) {
  let alive = true, t = 0;
  const paint = (s: Stats | null) => {
    const txt = liveText(s);
    el.hidden = !txt;
    if (txt) el.innerHTML = `<i class="gt-live-dot" aria-hidden="true"></i><span>${txt}</span>`;
  };
  const tick = async () => { if (!alive) return; paint(await fetchStats()); if (alive) t = window.setTimeout(tick, 20_000); };
  void tick();
  return { stop() { alive = false; clearTimeout(t); } };
}

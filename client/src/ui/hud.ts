import { featureLocked, lockedPoke, travelLocked, TRAVEL_LOCKED_MSG } from "../story/lock";
import { GAME } from "../../../shared/config";
import { track } from "../analytics";
import { ICON, $, $$, el, esc, uiRoot } from "./dom";
import { connectionsPanel, guidePanel, helpPanel, placePanel, type Ctx, type PanelKind, type PanelView } from "./panels";
import { photoSheet } from "./photo";
import { photoMode } from "./photomode";
import { keymap } from "../input/keymap";
import { keepAside, placeAside } from "./clear";
import type { Hud, HudHost, PlaceEntry, Session } from "./index";

const PHRASES = ["Hi!", "Go Big Red!", "Race you!", "Nice!", "GG", "Follow me", "Thanks!", "LOL"];
const EMOTES: [string, string][] = [["wave", "Wave"], ["cheer", "Cheer"], ["dance", "Dance"]];

export interface HudOptions { /** Force the touch layout (joystick clearance, no key hints). Defaults to `(pointer: coarse)`. */ touch?: boolean }

export function createHud(session: Session, host: HudHost, opts: HudOptions = {}): Hud {
  const touch = opts.touch ?? matchMedia("(pointer: coarse)").matches;
  const root = el("div", "gt-hud" + (touch ? " is-touch" : ""), `
    <div class="gt-top">
      <div class="gt-where" aria-live="polite"><p class="gt-crumbs"></p><h1 class="gt-title"></h1></div>
      <div class="gt-tr">
        <div class="gt-btnrow">
          <button type="button" class="gt-btn" data-a="map" aria-keyshortcuts="M">${ICON.map}<span>Campus map</span></button>
          <button type="button" class="gt-btn gt-sq" data-a="help" aria-label="Help and controls">?</button>
        </div>
        <div class="gt-status">
          <span class="gt-chip gt-wx"><span data-wx></span><span data-clock></span></span>
          <span class="gt-chip gt-bux" title="${esc(GAME.currency)}"><i></i><b data-bux>0</b> ${esc(GAME.currencyShort)}</span>
          <span class="gt-chip gt-on"><i></i><b data-on>1</b> online</span>
        </div>
      </div>
    </div>
    <div class="gt-toasts" aria-live="polite"></div>
    <button type="button" class="gt-prompt" hidden><kbd>E</kbd><span></span></button>
    <div class="gt-bottom">
      <div class="gt-say">
        <button type="button" class="gt-btn gt-sq" data-a="say" aria-label="Emotes and phrases" aria-expanded="false">${ICON.say}</button>
        <div class="gt-pop" hidden>
          <p class="gt-pop-k">Emote</p><div class="gt-pop-row">${EMOTES.map(([k, l]) => `<button type="button" data-e="${k}">${l}</button>`).join("")}</div>
          <p class="gt-pop-k">Say</p><div class="gt-pop-row">${PHRASES.map((p) => `<button type="button" data-p="${esc(p)}">${esc(p)}</button>`).join("")}</div>
        </div>
      </div>
      <div class="gt-actions">
        <button type="button" class="gt-btn" data-a="photo" aria-keyshortcuts="P">Photograph</button>
        <button type="button" class="gt-btn" data-a="place">This place</button>
        <button type="button" class="gt-btn" data-a="connections">Connections ${ICON.out}</button>
      </div>
    </div>
    <p class="gt-foot">${esc(GAME.disclaimer)}${session.mode === "open_world" ? " · Open world" : " · Story Mode"}</p>
    <div class="gt-scrim"></div>
    <aside class="gt-sheet" role="dialog" aria-hidden="true" tabindex="-1">
      <header class="gt-sheet-head"><span class="gt-kicker">${esc(GAME.displayName)}<i></i><span data-label></span></span><button type="button" class="gt-x" data-a="close" aria-label="Close">${ICON.close}</button></header>
      <div class="gt-sheet-body"></div>
    </aside>
    <div class="gt-flash"></div>`);
  uiRoot().appendChild(root);

  const sheet = $(".gt-sheet", root), body = $(".gt-sheet-body", root), prompt = $<HTMLButtonElement>(".gt-prompt", root), pop = $(".gt-pop", root), toasts = $(".gt-toasts", root);
  const paintKeys = () => { // key caps follow the keymap (rebound in Settings)
    $("kbd", prompt).textContent = keymap.short("interact");
    $('[data-a="map"]', root).setAttribute("aria-keyshortcuts", keymap.short("map"));
    $('[data-a="photo"]', root).setAttribute("aria-keyshortcuts", keymap.short("photo"));
  };
  paintKeys(); const offKeys = keymap.onChange(paintKeys);
  let focus: PlaceEntry | null = null, title = "", crumbsKey = "", open: PanelKind | null = null, view: PanelView | null = null, act: (() => void) | null = null;
  let shooting = false, ownClock = true, swapT = 0, lastFocus: HTMLElement | null = null;

  const ctx: Ctx = {
    host, session, touch,
    focus: () => focus,
    open: (k, arg) => openPanel(k, arg),
    close: () => closePanel(),
    go: (id) => { if (travelLocked()) { closePanel(); hud.toast(TRAVEL_LOCKED_MSG, 5000, "critical"); return; } track("place_goto", { id }); closePanel(); host.goTo(id); },
    toast: (t, ms) => hud.toast(t, ms ?? 4500), // waypoints (ui/nav.ts)
  };

  function openPanel(kind: PanelKind, arg?: string) {
    if (open === kind && !arg) return closePanel();
    if (kind === "map" && featureLocked("map")) { lockedPoke("map"); return; } // STORY: orientation teaches the map later
    if (!open) lastFocus = document.activeElement as HTMLElement | null;
    view?.dispose?.();
    body.innerHTML = ""; body.onclick = null; body.scrollTop = 0;
    body.className = `gt-sheet-body is-${kind}`;
    view = { map: guidePanel, place: placePanel, connections: connectionsPanel, help: helpPanel }[kind](ctx, body, arg);
    $("[data-label]", sheet).textContent = view.label;
    open = kind;
    sheet.dataset.kind = kind;
    root.classList.add("has-sheet");
    sheet.setAttribute("aria-hidden", "false");
    $$("[data-a]", root).forEach((b) => b.classList.toggle("is-on", b.dataset.a === kind));
    setPop(false);
    sheet.focus({ preventScroll: true });
    track("panel_open", { kind });
  }
  function closePanel() {
    if (!open) return;
    open = null;
    root.classList.remove("has-sheet");
    sheet.setAttribute("aria-hidden", "true");
    $$(".is-on", root).forEach((b) => b.classList.remove("is-on"));
    const v = view; view = null;
    setTimeout(() => { if (!open) { v?.dispose?.(); body.innerHTML = ""; } else v?.dispose?.(); }, 320);
    if (lastFocus?.isConnected && root.contains(lastFocus)) lastFocus.focus({ preventScroll: true }); else (document.activeElement as HTMLElement | null)?.blur?.();
  }
  function setPop(on: boolean) { pop.hidden = !on; $('[data-a="say"]', root).setAttribute("aria-expanded", String(on)); }

  /** Capture the frame (the HUD hidden for it), flash, then the preview sheet; resolves when the sheet is closed. */
  async function snap() {
    root.classList.add("is-shooting"); document.body.classList.add("gt-shooting");
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let blob: Blob | null = null;
    try { blob = await host.photograph(); } catch (e) { console.warn(e); }
    root.classList.add("is-flash");
    setTimeout(() => root.classList.remove("is-flash"), 260);
    root.classList.remove("is-shooting");
    if (!blob) return hud.toast("The camera couldn't capture that frame.", 3500, "critical");
    track("photo_taken");
    await photoSheet(root, blob, focus ? (focus.facts?.name || focus.name) : title);
  }
  let pm: ReturnType<typeof photoMode> | null = null;
  /** P / Photograph: photo mode with its free camera (ui/photomode.ts); a plain snapshot where there is none. */
  async function photograph() {
    if (shooting) return;
    shooting = true;
    closePanel(); setPop(false);
    const cam = host.freeCam?.() ?? null;
    if (!cam || !cam.enter()) {
      try { await snap(); } finally { document.body.classList.remove("gt-shooting"); shooting = false; }
      return;
    }
    track("photo_mode");
    root.classList.add("is-shooting"); document.body.classList.add("gt-shooting");
    pm = photoMode({
      cam, parent: uiRoot(), touch,
      shoot: async () => { await snap(); if (cam.active) { root.classList.add("is-shooting"); document.body.classList.add("gt-shooting"); } },
      done: () => { pm = null; root.classList.remove("is-shooting"); document.body.classList.remove("gt-shooting"); shooting = false; },
    });
  }

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const e1 = t.closest<HTMLElement>("[data-e]"), p1 = t.closest<HTMLElement>("[data-p]");
    if (e1) { host.emote(e1.dataset.e!); return setPop(false); }
    if (p1) { host.say(p1.dataset.p!); return setPop(false); }
    if (t.classList.contains("gt-scrim")) return closePanel();
    const b = t.closest<HTMLElement>(".gt-top [data-a], .gt-bottom [data-a], .gt-sheet-head [data-a]");
    if (!b) { if (!t.closest(".gt-pop")) setPop(false); return; }
    const a = b.dataset.a!;
    if (a === "close") closePanel();
    else if (a === "say") setPop(!!pop.hidden);
    else if (a === "photo") photograph();
    else openPanel(a as PanelKind);
  });
  prompt.addEventListener("click", () => act?.());
  // Keep clicks and drags on chrome from reaching the game canvas underneath.
  for (const ev of ["pointerdown", "wheel", "touchstart"]) root.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || shooting) return;
    const tag = (e.target as HTMLElement)?.tagName, typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (e.key === "Escape") { if (!pop.hidden) setPop(false); else if (open) closePanel(); else return; e.preventDefault(); return; }
    if (typing) return;
    // rebindable (input/keymap.ts); defaults M map, E interact, P photo, / search, ? help
    if (keymap.matches("map", e)) openPanel("map");
    else if (keymap.matches("interact", e) && act !== null && !prompt.hidden) act();
    else if (keymap.matches("photo", e)) photograph();
    else if (keymap.matches("search", e)) { if (open !== "map") openPanel("map"); view?.focusSearch?.(); }
    else if (keymap.matches("help", e)) openPanel("help");
    else return;
    e.preventDefault();
  };
  addEventListener("keydown", onKey);

  const fmtClock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  let wxText = "", clockText = "", clockOver: string | null = null; // story mode overrides the chip (setClockOverride)
  const tickClock = () => { if (ownClock && clockOver === null) $("[data-clock]", root).textContent = fmtClock.format(new Date()); };
  tickClock();
  const timers = [window.setInterval(() => { if (open) view?.tick?.(); }, 250), window.setInterval(tickClock, 15000)];

  // ── DECLUTTER: toasts — at most one on screen, ≥ TOAST_GAP ms between two (critical ones excepted), fade only ──
  const TOAST_GAP = 4000, TOAST_STALE = 12000;
  let cur: { text: string; el: HTMLElement; t: number } | null = null, nextOk = 0, pumpT = 0;
  const queue: { text: string; ms: number; at: number }[] = [];
  keepAside(toasts); // phones: re-placed with the cards around it (ui/clear.ts)
  const tStats = { shown: 0, dropped: 0 };
  let onToast: (() => void) | null = null;
  function showToast(text: string, ms: number) {
    // the one it replaces fades out on top, out of the flow (.is-gone): the column (placed by ui/clear.ts as one box)
    // is then just the new toast, not both stacked — a box twice as tall finds no clear spot on a phone
    if (cur) { const o = cur.el; clearTimeout(cur.t); o.classList.remove("is-in"); o.classList.add("is-gone"); setTimeout(() => o.remove(), 220); }
    const n = el("div", "gt-toast"); n.textContent = text;
    toasts.appendChild(n);
    placeAside(toasts); // phones: clear of the tracker, minimap, activity card and controls (ui/clear.ts)
    requestAnimationFrame(() => n.classList.add("is-in"));
    const now = performance.now();
    nextOk = now + TOAST_GAP; tStats.shown++;
    const c = { text, el: n, t: 0 };
    c.t = window.setTimeout(() => { n.classList.remove("is-in"); setTimeout(() => n.remove(), 220); if (cur === c) cur = null; nextOk = Math.max(nextOk, performance.now() + 400); pumpToasts(); }, ms);
    cur = c;
    onToast?.();
    syncPlace();
  }
  function pumpToasts() {
    clearTimeout(pumpT);
    const now = performance.now();
    while (queue.length && now - queue[0].at > TOAST_STALE) { queue.shift(); tStats.dropped++; } // old news
    if (!queue.length) return;
    if (!cur && now >= nextOk) { const q = queue.shift()!; showToast(q.text, q.ms); return; }
    pumpT = window.setTimeout(pumpToasts, Math.max(120, (cur ? 300 : nextOk - now)));
  }
  // small Bux gains: a quiet "+N" beside the chip (hud.gain), batched
  const gainEl = el("span", "gt-gain"); gainEl.setAttribute("aria-hidden", "true");
  $(".gt-bux", root).appendChild(gainEl);
  let gainSum = 0, gainT = 0;

  // ── DECLUTTER: place titles — each place's title card shows once per session, never over a prompt or toast ──
  const seenPlaces = new Set<string>();
  let placePending = false, placeT = 0, placeAt = 0;
  const where = $(".gt-where", root);
  function syncPlace() {
    // a prompt or toast came up: the title card steps aside at once
    if (where.classList.contains("is-show") && (!prompt.hidden || cur)) { where.classList.remove("is-show"); clearTimeout(placeT); }
  }
  function revealPlace() {
    if (!placePending) return;
    if (performance.now() - placeAt > 10000) { placePending = false; return; } // walked on long ago: skip it
    if (!prompt.hidden || cur || open) { clearTimeout(placeT); placeT = window.setTimeout(revealPlace, 600); return; }
    placePending = false;
    where.classList.add("is-show");
    clearTimeout(placeT); placeT = window.setTimeout(() => where.classList.remove("is-show"), 3800);
  }

  const hud: Hud = {
    setPlace(crumbs, t) {
      const key = crumbs.join("/");
      if (key === crumbsKey && t === title) return;
      const first = !title && !crumbsKey;
      crumbsKey = key; title = t;
      const apply = () => {
        $(".gt-crumbs", root).innerHTML = crumbs.map(esc).join(`<i>/</i>`);
        $(".gt-title", root).textContent = t;
        where.classList.remove("is-swap");
      };
      clearTimeout(swapT);
      // DECLUTTER: the text always follows you (photo captions, the place sheet), but the card is only shown the
      // first time you reach a place this session; revisits update it out of sight
      const fresh = !!t && t !== GAME.displayName && !seenPlaces.has(t);
      if (fresh) seenPlaces.add(t);
      if (first || !where.classList.contains("is-show")) apply();
      else { where.classList.add("is-swap"); swapT = window.setTimeout(apply, 170); }
      if (fresh) { placePending = true; placeAt = performance.now(); clearTimeout(placeT); placeT = window.setTimeout(revealPlace, first ? 0 : 200); }
    },
    setFocus(p) { if (p?.id !== focus?.id || p?.facts !== focus?.facts) { focus = p; view?.refocus?.(); } },
    setPrompt(text, onAct) {
      act = text ? (onAct ?? null) : null;
      if (text) $("span", prompt).textContent = text;
      prompt.hidden = !text;
      if (text) syncPlace();
    },
    setOnline(n) { $("[data-on]", root).textContent = n.toLocaleString("en-US"); },
    setBux(n) {
      const b = $("[data-bux]", root), s = n.toLocaleString("en-US");
      if (b.textContent === s) return;
      b.textContent = s; // DECLUTTER: no flash; small gains show as a quiet "+N" (gain)
    },
    setWeather(t) { wxText = t; if (clockOver === null) $("[data-wx]", root).textContent = t; },
    setClock(t) { ownClock = false; clockText = t; if (clockOver === null) $("[data-clock]", root).textContent = t; },
    setClockOverride(t) {
      if (t === clockOver) return;
      clockOver = t;
      $("[data-wx]", root).textContent = t === null ? wxText : "";
      $("[data-clock]", root).textContent = t ?? (ownClock ? fmtClock.format(new Date()) : clockText);
    },
    toast(text, ms = 3500, level = "normal") {
      if (!text) return;
      const now = performance.now();
      if (level === "critical") { queue.length = 0; showToast(text, ms); return; }
      if (cur?.text === text || queue.some((q) => q.text === text)) { tStats.dropped++; return; } // no repeats
      if (!cur && now >= nextOk) { showToast(text, ms); return; }
      if (level === "low") { tStats.dropped++; return; } // ambient feedback: never waits its turn
      queue.push({ text, ms, at: now });
      while (queue.length > 2) { queue.shift(); tStats.dropped++; }
      pumpToasts();
    },
    get onToast() { return onToast; },
    set onToast(f) { onToast = f; },
    gain(n) {
      if (!(n > 0)) return;
      gainSum += n; gainEl.textContent = `+${gainSum.toLocaleString("en-US")}`; gainEl.classList.add("is-in");
      clearTimeout(gainT); gainT = window.setTimeout(() => { gainEl.classList.remove("is-in"); gainSum = 0; }, 2600);
    },
    toastStats: () => ({ ...tStats, queued: queue.length, visible: toasts.children.length }),
    openMap(at) {
      if (!at) { if (open !== "map") openPanel("map"); return; }
      let best: PlaceEntry | null = null, bd = Infinity;
      for (const p of host.places()) { const d = Math.hypot(p.x - at.x, p.z - at.z); if (d < bd) { bd = d; best = p; } }
      if (best) openPanel("map", best.id); else if (open !== "map") openPanel("map");
    },
    closePanels() { closePanel(); setPop(false); },
    dispose() { pm?.close(); offKeys(); removeEventListener("keydown", onKey); timers.forEach(clearInterval); view?.dispose?.(); root.remove(); document.body.classList.remove("gt-shooting"); },
  };
  if (session.profile) hud.setBux(session.profile.bux);
  hud.setPlace([], GAME.displayName);
  title = ""; // the game's first setPlace replaces the placeholder without a fade
  return hud;
}

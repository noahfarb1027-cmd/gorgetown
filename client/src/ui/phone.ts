/**
 * The Phone (docs/SPECS.md §3): Activities · Missions · Inbox · Collection · Friends · Wallet · Store · Market · Settings.
 * Store (§15) and Market (§14) are host-provided tabs that render into their own container.
 * Editorial paper sheet (right drawer on desktop, bottom sheet on phones). Opens with Tab or the phone button.
 */
import { GAME } from "../../../shared/config";
import { inbox, ago } from "./inbox";
import { featureLocked, lockedPoke, type Feature } from "../story/lock";
import { keymap } from "../input/keymap";

export interface PhoneHost {
  activities(): { key: string; title: string; kicker: string; best: number | null; units: string; x?: number; z?: number; where: string; unavailable?: string | null }[];
  missions(): { title: string; step: string; from: string; sms: string; index: number; total: number; x?: number; z?: number }[];
  collection(): { ids: number; idsTotal: number; plaques: number; plaquesTotal: number; badges: string[] };
  /** Everyone live. `other`: in the other mode (mode.ts) — seen, but no room invites. */
  friends(): { id?: string; name: string; x: number; z: number; other?: boolean }[];
  /** Friends tab text when nobody is listed. */
  friendsEmpty?: string;
  /** Invite an online friend (session id) to your dorm room (SPECS §10). */
  invite?(id: string, name: string): void;
  wallet(): { balance: number; preview: boolean; ledger: { d: number; r: string; at: number }[] };
  rank(): { rank: string; next: string | null; progress: number };
  player(): { x: number; z: number };
  goTo(x: number, z: number, label: string): void;
  /** Inbox "Show on map": open the campus map at a world position. */
  showOnMap?(x: number, z: number): void;
  /** Extra tabs inserted before Settings (Store, Market). render() fills the tab's container; leave() when switching away. */
  tabs?: { name: string; render(el: HTMLElement): void; leave?(): void }[];
  settings: { quality: "high" | "low"; muted: boolean; setQuality(q: "high" | "low"): void; setMuted(m: boolean): void;
    /** Open the creator (open world). Absent in Story Mode: the student is fixed (store items only, ui/store.ts). */
    editAvatar?(): void;
    /** Master volume 0..1 (world audio). */
    volume?: number; setVolume?(v: number): void;
    /** Extra rows rendered at the top of Settings (the mode row: switch modes, Restart Story Mode). */
    extra?(el: HTMLElement): void;
    /** Open the full settings sheet (ui/settings.ts: every setting plus key rebinding). */
    openAll?(): void };
  /** Light UI sounds (phone open / close). */
  sound?(kind: "open" | "close"): void;
}

const BASE_TABS = ["Activities", "Missions", "Inbox", "Collection", "Friends", "Wallet", "Settings"] as const;
type Tab = string;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const mins = (m: number) => (m < 1 ? "<1 min" : `${Math.round(m)} min`);

export function createPhone(host: PhoneHost) {
  const el = document.createElement("div");
  el.className = "gt-phone"; el.hidden = true;
  document.getElementById("ui")!.appendChild(el);
  let tab: Tab = "Activities";
  const extra = host.tabs ?? [];
  const TABS: Tab[] = [...BASE_TABS.slice(0, 6), ...extra.map((t) => t.name), "Settings"];
  const custom = (t: Tab) => extra.find((x) => x.name === t);
  // STORY: during Story Mode's orientation only Story, Inbox and Settings show (lock.ts); free roam shows every tab
  const tabLock = (t: Tab): Feature | null => (t === "Story" || t === "Inbox" || t === "Settings" ? null : t === "Store" || t === "Market" ? "store" : "tabs");
  const shown = () => TABS.filter((t) => { const f = tabLock(t); return !f || !featureLocked(f); });

  const btn = document.createElement("button");
  btn.className = "gt-phone-btn"; btn.title = `Phone (${keymap.short("phone")})`; btn.setAttribute("aria-label", "Open phone");
  keymap.onChange(() => { btn.title = `Phone (${keymap.short("phone")})`; });
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>`;
  // sit in the HUD's top-right button row (before "Campus map") so it never overlaps it; fall back to absolute
  const mapBtn = document.querySelector<HTMLElement>('#ui [data-a="map"]');
  if (mapBtn?.parentElement) { btn.classList.add("inrow"); mapBtn.parentElement.insertBefore(btn, mapBtn); } else document.getElementById("ui")!.appendChild(btn);
  const badge = document.createElement("span"); badge.className = "ph-badge"; badge.hidden = true; btn.appendChild(badge);
  const paintBadge = () => {
    const n = inbox.unread;
    badge.hidden = !n; badge.textContent = n > 99 ? "99+" : String(n);
    btn.setAttribute("aria-label", n ? `Open phone (${n} unread)` : "Open phone");
    const tb = el.querySelector<HTMLElement>('[data-tab="Inbox"] .ph-badge'); if (tb) { tb.hidden = !n; tb.textContent = badge.textContent; }
  };
  paintBadge();
  let rendering = false; const fresh = new Set<number>();
  inbox.onChange(() => { if (rendering) return; if (!el.hidden && tab === "Inbox") render(); else paintBadge(); });
  btn.onclick = () => { if (el.hidden && featureLocked("phone")) { lockedPoke("phone"); return; } el.hidden ? open() : close(); };
  addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    if (keymap.matches("phone", e)) { e.preventDefault(); if (el.hidden && featureLocked("phone")) { lockedPoke("phone"); return; } el.hidden ? open() : close(); }
    if (e.code === "Escape" && !el.hidden) close();
  });

  function dist(x?: number, z?: number) { if (x === undefined || z === undefined) return ""; const p = host.player(); return mins(Math.hypot(x - p.x, z - p.z) / 80) + " walk"; }

  function body(): string {
    if (custom(tab)) return `<div class="ph-custom"></div>`;
    if (tab === "Activities") return host.activities().map((a) => `
      <div class="ph-row"><div class="ph-main"><div class="ph-k">${esc(a.kicker)}</div><div class="ph-t">${esc(a.title)}</div>
      <div class="ph-s">${a.unavailable ? esc(a.unavailable) : a.best !== null ? `Your best: ${a.best} ${esc(a.units)}` : "Not played yet"} · ${esc(a.where)} ${dist(a.x, a.z) ? "· " + dist(a.x, a.z) : ""}</div></div>
      ${a.x !== undefined ? `<button class="ph-go" data-go="${a.x},${a.z},${esc(a.title)}">Go</button>` : ""}</div>`).join("") || `<p class="ph-empty">Activities are loading…</p>`;
    if (tab === "Missions") return host.missions().map((m) => `
      <div class="ph-sms"><div class="ph-from">${esc(m.from)}</div><div class="ph-bubble">${esc(m.sms)}</div></div>
      <div class="ph-row"><div class="ph-main"><div class="ph-k">${esc(m.title.toUpperCase())} · STEP ${m.index + 1} OF ${m.total}</div><div class="ph-t">${esc(m.step)}</div></div>
      ${m.x !== undefined ? `<button class="ph-go" data-go="${m.x},${m.z},${esc(m.step)}">Go</button>` : ""}</div>`).join("") || `<p class="ph-empty">All caught up. New missions arrive with the academic calendar.</p>`;
    if (tab === "Inbox") { const now = Date.now(); return inbox.list().map((m) => `
      <div class="ph-sms ph-msg${fresh.has(m.id) ? " new" : ""}"><div class="ph-from"><span>${esc(m.from)}</span><span class="ph-when">${esc([m.clock, ago(m.at, now)].filter(Boolean).join(" · "))}</span></div>
      <div class="ph-bubble">${esc(m.text)}</div>
      ${m.x !== undefined && m.z !== undefined && host.showOnMap ? `<div><button class="ph-maplink" data-map="${m.x},${m.z}">Show on map</button></div>` : ""}</div>`).join("")
      || `<p class="ph-empty">No messages yet. Mission texts, friends' invites and campus alerts land here.</p>`; }
    if (tab === "Collection") { const c = host.collection(), r = host.rank(); return `
      <div class="ph-stat"><span>Rank</span><b>${esc(r.rank)}</b></div>
      ${r.next ? `<div class="ph-bar"><i style="width:${Math.round(r.progress * 100)}%"></i></div><p class="ph-s">${Math.round(r.progress * 100)}% to ${esc(r.next)}</p>` : ""}
      <div class="ph-stat"><span>Lost student IDs returned</span><b>${c.ids} / ${c.idsTotal}</b></div>
      <div class="ph-stat"><span>Historical plaques read</span><b>${c.plaques} / ${c.plaquesTotal}</b></div>
      <div class="ph-k" style="margin-top:14px">BADGES</div><p class="ph-s">${c.badges.length ? c.badges.map(esc).join(" · ") : "None yet: find 25 IDs or read every plaque."}</p>`; }
    if (tab === "Friends") return host.friends().map((f) => `<div class="ph-row"><div class="ph-main"><div class="ph-t">${esc(f.name)}</div><div class="ph-s">${dist(f.x, f.z)}${f.other ? " · other mode" : ""}</div></div>${host.invite && f.id && !f.other ? `<button class="ph-go" data-inv="${esc(f.id)}" data-name="${esc(f.name)}" title="Invite to my room">Invite to my room</button>` : ""}<button class="ph-go" data-go="${f.x + 2},${f.z},${esc(f.name)}">Go to</button></div>`).join("")
      || `<p class="ph-empty">${esc(host.friendsEmpty ?? "Nobody else is on campus right now. Share your link to bring friends.")}</p>`;
    if (tab === "Wallet") { const w = host.wallet(); return `
      <div class="ph-bal"><b>${w.balance.toLocaleString()}</b> <span>${GAME.currencyShort}</span></div>
      ${w.preview ? `<p class="ph-s">Open-world ${GAME.currency}: kept on this device, separate from Story Mode.</p>` : ""}
      <p class="ph-s">${GAME.currency} are in-game only. They can't be exchanged for money, food, or anything outside ${GAME.displayName}.</p>
      ${w.ledger.slice(0, 20).map((l) => `<div class="ph-led"><span>${esc(l.r.replace(/[_:]/g, " "))}</span><b>${l.d < 0 ? "−" + -l.d : "+" + l.d}</b></div>`).join("")}`; }
    const s = host.settings; return `${s.openAll ? `<div class="ph-stat ph-allset"><span>Controls, keys and every setting<small class="ph-s"> · Esc</small></span><button class="ph-go" data-allset="1">Open</button></div>` : ""}${s.extra ? `<div class="ph-set-extra"></div>` : ""}
      <div class="ph-stat"><span>Graphics</span><span class="ph-seg"><button data-q="high" class="${s.quality === "high" ? "on" : ""}">High</button><button data-q="low" class="${s.quality === "low" ? "on" : ""}">Battery saver</button></span></div>
      <div class="ph-stat"><span>Sound</span><span class="ph-seg"><button data-m="0" class="${!s.muted ? "on" : ""}">On</button><button data-m="1" class="${s.muted ? "on" : ""}">Off</button></span></div>
      ${s.setVolume ? `<div class="ph-stat"><span>Volume</span><input type="range" class="ph-vol" data-vol="1" min="0" max="100" step="1" value="${Math.round((s.volume ?? 0.8) * 100)}" aria-label="Volume"${s.muted ? " disabled" : ""}></div>` : ""}
      ${s.editAvatar ? `<div class="ph-stat"><span>Your character</span><button class="ph-go" data-avatar="1">Edit look</button></div>` : `<div class="ph-stat"><span>Your student<small class="ph-s"> · set for Story Mode; wear what you buy in the Store</small></span></div>`}
      <p class="ph-s"><a href="/privacy.html" target="_blank">Privacy</a> · ${GAME.disclaimer}</p>`;
  }

  function render() {
    if (tab === "Inbox") { // opened = read; the list keeps highlighting what was new until the tab is left
      for (const m of inbox.list()) if (!m.read) fresh.add(m.id);
      rendering = true; inbox.markAllRead(); rendering = false;
    } else fresh.clear();
    el.innerHTML = `
      <div class="ph-head"><span class="ph-kick">${GAME.displayName.toUpperCase()} · PHONE</span><button class="ph-x" aria-label="Close">✕</button></div>
      <nav class="ph-tabs">${shown().map((t) => `<button class="${t === tab ? "on" : ""}" data-tab="${t}">${t}${t === "Inbox" ? `<span class="ph-badge" hidden></span>` : ""}</button>`).join("")}</nav>
      <div class="ph-body">${body()}</div>`;
    el.querySelector(".ph-x")!.addEventListener("click", close);
    el.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => (b.onclick = () => { if (b.dataset.tab !== tab) custom(tab)?.leave?.(); tab = b.dataset.tab as Tab; render(); }));
    const ct = custom(tab), box = el.querySelector<HTMLElement>(".ph-custom");
    if (ct && box) ct.render(box);
    const sx = el.querySelector<HTMLElement>(".ph-set-extra"); if (sx) host.settings.extra?.(sx); // STORY
    el.querySelectorAll<HTMLButtonElement>("[data-go]").forEach((b) => (b.onclick = () => { const [x, z, ...l] = b.dataset.go!.split(","); host.goTo(+x, +z, l.join(",")); close(); }));
    el.querySelectorAll<HTMLButtonElement>("[data-map]").forEach((b) => (b.onclick = () => { const [x, z] = b.dataset.map!.split(",").map(Number); close(); host.showOnMap?.(x, z); }));
    paintBadge();
    el.querySelectorAll<HTMLButtonElement>("[data-inv]").forEach((b) => (b.onclick = () => host.invite?.(b.dataset.inv!, b.dataset.name ?? "")));
    el.querySelectorAll<HTMLButtonElement>("[data-q]").forEach((b) => (b.onclick = () => host.settings.setQuality(b.dataset.q as "high" | "low")));
    el.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => (b.onclick = () => { host.settings.setMuted(b.dataset.m === "1"); render(); }));
    el.querySelector<HTMLInputElement>("[data-vol]")?.addEventListener("input", (e) => host.settings.setVolume?.(Number((e.target as HTMLInputElement).value) / 100));
    el.querySelector<HTMLButtonElement>("[data-avatar]")?.addEventListener("click", () => { close(); host.settings.editAvatar?.(); });
    el.querySelector<HTMLButtonElement>("[data-allset]")?.addEventListener("click", () => { close(); host.settings.openAll?.(); });
  }
  function open(t?: Tab) {
    if (t && t !== tab) custom(tab)?.leave?.(); if (t) tab = t;
    if (!shown().includes(tab)) tab = "Story"; // a tab the orientation hasn't opened yet
    render(); if (el.hidden) host.sound?.("open"); el.hidden = false; btn.classList.add("on"); }
  function close() { fresh.clear(); if (!el.hidden) host.sound?.("close"); el.hidden = true; btn.classList.remove("on"); custom(tab)?.leave?.(); }
  return { open, close, refresh: () => { if (!el.hidden) render(); }, get isOpen() { return !el.hidden; }, get tab() { return tab; } };
}

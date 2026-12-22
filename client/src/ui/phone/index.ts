/**
 * The Phone, streamlined and roomy (owner: "less going on, easier to understand, everything flows through one" and
 * "phone way too cramped").
 *
 * A large panel (desktop: a floating sheet up to 520 px wide, nearly the full viewport height; phones: full screen),
 * big type, tall rows, and few things per screen — details are one tap away. Five plain tabs (a bottom bar), no sub-tabs:
 *   Home        — the one most relevant thing (Story objective / active mission → an unread text → a nearby game),
 *                 up to two new texts, and shortcuts (Map · Store · Dorm · Friends).
 *   Inbox       — every text in one list (missions, story characters, campus alerts, friends' invites; ui/inbox.ts):
 *                 sender, time and a two-line preview; tap for the whole text and "Show on map".
 *   Activities  — one list with a clear status: Story quests (Track), missions (step n of m), games (best / new);
 *                 tap a mission or game for its details and Go.
 *   Collection  — rank, IDs, plaques, badges, Bux, then Store / Market / Bux history / Your story record.
 *   Settings    — graphics, sound, the mode row, Open every setting.
 * Store, Market, Friends, Wallet, Dorm decor, the story record and the detail views open as pages inside the phone (a
 * Back link, not a tab). Everything is within two taps of opening the phone. One badge style, only for something that
 * needs you: unread texts (phone button + Inbox tab).
 *
 * Drop-in for ui/phone.ts createPhone (same host, same open / close / refresh / isOpen / tab), plus an optional
 * `story` and `openMap`. Legacy tab names still open the right place: Story → Home, Missions → Activities,
 * Store / Market / Friends / Wallet → their page. `tab` reports "Story" for Home while a story runs and "Inbox" for
 * the Inbox, so Story Mode's orientation steps (story/tutorial.ts) still see what they expect.
 */
import "./phone.css";
import { GAME } from "../../../../shared/config";
import { inbox, ago } from "../inbox";
import { featureLocked, lockedPoke, type Feature } from "../../story/lock";
import { keymap } from "../../input/keymap";
import type { PhoneHost } from "../phone";
import type { Story } from "../../story/engine";
import { storyLead, storyQuests, storyRecord, wireStory } from "./story";
import { musicSettings } from "../../audio/stingers";

export interface PhoneHostV2 extends PhoneHost {
  /** Story Mode's engine (Home's lead, Activities' quests, Collection's record). Null / absent in the open world. */
  story?: Story | null;
  /** Home → Map shortcut. */
  openMap?(): void;
}

export type PhoneTab = "Home" | "Inbox" | "Activities" | "Collection" | "Settings";
const TABS: PhoneTab[] = ["Home", "Inbox", "Activities", "Collection", "Settings"];
type NamedPage = "Store" | "Market" | "Friends" | "Wallet" | "Dorm" | "Record";
/** A named page, or a detail view: `act:<key>` (a game), `mis:<n>` (a mission), `msg:<id>` (a text). */
type Page = NamedPage | `act:${string}` | `mis:${number}` | `msg:${number}`;
const ALIAS: Record<string, PhoneTab | NamedPage> = { Story: "Home", Missions: "Activities", Home: "Home", Inbox: "Inbox", Messages: "Inbox", Activities: "Activities", Collection: "Collection", Settings: "Settings", Store: "Store", Market: "Market", Friends: "Friends", Wallet: "Wallet", Dorm: "Dorm", Record: "Record" };
const isPage = (t: string): t is NamedPage => t === "Store" || t === "Market" || t === "Friends" || t === "Wallet" || t === "Dorm" || t === "Record";
const ICON: Record<PhoneTab, string> = {
  Home: `<path d="M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z"/>`,
  Inbox: `<path d="M4 6h16v10H9l-5 4z"/>`,
  Activities: `<circle cx="12" cy="12" r="8"/><path d="m10 8.5 5 3.5-5 3.5z"/>`,
  Collection: `<path d="M12 4l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z"/>`,
  Settings: `<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>`,
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const mins = (m: number) => (m < 1 ? "<1 min" : `${Math.round(m)} min`);

export function createPhone(host: PhoneHostV2) {
  const el = document.createElement("div");
  el.className = "gt-phone pn"; el.hidden = true;
  el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Phone");
  document.getElementById("ui")!.appendChild(el);
  let tab: PhoneTab = "Home", page: Page | null = null;
  const custom = (n: string) => host.tabs?.find((x) => x.name === n);
  const story = () => (host.story?.active ? host.story : null);
  // Story Mode's orientation opens the phone one piece at a time (story/lock.ts): Home, Inbox and Settings first
  const tabLock = (t: PhoneTab): Feature | null => (t === "Activities" || t === "Collection" ? "tabs" : null);
  const pageLock = (p: Page): Feature | null => (p === "Store" || p === "Market" || p === "Dorm" ? "store" : p === "Friends" || p === "Wallet" || p === "Record" ? "tabs" : null);
  const okTab = (t: PhoneTab) => { const f = tabLock(t); return !f || !featureLocked(f); };
  const okPage = (p: Page) => { const f = pageLock(p); return !f || !featureLocked(f); };

  const btn = document.createElement("button");
  btn.className = "gt-phone-btn"; btn.title = `Phone (${keymap.short("phone")})`; btn.setAttribute("aria-label", "Open phone");
  keymap.onChange(() => { btn.title = `Phone (${keymap.short("phone")})`; });
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>`;
  const mapBtn = document.querySelector<HTMLElement>('#ui [data-a="map"]');
  if (mapBtn?.parentElement) { btn.classList.add("inrow"); mapBtn.parentElement.insertBefore(btn, mapBtn); } else document.getElementById("ui")!.appendChild(btn);
  // the one badge: unread texts, on the button and the Inbox tab
  const badge = document.createElement("span"); badge.className = "ph-badge"; badge.hidden = true; btn.appendChild(badge);
  const paintBadge = () => {
    const n = inbox.unread, t = n > 99 ? "99+" : String(n);
    badge.hidden = !n; badge.textContent = t;
    btn.setAttribute("aria-label", n ? `Open phone (${n} unread)` : "Open phone");
    const tb = el.querySelector<HTMLElement>('[data-tab="Inbox"] .ph-badge'); if (tb) { tb.hidden = !n; tb.textContent = t; }
  };
  paintBadge();
  let rendering = false; const fresh = new Set<number>();
  inbox.onChange(() => { if (rendering) return; if (!el.hidden && (tab === "Inbox" || tab === "Home") && !page) render(); else paintBadge(); });
  btn.onclick = () => { if (el.hidden && featureLocked("phone")) { lockedPoke("phone"); return; } el.hidden ? open() : close(); };
  addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    if (keymap.matches("phone", e)) { e.preventDefault(); if (el.hidden && featureLocked("phone")) { lockedPoke("phone"); return; } el.hidden ? open() : close(); }
    if (e.code === "Escape" && !el.hidden) { if (page) { leavePage(); render(); } else close(); }
  });

  const far = (x?: number, z?: number) => { if (x === undefined || z === undefined) return Infinity; const p = host.player(); return Math.hypot(x - p.x, z - p.z); };
  const walk = (x?: number, z?: number) => { const d = far(x, z); return d === Infinity ? "" : `${mins(d / 80)} walk`; };
  const go = (x: number | undefined, z: number | undefined, label: string, text = "Go") => (x !== undefined && z !== undefined ? `<button class="pn-btn" data-go="${x},${z},${esc(label)}">${text}</button>` : "");
  /** One tappable row: a small status tag, a title, one line of detail, and a chevron into its own page. */
  const row = (pg: Page, tag: string, title: string, meta: string, cls = "") =>
    `<button class="pn-row ${cls}" data-page="${esc(pg)}"><span class="pn-main">${tag}<span class="pn-t">${esc(title)}</span>${meta ? `<span class="pn-s">${esc(meta)}</span>` : ""}</span><i class="pn-chev" aria-hidden="true">›</i></button>`;
  const link = (pg: Page, title: string, meta = "") => row(pg, "", title, meta, "pn-link-row");

  // ── Home ──
  function home(): string {
    const st = story(), unread = inbox.list().filter((m) => !m.read);
    let lead = "", leadMsg = -1;
    if (st) {
      const l = storyLead(st);
      if (l) lead = card(l.kicker, l.title, l.text, okTab("Activities") ? `<button class="pn-btn ghost" data-tab-go="Activities">Quests</button>` : "", l.who);
    } else if (host.story && !host.story.active) {
      // Story Mode chosen but paused: one clear way back in (story/phone_tab.ts used to hold this)
      const s = host.story.s;
      lead = card("STORY MODE", "Four Years on the Hill", "Quests on the real campus, a cast of characters, choices that change your path.", s.intro ? `<button class="pn-btn" data-story="resume">Resume story</button>` : `<button class="pn-btn" data-story="new">Start move-in day</button>`);
    }
    const ms = featureLocked("missions") ? [] : host.missions();
    if (!lead && ms.length) { const m = ms[0]; lead = card(`MISSION · STEP ${m.index + 1} OF ${m.total}`, m.step, `${m.from}: ${m.sms}`, `${go(m.x, m.z, m.step)}<button class="pn-btn ghost" data-page="mis:0">Details</button>`); }
    if (!lead && unread.length) { const m = unread[0]; leadMsg = m.id; lead = card(`TEXT · ${m.from.toUpperCase()}`, m.text, ago(m.at), `<button class="pn-btn ghost" data-page="msg:${m.id}">Read</button>`); }
    if (!lead && okTab("Activities")) {
      const near = host.activities().filter((a) => !a.unavailable && a.x !== undefined).sort((a, b) => far(a.x, a.z) - far(b.x, b.z))[0];
      if (near) lead = card(`NEARBY · ${near.where.toUpperCase()}`, near.title, `${near.best !== null ? `Your best ${near.best} ${near.units}` : "Not played yet"} · ${walk(near.x, near.z)}`, go(near.x, near.z, near.title, "Go"));
    }
    if (!lead) lead = card(GAME.displayName.toUpperCase(), "Explore campus", "Walk into a glowing ring to play, or open the map to pick somewhere to go.", "");
    const news = unread.filter((m) => m.id !== leadMsg).slice(0, 2); // few things per screen: the rest is in the Inbox
    const newHtml = news.length
      ? news.map((m) => `<button class="pn-new" data-page="msg:${m.id}"><b>${esc(m.from)}</b><span>${esc(m.text)}</span></button>`).join("") + (unread.length > news.length + (leadMsg >= 0 ? 1 : 0) ? `<button class="pn-more" data-tab-go="Inbox">All texts</button>` : "")
      : `<p class="pn-s pn-quiet">You're all caught up.</p>`;
    const sc: [string, string, boolean][] = [
      ["map", "Map", !featureLocked("map") && !!host.openMap], ["Store", "Store", okPage("Store") && !!custom("Store")],
      ["Dorm", "Dorm", okPage("Dorm") && !!custom("Store")], ["Friends", "Friends", okPage("Friends")],
    ];
    return `${lead}<h4 class="pn-h">New</h4>${newHtml}
      <nav class="pn-short" aria-label="Shortcuts">${sc.filter((s) => s[2]).map(([k, l]) => `<button data-${k === "map" ? "map-open" : "page"}="${k}">${l}</button>`).join("")}</nav>`;
  }
  function card(kicker: string, title: string, text: string, actions: string, who = "") {
    return `<section class="pn-lead">${who ? `<div class="pn-who">${who}</div>` : ""}<div class="pn-k">${esc(kicker)}</div><div class="pn-title">${esc(title)}</div>${text ? `<p class="pn-s">${esc(text)}</p>` : ""}${actions ? `<div class="pn-acts">${actions}</div>` : ""}</section>`;
  }

  // ── Inbox ──
  function inboxHtml(): string {
    const now = Date.now();
    return inbox.list().map((m) => `
      <button class="ph-msg pn-msg${fresh.has(m.id) ? " new" : ""}" data-page="msg:${m.id}"><span class="ph-from"><span>${esc(m.from)}</span><span class="ph-when">${esc(ago(m.at, now))}</span></span>
      <span class="pn-txt">${esc(m.text)}</span></button>`).join("")
      || `<p class="ph-empty">No texts yet. Missions, friends and campus alerts land here.</p>`;
  }

  // ── Activities: one list, clear status ──
  function activitiesHtml(): string {
    const st = story();
    const quests = st ? storyQuests(st) : "";
    const ms = featureLocked("missions") ? [] : host.missions();
    const missions = ms.map((m, i) => row(`mis:${i}`, `<span class="pn-tag now">Mission · step ${m.index + 1} of ${m.total}</span>`, m.step, m.title)).join("");
    const acts = host.activities().slice().sort((a, b) => (a.unavailable ? 1 : 0) - (b.unavailable ? 1 : 0) || far(a.x, a.z) - far(b.x, b.z));
    const games = acts.map((a) => row(`act:${a.key}`, `<span class="pn-tag${a.best !== null ? " done" : ""}">${a.unavailable ? "Closed now" : a.best !== null ? `Best ${a.best} ${esc(a.units)}` : "New"}</span>`, a.title, [a.where, walk(a.x, a.z)].filter(Boolean).join(" · "), a.unavailable ? "off" : "")).join("");
    const inProgress = quests + missions;
    return `${inProgress ? `<h4 class="pn-h">In progress</h4>${inProgress}` : ""}<h4 class="pn-h">Games</h4>${games || `<p class="ph-empty">Games are loading…</p>`}`;
  }

  // ── Collection ──
  function collectionHtml(): string {
    const c = host.collection(), r = host.rank(), w = host.wallet(), st = story();
    return `
      <div class="pn-stat"><span>Rank</span><b>${esc(r.rank)}</b></div>
      ${r.next ? `<div class="ph-bar"><i style="width:${Math.round(r.progress * 100)}%"></i></div><p class="pn-s">${Math.round(r.progress * 100)}% to ${esc(r.next)}</p>` : ""}
      <div class="pn-stat"><span>Lost IDs returned</span><b>${c.ids} / ${c.idsTotal}</b></div>
      <div class="pn-stat"><span>Plaques read</span><b>${c.plaques} / ${c.plaquesTotal}</b></div>
      <div class="pn-stat"><span>Badges</span><b class="pn-v">${c.badges.length ? c.badges.map(esc).join(" · ") : "None yet"}</b></div>
      <h4 class="pn-h">More</h4>
      ${st ? link("Record", "Your story record", "Requirements, transcripts, yearbook") : ""}
      ${okPage("Store") && custom("Store") ? link("Store", "Store", "Clothes and dorm decor") : ""}
      ${okPage("Market") && custom("Market") ? link("Market", "Market", "Trade items with players") : ""}
      ${link("Wallet", `${GAME.currency}${w.preview ? `: ${w.balance.toLocaleString()}` : ""}`, "History")}`;
  }

  // ── pages (inside a tab, with Back) ──
  function friendsHtml(): string {
    return host.friends().map((f) => `<div class="pn-item"><div class="pn-main"><div class="pn-t">${esc(f.name)}</div><div class="pn-s">${walk(f.x, f.z)}${f.other ? " · other mode" : ""}</div></div>${host.invite && f.id && !f.other ? `<button class="pn-btn ghost" data-inv="${esc(f.id)}" data-name="${esc(f.name)}" title="Invite to my room">Invite</button>` : ""}${go(f.x + 2, f.z, f.name, "Go to")}</div>`).join("")
      || `<p class="ph-empty">${esc(host.friendsEmpty ?? "Nobody else is on campus right now. Share your link to bring friends.")}</p>`;
  }
  function detailHtml(pg: Page): string {
    if (pg.startsWith("act:")) {
      const a = host.activities().find((x) => x.key === pg.slice(4)); if (!a) return `<p class="ph-empty">Not available.</p>`;
      return `<p class="pn-k">${esc(a.kicker.toUpperCase())}</p>
        <div class="pn-facts"><div><span>Your best</span><b>${a.best !== null ? `${a.best} ${esc(a.units)}` : "Not played yet"}</b></div><div><span>Where</span><b>${esc(a.where)}</b></div>${walk(a.x, a.z) ? `<div><span>Distance</span><b>${walk(a.x, a.z)}</b></div>` : ""}</div>
        ${a.unavailable ? `<p class="pn-s">${esc(a.unavailable)}</p>` : `<div class="pn-acts">${go(a.x, a.z, a.title, "Go there")}</div>`}`;
    }
    if (pg.startsWith("mis:")) {
      const m = host.missions()[+pg.slice(4)]; if (!m) return `<p class="ph-empty">All done.</p>`;
      return `<p class="pn-k">${esc(m.title.toUpperCase())} · STEP ${m.index + 1} OF ${m.total}</p>
        <div class="ph-sms"><div class="ph-from">${esc(m.from)}</div><div class="ph-bubble">${esc(m.sms)}</div></div>
        <div class="pn-acts">${go(m.x, m.z, m.step, "Go there")}</div>`;
    }
    const m = inbox.list().find((x) => x.id === +pg.slice(4)); if (!m) return `<p class="ph-empty">That text is gone.</p>`;
    return `<p class="pn-k">${esc([m.clock, ago(m.at)].filter(Boolean).join(" · ").toUpperCase())}</p><p class="pn-txt pn-full">${esc(m.text)}</p>
      ${m.x !== undefined && m.z !== undefined && host.showOnMap ? `<div class="pn-acts"><button class="pn-btn ghost" data-map="${m.x},${m.z}">Show on map</button></div>` : ""}`;
  }
  function pageTitle(pg: Page): string {
    if (pg.startsWith("act:")) return host.activities().find((x) => x.key === pg.slice(4))?.title ?? "Game";
    if (pg.startsWith("mis:")) return host.missions()[+pg.slice(4)]?.step ?? "Mission";
    if (pg.startsWith("msg:")) return inbox.list().find((x) => x.id === +pg.slice(4))?.from ?? "Text";
    return TITLE[pg as NamedPage];
  }
  function walletHtml(): string {
    const w = host.wallet(); return `
      <div class="ph-bal"><b>${w.balance.toLocaleString()}</b> <span>${GAME.currencyShort}</span></div>
      ${w.preview ? `<p class="pn-s">Kept on this device.</p>` : ""}
      <p class="pn-s">${GAME.currency} are in-game only: no cash value.</p>
      ${w.ledger.slice(0, 20).map((l) => `<div class="ph-led"><span>${esc(l.r.replace(/[_:]/g, " "))}</span><b>${l.d < 0 ? "−" + -l.d : "+" + l.d}</b></div>`).join("")}`;
  }

  // ── Settings (unchanged content) ──
  function settingsHtml(): string {
    const s = host.settings; return `${s.openAll ? `<div class="ph-stat ph-allset"><span>Controls, keys and every setting<small class="ph-s"> · Esc</small></span><button class="ph-go" data-allset="1">Open</button></div>` : ""}${s.extra ? `<div class="ph-set-extra"></div>` : ""}
      <div class="ph-stat"><span>Graphics</span><span class="ph-seg"><button data-q="high" class="${s.quality === "high" ? "on" : ""}">High</button><button data-q="low" class="${s.quality === "low" ? "on" : ""}">Battery saver</button></span></div>
      <div class="ph-stat"><span>Sound</span><span class="ph-seg"><button data-m="0" class="${!s.muted ? "on" : ""}">On</button><button data-m="1" class="${s.muted ? "on" : ""}">Off</button></span></div>
      ${s.setVolume ? `<div class="ph-stat"><span>Volume</span><input type="range" class="ph-vol" data-vol="1" min="0" max="100" step="1" value="${Math.round((s.volume ?? 0.8) * 100)}" aria-label="Volume"${s.muted ? " disabled" : ""}></div>` : ""}
      ${musicSettings.urlOff ? "" : `<div class="ph-stat"><span>Music cues<small class="ph-s"></small></span><span class="ph-seg"><button data-mus="1" class="${musicSettings.on ? "on" : ""}">On</button><button data-mus="0" class="${!musicSettings.on ? "on" : ""}">Off</button></span></div>`}
      ${s.editAvatar ? `<div class="ph-stat"><span>Your character</span><button class="ph-go" data-avatar="1">Edit look</button></div>` : `<div class="ph-stat"><span>Your student<small class="ph-s"> · wear what you buy in the Store</small></span></div>`}
      <p class="ph-s"><a href="/privacy.html" target="_blank">Privacy</a> · ${GAME.disclaimer}</p>`;
  }

  const TITLE: Record<NamedPage, string> = { Store: "Store", Market: "Market", Friends: "Friends", Wallet: `${GAME.currency}`, Dorm: "Dorm decor", Record: "Your story" };
  const isCustom = (pg: Page) => pg === "Store" || pg === "Market" || pg === "Dorm";
  function body(): string {
    if (page) {
      const st = story();
      const inner = page === "Friends" ? friendsHtml() : page === "Wallet" ? walletHtml() : page === "Record" ? (st ? storyRecord(st) : "") : isCustom(page) ? `<div class="ph-custom"></div>` : detailHtml(page);
      return `<button class="pn-back" data-back>‹ ${tab}</button><h3 class="pn-ptitle">${esc(pageTitle(page))}</h3>${inner}`;
    }
    if (tab === "Home") return home();
    if (tab === "Inbox") return inboxHtml();
    if (tab === "Activities") return activitiesHtml();
    if (tab === "Collection") return collectionHtml();
    return settingsHtml();
  }

  function leavePage() { if (page) { if (isCustom(page)) custom(page === "Dorm" ? "Store" : page)?.leave?.(); page = null; } }
  function render() {
    if (tab === "Inbox" && (!page || page.startsWith("msg:"))) { // opened = read; the list keeps highlighting what was new until the tab is left
      for (const m of inbox.list()) if (!m.read) fresh.add(m.id);
      rendering = true; inbox.markAllRead(); rendering = false;
    } else fresh.clear();
    const scroll = el.querySelector(".ph-body")?.scrollTop ?? 0, same = el.dataset.view === `${tab}/${page ?? ""}`;
    el.dataset.view = `${tab}/${page ?? ""}`;
    el.innerHTML = `
      <div class="ph-head pn-head"><h2 class="pn-htitle">${page ? "" : tab}</h2><button class="ph-x" aria-label="Close phone">✕</button></div>
      <div class="ph-body pn-body">${body()}</div>
      <nav class="ph-tabs pn-tabs" role="tablist" aria-label="Phone">${TABS.filter(okTab).map((t) => `<button role="tab" aria-selected="${t === tab}" class="${t === tab ? "on" : ""}" data-tab="${t}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[t]}</svg><span>${t}</span>${t === "Inbox" ? `<span class="ph-badge" hidden></span>` : ""}</button>`).join("")}</nav>`;
    if (same) el.querySelector(".ph-body")!.scrollTop = scroll;
    el.querySelector(".ph-x")!.addEventListener("click", close);
    el.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => (b.onclick = () => { leavePage(); tab = b.dataset.tab as PhoneTab; render(); }));
    el.querySelectorAll<HTMLButtonElement>("[data-tab-go]").forEach((b) => (b.onclick = () => { leavePage(); tab = b.dataset.tabGo as PhoneTab; render(); }));
    el.querySelectorAll<HTMLButtonElement>("[data-page]").forEach((b) => (b.onclick = () => openPage(b.dataset.page as Page)));
    el.querySelector<HTMLButtonElement>("[data-back]")?.addEventListener("click", () => { leavePage(); render(); });
    el.querySelector<HTMLButtonElement>("[data-map-open]")?.addEventListener("click", () => { close(); host.openMap?.(); });
    const box = el.querySelector<HTMLElement>(".ph-custom");
    if (box && page && isCustom(page)) {
      custom(page === "Dorm" ? "Store" : page)?.render(box);
      if (page === "Dorm") box.querySelector<HTMLButtonElement>('[data-sec="decor"]')?.click(); // store.ts: the Decor section
    }
    const sx = el.querySelector<HTMLElement>(".ph-set-extra"); if (sx) host.settings.extra?.(sx);
    const st = story(); if (st) wireStory(el, st, render, close);
    el.querySelectorAll<HTMLButtonElement>("[data-story]").forEach((b) => (b.onclick = () => { const s = host.story; if (!s) return; close(); if (b.dataset.story === "resume") s.setMode("story"); else void s.startNew(); }));
    el.querySelectorAll<HTMLButtonElement>("[data-go]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const [x, z, ...l] = b.dataset.go!.split(","); host.goTo(+x, +z, l.join(",")); close(); }));
    el.querySelectorAll<HTMLButtonElement>("[data-map]").forEach((b) => (b.onclick = () => { const [x, z] = b.dataset.map!.split(",").map(Number); close(); host.showOnMap?.(x, z); }));
    paintBadge();
    el.querySelectorAll<HTMLButtonElement>("[data-inv]").forEach((b) => (b.onclick = () => host.invite?.(b.dataset.inv!, b.dataset.name ?? "")));
    el.querySelectorAll<HTMLButtonElement>("[data-q]").forEach((b) => (b.onclick = () => host.settings.setQuality(b.dataset.q as "high" | "low")));
    el.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => (b.onclick = () => { host.settings.setMuted(b.dataset.m === "1"); render(); }));
    el.querySelector<HTMLInputElement>("[data-vol]")?.addEventListener("input", (e) => host.settings.setVolume?.(Number((e.target as HTMLInputElement).value) / 100));
    el.querySelectorAll<HTMLButtonElement>("[data-mus]").forEach((b) => (b.onclick = () => { musicSettings.set(b.dataset.mus === "1"); render(); }));
    el.querySelector<HTMLButtonElement>("[data-avatar]")?.addEventListener("click", () => { close(); host.settings.editAvatar?.(); });
    el.querySelector<HTMLButtonElement>("[data-allset]")?.addEventListener("click", () => { close(); host.settings.openAll?.(); });
  }
  function openPage(p: Page) {
    const f = pageLock(p); if (f && featureLocked(f)) { lockedPoke(f); return; }
    leavePage(); page = p; // a page sits on the tab it was opened from (Back returns there)
    render();
  }
  function open(t?: string) {
    const want = t ? ALIAS[t] ?? null : null;
    if (want && isPage(want)) { if (!okPage(want)) { leavePage(); tab = "Home"; } else { leavePage(); page = want; tab = want === "Friends" ? "Home" : "Collection"; } }
    else if (want) { leavePage(); tab = want as PhoneTab; }
    else if (el.hidden) { leavePage(); tab = "Home"; } // a fresh look always starts on Home (the one most relevant thing)
    if (!okTab(tab)) { leavePage(); tab = "Home"; } // a tab the orientation hasn't opened yet
    render(); if (el.hidden) host.sound?.("open"); el.hidden = false; btn.classList.add("on");
  }
  function close() { fresh.clear(); if (!el.hidden) host.sound?.("close"); el.hidden = true; btn.classList.remove("on"); leavePage(); }
  return {
    open, close, refresh: () => { if (!el.hidden) render(); }, get isOpen() { return !el.hidden; },
    /** Legacy name of what is showing (story/tutorial.ts checks "Story" / "Inbox"). */
    get tab(): string { return page ?? (tab === "Home" && host.story?.active ? "Story" : tab); },
    /** The tab and page showing now (QA). */
    get view() { return { tab, page }; },
  };
}

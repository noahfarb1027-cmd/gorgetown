import { GAME } from "../../../shared/config";
import { keymap, type ActionId } from "../input/keymap";
import { ICON, $, $$, bearing, cap, compass, compassWord, dist, el, esc, placeName, placeZone, walkMin } from "./dom";
import { MapView } from "./mapview";
import { discovery } from "./discovery";
import { fmtDist, nav, navHooks } from "./nav";
import type { HudHost, PlaceEntry, Session } from "./index";

export type PanelKind = "map" | "place" | "connections" | "help";
export interface Ctx {
  host: HudHost; session: Session; touch: boolean;
  focus(): PlaceEntry | null;
  open(kind: PanelKind, arg?: string): void;
  close(): void;
  go(id: string): void;
  /** A short HUD toast (waypoints, travel refusals). */
  toast?(text: string, ms?: number): void;
}
export interface PanelView { label: string; tick?(): void; dispose?(): void; focusSearch?(): void; refocus?(): void }

const TABS: [string, string, (p: PlaceEntry) => boolean][] = [
  ["places", "Places", () => true],
  ["dining", "Dining", (p) => p.kind === "dining"],
  ["residence", "Residence", (p) => p.kind === "residence"],
  ["athletics", "Athletics", (p) => p.kind === "athletics"],
];
const ZONE_ORDER = ["Arts Quad", "Central Campus", "Ho Plaza", "Libe Slope", "Ag Quad", "Engineering Quad", "North Campus", "West Campus", "Collegetown", "Athletics"];
const zoneRank = (z: string) => { const i = ZONE_ORDER.indexOf(z); return i < 0 ? 99 : i; };
const away = (host: HudHost, p: PlaceEntry) => { const me = host.player(); return dist(me.x, me.z, p.x, p.z); };
const sub = (p: PlaceEntry) => [placeZone(p), p.kind ? cap(p.kind) : ""].filter(Boolean).join(" · ");

// ───────────────────────── Campus map (the visitor guide) ─────────────────────────
export function guidePanel(ctx: Ctx, body: HTMLElement, selectId?: string): PanelView {
  const all = ctx.host.places();
  let tab = "places", zone = "", q = "", sel: string | null = null, moreZones = false;
  const zonesAll = [...new Set(all.map(placeZone).filter(Boolean))].sort((a, b) => zoneRank(a) - zoneRank(b) || a.localeCompare(b));
  body.innerHTML = `
    <p class="gt-crumbs-ink">${zonesAll.slice(0, 3).map(esc).join(" · ") || "Ithaca, New York"}</p>
    <h2 class="gt-h">Campus map</h2>
    <div class="gt-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}">${l}</button>`).join("")}</div>
    <label class="gt-search"><span class="gt-sr">Search places</span><input type="search" placeholder="Find a building, quad or dining hall" autocomplete="off" spellcheck="false" enterkeyhint="search" /></label>
    <div class="gt-chips" role="group" aria-label="Area"></div>
    <div class="gt-map-slot"></div>
    <div class="gt-pick" aria-live="polite"></div>
    <p class="gt-count"></p>
    <div class="gt-list" role="list"></div>`;
  const input = $<HTMLInputElement>("input", body), chips = $(".gt-chips", body), list = $(".gt-list", body), pick = $(".gt-pick", body);
  // waypoints (ui/nav.ts): right-click (mouse) or tap (touch) open ground to drop a pin, then Set waypoint / Travel here
  let drop: { x: number; z: number } | null = null;
  const unselectRows = () => $$(".gt-row.is-sel", list).forEach((r) => r.classList.toggle("is-sel", false));
  const map = new MapView(ctx.host, { onPick: (id) => choose(id, false), onDrop: (x, z) => { drop = { x, z }; sel = null; map.select(null); unselectRows(); map.setMark("drop", drop); paintPick(); pick.scrollIntoView({ block: "nearest", behavior: "smooth" }); } });
  $(".gt-map-slot", body).appendChild(map.el);
  map.el.appendChild(el("p", "gt-map-hint", ctx.touch ? "Tap the map to drop a waypoint" : "Right-click the map to drop a waypoint"));
  const nearestPlace = (x: number, z: number) => { let best: PlaceEntry | null = null, bd = Infinity; for (const p of all) { const d = dist(p.x, p.z, x, z); if (d < bd) { bd = d; best = p; } } return best ? { p: best, d: bd } : null; };
  const syncMarks = () => { const w = nav.get(), o = navHooks.objective(); map.setMark("wp", w); map.setMark("obj", o && !o.indoor ? o : null); };
  const offNav = nav.on(() => { syncMarks(); paintPick(); });
  syncMarks();

  const filtered = () => {
    const f = TABS.find((t) => t[0] === tab)![2], words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((p) => f(p) && (!zone || placeZone(p) === zone) && words.every((w) => `${placeName(p)} ${p.name} ${placeZone(p)} ${p.kind ?? ""} ${p.facts?.short ?? ""} ${p.facts?.use ?? ""}`.toLowerCase().includes(w)))
      .sort((a, b) => placeName(a).localeCompare(placeName(b)));
  };
  const paintPick = () => {
    const me = ctx.host.player(), wp = nav.get(), canTravel = !nav.travelBlock(drop ?? undefined);
    if (drop) {
      const n = nearestPlace(drop.x, drop.z), d = dist(me.x, me.z, drop.x, drop.z);
      const near = n && n.d < 120 ? `Near ${placeName(n.p)}` : n ? `${fmtDist(n.d)} from ${placeName(n.p)}` : "Open ground";
      pick.innerHTML = `<p class="gt-pick-k">Dropped pin</p><div class="gt-pick-row"><div class="gt-pick-t"><h3>${esc(near)}</h3><p>${esc([n && n.d < 120 ? placeZone(n.p) : "", `${fmtDist(d)} ${compassWord(bearing(me.x, me.z, drop.x, drop.z))}`, `${walkMin(d)} min walk`].filter(Boolean).join(" · "))}</p></div></div>
        <div class="gt-pick-acts"><button type="button" class="gt-ink" data-wp>Set waypoint</button>${canTravel ? `<button type="button" class="gt-line" data-travel>Travel here</button>` : ""}<button type="button" class="gt-line" data-cleardrop>Clear</button></div>`;
      return;
    }
    const p = all.find((x) => x.id === sel);
    if (!p) {
      pick.innerHTML = wp ? `<p class="gt-pick-k">Waypoint</p><div class="gt-pick-row"><div class="gt-pick-t"><h3>${esc(wp.label)}</h3><p>${esc(`${fmtDist(dist(me.x, me.z, wp.x, wp.z))} ${compassWord(bearing(me.x, me.z, wp.x, wp.z))} · follow the gold light`)}</p></div>
          <button type="button" class="gt-line" data-clearwp>Clear waypoint</button></div>`
        : `<p class="gt-note">Select a pin on the map, or a place from the list. ${ctx.touch ? "Tap" : "Right-click"} open ground to drop a waypoint.</p>`;
      return;
    }
    const d = away(ctx.host, p), isWp = !!wp && dist(wp.x, wp.z, p.x, p.z) < 1;
    pick.innerHTML = `<div class="gt-pick-row"><div class="gt-pick-t"><h3>${esc(placeName(p))}</h3><p>${esc([placeZone(p), `${walkMin(d)} min walk ${compassWord(bearing(me.x, me.z, p.x, p.z))}`].filter(Boolean).join(" · "))}</p></div>
      <button type="button" class="gt-ink" data-go="${esc(p.id)}">Go there</button></div>
      <div class="gt-pick-acts">${isWp ? `<button type="button" class="gt-line" data-clearwp>Clear waypoint</button>` : `<button type="button" class="gt-line" data-wp="${esc(p.id)}">Set waypoint</button>`}</div>
      ${p.facts?.blurb ? `<p class="gt-pick-blurb">${esc(p.facts.blurb)}</p>` : ""}`;
  };
  const paint = (refit: boolean) => {
    const tabList = all.filter(TABS.find((t) => t[0] === tab)![2]);
    const zs = zonesAll.filter((z) => tabList.some((p) => placeZone(p) === z));
    if (zone && !zs.includes(zone)) zone = "";
    $$("[data-tab]", body).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
    const MAXZ = 7, shownZ = moreZones || zs.length <= MAXZ + 1 ? zs : zs.slice(0, MAXZ).concat(zone && !zs.slice(0, MAXZ).includes(zone) ? [zone] : []);
    // DISCOVERY (A9): explored / total places per area on each chip
    const prog = (v: string) => { if (discovery.off) return ""; const g = discovery.progress(all, v); return `<span class="gt-prog" aria-label="${g.seen} of ${g.total} explored">${g.seen}/${g.total}</span>`; };
    chips.innerHTML = [["", tab === "places" ? "All campus" : "Everywhere"], ...shownZ.map((z) => [z, z])].map(([v, l]) => `<button type="button" class="gt-chipbtn" data-zone="${esc(v)}" aria-pressed="${v === zone}">${esc(l)}${prog(v)}</button>`).join("")
      + (zs.length > MAXZ + 1 ? `<button type="button" class="gt-chipbtn gt-more" data-more aria-expanded="${moreZones}">${moreZones ? "Fewer areas" : `${zs.length - shownZ.length} more areas`}</button>` : "");
    const rows = filtered();
    const g = discovery.progress(all, zone), sc = discovery.secrets();
    $(".gt-count", body).textContent = `${rows.length} ${rows.length === 1 ? "place" : "places"}${zone ? ` in ${zone}` : q ? " found" : " on campus"}`
      + (discovery.off ? "" : ` · ${g.seen} of ${g.total} explored${zone ? "" : ` · secrets ${sc.seen}/${sc.total}`}`);
    list.innerHTML = rows.length ? rows.map((p) => `<button type="button" role="listitem" class="gt-row${p.id === sel ? " is-sel" : ""}" data-id="${esc(p.id)}"><span class="gt-row-t"><b>${!discovery.off && discovery.seen(p.id) ? `<i class="gt-seen" aria-label="explored">✓</i>` : ""}${esc(placeName(p))}</b><small>${esc(sub(p))}</small></span><span class="gt-row-m">${walkMin(away(ctx.host, p))} min</span></button>`).join("")
      : `<p class="gt-note">Nothing by that name. Try a shorter word, or clear the area filter.</p>`;
    map.setPlaces(rows);
    if (refit) { const me = ctx.host.player(); rows.length ? map.fit(rows) : map.centerOn(me.x, me.z, 0.5); }
  };
  const choose = (id: string | null, fromList: boolean) => {
    sel = id;
    if (id && drop) { drop = null; map.setMark("drop", null); }
    const p = all.find((x) => x.id === id);
    map.select(id);
    if (p && fromList) map.centerOn(p.x, p.z, 0.9);
    $$(".gt-row", list).forEach((r) => r.classList.toggle("is-sel", r.dataset.id === id));
    if (!fromList) $(".gt-row.is-sel", list)?.scrollIntoView({ block: "nearest" });
    paintPick();
  };

  body.onclick = (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-tab],[data-zone],[data-id],[data-go],[data-more],[data-wp],[data-travel],[data-cleardrop],[data-clearwp]");
    if (!t || t.closest(".gt-map")) return;
    if (t.dataset.more !== undefined) { moreZones = !moreZones; return paint(false); }
    if (t.dataset.wp !== undefined) {
      const p = t.dataset.wp ? all.find((x) => x.id === t.dataset.wp) : null, at = p ?? drop;
      if (!at) return;
      const n = p ? null : nearestPlace(at.x, at.z);
      nav.set({ x: at.x, z: at.z, label: p ? placeName(p) : n && n.d < 60 ? placeName(n.p) : "Waypoint" });
      drop = null; map.setMark("drop", null);
      ctx.close(); ctx.toast?.("Waypoint set. Follow the gold light.");
      return;
    }
    if (t.dataset.travel !== undefined && drop) {
      const why = nav.travel(drop.x, drop.z);
      if (why) { ctx.toast?.(why); paintPick(); return; }
      drop = null; ctx.close();
      return;
    }
    if (t.dataset.cleardrop !== undefined) { drop = null; map.setMark("drop", null); return paintPick(); }
    if (t.dataset.clearwp !== undefined) { nav.clear(); return; }
    if (t.dataset.go) return ctx.go(t.dataset.go);
    if (t.dataset.tab) { tab = t.dataset.tab; paint(true); }
    else if (t.dataset.zone !== undefined) { zone = t.dataset.zone; paint(true); }
    else if (t.dataset.id) choose(t.dataset.id, true);
  };
  input.oninput = () => { q = input.value.trim(); paint(true); };
  input.onkeydown = (e) => {
    const rows = $$<HTMLButtonElement>(".gt-row", list);
    if (e.key === "Enter" && rows[0]) { sel && sel === rows[0].dataset.id ? ctx.go(sel) : choose(rows[0].dataset.id!, true); }
    if (e.key === "ArrowDown" && rows[0]) { e.preventDefault(); rows[0].focus(); }
  };
  list.onkeydown = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = $$<HTMLButtonElement>(".gt-row", list), i = rows.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    if (e.key === "ArrowUp" && i <= 0) input.focus(); else rows[Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))]?.focus();
  };

  paint(false);
  paintPick();
  if (selectId && all.some((p) => p.id === selectId)) choose(selectId, true);
  else { const me = ctx.host.player(); map.centerOn(me.x, me.z, 0.55); }
  return { label: "Campus guide", tick: () => { map.tick(); syncMarks(); }, dispose: () => { offNav(); map.dispose(); }, focusSearch: () => { input.focus(); input.select(); } };
}

// ───────────────────────── This place ─────────────────────────
export function placePanel(ctx: Ctx, body: HTMLElement): PanelView {
  let shown: string | null | undefined;
  let map: MapView | null = null;
  const render = () => {
    const p = ctx.focus();
    if ((p?.id ?? null) === shown) return;
    shown = p?.id ?? null;
    map?.dispose(); map = null;
    if (!p) {
      body.innerHTML = `<p class="gt-crumbs-ink">Between places</p><h2 class="gt-h">Open ground</h2>
        <p class="gt-lead">You're not at a named place right now. Walk up to a building and its notes will appear here, or pick somewhere from the map.</p>
        <div class="gt-acts"><button type="button" class="gt-ink" data-a="map">Open campus map</button><button type="button" class="gt-line" data-a="conn">What's nearby</button></div>`;
      return;
    }
    const f = p.facts, enterable = p.enterable ?? f?.enterable;
    const facts: [string, string | number | undefined][] = [["Built", f?.built], ["Architect", f?.architect], ["Style", f?.styleLabel], ["Inside", f?.use]];
    const far = away(ctx.host, p) > 90;
    body.innerHTML = `
      <div class="gt-hero"></div>
      <p class="gt-crumbs-ink">${[placeZone(p), p.kind ? cap(p.kind) : ""].filter(Boolean).map(esc).join(" / ")}</p>
      <h2 class="gt-h">${esc(placeName(p))}</h2>
      ${f?.blurb ? `<p class="gt-lead">${esc(f.blurb)}</p>` : `<p class="gt-lead gt-dim">Notes for this building are still being written.</p>`}
      <dl class="gt-facts">${facts.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      ${enterable ? `<p class="gt-enter"><b>Open to walk through.</b> Find an entrance and ${ctx.touch ? "tap the prompt" : `press ${keymap.kbd("interact")}`} to go inside.</p>` : ""}
      <div class="gt-acts">${far ? `<button type="button" class="gt-ink" data-go="${esc(p.id)}">Go there</button>` : ""}<button type="button" class="${far ? "gt-line" : "gt-ink"}" data-a="showmap">Show on map</button><button type="button" class="gt-line" data-a="conn">Connections ${ICON.out}</button></div>`;
    map = new MapView(ctx.host, { interactive: false });
    $(".gt-hero", body).appendChild(map.el);
    map.setPlaces([p]); map.select(p.id); map.centerOn(p.x, p.z, 1.15);
  };
  body.onclick = (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-a],[data-go],.gt-hero");
    if (!t) return;
    if (t.dataset.go) ctx.go(t.dataset.go);
    else if (t.dataset.a === "conn") ctx.open("connections");
    else if (t.dataset.a === "map") ctx.open("map");
    else ctx.open("map", ctx.focus()?.id);
  };
  render();
  return { label: "This place", tick: () => { render(); map?.tick(); }, dispose: () => map?.dispose(), refocus: render };
}

// ───────────────────────── Connections ─────────────────────────
export function connectionsPanel(ctx: Ctx, body: HTMLElement): PanelView {
  let key = "", n = 0;
  const render = () => {
    const me = ctx.host.player(), here = ctx.focus();
    const near = ctx.host.places().filter((p) => p.id !== here?.id).map((p) => ({ p, d: dist(me.x, me.z, p.x, p.z) })).sort((a, b) => a.d - b.d).slice(0, 6);
    const k = near.map((r) => `${r.p.id}:${walkMin(r.d)}:${compass(bearing(me.x, me.z, r.p.x, r.p.z))}`).join("|") + (here?.id ?? "");
    if (k === key) return;
    key = k;
    body.innerHTML = `
      <p class="gt-crumbs-ink">From ${here ? esc(placeName(here)) : "where you stand"}</p>
      <h2 class="gt-h">Connections</h2>
      <p class="gt-lead">The six nearest places, with the way to face and the walk at an easy pace.</p>
      <div class="gt-list gt-conn" role="list">${near.map(({ p, d }) => {
        const br = bearing(me.x, me.z, p.x, p.z);
        return `<div class="gt-row" role="listitem"><span class="gt-dir" aria-label="${compassWord(br)}"><span style="transform:rotate(${Math.round(br)}deg)">${ICON.needle}</span><em>${compass(br)}</em></span>
          <span class="gt-row-t"><b>${esc(placeName(p))}</b><small>${esc([placeZone(p), `${walkMin(d)} min walk`, `${Math.round(d / 10) * 10} m`].filter(Boolean).join(" · "))}</small></span>
          <button type="button" class="gt-line gt-go" data-go="${esc(p.id)}" aria-label="Go to ${esc(placeName(p))}">Go</button></div>`;
      }).join("") || `<p class="gt-note">No places are loaded yet.</p>`}</div>
      <div class="gt-acts"><button type="button" class="gt-line" data-a="map">Open campus map</button></div>`;
  };
  body.onclick = (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-go],[data-a]");
    if (t?.dataset.go) ctx.go(t.dataset.go); else if (t) ctx.open("map");
  };
  render();
  return { label: "Connections", tick: () => { if (++n % 4 === 0) render(); }, refocus: render };
}

// ───────────────────────── Help ─────────────────────────
export function helpPanel(ctx: Ctx, body: HTMLElement): PanelView {
  const k = (...keys: string[]) => keys.map((x) => `<kbd>${x}</kbd>`).join("");
  const K = (...ids: ActionId[]) => ids.map((id) => keymap.kbd(id)).join("");
  const rows: [string, string][] = ctx.touch
    ? [["Left thumb", "Joystick — push to the edge to run"], ["Drag the view", "Look around"], ["Round button", "Jump"], ["Prompt", "Tap to enter or interact"], ["Tap the map", "Drop a waypoint"], ["Throw button", "Snowball fight: hold, release to throw"], ["Photograph", "Photo mode: drag to orbit, two fingers to move, pinch to zoom"]]
    // the live keymap (input/keymap.ts): rebinding in Settings shows here at once
    : [[K("forward", "left", "back", "right"), "Walk"], [K("run"), "Run · double-tap to sprint"], [K("jump"), "Jump"], ["Drag", "Look around"], ["Scroll", "Camera distance"],
      [K("view"), "Cycle camera views"], [K("firstPerson"), "First person"], [K("shoulder"), "Swap shoulder"], [K("interact"), "Enter or interact"], [K("sit"), "Sit down anywhere (bench, steps, grass)"],
      [K("scooter"), "Scooter (Story Mode: at a station)"], [K("map"), "Campus map"], [K("search"), "Search the map"], [K("minimap"), "Show or hide the minimap"],
      ["Right-click map", "Drop a waypoint"], [K("phone"), "Phone"], [K("photo"), "Photo mode (free camera: drag, move keys, Q / E; press again to shoot)"], [K("challenge"), "Challenge a player"], [K("throw"), "Snowball fight: hold to charge, release to throw"], [K("giveUp"), "Waterfall Run: hold to give up"], [k("Esc"), "Close a panel · Settings and keys"]];
  body.innerHTML = `
    <p class="gt-crumbs-ink">How to get around</p>
    <h2 class="gt-h">Controls</h2>
    <dl class="gt-facts gt-keys">${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>
    ${ctx.touch ? "" : `<p class="gt-small"><button type="button" class="gt-linkbtn" data-keys>Change keys and settings</button> · or press <kbd class="gt-k-inline">Esc</kbd> in play.</p>`}
    <p class="gt-lead">Everyone you meet is another player who is on campus right now, in the open world or in Story Mode. Say hello with the speech button; it sends preset phrases only.</p>
    ${ctx.session.mode === "open_world" ? `<p class="gt-small"><button type="button" class="gt-linkbtn" data-welcome>Show the intro tips again</button></p>` : ""}
    <h3 class="gt-sub">About</h3>
    <p class="gt-small">${ctx.session.mode === "open_world" ? `Open world — walking as ${esc(ctx.session.name)}; your progress stays on this device. Story Mode is one switch away in Settings → Play.` : ctx.session.profile ? `Story Mode — signed in as ${esc(ctx.session.name)}.` : "Story Mode (saved on this device)."} ${esc(GAME.currency)} are earned in play and have no cash value.</p>
    <p class="gt-small">${esc(GAME.disclaimer)} <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a></p>
    <p class="gt-small gt-dim">Campus built from Cornell Facilities GIS, New York State LiDAR and orthoimagery, and © OpenStreetMap contributors.</p>`;
  body.querySelector<HTMLButtonElement>("[data-keys]")?.addEventListener("click", () => dispatchEvent(new CustomEvent("gt:settings")));
  body.querySelector<HTMLButtonElement>("[data-welcome]")?.addEventListener("click", () => { ctx.close(); dispatchEvent(new CustomEvent("gt:welcome")); });
  return { label: "Field notes" };
}

/**
 * Settings sheet (docs/REFERENCE_SSIM.md "Settings/pause panel with key rebinding"): one place for every setting that
 * used to be spread over Phone → Settings, plus rebinding the keyboard.
 *
 * Opens with Esc when nothing else is open (no panel, phone, dialog, activity or cutscene), from Phone → Settings
 * ("Open"), and from the help sheet. While it is open the local input is paused (keys don't reach the game, held keys
 * are released) but the world keeps running: other players move, the clock ticks, a server event keeps going. It steps
 * aside on its own when something else takes the screen (an activity, a cutscene, a story dialog). The map, help and
 * search keys close it and do their thing, so a stray Esc never traps the keyboard.
 *
 * Tabs: Controls (rebinding, input/keymap.ts) · Camera (camera/rigs.ts) · Display & sound · Play (which mode you're in,
 * the switch back through the title card, Restart Story Mode; Gorge mode) · Character (look). In
 * Story Mode the look is fixed to the account: Character only points at the Store (mode.ts, story/account.ts).
 */
import "./settings.css";
import { GAME } from "../../../shared/config";
import { keymap, ACTIONS, GROUPS, CTX_LABEL, type ActionId } from "../input/keymap";
import type { PhoneHost } from "./phone";
import { overlays } from "../story/ui";
import { track } from "../analytics";
import { feelSettings, canVibrate, lookSettings } from "../feel/settings";
import { textSize, TEXT_SIZES } from "./textsize";
import { musicSettings } from "../audio/stingers";

export interface SettingsHost {
  /** Something owns the screen (activity, cutscene, door transition, frozen player): don't open, and close if open. */
  busy(): boolean;
  /** Close the HUD sheet / phone before opening (opened from them). */
  closeOthers(): void;
  /** Is a HUD panel, the phone or another dialog open right now (Esc belongs to it)? */
  othersOpen(): boolean;
  /** The phone's settings callbacks (graphics, sound, volume, edit look). */
  display: PhoneHost["settings"];
  /** The mode row (story/phone_tab.ts renderPlaySetting): switch modes, Restart Story Mode. */
  mode(el: HTMLElement, close: () => void): void;
  camera(el: HTMLElement): void;
  gorge(el: HTMLElement): void;
  sound?(k: "open" | "close"): void;
}

type Tab = "Controls" | "Camera" | "Display & sound" | "Play" | "Character";
const TABS: Tab[] = ["Controls", "Camera", "Display & sound", "Play", "Character"];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Actions whose keys close the sheet and go through (so a stray Esc never traps the keyboard). */
const PASS: readonly ActionId[] = ["map", "help", "search"];

// Registered when this module loads (before boot() wires the game): window capture listeners fire in registration order,
// so this one runs ahead of every game key listener (challenges, story overlays, activities register theirs later).
let keyHook: ((e: KeyboardEvent) => void) | null = null;
addEventListener("keydown", (e) => keyHook?.(e), true);

export function setupSettings(h: SettingsHost) {
  const touch = matchMedia("(pointer: coarse)").matches;
  const root = document.createElement("div");
  root.className = "gt-set"; root.hidden = true;
  root.innerHTML = `
    <div class="gt-set-scrim" data-x></div>
    <section class="gt-set-card" role="dialog" aria-modal="true" aria-labelledby="gt-set-h" tabindex="-1">
      <header class="gt-set-head">
        <div><p class="gt-set-k">${esc(GAME.displayName)} · Settings</p><h2 id="gt-set-h">Settings</h2></div>
        <button type="button" class="gt-set-x" data-x aria-label="Close settings">✕</button>
      </header>
      <nav class="gt-set-tabs" role="tablist">${TABS.map((t) => `<button type="button" role="tab" data-tab="${t}">${t}</button>`).join("")}</nav>
      <div class="gt-set-body" role="tabpanel"></div>
      <footer class="gt-set-foot"><span class="gt-set-live">The campus keeps going while this is open; your character waits.</span><button type="button" class="gt-set-resume" data-x>Resume <kbd>Esc</kbd></button></footer>
    </section>`;
  document.body.appendChild(root);
  const body = root.querySelector<HTMLElement>(".gt-set-body")!, card = root.querySelector<HTMLElement>(".gt-set-card")!;
  for (const ev of ["pointerdown", "wheel", "touchstart"]) root.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  root.querySelectorAll<HTMLElement>("[data-x]").forEach((b) => b.addEventListener("click", () => close()));
  root.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab as Tab; capture = null; pending = null; render(); }));

  let tab: Tab = "Controls";
  let capture: { id: ActionId; slot: number } | null = null;
  let pending: { id: ActionId; slot: number; key: string; others: ActionId[] } | null = null;
  let note = "";
  let isOpen = false;

  function open(t?: Tab) {
    if (isOpen) { if (t) { tab = t; render(); } return; }
    if (h.busy()) return;
    h.closeOthers();
    if (t) tab = t;
    capture = null; pending = null; note = "";
    isOpen = true; root.hidden = false;
    document.body.classList.add("gt-set-on");
    // release every held key (walk, run, glide charge, snowball charge…): the game hears a window blur
    dispatchEvent(new Event("blur"));
    render();
    card.focus({ preventScroll: true });
    h.sound?.("open");
    track("settings_open", { tab });
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; capture = null; pending = null;
    root.hidden = true; body.innerHTML = ""; // the sections re-render on open (no duplicate controls in the DOM)
    document.body.classList.remove("gt-set-on");
    h.sound?.("close");
  }

  function render() {
    root.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => { const on = b.dataset.tab === tab; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
    body.innerHTML = "";
    if (tab === "Controls") return renderKeys();
    const sec = document.createElement("div"); sec.className = "gt-set-sec"; body.appendChild(sec);
    if (tab === "Camera") { h.camera(sec); renderLook(sec); return; }
    if (tab === "Display & sound") return renderDisplay(sec);
    if (tab === "Play") {
      const m = document.createElement("div"); sec.appendChild(m); h.mode(m, close);
      h.gorge(sec);
      return;
    }
    if (tab === "Character") {
      const edit = h.display.editAvatar;
      sec.innerHTML = edit ? `<div class="ph-stat"><span>Your character<small class="ph-s"> · open world, saved on this device</small></span><button class="ph-go" data-avatar>Edit look</button></div>`
        : `<div class="ph-stat"><span>Your student<small class="ph-s"> · made once for Story Mode</small></span></div>
           <p class="ph-s">Your student is set for this account. Items you buy in Phone → Store can be worn or taken off there. To make a new student, use Play → Restart Story Mode.</p>`;
      sec.querySelector<HTMLButtonElement>("[data-avatar]")?.addEventListener("click", () => { close(); edit?.(); });
    }
  }

  /** Look settings (feel/settings.ts): sensitivity, invert, desktop mouselook. */
  function renderLook(sec: HTMLElement) {
    const L = lookSettings, box = document.createElement("div"); box.className = "gt-look"; sec.appendChild(box);
    const paint = () => {
      box.innerHTML = `
      <div class="ph-stat"><span>Look sensitivity<small class="ph-s gt-look-v"> · ${L.sens.toFixed(2)}×</small></span><input type="range" data-sens min="50" max="200" step="5" value="${Math.round(L.sens * 100)}" aria-label="Look sensitivity"></div>
      <div class="ph-stat"><span>Invert vertical look</span><span class="ph-seg"><button data-inv="0" class="${!L.invert ? "on" : ""}">Off</button><button data-inv="1" class="${L.invert ? "on" : ""}">On</button></span></div>
      ${touch ? "" : `<div class="ph-stat"><span>Mouselook<small class="ph-s"> · click the view to lock, Esc to release</small></span><span class="ph-seg"><button data-ml="0" class="${!L.mouseLock ? "on" : ""}">Off</button><button data-ml="1" class="${L.mouseLock ? "on" : ""}">On</button></span></div>`}`;
      box.querySelector<HTMLInputElement>("[data-sens]")!.oninput = (e) => { L.setSens(+(e.target as HTMLInputElement).value / 100); box.querySelector(".gt-look-v")!.textContent = ` · ${L.sens.toFixed(2)}×`; };
      box.querySelectorAll<HTMLButtonElement>("[data-inv]").forEach((b) => (b.onclick = () => { L.setInvert(b.dataset.inv === "1"); paint(); }));
      box.querySelectorAll<HTMLButtonElement>("[data-ml]").forEach((b) => (b.onclick = () => { L.setMouseLock(b.dataset.ml === "1"); paint(); }));
    };
    paint();
  }

  function renderDisplay(sec: HTMLElement) {
    const s = h.display;
    sec.innerHTML = `
      <div class="ph-stat"><span>Graphics</span><span class="ph-seg"><button data-q="high" class="${s.quality === "high" ? "on" : ""}">High</button><button data-q="low" class="${s.quality === "low" ? "on" : ""}">Battery saver</button></span></div>
      <p class="ph-s">Changing graphics reloads the page (your place and progress are kept).</p>
      <div class="ph-stat"><span>Sound</span><span class="ph-seg"><button data-m="0" class="${!s.muted ? "on" : ""}">On</button><button data-m="1" class="${s.muted ? "on" : ""}">Off</button></span></div>
      ${s.setVolume ? `<div class="ph-stat"><span>Volume</span><input type="range" class="ph-vol" data-vol min="0" max="100" step="1" value="${Math.round((s.volume ?? 0.8) * 100)}" aria-label="Volume"${s.muted ? " disabled" : ""}></div>` : ""}
      ${musicSettings.urlOff ? "" : `<div class="ph-stat"><span>Music cues<small class="ph-s"> · short tunes for quests, medals, discoveries</small></span><span class="ph-seg"><button data-mus="1" class="${musicSettings.on ? "on" : ""}">On</button><button data-mus="0" class="${!musicSettings.on ? "on" : ""}">Off</button></span></div>`}
      <div class="ph-stat"><span>Text size</span><span class="ph-seg">${TEXT_SIZES.map((t) => `<button data-ts="${t.v}" class="${Math.abs(textSize.scale - t.v) < 0.01 ? "on" : ""}">${t.label}</button>`).join("")}</span></div>
      ${canVibrate() ? `<div class="ph-stat"><span>Vibration<small class="ph-s"> · hard landings</small></span><span class="ph-seg"><button data-vib="1" class="${feelSettings.vibrate ? "on" : ""}">On</button><button data-vib="0" class="${!feelSettings.vibrate ? "on" : ""}">Off</button></span></div>` : ""}
      <p class="ph-s"><a href="/privacy.html" target="_blank" rel="noopener">Privacy</a> · ${esc(GAME.disclaimer)}</p>`;
    sec.querySelectorAll<HTMLButtonElement>("[data-q]").forEach((b) => (b.onclick = () => { if (b.dataset.q !== s.quality) s.setQuality(b.dataset.q as "high" | "low"); }));
    sec.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => (b.onclick = () => { s.setMuted(b.dataset.m === "1"); render(); }));
    sec.querySelectorAll<HTMLButtonElement>("[data-ts]").forEach((b) => (b.onclick = () => { textSize.set(Number(b.dataset.ts)); track("text_size", { v: textSize.scale }); render(); }));
    sec.querySelectorAll<HTMLButtonElement>("[data-mus]").forEach((b) => (b.onclick = () => { musicSettings.set(b.dataset.mus === "1"); render(); }));
    sec.querySelectorAll<HTMLButtonElement>("[data-vib]").forEach((b) => (b.onclick = () => { feelSettings.setVibrate(b.dataset.vib === "1"); render(); }));
    sec.querySelector<HTMLInputElement>("[data-vol]")?.addEventListener("input", (e) => s.setVolume?.(Number((e.target as HTMLInputElement).value) / 100));
  }

  // ── Controls: click a key, press the new one ──
  function slotBtn(id: ActionId, slot: number) {
    const b = keymap.binds(id)[slot];
    const cap = capture && capture.id === id && capture.slot === slot;
    const pend = pending && pending.id === id && pending.slot === slot;
    const txt = cap ? "Press a key…" : pend ? keymap.codeLabel(pending!.key) : b ? keymap.codeLabel(b) : slot ? "+" : "—";
    const aria = cap ? "Press the new key, Esc to cancel" : `${keymap.action(id).label}: ${b ? keymap.codeLabel(b) : "not set"}${slot ? " (second key)" : ""}. Click to change.`;
    return `<button type="button" class="gt-kb${cap ? " is-cap" : ""}${pend ? " is-pend" : ""}${!b && !cap && !pend ? " is-empty" : ""}" data-bind="${id}" data-slot="${slot}" aria-label="${esc(aria)}">${esc(txt)}</button>`;
  }
  function renderKeys() {
    const groups = GROUPS.map((g) => {
      const rows = ACTIONS.filter((a) => a.group === g).map((a) => {
        const dflt = keymap.isDefault(a.id);
        const unbound = !keymap.binds(a.id).length;
        const conflict = pending && pending.id === a.id ? `<div class="gt-kb-conf" role="alert"><span><b>${esc(keymap.codeLabel(pending.key))}</b> already does <b>${esc(pending.others.map((o) => keymap.action(o).label).join(", "))}</b> (${esc(CTX_LABEL[a.ctx])}).</span>
            <span class="gt-kb-acts"><button type="button" data-swap>Swap keys</button><button type="button" data-take>Use it here only</button><button type="button" data-cancel>Cancel</button></span></div>` : "";
        return `<div class="gt-kb-row${unbound ? " is-unbound" : ""}" data-row="${a.id}">
          <div class="gt-kb-l"><span>${esc(a.label)}</span>${a.note ? `<small>${esc(a.note)}</small>` : ""}${unbound ? `<small class="warn">Not bound: this action has no key.</small>` : ""}</div>
          <div class="gt-kb-keys">${slotBtn(a.id, 0)}${slotBtn(a.id, 1)}<button type="button" class="gt-kb-reset" data-reset="${a.id}" title="Default: ${esc(a.def.map(keymap.codeLabel).join(" / "))}" aria-label="Reset ${esc(a.label)} to ${esc(a.def.map(keymap.codeLabel).join(" / "))}"${dflt ? " disabled" : ""}>↺</button></div>
          ${conflict}</div>`;
      }).join("");
      const ctx = ACTIONS.find((a) => a.group === g)!.ctx;
      return `<section class="gt-kb-g"><h3>${esc(g)}${ctx !== "campus" ? ` <small>only during the event</small>` : ""}</h3>${rows}</section>`;
    }).join("");
    body.innerHTML = `
      <p class="gt-set-lead">${touch ? "Touch controls stay as they are. These keys apply when you use a keyboard." : "Click a key, then press the new one. Each action can have two keys. Backspace clears a key; Esc cancels."}</p>
      ${note ? `<p class="gt-kb-note" role="status">${esc(note)}</p>` : ""}
      ${groups}
      <div class="gt-kb-foot"><button type="button" class="ph-go" data-resetall${keymap.isDefault() ? " disabled" : ""}>Reset all keys</button>
        <p class="ph-s">Saved on this device. Not rebindable: Esc (close / settings); Enter and 1–4 in dialogs, trivia, story choices and challenge pickers; each minigame's own keys (shown on its card); dorm decorating (R rotate, Enter place, Delete store). Keys only clash within the same context: a snowball fight's throw key may share a campus key and wins while the fight is on.</p></div>`;
    body.querySelectorAll<HTMLButtonElement>("[data-bind]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.bind as ActionId, slot = Math.min(+b.dataset.slot!, keymap.binds(id).length);
      pending = null; note = "";
      capture = capture && capture.id === id && capture.slot === slot ? null : { id, slot };
      renderKeys(); focusSlot(id, slot);
    }));
    body.querySelectorAll<HTMLButtonElement>("[data-reset]").forEach((b) => (b.onclick = () => { keymap.reset(b.dataset.reset as ActionId); capture = null; pending = null; note = `${keymap.action(b.dataset.reset as ActionId).label}: back to ${keymap.label(b.dataset.reset as ActionId)}.`; renderKeys(); }));
    body.querySelector<HTMLButtonElement>("[data-resetall]")?.addEventListener("click", () => { keymap.reset(); capture = null; pending = null; note = "Every key is back to its default."; renderKeys(); track("keys_reset"); });
    const row = pending && body.querySelector<HTMLElement>(`[data-row="${pending.id}"]`);
    if (row && pending) {
      const p = pending;
      row.querySelector<HTMLButtonElement>("[data-swap]")!.onclick = () => commit(p.id, p.slot, p.key, true);
      row.querySelector<HTMLButtonElement>("[data-take]")!.onclick = () => commit(p.id, p.slot, p.key, false);
      row.querySelector<HTMLButtonElement>("[data-cancel]")!.onclick = () => { pending = null; note = ""; renderKeys(); focusSlot(p.id, p.slot); };
      row.querySelector<HTMLButtonElement>("[data-swap]")!.focus({ preventScroll: true });
      row.scrollIntoView({ block: "nearest" });
    }
  }
  function focusSlot(id: ActionId, slot: number) { body.querySelector<HTMLButtonElement>(`[data-bind="${id}"][data-slot="${slot}"]`)?.focus({ preventScroll: true }); }
  function commit(id: ActionId, slot: number, key: string, swap: boolean) {
    const old = keymap.binds(id)[slot];
    const others = keymap.conflicts(id, key);
    keymap.set(id, slot, key, swap);
    const a = keymap.action(id).label;
    note = others.length
      ? swap && old ? `${a} is now ${keymap.codeLabel(key)}; ${others.map((o) => keymap.action(o).label).join(", ")} moved to ${keymap.codeLabel(old)}.`
        : `${a} is now ${keymap.codeLabel(key)}; ${others.map((o) => `${keymap.action(o).label} is now ${keymap.label(o)}`).join(", ")}.`
      : `${a} is now ${keymap.label(id)}.`;
    capture = null; pending = null;
    track("key_rebind", { action: id, key, swap: others.length ? swap : undefined });
    renderKeys(); focusSlot(id, slot);
  }
  /** A key pressed while waiting for one. */
  function captured(e: KeyboardEvent) {
    const c = capture!;
    if (e.code === "Escape") { capture = null; note = ""; renderKeys(); focusSlot(c.id, c.slot); return; }
    if (e.code === "Backspace" || e.code === "Delete") {
      keymap.set(c.id, c.slot, null); capture = null;
      note = `${keymap.action(c.id).label}: ${keymap.binds(c.id).length ? `now only ${keymap.label(c.id)}` : "no key now"}.`;
      renderKeys(); focusSlot(c.id, 0); return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) { note = "Ctrl, Alt and ⌘ shortcuts belong to the browser. Pick another key."; renderKeys(); focusSlot(c.id, c.slot); return; }
    const key = keymap.fromEvent(e);
    if (!key) { note = "Esc, Caps Lock and 1–4 are reserved (closing things, answering trivia and choices). Pick another key."; renderKeys(); focusSlot(c.id, c.slot); return; }
    const others = keymap.conflicts(c.id, key);
    if (others.length) { pending = { id: c.id, slot: c.slot, key, others }; capture = null; note = ""; renderKeys(); return; }
    commit(c.id, c.slot, key, false);
  }

  // ── keyboard: capture phase on window, before any game listener ──
  let escWasFree = false;
  keyHook = (e) => {
    if (!isOpen) {
      // remember (before the panel / phone handlers below close themselves) whether this Esc had nothing to close
      if (e.code === "Escape") escWasFree = !h.othersOpen() && !h.busy() && !document.querySelector(".gt-creator, .wfr-layer, .gt-photo, .gt-pm, .sy-scrim, .gt-hud.has-sheet, .gt-pop:not([hidden]), .gt-phone:not([hidden]), .gt-ch-pick:not([hidden]), .gt-ch-inv:not([hidden]), .gt-ch-res:not([hidden])") && overlays === 0;
      return;
    }
    if (capture) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) captured(e); return; }
    if (e.code === "Escape") {
      e.preventDefault(); e.stopImmediatePropagation();
      if (pending) { const p = pending; pending = null; renderKeys(); focusSlot(p.id, p.slot); return; }
      close(); return;
    }
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag !== "INPUT" && tag !== "SELECT" && !e.metaKey && !e.ctrlKey && !e.altKey && PASS.some((a) => keymap.matches(a, e))) { close(); return; } // the map / help key: go there
    // nothing else in the game hears it; the browser's own handling (Tab focus, Enter / Space on buttons, arrows on
    // sliders and selects) still happens, and focus is kept inside the dialog here
    e.stopImmediatePropagation();
    if (e.key === "Tab") trapTab(e);
  };
  // bubble phase: an Esc nothing else used (no panel closed, no activity ate it) opens the sheet
  addEventListener("keydown", (e) => {
    if (e.code !== "Escape" || isOpen || e.repeat) return;
    const free = escWasFree; escWasFree = false;
    if (!free || e.defaultPrevented) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    open();
  });
  addEventListener("gt:settings", () => open("Controls")); // the help sheet's "Change keys and settings"
  // step aside when something else takes the screen (an activity, a cutscene, a story dialog)
  window.setInterval(() => { if (isOpen && (h.busy() || overlays > 0)) close(); }, 300);
  // focus stays in the dialog
  function trapTab(e: KeyboardEvent) {
    if (!card.contains(document.activeElement)) { e.preventDefault(); card.focus(); return; }
    const f = [...card.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select, a[href]")].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  keymap.onChange(() => { if (isOpen && tab === "Controls" && !capture && !pending) renderKeys(); });

  return {
    open, close,
    get isOpen() { return isOpen; },
    keymap,
    /** QA (scripts/qa/settings.cjs). */
    debug: () => ({ open: isOpen, tab, capture, pending: pending ? { ...pending } : null }),
  };
}

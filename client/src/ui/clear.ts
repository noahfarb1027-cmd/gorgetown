/**
 * Keep floating event cards (the snowball scoreboard, challenge cards) clear of the minimap (ui/minimap.ts, top right
 * under the status chips) and of the Story tracker card (story/hud.ts, top left). Their CSS places them where they look
 * best on a roomy screen; when that box would touch one of those, the card moves: under the minimap, else under
 * everything it touches, else to the minimap's left (short / landscape phone screens); also clear of the camera chip
 * and the touch buttons, going compact (.is-tight) when only that fits. A card that asks for it (the snowball
 * scoreboard: you fight with your own avatar in view) also keeps off the player's avatar on phone-sized screens: the
 * chase camera draws it mid-screen, right where "under the minimap" lands; the card then takes the nearest free stretch
 * of screen beside / above it (freeSpot), narrowed to fit.
 * Checked four times a second for each watched card that is showing (DOM reads stay out of the frame path); the moves
 * are inline styles, written and measured in one task, so nothing flickers.
 */
const GAP = 10, BOTTOM_RESERVE = 150, MIN_W = 160; // clear of the bottom controls (joystick, jump / throw buttons)
const MIN_FREE_W = 140; // narrowest a card gets in a free stretch beside the avatar (portrait phones: ~150 px each side)
/** Where the player's avatar is drawn on screen (null: not drawn — first person, off screen). Per watched card. */
type AvatarBox = () => DOMRect | null;
const avatarOf = new Map<HTMLElement, AvatarBox>();
const watched = new Set<HTMLElement>(), asides = new Map<HTMLElement, { always: boolean; tight?: string }>(); // activity cards; passing things kept clear of them (keepAside)
let timer = 0, asideTimer = 0, cardUp = false;

function box(el: HTMLElement | null): DOMRect | null {
  if (!el || !el.isConnected || el.hidden || el.classList.contains("is-off")) return null;
  const cs = getComputedStyle(el);
  if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) return null;
  const r = el.getBoundingClientRect();
  return r.width && r.height ? r : null;
}
const hits = (a: DOMRect, b: DOMRect) => a.left < b.right + GAP && b.left - GAP < a.right && a.top < b.bottom + GAP && b.top - GAP < a.bottom;

/** On-screen controls a card must not cover either: camera chip, touch jump / run / throw buttons. */
const CONTROLS = ".gt-cam-btn, .jump-btn, .boost-btn, .gt-snow-btn, .scoot-btn, .gt-batt";
const over = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Re-place one card now (and the passing things around it, keepAside). */
export function placeClear(el: HTMLElement) { placeCard(el); noteCards(); placeAsides(); }
/** A watched card that is up or fading in (its own show transition: opacity may still be 0 — box() would skip it). */
function cardBox(el: HTMLElement): DOMRect | null {
  if (!el.isConnected || el.hidden || el.classList.contains("is-off") || getComputedStyle(el).display === "none") return null;
  const r = el.getBoundingClientRect();
  return r.width && r.height ? r : null;
}
/** Activity cards + Story tracker on screen, as of the last 4 Hz pass (labelUnderCard reads these: no DOM read per frame). */
let cardRects: DOMRect[] = [];
function noteCards() {
  const cards = [...watched].map(cardBox).filter((r): r is DOMRect => !!r);
  cardRects = [...cards, ...[...document.querySelectorAll<HTMLElement>(".sy-tracker")].map(box).filter((r): r is DOMRect => !!r)];
  const up = cards.length > 0;
  if (up !== cardUp) { cardUp = up; document.body.classList.toggle("gt-activity", up); }
}
function placeCard(el: HTMLElement) {
  const s = el.style;
  s.top = s.right = s.left = s.transform = s.maxWidth = s.width = "";
  el.classList.remove("is-tight");
  if (el.hidden || !el.isConnected) return;
  const mm = box(document.querySelector<HTMLElement>(".gt-mm"));
  const trackers = [...document.querySelectorAll<HTMLElement>(".sy-tracker")].map(box).filter((r): r is DOMRect => !!r); // Story tracker, Quick Tour card
  const av = compact() ? avatarOf.get(el)?.() ?? null : null; // phones: the player's own avatar (snowball fight)
  const avoid = [...(mm ? [mm] : []), ...trackers, ...(av ? [av] : [])];
  const ctrls = [...document.querySelectorAll<HTMLElement>(CONTROLS)].map(box).filter((r): r is DOMRect => !!r);
  const r0 = el.getBoundingClientRect();
  if (!r0.width) return;
  const clearOf = (r: DOMRect, reserve: number) => !avoid.some((a) => hits(r, a)) && !ctrls.some((c) => over(r, c)) && r.bottom <= innerHeight - reserve && r.left >= 0;
  if (clearOf(r0, 0)) return;
  if (!mm && !av) { if (avoid.length) s.top = `${avoid[0].bottom + GAP}px`; return; } // only the tracker: under it
  const reset = () => { s.top = s.right = s.left = s.transform = s.maxWidth = s.width = ""; };
  // keeping off the avatar, the card must also stay off the joystick and the HUD chrome it would otherwise slide under
  const fixed = av ? [...ctrls, ...[...document.querySelectorAll<HTMLElement>(`.joy, ${CARD_CHROME}`)].map(box).filter((r): r is DOMRect => !!r)] : ctrls;
  // under something: keep above the bottom controls; beside the minimap (right column) the controls are further right
  const tries: (() => number)[] = !mm ? [] : [
    // 1. straight under the minimap, same horizontal place
    () => { s.top = `${mm.bottom + GAP}px`; return BOTTOM_RESERVE; },
    // 2. under everything it touches there
    () => { s.top = `${mm.bottom + GAP}px`; const r = el.getBoundingClientRect(), under = avoid.filter((a) => hits(r, a));
      s.top = `${Math.max(mm.bottom, ...under.map((a) => a.bottom)) + GAP}px`; return BOTTOM_RESERVE; },
    // 3. beside the minimap, to its left, from its top (and left of any control it would cover; landscape phones
    //    have a column of them there), right of the Story tracker (narrower, down to MIN_W, when that is all the room)
    () => {
      let edge = mm.left - GAP;
      for (let i = 0; i < 6; i++) {
        s.left = "auto"; s.transform = "none"; s.right = `${innerWidth - edge}px`; s.top = `${Math.max(8, mm.top)}px`; s.maxWidth = "";
        const r1 = el.getBoundingClientRect();
        const lb = Math.max(12, ...avoid.filter((a) => a !== mm && a.left < edge && a.top < r1.bottom + GAP && r1.top < a.bottom + GAP).map((a) => a.right + GAP));
        const room = edge - lb;
        if (room < Math.min(r0.width, MIN_W)) return Infinity;
        s.maxWidth = room < r1.width ? `${room}px` : "";
        const r = el.getBoundingClientRect(), c = ctrls.filter((b) => over(r, b));
        if (!c.length) break;
        edge = Math.min(...c.map((b) => b.left)) - GAP;
      }
      return 8;
    },
  ];
  // full size first, then the compact card (.is-tight) when nothing fits
  for (const tight of [false, true]) {
    el.classList.toggle("is-tight", tight);
    for (const t of tries) { reset(); const reserve = t(); if (reserve !== Infinity && clearOf(el.getBoundingClientRect(), reserve)) return; }
    // 4. phones, keeping off the avatar: the nearest free stretch of screen (beside it, above it)
    if (av) { reset(); if (freeSpot(el, avoid, fixed)) return; }
  }
  // 5. nothing fits cleanly (tiny screens): compact, under the minimap — never over it
  reset(); if (mm) s.top = `${mm.bottom + GAP}px`; else if (trackers.length) s.top = `${trackers[0].bottom + GAP}px`;
}

/** HUD chrome a card moved off the avatar keeps clear of too (top buttons + status chips, the bottom bar). */
const CARD_CHROME = ".gt-btnrow, .gt-phone-btn, .gt-status, .gt-bottom .gt-btn";
/**
 * Put card `el` (reset to its CSS place) at the nearest height where a stretch across is free: `avoid` (minimap,
 * tracker, avatar) kept GAP away, `fixed` (controls, chrome) not covered. Heights tried: its own, just under / above
 * each of those; across: the widest free stretch at that height, at least MIN_FREE_W, the card narrowed to it and
 * centred in it. Returns whether it found one (else the card is left at its CSS place).
 */
function freeSpot(el: HTMLElement, avoid: DOMRect[], fixed: DOMRect[]): boolean {
  const s = el.style, W = innerWidth, H = innerHeight, r0 = el.getBoundingClientRect(), all = [...avoid, ...fixed];
  const ok = () => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.right <= W && r.bottom <= H - 8 && !avoid.some((a) => hits(r, a)) && !fixed.some((c) => over(r, c)); };
  const ys = [r0.top, ...all.map((b) => b.bottom + GAP), ...all.map((b) => b.top - GAP - r0.height)]
    .filter((y) => y >= 8 && y + r0.height <= H - 8).sort((a, b) => Math.abs(a - r0.top) - Math.abs(b - r0.top));
  for (const y of ys) {
    let h = r0.height;
    for (let pass = 0; pass < 3; pass++) { // a narrower card is taller: measure again
      const band = all.filter((b) => b.top < y + h + GAP && b.bottom > y - GAP).sort((a, b) => a.left - b.left);
      let L = 8, best: [number, number] = [0, 0];
      for (const b of [...band, { left: W - 8 + GAP, right: W } as DOMRect]) { const R = b.left - GAP; if (R - L > best[1] - best[0]) best = [L, R]; L = Math.max(L, b.right + GAP); }
      const room = best[1] - best[0];
      if (room < Math.min(MIN_FREE_W, r0.width)) break;
      const w = Math.min(r0.width, room);
      s.transform = "none"; s.right = "auto"; s.maxWidth = ""; s.top = `${y}px`; s.width = `${w}px`; s.left = `${best[0] + (room - w) / 2}px`;
      if (ok()) return true;
      const nh = el.getBoundingClientRect().height; if (nh <= h) break; h = nh;
    }
    s.top = s.left = s.right = s.width = s.transform = "";
  }
  return false;
}

/**
 * A screen-projected world label (waypoint pin, Story objective pin, challenge marker) centred at x with its box from
 * `top` to `bottom` and half-width `hw` would draw over an activity card (snowball scoreboard, challenge cards) or the
 * Story tracker: the label fades out there instead (labels are moved every frame; cards hold still, so the card wins).
 */
export function labelUnderCard(x: number, top: number, bottom: number, hw: number) {
  for (const c of cardRects) if (x - hw < c.right + 4 && c.left - 4 < x + hw && top < c.bottom + 4 && c.top - 4 < bottom) return true;
  return false;
}
/** Rough half-width of a label line of `n` characters at ~12 px (no DOM read), capped at its CSS max width / 2. */
export const labelHalfW = (n: number, max: number) => Math.min(max, n * 3.4 + 10);

/** Re-place every watched card and passing thing now: the minimap just showed or hid (ui/waypoint.ts), so a toast
 * placed while it was off must move before the next timed pass (up to 100 ms — longer on a busy main thread). */
export function relayout() { for (const e of watched) if (e.isConnected && !e.hidden) placeCard(e); noteCards(); placeAsides(); }
/**
 * Keep `el` clear of the minimap (and the Story tracker) while it shows; returns a stop function. `avatar`: where the
 * player's avatar is on screen — on phone-sized screens the card keeps off it too (snowball scoreboard).
 */
export function keepClearOfMinimap(el: HTMLElement, avatar?: AvatarBox) {
  watched.add(el); if (avatar) avatarOf.set(el, avatar); start();
  return () => { watched.delete(el); avatarOf.delete(el); };
}
/**
 * Re-place `el` with placeAside() on the same 4 Hz pass, right after the cards (so it never lags a card that moved).
 * `tight`: a class that makes `el` compact, added only when its full size fits nowhere clear (small phones).
 */
export function keepAside(el: HTMLElement, always = false, tight?: string) {
  asides.set(el, { always, tight }); start();
  // 10 Hz while one shows (a toast's few seconds): the minimap / tracker / a card can come up under it at any time
  if (!asideTimer) asideTimer = window.setInterval(() => { for (const [e] of asides) if (e.isConnected && e.children.length && !e.hidden) { placeAsides(); break; } }, 100);
}
function start() {
  if (!timer) timer = window.setInterval(() => {
    for (const e of watched) if (!e.isConnected) { watched.delete(e); avatarOf.delete(e); } else placeCard(e);
    noteCards(); placeAsides();
  }, 250);
}
function placeAsides() {
  for (const [e, o] of asides) {
    if (!e.isConnected) { asides.delete(e); continue; }
    if (!e.children.length || e.hidden) continue;
    // full size first; compact (o.tight) only when that fits nowhere — measured and set in one task: no flicker
    if (o.tight) e.classList.remove(o.tight);
    if (!placeAside(e, o.always) && o.tight) { e.classList.add(o.tight); placeAside(e, o.always); }
  }
}

// ── the smaller things that come and go (arrival banner, control-hint chips, toasts) ──
/** An activity card (snowball scoreboard, challenge card) is showing — as of the last 4 Hz check (no DOM read here). */
export const activityUp = () => cardUp;
/** Phone-sized layout: a touch screen, or a window narrower than the phone breakpoint (styles.css 759 px) or very short. */
const compactMq = matchMedia("(pointer: coarse), (max-width: 759px), (max-height: 500px)");
export const compact = () => compactMq.matches;

/** Everything a passing banner / chip / toast must not sit over: minimap, Story tracker, activity cards, on-screen controls. */
/** HUD chrome a passing thing should not cover either (top buttons + status chips, bottom bar, the E prompt). */
/** …and each other: the first-visit tips card, the control-hint chips, a toast. */
const CHROME = ".gt-btnrow, .gt-phone-btn, .gt-status, .gt-bottom .gt-btn, .gt-prompt, .gt-welcome:not(.out), .ob-keys, .gt-toast.is-in";
function busyRects(tracker = true, chrome = false, self?: HTMLElement): DOMRect[] {
  const els = [document.querySelector<HTMLElement>(".gt-mm"), ...(tracker ? document.querySelectorAll<HTMLElement>(".sy-tracker") : []),
    ...document.querySelectorAll<HTMLElement>(`${CONTROLS}, .joy${chrome ? `, ${CHROME}` : ""}`)];
  return [...els.filter((e) => !self?.contains(e)).map(box), ...[...watched].filter((e) => e !== self).map(cardBox)].filter((r): r is DOMRect => !!r);
}
/** Phones: the player's avatar while a card that keeps off it (the snowball scoreboard) is up — a toast must not
 * cover you mid-fight either. Projected fresh on every call (the chase camera moves it). */
function avatarRects(): DOMRect[] {
  if (!compact()) return [];
  const out: DOMRect[] = [];
  for (const [e, f] of avatarOf) if (cardBox(e)) { const r = f(); if (r) out.push(r); }
  return out;
}
/** `el` (showing) overlaps none of the busy areas. */
export function isClear(el: HTMLElement, tracker = true) {
  const r = box(el); if (!r) return true;
  return !busyRects(tracker).some((b) => over(r, b));
}

/**
 * A passing thing (toast column, arrival banner, control-hint chips) on a phone-sized screen: its usual spot runs over
 * the tracker, the minimap, an activity card, the touch controls or (snowball fight) your avatar. Move it to the nearest clear spot: its own place,
 * else a height just under / above one of those things, in the widest free stretch across at that height (narrowed to
 * fit, centred in it). Inline styles, reset first; returns whether it ended up clear (the caller may skip it when not).
 * Wide screens (unless `always`): its own place, untouched.
 */
export function placeAside(el: HTMLElement, always = false): boolean {
  const s = el.style;
  s.top = s.left = s.width = s.transform = s.bottom = "";
  if ((!always && !compact()) || el.hidden || !el.isConnected) return true;
  const av = avatarRects(); // mid-fight on a phone: your avatar too
  // must: never covered (minimap, tracker, cards, controls); then your avatar; busy: also the HUD chrome
  const must = busyRects(true, false, el), hard = [...must, ...av], busy = [...busyRects(true, true, el), ...av];
  const ok = () => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight - 8 && !busy.some((b) => over(r, b)); };
  if (ok()) return true;
  // nothing clean (tiny screens): the spot that covers the chrome only, else the least — the controls, cards, minimap
  // and tracker weigh most, your avatar less (a toast over you beats one over the Throw button), the chrome least
  let fall: { cost: number; css: string[] } | null = null;
  const note = () => {
    const r = el.getBoundingClientRect(), area = (b: DOMRect) => Math.max(0, Math.min(r.right, b.right) - Math.max(r.left, b.left)) * Math.max(0, Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top));
    const cost = must.reduce((a, b) => a + area(b) * 100, 0) + av.reduce((a, b) => a + area(b) * 30, 0) + busy.reduce((a, b) => a + area(b), 0) + (r.top < 0 || r.bottom > innerHeight - 8 ? 1e7 : 0);
    if (!fall || cost < fall.cost) fall = { cost, css: [s.top, s.left, s.width, s.transform, s.bottom] };
  };
  note();
  const r0 = el.getBoundingClientRect(), H = innerHeight, W = innerWidth;
  // a clean spot at least 200 px wide; failing that (a tall tracker + a card + the minimap on a narrow phone leave no
  // such gap) a narrower clean one (140 px: a portrait phone's free column); failing both, the same search clear of
  // only the controls / cards / minimap / tracker / avatar (over a status chip, say) — rather than the fallback over them
  for (const [obst, minW] of [[busy, 200], [busy, 140], [hard, 200], [hard, 140]] as [DOMRect[], number][]) {
    // candidate heights, nearest its own first: its own, under each thing, above each thing
    const ys = [r0.top, ...obst.map((b) => b.bottom + GAP), ...obst.map((b) => b.top - GAP - r0.height)]
      .filter((y) => y >= 8 && y + r0.height <= H - 8).sort((a, b) => Math.abs(a - r0.top) - Math.abs(b - r0.top));
    for (const y of ys) {
      let h = r0.height;
      for (let pass = 0; pass < 3; pass++) { // a narrower box is taller: measure again
        const band = obst.filter((b) => b.top < y + h + GAP && b.bottom > y - GAP).sort((a, b) => a.left - b.left);
        let L = 8, best: [number, number] = [0, 0];
        for (const b of [...band, { left: W - 8 + GAP, right: W } as DOMRect]) { const R = b.left - GAP; if (R - L > best[1] - best[0]) best = [L, R]; L = Math.max(L, b.right + GAP); }
        const room = best[1] - best[0];
        if (room < Math.min(minW, r0.width)) break;
        const w = Math.min(r0.width, room);
        s.transform = "none"; s.bottom = "auto"; s.top = `${y}px`; s.width = `${w}px`; s.left = `${best[0] + (room - w) / 2}px`;
        if (ok()) return true;
        note();
        const nh = el.getBoundingClientRect().height; if (nh <= h) break; h = nh;
      }
      s.top = s.left = s.width = s.transform = s.bottom = "";
    }
  }
  const f = fall as { cost: number; css: string[] } | null;
  if (f) [s.top, s.left, s.width, s.transform, s.bottom] = f.css;
  return !!f && f.cost < 100; // over the chrome a little at most: still fine to show
}

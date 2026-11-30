/**
 * Phone → Store (docs/SPECS.md §15): the cosmetics catalogue (shared/cosmetics.ts), bought with Bux.
 * "Decor" section (§10): dorm decor (shared/decor.ts) — several copies allowed — plus the home-dorm picker.
 * Open world: preview Bux + localStorage inventory on this device; Story Mode (signed in): buy_item() RPC
 * (0006_cosmetics.sql). In Story Mode "Wear" is the only way the student's look changes (wear_cosmetics(), 0015).
 * Follow-up: an in-world counter inside the Cornell Store building that opens this same view.
 */
import { GAME, type Look } from "../../../shared/config";
import { COSMETICS, SLOTS, isNumbered, listed, type Cosmetic, type Slot } from "../../../shared/cosmetics";
import type { Inventory } from "../progress/inventory";
import { DECOR, DECOR_CATS, type Decor, type DecorCat } from "../../../shared/decor";
import { hallRoom } from "../dorm/rooms";
import type { DecorInventory } from "../dorm/decor_inv";
import type { Hall } from "../dorm/halls";
import { track } from "../analytics";

export interface StoreHost {
  inv: Inventory;
  look(): Look;
  equip(l: Look): void;
  toast(t: string, ms?: number): void;
  /** New spendable balance after a purchase (HUD). */
  onBalance(n: number): void;
  preview(): boolean;
  /** The hoodie colour picked in the creator: taking off a store hoodie goes back to it. */
  baseHoodie?(): string;
  /** Dorm decor + home dorm (SPECS §10). */
  decor?: {
    inv: DecorInventory; placed(): Record<string, number>;
    halls: Hall[]; home(): Hall | undefined; setHome(fac: string): void; goHome(): void;
    /** Spendable Bux right now (minus market escrow). */
    available(): number;
  };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Small flat pictogram for an item (no libraries, no textures). */
export function itemIcon(c: Cosmetic, size = 44): string {
  const a = c.color, b = c.color2 ?? "#f3efe7";
  const paths: Record<Slot, string> = {
    hoodie: `<path d="M14 10l6-3h8l6 3 7 9-5 4-3-3v19H15V20l-3 3-5-4z" fill="${a}"/><path d="M20 7q4 6 8 0" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1.6"/>`,
    hat: c.style === "earmuffs"
      ? `<path d="M12 26a12 12 0 0 1 24 0" fill="none" stroke="${b}" stroke-width="3"/><circle cx="12" cy="28" r="6" fill="${a}"/><circle cx="36" cy="28" r="6" fill="${a}"/>`
      : c.style === "bucket"
        ? `<path d="M15 26l3-12h12l3 12z" fill="${a}"/><ellipse cx="24" cy="27" rx="16" ry="4" fill="${a}" stroke="rgba(0,0,0,.25)"/>`
        : `<path d="M11 30a13 13 0 0 1 26 0z" fill="${a}"/><rect x="10" y="28" width="28" height="6" rx="2" fill="${b}"/><circle cx="24" cy="13" r="4" fill="${b}"/>`,
    scarf: `<path d="M12 16q12 8 24 0v6q-12 8-24 0z" fill="${a}"/><path d="M16 22l-2 18h7l1-16z" fill="${c.style === "stripe" ? b : a}"/>${c.style === "long" ? `<rect x="14" y="36" width="7" height="3" fill="${b}"/>` : ""}`,
    pack: `<rect x="13" y="12" width="22" height="26" rx="6" fill="${a}"/><rect x="17" y="26" width="14" height="8" rx="2" fill="rgba(0,0,0,.18)"/>${c.style === "rolltop" ? `<rect x="12" y="9" width="24" height="6" rx="3" fill="${b}"/>` : `<path d="M19 12q5-6 10 0" fill="none" stroke="${a}" stroke-width="2.5"/>`}`,
    charm: `<ellipse cx="22" cy="30" rx="11" ry="7" fill="${a}"/><path d="M29 28q2-10 4-14" stroke="${c.style === "goose_gold" ? "#9c7d22" : "#1b1b1f"}" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="33" cy="13" r="3.6" fill="${c.style === "goose_gold" ? "#9c7d22" : "#1b1b1f"}"/><circle cx="34" cy="14.5" r="1.4" fill="#f3efe7"/><path d="M36 13l4 1-4 1z" fill="#1b1b1f"/>`,
    glasses: c.style === "shades"
      ? `<rect x="8" y="20" width="14" height="9" rx="3" fill="${b}" stroke="${a}" stroke-width="2"/><rect x="26" y="20" width="14" height="9" rx="3" fill="${b}" stroke="${a}" stroke-width="2"/><path d="M22 22h4" stroke="${a}" stroke-width="2"/>`
      : `<circle cx="16" cy="24" r="6" fill="none" stroke="${a}" stroke-width="2.4"/><circle cx="32" cy="24" r="6" fill="none" stroke="${a}" stroke-width="2.4"/><path d="M22 23q2-2 4 0" fill="none" stroke="${a}" stroke-width="2"/>`,
  };
  return `<svg class="st-ico" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">${paths[c.slot]}</svg>`;
}

/** Look with `c` worn (or taken off when already worn). */
export function toggleWorn(look: Look, c: Cosmetic, baseHoodie = "#b31b1b"): Look {
  const L = { ...look };
  const on = isWorn(look, c);
  if (c.slot === "hoodie") L.hoodie = on ? baseHoodie : c.color;
  if (c.slot === "hat") L.hatItem = on ? undefined : c.id;
  if (c.slot === "scarf") L.scarf = on ? undefined : c.id;
  if (c.slot === "pack") L.pack = on ? undefined : c.id;
  if (c.slot === "charm") L.charm = on ? undefined : c.id;
  if (c.slot === "glasses") L.glasses = on ? undefined : c.id;
  return L;
}
export function isWorn(look: Look, c: Cosmetic) {
  if (c.slot === "hoodie") return look.hoodie.toLowerCase() === c.color.toLowerCase();
  const k = c.slot === "hat" ? "hatItem" : c.slot;
  return (look as unknown as Record<string, unknown>)[k] === c.id;
}

/** Small flat pictogram for a decor item. */
export function decorIcon(d: Decor, size = 44): string {
  const a = d.color, b = d.color2 ?? "#f3efe7";
  const p: Record<DecorCat, string> = {
    rugs: `<ellipse cx="24" cy="30" rx="19" ry="9" fill="${a}"/><ellipse cx="24" cy="30" rx="12" ry="5.5" fill="none" stroke="${b}" stroke-width="2"/>`,
    posters: `<rect x="11" y="8" width="26" height="32" rx="1" fill="#f3efe7" stroke="#2b2c27" stroke-width="1.5"/><rect x="14" y="11" width="20" height="26" fill="${a}"/><path d="M14 31l7-8 5 5 4-3 4 4v8H14z" fill="${b}" opacity=".8"/>`,
    lights: `<path d="M6 14q18 16 36 0" fill="none" stroke="#2b2c27" stroke-width="1.6"/>${[10, 17, 24, 31, 38].map((x, i) => `<circle cx="${x}" cy="${14 + Math.sin((i / 4) * Math.PI) * 8 + 3}" r="3" fill="${a}"/>`).join("")}`,
    plants: `<path d="M17 30h14l-2 12H19z" fill="#c96f4a"/><ellipse cx="18" cy="22" rx="7" ry="4" fill="${a}" transform="rotate(-30 18 22)"/><ellipse cx="30" cy="20" rx="7" ry="4" fill="${a}" transform="rotate(30 30 20)"/><ellipse cx="24" cy="14" rx="4" ry="7" fill="${a}"/>`,
    furniture: `<rect x="10" y="16" width="28" height="22" rx="6" fill="${a}"/><rect x="10" y="30" width="28" height="8" rx="3" fill="rgba(0,0,0,.18)"/>`,
    things: `<ellipse cx="22" cy="31" rx="12" ry="8" fill="${a}"/><path d="M30 28q2-12 4-16" stroke="#1b1b1f" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="34" cy="12" r="3.6" fill="#1b1b1f"/>`,
  };
  return `<svg class="st-ico" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">${p[d.cat]}</svg>`;
}

export function createStore(host: StoreHost) {
  let filter: Slot | "all" = "all";
  let busy = "";
  let section: "wear" | "decor" = "wear";
  let dcat: DecorCat | "all" = "all";

  function renderDecor(el: HTMLElement) {
    const D = host.decor!, home = D.home(), placed = D.placed(), counts = D.inv.counts();
    const items = DECOR.filter((d) => (dcat === "all" || d.cat === dcat) && (!d.retired || (counts[d.id] ?? 0) > 0));
    const opts = (c: "North" | "West" | "Collegetown") => D.halls.filter((h) => h.campus === c).map((h) => `<option value="${h.fac}" ${home?.fac === h.fac ? "selected" : ""}>${esc(h.name)}</option>`).join("");
    const homeCard = `<div class="ph-row st-row"><div class="ph-main"><div class="ph-k">HOME DORM${home ? ` · ${esc(hallRoom(home.fac, home.t).name.toUpperCase())}` : ""}</div>
      <div class="st-t">${home ? esc(home.name) : "Not chosen yet"}</div>
      <div class="ph-s">${home ? `${home.campus} Campus · ${hallRoom(home.fac, home.t).w} × ${hallRoom(home.fac, home.t).d} m. Walk in and take the “Your room” door, or go straight there.` : "Choose North or West Campus — or walk into any residence hall and move in."}</div>
      <div class="st-chips" style="margin-top:8px"><select data-hall aria-label="Home dorm"><option value="">${home ? "Move to…" : "Choose a dorm…"}</option><optgroup label="North Campus">${opts("North")}</optgroup><optgroup label="West Campus">${opts("West")}</optgroup><optgroup label="Collegetown">${opts("Collegetown")}</optgroup></select></div></div>
      ${home ? `<button class="ph-go" data-home="1">Go to my room</button>` : ""}</div>`;
    const row = (d: Decor) => {
      const own = counts[d.id] ?? 0, pl = placed[d.id] ?? 0;
      const kind = d.kind === "wall" ? "WALL" : d.kind === "rug" ? "FLOOR · RUG" : d.surface ? "FLOOR OR DESK" : "FLOOR";
      return `<div class="ph-row st-row">${decorIcon(d)}<div class="ph-main"><div class="ph-k">${kind}${own ? ` · OWN ×${own}${pl ? `, ${pl} PLACED` : ""}` : ""}</div>
        <div class="st-t">${esc(d.name)}</div><div class="ph-s">${esc(d.blurb)}</div></div>
        <button class="ph-go st-buy" data-dbuy="${d.id}" ${busy === d.id ? "disabled" : ""}>${busy === d.id ? "…" : `${d.price} ${GAME.currencyShort}`}</button></div>`;
    };
    el.innerHTML = `
      <div class="st-bal"><span>Available</span><b>${D.available().toLocaleString()}</b> <i>${GAME.currencyShort}</i></div>
      <div class="st-chips"><button data-sec="wear">Clothes</button><button data-sec="decor" class="on">Decor</button></div>
      ${homeCard}
      <div class="st-chips"><button data-dc="all" class="${dcat === "all" ? "on" : ""}">All</button>${DECOR_CATS.map((c) => `<button data-dc="${c.cat}" class="${dcat === c.cat ? "on" : ""}">${c.label}</button>`).join("")}</div>
      ${items.map(row).join("")}
      <p class="ph-s st-foot">Original designs. Place decor in your room: Decorate (bottom left). ${GAME.currency} can't be bought with or exchanged for real money.</p>`;
    el.querySelectorAll<HTMLButtonElement>("[data-sec]").forEach((b) => (b.onclick = () => { section = b.dataset.sec as "wear" | "decor"; render(el); }));
    el.querySelectorAll<HTMLButtonElement>("[data-dc]").forEach((b) => (b.onclick = () => { dcat = b.dataset.dc as DecorCat | "all"; render(el); }));
    el.querySelector<HTMLSelectElement>("[data-hall]")?.addEventListener("change", (e) => { const v = (e.target as HTMLSelectElement).value; if (v) { D.setHome(v); render(el); } });
    el.querySelector<HTMLButtonElement>("[data-home]")?.addEventListener("click", () => D.goHome());
    el.querySelectorAll<HTMLButtonElement>("[data-dbuy]").forEach((b) => (b.onclick = async () => {
      const d = DECOR.find((x) => x.id === b.dataset.dbuy)!;
      if (busy) return;
      if (D.available() < d.price) { host.toast(`Not enough ${GAME.currencyShort}: ${d.name} costs ${d.price}.`); return; }
      busy = d.id; render(el);
      const r = await D.inv.buy(d);
      busy = "";
      if (r.ok) { track("decor_purchased", { item_id: d.id, category: d.cat, price: d.price, preview: host.preview() }); host.onBalance(r.balance); host.toast(`Bought ${d.name}. ${D.home() ? "Place it from Decorate in your room." : "Pick a home dorm to place it."}`, 4000); }
      else host.toast(r.reason);
      if (el.isConnected) render(el);
    }));
  }

  function row(c: Cosmetic) {
    const own = host.inv.count(c.id), worn = isWorn(host.look(), c);
    const left = host.inv.remaining.get(c.id);
    const serials = host.inv.serials(c.id);
    const numbered = isNumbered(c)
      ? `<span class="st-num">${serials.length ? `No. ${serials.map((s) => `${s}`).join(", ")} of ${c.supply}` : left !== undefined ? `${left} of ${c.supply} left` : `Numbered · ${c.supply} made`}</span>` : "";
    const btn = own
      ? `<button class="ph-go ${worn ? "st-worn" : ""}" data-wear="${c.id}">${worn ? "Wearing" : "Wear"}</button>`
      : left === 0 ? `<button class="ph-go" disabled>Sold out</button>`
        : `<button class="ph-go st-buy" data-buy="${c.id}" ${busy === c.id ? "disabled" : ""}>${busy === c.id ? "…" : `${c.price} ${GAME.currencyShort}`}</button>`;
    return `<div class="ph-row st-row">${itemIcon(c)}<div class="ph-main"><div class="ph-k">${esc(SLOTS.find((s) => s.slot === c.slot)!.label.toUpperCase())}${own > 1 ? ` · ×${own}` : ""}</div>
      <div class="st-t">${esc(c.name)}</div><div class="ph-s">${esc(c.blurb)} ${numbered}</div></div>${btn}</div>`;
  }

  function render(el: HTMLElement) {
    if (section === "decor" && host.decor) return renderDecor(el);
    const items = COSMETICS.filter((c) => (filter === "all" || c.slot === filter) && listed(c, host.inv.count(c.id)));
    const lockedNote = host.inv.locked.bux ? ` · ${host.inv.locked.bux} held by market bids` : "";
    el.innerHTML = `
      <div class="st-bal"><span>Available</span><b>${host.inv.available().toLocaleString()}</b> <i>${GAME.currencyShort}${lockedNote}</i></div>
      ${host.preview() ? `<p class="ph-s">Open-world ${GAME.currencyShort} and items stay on this device, separate from Story Mode.</p>` : ""}
      ${host.decor ? `<div class="st-chips"><button data-sec="wear" class="on">Clothes</button><button data-sec="decor">Decor</button></div>` : ""}
      <div class="st-chips"><button data-f="all" class="${filter === "all" ? "on" : ""}">All</button>${SLOTS.map((s) => `<button data-f="${s.slot}" class="${filter === s.slot ? "on" : ""}">${s.label}</button>`).join("")}</div>
      ${items.map(row).join("")}
      <p class="ph-s st-foot">Original designs, in-game only. ${GAME.currency} can't be bought with or exchanged for real money.</p>`;
    el.querySelectorAll<HTMLButtonElement>("[data-f]").forEach((b) => (b.onclick = () => { filter = b.dataset.f as Slot | "all"; render(el); }));
    el.querySelectorAll<HTMLButtonElement>("[data-sec]").forEach((b) => (b.onclick = () => { section = b.dataset.sec as "wear" | "decor"; render(el); }));
    el.querySelectorAll<HTMLButtonElement>("[data-wear]").forEach((b) => (b.onclick = () => {
      const c = COSMETICS.find((x) => x.id === b.dataset.wear)!;
      host.equip(toggleWorn(host.look(), c, host.baseHoodie?.())); render(el);
    }));
    el.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((b) => (b.onclick = async () => {
      const c = COSMETICS.find((x) => x.id === b.dataset.buy)!;
      if (busy) return;
      if (host.inv.available() < c.price) { host.toast(`Not enough ${GAME.currencyShort}: ${c.name} costs ${c.price}.`); return; }
      busy = c.id; render(el);
      const r = await host.inv.buy(c);
      busy = "";
      if (r.ok) {
        track("cosmetic_purchased", { item_id: c.id, slot: c.slot, price: c.price, preview: host.preview() });
        host.onBalance(r.balance);
        host.toast(`Bought ${c.name}${r.serial ? ` · No. ${r.serial} of ${c.supply}` : ""}. Wearing it now.`, 4000);
        if (!isWorn(host.look(), c)) host.equip(toggleWorn(host.look(), c, host.baseHoodie?.()));
      } else host.toast(r.reason);
      if (el.isConnected) render(el);
    }));
  }
  return { render, showDecor() { section = "decor"; } };
}

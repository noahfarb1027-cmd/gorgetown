import * as THREE from "three";
import { Avatar, lookStyle } from "../avatar";
import { HAIR_STYLES, HAIR_COLORS } from "../avatar_rig";
import { DEFAULT_LOOK, GAME, type Look } from "../../../shared/config";
import { COSMETICS, cosmetic, listed, type Slot } from "../../../shared/cosmetics";
import { itemIcon } from "./store";

/**
 * Avatar creator (docs/SPECS.md §6): editorial sheet with a live turntable preview.
 * Resolves with the chosen look (or null if dismissed). Renders into its own small canvas.
 */
const HOODIES = ["#b31b1b", "#1f2a44", "#2f5d3a", "#d9d2c3", "#3a3a3a", "#6b4fa0", "#c9772b", "#2f7fb3"];
const PANTS = ["#2b2f3a", "#4a3c2c", "#6d6a63", "#1d2733", "#8c7a5b"];
const SKINS = ["#f1c9a5", "#e0ac69", "#c68c5e", "#a56b43", "#7a4b2a", "#4f301b"];
const TOPS = ["Hoodie", "Jacket", "Tee", "Crewneck"];
const BOTTOMS = ["Auto", "Pants", "Shorts"];
const SHOES = ["#f2f2f2", "#1f2024", "#b31b1b", "#3d5a80", "#c9b48a"];
const NUMERIC = new Set(["hat", "hair", "top", "bottom", "build", "h"]);
const BUILDS = ["Slim", "Broad"];
const HEIGHTS: [number, string][] = [[-4, "Shorter"], [0, "Average"], [4, "Taller"]];
const HATS: [number, string][] = [[0, "None"], [1, "Beanie"], [2, "Cap"]];
const ITEM_ROWS: [Exclude<Slot, "hoodie" | "hat">, string, keyof Look][] = [["scarf", "Scarf", "scarf"], ["pack", "Backpack", "pack"], ["charm", "Backpack charm", "charm"], ["glasses", "Glasses", "glasses"]];

export interface CreatorOpts {
  /** Cosmetic shop ownership (SPECS §15). Unowned items show locked with their price. */
  owns?(id: string): boolean;
  /** Story Mode's first (and only) creator for an account (mode.ts): no "Later", and it says the student is for good. */
  once?: boolean;
}

export function openCreator(initial: Look = DEFAULT_LOOK, name = "You", opts: CreatorOpts = {}): Promise<Look | null> {
  return new Promise((resolve) => {
    const owns = (id: string) => !!opts.owns?.(id);
    let look: Look = { ...DEFAULT_LOOK, ...initial };
    // never keep an item the player doesn't own (e.g. sold on the market)
    for (const k of ["hatItem", "scarf", "pack", "charm", "glasses"] as const) if (look[k] && !owns(look[k]!)) look[k] = undefined;
    // v2 avatar fields: show the style an older saved look renders with (saved once the player confirms)
    { const st = lookStyle(look); look = { ...look, hair: look.hair ?? st.hair, hairColor: look.hairColor ?? st.hairColor, top: look.top ?? 0, bottom: look.bottom ?? 0, shoes: look.shoes ?? st.shoes, build: look.build ?? st.build }; }
    const shopHoodie = COSMETICS.filter((c) => c.slot === "hoodie");
    if (shopHoodie.some((c) => c.color === look.hoodie && !owns(c.id))) look.hoodie = DEFAULT_LOOK.hoodie;
    const lock = (id: string) => { const c = cosmetic(id)!; return owns(id) ? "" : `<em class="cr-lock">${c.price}</em>`; };
    const chip = (id: string, label: string) => `<button class="cr-chip ${owns(id) ? "" : "locked"}" data-id="${id}" title="${label}${owns(id) ? "" : ` · ${cosmetic(id)!.price} ${GAME.currencyShort} in the Store`}">${itemIcon(cosmetic(id)!, 26)}<span>${label}</span>${lock(id)}</button>`;
    const root = document.createElement("div");
    root.className = "gt-creator";
    root.innerHTML = `
      <div class="gt-creator-card" role="dialog" aria-label="Make your student">
        <div class="gt-creator-head"><span class="kicker">${opts.once ? "STORY MODE · YOUR STUDENT FOR ALL FOUR YEARS" : "YOUR CHARACTER · STEP 1"}</span><h2>Make your student</h2>${opts.once ? `<p class="cr-once">You make your student once. After this only items from the Store can change — a new student means Settings → Play → Restart Story Mode.</p>` : ""}</div>
        <div class="gt-creator-body">
          <canvas class="gt-creator-stage" width="520" height="620"></canvas>
          <div class="gt-creator-opts">
            <label>Hoodie</label><div class="sw" data-k="hoodie">${HOODIES.map((c) => `<button style="--c:${c}" data-v="${c}" aria-label="${c}"></button>`).join("")}${shopHoodie.map((c) => `<button style="--c:${c.color}" data-v="${c.color}" data-item="${c.id}" class="${owns(c.id) ? "" : "locked"}" aria-label="${c.name}" title="${c.name}${owns(c.id) ? "" : ` · ${c.price} ${GAME.currencyShort} in the Store`}">${owns(c.id) ? "" : `<em class="cr-lock">${c.price}</em>`}</button>`).join("")}</div>
            <label>Build</label><div class="seg" data-k="build">${BUILDS.map((t, i) => `<button data-v="${i}">${t}</button>`).join("")}</div>
            <label>Height</label><div class="seg" data-k="h">${HEIGHTS.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join("")}</div>
            <label>Top</label><div class="seg" data-k="top">${TOPS.map((t, i) => `<button data-v="${i}">${t}</button>`).join("")}</div>
            <label>Pants</label><div class="sw" data-k="pants">${PANTS.map((c) => `<button style="--c:${c}" data-v="${c}"></button>`).join("")}</div>
            <label>Bottoms</label><div class="seg" data-k="bottom">${BOTTOMS.map((t, i) => `<button data-v="${i}" ${i === 0 ? 'title="Shorts when it is warm out"' : ""}>${t}</button>`).join("")}</div>
            <label>Shoes</label><div class="sw" data-k="shoes">${SHOES.map((c) => `<button style="--c:${c}" data-v="${c}"></button>`).join("")}</div>
            <label>Skin</label><div class="sw" data-k="skin">${SKINS.map((c) => `<button style="--c:${c}" data-v="${c}"></button>`).join("")}</div>
            <label>Hair</label><div class="seg cr-wrap" data-k="hair">${HAIR_STYLES.map((t, i) => `<button data-v="${i}">${t}</button>`).join("")}</div>
            <label>Hair colour</label><div class="sw" data-k="hairColor">${HAIR_COLORS.map((c) => `<button style="--c:${c}" data-v="${c}"></button>`).join("")}</div>
            <label>Hat</label><div class="cr-items" data-slot="hat">${HATS.map(([v, l]) => `<button class="cr-chip" data-hat="${v}"><span>${l}</span></button>`).join("")}${COSMETICS.filter((c) => c.slot === "hat" && listed(c, owns(c.id) ? 1 : 0)).map((c) => chip(c.id, c.name)).join("")}</div>
            ${ITEM_ROWS.map(([slot, label]) => `<label>${label}</label><div class="cr-items" data-slot="${slot}"><button class="cr-chip" data-id=""><span>${slot === "pack" ? "Standard" : "None"}</span></button>${COSMETICS.filter((c) => c.slot === slot && listed(c, owns(c.id) ? 1 : 0)).map((c) => chip(c.id, c.name)).join("")}</div>`).join("")}
            <p class="cr-hint" aria-live="polite">Locked items are in Phone → Store.</p>
            <label>Puffer jacket</label><div class="seg" data-k="goose"><button data-v="0">No</button><button data-v="1">Yes</button></div>
            <label>Hockey jersey number</label><input class="num" type="number" min="0" max="99" placeholder="none" value="${look.jersey || ""}" />
          </div>
        </div>
        <div class="gt-creator-foot">${opts.once ? "" : `<button class="ghost" data-a="skip">Later</button>`}<button class="ink" data-a="done">${opts.once ? "This is my student" : "Walk onto campus"}</button></div>
      </div>`;
    document.getElementById("ui")!.appendChild(root);

    const canvas = root.querySelector("canvas")!;
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight("#fff6ea", "#5a5046", 1.6));
    const key = new THREE.DirectionalLight("#ffffff", 2.2); key.position.set(2, 4, 3); scene.add(key);
    const cam = new THREE.PerspectiveCamera(30, canvas.width / canvas.height, 0.1, 50);
    cam.position.set(0, 1.3, 4.6); cam.lookAt(0, 1.0, 0); // whole figure + name tag (≈ 2.2 m)
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.04, 48), new THREE.MeshStandardMaterial({ color: "#e8e0d0", roughness: 0.9 }));
    disc.position.y = -0.02; scene.add(disc);
    // turntable: the feet turn with the body (no stepping on the spot). LOD and update rate go by this preview camera,
    // not the game camera (hundreds of metres away: low-detail mesh, updated every 8th frame, the pack spring flung)
    const make = () => { const a = new Avatar(look, name); a.footLock = false; a.viewer = cam; scene.add(a.root); return a; };
    let av = make();
    const rebuild = () => { av.dispose(); av = make(); mark(); };
    const mark = () => {
      root.querySelectorAll<HTMLElement>("[data-k]").forEach((grp) => {
        const k = grp.dataset.k as keyof Look;
        grp.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
          const v = b.dataset.v!, cur = String(k === "goose" ? (look.goose ? 1 : 0) : k === "h" ? (look.h ?? 0) : look[k]);
          b.classList.toggle("on", v === cur);
        });
      });
      root.querySelectorAll<HTMLElement>("[data-slot]").forEach((grp) => {
        const slot = grp.dataset.slot as Slot;
        const cur = slot === "hat" ? look.hatItem : (look as unknown as Record<string, string | undefined>)[slot];
        grp.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
          const on = b.dataset.hat !== undefined ? !look.hatItem && String(look.hat) === b.dataset.hat : (b.dataset.id || undefined) === cur;
          b.classList.toggle("on", on);
        });
      });
    };
    const hint = root.querySelector<HTMLElement>(".cr-hint")!;
    const locked = (id: string) => { const c = cosmetic(id)!; hint.textContent = `${c.name}: ${c.price} ${GAME.currencyShort} in Phone → Store.`; hint.classList.add("on"); };
    root.querySelectorAll<HTMLElement>("[data-slot]").forEach((grp) => grp.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button"); if (!b) return;
      const slot = grp.dataset.slot as Slot;
      if (b.dataset.hat !== undefined) { look = { ...look, hat: Number(b.dataset.hat), hatItem: undefined }; rebuild(); return; }
      const id = b.dataset.id || undefined;
      if (id && !owns(id)) { locked(id); return; }
      look = { ...look, [slot === "hat" ? "hatItem" : slot]: id } as Look;
      rebuild();
    }));
    root.querySelectorAll<HTMLElement>("[data-k]").forEach((grp) => grp.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button"); if (!b) return;
      const k = grp.dataset.k!, v = b.dataset.v!;
      if (b.dataset.item && !owns(b.dataset.item)) { locked(b.dataset.item); return; }
      look = { ...look, [k]: NUMERIC.has(k) ? Number(v) : k === "goose" ? v === "1" : v } as Look;
      if (k === "h" && !look.h) delete look.h;
      rebuild();
    }));
    const num = root.querySelector<HTMLInputElement>(".num")!;
    num.addEventListener("input", () => { const n = Math.max(0, Math.min(99, Math.floor(Number(num.value) || 0))); look = { ...look, jersey: n }; rebuild(); });
    mark();
    let alive = true, held = false, t = 0, last = performance.now();
    const frame = (dt: number) => {
      t += dt;
      av.root.rotation.y = Math.sin(t * 0.6) * 0.9 + t * 0.15; av.anim = 0; av.tick(dt, 0);
      r.render(scene, cam);
    };
    const loop = () => {
      if (!alive) return;
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (!held) frame(dt);
      requestAnimationFrame(loop);
    };
    loop();
    // QA (scripts/qa/backpack.cjs): the preview avatar, and fixed steps of this loop (the rAF loop pauses while held)
    (window as unknown as { __gtCreator?: unknown }).__gtCreator = { avatar: () => av, hold: (on: boolean) => { held = on; last = performance.now(); }, step: (dt: number) => frame(dt) };
    const close = (v: Look | null) => { alive = false; av.dispose(); r.dispose(); root.remove(); delete (window as unknown as { __gtCreator?: unknown }).__gtCreator; resolve(v); };
    root.querySelector('[data-a="done"]')!.addEventListener("click", () => close(look));
    root.querySelector('[data-a="skip"]')?.addEventListener("click", () => close(null));
  });
}

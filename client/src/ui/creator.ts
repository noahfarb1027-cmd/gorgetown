import * as THREE from "three";
import { Avatar } from "../avatar";
import { DEFAULT_LOOK, type Look } from "../../../shared/config";

/**
 * Avatar creator (docs/SPECS.md §6): editorial sheet with a live turntable preview.
 * Resolves with the chosen look (or null if dismissed). Renders into its own small canvas.
 */
const HOODIES = ["#b31b1b", "#1f2a44", "#2f5d3a", "#d9d2c3", "#3a3a3a", "#6b4fa0", "#c9772b", "#2f7fb3"];
const PANTS = ["#2b2f3a", "#4a3c2c", "#6d6a63", "#1d2733", "#8c7a5b"];
const SKINS = ["#f1c9a5", "#e0ac69", "#c68c5e", "#a56b43", "#7a4b2a", "#4f301b"];
const HATS: [number, string][] = [[0, "None"], [1, "Beanie"], [2, "Cap"]];

export function openCreator(initial: Look = DEFAULT_LOOK, name = "You"): Promise<Look | null> {
  return new Promise((resolve) => {
    let look: Look = { ...DEFAULT_LOOK, ...initial };
    const root = document.createElement("div");
    root.className = "gt-creator";
    root.innerHTML = `
      <div class="gt-creator-card" role="dialog" aria-label="Make your student">
        <div class="gt-creator-head"><span class="kicker">ORIENTATION · STEP 1</span><h2>Make your student</h2></div>
        <div class="gt-creator-body">
          <canvas class="gt-creator-stage" width="520" height="620"></canvas>
          <div class="gt-creator-opts">
            <label>Hoodie</label><div class="sw" data-k="hoodie">${HOODIES.map((c) => `<button style="--c:${c}" data-v="${c}" aria-label="${c}"></button>`).join("")}</div>
            <label>Pants</label><div class="sw" data-k="pants">${PANTS.map((c) => `<button style="--c:${c}" data-v="${c}"></button>`).join("")}</div>
            <label>Skin</label><div class="sw" data-k="skin">${SKINS.map((c) => `<button style="--c:${c}" data-v="${c}"></button>`).join("")}</div>
            <label>Hat</label><div class="seg" data-k="hat">${HATS.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join("")}</div>
            <label>Puffer jacket</label><div class="seg" data-k="goose"><button data-v="0">No</button><button data-v="1">Yes</button></div>
            <label>Hockey jersey number</label><input class="num" type="number" min="0" max="99" placeholder="none" value="${look.jersey || ""}" />
          </div>
        </div>
        <div class="gt-creator-foot"><button class="ghost" data-a="skip">Later</button><button class="ink" data-a="done">Walk onto campus</button></div>
      </div>`;
    document.getElementById("ui")!.appendChild(root);

    const canvas = root.querySelector("canvas")!;
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight("#fff6ea", "#5a5046", 1.6));
    const key = new THREE.DirectionalLight("#ffffff", 2.2); key.position.set(2, 4, 3); scene.add(key);
    const cam = new THREE.PerspectiveCamera(30, canvas.width / canvas.height, 0.1, 50);
    cam.position.set(0, 1.25, 4.2); cam.lookAt(0, 0.92, 0);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.04, 48), new THREE.MeshStandardMaterial({ color: "#e8e0d0", roughness: 0.9 }));
    disc.position.y = -0.02; scene.add(disc);
    let av = new Avatar(look, name);
    scene.add(av.root);
    const rebuild = () => { scene.remove(av.root); av = new Avatar(look, name); scene.add(av.root); mark(); };
    const mark = () => {
      root.querySelectorAll<HTMLElement>("[data-k]").forEach((grp) => {
        const k = grp.dataset.k as keyof Look;
        grp.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
          const v = b.dataset.v!, cur = String(k === "goose" ? (look.goose ? 1 : 0) : look[k]);
          b.classList.toggle("on", v === cur);
        });
      });
    };
    root.querySelectorAll<HTMLElement>("[data-k]").forEach((grp) => grp.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button"); if (!b) return;
      const k = grp.dataset.k!, v = b.dataset.v!;
      look = { ...look, [k]: k === "hat" ? Number(v) : k === "goose" ? v === "1" : v } as Look;
      rebuild();
    }));
    const num = root.querySelector<HTMLInputElement>(".num")!;
    num.addEventListener("input", () => { const n = Math.max(0, Math.min(99, Math.floor(Number(num.value) || 0))); look = { ...look, jersey: n }; rebuild(); });
    mark();
    let alive = true, t = 0, last = performance.now();
    const loop = () => {
      if (!alive) return;
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      av.root.rotation.y = Math.sin(t * 0.6) * 0.9 + t * 0.15; av.anim = 0; av.tick(dt, 0);
      r.render(scene, cam); requestAnimationFrame(loop);
    };
    loop();
    const close = (v: Look | null) => { alive = false; r.dispose(); root.remove(); resolve(v); };
    root.querySelector('[data-a="done"]')!.addEventListener("click", () => close(look));
    root.querySelector('[data-a="skip"]')!.addEventListener("click", () => close(null));
  });
}

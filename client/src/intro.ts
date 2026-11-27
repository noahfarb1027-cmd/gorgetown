import * as THREE from "three";

/**
 * First-visit fly-in over our own world (docs/SPECS.md §7, fallback without Google tiles):
 * high above Cayuga Lake → down the valley → up Libe Slope past McGraw Tower → settle behind the player.
 * Skippable (tap / any key). Resolves when done. Plays once per device unless ?intro=1.
 */
export function shouldPlayIntro(): boolean {
  const q = new URLSearchParams(location.search).get("intro");
  if (q === "1") return true;
  if (q === "0") return false;
  try { return !localStorage.getItem("gt_intro_seen"); } catch { return false; }
}

export function flyIn(opts: {
  camera: THREE.PerspectiveCamera;
  heightAt: (x: number, z: number) => number;
  tower: THREE.Vector3; // McGraw Tower base
  end: { pos: THREE.Vector3; look: THREE.Vector3 }; // where the normal follow camera will be
  frame: (dt: number, focus: THREE.Vector3) => void; // renders one frame (world.update + render)
  title?: string;
}): Promise<void> {
  const { camera, tower, end } = opts;
  try { localStorage.setItem("gt_intro_seen", "1"); } catch { /* ignore */ }
  // key frames (game coords: x east, z south). Cayuga Lake lies NW of campus.
  const T = tower;
  const keys: { p: THREE.Vector3; l: THREE.Vector3; t: number }[] = [
    { p: new THREE.Vector3(T.x - 2600, T.y + 900, T.z - 4200), l: new THREE.Vector3(T.x, T.y, T.z), t: 0 },
    { p: new THREE.Vector3(T.x - 1500, T.y + 380, T.z - 1700), l: new THREE.Vector3(T.x, T.y + 20, T.z), t: 3.2 },
    { p: new THREE.Vector3(T.x - 520, T.y + 70, T.z - 140), l: new THREE.Vector3(T.x, T.y + 35, T.z), t: 6.2 },
    { p: new THREE.Vector3(T.x - 120, T.y + 48, T.z - 40), l: new THREE.Vector3(T.x + 60, T.y + 20, T.z - 80), t: 8.4 },
    { p: end.pos.clone(), l: end.look.clone(), t: 10.5 },
  ];
  const curveP = new THREE.CatmullRomCurve3(keys.map((k) => k.p), false, "centripetal");
  const curveL = new THREE.CatmullRomCurve3(keys.map((k) => k.l), false, "centripetal");
  const total = keys[keys.length - 1].t;
  // title card
  const card = document.createElement("div");
  card.className = "gt-intro";
  card.innerHTML = `<div class="gt-intro-k">ITHACA, NEW YORK</div><div class="gt-intro-t">${opts.title ?? "Gorge Town"}</div><div class="gt-intro-s">Tap to skip</div>`;
  document.getElementById("ui")!.appendChild(card);
  return new Promise((resolve) => {
    let t = 0, last = performance.now(), done = false;
    const focus = new THREE.Vector3();
    const finish = () => { if (done) return; done = true; card.classList.add("out"); setTimeout(() => card.remove(), 700); removeEventListener("keydown", finish); removeEventListener("pointerdown", finish); resolve(); };
    addEventListener("keydown", finish); addEventListener("pointerdown", finish);
    const step = () => {
      if (done) return;
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      const u = Math.min(1, t / total), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; // ease in-out
      const p = curveP.getPoint(e), l = curveL.getPoint(e);
      const floor = opts.heightAt(p.x, p.z) + 6; if (p.y < floor && u < 0.95) p.y = floor;
      camera.position.copy(p); camera.lookAt(l);
      focus.set(l.x, opts.heightAt(l.x, l.z), l.z);
      opts.frame(dt, focus);
      if (u > 0.25) card.classList.add("dim");
      if (u >= 1) return finish();
      requestAnimationFrame(step);
    };
    step();
  });
}

/**
 * Optional desktop mouselook (Settings → Camera → Mouselook, default off; docs/GAME-AUDIT.md A4): click the 3D view to
 * lock the pointer, Esc (the browser's own) releases it. Phones and touch screens never lock. While locked the mouse
 * turns the camera with the same rates as dragging (player.ts), times the sensitivity and invert settings. The lock
 * lets go on its own when a panel key is pressed (map, phone, help, search, challenge, interact) or when something
 * covers the middle of the view, so the UI stays clickable.
 */
import * as THREE from "three";
import type { Input } from "../player";
import { keymap, type ActionId } from "../input/keymap";
import { lookSettings } from "./settings";

const RELEASE: readonly ActionId[] = ["map", "search", "phone", "help", "challenge", "interact", "photo"];

export function setupMouseLock(canvas: HTMLElement, input: Input) {
  if (matchMedia("(pointer: coarse)").matches || !("requestPointerLock" in canvas)) return;
  const locked = () => document.pointerLockElement === canvas;
  const release = () => { if (locked()) document.exitPointerLock(); };
  lookSettings.onLockOff = release;
  canvas.addEventListener("click", () => {
    if (!lookSettings.mouseLock || locked()) return;
    try { const r = canvas.requestPointerLock() as unknown; if (r instanceof Promise) r.catch(() => { /* denied */ }); } catch { /* unsupported */ }
  });
  let checkT = 0;
  document.addEventListener("mousemove", (e) => {
    if (!locked()) return;
    input.yaw -= e.movementX * 0.006 * lookSettings.sens;
    input.pitch = THREE.MathUtils.clamp(input.pitch + e.movementY * 0.004 * lookSettings.sens * lookSettings.ySign, input.pitchMin, input.pitchMax);
    const now = performance.now();
    if (now - checkT > 250) { checkT = now; const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2); if (el && el !== canvas) release(); }
  });
  addEventListener("keydown", (e) => { if (locked() && RELEASE.some((a) => keymap.matches(a, e))) release(); }, true);
  addEventListener("blur", release);
}

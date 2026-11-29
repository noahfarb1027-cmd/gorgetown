/**
 * The yearbook (docs/STORY.md §14): a memory photo for the big days — move-in, Convocation, Dragon Day, Homecoming,
 * Slope Day, and a couple of random encounters (the 3 a.m. fire alarm, a rainbow, a snow day). Each photo is a small
 * JPEG rendered from the live world with its own camera into an offscreen target (no flash on screen), framed on you
 * when you're outdoors nearby, else on the place itself. Stored in localStorage "gt_story_yearbook_v1" (≈ 15 KB each),
 * shown as a yearbook page at Commencement (finale.ts) and in Phone → Story → Record.
 */
import * as THREE from "three";
import { esc } from "./ui";

const KEY = "gt_story_yearbook_v1";
const W = 360, H = 240;

export interface Photo { id: string; caption: string; sub: string; img: string | null; at: number }

export function photos(): Photo[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function store(list: Photo[]) {
  for (let n = list.length; n >= 0; n--) { // quota: drop the oldest images (keep the captions) until it fits
    try { localStorage.setItem(KEY, JSON.stringify(list)); return; } catch { const i = list.findIndex((p) => p.img); if (i < 0) return; list[i] = { ...list[i], img: null }; }
  }
}
export function addPhoto(p: Photo) { const l = photos().filter((x) => x.id !== p.id); l.push(p); store(l); }
export function resetYearbook() { try { localStorage.removeItem(KEY); } catch { /* private mode */ } }

/** ACES-ish filmic curve + sRGB on 0..1 linear (the offscreen target skips the post pipeline's tone mapping). */
const tone = (x: number) => { x *= 0.9; const y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); const c = Math.min(1, Math.max(0, y)); return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };

/**
 * Render `scene` from a camera at `from` looking at `to` into a W×H JPEG data URL (a warm, slightly faded print).
 * Returns null if anything fails (the page then shows an illustrated placeholder).
 */
export function snap(renderer: THREE.WebGLRenderer, scene: THREE.Scene, from: THREE.Vector3, to: THREE.Vector3): string | null {
  let rt: THREE.WebGLRenderTarget | null = null;
  try {
    const cam = new THREE.PerspectiveCamera(52, W / H, 0.25, 6000);
    cam.position.copy(from); cam.lookAt(to); cam.updateMatrixWorld(true);
    rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.UnsignedByteType, depthBuffer: true, samples: 0 });
    const prev = renderer.getRenderTarget(), prevAuto = renderer.autoClear, prevXR = renderer.xr.enabled;
    renderer.xr.enabled = false; renderer.autoClear = true;
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
    const px = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
    renderer.setRenderTarget(prev); renderer.autoClear = prevAuto; renderer.xr.enabled = prevXR;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d"); if (!g) return null;
    const img = g.createImageData(W, H), LUT = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) LUT[i] = Math.round(tone(i / 255) * 255);
    let sum = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const s = ((H - 1 - y) * W + x) * 4, d = (y * W + x) * 4; // GL rows are bottom-up
      // print look: lifted blacks, a little warmth, soft vignette
      const vx = x / W - 0.5, vy = y / H - 0.5, v = 1 - 0.55 * (vx * vx + vy * vy);
      const r = LUT[px[s]], gg = LUT[px[s + 1]], b = LUT[px[s + 2]];
      img.data[d] = (14 + r * 0.92 + 6) * v; img.data[d + 1] = (12 + gg * 0.9) * v; img.data[d + 2] = (10 + b * 0.84) * v; img.data[d + 3] = 255;
      sum += r + gg + b;
    }
    if (sum / (W * H * 3) < 3) return null; // nothing rendered (context lost / not ready)
    g.putImageData(img, 0, 0);
    return cv.toDataURL("image/jpeg", 0.72);
  } catch (e) { console.warn("yearbook snap", e); return null; }
  finally { rt?.dispose(); }
}

/** Illustrated stand-in for a photo that couldn't be taken (indoors, offline GPU). */
const placeholder = (p: Photo) => `<div class="sy-yb-ph" aria-hidden="true"><span>${esc(p.caption.slice(0, 1))}</span></div>`;

/** The yearbook page: polaroids with handwritten-style captions. */
export function yearbookHtml(list: Photo[], o: { name: string; classYear: number; decisions?: [string, string][] }) {
  const items = list.slice(0, 12).map((p, i) => `<figure class="sy-yb-p" style="--r:${((i * 37) % 7) - 3}deg">${p.img ? `<img src="${p.img}" alt="${esc(p.caption)}">` : placeholder(p)}<figcaption><b>${esc(p.caption)}</b><span>${esc(p.sub)}</span></figcaption></figure>`).join("");
  return `<div class="sy-yb"><div class="sy-k">GORGE TOWN YEARBOOK · CLASS OF ${o.classYear}</div><h2 class="sy-h">${esc(o.name)}: four years in pictures</h2>
    ${items ? `<div class="sy-yb-grid">${items}</div>` : `<p class="sy-p">No photos this time — the big days (Dragon Day, Homecoming, Slope Day) each leave one.</p>`}
    ${o.decisions?.length ? decisionsHtml(o.decisions) : ""}</div>`;
}

/** The key decisions of a story (branches.ts decisions()) as a recap block: the yearbook page and Phone → Story → Record. */
export function decisionsHtml(rows: [string, string][]) {
  return `<div class="sy-k" style="margin-top:16px">THE CHOICES THAT MADE YOUR FOUR YEARS</div><div class="sy-dec">${rows.map(([k, v]) => `<div><b>${esc(k)}</b><span>${esc(v)}</span></div>`).join("")}</div>`;
}

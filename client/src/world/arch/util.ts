import * as THREE from "three";
import type { FeatureSide } from "../types";

export type RGB = [number, number, number];

/** FNV-1a string hash → uint32. */
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Integer hash → [0,1). */
export function hash01(a: number, b = 0, c = 0): number {
  let h = (a | 0) * 374761393 + (b | 0) * 668265263 + (c | 0) * 2147483647;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const _c = new THREE.Color();
const colCache = new Map<string, RGB>();
/** "#rrggbb" (sRGB) → linear working-space RGB, cached. */
export function lin(hex: string | undefined | null, fallback = "#888888"): RGB {
  const k = hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : fallback;
  let v = colCache.get(k);
  if (!v) {
    _c.set(k);
    v = [_c.r, _c.g, _c.b];
    colCache.set(k, v);
  }
  return v;
}
export const mulRGB = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

export function hexOf(c: RGB): string {
  _c.setRGB(c[0], c[1], c[2]);
  return "#" + _c.getHexString();
}

/** Shift an sRGB hex colour in HSL space. */
export function shiftHex(hex: string, dh: number, ds: number, dl: number): string {
  _c.set(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  _c.getHSL(hsl, THREE.SRGBColorSpace);
  _c.setHSL((hsl.h + dh + 1) % 1, clamp(hsl.s + ds, 0, 1), clamp(hsl.l + dl, 0, 1), THREE.SRGBColorSpace);
  return "#" + _c.getHexString();
}
export function hslOf(hex: string): { h: number; s: number; l: number } {
  _c.set(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  _c.getHSL(hsl, THREE.SRGBColorSpace);
  return hsl;
}

/** Bearing in degrees (0 = north/-z, 90 = east/+x) of a horizontal direction. */
export function bearingOf(nx: number, nz: number): number {
  const b = (Math.atan2(nx, -nz) * 180) / Math.PI;
  return (b + 360) % 360;
}
export function sideBearing(side: FeatureSide): number {
  if (typeof side === "number") return ((side % 360) + 360) % 360;
  return side === "N" ? 0 : side === "E" ? 90 : side === "S" ? 180 : 270;
}
export function angDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
export function compassOf(bearing: number): "N" | "E" | "S" | "W" {
  const b = ((bearing % 360) + 360) % 360;
  return b < 45 || b >= 315 ? "N" : b < 135 ? "E" : b < 225 ? "S" : "W";
}

export function ringArea(r: ArrayLike<ArrayLike<number>>): number {
  let a = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function pointInRing(x: number, z: number, r: ArrayLike<ArrayLike<number>>): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

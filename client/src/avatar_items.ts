/**
 * Cosmetic shop items on the avatar (docs/SPECS.md §15). Every equipped item (hat, glasses, scarf, backpack,
 * charm) is built in the avatar's BODY space (the group Avatar.SCALE is applied to; the head group sits at
 * y = 0.95 inside it and never moves on its own) and merged into ONE vertex-coloured mesh, so accessories cost a
 * single draw call per avatar no matter how many are worn. All avatars share one material.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Look } from "../../shared/config";
import { cosmetic, type Cosmetic } from "../../shared/cosmetics";

let shared: THREE.MeshStandardMaterial | null = null;
const material = () => (shared ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));

const HEAD_Y = 0.95; // head group origin in body space

function shade(hex: string, k: number) { const c = new THREE.Color(hex); c.multiplyScalar(k); return c; }

type RBox = (w: number, h: number, d: number, r?: number) => THREE.BufferGeometry;

export function buildAccessories(L: Look, roundedBox: RBox): { mesh: THREE.Mesh | null; replacesPack: boolean } {
  const parts: THREE.BufferGeometry[] = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
  const add = (g: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const geo = g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal") geo.deleteAttribute(k);
    m4.compose(pv.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), sv.set(sx, sy, sz));
    geo.applyMatrix4(m4);
    const c = color instanceof THREE.Color ? color : new THREE.Color(color), n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(geo);
  };

  const hat = slotItem(L.hatItem, "hat");
  // Real extents (roundedBox(w,h,d,r) is (w+2r) × (h+2r) × d): head 0.92 × 0.90 × 0.52 centred at HEAD_Y → top at
  // y 1.40, sides x ±0.46, face z −0.26; torso x ±0.50, top y 0.78; head/torso seam ≈ y 0.5–0.78.
  if (hat) {
    const c = hat.color, c2 = hat.color2 ?? "#ffffff";
    if (hat.style === "bucket") {
      add(roundedBox(0.7, 0.06, 0.58, 0.12), c, 0, HEAD_Y + 0.41, 0); // crown: 0.94 × 0.30 × 0.58
      add(roundedBox(0.9, 0.01, 0.6, 0.03), shade(c, 0.68), 0, HEAD_Y + 0.3, 0); // band
      add(new THREE.CylinderGeometry(1, 1, 0.03, 28), shade(c, 0.92), 0, HEAD_Y + 0.27, 0, 0, 0, 0, 0.7, 1, 0.48); // brim
    } else if (hat.style === "earmuffs") {
      add(new THREE.TorusGeometry(0.48, 0.028, 6, 22, Math.PI), c2, 0, HEAD_Y + 0.02, 0);
      for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.15, 12, 10), c, sx * 0.49, HEAD_Y - 0.02, 0, 0, 0, 0, 0.45, 1, 1);
    } else { // pom beanie
      add(roundedBox(0.68, 0.06, 0.58, 0.14), c, 0, HEAD_Y + 0.44, 0); // 0.96 × 0.34 × 0.58
      add(roundedBox(0.9, 0.02, 0.6, 0.04), c2, 0, HEAD_Y + 0.3, 0); // cuff stripe
      add(new THREE.SphereGeometry(0.1, 10, 8), c2, 0, HEAD_Y + 0.65, 0);
    }
  }

  const gl = slotItem(L.glasses, "glasses");
  if (gl) {
    const y = HEAD_Y + 0.035, z = -0.285;
    const outer = gl.style === "shades" ? 0.205 : 0.192;
    if (gl.style === "shades") {
      for (const sx of [-0.12, 0.12]) add(new THREE.BoxGeometry(0.17, 0.1, 0.02), gl.color2 ?? "#223", sx, y, z);
      add(new THREE.BoxGeometry(0.44, 0.028, 0.03), gl.color, 0, y + 0.05, z);
    } else {
      for (const sx of [-0.12, 0.12]) add(new THREE.TorusGeometry(0.072, 0.014, 6, 16), gl.color, sx, y, z);
      add(new THREE.BoxGeometry(0.1, 0.016, 0.016), gl.color, 0, y + 0.01, z);
    }
    // arms: from the outer lens edge back around the rounded head corner to the side (x ±0.47, z ≈ −0.02)
    const dx = 0.47 - outer, dz = 0.265, len = Math.hypot(dx, dz), ang = Math.atan2(dx, dz);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.016, 0.018, len), gl.color, s * (outer + dx / 2), y + 0.02, z + dz / 2, 0, s * ang, 0);
  }

  const sc = slotItem(L.scarf, "scarf");
  if (sc) {
    const c = sc.color, c2 = sc.color2 ?? shade(c, 0.8);
    const g = L.goose ? 1.12 : 1; // puffer torso is scaled 1.12 × 1.05 × 1.18
    const zf = L.goose ? -0.33 : -0.29; // tails lean back toward the chest at the bottom
    add(roundedBox(0.88, 0.04, 0.62, 0.07), c, 0, 0.6, 0, 0, 0, 0, g, 1, L.goose ? 1.12 : 1); // wrap: 1.02 × 0.18 × 0.62
    if (sc.style === "stripe") {
      add(new THREE.BoxGeometry(0.13, 0.36, 0.05), c, -0.24, 0.36, zf, -0.25, 0, 0.08);
      add(new THREE.BoxGeometry(0.13, 0.32, 0.05), c2, -0.1, 0.38, zf - 0.01, -0.25, 0, -0.05);
      for (const dy of [0.27, 0.42]) add(new THREE.BoxGeometry(0.135, 0.04, 0.054), c2, -0.238, dy, zf - (dy - 0.36) * 0.25, -0.25, 0, 0.08);
      add(roundedBox(0.89, 0.0, 0.63, 0.02), c2, 0, 0.6, 0, 0, 0, 0, g, 1, L.goose ? 1.12 : 1);
    } else if (sc.style === "long") {
      add(new THREE.BoxGeometry(0.14, 0.62, 0.05), c, -0.22, 0.24, zf, -0.15, 0, 0.05);
      add(new THREE.BoxGeometry(0.145, 0.05, 0.055), c2, -0.205, -0.06, zf + 0.045, -0.15, 0, 0.05);
      add(new THREE.BoxGeometry(0.14, 0.5, 0.05), c, 0.26, 0.36, L.goose ? 0.33 : 0.27, 0.1, 0, -0.1); // flung over the shoulder
    } else {
      add(new THREE.BoxGeometry(0.14, 0.34, 0.05), c, -0.22, 0.37, zf, -0.25, 0, 0.06);
    }
  }

  const pk = slotItem(L.pack, "pack");
  if (pk) {
    const c = pk.color;
    if (pk.style === "rolltop") {
      add(roundedBox(0.52, 0.6, 0.22, 0.08), c, 0, 0.23, 0.32);
      add(new THREE.CylinderGeometry(0.075, 0.075, 0.5, 12), pk.color2 ?? "#c9772b", 0, 0.58, 0.32, 0, 0, Math.PI / 2);
      for (const sx of [-0.14, 0.14]) add(new THREE.BoxGeometry(0.05, 0.36, 0.02), pk.color2 ?? "#c9772b", sx, 0.42, 0.435);
    } else {
      add(roundedBox(0.52, 0.56, 0.22, 0.08), c, 0, 0.25, 0.32);
      add(roundedBox(0.36, 0.22, 0.07, 0.03), shade(c, 0.78), 0, 0.12, 0.44);
    }
  }

  const ch = slotItem(L.charm, "charm");
  if (ch) {
    const gold = ch.style === "goose_gold";
    const bodyC = ch.color, neckC = gold ? shade(ch.color, 0.62) : "#1b1b1f", cheek = gold ? "#fff3c4" : "#f4f1ea";
    const ax = 0.2, ay = 0.06, az = 0.5;
    add(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 4), "#d8d2c4", ax, ay + 0.17, az - 0.03); // strap
    add(new THREE.SphereGeometry(0.075, 12, 10), bodyC, ax, ay, az, 0, 0, 0, 1.25, 0.85, 1);
    add(new THREE.SphereGeometry(0.05, 10, 8), shade(bodyC, 0.82), ax - 0.07, ay + 0.015, az, 0, 0, 0, 1, 0.7, 0.8); // tail
    add(new THREE.CylinderGeometry(0.022, 0.028, 0.11, 8), neckC, ax + 0.065, ay + 0.08, az, 0, 0, -0.35);
    add(new THREE.SphereGeometry(0.037, 10, 8), neckC, ax + 0.09, ay + 0.14, az);
    add(new THREE.SphereGeometry(0.017, 8, 6), cheek, ax + 0.095, ay + 0.13, az - 0.03);
    add(new THREE.ConeGeometry(0.014, 0.045, 6), neckC, ax + 0.135, ay + 0.135, az, 0, 0, -Math.PI / 2);
  }

  if (!parts.length) return { mesh: null, replacesPack: false };
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) return { mesh: null, replacesPack: false };
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, material());
  mesh.castShadow = true;
  mesh.name = "accessories";
  return { mesh, replacesPack: !!pk };
}

function slotItem(id: string | undefined, slot: Cosmetic["slot"]) {
  const c = cosmetic(id);
  return c && c.slot === slot ? c : undefined;
}

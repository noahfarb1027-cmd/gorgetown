/**
 * Cosmetic shop items on the avatar (docs/SPECS.md §15), plus the creator's basic hats and the default backpack.
 * Items are drawn in the v2 body space (head centre y 1.10 radius 0.25, chest y ≈ 0.45, the person faces −z) and carried
 * onto the Avatar v3 head and torso by avatar_rig.ts HEAD_XF / TORSO_XF, then returned as rig parts bound to the Head,
 * Chest or Pack bone (the pack swings on its spring), so avatar.ts merges them into the same single skinned mesh as the
 * body: accessories cost no extra draw calls.
 */
import * as THREE from "three";
import type { Look } from "../../shared/config";
import { cosmetic, type Cosmetic } from "../../shared/cosmetics";
import { Bone, place, softBox, xf, HEAD_XF, TORSO_XF, type RigPart } from "./avatar_rig";

/** v2 head centre (the space items are drawn in). */
const H = 1.1, Z = -0.01;
/** Packs keep a real daypack's size: moved onto the v3 back, scaled less than the torso. */
const PACK_C = new THREE.Vector3(0, 0.44, 0.245);
const PACK_XF = (() => { const c = PACK_C.clone().applyMatrix4(TORSO_XF); return new THREE.Matrix4().makeTranslation(c.x, c.y + 0.01, c.z - 0.018).multiply(new THREE.Matrix4().makeScale(0.96, 1.06, 0.85)).multiply(new THREE.Matrix4().makeTranslation(-PACK_C.x, -PACK_C.y, -PACK_C.z)); })();

function shade(hex: string, k: number) { const c = new THREE.Color(hex); c.multiplyScalar(k); return "#" + c.getHexString(); }

export function accessoryParts(L: Look): { parts: RigPart[]; replacesPack: boolean; hatOn: boolean } {
  const parts: RigPart[] = [];
  const head = (g: THREE.BufferGeometry, color: string) => parts.push({ g: xf(g, HEAD_XF), bone: Bone.Head, role: "fixed", color });
  const body = (g: THREE.BufferGeometry, color: string) => parts.push({ g: xf(g, TORSO_XF), bone: Bone.Chest, role: "fixed", color });
  const pack = (g: THREE.BufferGeometry, color: string) => parts.push({ g: xf(g, PACK_XF), bone: Bone.Pack, role: "fixed", color });
  const puffer = !!L.goose;
  const backZ = puffer ? 0.2 : 0.17, frontZ = puffer ? -0.2 : -0.172;

  /** Knit beanie hugging the head, tilted back; optional pom and contrasting cuff. */
  const beanie = (c: string, cuff: string, pom: string | null) => {
    head(place(new THREE.SphereGeometry(0.292, 16, 8, 0, Math.PI * 2, 0, 1.32), 0, H + 0.01, Z + 0.01, 0.3, 0, 0, 0.97, 1.04, 1), c);
    head(place(new THREE.CylinderGeometry(0.29, 0.296, 0.075, 18, 1, true), 0, H + 0.098, Z + 0.035, 0.3, 0, 0, 0.97, 1, 1), cuff);
    if (pom) head(place(new THREE.IcosahedronGeometry(0.068, 1), 0, H + 0.31, Z + 0.1), pom);
  };

  const hat = slotItem(L.hatItem, "hat");
  let hatOn = false;
  if (hat) {
    hatOn = hat.style !== "earmuffs";
    const c = hat.color, c2 = hat.color2 ?? "#ffffff";
    if (hat.style === "bucket") {
      head(place(new THREE.CylinderGeometry(0.235, 0.275, 0.17, 18, 1, false), 0, H + 0.2, Z), c);
      head(place(new THREE.CylinderGeometry(0.28, 0.28, 0.035, 18, 1, true), 0, H + 0.13, Z), shade(c, 0.68));
      head(place(new THREE.CylinderGeometry(0.29, 0.4, 0.07, 22, 1, true), 0, H + 0.085, Z), shade(c, 0.92));
    } else if (hat.style === "earmuffs") {
      head(place(new THREE.TorusGeometry(0.275, 0.018, 6, 22, Math.PI), 0, H + 0.01, Z + 0.02), c2);
      for (const sx of [-1, 1]) head(place(new THREE.SphereGeometry(1, 12, 10), sx * 0.255, H - 0.01, Z + 0.02, 0, 0, 0, 0.05, 0.09, 0.085), c);
    } else beanie(c, c2, c2); // pom beanie
  } else if (L.hat === 1) { beanie(L.hoodie, shade(L.hoodie, 0.82), "#ffffff"); hatOn = true; }
  else if (L.hat === 2) { // ball cap
    hatOn = true;
    head(place(new THREE.SphereGeometry(0.283, 16, 7, 0, Math.PI * 2, 0, 1.28), 0, H + 0.015, Z + 0.01, 0.12, 0, 0, 0.97, 1, 1), L.hoodie);
    head(place(new THREE.CylinderGeometry(0.2, 0.2, 0.022, 16, 1, false, Math.PI / 2, Math.PI), 0, H + 0.1, Z - 0.2, -0.1, 0, 0, 1, 1, 0.95), shade(L.hoodie, 0.85));
    head(place(new THREE.SphereGeometry(0.025, 6, 4), 0, H + 0.3, Z + 0.04), shade(L.hoodie, 0.8));
  }

  const gl = slotItem(L.glasses, "glasses");
  if (gl) {
    const y = H + 0.008, z = Z - 0.258;
    if (gl.style === "shades") {
      for (const sx of [-0.082, 0.082]) head(place(softBox(0.1, 0.066, 0.016, 0.02), sx, y, z), gl.color2 ?? "#223");
      head(place(new THREE.BoxGeometry(0.27, 0.018, 0.02), 0, y + 0.035, z), gl.color);
    } else {
      for (const sx of [-0.082, 0.082]) head(place(new THREE.TorusGeometry(0.047, 0.008, 5, 16), sx, y, z), gl.color);
      head(place(new THREE.BoxGeometry(0.07, 0.01, 0.01), 0, y + 0.008, z), gl.color);
    }
    // arms: from the outer lens edge back to the ears
    const ox = 0.13, dx = 0.228 - ox, dz = 0.25, len = Math.hypot(dx, dz), ang = Math.atan2(dx, dz);
    for (const s of [-1, 1]) head(place(new THREE.BoxGeometry(0.01, 0.012, len), s * (ox + dx / 2), y + 0.012, z + dz / 2, 0, s * ang, 0), gl.color);
  }

  const sc = slotItem(L.scarf, "scarf");
  if (sc) {
    const c = sc.color, c2 = sc.color2 ?? shade(c, 0.8), k = puffer ? 1.12 : 1;
    body(place(new THREE.TorusGeometry(0.118 * k, 0.052, 7, 16), 0, 0.79, -0.005, Math.PI / 2 - 0.12, 0, 0, 1.1, 1, 1), c);
    if (sc.style === "stripe") {
      body(place(new THREE.BoxGeometry(0.085, 0.26, 0.035), -0.07, 0.63, frontZ - 0.02, -0.15, 0, 0.06), c);
      body(place(new THREE.BoxGeometry(0.085, 0.22, 0.035), 0.02, 0.65, frontZ - 0.025, -0.15, 0, -0.04), c2);
      for (const dy of [0.57, 0.67]) body(place(new THREE.BoxGeometry(0.088, 0.025, 0.038), -0.07 + (0.63 - dy) * 0.06, dy, frontZ - 0.02, -0.15, 0, 0.06), c2);
      body(place(new THREE.TorusGeometry(0.12 * k, 0.012, 4, 16), 0, 0.79, -0.005, Math.PI / 2 - 0.12, 0, 0, 1.12, 1, 1), c2);
    } else if (sc.style === "long") {
      body(place(new THREE.BoxGeometry(0.09, 0.46, 0.035), -0.07, 0.53, frontZ - 0.01, -0.06, 0, 0.04), c);
      body(place(new THREE.BoxGeometry(0.092, 0.035, 0.04), -0.06, 0.3, frontZ, -0.06, 0, 0.04), c2);
      body(place(new THREE.BoxGeometry(0.09, 0.36, 0.035), 0.08, 0.6, backZ + 0.01, 0.08, 0, -0.08), c); // flung over the shoulder
    } else {
      body(place(new THREE.BoxGeometry(0.09, 0.24, 0.035), -0.07, 0.64, frontZ - 0.02, -0.15, 0, 0.06), c);
    }
  }

  const pk = slotItem(L.pack, "pack");
  const packAt = (c: string, strap: string, tall: boolean) => {
    const h = tall ? 0.46 : 0.42, zc = backZ + 0.075;
    pack(place(softBox(0.34, h, 0.15, 0.05), 0, 0.44 + (tall ? 0.02 : 0), zc), c);
    pack(place(softBox(0.24, 0.15, 0.05, 0.02), 0, 0.34, zc + 0.085), shade(c, 0.8));
    for (const s of [-1, 1]) {
      body(place(new THREE.BoxGeometry(0.034, 0.24, 0.014), s * 0.165, 0.63, frontZ + 0.012, -0.1, 0, s * 0.1), strap); // short front straps by the armpits
      body(place(new THREE.BoxGeometry(0.034, 0.018, backZ - frontZ + 0.02), s * 0.175, 0.752, (backZ + frontZ) / 2), strap); // over the shoulder
    }
  };
  if (pk) {
    if (pk.style === "rolltop") {
      packAt(pk.color, shade(pk.color, 0.7), true);
      pack(place(new THREE.CylinderGeometry(0.06, 0.06, 0.34, 12), 0, 0.7, backZ + 0.075, 0, 0, Math.PI / 2), pk.color2 ?? "#c9772b");
      for (const sx of [-0.09, 0.09]) pack(place(new THREE.BoxGeometry(0.035, 0.28, 0.012), sx, 0.56, backZ + 0.153), pk.color2 ?? "#c9772b");
    } else packAt(pk.color, shade(pk.color, 0.6), false);
  } else if (!L.jersey) packAt("#30343c", "#22252b", false); // the standard grey pack (hidden under a hockey jersey's number)

  const ch = slotItem(L.charm, "charm");
  if (ch) {
    const gold = ch.style === "goose_gold";
    const bodyC = ch.color, neckC = gold ? shade(ch.color, 0.62) : "#1b1b1f", cheek = gold ? "#fff3c4" : "#f4f1ea";
    const ax = 0.2, ay = 0.33, az = backZ + 0.1, s = 0.75;
    pack(place(new THREE.CylinderGeometry(0.005, 0.005, 0.1, 4), ax - 0.01, ay + 0.12, az - 0.02), "#d8d2c4"); // strap
    pack(place(new THREE.SphereGeometry(0.075 * s, 12, 10), ax, ay, az, 0, 0, 0, 1.25, 0.85, 1), bodyC);
    pack(place(new THREE.SphereGeometry(0.05 * s, 10, 8), ax - 0.07 * s, ay + 0.015 * s, az, 0, 0, 0, 1, 0.7, 0.8), shade(bodyC, 0.82)); // tail
    pack(place(new THREE.CylinderGeometry(0.022 * s, 0.028 * s, 0.11 * s, 8), ax + 0.065 * s, ay + 0.08 * s, az, 0, 0, -0.35), neckC);
    pack(place(new THREE.SphereGeometry(0.037 * s, 10, 8), ax + 0.09 * s, ay + 0.14 * s, az), neckC);
    pack(place(new THREE.SphereGeometry(0.017 * s, 8, 6), ax + 0.095 * s, ay + 0.13 * s, az - 0.03 * s), cheek);
    pack(place(new THREE.ConeGeometry(0.014 * s, 0.045 * s, 6), ax + 0.135 * s, ay + 0.135 * s, az, 0, 0, -Math.PI / 2), neckC);
  }
  return { parts, replacesPack: !!pk, hatOn };
}

function slotItem(id: string | undefined, slot: Cosmetic["slot"]) {
  const c = cosmetic(id);
  return c && c.slot === slot ? c : undefined;
}

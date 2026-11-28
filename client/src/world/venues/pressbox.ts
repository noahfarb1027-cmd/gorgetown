import * as THREE from "three";
import { Frame, Phys, Soup, MAT, type Ground } from "./kit";

/**
 * SCHOELLKOPF PRESS BOX (fac 2629, 1986): the tall, thin cream-concrete tower on the WEST side of Schoellkopf Field,
 * standing on the east edge of the Hoy Road Garage's top deck (Bacon Cage site) and looking east over the field to
 * the Crescent. It is not on the Crescent: the 1924 Crescent is the east stand, the 1986 press box replaced the
 * press facilities of the west stands (Wikipedia "Schoellkopf Field"; Cornell Facilities record + photo 2629).
 *
 * Modelled from the Cornell Facilities photo (seen from the garage deck) and the CU footprint (6.1 x 30.5 m, long axis
 * N–S) with the LiDAR heights (grade 27.4 on the field side, garage deck ~32, eave 49.3, ridge 51.9):
 * - open at deck level on the field side: the upper body rides on square concrete legs over the edge of the deck,
 *   a solid core on the garage side;
 * - two glazed tiers near the top facing the field (press row below, radio / TV booths above) under a deep fascia;
 * - thin red bands round the body, a red vertical pipe up the middle of each narrow end that runs on above the
 *   roof as a mast, a few small square windows and a door onto a little railed balcony high on the south end;
 * - a steep dark gabled roof, ridge along the length, concrete gable ends.
 * No lettering or logos.
 */
export const PRESSBOX = { cx: 374.03, cz: 328.5, rot: 0.0213, hu: 3.05, hv: 15.25 };
const BASE = 27.4, DECK = 32.0, BODY0 = 36.6, EAVE = 49.3, RIDGE = 51.9;
const C = { conc: "#cdc6b5", concDk: "#b3ad9e", red: "#9a2f33", roof: "#3a3536", glass: "#1d2a33", mull: "#2b2b2b", rail: "#55595c" };

export interface PressboxModel { group: THREE.Group; phys: Phys; tris: number; glass: THREE.MeshStandardMaterial }

export function buildPressbox(ground: Ground, f: Frame): PressboxModel {
  const S = new Soup(), G = new Soup(), M = new Soup(), phys = new Phys(f);
  const { hu, hv } = PRESSBOX;
  // ── base: solid core on the garage (west) side, legs on the field side ──
  const core = 0.4;
  S.box(-hu, core, BASE - 0.5, BODY0, -hv, hv, C.concDk);
  phys.box(-hu, core, -hv, hv, BASE - 1, EAVE);
  for (const v of [-hv + 0.4, -5, 5, hv - 0.4]) {
    const g = Math.min(ground(hu - 0.35, v), DECK) - 0.5;
    S.box(hu - 0.75, hu, g, BODY0, v - 0.38, v + 0.38, C.concDk);
    phys.box(hu - 0.75, hu, v - 0.38, v + 0.38, g - 0.5, EAVE);
  }
  // soffit of the upper body over the open bay (darker underside)
  S.box(core, hu, BODY0 - 0.35, BODY0, -hv, hv, "#9d978a", true);
  // ── upper body ──
  // (the field face is built in pieces round the two glazed tiers, which are set 0.25 m into the body)
  const R = 0.25, tv = hv - 0.9;
  S.box(-hu, hu - R, BODY0, EAVE, -hv, hv, C.conc);
  for (const [y0, y1] of [[BODY0, 40.88], [43.7, 44.7], [47.7, EAVE]] as [number, number][]) S.box(hu - R, hu, y0, y1, -hv, hv, C.conc);
  for (const s of [-1, 1]) S.box(hu - R, hu, 40.88, 47.7, s > 0 ? tv : -hv, s > 0 ? hv : -tv, C.conc);
  phys.box(core, hu, -hv, hv, BODY0 - 0.2, EAVE);
  // red bands (proud 3 cm) at the top of the open bay and between the glazed tiers
  for (const y of [BODY0 + 0.1, 44.1]) S.box(-hu - 0.03, hu + 0.03, y, y + 0.22, -hv - 0.03, hv + 0.03, C.red);
  // ── glazing facing the field (east, +u): press row and booths, set back 0.25 m behind slim mullions ──
  const tiers: [number, number][] = [[41.0, 43.7], [44.7, 47.7]];
  for (const [y0, y1] of tiers) {
    const u = hu + 0.002;
    // dark recess lining + glass sheet (own glossy material)
    S.box(hu - 0.25, hu, y0 - 0.12, y0, -hv + 0.9, hv - 0.9, C.concDk); // sill
    G.quad([u - 0.25, y0, -hv + 0.9], [u - 0.25, y0, hv - 0.9], [u - 0.25, y1, hv - 0.9], [u - 0.25, y1, -hv + 0.9], C.glass);
    // reveal returns so the band reads as cut into the body
    S.quad([u, y1, -hv + 0.9], [u - 0.25, y1, -hv + 0.9], [u - 0.25, y1, hv - 0.9], [u, y1, hv - 0.9], "#8f897d");
    for (let v = -hv + 0.9; v <= hv - 0.9 + 1e-3; v += (2 * hv - 1.8) / 19) M.box(u - 0.27, u - 0.17, y0, y1, v - 0.045, v + 0.045, C.mull);
    M.box(u - 0.27, u - 0.15, (y0 + y1) / 2 + 0.35, (y0 + y1) / 2 + 0.42, -hv + 0.9, hv - 0.9, C.mull); // transom
  }
  // the band between the tiers is solid; a deep fascia under the eave shades the upper tier
  S.box(hu, hu + 0.55, 47.75, 48.25, -hv, hv, C.conc, true);
  // ── narrow ends: red pipe/mast, small square windows, south balcony door ──
  for (const s of [-1, 1]) {
    const v = s * (hv + 0.16);
    M.cyl(0, v, 0.1, 0.1, DECK + 0.6, RIDGE + 4.6, C.red, 8);
    for (const y of [38.6, 41.6]) for (const u of [-1.6, 1.6]) G.quad([u - 0.28, y, s * (hv + 0.005)], [u + 0.28, y, s * (hv + 0.005)], [u + 0.28, y + 0.56, s * (hv + 0.005)], [u - 0.28, y + 0.56, s * (hv + 0.005)], C.glass);
    M.box(-0.12, 0.12, DECK + 0.5, DECK + 1.1, v - 0.25, v + 0.1, C.red); // the pipe's base box
  }
  {
    const v = hv + 0.005, y = 45.0;
    G.quad([-1.6, y, v], [-0.6, y, v], [-0.6, y + 2.1, v], [-1.6, y + 2.1, v], C.glass);
    S.box(-1.9, -0.3, y - 0.18, y, hv, hv + 1.0, C.concDk, true); // balcony slab
    for (const u of [-1.9, -0.3]) M.tube([u, y, hv + 1.0], [u, y + 1.05, hv + 1.0], 0.03, C.rail, 4);
    M.tube([-1.9, y + 1.05, hv + 1.0], [-0.3, y + 1.05, hv + 1.0], 0.03, C.rail, 4);
    for (const u of [-1.9, -0.3]) M.tube([u, y + 1.05, hv], [u, y + 1.05, hv + 1.0], 0.03, C.rail, 4);
  }
  // ── gabled roof, ridge along v, 0.35 m eaves; concrete gable ends ──
  const eu = hu + 0.35, ev = hv + 0.25;
  for (const s of [-1, 1]) S.quad([s * eu, EAVE - 0.1, -ev], [0, RIDGE, -ev], [0, RIDGE, ev], [s * eu, EAVE - 0.1, ev], C.roof);
  for (const s of [-1, 1]) S.tri([-hu, EAVE, s * hv], [hu, EAVE, s * hv], [0, RIDGE - 0.2, s * hv], C.conc);
  S.box(-0.12, 0.12, RIDGE - 0.05, RIDGE + 0.1, -ev, ev, C.roof);

  const glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.6, emissive: "#ffd9a0", emissiveIntensity: 0, side: THREE.DoubleSide });
  const group = new THREE.Group(); f.place(group); group.name = "schoellkopf-pressbox";
  group.add(S.mesh(MAT.struct), M.mesh(MAT.metal), G.mesh(glass, false));
  return { group, phys, tris: S.tris + M.tris + G.tris, glass };
}

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Terrain } from "./terrain";

/**
 * Small hand-placed landmarks whose positions were read off the NYS aerial (docs/LEAD_NOTES.md):
 * the Ezra Cornell (standing) and A.D. White (seated) bronzes facing each other across the Arts Quad.
 */
const bronze = new THREE.MeshStandardMaterial({ color: "#4a4434", roughness: 0.42, metalness: 0.75 });
const patina = new THREE.MeshStandardMaterial({ color: "#5d7466", roughness: 0.6, metalness: 0.3 });
const granite = new THREE.MeshStandardMaterial({ color: "#8c877e", roughness: 0.85 });

function lathe(profile: [number, number][], seg = 20) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg).toNonIndexed();
}
function at(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g;
}
function nonIdx(g: THREE.BufferGeometry) { return g.index ? g.toNonIndexed() : g; }

/** Standing frock-coated figure, ~2.3 m (statues are larger than life). Faces +z before rotation. */
function standingFigure(): THREE.BufferGeometry[] {
  const g: THREE.BufferGeometry[] = [];
  g.push(lathe([[0.0, 0], [0.42, 0], [0.4, 0.3], [0.33, 0.95], [0.3, 1.25], [0.36, 1.55], [0.3, 1.78], [0.14, 1.88], [0, 1.9]])); // coat + torso
  g.push(at(nonIdx(new THREE.SphereGeometry(0.15, 16, 12)), 0, 2.05, 0.01)); // head
  g.push(at(lathe([[0, 0], [0.12, 0.0], [0.15, 0.06], [0.12, 0.12], [0, 0.14]], 14), 0, 1.92, 0.04)); // beard
  for (const s of [-1, 1]) { // arms
    const a = nonIdx(new THREE.CylinderGeometry(0.07, 0.09, 0.8, 10)); g.push(at(a, s * 0.36, 1.38, 0.05, 0.2, 0, s * 0.12));
  }
  const cane = nonIdx(new THREE.CylinderGeometry(0.02, 0.02, 1.15, 6)); g.push(at(cane, 0.48, 0.6, 0.18, 0.12, 0, -0.05));
  return g;
}

/** Seated figure in an armchair, ~1.9 m tall seated. Faces +z before rotation. */
function seatedFigure(): THREE.BufferGeometry[] {
  const g: THREE.BufferGeometry[] = [];
  g.push(at(nonIdx(new THREE.BoxGeometry(1.15, 0.55, 1.0)), 0, 0.28, -0.05)); // chair base
  g.push(at(nonIdx(new THREE.BoxGeometry(1.15, 1.2, 0.16)), 0, 1.05, -0.5)); // chair back
  for (const s of [-1, 1]) g.push(at(nonIdx(new THREE.BoxGeometry(0.14, 0.32, 0.95)), s * 0.52, 0.72, -0.05)); // arms of chair
  g.push(at(lathe([[0, 0], [0.34, 0], [0.32, 0.45], [0.27, 0.75], [0.12, 0.85], [0, 0.86]]), 0, 0.56, -0.2)); // torso
  g.push(at(nonIdx(new THREE.SphereGeometry(0.15, 16, 12)), 0, 1.57, -0.16)); // head
  g.push(at(nonIdx(new THREE.BoxGeometry(0.62, 0.22, 0.75)), 0, 0.66, 0.25)); // lap / thighs
  for (const s of [-1, 1]) g.push(at(nonIdx(new THREE.BoxGeometry(0.22, 0.62, 0.22)), s * 0.16, 0.3, 0.6)); // shins
  g.push(at(nonIdx(new THREE.BoxGeometry(0.28, 0.06, 0.36)), 0.1, 0.8, 0.28, 0, 0.3)); // book on lap
  return g;
}

function statue(t: Terrain, x: number, z: number, facingDeg: number, figure: THREE.BufferGeometry[], pedH: number) {
  const grp = new THREE.Group(), y = t.heightAt(x, z);
  const ped: THREE.BufferGeometry[] = [
    at(nonIdx(new THREE.BoxGeometry(2.6, 0.35, 2.6)), 0, 0.175, 0),
    at(nonIdx(new THREE.BoxGeometry(2.2, pedH - 0.7, 2.2)), 0, 0.35 + (pedH - 0.7) / 2, 0),
    at(nonIdx(new THREE.BoxGeometry(2.45, 0.35, 2.45)), 0, pedH - 0.175, 0),
  ];
  const pm = new THREE.Mesh(mergeGeometries(ped), granite);
  const fig = mergeGeometries(figure);
  fig.translate(0, pedH, 0); fig.computeVertexNormals();
  const fm = new THREE.Mesh(fig, bronze);
  // a little verdigris where rain runs: same geometry, slightly larger, patina material, low opacity is overkill — keep one tone
  void patina;
  for (const m of [pm, fm]) { m.castShadow = m.receiveShadow = true; grp.add(m); }
  grp.position.set(x, y, z);
  grp.rotation.y = -THREE.MathUtils.degToRad(facingDeg) + Math.PI; // bearing → three.js yaw (figure faces +z)
  return grp;
}

export function buildLandmarks(t: Terrain): THREE.Group {
  const g = new THREE.Group();
  g.name = "landmarks";
  g.add(statue(t, -102.2, -227.4, 90, standingFigure(), 2.3)); // Ezra Cornell, west side, facing east
  g.add(statue(t, 12.6, -230.6, 270, seatedFigure(), 1.9)); // A.D. White, before Goldwin Smith, facing west
  return g;
}

/** Solid footprints so the player walks around the pedestals (legacy circles; LANDMARK_BOXES are the real plinths). */
export const LANDMARK_SOLIDS: { x: number; z: number; r: number }[] = [
  { x: -102.2, z: -227.4, r: 1.5 }, { x: 12.6, z: -230.6, r: 1.5 },
];
/** The 2.6 m square granite plinths as drawn (statue(): yaw −facing + π; box local x → (cos yaw, −sin yaw)). */
export const LANDMARK_BOXES = [{ x: -102.2, z: -227.4, f: 90 }, { x: 12.6, z: -230.6, f: 270 }].map(({ x, z, f }) => {
  const yaw = -THREE.MathUtils.degToRad(f) + Math.PI;
  return { x, z, hx: 1.3, hz: 1.3, rot: -yaw, kind: "statue" };
});

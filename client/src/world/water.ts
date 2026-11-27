import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { WorldLook } from "./types";

interface WaterPoly { name?: string; kind?: string; ring: [number, number][]; holes?: [number, number][][]; y?: number; ys?: number[] }

/** Lakes, creeks and pools at their real levels. */
export class Water {
  group = new THREE.Group();
  material: THREE.MeshStandardMaterial;
  private u = { uTime: { value: 0 } };

  constructor() {
    this.material = new THREE.MeshStandardMaterial({ color: "#4f6e72", roughness: 0.18, metalness: 0.0, transparent: true, opacity: 0.88, envMapIntensity: 9 });
    this.material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWp;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>\nvarying vec3 vWp; uniform float uTime;
float wH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float wN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(wH(i), wH(i+vec2(1,0)), f.x), mix(wH(i+vec2(0,1)), wH(i+vec2(1,1)), f.x), f.y); }
float wF(vec2 p){ return wN(p + uTime * vec2(0.21, 0.13)) * 0.6 + wN(p * 2.3 - uTime * vec2(0.17, 0.26)) * 0.4; }`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
{ float e = 0.35; vec2 q = vWp.xz * 0.9; float h0 = wF(q), hx = wF(q + vec2(e, 0.0)), hz = wF(q + vec2(0.0, e));
  float fade = 1.0 - smoothstep(60.0, 320.0, distance(cameraPosition, vWp));
  vec3 wn = normalize(vec3(-(hx - h0) * 0.55 * fade, 1.0, -(hz - h0) * 0.55 * fade));
  normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz); }`);
    };
    this.material.customProgramCacheKey = () => "gt-water-1";
  }

  async load(base = "/campus", lake?: { rings: [number, number][][]; y: number } | null) {
    let polys: WaterPoly[] = [];
    try { const r = await fetch(`${base}/water.json`); if (r.ok) polys = await r.json(); } catch { /* none yet */ }
    const geos: THREE.BufferGeometry[] = [];
    for (const p of polys) { const g = this.add(p); if (g) geos.push(g); }
    if (lake) for (const ring of lake.rings) { const g = this.add({ ring, y: lake.y, kind: "lake" }); if (g) geos.push(g); }
    // one draw per ~1 km cell instead of one per creek / pond (all share one material)
    const cells = new Map<string, THREE.BufferGeometry[]>();
    for (const g of geos) {
      g.computeBoundingSphere();
      const c = g.boundingSphere!.center, k = g.boundingSphere!.radius > 600 ? "big" : Math.floor(c.x / 1000) + "," + Math.floor(c.z / 1000);
      let a = cells.get(k); if (!a) cells.set(k, (a = [])); a.push(g);
    }
    for (const [k, gs] of cells) {
      const list = k === "big" ? gs.map((g) => [g]) : [gs];
      for (const part of list) {
        const g = part.length > 1 ? mergeGeometries(part) ?? part[0] : part[0];
        const m = new THREE.Mesh(g, this.material); m.receiveShadow = true; m.renderOrder = 1;
        this.group.add(m);
      }
    }
  }

  private add(p: WaterPoly): THREE.BufferGeometry | null {
    if (!p.ring || p.ring.length < 3) return null;
    const contour = p.ring.map((q) => new THREE.Vector2(q[0], q[1]));
    const holes = (p.holes ?? []).map((h) => h.map((q) => new THREE.Vector2(q[0], q[1])));
    let tris: number[][];
    try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch { return null; }
    const all = [...p.ring, ...(p.holes ?? []).flat()];
    const pos = new Float32Array(tris.length * 9);
    let k = 0;
    const yAt = (i: number) => (p.ys && i < p.ys.length ? p.ys[i] : p.y ?? 0) + 0.12;
    for (const t of tris) for (const i of [t[0], t[2], t[1]]) { pos[k++] = all[i][0]; pos[k++] = yAt(i); pos[k++] = all[i][1]; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals();
    const n = g.attributes.normal as THREE.BufferAttribute;
    if (n.count && n.getY(0) < 0) { // flip winding so the surface faces up
      for (let i = 0; i < pos.length; i += 9) for (let c = 0; c < 3; c++) { const a = pos[i + 3 + c]; pos[i + 3 + c] = pos[i + 6 + c]; pos[i + 6 + c] = a; }
      g.computeVertexNormals();
    }
    return g;
  }

  setLook(look: WorldLook) { this.material.color.set("#4f6e72").lerp(new THREE.Color("#0a1118"), look.night * 0.8); }
  tick(dt: number) { this.u.uTime.value += dt; }
}

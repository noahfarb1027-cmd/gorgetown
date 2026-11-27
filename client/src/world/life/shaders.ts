/**
 * Campus life materials. Posing and colouring happen in the vertex shader from per-instance attributes, so a crowd
 * of hundreds is one draw call per LOD (plus its shadow pass) and the CPU only writes matrices + four vec4s each.
 */
import * as THREE from "three";
import { UMB_ARM } from "./geo";

/** Per-instance attributes the person shader reads (all vec4). */
export const PERSON_ATTRS = ["aTop", "aPants", "aAcc", "aAnim"] as const;

const PERSON_HEAD = /* glsl */ `
const float UMB_ARM = ${UMB_ARM.toFixed(3)};
attribute vec2 lp;
attribute vec4 aTop;   // rgb hoodie/puffer colour, w unused
attribute vec4 aPants; // rgb, w = skin tone index
attribute vec4 aAcc;   // rgb accessory (umbrella, beanie, backpack), w unused
attribute vec4 aAnim;  // x leg phase, y swing amplitude, z sit blend, w flags (1 umbrella, 2 beanie, 4 backpack, 8 puffer)
vec3 lifeRotX(vec3 p, float py, float pz, float a) {
  p.y -= py; p.z -= pz; float c = cos(a), s = sin(a);
  return vec3(p.x, p.y * c - p.z * s + py, p.y * s + p.z * c + pz);
}
// n = 0 for positions, 1 for normals (rotation only)
vec3 lifePose(vec3 p, float n) {
  int g = int(lp.x + 0.5), sl = int(lp.y + 0.5), fl = int(aAnim.w + 0.5);
  bool umb = (fl & 1) != 0;
  if ((g == 7 && !umb) || (g == 8 && (fl & 2) == 0) || (g == 9 && (fl & 4) == 0)) return vec3(0.0);
  float k = 1.0 - n;
  if ((fl & 8) != 0 && n < 0.5) { // puffer: bulkier torso and sleeves
    if (g == 0 && sl == 0) { p.xz *= vec2(1.12, 1.22); p.y = 0.25 + (p.y - 0.25) * 1.05; }
    if ((g == 5 || g == 6) && sl == 0) { float cx = g == 5 ? -0.46 : 0.46; p.x = cx + (p.x - cx) * 1.2; p.z *= 1.25; }
  }
  float ph = aAnim.x, amp = aAnim.y, sit = aAnim.z, sw = sin(ph) * amp;
  if (g == 1 || g == 3) {
    float hip = mix(sw, 1.45, sit);
    if (g == 3) p = lifeRotX(p, -0.47 * k, 0.0, mix(-max(0.0, sin(ph + 1.3)) * amp * 0.9, -1.45, sit));
    p = lifeRotX(p, -0.12 * k, 0.0, hip);
  } else if (g == 2 || g == 4) {
    float hip = mix(-sw, 1.45, sit);
    if (g == 4) p = lifeRotX(p, -0.47 * k, 0.0, mix(-max(0.0, sin(ph + 4.44)) * amp * 0.9, -1.45, sit));
    p = lifeRotX(p, -0.12 * k, 0.0, hip);
  } else if (g == 5) p = lifeRotX(p, 0.55 * k, 0.0, mix(-sw * 0.8, 0.4, sit));
  else if (g == 6) p = lifeRotX(p, 0.55 * k, 0.0, umb ? UMB_ARM : mix(sw * 0.8, 0.4, sit));
  return p;
}
`;

function personInject(shader: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }, color: boolean, skin: THREE.Color[]) {
  let v = shader.vertexShader.replace("#include <common>", "#include <common>\n" + PERSON_HEAD + (color ? "uniform vec3 uSkin[6];\n" : ""));
  v = v.replace("#include <begin_vertex>", "vec3 transformed = lifePose(position, 0.0);");
  if (color) {
    shader.uniforms.uSkin = { value: skin };
    v = v.replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(lifePose(normal, 1.0) + vec3(0.0, 1e-4, 0.0));");
    v = v.replace("#include <color_vertex>", `#include <color_vertex>
      { int sl = int(lp.y + 0.5);
        if (sl == 0) vColor.rgb = aTop.rgb;
        else if (sl == 1) vColor.rgb = aPants.rgb;
        else if (sl == 2) vColor.rgb = uSkin[int(aPants.w + 0.5)];
        else if (sl == 4) vColor.rgb = aAcc.rgb;
        else if (sl == 5) vColor.rgb = aAcc.rgb * 0.45 + 0.02; }`);
  }
  shader.vertexShader = v;
}

const SKIN = ["#f1d3b8", "#e0b48f", "#c68c5e", "#a86f45", "#7d4f30", "#55362a"].map((c) => new THREE.Color(c));

export function personMaterials() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  mat.onBeforeCompile = (s) => personInject(s, true, SKIN);
  mat.customProgramCacheKey = () => "life-person";
  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (s) => personInject(s, false, SKIN);
  depth.customProgramCacheKey = () => "life-person-depth";
  return { mat, depth };
}

// ───────────────────────── vehicles ─────────────────────────
/** aPaint: rgb body paint, w brake (0..1). Slots 6/7/8 glow by night (head / tail / bus windows). */
export function vehicleMaterial(night: { value: number }) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 lp;\nattribute vec4 aPaint;\nuniform float uNight;\nvarying vec3 vGlow;")
      .replace("#include <color_vertex>", `#include <color_vertex>
        { int sl = int(lp.y + 0.5); vGlow = vec3(0.0);
          if (sl == 0) vColor.rgb = aPaint.rgb;
          else if (sl == 6) vGlow = vec3(1.0, 0.95, 0.82) * 6.0 * uNight;
          else if (sl == 7) vGlow = vec3(1.0, 0.06, 0.04) * (0.25 + 1.4 * uNight + 3.0 * aPaint.w);
          else if (sl == 8) vGlow = vec3(1.0, 0.92, 0.75) * 0.9 * uNight; }`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGlow;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow;");
  };
  mat.customProgramCacheKey = () => "life-vehicle";
  return mat;
}

// ───────────────────────── wildlife ─────────────────────────
/** aPose: x head bend (goose grazing) / tail flick (squirrel). */
export function critterMaterial(kind: "goose" | "squirrel") {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const pose = kind === "goose"
    // neck pivots at its base (0, 0.4, 0.2): bend forward/down to graze
    ? `vec3 critPose(vec3 p, float n) {
         int g = int(lp.x + 0.5);
         if (g == 1) { float a = aPose.x * 1.25; vec3 q = p - vec3(0.0, 0.4, 0.2) * (1.0 - n); float c = cos(a), s = sin(a);
           p = vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c) + vec3(0.0, 0.4, 0.2) * (1.0 - n); }
         return p; }`
    : `vec3 critPose(vec3 p, float n) {
         int g = int(lp.x + 0.5);
         if (g == 1) { float a = aPose.x; vec3 q = p - vec3(0.0, 0.12, -0.1) * (1.0 - n); float c = cos(a), s = sin(a);
           p = vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c) + vec3(0.0, 0.12, -0.1) * (1.0 - n); }
         return p; }`;
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 lp;\nattribute vec4 aPose;\n" + pose)
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = critPose(normal, 1.0);")
      .replace("#include <begin_vertex>", "vec3 transformed = critPose(position, 0.0);");
  };
  mat.customProgramCacheKey = () => "life-" + kind;
  return mat;
}

/** Instanced attribute helper: `n` vec4s, dynamic. */
export function inst4(n: number) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
  a.setUsage(THREE.DynamicDrawUsage);
  return a;
}

/**
 * Campus life materials. Posing and colouring happen in the vertex shader from per-instance attributes, so a crowd
 * of hundreds is one draw call per LOD (plus its shadow pass) and the CPU only writes matrices + four vec4s each.
 */
import * as THREE from "three";
import { UMB_ARM, UMB_ELBOW } from "./geo";
import { RIG, HAIR_COLORS } from "../../avatar_rig";

/** Per-instance attributes the person shader reads (all vec4). */
export const PERSON_ATTRS = ["aTop", "aPants", "aAcc", "aAnim"] as const;

const f3 = (n: number) => n.toFixed(3);
const PERSON_HEAD = /* glsl */ `
const float UMB_ARM = ${f3(UMB_ARM)}, UMB_ELBOW = ${f3(UMB_ELBOW)};
const float HIP_Y = ${f3(RIG.hipY)}, KNEE_Y = ${f3(RIG.kneeY)}, SHO_Y = ${f3(RIG.shoulderY)}, ELB_Y = ${f3(RIG.elbowY)}, SHO_X = ${f3(RIG.shoulderX)};
attribute vec2 lp;     // x shader group, y = colour slot + 16 * variant
attribute vec4 aTop;   // rgb top colour, w = hair style index (0..4) + 8 * hair colour index
attribute vec4 aPants; // rgb, w = skin tone index
attribute vec4 aAcc;   // rgb accessory (umbrella, beanie, backpack), w = style bits: 0-1 top (0 hoodie, 1 jacket, 2 tee, 3 crew), 4 shorts, 8 dark shoes
attribute vec4 aAnim;  // x leg phase, y swing amplitude, z sit blend, w flags (1 umbrella, 2 beanie, 4 backpack, 8 puffer)
vec3 lifeRotX(vec3 p, float py, float pz, float a) {
  p.y -= py; p.z -= pz; float c = cos(a), s = sin(a);
  return vec3(p.x, p.y * c - p.z * s + py, p.y * s + p.z * c + pz);
}
bool lifeShown(int v, int fl, int st, int hair) {
  int top = st & 3; bool shorts = (st & 4) != 0;
  if (v == 0) return true;
  if (v == 1) return (fl & 1) != 0;
  if (v == 2) return (fl & 2) != 0;
  if (v == 3) return (fl & 4) != 0;
  if (v == 4) return top == 0 && (fl & 8) == 0;
  if (v == 5) return top == 1 || (fl & 8) != 0;
  if (v == 6) return top >= 2 && (fl & 8) == 0;
  if (v == 7) return top == 2 && (fl & 8) == 0;
  if (v == 8) return shorts;
  if (v == 9) return !shorts;
  if (v == 10) return top != 2 || (fl & 8) != 0;
  return v - 11 == hair;
}
// n = 0 for positions, 1 for normals (rotation only)
vec3 lifePose(vec3 p, float n) {
  int g = int(lp.x + 0.5), code = int(lp.y + 0.5), sl = code - (code / 16) * 16, v = code / 16, fl = int(aAnim.w + 0.5);
  int st = int(aAcc.w + 0.5), hw = int(aTop.w + 0.5), hair = hw - (hw / 8) * 8;
  if (!lifeShown(v, fl, st, hair)) return vec3(0.0);
  bool umb = (fl & 1) != 0;
  float k = 1.0 - n;
  if ((fl & 8) != 0 && n < 0.5) { // puffer: bulkier torso and sleeves
    if (g == 0 && (sl == 0 || sl == 7 || sl == 8) && p.y > 0.12 && p.y < 0.9) p.xz *= vec2(1.16, 1.2);
    if ((g == 5 || g == 6 || g == 10 || g == 11) && (sl == 0 || sl == 12 || sl == 7)) { float cx = (g == 5 || g == 10) ? -SHO_X : SHO_X; p.x = cx + (p.x - cx) * 1.3; p.z *= 1.3; }
  }
  float ph = aAnim.x, amp = aAnim.y, sit = aAnim.z, sw = sin(ph) * amp;
  if (g == 1 || g == 3) {
    float hip = mix(sw, 1.45, sit);
    if (g == 3) p = lifeRotX(p, KNEE_Y * k, 0.0, mix(-max(0.0, sin(ph + 1.3)) * amp * 1.1, -1.45, sit));
    p = lifeRotX(p, HIP_Y * k, 0.0, hip);
  } else if (g == 2 || g == 4) {
    float hip = mix(-sw, 1.45, sit);
    if (g == 4) p = lifeRotX(p, KNEE_Y * k, 0.0, mix(-max(0.0, sin(ph + 4.44)) * amp * 1.1, -1.45, sit));
    p = lifeRotX(p, HIP_Y * k, 0.0, hip);
  } else if (g == 5 || g == 10) {
    float sh = mix(-sw * 0.8, 0.5, sit);
    if (g == 10) p = lifeRotX(p, ELB_Y * k, 0.0, mix(0.2 + amp * 0.35 + max(0.0, sh) * 0.5, 0.32, sit));
    p = lifeRotX(p, SHO_Y * k, 0.0, sh);
  } else if (g == 6 || g == 11) {
    float sh = umb ? UMB_ARM : mix(sw * 0.8, 0.5, sit);
    if (g == 11) p = lifeRotX(p, ELB_Y * k, 0.0, umb ? UMB_ELBOW : mix(0.2 + amp * 0.35 + max(0.0, sh) * 0.5, 0.32, sit));
    p = lifeRotX(p, SHO_Y * k, 0.0, sh);
  }
  return p;
}
`;

function personInject(shader: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }, color: boolean, skin: THREE.Color[], hair: THREE.Color[]) {
  let v = shader.vertexShader.replace("#include <common>", "#include <common>\n" + PERSON_HEAD + (color ? "uniform vec3 uSkin[6];\nuniform vec3 uHair[8];\n" : ""));
  v = v.replace("#include <begin_vertex>", "vec3 transformed = lifePose(position, 0.0);");
  if (color) {
    shader.uniforms.uSkin = { value: skin };
    shader.uniforms.uHair = { value: hair };
    v = v.replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(lifePose(normal, 1.0) + vec3(0.0, 1e-4, 0.0));");
    v = v.replace("#include <color_vertex>", `#include <color_vertex>
      { int code = int(lp.y + 0.5), sl = code - (code / 16) * 16, st = int(aAcc.w + 0.5), hw = int(aTop.w + 0.5), fl = int(aAnim.w + 0.5);
        vec3 skin = uSkin[int(aPants.w + 0.5)];
        bool tee = (st & 3) == 2 && (fl & 8) == 0, shorts = (st & 4) != 0;
        if (sl == 0) vColor.rgb = aTop.rgb;
        else if (sl == 1) vColor.rgb = aPants.rgb;
        else if (sl == 2) vColor.rgb = skin;
        else if (sl == 4) vColor.rgb = aAcc.rgb;
        else if (sl == 5) vColor.rgb = aAcc.rgb * 0.45 + 0.02;
        else if (sl == 6) vColor.rgb = uHair[hw / 8];
        else if (sl == 7) vColor.rgb = aTop.rgb * 0.84;
        else if (sl == 8) vColor.rgb = aTop.rgb * 0.5;
        else if (sl == 9) vColor.rgb = aPants.rgb * 0.78;
        else if (sl == 10) vColor.rgb = (st & 8) != 0 ? vec3(0.03, 0.03, 0.035) : vec3(0.88);
        else if (sl == 12) vColor.rgb = tee ? skin : aTop.rgb;
        else if (sl == 13) vColor.rgb = shorts ? skin : aPants.rgb;
        else if (sl == 14) vColor.rgb = skin * 0.93; }`);
  }
  shader.vertexShader = v;
}

const SKIN = ["#f1d3b8", "#e0b48f", "#c68c5e", "#a86f45", "#7d4f30", "#55362a"].map((c) => new THREE.Color(c));
const HAIR = HAIR_COLORS.map((c) => new THREE.Color(c));

export function personMaterials() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  mat.onBeforeCompile = (s) => personInject(s, true, SKIN, HAIR);
  mat.customProgramCacheKey = () => "life-person-2";
  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (s) => personInject(s, false, SKIN, HAIR);
  depth.customProgramCacheKey = () => "life-person-depth-2";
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

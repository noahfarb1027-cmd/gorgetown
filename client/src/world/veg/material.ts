/**
 * Vegetation materials. Everything is a MeshLambertMaterial patched with onBeforeCompile, so trees take the scene's
 * lights, shadows, fog, tone mapping and colour management exactly like the rest of the world.
 *
 *  - tree material (LOD0 / LOD1): instanced limbs + spray cards, wind, per-leaf density, snow, dithered LOD cross-fade
 *  - depth material: same vertex path for the shadow pass (LOD1 geometry prefix only)
 *  - impostor material: camera-facing cards sampling the baked atlas (see impostor.ts)
 */
import * as THREE from "three";

export interface VegUniforms {
  uTime: { value: number };
  /** xz direction, strength, unused */
  uWind: { value: THREE.Vector4 };
  uCamPos: { value: THREE.Vector3 };
  /** k0 (LOD0→1 distance per unit lodSize), k1 (mesh→impostor), shadow range (m), unused */
  uLodK: { value: THREE.Vector4 };
  /** d0 max, d1 min, d1 max, unused */
  uLodC: { value: THREE.Vector4 };
  uAtlas: { value: THREE.Texture | null };
  uBark: { value: THREE.Texture | null };
  uAtlasPx: { value: number };
  uSnow: { value: number };
  uNight: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunCol: { value: THREE.Color };
  uA2C: { value: number };
  /** 0..1: how far leaf cards are grown (spring < 1). */
  uLeafGrow: { value: number };
  uTwigTint: { value: THREE.Color };
  /** x: darkest crown-interior occlusion, y: twig alpha boost per mip, z: alpha-test threshold, w: unused */
  uTune: { value: THREE.Vector4 };
  uImpAtlas: { value: THREE.Texture | null };
  uTileRect: { value: Float32Array };
  uTileWorld: { value: Float32Array };
  uImpInset: { value: number };
}

export function makeUniforms(maxVariants: number): VegUniforms {
  return {
    uTime: { value: 0 },
    uWind: { value: new THREE.Vector4(0.8, 0.6, 0.35, 0) },
    uCamPos: { value: new THREE.Vector3() },
    uLodK: { value: new THREE.Vector4(1.4, 5, 80, 0) },
    uLodC: { value: new THREE.Vector4(60, 10, 300, 0) },
    uAtlas: { value: null },
    uBark: { value: null },
    uAtlasPx: { value: 2048 },
    uSnow: { value: 0 },
    uNight: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() },
    uSunCol: { value: new THREE.Color(1, 0.96, 0.88) },
    uA2C: { value: 0 },
    uLeafGrow: { value: 1 },
    uTwigTint: { value: new THREE.Color(1.0, 0.95, 0.9) },
    uTune: { value: new THREE.Vector4(0.42, 0.3, 0.4, 0) },
    uImpAtlas: { value: null },
    uTileRect: { value: new Float32Array(maxVariants * 4) },
    uTileWorld: { value: new Float32Array(maxVariants * 4) },
    uImpInset: { value: 0.0005 },
  };
}

const VERT_PARS = /* glsl */ `
attribute vec3 aAnchor;
attribute vec4 aParams;
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 iC;
attribute vec4 iD;
attribute vec4 iE;
uniform float uTime;
uniform vec4 uWind;
uniform vec3 uCamPos;
uniform vec4 uLodK;
uniform vec4 uLodC;
uniform float uLodMode;
uniform float uLeafGrow;
uniform float uCardScale;
varying vec2 vTuv;
varying vec4 vMisc;
varying vec2 vFade;
varying vec4 vLeafA;
varying vec4 vLeafB;
varying vec4 vBark;
varying vec3 vWPos;
vec3 vegNormal;
vec3 vegTransform() {
  float tcode = floor(aParams.w + 0.001);
  float lsMax = 1.0 + fract(aParams.w + 0.001) * 2.0;
  float dens = iC.w;
  float ls = mix(1.0, lsMax, smoothstep(0.12, 0.55, dens) * uLeafGrow);
  if (tcode > 1.5) ls *= step(0.3, dens);
  if (tcode > 0.5) ls *= uCardScale;
  vec3 p = aAnchor + (position - aAnchor) * ls;
  vec3 n = normal;
  p.xz *= iB.y;
  p.y *= iA.w;
  float c = cos(iB.x), s = sin(iB.x);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  n.xz = vec2(c * n.x - s * n.z, s * n.x + c * n.z);
  #ifndef VEG_BAKE
    float ph = iB.z * 6.2831853;
    float gust = 0.65 + 0.35 * sin(uTime * 0.31 + dot(iA.xz, uWind.xy) * 0.045);
    float str = uWind.z * gust;
    float sway = (sin(uTime * 0.83 + ph) + 0.45 * sin(uTime * 1.9 + ph * 1.7)) * str;
    float h = max(p.y, 0.0);
    p.xz += uWind.xy * (sway * h * h * 0.0011);
    float w = aParams.x * iA.w * str;
    float pb = aParams.y * 6.2831853 + ph;
    p += vec3(sin(uTime * 1.63 + pb), 0.35 * sin(uTime * 2.21 + pb * 1.31), cos(uTime * 1.87 + pb * 0.73)) * w;
    vec3 off = position - aAnchor;
    float fl = step(0.5, tcode) * length(off) * (0.01 + 0.03 * dens) * str;
    p += n * (sin(uTime * 5.3 + pb * 3.0 + dot(position, vec3(1.7, 2.3, 1.1))) * fl);
  #endif
  vec3 wp = p + iA.xyz;

  float lo = 0.0, hi = 1.0;
  #ifndef VEG_BAKE
    float dist = distance(uCamPos, iA.xyz);
    float d0 = max(min(iB.w * uLodK.x, uLodC.x), 0.001);
    float d1 = clamp(iB.w * uLodK.y, uLodC.y, uLodC.z);
    // short cross-fade bands: LOD0/LOD1 share skeleton and cards, so a quick dissolve hides the swap without
    // leaving many trees half-stippled at any moment
    float f0 = smoothstep(d0 * 0.93, d0, dist);
    float f1 = 1.0 - smoothstep(d1 * 0.9, d1, dist);
    if (uLodMode < 0.5) { hi = 1.0 - f0; }
    else if (uLodMode < 1.5) { lo = 1.0 - f0; hi = f1; }
    else if (uLodMode < 2.5) { float sr = uLodK.z * iB.w; hi = 1.0 - smoothstep(sr * 0.85, sr, dist); }
    else if (uLodMode > 3.5) { hi = f1; }
  #endif
  vFade = vec2(lo, hi);
  vTuv = uv;
  vMisc = vec4(tcode, aParams.z, n.y, iB.z);
  vLeafA = iC;
  vLeafB = iD;
  vBark = iE;
  vWPos = wp;
  vegNormal = n;
  return wp;
}
`;

const FRAG_PARS = /* glsl */ `
uniform sampler2D uAtlas;
uniform sampler2D uBark;
uniform float uAtlasPx;
uniform float uSnow;
uniform float uNight;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform float uA2C;
uniform vec3 uTwigTint;
uniform vec4 uTune;
uniform vec3 uCamPos;
varying vec2 vTuv;
varying vec4 vMisc;
varying vec2 vFade;
varying vec4 vLeafA;
varying vec4 vLeafB;
varying vec4 vBark;
varying vec3 vWPos;
float vegIGN(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float vegHash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
`;

/** Shared colour path: sets vegCol / vegAlpha / vegLeaf / vegLum. */
const FRAG_COLOR = /* glsl */ `
  float vegNoise = vegIGN(gl_FragCoord.xy);
  #ifndef VEG_BAKE
    if (vegNoise < vFade.x || vegNoise >= vFade.y) discard;
  #endif
  float vegAlpha = 1.0;
  float vegLeaf = 0.0;
  float vegLum = 1.0;
  vec3 vegCol;
  float vegDens = vLeafA.a;
  float vegAoK = mix(0.3, 1.0, smoothstep(0.0, 0.6, vegDens));
  float vegAo = mix(1.0, mix(uTune.x, 1.0, pow(vMisc.y, 1.6)), vegAoK);
  if (vMisc.x > 0.5) {
    vec4 t = texture2D(uAtlas, vTuv);
    vec2 px = vTuv * uAtlasPx;
    vec2 gx = dFdx(px), gy = dFdy(px);
    float lod = max(0.0, 0.5 * log2(max(dot(gx, gx), dot(gy, gy)) + 1e-8));
    float far = clamp(lod * 0.5 - 0.25, 0.0, 1.0);
    float on = mix(step(t.b, vegDens - 0.004), vegDens * smoothstep(0.04, 0.3, vegDens), far);
    float leafA = clamp(t.g * (1.0 + lod * 0.7), 0.0, 1.0) * on;
    float twigA = t.r * (1.0 + lod * uTune.y) * step(vMisc.x, 1.5);
    vegAlpha = max(twigA, leafA);
    #ifndef VEG_BAKE
    {
      // thin out cards seen almost edge-on, which otherwise show as hard straight slivers at the crown edge
      vec3 gN = cross(dFdx(vWPos), dFdy(vWPos));
      float gl2 = dot(gN, gN);
      if (gl2 > 1e-14) vegAlpha *= smoothstep(0.03, 0.2, abs(dot(gN * inversesqrt(gl2), normalize(uCamPos - vWPos))));
    }
    #endif
    vegLeaf = clamp(leafA * 3.0, 0.0, 1.0);
    float hsh = fract(t.b * 57.31 + vMisc.w * 3.7);
    vec3 lc = mix(vLeafA.rgb, vLeafB.rgb, mix(step(hsh, vLeafB.a), vLeafB.a, far));
    float ll = 0.62 + 0.38 * t.a;
    vegLum = mix(1.0, ll, vegLeaf);
    vegCol = mix(mix(vBark.rgb, vec3(0.105, 0.08, 0.066), 0.7) * uTwigTint, lc * ll, vegLeaf);
    // snow dusts the upper side of evergreen boughs and frosts bare twigs
    float sn = uSnow * mix(0.3, smoothstep(0.05, 0.85, vMisc.z) * (0.35 + 0.6 * t.a), vegLeaf);
    vegCol = mix(vegCol, vec3(0.9, 0.93, 0.97), sn);
  } else {
    vec3 bk = texture2D(uBark, vTuv).rgb;
    float bt = vBark.a;
    if (bt < 0.5) { vegLum = mix(0.6, 1.2, bk.r); vegCol = vBark.rgb * vegLum; }
    else if (bt < 1.5) { vegLum = mix(0.25, 1.0, bk.g); vegCol = vBark.rgb * vegLum; }
    else { vegLum = mix(0.75, 1.15, bk.b); vegCol = mix(vBark.rgb * 0.8, vec3(0.62, 0.6, 0.5), smoothstep(0.35, 0.8, bk.b) * 0.8); }
    float sn = uSnow * smoothstep(0.25, 0.8, vMisc.z + (bk.r - 0.5) * 0.3);
    vegCol = mix(vegCol, vec3(0.9, 0.93, 0.97), sn);
  }
  vegCol *= vegAo;
`;

function patchTree(shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> }, U: VegUniforms, mode: number, cardScale: number): void {
  Object.assign(shader.uniforms, U, { uLodMode: { value: mode }, uCardScale: { value: cardScale } });
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\n" + VERT_PARS)
    .replace("#include <beginnormal_vertex>", "vec3 vegWP = vegTransform();\nvec3 objectNormal = vegNormal;")
    .replace("#include <begin_vertex>", "vec3 transformed = vegWP;")
    .replace("#include <fog_vertex>", "#include <fog_vertex>\nif (vFade.y - vFade.x <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\n" + FRAG_PARS)
    .replace("#include <map_fragment>", FRAG_COLOR + "\n diffuseColor = vec4(vegCol, vegAlpha);")
    .replace("#include <alphatest_fragment>", /* glsl */ `
      #ifdef VEG_BAKE
        if (diffuseColor.a <= vegNoise) discard;
      #else
        if (vMisc.x > 0.5) {
          if (uA2C > 0.5) {
            float a = clamp((diffuseColor.a - 0.2) * 2.4 + 0.2 + (vegNoise - 0.5) * 0.15, 0.0, 1.0);
            if (a < 0.2) discard;
            diffuseColor.a = a;
          } else {
            // a little dither on the threshold softens mip transitions; more than this reads as stipple
            if (diffuseColor.a < uTune.z + (vegNoise - 0.5) * 0.1) discard;
            diffuseColor.a = 1.0;
          }
        }
      #endif`)
    .replace("#include <normal_fragment_begin>", /* glsl */ `#include <normal_fragment_begin>
      if (vMisc.x > 0.5) {
        // sprays keep their volumetric shading normal on both faces, nudged toward the sun (wrap lighting)
        vec3 sv = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
        float svl = length(sv);
        normal = normalize(vNormal);
        if (svl > 1e-4) normal = normalize(normal + sv * (0.25 / svl));
      }`)
    .replace("#include <opaque_fragment>", /* glsl */ `
      #ifndef VEG_BAKE
      {
        vec3 vd = normalize(vWPos - uCamPos);
        float back = pow(max(dot(vd, uSunDir), 0.0), 3.0);
        // leaves: translucency; limbs and trunks: sky/ground bounce so they never go black against the light
        outgoingLight += diffuseColor.rgb * uSunCol * ((0.16 + back * 0.3) * vegLeaf + 0.13 * (1.0 - step(0.5, vMisc.x)));
      }
      outgoingLight *= 1.0 - uNight * mix(0.35, 0.82, step(0.5, vMisc.x));
      #endif
      #include <opaque_fragment>`)
    .replace("#include <dithering_fragment>", /* glsl */ `#include <dithering_fragment>
      #ifdef VEG_BAKE
      {
        float sh = vegLum * vegAo * (0.74 + 0.26 * vMisc.z);
        // wood shade is stored at 40 % for twig cards so the impostor can tell fine twigs from limbs and trunk
        gl_FragColor = vec4(vegLeaf * sh, (1.0 - vegLeaf) * min(sh, 1.0) * (vMisc.x > 0.5 ? 0.4 : 1.0), vegLeaf, 1.0);
      }
      #endif`);
}

/** mode: 0 = LOD0 mesh, 1 = LOD1 mesh (fades in where LOD0 fades out), 4 = LOD1 mesh for variants without a LOD0. */
export function makeTreeMaterial(U: VegUniforms, mode: 0 | 1 | 4, bake = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  // alpha-to-coverage is off on purpose: it writes fractional alpha into the target, which leaks through to the page
  // (or a post chain) on some drivers. Dithered alpha test instead.
  m.alphaToCoverage = false;
  if (bake) m.defines = { VEG_BAKE: 1 };
  m.onBeforeCompile = (shader) => patchTree(shader, U, bake ? 3 : mode, 1);
  m.customProgramCacheKey = () => "vegTree";
  return m;
}

export function makeDepthMaterial(U: VegUniforms): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = { ...(U as unknown as Record<string, THREE.IUniform>), uLodMode: { value: 2 }, uCardScale: { value: 1.3 } };
  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${VERT_PARS}
      void main() {
        vec3 wp = vegTransform();
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        if (vFade.y - vFade.x <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${FRAG_PARS}
      void main() {
        // world-anchored dither: stable while the shadow camera follows the player
        float n = vegHash3(floor(vWPos * 7.0));
        if (n >= vFade.y) discard;
        if (vMisc.x > 0.5) {
          vec4 t = texture2D(uAtlas, vTuv);
          float dens = vLeafA.a;
          float leafA = t.g * mix(step(t.b, dens - 0.004), dens, 0.6) * 1.6;
          float twigA = t.r * 1.6 * step(vMisc.x, 1.5);
          if (max(leafA * 1.6, twigA) < 0.25 + 0.5 * n) discard;
        }
        gl_FragColor = vec4(1.0);
      }`,
  });
}

export function makeImpostorMaterial(U: VegUniforms, nVariants: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", /* glsl */ `#include <common>
        attribute vec4 jA;
        attribute vec4 jB;
        attribute vec4 jC;
        attribute vec4 jD;
        attribute vec4 jE;
        uniform vec3 uCamPos;
        uniform vec4 uLodK;
        uniform vec4 uLodC;
        uniform float uTime;
        uniform vec4 uWind;
        uniform vec4 uTileRect[${nVariants}];
        uniform vec4 uTileWorld[${nVariants}];
        uniform float uImpInset;
        varying vec4 vUvAB;
        varying vec4 vImp;
        varying vec4 vLeaf;
        varying vec3 vBarkC;
        varying vec3 vTrunkC;
        varying vec3 vRight;
        varying vec3 vToCam;
        vec3 impWP;`)
      .replace("#include <beginnormal_vertex>", /* glsl */ `
        int vi = int(jB.z + 0.5);
        vec4 tr = uTileRect[vi];
        vec4 tw = uTileWorld[vi];
        vec3 tc = uCamPos - jA.xyz;
        float dist = length(tc);
        tc.y = 0.0;
        tc /= max(length(tc), 0.001);
        vec3 rgt = vec3(tc.z, 0.0, -tc.x);
        float d1 = clamp(jB.w * uLodK.y, uLodC.y, uLodC.z);
        float fade = smoothstep(d1 * 0.9, d1, dist);
        float hgt = (tw.w + position.y * tw.y) * jA.w;
        impWP = jA.xyz + rgt * (position.x * tw.x * jB.x) + vec3(0.0, hgt, 0.0);
        float ph = jD.w * 6.2831853;
        float gust = 0.65 + 0.35 * sin(uTime * 0.31 + dot(jA.xz, uWind.xy) * 0.045);
        float sway = (sin(uTime * 0.83 + ph) + 0.45 * sin(uTime * 1.9 + ph * 1.7)) * uWind.z * gust;
        float hh = max(hgt, 0.0);
        impWP.xz += uWind.xy * (sway * hh * hh * 0.0011);
        float ang = atan(tc.z, tc.x) - jB.y;
        float f = fract(ang / 6.2831853) * tw.z;
        float i0 = floor(f);
        float i1 = mod(i0 + 1.0, tw.z);
        float u = mix(uImpInset / tr.z, 1.0 - uImpInset / tr.z, position.x + 0.5);
        float v = tr.y + mix(uImpInset * 2.0 / tr.w, 1.0 - uImpInset * 2.0 / tr.w, position.y) * tr.w;
        vUvAB = vec4(tr.x + (i0 + u) * tr.z, v, tr.x + (i1 + u) * tr.z, v);
        vImp = vec4(smoothstep(0.3, 0.7, f - i0), fade, position.x * 2.0, position.y);
        vLeaf = jC;
        vBarkC = jD.rgb;
        vTrunkC = jE.rgb;
        vRight = rgt;
        vToCam = tc;
        vec3 objectNormal = tc;`)
      .replace("#include <begin_vertex>", "vec3 transformed = impWP;")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\nif (vImp.y <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
        uniform sampler2D uImpAtlas;
        uniform float uSnow;
        uniform float uNight;
        uniform vec3 uSunCol;
        float impLeafK;
        varying vec4 vUvAB;
        varying vec4 vImp;
        varying vec4 vLeaf;
        varying vec3 vBarkC;
        varying vec3 vTrunkC;
        varying vec3 vRight;
        varying vec3 vToCam;`)
      .replace("#include <map_fragment>", /* glsl */ `
        vec4 s = mix(texture2D(uImpAtlas, vUvAB.xy), texture2D(uImpAtlas, vUvAB.zw), vImp.x);
        float leafCov = s.b * vLeaf.a;
        float twCov0 = max(s.a - s.b, 0.0);
        // leaves were baked at the season's fullest density; where this tree has dropped them, the twigs they hid show
        float bare = s.b * (1.0 - vLeaf.a) * 0.28;
        float twCov = twCov0 + bare;
        float cov = twCov + leafCov;
        // Coverage → opacity as if the baked layer were several overlapping layers deep: the mesh it replaces draws
        // twigs and leaves alpha-tested with a per-mip alpha boost, so it reads denser than the averaged coverage.
        // A steep ramp rather than a soft veil: the alpha-tested mesh reads as dark twigs with sky between them, and a
        // uniform half-transparent haze in its place looks lighter and greyer at the hand-over even at equal coverage.
        float aTw = smoothstep(0.05, 0.2, twCov);
        float aLf = smoothstep(0.06, 0.3, leafCov);
        float impA = clamp(aTw + aLf - aTw * aLf, 0.0, 1.0) * vImp.y;
        if (impA < 0.02) discard;
        float wood = s.g / max(twCov0, 0.004);
        // unmix: twig texels were baked at 0.4 × shade, limb texels at 1 × shade (shade ≈ 0.8)
        float limb = clamp((wood - 0.3) / 0.5, 0.0, 1.0);
        vec3 woodCol = mix(vBarkC, vTrunkC, limb) * (wood / mix(0.4, 1.0, limb));
        vec3 impCol = (woodCol * twCov0 + vBarkC * (0.8 * bare) + vLeaf.rgb * (1.2 * s.r * vLeaf.a)) / max(cov, 0.004);
        float impLeaf = leafCov / max(cov, 0.004);
        float impSn = uSnow * mix(0.3, 0.55 * smoothstep(0.2, 0.9, vImp.w), impLeaf);
        impCol = mix(impCol, vec3(0.9, 0.93, 0.97), impSn);
        impLeafK = impLeaf;
        diffuseColor = vec4(impCol, impA);`)
      .replace("#include <opaque_fragment>", /* glsl */ `
        // same translucency lift and night dimming as the mesh sprays (see patchTree)
        outgoingLight += diffuseColor.rgb * uSunCol * (0.16 * impLeafK);
        outgoingLight *= 1.0 - uNight * mix(0.65, 0.82, impLeafK);
        #include <opaque_fragment>`)
      .replace("#include <normal_fragment_begin>", /* glsl */ `#include <normal_fragment_begin>
        {
          float nx = vImp.z * 0.55;
          float ny = 0.1 + 0.6 * vImp.w;
          float nz = sqrt(max(0.1, 1.0 - nx * nx - ny * ny));
          vec3 nW = normalize(vRight * nx + vec3(0.0, ny, 0.0) + vToCam * nz);
          normal = normalize(mat3(viewMatrix) * nW);
        }`);
  };
  m.customProgramCacheKey = () => "vegImp" + nVariants;
  return m;
}

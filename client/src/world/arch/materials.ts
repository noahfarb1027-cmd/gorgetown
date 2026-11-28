/**
 * Shared materials. One material per wall/roof texture, one for trim, one for plain painted/metal parts, one for
 * glass, one for the far LOD. Per-building colour is in vertex colours so every building shares them.
 *
 * Bucket names used by the builders:  "w:<WallMaterial>"  "r:<RoofMaterial>"  "trim"  "plain"  "glass"
 */
import * as THREE from "three";
import type { RoofMaterial, WallMaterial, WorldLook } from "../types";
import { TextureLib } from "./textures";

export interface LookUniforms {
  /** x night, y snow, z wet, w time */
  uLook: { value: THREE.Vector4 };
  uSun: { value: THREE.Vector3 };
}

const VERT_PARS = /* glsl */ `
attribute vec4 aX;
varying vec4 vX;
varying vec3 vWN;
varying vec3 vWP;
`;
const VERT_MAIN = /* glsl */ `
vX = aX;
vWN = normalize(mat3(modelMatrix) * normal);
vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
const FRAG_PARS = /* glsl */ `
varying vec4 vX;
varying vec3 vWN;
varying vec3 vWP;
uniform vec4 uLook;
uniform vec3 uMortar;
float ahash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
// sine-free 2D hash (Hoskins): neighbouring integer cells get unrelated values. ahash on cell ids that step by a
// constant (curtain-wall columns, 53 apart) walks the sine almost in phase, so whole runs of cells lit together.
float chash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;
const SURF_COLOR = /* glsl */ `
{
  vec3 tint = vColor.rgb;
  #ifdef USE_MAP
    vec4 tx = texture2D(map, vMapUv);
    // fade the texture contrast with distance so far walls are calm and equal the tint
    float lod = clamp(1.0 - length(vWP - cameraPosition) / 260.0, 0.25, 1.0);
    vec3 unit = tint * mix(vec3(1.0), tx.rgb * 2.0, lod);
    vec3 mort = mix(tint, uMortar, 0.5) * 0.92;
    diffuseColor.rgb = mix(mort, unit, mix(1.0, tx.a, lod));
  #else
    diffuseColor.rgb = tint;
  #endif
  float ao = mix(0.66, 1.0, smoothstep(-0.2, 1.5, vX.x)) * mix(0.74, 1.0, smoothstep(0.0, 0.8, vX.y));
  diffuseColor.rgb *= ao * (1.0 - 0.22 * uLook.z);
  float sn = uLook.y * smoothstep(0.5, 0.85, vWN.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.96), sn);
}
`;

function patch(m: THREE.MeshStandardMaterial, look: LookUniforms, extra: (s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, { value: unknown }> }) => void, key: string) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uLook = look.uLook;
    s.uniforms.uSun = look.uSun;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + VERT_PARS).replace("#include <project_vertex>", VERT_MAIN + "\n#include <project_vertex>");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n" + FRAG_PARS);
    extra(s as never);
  };
  m.customProgramCacheKey = () => key;
}

export class Materials {
  look: LookUniforms = { uLook: { value: new THREE.Vector4(0, 0, 0, 0) }, uSun: { value: new THREE.Vector3(0.4, 0.8, 0.3) } };
  tex: TextureLib;
  private cache = new Map<string, THREE.Material>();
  far: THREE.MeshStandardMaterial;

  constructor(renderer: THREE.WebGLRenderer, public low: boolean) {
    const aniso = Math.min(low ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
    this.tex = new TextureLib(low ? 512 : 1024, aniso);
    this.far = this.makeFar();
  }

  private surface(key: string, set: { map: THREE.Texture; normal: THREE.Texture } | null, mortar: number, rough: number, normalScale: number, metal = 0, albedo = 1): THREE.Material {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal });
    if (set) { m.map = set.map; m.normalMap = set.normal; m.normalScale.set(normalScale, normalScale); }
    const um = { value: new THREE.Color(mortar) };
    patch(m, this.look, (s) => {
      s.uniforms.uMortar = um;
      s.fragmentShader = s.fragmentShader
        .replace("#include <map_fragment>", "")
        .replace("#include <color_fragment>", SURF_COLOR + (albedo !== 1 ? `diffuseColor.rgb *= ${albedo.toFixed(3)};` : ""))
        .replace("#include <roughnessmap_fragment>", `float roughnessFactor = roughness;
          #ifdef USE_NORMALMAP
            roughnessFactor = mix(roughnessFactor, texture2D(normalMap, vNormalMapUv).a, 0.8);
          #endif
          roughnessFactor = mix(roughnessFactor, 0.3, uLook.z * 0.6);`);
    }, "arch-surf-" + (set ? "t" : "p") + (albedo !== 1 ? albedo : ""));
    m.name = key;
    return m;
  }

  /** Texture key ("w:…" / "r:…") a bucket's material is generated from, when not made yet; else null. */
  texNeeded(name: string): string | null {
    if (this.cache.has(name)) return null;
    const k = name.startsWith("w:") || name.startsWith("r:") ? name : name === "trim" ? "w:limestone" : null;
    return k && !this.tex.has(k) ? k : null;
  }

  /** Material for a bucket name. */
  get(name: string): THREE.Material {
    let m = this.cache.get(name);
    if (m) return m;
    if (name.startsWith("w:")) {
      const k = name.slice(2) as WallMaterial;
      const metal = k === "metal_panel" ? 0.55 : k === "glass_curtain" ? 0.3 : 0;
      const mortar = k.startsWith("brick") ? 0xb9b2a4 : k === "llenroc" ? 0x9a968c : 0x8f8c86;
      m = this.surface(name, this.tex.wall(k), mortar, 0.9, this.low ? 0.7 : 1, metal);
    } else if (name.startsWith("r:")) {
      const k = name.slice(2) as RoofMaterial;
      const metal = k === "metal_standing_seam" ? 0.5 : k === "copper_green" ? 0.15 : 0;
      m = this.surface(name, this.tex.roof(k), 0x555555, 0.86, 1, metal, /slate|shingle|tile/.test(k) ? 0.8 : 1);
    } else if (name === "trim") {
      m = this.surface(name, this.tex.wall("limestone"), 0x9c978c, 0.85, 0.45);
    } else if (name === "glass") {
      m = this.makeGlass();
    } else if (name === "perf") {
      m = this.makePerf();
    } else {
      m = this.surface(name, null, 0x888888, 0.62, 0);
    }
    this.cache.set(name, m);
    return m;
  }

  /**
   * Perforated stainless-steel panels (Gates Hall's scale skin): a satin metal plate with a staggered field of round
   * holes cut by alphaTest, seen from both sides. UVs are metres; ~80 holes per square metre (~35 % open). Far away the
   * mipmapped alpha averages above the cut-off, so the skin turns into a calm solid veil instead of shimmering.
   */
  private makePerf(): THREE.Material {
    const N = 64, cv = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(N, N) : Object.assign(document.createElement("canvas"), { width: N, height: N });
    const g = cv.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    g.fillStyle = "#fff"; g.fillRect(0, 0, N, N); g.fillStyle = "#000";
    // two staggered rows of holes per tile (tile = 0.16 m: holes ~6 cm across)
    for (const [x, y] of [[0.25, 0.25], [0.75, 0.75], [0.25 + 1, 0.25], [0.75 - 1, 0.75], [0.25, 0.25 + 1], [0.75, 0.75 - 1]]) { g.beginPath(); g.arc(x * N, y * N, N * 0.19, 0, Math.PI * 2); g.fill(); }
    const t = new THREE.CanvasTexture(cv as HTMLCanvasElement);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 0.16, 1 / 0.16); t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace;
    const m = this.surface("perf", null, 0x888888, 0.38, 0, 0.6) as THREE.MeshStandardMaterial;
    m.alphaMap = t; m.alphaTest = 0.5; m.side = THREE.DoubleSide;
    return m;
  }

  private makeGlass(): THREE.Material {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.0 });
    patch(m, this.look, (s) => {
      s.fragmentShader = s.fragmentShader
        .replace("#include <color_fragment>", `
          vec3 gt = vColor.rgb;
          // per-window constants arrive as interpolated varyings: quantise before hashing or the hash turns
          // float jitter into per-pixel speckle
          float wid = floor(vX.x * 4096.0 + 0.5);
          // large glazing (curtain walls, ribbons) carries mullion cells in vX.z = 2 + storey * 2048 + column:
          // each cell gets its own id (quantised like wid), and whole storeys can stay dark
          float cz = vX.z - 2.0, isCell = step(0.0, cz);
          float cSt = floor(max(cz, 0.0) / 2048.0 + 1e-4), cCol = floor(max(cz, 0.0) - cSt * 2048.0);
          float cid = wid + isCell * (cSt * 389.0 + cCol * 53.0);
          // cells: per-cell randoms from the sine-free hash of (column, storey), offset per building
          vec2 cKey = vec2(cCol, cSt) + mod(wid, 997.0) * vec2(0.731, 1.379);
          float stDark = isCell * step(0.8, chash(vec2(cSt * 1.913 + 7.0, mod(wid, 997.0) * 0.37)));
          vec3 wV = normalize(cameraPosition - vWP);
          vec3 wN = dot(vWN, vWN) > 1e-10 ? normalize(vWN) : vec3(0.0, 1.0, 0.0);
          vec3 R = reflect(-wV, wN);
          float fres = pow(1.0 - clamp(dot(wN, wV), 0.0, 1.0), 4.0);
          float day = 1.0 - uLook.x;
          vec3 sky = mix(vec3(0.74, 0.80, 0.86), vec3(0.36, 0.52, 0.76), smoothstep(0.0, 0.8, R.y));
          sky = mix(vec3(0.20, 0.21, 0.19), sky, smoothstep(-0.25, 0.05, R.y));
          sky = mix(sky * vec3(0.06, 0.08, 0.14), sky, day);
          // per-window variation (stable): reflections of sky vs trees/buildings opposite, curtains, open panes
          float wv = mix(ahash(cid * 0.0531 + 1.7), chash(cKey + 1.7), isCell);
          // stained glass (rose windows, chapel tracery): flagged by +10 on the reflectivity channel; always lit at night
          float stain = step(5.0, vX.y);
          float ry = vX.y - 10.0 * stain;
          float refl = mix(0.30, 0.95, fres) * clamp(0.55 + ry, 0.0, 2.0) * mix(0.65, 1.35, wv);
          // soft horizon band: the lower part of a pane reflects darker ground / buildings
          sky *= mix(0.72, 1.08, smoothstep(0.0, 0.85, vX.w));
          // faint interior: darker toward the top (ceiling), blinds on some windows
          float blind = step(0.72, mix(ahash(cid * 0.00731 + 2.0), chash(cKey * 2.3 + 2.0), isCell)) * step(0.55, vX.w);
          vec3 inside = gt * (0.55 + 0.35 * (1.0 - vX.w)) + vec3(0.5, 0.48, 0.44) * blind * 0.5;
          diffuseColor.rgb = inside * day * 0.6;
          // cells: ~45 % of cells on lit storeys, ~20 % of storeys dark → about a third of a curtain wall lit, bay by bay
          float rLit = mix(ahash(cid * 0.0917 + 0.37), chash(cKey + 0.37), isCell);
          float lit = max(step(mix(0.52, 0.55, isCell), rLit) * (1.0 - stDark), stain) * uLook.x;
          vec3 warm = mix(vec3(1.0, 0.66, 0.30), vec3(1.0, 0.86, 0.60), mix(ahash(cid * 0.0031 + 5.0), chash(cKey * 1.7 + 5.0), isCell));
          // jewel-toned stained glass: the glow takes the glass colour, with warm light through the pale panes
          warm = mix(warm, clamp(gt * 3.2 + vec3(0.18, 0.12, 0.08), 0.0, 1.2), stain * 0.75);
          diffuseColor.rgb = mix(diffuseColor.rgb, gt * 0.9 + 0.04, stain * day);
          float fall = 0.55 + 0.45 * smoothstep(1.0, 0.0, vX.w) + 0.25 * blind;
          vec3 glassGlow = sky * refl * 0.55 + warm * lit * fall * 1.5;
        `)
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += glassGlow;")
        // glass is lit by its own reflection term: direct sun on thin recessed panes only adds shadow-edge speckle
        // and specular streaks, and the env specular doubles the sky.
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
          reflectedLight.directSpecular *= 0.06; reflectedLight.directDiffuse *= 0.35; reflectedLight.indirectSpecular *= 0.3;`);
    }, "arch-glass");
    m.name = "glass";
    return m;
  }

  private makeFar(): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
    const look = this.look;
    m.onBeforeCompile = (s) => {
      s.uniforms.uLook = look.uLook;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", `#include <common>
          attribute vec4 aW; attribute vec4 aW2; varying vec4 vW; varying vec4 vW2; varying float vNy;`)
        .replace("#include <project_vertex>", `vW = aW; vW2 = aW2; vNy = normalize(mat3(modelMatrix) * normal).y;
          #include <project_vertex>`);
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>
          varying vec4 vW; varying vec4 vW2; varying float vNy; uniform vec4 uLook;
          float fhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
        .replace("#include <color_fragment>", `
          diffuseColor.rgb *= vColor.rgb;
          vec3 farGlow = vec3(0.0);
          if (vW.z > 0.01) {
            vec2 g = vec2(vW.x / vW.z, vW.y / vW.w);
            vec2 cell = floor(g), f = fract(g);
            float floors = floor(vW2.w), sill = fract(vW2.w);
            vec2 fw = fwidth(g) * 0.75 + 1e-4;
            float hw = vW2.x * 0.5;
            float mx = smoothstep(hw + fw.x, hw - fw.x, abs(f.x - 0.5));
            float my = smoothstep(sill - fw.y, sill + fw.y, f.y) * smoothstep(sill + vW2.y + fw.y, sill + vW2.y - fw.y, f.y);
            float inr = step(0.0, g.y) * step(g.y, floors);
            // fade to the average when cells get smaller than a pixel
            float vis = clamp(1.0 - max(fw.x, fw.y) * 1.2, 0.0, 1.0);
            // seed quantised before use; +1 paired windows, +2 curtain-wall / ribbon cells, +4 × arch kind (1 round,
            // 2 pointed, 3 segmental) arched windows (see far.ts)
            float sq = floor(vW2.z * 4096.0 + 0.5), kk = floor(sq / 4096.0);
            float pair = mod(kk, 2.0), big = step(1.5, mod(kk, 4.0)), arch = floor(kk / 4.0 + 1e-3);
            float seed = mod(sq, 4096.0) / 4096.0;
            float top = sill + vW2.y;
            // a pair: two lights in the bay's window band, split by a pier
            float lx = (f.x - 0.5) / max(hw, 1e-3), hwE = hw, ax = clamp(lx, -1.0, 1.0);
            if (pair > 0.5) {
              hwE = hw * 0.42;
              float axP = (abs(lx) - 0.5) / 0.42, fl = fw.x / max(hwE, 1e-3);
              mx *= smoothstep(1.0 + fl, 1.0 - fl, abs(axP));
              ax = clamp(axP, -1.0, 1.0);
            }
            if (arch > 0.5) {
              // light half-width in cell-height units: the arch rise follows the opening's real proportions
              float hwY = hwE * vW.z / max(vW.w, 1e-3);
              float rise = min(vW2.y * 0.5, hwY * (arch < 1.5 ? 1.0 : arch < 2.5 ? 1.48 : 0.34));
              float pr = arch < 1.5 ? sqrt(max(0.0, 1.0 - ax * ax))
                : arch < 2.5 ? sqrt(max(0.0, 2.56 - (abs(ax) + 0.6) * (abs(ax) + 0.6))) / 1.4832
                : 1.0 - ax * ax;
              float aTop = top - rise + rise * pr;
              my *= smoothstep(aTop + fw.y, aTop - fw.y, f.y);
              // centre mullion and a transom at the springing line (stone tracery / glazing bars)
              float tx = 0.05 / max(vW.z, 0.1), ty = 0.05 / max(vW.w, 0.1);
              float bars = max(step(0.45, hwE * vW.z) * smoothstep(tx + fw.x, tx - fw.x, abs(ax * hwE)),
                               step(arch, 2.5) * smoothstep(ty + fw.y, ty - fw.y, abs(f.y - (top - rise))));
              my *= 1.0 - 0.85 * bars;
            }
            float mask = mix(vW2.x * vW2.y * (arch > 0.5 ? 0.88 : 1.0) * (pair > 0.5 ? 0.84 : 1.0), mx * my, vis) * inr;
            float stDark = big * step(0.8, fhash(vec2(cell.y * 1.37 + 3.1, seed * 53.0)));
            float lit = step(mix(0.52, 0.38, big), fhash(cell + seed * 37.0)) * (1.0 - stDark) * uLook.x;
            vec3 warm = mix(vec3(1.0, 0.66, 0.30), vec3(1.0, 0.86, 0.60), fhash(cell.yx + seed));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.13, 0.17) + 0.25 * vec3(0.36, 0.5, 0.7) * (1.0 - uLook.x), mask * 0.82);
            farGlow = warm * lit * mask * 1.1;
          }
          else if (vW.z < -0.5) {
            // lit glass (stained glass, monitors, passage lamps): glows by its own colour at night, like the near glass
            farGlow = clamp(vColor.rgb * 3.2 + vec3(0.18, 0.12, 0.08), 0.0, 1.2) * uLook.x * 1.1;
          }
          diffuseColor.rgb *= 1.0 - 0.22 * uLook.z;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.96), uLook.y * smoothstep(0.5, 0.85, vNy));
        `)
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += farGlow;");
    };
    m.customProgramCacheKey = () => "arch-far";
    m.name = "arch-far";
    return m;
  }

  setLook(l: WorldLook) {
    this.look.uLook.value.set(l.night, l.snow, l.wet, l.time);
    this.look.uSun.value.copy(l.sunDir);
  }
}

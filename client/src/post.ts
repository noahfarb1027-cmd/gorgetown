import * as THREE from "three";
import { Effect, EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect, KernelSize } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { WARM } from "./gpuwarm";

export type Quality = "high" | "low";

/** Replaces NaN/Inf pixels and clamps extremes so one bad fragment can't be smeared across the screen by bloom. */
class SanitizeEffect extends Effect {
  constructor() {
    super("Sanitize", `void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
      vec3 c = inputColor.rgb;
      uvec3 b = floatBitsToUint(c) & uvec3(0x7f800000u);   // exponent all-ones = NaN or Inf (immune to fast-math)
      if (any(equal(b, uvec3(0x7f800000u)))) c = vec3(0.0);
      outputColor = vec4(clamp(c, 0.0, 48.0), 1.0);
    }`);
  }
}

export function pickQuality(): Quality {
  const q = new URLSearchParams(location.search).get("q");
  if (q === "high" || q === "low") return q;
  const coarse = matchMedia("(pointer: coarse)").matches;
  return coarse || (navigator.hardwareConcurrency ?? 8) <= 4 ? "low" : "high";
}

/**
 * Starting pixel ratio for the tier: 2 (high) / 1.5 (low), and phones (coarse pointer) start at ≤ 1.25 (B3; their
 * 3× screens otherwise fill ~2.5× the pixels for little visible gain). Dynamic resolution (perf.ts) only goes down from
 * here. `?nodyn` restores the old cap.
 */
export function baseDpr(quality: Quality) {
  let cap = quality === "high" ? 2 : 1.5;
  try { if (!new URLSearchParams(location.search).has("nodyn") && matchMedia("(pointer: coarse)").matches) cap = Math.min(cap, 1.25); } catch { /* no DOM */ }
  return Math.min(devicePixelRatio || 1, cap);
}

export function makeRenderer(canvas: HTMLCanvasElement, quality: Quality) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === "low", powerPreference: "high-performance", stencil: false });
  renderer.setPixelRatio(baseDpr(quality));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (quality === "low") { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.85; }
  else renderer.toneMapping = THREE.NoToneMapping;
  return renderer;
}

/**
 * Screen-space AO tuning. Outdoors: building-scale (2.2 m) occlusion. Indoors the rooms carry their own baked AO and the
 * only dynamic things are people, so the outdoor radius drew a big, blotchy dark halo around the player on the floor and
 * the walls nearby (the "shadow of the user indoors"; it even stayed when the avatar faded out near a wall). Indoors it is
 * a contact shadow: a soft, small darkening right under the feet (scripts/qa/indoor_shadow.cjs).
 */
export const AO_OUTDOOR = { aoRadius: 2.2, distanceFalloff: 1.0, intensity: 2.4, denoiseRadius: 10 };
export const AO_INDOOR = { aoRadius: 0.4, distanceFalloff: 0.3, intensity: 1.4, denoiseRadius: 6 };
/**
 * Minigame stages (activities/runner.ts) declare `scene.userData.ao`: "interior" (rooms, rinks, halls: the contact
 * profile above), "outdoor" (a big open stage: occlusion at prop scale, no metre-wide halo round the player) or "off".
 * The live campus and interior rooms keep their own profiles. (scripts/qa/stage_shadow.cjs)
 */
export const AO_STAGE_OUTDOOR = { aoRadius: 0.9, distanceFalloff: 0.5, intensity: 1.5, denoiseRadius: 8 };
export type AoProfile = "interior" | "outdoor" | "off";

/** Frame pipeline: ambient occlusion → bloom (lit windows, lamps, sun) → tone map → SMAA. "low" renders directly. */
export class Pipeline {
  private composer: EffectComposer | null = null;
  private render1: RenderPass | null = null;
  private ao: any = null;
  private bloom: BloomEffect | null = null;
  private tone: ToneMappingEffect | null = null;

  /** The exterior world's scene (the one the pipeline was made for). */
  private outdoor: THREE.Scene;
  constructor(private renderer: THREE.WebGLRenderer, private quality: Quality, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.outdoor = scene;
    if (quality !== "high") return;
    const qp = new URLSearchParams(location.search);
    const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.render1 = new RenderPass(scene, camera);
    composer.addPass(this.render1);
    if (!qp.has("noao")) try {
      this.ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight);
      const c = this.ao.configuration;
      Object.assign(c, AO_OUTDOOR); c.aoSamples = 12; c.denoiseSamples = 6; c.halfRes = true; c.depthAwareUpsampling = true; c.screenSpaceRadius = false;
      c.color = new THREE.Color(0.02, 0.025, 0.04);
      composer.addPass(this.ao);
    } catch (e) { console.warn("AO unavailable", e); this.ao = null; }
    this.bloom = new BloomEffect({ luminanceThreshold: 2.2, luminanceSmoothing: 0.4, intensity: 0.5, mipmapBlur: false, kernelSize: KernelSize.MEDIUM });
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    const vig = new VignetteEffect({ darkness: 0.32, offset: 0.36 });
    const smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
    composer.addPass(new EffectPass(camera, new SanitizeEffect()));
    // Bloom is opt-in (?bloom=1): its blur produced black blocks under software GL and it is unverified on real GPUs.
    composer.addPass(qp.has("bloom") ? new EffectPass(camera, this.bloom, this.tone, vig) : new EffectPass(camera, this.tone, vig));
    composer.addPass(new EffectPass(camera, smaa));
    this.composer = composer;
    // The scene is drawn into the composer's half-float buffer (linear output), not the canvas (sRGB output): a
    // program compiled for the canvas is a different program. Compile (compileAsync, warmGpu) for the buffer too, so
    // warmed programs are the ones the first frames really use (else every one is compiled again on first draw).
    const rt = (composer as unknown as { inputBuffer?: THREE.WebGLRenderTarget }).inputBuffer;
    if (rt?.isWebGLRenderTarget) {
      WARM.target = rt;
      const c0 = renderer.compile.bind(renderer);
      renderer.compile = ((s: THREE.Object3D, cam: THREE.Camera, t?: THREE.Scene | null) => {
        if (renderer.getRenderTarget()) return c0(s, cam, t);
        renderer.setRenderTarget(rt);
        try { return c0(s, cam, t); } finally { renderer.setRenderTarget(null); }
      }) as typeof renderer.compile;
    }
  }

  /** Swap what is being rendered (exterior world ↔ an interior scene). */
  setScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (this.render1) { this.render1.mainScene = scene; this.render1.mainCamera = camera; }
    if (this.ao) {
      this.ao.scene = scene; this.ao.camera = camera;
      // interiors (interiors/kit/room.ts scenes, which carry userData.exposure) and minigame stages (userData.ao) get
      // their own profile; the world keeps the outdoor AO
      const want = scene === this.outdoor ? null : (scene.userData.ao as AoProfile | undefined);
      const prof = want === "interior" ? AO_INDOOR : want === "outdoor" ? AO_STAGE_OUTDOOR : scene !== this.outdoor && "exposure" in scene.userData ? AO_INDOOR : AO_OUTDOOR;
      this.ao.enabled = want !== "off";
      const c = this.ao.configuration as Record<string, number>;
      for (const [k, v] of Object.entries(prof)) if (c[k] !== v) c[k] = v;
    }
    this.scene = scene; this.camera = camera;
  }
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;

  setNight(n: number) {
    if (this.bloom) this.bloom.intensity = 0.45 + 0.9 * n;
    if (this.quality === "low") this.renderer.toneMappingExposure = 0.85 + 0.3 * n;
  }

  setSize(w: number, h: number) {
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
    // AO runs at CSS size (as before) but never above the drawing buffer, so a lowered pixel ratio also saves AO work
    const pr = Math.min(1, this.renderer.getPixelRatio());
    this.ao?.setSize?.(w * pr, h * pr);
  }

  /** Dynamic resolution (perf.ts): new renderer pixel ratio, render targets resized to match. */
  setPixelRatio(dpr: number) {
    this.renderer.setPixelRatio(dpr);
    this.setSize(innerWidth, innerHeight);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number) {
    if (this.composer) {
      if (this.scene !== scene || this.camera !== camera) this.setScene(scene, camera);
      this.composer.render(dt);
    } else this.renderer.render(scene, camera);
  }
}

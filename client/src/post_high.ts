// The "high" frame pipeline (post.ts Pipeline): composer, ambient occlusion, tone map, vignette, SMAA. A lazy chunk —
// postprocessing + n8ao are only downloaded where quality is "high" (desktops), never on phones / "low".
import * as THREE from "three";
import { Effect, EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect, KernelSize } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { WARM } from "./gpuwarm";
import { AO_OUTDOOR } from "./post";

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

/** Builds the "high" pipeline for post.ts Pipeline (the body of its constructor before the split). */
export function buildHigh(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const qp = new URLSearchParams(location.search);
  let ao: any = null;
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  const render1 = new RenderPass(scene, camera);
  composer.addPass(render1);
  if (!qp.has("noao")) try {
    ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight);
    const c = ao.configuration;
    Object.assign(c, AO_OUTDOOR); c.aoSamples = 12; c.denoiseSamples = 6; c.halfRes = true; c.depthAwareUpsampling = true; c.screenSpaceRadius = false;
    c.color = new THREE.Color(0.02, 0.025, 0.04);
    composer.addPass(ao);
  } catch (e) { console.warn("AO unavailable", e); ao = null; }
  const bloom = new BloomEffect({ luminanceThreshold: 2.2, luminanceSmoothing: 0.4, intensity: 0.5, mipmapBlur: false, kernelSize: KernelSize.MEDIUM });
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const vig = new VignetteEffect({ darkness: 0.32, offset: 0.36 });
  const smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
  composer.addPass(new EffectPass(camera, new SanitizeEffect()));
  // Bloom is opt-in (?bloom=1): its blur produced black blocks under software GL and it is unverified on real GPUs.
  composer.addPass(qp.has("bloom") ? new EffectPass(camera, bloom, tone, vig) : new EffectPass(camera, tone, vig));
  composer.addPass(new EffectPass(camera, smaa));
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
  return { composer, render1, ao, bloom, tone };
}

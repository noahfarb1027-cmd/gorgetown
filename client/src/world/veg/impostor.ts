/**
 * Impostor atlas: every variant is rendered from N directions around it into one texture, from our own meshes, at
 * init and again whenever the season changes — so far trees always match the near ones.
 *
 * Texel = premultiplied coverage data, not colour:
 *   R = Σ leaf shade   G = Σ limb/twig shade   B = leaf coverage   A = total coverage
 * so the impostor shader can tint leaves per tree (fall colour) and thin them per tree (leaf drop) at run time.
 * Each tile is rendered 4× supersampled with stochastic alpha and box-filtered down, which turns fine twigs into the
 * soft translucent haze that real bare crowns have at distance.
 */
import * as THREE from "three";
import type { VegUniforms } from "./material";
import { makeTreeMaterial } from "./material";
import type { VariantGeo } from "./treegen";
import type { VariantDef } from "./variants";

export interface TileRect { x: number; y: number; w: number; h: number; views: number; worldW: number; worldH: number; y0: number }

export class ImpostorAtlas {
  target: THREE.WebGLRenderTarget;
  rects: TileRect[] = [];
  width: number;
  height: number;
  private bakeMat: THREE.MeshLambertMaterial;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  private mesh: THREE.Mesh;
  private instBuf: THREE.InstancedInterleavedBuffer;
  private geoms: THREE.InstancedBufferGeometry[] = [];
  private blitScene = new THREE.Scene();
  private blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private blitMat: THREE.ShaderMaterial;
  private ss: number;

  constructor(private renderer: THREE.WebGLRenderer, private U: VegUniforms, private defs: VariantDef[], geos: VariantGeo[],
    baseGeoms: THREE.BufferGeometry[], scale: number, ss: number) {
    this.ss = ss;
    const maxTex = renderer.capabilities.maxTextureSize;
    this.width = Math.min(maxTex, scale >= 0.75 ? 2048 : 1024);
    // shelf-pack one strip (views × tile) per variant
    const strips = defs.map((d, i) => {
      const g = geos[i];
      const worldW = g.extentR * 2 * 1.03;
      const y0 = -0.35;
      const worldH = g.extentTop * 1.03 - y0;
      const h = Math.max(24, Math.round(d.tilePx * scale));
      let w = Math.max(16, Math.round((h * worldW) / worldH));
      w = Math.min(w, Math.floor(this.width / d.views));
      return { i, w, h, views: d.views, worldW, worldH, y0 };
    });
    const order = strips.slice().sort((a, b) => b.h - a.h);
    let x = 0, y = 0, shelfH = 0;
    this.rects = new Array(defs.length);
    for (const s of order) {
      const sw = s.w * s.views;
      if (x + sw > this.width) { x = 0; y += shelfH; shelfH = 0; }
      this.rects[s.i] = { x, y, w: s.w, h: s.h, views: s.views, worldW: s.worldW, worldH: s.worldH, y0: s.y0 };
      x += sw;
      shelfH = Math.max(shelfH, s.h);
    }
    this.height = Math.min(maxTex, Math.ceil((y + shelfH) / 4) * 4);
    this.target = new THREE.WebGLRenderTarget(this.width, this.height, {
      format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      generateMipmaps: true, depthBuffer: false, colorSpace: THREE.NoColorSpace,
    });
    this.target.texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    for (let i = 0; i < defs.length; i++) {
      const r = this.rects[i];
      U.uTileRect.value.set([r.x / this.width, r.y / this.height, r.w / this.width, r.h / this.height], i * 4);
      U.uTileWorld.value.set([r.worldW, r.worldH, r.views, r.y0], i * 4);
    }
    U.uImpInset.value = 0.75 / this.width;
    U.uImpAtlas.value = this.target.texture;

    // one-instance geometries sharing the variant vertex buffers
    this.instBuf = new THREE.InstancedInterleavedBuffer(new Float32Array(20), 20, 1);
    this.instBuf.setUsage(THREE.DynamicDrawUsage);
    for (const base of baseGeoms) {
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      for (const name of ["position", "normal", "uv", "aAnchor", "aParams"]) g.setAttribute(name, base.getAttribute(name));
      ["iA", "iB", "iC", "iD", "iE"].forEach((n, k) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.instBuf, 4, k * 4)));
      g.instanceCount = 1;
      this.geoms.push(g);
    }
    this.bakeMat = makeTreeMaterial(U, 0, true);
    this.mesh = new THREE.Mesh(this.geoms[0], this.bakeMat);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);

    this.blitMat = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uTaps: { value: ss } },
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      vertexShader: "varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uTaps; varying vec2 vUv;
        void main() {
          vec4 acc = vec4(0.0);
          float n = 0.0;
          float h = (uTaps - 1.0) * 0.5;
          for (float j = 0.0; j < 4.0; j += 1.0) for (float i = 0.0; i < 4.0; i += 1.0) {
            if (i < uTaps && j < uTaps) { acc += texture2D(tSrc, vUv + vec2(i - h, j - h) * uTexel); n += 1.0; }
          }
          gl_FragColor = acc / n;
        }`,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const blit = new THREE.Mesh(tri, this.blitMat);
    blit.frustumCulled = false;
    this.blitScene.add(blit);
  }

  /** Re-render every tile. `density(i)` is the leaf density variant i is baked at; `barkType(i)` its typical bark. */
  bake(density: (i: number) => number): void {
    const r = this.renderer, U = this.U;
    const prevRT = r.getRenderTarget();
    const prevAuto = r.autoClear;
    const prevColor = new THREE.Color();
    r.getClearColor(prevColor);
    const prevAlpha = r.getClearAlpha();
    const prevSnow = U.uSnow.value;
    const prevShadowAuto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    U.uSnow.value = 0;
    r.setClearColor(0x000000, 0);

    const T = this.target;
    T.texture.generateMipmaps = true;
    T.scissorTest = false;
    T.viewport.set(0, 0, this.width, this.height);
    r.setRenderTarget(T);
    r.autoClear = true;
    r.clear(true, false, false);
    T.texture.generateMipmaps = false;

    const ss = this.ss;
    const d = this.instBuf.array as Float32Array;
    let small: THREE.WebGLRenderTarget | null = null;
    const n = this.defs.length;
    for (let i = 0; i < n; i++) {
      const rect = this.rects[i];
      const sw = rect.w * ss, sh = rect.h * ss;
      if (!small || small.width !== sw || small.height !== sh) {
        small?.dispose();
        small = new THREE.WebGLRenderTarget(sw, sh, {
          format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
          generateMipmaps: false, depthBuffer: true, colorSpace: THREE.NoColorSpace,
        });
      }
      d.fill(0);
      d[3] = 1; d[5] = 1; d[6] = 0.37; d[7] = 100; // iA.w scale, iB.y xz scale, seed, lodSize
      d[8] = d[9] = d[10] = 1; d[11] = density(i);
      d[12] = d[13] = d[14] = 1; d[15] = 0;
      d[16] = d[17] = d[18] = 1; d[19] = 0;
      this.instBuf.needsUpdate = true;
      this.mesh.geometry = this.geoms[i];
      const hw = rect.worldW * 0.5;
      this.cam.left = -hw; this.cam.right = hw; this.cam.bottom = rect.y0; this.cam.top = rect.y0 + rect.worldH;
      this.cam.near = 1; this.cam.far = 400;
      this.cam.updateProjectionMatrix();
      for (let v = 0; v < rect.views; v++) {
        const a = (v / rect.views) * Math.PI * 2;
        this.cam.position.set(Math.cos(a) * 200, 0, Math.sin(a) * 200);
        this.cam.up.set(0, 1, 0);
        this.cam.lookAt(0, 0, 0);
        this.cam.updateMatrixWorld(true);
        r.setRenderTarget(small);
        r.autoClear = true;
        r.render(this.scene, this.cam);
        // box-filter into the atlas tile
        this.blitMat.uniforms.tSrc.value = small.texture;
        (this.blitMat.uniforms.uTexel.value as THREE.Vector2).set(1 / sw, 1 / sh);
        T.viewport.set(rect.x + v * rect.w, rect.y, rect.w, rect.h);
        T.scissor.set(rect.x + v * rect.w, rect.y, rect.w, rect.h);
        T.scissorTest = true;
        if (i === n - 1 && v === rect.views - 1) T.texture.generateMipmaps = true; // build the mip chain once, at the end
        r.setRenderTarget(T);
        r.autoClear = false;
        r.render(this.blitScene, this.blitCam);
      }
    }
    small?.dispose();
    T.scissorTest = false;
    T.viewport.set(0, 0, this.width, this.height);
    U.uSnow.value = prevSnow;
    r.shadowMap.autoUpdate = prevShadowAuto;
    r.setRenderTarget(prevRT);
    r.autoClear = prevAuto;
    r.setClearColor(prevColor, prevAlpha);
  }

  dispose(): void {
    this.target.dispose();
    this.bakeMat.dispose();
    this.blitMat.dispose();
    for (const g of this.geoms) {
      // shared vertex buffers belong to the live geometries; only drop this wrapper
      g.index = null;
      for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
      g.dispose();
    }
  }
}

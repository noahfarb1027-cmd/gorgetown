import * as THREE from "three";
import { takeEarly } from "./prefetch";

/**
 * Load an image texture decoded off the main thread (createImageBitmap). A TextureLoader image is decoded
 * synchronously on its first GPU upload: ~0.2 s for the 4 MB aerial, a main-thread freeze. Falls back to TextureLoader.
 */
export async function loadTextureOffThread(url: string, webpTwin = false): Promise<THREE.Texture> {
  if (typeof createImageBitmap !== "function") return new THREE.TextureLoader().loadAsync(url);
  // webpTwin: try the lossless .webp written next to the .png (pack_campus.py) first
  let r = webpTwin && url.endsWith(".png") ? await takeEarly(url.slice(0, -4) + ".webp").catch(() => null) : null;
  if (!r?.ok || !(r.headers.get("content-type") ?? "").startsWith("image/")) r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const bmp = await createImageBitmap(await r.blob(), { imageOrientation: "flipY", premultiplyAlpha: "none" });
  const t = new THREE.Texture(bmp as unknown as HTMLImageElement);
  t.flipY = false; // already flipped by the decoder (WebGL ignores UNPACK_FLIP_Y for ImageBitmaps)
  t.needsUpdate = true;
  return t;
}

/** The next frame, then until the GPU has finished what is queued (fence polled between turns; at most 300 ms). */
async function nextFrameAndGpu(gl: WebGL2RenderingContext): Promise<void> {
  await new Promise<void>((r) => { let done = false; const go = () => { if (!done) { done = true; setTimeout(r, 0); } }; requestAnimationFrame(go); setTimeout(go, 100); });
  const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  if (!f) return;
  const t = performance.now();
  while (performance.now() - t < 300) {
    const r = gl.clientWaitSync(f, 0, 0);
    if (r === gl.ALREADY_SIGNALED || r === gl.CONDITION_SATISFIED || r === gl.WAIT_FAILED) break;
    await new Promise<void>((res) => setTimeout(res, 4));
  }
  gl.deleteSync(f);
}

/**
 * Upload an ImageBitmap texture (loadTextureOffThread; colorSpace / filters already set) to the GPU in bands of `rows`
 * rows, one band per frame with the GPU drained in between, instead of one whole-image upload at first draw (the 4096²
 * backdrop aerial: one ~140 ms main-thread task). Storage for the whole mip chain is allocated first (nothing uploaded),
 * each band is cropped from the decoded bitmap (createImageBitmap, off the main thread) and written with
 * texSubImage2D, and the mipmaps are generated on the GPU last: the same texels as a whole upload. The texture is
 * complete when this resolves and must not be drawn before. Without WebGL2 fences it is left to upload whole at first use.
 */
export async function uploadBitmapSliced(renderer: THREE.WebGLRenderer, tex: THREE.Texture, rows = 256): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext, bmp = tex.image as ImageBitmap;
  if (typeof gl.fenceSync !== "function" || typeof ImageBitmap === "undefined" || !(bmp instanceof ImageBitmap)) return;
  const W = bmp.width, H = bmp.height, mipmapped = tex.generateMipmaps && tex.minFilter !== THREE.LinearFilter && tex.minFilter !== THREE.NearestFilter;
  const levels: { data: null; width: number; height: number }[] = [];
  for (let w = W, h = H; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) { levels.push({ data: null, width: w, height: h }); if (!mipmapped || (w === 1 && h === 1)) break; }
  // three: placeholder mipmaps → texStorage2D(levels) with no upload while the source is not dataReady
  tex.mipmaps = levels as unknown as THREE.Texture["mipmaps"]; tex.generateMipmaps = false;
  tex.source.dataReady = false;
  renderer.initTexture(tex);
  tex.source.dataReady = true;
  const wt = (renderer.properties.get(tex) as { __webglTexture?: WebGLTexture }).__webglTexture;
  if (!wt) { tex.mipmaps = []; tex.generateMipmaps = mipmapped; tex.needsUpdate = true; return; } // whole, at first use
  const st = renderer.state;
  rows = Math.max(1, Math.min(H, rows));
  for (let y = 0; y < H; y += rows) {
    const h = Math.min(rows, H - y), band = await createImageBitmap(bmp, 0, y, W, h);
    await nextFrameAndGpu(gl);
    st.bindTexture(gl.TEXTURE_2D, wt, gl.TEXTURE0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, gl.RGBA, gl.UNSIGNED_BYTE, band); // (ImageBitmaps ignore the UNPACK_* flips)
    band.close();
  }
  if (mipmapped) { await nextFrameAndGpu(gl); st.bindTexture(gl.TEXTURE_2D, wt, gl.TEXTURE0); gl.generateMipmap(gl.TEXTURE_2D); }
  await nextFrameAndGpu(gl);
}

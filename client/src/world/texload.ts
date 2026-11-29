import * as THREE from "three";

/**
 * Load an image texture decoded off the main thread (createImageBitmap). A TextureLoader image is decoded
 * synchronously on its first GPU upload: ~0.2 s for the 4 MB aerial, a main-thread freeze. Falls back to TextureLoader.
 */
export async function loadTextureOffThread(url: string, webpTwin = false): Promise<THREE.Texture> {
  if (typeof createImageBitmap !== "function") return new THREE.TextureLoader().loadAsync(url);
  // webpTwin: try the lossless .webp written next to the .png (pack_campus.py) first
  let r = webpTwin && url.endsWith(".png") ? await fetch(url.slice(0, -4) + ".webp").catch(() => null) : null;
  if (!r?.ok || !(r.headers.get("content-type") ?? "").startsWith("image/")) r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const bmp = await createImageBitmap(await r.blob(), { imageOrientation: "flipY", premultiplyAlpha: "none" });
  const t = new THREE.Texture(bmp as unknown as HTMLImageElement);
  t.flipY = false; // already flipped by the decoder (WebGL ignores UNPACK_FLIP_Y for ImageBitmaps)
  t.needsUpdate = true;
  return t;
}

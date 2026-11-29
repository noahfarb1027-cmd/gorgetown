/** Vegetation textures computed off the main thread (OffscreenCanvas): the leaf atlas and the bark texels. See
 * textures.ts makeVegTexturesAsync. */
import { atlasSteps, barkData } from "./textures";

self.onmessage = (e: MessageEvent<{ id: number; S: number; spring: boolean; bark?: boolean }>) => {
  const { id, S, spring } = e.data;
  let data: Uint8Array | null = null, bark: Uint8Array | null = null;
  try {
    const it = atlasSteps(S, spring);
    for (;;) { const r = it.next(); if (r.done) { data = r.value; break; } }
    if (e.data.bark !== false) bark = barkData();
  } catch (err) { console.warn("veg atlas", err); data = null; }
  const xfer: ArrayBuffer[] = [...(data ? [data.buffer as ArrayBuffer] : []), ...(bark ? [bark.buffer as ArrayBuffer] : [])];
  (self as unknown as Worker).postMessage({ id, data, bark }, xfer);
};

/** Vegetation leaf atlas painted off the main thread (OffscreenCanvas): see textures.ts makeVegTexturesAsync. */
import { atlasSteps } from "./textures";

self.onmessage = (e: MessageEvent<{ id: number; S: number; spring: boolean }>) => {
  const { id, S, spring } = e.data;
  let data: Uint8Array | null = null;
  try { const it = atlasSteps(S, spring); for (;;) { const r = it.next(); if (r.done) { data = r.value; break; } } } catch (err) { console.warn("veg atlas", err); }
  (self as unknown as Worker).postMessage({ id, data }, data ? [data.buffer] : []);
};

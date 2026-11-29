/**
 * Load a pre-compressed campus buffer (*.enc.bin): fetched, gunzipped and decoded in a worker (bindecode.worker.ts),
 * so neither the download's unpacking nor the decode loops run on the main thread. The download itself is made here
 * (takeEarly: it may already be in flight from index.html's preload or prefetch.ts) and its bytes are transferred to
 * the worker, so a preloaded file is never fetched a second time from the worker. Resolves null when the file is
 * missing or cannot be decoded here (no Worker / DecompressionStream): callers then take their raw fallback path.
 */
import type { Decoded } from "./campusenc";
import { takeEarly } from "./prefetch";

const early = new Map<string, Promise<Decoded | null>>();
/** Start loading now (World.load: the shells while the terrain and ground load); loadEncoded(url) later takes it over. */
export function prefetchEncoded(url: string): void { if (!early.has(url)) early.set(url, start(url)); }

export function loadEncoded(url: string): Promise<Decoded | null> {
  const p = early.get(url);
  if (p) { early.delete(url); return p; }
  return start(url);
}

function start(url: string): Promise<Decoded | null> {
  if (typeof Worker === "undefined" || typeof DecompressionStream === "undefined") return Promise.resolve(null);
  if (typeof location !== "undefined" && new URLSearchParams(location.search).get("enc") === "0") return Promise.resolve(null); // QA: raw path
  return new Promise((resolve) => {
    let w: Worker;
    try { w = new Worker(new URL("./bindecode.worker.ts", import.meta.url), { type: "module" }); } catch { resolve(null); return; }
    const done = (d: Decoded | null) => { w.terminate(); resolve(d); };
    w.onmessage = (e: MessageEvent<{ ok: boolean; d?: Decoded; error?: string }>) => {
      if (!e.data.ok) console.info("encoded campus data unavailable, using the raw files:", e.data.error);
      done(e.data.ok ? e.data.d! : null);
    };
    w.onerror = (e) => { console.warn("bindecode worker", e.message); done(null); };
    takeEarly(url).then(async (r) => {
      if (!r.ok || (r.headers.get("content-type") ?? "").includes("html")) throw new Error(`${url}: ${r.status}`);
      const buf = await r.arrayBuffer();
      w.postMessage({ url, buf }, [buf]);
    }).catch((e) => { console.info("encoded campus data unavailable, using the raw files:", String(e)); done(null); });
  });
}

const treesByBase = new Map<string, Promise<Float32Array | null>>();
/**
 * The tree inventory (trees.bin records, TREE_STRIDE floats each), loaded once and shared by everything that needs it
 * (vegetation, wildlife/crowds, the slope games): trees.enc.bin decoded in a worker, else the raw trees.bin. Read-only.
 */
export function loadTrees(base = "/campus"): Promise<Float32Array | null> {
  let p = treesByBase.get(base);
  if (!p) {
    p = loadEncoded(`${base}/trees.enc.bin`).then(async (enc) => {
      if (enc && "bytes" in enc) return new Float32Array(enc.bytes);
      const r = await fetch(`${base}/trees.bin`);
      return r.ok && !(r.headers.get("content-type") ?? "").includes("html") ? new Float32Array(await r.arrayBuffer()) : null;
    }).catch(() => null);
    treesByBase.set(base, p);
  }
  return p;
}

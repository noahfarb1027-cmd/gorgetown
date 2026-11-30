/**
 * The critical campus downloads, all started at once (startCampusLoad) instead of terrain → ground → buildings one
 * after another, as early as possible: main.ts imports earlyload.ts first, so they start when the game bundle begins
 * to run, before three.js and the rest of it are even evaluated; World.load then awaits each file where it needs it.
 * Each file is downloaded once: a Response is handed to its one consumer (takeEarly; bindecode.ts transfers .enc.bin
 * bytes to its worker), parsed JSON is shared by everyone who asks for it (campusJSON; treat it as read-only).
 * (Not <link rel=preload> in index.html: measured at 20 Mbit, the ten preloads share the link with the game bundle and
 * held its start back 0.64 s → 1.85 s — a later landing card — for no earlier world.)
 */
import { prefetchEncoded } from "./bindecode";

const early = new Map<string, Promise<Response | null>>();

/** Start downloading `url` now; the first takeEarly(url) gets the response. */
export function prefetch(url: string): void {
  if (!early.has(url)) early.set(url, fetch(url).catch(() => null));
}

/** The prefetched response for `url` (once), else a fresh fetch. */
export function takeEarly(url: string): Promise<Response> {
  const p = early.get(url);
  if (!p) return fetch(url);
  early.delete(url);
  return p.then((r) => r ?? fetch(url));
}

const jsons = new Map<string, Promise<unknown>>();
/** Parsed JSON for `url`, downloaded once and shared (null when missing / not JSON). Read-only for callers. */
export function campusJSON<T>(url: string): Promise<T | null> {
  let p = jsons.get(url);
  if (!p) {
    p = takeEarly(url).then((r) => (r.ok && (r.headers.get("content-type") ?? "").includes("json") ? r.json() : null)).catch(() => null);
    jsons.set(url, p);
  }
  return p as Promise<T | null>;
}

const started = new Set<string>();
/** Start every download World.load awaits before the first frame (idempotent; keep in step with scripts/qa/budget.mjs). */
export function startCampusLoad(base = "/campus"): void {
  if (started.has(base)) return;
  started.add(base);
  for (const f of ["terrain.enc.bin", "buildings2.enc.bin", "shells.enc.bin"]) prefetchEncoded(`${base}/${f}`); // (not with ?enc=0)
  for (const f of ["terrain.json", "ground/manifest.json", "ground/preview_full.webp", "ground/paths_h.bin"]) prefetch(`${base}/${f}`);
  for (const f of ["ground/roads.json", "ground/paths_h.json", "water.json"]) void campusJSON(`${base}/${f}`); // paths.ts grades the terrain
  for (const f of ["styles.json", "places.json", "props.json", "collectibles.json"]) void campusJSON(`${base}/${f}`);
}

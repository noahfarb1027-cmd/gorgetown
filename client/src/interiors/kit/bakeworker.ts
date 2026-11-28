/**
 * Main-thread side of the interior bake worker: Builder.bakeAsync sends a room's buckets (positions, normals, flags,
 * vertex tints) and lights, the worker runs the same bakeCore as the in-place bake and sends the colours back. The
 * door fade then covers the bake instead of one long main-thread task. null = no worker (caller bakes in place).
 */
import type { BakeIrr, BakeVol } from "./bakecore";
import type { BakeLight, BakeOpts } from "./builder";

interface Out { out: { cd: Float64Array; cn: Float64Array }[]; res: { vol: BakeVol; irr: BakeIrr } | null }
let w: Worker | null | undefined;
let seq = 0;
const pending = new Map<number, (r: Out | null) => void>();

function worker(): Worker | null {
  if (w !== undefined) return w;
  try {
    if (typeof Worker === "undefined" || (typeof location !== "undefined" && new URLSearchParams(location.search).get("bakeworker") === "0")) return (w = null);
    w = new Worker(new URL("./bake.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<Out & { id: number; error?: string }>) => {
      const f = pending.get(e.data.id); pending.delete(e.data.id);
      if (e.data.error) console.warn("bake worker", e.data.error);
      f?.(e.data.error ? null : e.data);
    };
    w.onerror = (e) => { console.warn("bake worker", e.message); w = null; for (const f of pending.values()) f(null); pending.clear(); };
  } catch (e) { console.warn("bake worker unavailable", e); w = null; }
  return w;
}

/** Bake in the worker; null when there is none (or it failed): bake in place instead. */
export function runBake(buckets: { pos: number[]; nor: number[]; idx: number[]; fl: number[]; cd: number[]; cn: number[] }[], lights: BakeLight[], o: BakeOpts): Promise<Out | null> {
  const ww = worker();
  if (!ww) return Promise.resolve(null);
  const job = buckets.map((b) => ({ pos: Float64Array.from(b.pos), nor: Float64Array.from(b.nor), idx: Uint32Array.from(b.idx), fl: Uint8Array.from(b.fl), cd: Float64Array.from(b.cd), cn: Float64Array.from(b.cn) }));
  const tr: Transferable[] = [];
  for (const q of job) tr.push(q.pos.buffer, q.nor.buffer, q.idx.buffer, q.fl.buffer, q.cd.buffer, q.cn.buffer);
  const id = ++seq;
  return new Promise((res) => { pending.set(id, res); ww.postMessage({ id, buckets: job, lights, o: { ...o } }, tr); });
}

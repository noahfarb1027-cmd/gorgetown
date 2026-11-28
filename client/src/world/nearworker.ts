/**
 * Main-thread side of the near-build worker (arch/near.worker.ts): one job per building, results kept until the
 * streamer (buildings.ts update) takes them. If the worker can't start or errors, `broken` is set and the streamer
 * builds on the main thread as before.
 */
import type { Terrain } from "./terrain";
import type { BuildingRecord, BuildingStyle, RoofMesh } from "./types";
import type { NearData } from "./arch/core";
import type { PackedSolid } from "./solid";
import type { TexData } from "./arch/textures";

export interface NearResult { data: NearData; spheres: number[]; solid: PackedSolid | null; /** worker ms: generator, solid map */ ms?: number[] }

export class NearWorker {
  broken = false;
  private seq = 0;
  private byId = new Map<number, object>();
  private byKey = new Map<object, number>();
  private ready = new Map<object, NearResult>();
  private failed = new WeakSet<object>();
  private outstanding = 0;

  private constructor(private w: Worker) {
    w.onmessage = (e: MessageEvent<{ type: "done" | "fail" | "tex"; id: number; key?: string; data?: NearData | TexData; spheres?: number[]; solid?: PackedSolid | null; error?: string }>) => {
      const m = e.data;
      if (m.type === "tex") { const d = m.data as TexData; this.texDone.push(d); const f = this.texWait.get(d.key); if (f) { this.texWait.delete(d.key); f(d); } return; }
      const key = this.byId.get(m.id);
      this.outstanding--;
      this.byId.delete(m.id);
      if (!key) return; // cancelled
      this.byKey.delete(key);
      if (m.type === "done") this.ready.set(key, { data: m.data as NearData, spheres: m.spheres!, solid: m.solid ?? null, ms: (m as { ms?: number[] }).ms });
      else this.failed.add(key);
      // a failure: leave it to the main-thread build (same code; it reports the error and drops the style)
    };
    w.onerror = (e) => { console.warn("near worker", e.message); this.broken = true; };
  }

  static start(terrain: Terrain, low: boolean): NearWorker | null {
    try {
      if (typeof Worker === "undefined") return null;
      if (typeof location !== "undefined" && new URLSearchParams(location.search).get("nearworker") === "0") return null; // debug: build on the main thread
      const w = new Worker(new URL("./arch/near.worker.ts", import.meta.url), { type: "module" });
      w.postMessage({ type: "init", meta: terrain.meta, data: terrain.data.slice(), low });
      return new NearWorker(w);
    } catch (e) { console.warn("near worker unavailable", e); return null; }
  }

  /** Jobs the worker has not answered yet (cancelled ones included: it is still busy with them). */
  private texAsked = new Set<string>();
  private texDone: TexData[] = [];
  /** Generate a material texture pair in the worker (once per key). */
  requestTex(key: string, N: number) { if (this.texAsked.has(key)) return; this.texAsked.add(key); this.w.postMessage({ type: "tex", key, N }); }
  private texWait = new Map<string, (d: TexData) => void>();
  /** Generate these texture pairs in the worker now (loading: the arch system's up-front set); resolves with them all. */
  texAll(keys: string[], N: number): Promise<TexData[]> {
    return Promise.all(keys.map((k) => new Promise<TexData>((res) => { this.texWait.set(k, res); this.texAsked.add(k); this.w.postMessage({ type: "tex", key: k, N }); })));
  }
  /** Texture pairs finished since the last call. */
  drainTex(): TexData[] { const t = this.texDone; this.texDone = []; return t; }
  /** The finished result for key without taking it. */
  peek(key: object) { return this.ready.get(key); }

  get inFlight() { return this.outstanding; }
  /** Queued, running or finished for key. */
  has(key: object) { return this.byKey.has(key) || this.ready.has(key) || this.failed.has(key); }
  request(key: object, rec: BuildingRecord, roof: RoofMesh | null, style: BuildingStyle, entrances: { x: number; z: number; main?: boolean; w?: number }[] | undefined, solid?: { base: number; top: number }) {
    const id = ++this.seq;
    this.outstanding++;
    this.byId.set(id, key); this.byKey.set(key, id);
    // roof arrays are views into the shared shell buffers: copy just this building's slice
    const r = roof ? { positions: roof.positions.slice(), indices: roof.indices.slice() } : null;
    this.w.postMessage({ type: "build", id, rec, roof: r, style, entrances, solid });
  }
  /** The finished result for key (removed), or undefined while it is still being built. */
  take(key: object): NearResult | undefined {
    const r = this.ready.get(key);
    if (r) this.ready.delete(key);
    return r;
  }
  /** Forget key's job and result. */
  cancel(key: object) {
    const id = this.byKey.get(key);
    if (id !== undefined) { this.byId.delete(id); this.byKey.delete(key); }
    this.ready.delete(key);
  }
}

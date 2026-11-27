/**
 * Dev-only frame stats: draw calls and triangles split into the shadow-map pass and everything else (main pass +
 * post-processing quads). Works with the composer (high quality), which calls renderer.render several times a frame.
 *   const ps = installPerfStats(renderer); … ps.frame() once per frame after rendering; ps.last / ps.sample(n)
 */
import type * as THREE from "three";

export interface FrameStats { calls: number; tris: number; shadowCalls: number; shadowTris: number; mainCalls: number; mainTris: number }

export function installPerfStats(renderer: THREE.WebGLRenderer) {
  const info = renderer.info;
  info.autoReset = false;
  let sc = 0, st = 0;
  const sm = renderer.shadowMap as unknown as { render: (...a: unknown[]) => void };
  const orig = sm.render.bind(sm);
  sm.render = (...a: unknown[]) => {
    const c0 = info.render.calls, t0 = info.render.triangles;
    orig(...a);
    sc += info.render.calls - c0; st += info.render.triangles - t0;
  };
  // per-category call counts (enabled on demand): which part of the scene each draw belongs to
  let inShadow = false, cats = null as Record<string, number> | null, tris: Record<string, number> = {};
  const sm2 = sm.render;
  sm.render = (...a: unknown[]) => { inShadow = true; try { sm2(...a); } finally { inShadow = false; } };
  const rbd = renderer.renderBufferDirect.bind(renderer);
  const catOf = (o: THREE.Object3D): string => {
    let q: THREE.Object3D | null = o, tag = "";
    while (q) {
      if (!tag && q.name.startsWith("arch:")) tag = "near";
      if (q.userData.perfTag) return q.userData.perfTag + (tag ? ":" + tag : "");
      if (q.parent && (q.parent as THREE.Scene).isScene) return (q.name || q.type) + (tag ? ":" + tag : "");
      q = q.parent;
    }
    return o.type;
  };
  renderer.renderBufferDirect = ((camera, scene, geometry, material, object, group) => {
    if (cats) {
      const k = (inShadow ? "S " : "M ") + catOf(object); cats[k] = (cats[k] ?? 0) + 1;
      const g = geometry as THREE.BufferGeometry, n = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
      const cnt = Math.min(n, g.drawRange.count) * ((object as THREE.InstancedMesh).isInstancedMesh ? (object as THREE.InstancedMesh).count : 1);
      if ((object as THREE.Mesh).isMesh) tris[k] = (tris[k] ?? 0) + Math.round(cnt / 3);
    }
    return rbd(camera, scene, geometry, material, object, group);
  }) as typeof renderer.renderBufferDirect;
  const acc: FrameStats[] = [];
  type Brk = ((c: Record<string, number>) => void) | null;
  let brk = null as Brk, brkDone = null as Brk;
  let want = 0, done: ((s: FrameStats) => void) | null = null;
  const api = {
    last: { calls: 0, tris: 0, shadowCalls: 0, shadowTris: 0, mainCalls: 0, mainTris: 0 } as FrameStats,
    /** Call once per frame after the frame is rendered. */
    frame() {
      const r = info.render;
      const s: FrameStats = { calls: r.calls, tris: r.triangles, shadowCalls: sc, shadowTris: st, mainCalls: r.calls - sc, mainTris: r.triangles - st };
      api.last = s;
      info.reset(); sc = st = 0;
      if (cats && brkDone) { const out: Record<string, number> = {}; for (const k in cats) out[k] = cats[k]; for (const k in tris) out["T" + k] = Math.round(tris[k] / 1000); brkDone(out); cats = null; brkDone = null; }
      if (brk) { cats = {}; tris = {}; brkDone = brk; brk = null; }
      if (want > 0) {
        acc.push(s);
        if (acc.length >= want) {
          const avg = (k: keyof FrameStats) => Math.round(acc.reduce((m, q) => m + q[k], 0) / acc.length);
          const max = (k: keyof FrameStats) => Math.max(...acc.map((q) => q[k]));
          const out = { calls: avg("calls"), tris: avg("tris"), shadowCalls: avg("shadowCalls"), shadowTris: avg("shadowTris"), mainCalls: avg("mainCalls"), mainTris: avg("mainTris"), maxCalls: max("calls"), maxTris: max("tris") } as FrameStats;
          want = 0; acc.length = 0; done?.(out); done = null;
        }
      }
    },
    /** Per-category draw calls over the next frame ("M …" main pass, "S …" shadow pass). */
    breakdown(): Promise<Record<string, number>> {
      return new Promise((res) => { brk = res; });
    },
    /** Average over the next n frames. */
    sample(n = 10): Promise<FrameStats> { return new Promise((res) => { want = n; acc.length = 0; done = res; }); },
  };
  (window as unknown as { __perf: typeof api }).__perf = api;
  return api;
}

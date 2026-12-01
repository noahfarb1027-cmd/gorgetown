/**
 * Warm the GPU in small pieces, before things are first seen. The first frame that draws a mesh compiles its programs
 * (colour + shadow depth), creates the driver's pipelines and uploads its vertex buffers; on software GL that is one
 * multi-second stall of the GPU process, which the page's next compositor commit waits on (a multi-second
 * main-thread task).
 * Here the programs are compiled first (in parallel where KHR_parallel_shader_compile exists), then each batch of
 * meshes (grouped by material, a few at a time) is drawn alone into a 1×1 scissor with frustum culling off and only a
 * few vertices / one instance each (the buffers are still uploaded whole, the pipelines still created, but the
 * GPU does not shade the whole campus), and a fence is polled between event-loop turns until the GPU has done that
 * batch, so the GPU work is spread out and the main thread never blocks on it (a plain finish only without WebGL2).
 *
 * Every batch is drawn synchronously with all renderer state saved and restored around it, so a warm may run while
 * the live view is rendering. `slot` (main.ts: right after a frame is drawn, before it is presented) is where draws
 * must go when they target the visible canvas; `root` warms only that subtree of `scene` (with the scene's lights).
 */
import * as THREE from "three";

/** The render target frames are really drawn into (post.ts: the composer's buffer), so warmed programs match. */
export const WARM: { target: THREE.WebGLRenderTarget | null } = { target: null };

export interface WarmOpts {
  /** Warm only this subtree (it may be hidden; it is shown for its own draws only). Default: everything visible in scene. */
  root?: THREE.Object3D;
  /** Resolves at a moment it is safe to draw into the visible canvas (after a frame's render, before present). */
  slot?: () => Promise<void>;
  /** Main-thread budget per slot / per GPU round trip (ms). */
  budget?: number;
  /** Return true to stop early (e.g. the room being warmed was dropped). */
  cancelled?: () => boolean;
}

const renderable = (o: THREE.Object3D) => !!((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine);

export async function warmGpu(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, onStep?: (frac: number) => void, opts: WarmOpts = {}): Promise<boolean> {
  const { root, slot, budget = 10, cancelled } = opts;
  const objs: THREE.Object3D[] = [], others: THREE.Object3D[] = [];
  if (root) {
    root.traverse((o) => { if (renderable(o)) objs.push(o); });
    const mine = new Set(objs);
    scene.traverseVisible((o) => { if (renderable(o) && !mine.has(o)) others.push(o); });
  } else scene.traverseVisible((o) => { if (renderable(o)) objs.push(o); });
  if (!objs.length) return true;
  // programs first, all at once (parallel compile where the extension exists; the draws below then only create pipelines)
  try { await renderer.compileAsync(root ?? scene, camera, scene); } catch { /* compiled on the warm draw instead */ }
  // batches: same material together (one program), at most 6 objects per batch
  const byMat = new Map<string, THREE.Object3D[]>();
  for (const o of objs) {
    const m = (o as THREE.Mesh).material, k = Array.isArray(m) ? m.map((q) => q.uuid).join() : m?.uuid ?? "";
    let a = byMat.get(k); if (!a) byMat.set(k, (a = [])); a.push(o);
  }
  const batches: THREE.Object3D[][] = [];
  for (const a of byMat.values()) for (let i = 0; i < a.length; i += 6) batches.push(a.slice(i, i + 6));
  const all = root ? [...objs, ...others] : objs;
  const gl = renderer.getContext();
  // wait for the GPU without blocking: a fence polled between event-loop turns (WebGL2), else a plain finish
  const gl2 = (gl as WebGL2RenderingContext).fenceSync ? (gl as WebGL2RenderingContext) : null;
  const drain = async () => {
    if (!gl2) { gl.finish(); return; }
    const f = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0); gl2.flush();
    if (!f) return;
    const t = performance.now();
    while (performance.now() - t < 8000) {
      const r = gl2.clientWaitSync(f, 0, 0);
      if (r === gl2.ALREADY_SIGNALED || r === gl2.CONDITION_SATISFIED || r === gl2.WAIT_FAILED) break;
      await new Promise<void>((res) => setTimeout(res, 4));
    }
    gl2.deleteSync(f);
  };
  const sc = new THREE.Vector4(), vp = new THREE.Vector4();
  /** Draw one batch alone (a few vertices each) into a 1×1 scissor; every bit of state is put back before returning. */
  const draw = (batch: THREE.Object3D[]) => {
    const rt0 = renderer.getRenderTarget(), scT = renderer.getScissorTest(); renderer.getScissor(sc); renderer.getViewport(vp);
    const rt = WARM.target ?? rt0, rtS = rt ? [rt.scissor.clone(), rt.scissorTest] as const : null;
    const vis = all.map((o) => o.visible), rootVis = root?.visible ?? true;
    const saved = batch.map((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined, im = o as THREE.InstancedMesh;
      // instanced: drawn with one instance, and the renderer's depth sort computes the bounds from that one instance and
      // caches them; put the bounds back as they were, or frustum culling later drops the whole mesh (shelver's books)
      return { o, cull: o.frustumCulled, start: g?.drawRange.start ?? 0, count: g?.drawRange.count ?? Infinity, inst: im.isInstancedMesh ? im.count : -1, bs: im.isInstancedMesh ? im.boundingSphere : null, bb: im.isInstancedMesh ? im.boundingBox : null };
    });
    try {
      for (const o of all) o.visible = false;
      if (root) root.visible = true;
      for (const s of saved) {
        const o = s.o, g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
        o.visible = true; o.frustumCulled = false;
        // a few vertices: enough to create the pipeline and upload the buffers (multi-material meshes draw whole,
        // so every group's program is used)
        if (g && !Array.isArray((o as THREE.Mesh).material) && !(o as THREE.BatchedMesh).isBatchedMesh) g.setDrawRange(s.start, Math.min(s.count, 6));
        if (s.inst >= 0) (o as THREE.InstancedMesh).count = 1;
      }
      if (rt && rtS) { rt.scissor.set(0, 0, 1, 1); rt.scissorTest = true; }
      renderer.setRenderTarget(rt);
      renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1);
      renderer.render(scene, camera);
    } finally {
      for (const s of saved) {
        const g = (s.o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
        s.o.frustumCulled = s.cull; if (g) g.setDrawRange(s.start, s.count);
        if (s.inst >= 0) { const im = s.o as THREE.InstancedMesh; im.count = s.inst; im.boundingSphere = s.bs; im.boundingBox = s.bb; }
      }
      all.forEach((o, i) => { o.visible = vis[i]; });
      if (root) root.visible = rootVis;
      if (rt && rtS) { rt.scissor.copy(rtS[0]); rt.scissorTest = rtS[1]; }
      renderer.setRenderTarget(rt0);
      renderer.setScissorTest(scT); renderer.setScissor(sc); renderer.setViewport(vp);
    }
  };
  let i = 0;
  while (i < batches.length) {
    if (cancelled?.()) return false;
    if (slot) await slot();
    if (cancelled?.()) return false;
    const t = performance.now();
    // a few batches per GPU round trip / per slot, while the main-thread budget lasts
    do draw(batches[i++]); while (i < batches.length && performance.now() - t < budget);
    await drain();
    onStep?.(i / batches.length);
  }
  return true;
}

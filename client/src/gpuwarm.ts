/**
 * Warm the GPU behind the loading card in small pieces. The first frame of the campus would otherwise compile every
 * program (colour + shadow depth) and upload every vertex buffer at once; on software GL that is one 2–3 s stall of
 * the GPU process, which the page's next compositor commit waits on (a multi-second main-thread task).
 * Here each batch of meshes (grouped by material, a few at a time) is drawn alone into a 1×1 scissor with frustum
 * culling off, then a fence is polled between event-loop turns until the GPU has done that batch, so the GPU work is spread
 * out and the main thread never blocks on it (a plain finish only without WebGL2).
 */
import * as THREE from "three";

/** The render target frames are really drawn into (post.ts: the composer's buffer), so warmed programs match. */
export const WARM: { target: THREE.WebGLRenderTarget | null } = { target: null };

export async function warmGpu(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, onStep?: (frac: number) => void) {
  const objs: THREE.Object3D[] = [];
  scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) objs.push(o); });
  if (!objs.length) return;
  // batches: same material together (one program), at most 6 objects / ~120k vertices per batch
  const byMat = new Map<string, THREE.Object3D[]>();
  for (const o of objs) {
    const m = (o as THREE.Mesh).material, k = Array.isArray(m) ? m.map((q) => q.uuid).join() : m?.uuid ?? "";
    let a = byMat.get(k); if (!a) byMat.set(k, (a = [])); a.push(o);
  }
  const batches: THREE.Object3D[][] = [];
  const verts = (o: THREE.Object3D) => ((o as THREE.Mesh).geometry?.attributes?.position?.count ?? 0) * Math.max(1, (o as THREE.InstancedMesh).count ?? 1);
  for (const a of byMat.values()) {
    let cur: THREE.Object3D[] = [], nv = 0;
    for (const o of a) { const v = verts(o); if (cur.length && (cur.length >= 6 || nv + v > 120000)) { batches.push(cur); cur = []; nv = 0; } cur.push(o); nv += v; }
    if (cur.length) batches.push(cur);
  }
  const vis = new Map<THREE.Object3D, [boolean, boolean]>();
  for (const o of objs) vis.set(o, [o.visible, o.frustumCulled]);
  const gl = renderer.getContext();
  const sc = renderer.getScissorTest(), scR = renderer.getScissor(new THREE.Vector4()), vp = renderer.getViewport(new THREE.Vector4());
  const auto = renderer.autoClear;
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
  const rt = WARM.target, rtS = rt ? [rt.scissor.clone(), rt.scissorTest] as const : null;
  if (rt) { rt.scissor.set(0, 0, 1, 1); rt.scissorTest = true; renderer.setRenderTarget(rt); }
  try {
    for (const o of objs) o.visible = false;
    let queued = 0, tq = performance.now();
    for (let i = 0; i < batches.length; i++) {
      for (const o of batches[i]) { o.visible = true; o.frustumCulled = false; }
      await renderer.compileAsync(scene, camera); // off-thread link where KHR_parallel_shader_compile exists
      renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1);
      renderer.render(scene, camera);
      for (const o of batches[i]) o.visible = false;
      // queue a few cheap batches per GPU round trip; drain after any that took real main-thread time
      if (++queued >= 4 || performance.now() - tq > 10 || i === batches.length - 1) { await drain(); queued = 0; tq = performance.now(); onStep?.((i + 1) / batches.length); }
    }
  } finally {
    for (const [o, [v, f]] of vis) { o.visible = v; o.frustumCulled = f; }
    if (rt && rtS) { rt.scissor.copy(rtS[0]); rt.scissorTest = rtS[1]; renderer.setRenderTarget(null); }
    renderer.setScissorTest(sc); renderer.setScissor(scR); renderer.setViewport(vp); renderer.autoClear = auto;
  }
}

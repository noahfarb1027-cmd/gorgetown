/**
 * Movement feel switches (docs/GAME-AUDIT.md A1/A2/A5/A6). Each is on by default; its URL flag turns it off and
 * restores the old behaviour exactly: ?nobuffer (coyote time + jump buffer), ?oldjump (heavier fall, variable jump
 * height), ?oldslope (crest floor snap, speed carried out of a mantle / slide), ?oldcam (frame-rate-independent
 * camera and follow damping). QA (scripts/qa/feel.cjs) flips them at runtime through window.__feel.
 */
const q = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();
export const FEEL = { buffer: !q.has("nobuffer"), arc: !q.has("oldjump"), slope: !q.has("oldslope"), cam: !q.has("oldcam") };
if (import.meta.env.DEV || import.meta.env.MODE === "qa") (window as unknown as { __feel: typeof FEEL }).__feel = FEEL;
/** A6: the share of the way to a target to move this frame at follow rate k (1/s): 1 - exp(-k dt) (or the old min(1, k dt)). */
export const ease = (k: number, dt: number) => (FEEL.cam ? 1 - Math.exp(-k * dt) : Math.min(1, k * dt));

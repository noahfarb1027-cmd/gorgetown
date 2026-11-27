/**
 * Mansard: the top storey of the outer walls is a steep slate roof face studded with dormers (Second Empire /
 * Victorian Gothic: Sage Hall). LiDAR walls a steep mansard as if it were vertical, so the measured wall top is the
 * mansard's top curb: planMansard() lowers the facade tops by `h` (walls, storeys, windows and the eave cornice then
 * stop at the mansard's foot) and emitMansard() draws the sloping faces, mitred at the corners, and the dormers.
 *
 * Spec (loose `features` entry):
 *   { type: "mansard", h?: 4.5, inset?: 1.2, foot?: number, dormers?: "gothic" | "gabled" | "shed" | "none", every?: 2, dw?: 1.5, dh?: 2.3 }
 *     h: mansard height (m); inset: how far its top curb stands behind the wall line (for height h); foot: the eave it
 *     rises from, m above the footprint base (see planMansard); dormers sit over every `every`-th window bay
 *     (dw × dh window-frame size; gothic = steep pointed hood).
 */
import type { Ctx, Facade } from "../near";
import { evalPoly } from "../near";
import { glazing, outline } from "../windows";
import type { WindowSpec } from "../../types";

type MSpec = { type: "mansard"; h?: number; inset?: number; foot?: number; dormers?: "gothic" | "gabled" | "shed" | "none"; every?: number; dw?: number; dh?: number };

export function mansardSpec(c: Ctx): MSpec | null {
  return ((c.style.features ?? []) as { type: string }[]).find((f) => f.type === "mansard") as MSpec | undefined ?? null;
}

/**
 * Before layout. Without `foot`: outer facade tops come down by h (only where a full wall remains below).
 * With `foot` (m above the footprint base = the eave the mansard rises from): outer walls taller than that come down to
 * it, and roof-mesh walls standing on the eave (LiDAR's stepped version of the mansard, set back from the rim) become
 * mansard faces themselves.
 */
export function planMansard(c: Ctx) {
  const m = mansardSpec(c);
  if (!m) return;
  const h = m.h ?? 4.5, slope = (m.inset ?? Math.min(1.4, h * 0.27)) / h;
  const foot = m.foot !== undefined ? c.rec.base + m.foot : null;
  let acc = 0, tot = 0;
  for (const F of [...c.fac, ...c.ifac]) {
    if (F.len < 2.5) continue;
    let top: number[];
    if (!F.interior) {
      if (foot === null) { if (F.minTop - h < F.maxG + 3.2) continue; top = F.top.map((v, k) => (k & 1 ? v - h : v)); }
      else { if (F.maxTop < foot + 1.5) continue; top = F.top.map((v, k) => (k & 1 && v >= foot + 1.5 ? Math.max(foot, v - h) : v)); }
    } else {
      if (foot === null || Math.abs(F.maxG - foot) > 1.3 || Math.abs(F.minG - foot) > 1.3 || F.maxTop - F.minG > h + 2.5 || F.maxTop - F.maxG < 1.5) continue;
      top = F.grd.slice();
    }
    const hs: number[] = [];
    for (let k = 0; k < F.top.length; k += 2) hs.push(F.top[k + 1] - evalPoly(top, F.top[k]));
    const hm = Math.max(...hs);
    F.mans = { top: F.top, h: hm, inset: Math.min(2, slope * hm) };
    F.top = top;
    const ys = top.filter((_, k) => k & 1);
    F.minTop = Math.min(...ys); F.maxTop = Math.max(...ys);
    if (!F.interior) { acc += (F.minTop + F.maxTop) / 2 * F.len; tot += F.len; }
  }
  // storeys are laid out against the new wall top
  if (foot !== null) c.eave = Math.max(c.eave, foot);
  else if (tot > 0) c.eave = Math.max(c.eave, acc / tot);
}

export function emitMansard(c: Ctx) {
  const m = mansardSpec(c);
  if (!m) return;
  const { mb } = c, R = mb.bucket(c.roofB);
  mb.noAO();
  for (const F of [...c.fac, ...c.ifac]) {
    const M = F.mans;
    if (!M) continue;
    mb.frame(F.ax, 0, F.az, F.tx, F.tz);
    mb.uvU = F.u0; mb.uvV = 0;
    mb.color(c.roofC);
    const D = -M.inset;
    // mitre: the top curb shortens at outside corners, lengthens at inside ones
    const e0 = F.cvx0 ? M.inset : -M.inset, e1 = F.cvx1 ? -M.inset : M.inset;
    const us = [...new Set([...F.top.filter((_, k) => !(k & 1)), ...M.top.filter((_, k) => !(k & 1))].map((u) => Math.round(u * 1000) / 1000))].sort((a, b) => a - b);
    const lo = (u: number) => evalPoly(F.top, u), hi = (u: number) => evalPoly(M.top, u);
    for (let i = 0; i + 1 < us.length; i++) {
      const ua = us[i], ub = us[i + 1];
      if (ub - ua < 1e-3) continue;
      const la = lo(ua + 1e-4), lb = lo(ub - 1e-4), ta = hi(ua + 1e-4), tb = hi(ub - 1e-4);
      const pa = ua + (i === 0 ? e0 : 0), pb = ub + (i + 2 === us.length ? e1 : 0);
      if (pb - pa > 0.05 && (ta - la > 0.05 || tb - lb > 0.05)) mb.q(R, ua, la, 0, ub, lb, 0, pb, tb, D, pa, ta, D);
      // a step in either profile at ub: close the gap between the two faces (both sides; cheap)
      if (i + 2 < us.length) {
        const l1 = lo(ub - 1e-4), l2 = lo(ub + 1e-4), t1 = hi(ub - 1e-4), t2 = hi(ub + 1e-4);
        if (Math.abs(l1 - l2) > 0.03 || Math.abs(t1 - t2) > 0.03) {
          mb.q(R, ub, l1, 0, ub, l2, 0, ub, t2, D, ub, t1, D);
          mb.q(R, ub, l2, 0, ub, l1, 0, ub, t1, D, ub, t2, D);
        }
      }
    }
    if (!c.far && (m.dormers ?? "gabled") !== "none") dormersOn(c, F, m);
  }
  mb.noAO();
}

function dormersOn(c: Ctx, F: Facade, m: MSpec) {
  const { mb } = c, M = F.mans!;
  const kind = m.dormers ?? "gabled", every = Math.max(1, m.every ?? 2);
  const dw = m.dw ?? 1.5, dh = Math.min(m.dh ?? 2.3, M.h - 0.5);
  const room = M.inset * 0.5 + dw / 2 + 0.25;
  let us = F.bays.length ? F.bays.slice() : [];
  if (!us.length) { const k = Math.floor((F.len - 2 * room) / 4.5); for (let i = 0; i <= k; i++) us.push(room + (k ? (i * (F.len - 2 * room)) / k : (F.len - 2 * room) / 2)); }
  if (us.length > 2 && every > 1) {
    // every n-th bay, centred on the facade
    const off = Math.floor(((us.length - 1) % every) / 2);
    us = us.filter((_, i) => (i - off) % every === 0);
  }
  const P = mb.bucket("plain"), T = mb.bucket("trim"), R = mb.bucket(c.roofB);
  const spec: WindowSpec = { type: "rect_sash", w: dw - 0.4, h: dh - 0.55, spacing: dw, frame: c.style.windows.frame ?? "#eeeae0", glass: c.style.windows.glass === "leaded" ? "leaded" : "dark", surround: "none" };
  const rise = kind === "gothic" ? dw * 0.62 : kind === "gabled" ? dw * 0.4 : 0.2;
  const slope = M.inset / M.h;
  for (const u of us) {
    if (u < room || u > F.len - room) continue;
    const yl = evalPoly(F.top, u);
    if (Math.abs(evalPoly(F.top, u - dw / 2 - 0.2) - yl) > 0.3 || Math.abs(evalPoly(F.top, u + dw / 2 + 0.2) - yl) > 0.3) continue;
    if (evalPoly(M.top, u) - yl < Math.min(dh, 2) + 0.4) continue;
    const sv = mb.saveFrame();
    mb.shift(u, 0, 0); mb.uvU += u;
    const yb = yl + 0.35, yt = yl + dh, df = 0.02, hw = dw / 2;
    const ds = (y: number) => -Math.min(M.inset, slope * (y - yl)) - 0.05;
    // front: frame + window
    mb.color(c.trimC);
    mb.rect(T, -hw, yb, hw, yt, df);
    mb.box(T, -hw - 0.1, hw + 0.1, yb - 0.12, yb, df - 0.1, df + 0.1, 61);
    const o = outline("rect", dw - 0.4, dh - 0.55);
    const s2 = mb.saveFrame(); mb.shift(0, yb + 0.2, df + 0.012); glazing(c.kit, o, spec, 0, {}); mb.restoreFrame(s2);
    // cheeks (slate) back to the mansard face
    mb.color(c.roofC, 0.92);
    mb.t3(R, hw, yb, df, hw, yt, ds(yt), hw, yt, df);
    mb.t3(R, -hw, yb, df, -hw, yt, df, -hw, yt, ds(yt));
    // hood: gable (front pediment in trim) or shed
    const e = 0.12, fr = df + 0.12;
    if (kind === "shed") {
      mb.color(c.roofC);
      mb.q(R, -hw - e, yt, fr, hw + e, yt, fr, hw + e, yt + rise, ds(yt + rise), -hw - e, yt + rise, ds(yt + rise));
    } else {
      mb.color(c.trimC);
      mb.t3(T, -hw, yt, df, hw, yt, df, 0, yt + rise, df);
      mb.color(c.roofC);
      const yr = yt + rise + 0.05, br = ds(yr), be = ds(yt);
      mb.q(R, 0, yr, fr, 0, yr, br, -hw - e, yt - 0.04, be, -hw - e, yt - 0.04, fr);
      mb.q(R, 0, yr, br, 0, yr, fr, hw + e, yt - 0.04, fr, hw + e, yt - 0.04, be);
      // finial
      mb.color(c.trimC, 0.8);
      mb.box(T, -0.05, 0.05, yr - 0.05, yr + 0.45, fr - 0.1, fr, 61);
    }
    mb.restoreFrame(sv);
  }
}

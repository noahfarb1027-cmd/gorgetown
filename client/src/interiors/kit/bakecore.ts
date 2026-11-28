/**
 * The interior light bake (Builder.bake) as a pure function over plain arrays, so it can run in a worker
 * (bakeworker.ts) as well as in place. Mutates each bucket's cd / cn (vertex tints -> baked day / night colour).
 */
import type { BakeLight, BakeOpts, RGB } from "./builder";

export interface BakeBucket { pos: ArrayLike<number>; nor: ArrayLike<number>; idx: ArrayLike<number>; fl: ArrayLike<number>; cd: number[] | Float64Array; cn: number[] | Float64Array }
export interface BakeVol { data: Uint8Array; nx: number; ny: number; nz: number; x0: number; y0: number; z0: number; cell: number }
export interface BakeIrr { day: number; night: number; medDay: number; medNight: number }

const F_EMIT = 1, F_NOOCC = 2, F_NOAO = 4; // = builder.ts
const mul = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** null: nothing to bake (no geometry). */
export function bakeCore(buckets: BakeBucket[], lights: BakeLight[], o: BakeOpts): { vol: BakeVol; irr: BakeIrr } | null {
  let vol!: BakeVol;
  // bounds of occluders
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (const b of buckets) for (let i = 0; i < b.pos.length; i += 3) {
    const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  if (x0 > x1) return null;
  const volume = Math.max(1, (x1 - x0 + 2) * (y1 - y0 + 2) * (z1 - z0 + 2));
  const cell = o.cell ?? Math.max(o.quality === "low" ? 0.3 : 0.22, Math.cbrt(volume / (o.quality === "low" ? 2.5e6 : 6e6)));
  const inv = 1 / cell;
  x0 -= cell * 2; y0 -= cell * 2; z0 -= cell * 2;
  const nx = Math.ceil((x1 - x0) * inv) + 3, ny = Math.ceil((y1 - y0) * inv) + 3, nz = Math.ceil((z1 - z0) * inv) + 3;
  const occ = new Uint8Array(nx * ny * nz);
  const mark = (x: number, y: number, z: number) => {
    const ix = ((x - x0) * inv) | 0, iy = ((y - y0) * inv) | 0, iz = ((z - z0) * inv) | 0;
    if (ix >= 0 && iy >= 0 && iz >= 0 && ix < nx && iy < ny && iz < nz) occ[ix + nx * (iy + ny * iz)] = 1;
  };
  // voxelise occluding triangles (samples pushed slightly behind the surface)
  const step = cell * 0.5, back = cell * 0.3;
  for (const b of buckets) {
    const P = b.pos, N = b.nor, I = b.idx, F = b.fl;
    for (let t = 0; t < I.length; t += 3) {
      const ia = I[t], ib = I[t + 1], ic = I[t + 2];
      if (F[ia] & F_NOOCC) continue;
      const ax = P[ia * 3], ay = P[ia * 3 + 1], az = P[ia * 3 + 2];
      const ux = P[ib * 3] - ax, uy = P[ib * 3 + 1] - ay, uz = P[ib * 3 + 2] - az;
      const vx = P[ic * 3] - ax, vy = P[ic * 3 + 1] - ay, vz = P[ic * 3 + 2] - az;
      const bx = N[ia * 3] * back, by = N[ia * 3 + 1] * back, bz = N[ia * 3 + 2] * back;
      const n = Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz)) / step));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const s = i / n, r = j / n;
        mark(ax + ux * s + vx * r - bx, ay + uy * s + vy * r - by, az + uz * s + vz * r - bz);
      }
    }
  }
  // per-pixel AO volume: the occupancy grid, box-downsampled so no side exceeds 256 voxels (3D texture limits)
  {
    const f = Math.max(1, Math.ceil(Math.max(nx, ny, nz) / 256)), vx = Math.ceil(nx / f), vy = Math.ceil(ny / f), vz = Math.ceil(nz / f), data = new Uint8Array(vx * vy * vz);
    if (f === 1) for (let i = 0; i < occ.length; i++) data[i] = occ[i] ? 255 : 0;
    else { const k = 255 / (f * f * f); for (let iz = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) if (occ[ix + nx * (iy + ny * iz)]) { const j = ((ix / f) | 0) + vx * (((iy / f) | 0) + vy * ((iz / f) | 0)); data[j] = Math.min(255, data[j] + k); } }
    vol = { data, nx: vx, ny: vy, nz: vz, x0, y0, z0, cell: cell * f };
  }
  const solid = (x: number, y: number, z: number) => {
    const ix = Math.floor((x - x0) * inv), iy = Math.floor((y - y0) * inv), iz = Math.floor((z - z0) * inv);
    return ix >= 0 && iy >= 0 && iz >= 0 && ix < nx && iy < ny && iz < nz && occ[ix + nx * (iy + ny * iz)] === 1;
  };
  /** DDA: distance to the first solid cell along (dx,dy,dz) within maxT, or -1. */
  const march = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): number => {
    const gx = (ox - x0) * inv, gy = (oy - y0) * inv, gz = (oz - z0) * inv;
    let ix = Math.floor(gx), iy = Math.floor(gy), iz = Math.floor(gz);
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(1 / dx) : 1e30, tdy = dy !== 0 ? Math.abs(1 / dy) : 1e30, tdz = dz !== 0 ? Math.abs(1 / dz) : 1e30;
    let tx = dx > 0 ? (ix + 1 - gx) * tdx : dx < 0 ? (gx - ix) * tdx : 1e30;
    let ty = dy > 0 ? (iy + 1 - gy) * tdy : dy < 0 ? (gy - iy) * tdy : 1e30;
    let tz = dz > 0 ? (iz + 1 - gz) * tdz : dz < 0 ? (gz - iz) * tdz : 1e30;
    const end = maxT * inv; let t = 0;
    while (t < end) {
      if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return -1;
      if (occ[ix + nx * (iy + ny * iz)]) return t * cell;
      if (tx < ty && tx < tz) { t = tx; tx += tdx; ix += sx; } else if (ty < tz) { t = ty; ty += tdy; iy += sy; } else { t = tz; tz += tdz; iz += sz; }
    }
    return -1;
  };
  // hemisphere directions (cosine-ish), local frame z = normal
  const NAO = o.quality === "low" ? 8 : 14, hemi: number[] = [];
  for (let i = 0; i < NAO; i++) { const r = Math.sqrt((i + 0.5) / NAO) * 0.96, a = i * 2.39996; hemi.push(Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)); }
  const L = lights, off = cell * 1.15;
  let sumD = [0, 0, 0], sumN = [0, 0, 0], cnt = 0;
  const aoArr: Float32Array[] = [], dir: Float32Array[] = [];
  for (const b of buckets) {
    const P = b.pos, N = b.nor, F = b.fl, CD = b.cd, CN = b.cn, nv = P.length / 3;
    const ao = new Float32Array(nv); aoArr.push(ao); const bi0 = aoArr.length - 1;
    for (let i = 0; i < nv; i++) {
      if (F[i] & F_EMIT) { ao[i] = -1; continue; }
      const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2], nx_ = N[i * 3], ny_ = N[i * 3 + 1], nz_ = N[i * 3 + 2];
      const sx = px + nx_ * off, sy = py + ny_ * off, sz = pz + nz_ * off;
      // AO
      let a = 1;
      if (!(F[i] & F_NOAO)) {
        if (solid(sx, sy, sz)) a = 0.5;
        else {
          // tangent frame
          let tx = -nz_, ty = 0, tz = nx_; let tl = Math.hypot(tx, tz);
          if (tl < 0.01) { tx = 1; ty = 0; tz = 0; tl = 1; }
          tx /= tl; tz /= tl;
          const bx = ny_ * tz - nz_ * ty, by = nz_ * tx - nx_ * tz, bz = nx_ * ty - ny_ * tx;
          let oc = 0;
          for (let k = 0; k < NAO; k++) {
            const hx = hemi[k * 3], hy = hemi[k * 3 + 1], hz = hemi[k * 3 + 2];
            const t = march(sx, sy, sz, tx * hx + bx * hy + nx_ * hz, ty * hx + by * hy + ny_ * hz, tz * hx + bz * hy + nz_ * hz, o.aoDist);
            if (t >= 0) oc += 1 - (t / o.aoDist) * 0.8;
          }
          a = 1 - o.ao * Math.min(1, (oc / NAO) * 1.35);
        }
      }
      ao[i] = a;
      // direct
      let dr = 0, dg = 0, db = 0, nr = 0, ng = 0, nb = 0;
      for (let k = 0; k < L.length; k++) {
        const l = L[k]; let lx = l.p[0] - px, ly = l.p[1] - py, lz = l.p[2] - pz;
        const d2 = lx * lx + ly * ly + lz * lz; if (d2 > l.range * l.range) continue;
        const d = Math.sqrt(d2) || 1e-4; lx /= d; ly /= d; lz /= d;
        let c = nx_ * lx + ny_ * ly + nz_ * lz; c = c * 0.8 + 0.2; if (c <= 0) continue; // slight wrap
        let g = c / (d2 + (l.size ?? 0.3) ** 2); const f = d / l.range; g *= (1 - f * f) * (1 - f * f);
        if (l.down) g *= 1 - l.down + l.down * Math.max(0, ly) ** 0.8; // pendant / shade: the light pools below the fixture
        if (l.dir) {
          const cd = -(lx * l.dir[0] + ly * l.dir[1] + lz * l.dir[2]);
          if (l.lambert) { if (cd <= 0) continue; g *= cd; }
          else if (l.cone !== undefined) { if (cd <= l.cone) continue; const s = Math.min(1, (cd - l.cone) / 0.18); g *= s * s * (3 - 2 * s); }
        }
        if (g < 1e-4) continue;
        if (l.shadow !== false) {
          let ox = sx + lx * cell * 0.6, oy = sy + ly * cell * 0.6, oz = sz + lz * cell * 0.6, vis = 1;
          if (solid(ox, oy, oz)) { ox += lx * cell; oy += ly * cell; oz += lz * cell; vis = 0.6; if (solid(ox, oy, oz)) { ox += lx * cell; oy += ly * cell; oz += lz * cell; vis = 0.35; } }
          const far = d - off - (l.size ?? 0.3) - cell * 1.5;
          if (far > 0 && march(ox, oy, oz, lx, ly, lz, far) >= 0) continue;
          g *= vis;
        }
        dr += l.day[0] * g; dg += l.day[1] * g; db += l.day[2] * g; nr += l.night[0] * g; ng += l.night[1] * g; nb += l.night[2] * g;
      }
      const k = 0.45 + 0.55 * a; // contact darkening on direct light too
      dr *= k; dg *= k; db *= k; nr *= k; ng *= k; nb *= k;
      sumD[0] += dr; sumD[1] += dg; sumD[2] += db; sumN[0] += nr; sumN[1] += ng; sumN[2] += nb; cnt++;
      // stash direct temporarily (tint applied in pass 2)
      const D = (dir[bi0] ??= new Float32Array(nv * 6)); D[i * 6] = dr; D[i * 6 + 1] = dg; D[i * 6 + 2] = db; D[i * 6 + 3] = nr; D[i * 6 + 4] = ng; D[i * 6 + 5] = nb;
      void CD; void CN;
    }
  }
  const bD = cnt ? mul(sumD as RGB, o.bounce / cnt) : [0, 0, 0], bN = cnt ? mul(sumN as RGB, (o.bounce * 0.8) / cnt) : [0, 0, 0]; // night: a little less uniform fill, so fixtures read as pools
  let bi = 0, sI = 0, sJ = 0, nI = 0;
  const smp: number[] = [], smpN: number[] = [], lw = [0.2126, 0.7152, 0.0722];
  for (const b of buckets) {
    const D = dir[bi], ao = aoArr[bi++], N = b.nor, CD = b.cd, CN = b.cn;
    if (!D) continue;
    for (let i = 0; i < ao.length; i++) {
      const a = ao[i]; if (a < 0) continue;
      const up = 0.86 + 0.14 * N[i * 3 + 1];
      if (!(b.fl[i] & F_NOOCC)) { let ld = 0, ln = 0; for (let c = 0; c < 3; c++) { ld += lw[c] * ((o.ambDay[c] * up + bD[c]) * a + D[i * 6 + c]); ln += lw[c] * ((o.ambNight[c] * up + bN[c]) * a + D[i * 6 + 3 + c]); }
        sI += Math.min(ld, 6); sJ += Math.min(ln, 6); nI++; if ((nI & 3) === 0) { smp.push(ld); smpN.push(ln); } }
      for (let c = 0; c < 3; c++) {
        CD[i * 3 + c] *= (o.ambDay[c] * up + bD[c]) * a + D[i * 6 + c];
        CN[i * 3 + c] *= (o.ambNight[c] * up + bN[c]) * a + D[i * 6 + 3 + c];
      }
    }
  }
  smp.sort((p, q) => p - q); smpN.sort((p, q) => p - q);
  const irr = { day: nI ? sI / nI : 0, night: nI ? sJ / nI : 0, medDay: smp[smp.length >> 1] ?? 0, medNight: smpN[smpN.length >> 1] ?? 0 };
  return { vol, irr };
}

/**
 * Procedural tree generator: grows a branch skeleton from a VariantDef, then builds two meshes from it.
 *
 *   limbs  → tapered tubes (real geometry down to the secondary branches)
 *   sprays → alpha-tested cards carrying fine twigs (+ leaves / needles / blossom, see textures.ts)
 *
 * LOD0 and LOD1 share the skeleton and the cards, so swapping them changes tessellation, not the tree.
 * LOD1's index buffer is ordered [shadow tubes | shadow cards | other cards | tubes] so the shadow pass can draw a
 * cheap prefix of it (see index.ts).
 *
 * Vertex layout: position(3) normal(3) uv(2) aAnchor(3) aParams(4: wind weight, wind phase, crown depth, type)
 *   type: 0 limb, 1 spray card, 2 leaf-only filler card (collapsed when the tree is bare)
 */
import { Rng } from "./rng";
import { tileUV } from "./textures";
import type { CrownShape, VariantDef } from "./variants";

const TAU = Math.PI * 2;
/** Global spray-count multiplier (crown fullness vs triangles). */
const CARD_DENSITY = 2.4;
const RAD = Math.PI / 180;
/** Wind flexibility by branch level (metres of sway per metre^1.5 of length). */
const FLEX = [0.0, 0.0045, 0.012, 0.02];

interface Branch {
  lv: number;
  /** x, y, z, radius, arc length — per node */
  nodes: number[];
  len: number;
  wind0: number;
  phase: number;
  r0: number;
}
interface Card {
  ax: number; ay: number; az: number;
  dx: number; dy: number; dz: number;
  nx: number; ny: number; nz: number;
  len: number; wid: number; tile: number; wind: number; phase: number; type: number; pri: number; cross: boolean; flip: boolean;
}

export interface GeoData {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  anchor: Float32Array;
  params: Float32Array;
  index: Uint16Array | Uint32Array;
  tris: number;
}
export interface VariantGeo {
  lod0: GeoData;
  lod1: GeoData;
  /** LOD1 index ranges. */
  shadowCount: number;
  mainStart: number;
  /** Measured extents of the generated tree at design size. */
  height: number;
  radius: number;
  /** Half-extent that contains every vertex incl. leaf cards at full scale (impostor tile). */
  extentR: number;
  extentTop: number;
}

function crownProfile(shape: CrownShape, u: number): number {
  if (u < 0) return shape === "dome" || shape === "round" || shape === "flat" ? Math.max(0, 0.7 + u * 3.5) : 0;
  if (u > 1) return 0;
  const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  switch (shape) {
    case "dome": return u < 0.3 ? 0.72 + 0.28 * Math.sin((u / 0.3) * Math.PI * 0.5) : Math.sqrt(Math.max(0, 1 - ((u - 0.3) / 0.72) ** 2));
    case "oval": return Math.pow(Math.sin(Math.PI * (0.07 + 0.9 * Math.pow(u, 0.85))), 0.75);
    case "vase": return (0.28 + 0.72 * sm(0, 0.72, u)) * (u < 0.75 ? 1 : Math.sqrt(Math.max(0, 1 - ((u - 0.75) / 0.265) ** 2)));
    case "cone": return Math.pow(1 - u, 0.9) * (0.7 + 0.3 * sm(0, 0.1, u)) + 0.02;
    case "softcone": return Math.pow(1 - u, 0.7) * (0.6 + 0.4 * sm(0, 0.16, u)) + 0.02;
    case "column": return Math.min(1, Math.pow(u * 6, 0.6)) * Math.min(1, Math.pow((1 - u) * 2.4, 0.6));
    case "round": return u < 0.4 ? 0.62 + 0.38 * Math.sin((u / 0.4) * Math.PI * 0.5) : Math.sqrt(Math.max(0, 1 - ((u - 0.4) / 0.62) ** 2));
    case "pine": return (0.5 + 0.5 * Math.sin(Math.PI * Math.pow(u, 0.75))) * Math.pow(Math.max(0, 1 - u), 0.32);
    case "flat": return Math.pow(sm(0, 0.5, u), 0.55) * (u < 0.68 ? 1 : Math.sqrt(Math.max(0, 1 - ((u - 0.68) / 0.33) ** 2))) * 0.97 + 0.03;
  }
}

class Skeleton {
  branches: Branch[] = [];
  cards: Card[] = [];
  yb: number;
  yc: number;
  ry: number;
  constructor(public def: VariantDef, public rng: Rng) {
    this.yb = def.crown.base * def.H;
    this.ry = (def.H - this.yb) * 0.5;
    this.yc = this.yb + this.ry * (def.crown.shape === "cone" || def.crown.shape === "softcone" ? 0.7 : 1);
  }
  /** Normalised radial position in the crown envelope (≥ 1 = outside). */
  q(x: number, y: number, z: number): number {
    const d = this.def;
    if (y > d.H) return 1 + (y - d.H);
    const u = (y - this.yb) / (d.H - this.yb);
    const r = crownProfile(d.crown.shape, u) * d.R;
    const rad = Math.hypot(x, z);
    if (r <= 0.02) return rad > 0.05 ? 2 : 0.5;
    return rad / r;
  }
  reach(x: number, y: number, z: number, dx: number, dy: number, dz: number): number {
    const max = this.def.R * 2.5 + this.def.H;
    for (let t = 0.4; t < max; t += 0.3) {
      if (this.q(x + dx * t, y + dy * t, z + dz * t) >= 1) return t;
    }
    return max;
  }
  /** 0 deep inside the crown → 1 at its surface (fake ambient occlusion + leaf shading). */
  depth(x: number, y: number, z: number): number {
    const d = this.def;
    const e = Math.sqrt((x * x + z * z) / (d.R * d.R) + ((y - this.yc) / this.ry) ** 2);
    const below = y < this.yb ? Math.min(1, (this.yb - y) / Math.max(1.5, this.yb * 0.8)) : 0;
    return Math.min(1, Math.max(e, below));
  }
}

function sample(b: Branch, t: number, out: number[]): void {
  const n = b.nodes.length / 5 - 1;
  const f = Math.min(n - 1e-4, Math.max(0, t * n));
  const i = Math.floor(f), k = f - i, o = i * 5;
  const N = b.nodes;
  out[0] = N[o] + (N[o + 5] - N[o]) * k;
  out[1] = N[o + 1] + (N[o + 6] - N[o + 1]) * k;
  out[2] = N[o + 2] + (N[o + 7] - N[o + 2]) * k;
  let tx = N[o + 5] - N[o], ty = N[o + 6] - N[o + 1], tz = N[o + 7] - N[o + 2];
  const l = Math.hypot(tx, ty, tz) || 1;
  tx /= l; ty /= l; tz /= l;
  out[3] = tx; out[4] = ty; out[5] = tz;
  out[6] = N[o + 3] + (N[o + 8] - N[o + 3]) * k;
  out[7] = N[o + 4] + (N[o + 9] - N[o + 4]) * k;
}

/** Direction at `ang` from tangent t, rotated `phi` about it. phi = 0 is horizontal-sideways, π/2 is upward. */
function dirFrom(tx: number, ty: number, tz: number, ang: number, phi: number, planar: number, out: number[]): void {
  let ux = tz, uy = 0, uz = -tx; // t × Y (horizontal)
  let ul = Math.hypot(ux, uz);
  if (ul < 0.05) { ux = 1; uz = 0; ul = 1; }
  ux /= ul; uz /= ul;
  // v = u × t  (upward-ish perpendicular)
  const vx = uy * tz - uz * ty, vy = uz * tx - ux * tz, vz = ux * ty - uy * tx;
  if (planar > 0) {
    const near = Math.round(phi / Math.PI) * Math.PI;
    phi = phi + (near - phi) * planar;
  }
  const ca = Math.cos(ang), sa = Math.sin(ang), cp = Math.cos(phi), sp = Math.sin(phi);
  let x = tx * ca + (ux * cp + vx * sp) * sa;
  let y = ty * ca + (uy * cp + vy * sp) * sa;
  let z = tz * ca + (uz * cp + vz * sp) * sa;
  const l = Math.hypot(x, y, z) || 1;
  x /= l; y /= l; z /= l;
  out[0] = x; out[1] = y; out[2] = z;
}

function perp(dx: number, dy: number, dz: number, rng: Rng, out: number[]): void {
  let x = rng.sym(), y = rng.sym(), z = rng.sym();
  const d = x * dx + y * dy + z * dz;
  x -= dx * d; y -= dy * d; z -= dz * d;
  const l = Math.hypot(x, y, z) || 1;
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
}

function grow(sk: Skeleton, lvl: number, px: number, py: number, pz: number, dx: number, dy: number, dz: number,
  len: number, r0: number, wind0: number, phase: number): void {
  const def = sk.def, rng = sk.rng;
  const L = def.lv[lvl];
  const last = lvl === def.lv.length - 1;
  const nSeg = Math.min(26, Math.max(2, Math.round(len / L.seg)));
  const step = len / nSeg;
  const tmp: number[] = [0, 0, 0];
  perp(dx, dy, dz, rng, tmp);
  let bx = tmp[0], by = tmp[1], bz = tmp[2];
  const nodes: number[] = [px, py, pz, r0, 0];
  let done = nSeg;
  for (let i = 1; i <= nSeg; i++) {
    const t = i / nSeg;
    // meander: the bend axis itself drifts slowly, so limbs wander instead of spiralling
    bx += rng.sym(0.35); by += rng.sym(0.35); bz += rng.sym(0.35);
    const bl = Math.hypot(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
    dx += bx * L.curve * step + rng.sym(L.wobble);
    dy += by * L.curve * step + rng.sym(L.wobble);
    dz += bz * L.curve * step + rng.sym(L.wobble);
    dy += (L.up + L.tipUp * t) * step * (lvl === 0 ? 1 : 1);
    if (lvl > 0) dy -= L.sag * step * Math.hypot(dx, dz) * (0.4 + t);
    const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    px += dx * step; py += dy * step; pz += dz * step;
    nodes.push(px, py, pz, r0, i * step);
    if (lvl > 0 && i >= 2 && (sk.q(px, py, pz) > 1.0 || py < 0.25)) { done = i; break; }
  }
  const actual = done * step;
  // taper along what actually grew
  const rEnd = r0 * L.taper;
  for (let i = 0; i <= done; i++) {
    const t = i / done;
    let r = r0 + (rEnd - r0) * t;
    if (lvl === 0) {
      const y = nodes[i * 5 + 1];
      if (y < 1.4) r *= 1 + 0.42 * (1 - Math.max(0, y) / 1.4) ** 2; // root flare
    }
    nodes[i * 5 + 3] = r;
  }
  const br: Branch = { lv: lvl, nodes, len: actual, wind0, phase, r0 };
  sk.branches.push(br);
  const flex = FLEX[Math.min(lvl, FLEX.length - 1)];
  const windAt = (t: number) => wind0 + flex * Math.pow(t * actual, 1.5);
  const s: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
  const d: number[] = [0, 0, 0];

  if (!last) {
    const span = (L.kidEnd - L.kidStart) * actual;
    const nNodes = Math.max(Math.ceil(L.kidMin / (L.whorl * (L.opposite ? 2 : 1))), Math.round((span / L.kidEvery) * rng.range(0.85, 1.15)));
    let phi = rng.range(0, TAU);
    const refLen = lvl === 0 ? def.R : actual * L.kidLen;
    for (let k = 0; k < nNodes; k++) {
      const t = L.kidStart + (L.kidEnd - L.kidStart) * ((k + rng.range(0.2, 0.8)) / nNodes);
      sample(br, t, s);
      phi += L.phyllo * RAD + rng.sym(0.45);
      const per = L.whorl * (L.opposite ? 2 : 1);
      for (let w = 0; w < per; w++) {
        const ph = phi + (w * TAU) / per + (per > 2 ? rng.sym(0.25) : 0);
        const ang = (L.kidAng[0] + (L.kidAng[1] - L.kidAng[0]) * t) * RAD * rng.range(0.86, 1.14);
        dirFrom(s[3], s[4], s[5], ang, ph, L.planar, d);
        let cl: number;
        if (lvl === 0) cl = sk.reach(s[0], s[1], s[2], d[0], d[1], d[2]) * rng.range(0.82, 1.0);
        else cl = actual * L.kidLen * (1 + (L.kidLenTip - 1) * t) * rng.range(0.75, 1.1);
        const minLen = def.lv[lvl + 1].seg * 1.2;
        if (cl < minLen) continue;
        const cr = Math.min(s[6] * 0.8, s[6] * L.kidRad * Math.pow(Math.min(1.2, Math.max(0.35, cl / refLen)), 0.7));
        grow(sk, lvl + 1, s[0], s[1], s[2], d[0], d[1], d[2], cl, cr, windAt(t), lvl === 0 ? rng.next() : phase + rng.sym(0.08));
      }
    }
    sample(br, 1, s);
    if (L.fork > 0) {
      const ph0 = rng.range(0, TAU);
      for (let f = 0; f < L.fork; f++) {
        const ang = L.fork === 1 ? rng.range(0, L.forkAng * 0.4) * RAD : L.forkAng * RAD * rng.range(0.7, 1.3);
        dirFrom(s[3], s[4], s[5], ang, ph0 + (f * TAU) / L.fork + rng.sym(0.3), 0, d);
        let cl: number;
        if (lvl === 0) cl = sk.reach(s[0], s[1], s[2], d[0], d[1], d[2]) * rng.range(0.86, 1.0);
        else cl = actual * L.forkLen * rng.range(0.8, 1.15);
        const cr = s[6] * (L.fork === 1 ? 0.95 : L.fork === 2 ? 0.8 : 0.72);
        if (cl >= def.lv[lvl + 1].seg) grow(sk, lvl + 1, s[0], s[1], s[2], d[0], d[1], d[2], cl, cr, windAt(1), lvl === 0 ? rng.next() : phase + rng.sym(0.08));
      }
    } else {
      addCard(sk, s, s[3], s[4], s[5], 1, windAt(1), phase, true, def.card.len * 1.1);
    }
    return;
  }

  // last tube level: sprays
  const C = def.card;
  const span = (0.97 - C.start) * actual;
  const n = Math.max(0, Math.round((span / C.every) * CARD_DENSITY * rng.range(0.85, 1.15)));
  let phi = rng.range(0, TAU);
  for (let k = 0; k < n; k++) {
    const t = C.start + (0.97 - C.start) * ((k + rng.range(0.25, 0.75)) / n);
    sample(br, t, s);
    const plane = C.plane ?? C.flat;
    phi += (plane > 0.5 ? 180 : 137.5) * RAD + rng.sym(0.5);
    const ang = (C.ang[0] + (C.ang[1] - C.ang[0]) * t) * RAD * rng.range(0.85, 1.15);
    dirFrom(s[3], s[4], s[5], ang, phi, plane, d);
    if (C.droop !== 0) {
      // tilt toward (or away from) the ground
      d[1] -= Math.sin(C.droop * RAD) * rng.range(0.7, 1.2);
      const l = Math.hypot(d[0], d[1], d[2]) || 1; d[0] /= l; d[1] /= l; d[2] /= l;
    }
    const lv = C.lenVar ?? 0.16;
    const cl = C.len * (1 - 0.3 * t) * rng.range(1 - lv, 1 + lv * 0.9) * Math.min(1, 0.6 + actual / (C.len * 2));
    addCard(sk, s, d[0], d[1], d[2], cl / C.len, windAt(t), phase, rng.chance(C.cross), cl);
  }
  sample(br, 1, s);
  addCard(sk, s, s[3], s[4], s[5], 1, windAt(1), phase, true, C.len * rng.range(0.85, 1.1) * Math.min(1, 0.65 + actual / (C.len * 2)));
}

function addCard(sk: Skeleton, s: number[], dx: number, dy: number, dz: number, _rel: number, wind: number, phase: number, cross: boolean, len: number): void {
  const C = sk.def.card, rng = sk.rng;
  const tmp: number[] = [0, 0, 0];
  perp(dx, dy, dz, rng, tmp);
  let nx = tmp[0], ny = tmp[1], nz = tmp[2];
  if (C.flat > 0) {
    // blend the roll toward "lying flat": normal = component of up perpendicular to the spray axis
    let ux = -dx * dy, uy = 1 - dy * dy, uz = -dz * dy;
    const ul = Math.hypot(ux, uy, uz);
    if (ul > 0.05) {
      ux /= ul; uy /= ul; uz /= ul;
      nx += (ux - nx) * C.flat; ny += (uy - ny) * C.flat; nz += (uz - nz) * C.flat;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    }
  }
  const tiles = C.tiles;
  const card: Card = {
    ax: s[0], ay: s[1], az: s[2], dx, dy, dz, nx, ny, nz, len, wid: len * C.aspect * rng.range(0.9, 1.1),
    tile: tiles[rng.int(tiles.length)], wind, phase: phase + rng.sym(0.05), type: 1, pri: rng.next(), cross, flip: rng.chance(0.5),
  };
  sk.cards.push(card);
  if (cross && C.fill > 0 && rng.chance(C.fill)) {
    // leaf-only shingle near the spray tip, facing out of the crown: closes the summer canopy
    const tx = s[0] + dx * len * 0.55, ty = s[1] + dy * len * 0.55, tz = s[2] + dz * len * 0.55;
    let ox = tx, oy = (ty - sk.yc) * 0.8 + 0.4, oz = tz;
    const ol = Math.hypot(ox, oy, oz) || 1; ox /= ol; oy /= ol; oz /= ol;
    // an in-plane axis perpendicular to the outward normal
    let ex = -oz, ey = 0.25 * rng.sym(), ez = ox;
    const d0 = ex * ox + ey * oy + ez * oz; ex -= ox * d0; ey -= oy * d0; ez -= oz * d0;
    const el = Math.hypot(ex, ey, ez) || 1; ex /= el; ey /= el; ez /= el;
    const fl = len * rng.range(1.0, 1.25);
    sk.cards.push({
      ax: tx - ex * fl * 0.5, ay: ty - ey * fl * 0.5, az: tz - ez * fl * 0.5, dx: ex, dy: ey, dz: ez, nx: ox, ny: oy, nz: oz,
      len: fl, wid: fl * 0.95, tile: tiles[rng.int(tiles.length)], wind: wind + 0.02, phase: phase + rng.sym(0.05), type: 2,
      pri: rng.next(), cross: false, flip: rng.chance(0.5),
    });
  }
}

class Builder {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; anc: number[] = []; par: number[] = []; idx: number[] = [];
  nv = 0;
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, ax: number, ay: number, az: number,
    wind: number, phase: number, depth: number, type: number): number {
    this.pos.push(x, y, z); this.nrm.push(nx, ny, nz); this.uv.push(u, v); this.anc.push(ax, ay, az); this.par.push(wind, phase, depth, type);
    return this.nv++;
  }
  finish(): GeoData {
    return {
      position: new Float32Array(this.pos), normal: new Float32Array(this.nrm), uv: new Float32Array(this.uv),
      anchor: new Float32Array(this.anc), params: new Float32Array(this.par),
      index: this.nv > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), tris: this.idx.length / 3,
    };
  }
}

function tube(B: Builder, sk: Skeleton, b: Branch, sides: number, maxSeg: number): void {
  const N = b.nodes, n = N.length / 5 - 1;
  const segs = Math.min(n, maxSeg);
  const flex = FLEX[Math.min(b.lv, FLEX.length - 1)];
  const repU = Math.max(1, Math.round((TAU * b.r0) / 0.55));
  let nx = 0, ny = 0, nz = 0;
  let prevRing = -1;
  const ringIdx: number[] = [];
  for (let k = 0; k <= segs; k++) ringIdx.push(Math.round((k / segs) * n));
  for (let k = 0; k <= segs; k++) {
    const i = ringIdx[k], o = i * 5;
    const ia = ringIdx[Math.max(0, k - 1)] * 5, ib = ringIdx[Math.min(segs, k + 1)] * 5;
    let tx = N[ib] - N[ia], ty = N[ib + 1] - N[ia + 1], tz = N[ib + 2] - N[ia + 2];
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    if (k === 0) {
      // any perpendicular
      if (Math.abs(ty) < 0.9) { nx = -tz; ny = 0; nz = tx; } else { nx = 1; ny = 0; nz = 0; }
    }
    const d = nx * tx + ny * ty + nz * tz;
    nx -= tx * d; ny -= ty * d; nz -= tz * d;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
    const r = N[o + 3], sLen = N[o + 4];
    const wind = b.wind0 + flex * Math.pow(sLen, 1.5);
    const depth = sk.depth(N[o], N[o + 1], N[o + 2]);
    const ring = B.nv;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      const rx = nx * ca + bx * sa, ry = ny * ca + by * sa, rz = nz * ca + bz * sa;
      const x = N[o] + rx * r, y = N[o + 1] + ry * r, z = N[o + 2] + rz * r;
      B.vert(x, y, z, rx, ry, rz, (j / sides) * repU, sLen / 1.1, x, y, z, wind, b.phase, depth, 0);
    }
    if (prevRing >= 0) {
      for (let j = 0; j < sides; j++) {
        const a = prevRing + j, c = ring + j;
        B.idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
    prevRing = ring;
  }
}

function quad(B: Builder, sk: Skeleton, c: Card, nx: number, ny: number, nz: number, scale: number): void {
  // side vector s = n × d
  let sx = ny * c.dz - nz * c.dy, sy = nz * c.dx - nx * c.dz, sz = nx * c.dy - ny * c.dx;
  const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
  const len = c.len * scale, wid = c.wid * scale;
  const mx = c.ax + c.dx * len * 0.5, my = c.ay + c.dy * len * 0.5, mz = c.az + c.dz * len * 0.5;
  const depth = sk.depth(mx, my, mz);
  // shading normal: mostly "out of the crown", a little of the card's own facing → soft, volumetric lighting
  let ox = mx, oy = (my - sk.yc) * (sk.def.R / sk.ry) + sk.def.R * 0.35, oz = mz;
  const ol = Math.hypot(ox, oy, oz) || 1; ox /= ol; oy /= ol; oz /= ol;
  const sgn = nx * ox + ny * oy + nz * oz < 0 ? -1 : 1;
  let hx = ox * 0.65 + nx * sgn * 0.35, hy = oy * 0.65 + ny * sgn * 0.35, hz = oz * 0.65 + nz * sgn * 0.35;
  const hl = Math.hypot(hx, hy, hz) || 1; hx /= hl; hy /= hl; hz /= hl;
  const t: number[] = [0, 0, 0, 0];
  tileUV(c.tile, t);
  const u0 = c.flip ? t[2] : t[0], u1 = c.flip ? t[0] : t[2];
  const v0 = B.nv;
  const tipWind = c.wind + 0.05 * len;
  // base-left, base-right, tip-right, tip-left
  B.vert(c.ax - sx * wid * 0.5, c.ay - sy * wid * 0.5, c.az - sz * wid * 0.5, hx, hy, hz, u0, t[3], c.ax, c.ay, c.az, c.wind, c.phase, depth, c.type);
  B.vert(c.ax + sx * wid * 0.5, c.ay + sy * wid * 0.5, c.az + sz * wid * 0.5, hx, hy, hz, u1, t[3], c.ax, c.ay, c.az, c.wind, c.phase, depth, c.type);
  B.vert(c.ax + c.dx * len + sx * wid * 0.5, c.ay + c.dy * len + sy * wid * 0.5, c.az + c.dz * len + sz * wid * 0.5, hx, hy, hz, u1, t[1], c.ax, c.ay, c.az, tipWind, c.phase, depth, c.type);
  B.vert(c.ax + c.dx * len - sx * wid * 0.5, c.ay + c.dy * len - sy * wid * 0.5, c.az + c.dz * len - sz * wid * 0.5, hx, hy, hz, u0, t[1], c.ax, c.ay, c.az, tipWind, c.phase, depth, c.type);
  B.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
}

function cardQuads(B: Builder, sk: Skeleton, c: Card, allowCross: boolean, scale: number): void {
  quad(B, sk, c, c.nx, c.ny, c.nz, scale);
  if (c.cross && allowCross) {
    // second quad at 90° about the spray axis
    const nx = c.dy * c.nz - c.dz * c.ny, ny = c.dz * c.nx - c.dx * c.nz, nz = c.dx * c.ny - c.dy * c.nx;
    quad(B, sk, c, nx, ny, nz, scale);
  }
}

export function generateVariant(def: VariantDef): VariantGeo {
  const rng = new Rng(def.seed * 7919 + 13);
  const sk = new Skeleton(def, rng);
  const T = def.trunk;
  for (let sIdx = 0; sIdx < T.stems; sIdx++) {
    let dx = rng.sym(T.lean), dz = rng.sym(T.lean), px = 0, pz = 0;
    if (T.stems > 1) {
      const a = (sIdx / T.stems) * TAU + rng.sym(0.4);
      const tilt = Math.sin(T.spread * RAD) * rng.range(0.45, 1.15);
      dx = Math.cos(a) * tilt; dz = Math.sin(a) * tilt;
      px = Math.cos(a) * T.r * 1.6; pz = Math.sin(a) * T.r * 1.6;
    }
    const dl = Math.hypot(dx, 1, dz);
    const len = T.len * def.H * (T.stems > 1 ? rng.range(0.78, 1.08) : 1);
    // start below ground so trunks never float on slopes
    grow(sk, 0, px - (dx / dl) * 0.6, -0.6, pz - (dz / dl) * 0.6, dx / dl, 1 / dl, dz / dl, len + 0.6, T.r * (T.stems > 1 ? rng.range(0.75, 1.1) : 1), 0, rng.next());
  }

  // measured extents
  let top = 0, rad2 = 0, extR = 0, extTop = 0;
  const radii: number[] = [];
  for (const c of sk.cards) {
    const tx = c.ax + c.dx * c.len, ty = c.ay + c.dy * c.len, tz = c.az + c.dz * c.len;
    top = Math.max(top, ty, c.ay);
    radii.push(Math.hypot(tx, tz));
    const ls = def.card.leafScale;
    const ex = c.ax + c.dx * c.len * ls, ez = c.az + c.dz * c.len * ls;
    extR = Math.max(extR, Math.hypot(ex, ez) + c.wid * ls * 0.5);
    extTop = Math.max(extTop, c.ay + Math.max(0, c.dy) * c.len * ls + c.wid * ls * 0.35);
  }
  for (const b of sk.branches) for (let i = 0; i < b.nodes.length; i += 5) {
    top = Math.max(top, b.nodes[i + 1]);
    extR = Math.max(extR, Math.hypot(b.nodes[i], b.nodes[i + 2]) + b.nodes[i + 3]);
    extTop = Math.max(extTop, b.nodes[i + 1]);
  }
  radii.sort((a, b) => a - b);
  rad2 = radii.length ? radii[Math.floor(radii.length * 0.93)] : def.R;

  // LOD0: everything
  const B0 = new Builder();
  for (const b of sk.branches) {
    const s = def.lv[b.lv].sides[0];
    if (s >= 3) tube(B0, sk, b, s, 99);
  }
  for (const c of sk.cards) cardQuads(B0, sk, c, true, 1);
  const lod0 = B0.finish();

  // LOD1: [shadow tubes | shadow cards | other cards | tubes]
  const B1 = new Builder();
  for (const b of sk.branches) {
    if (b.lv <= 1 && def.lv[b.lv].sides[1] >= 3 && b.r0 > 0.035) tube(B1, sk, b, 3, 2);
  }
  const mainStart = B1.idx.length;
  const sorted = sk.cards.slice().sort((a, b) => a.pri - b.pri);
  const keep = def.kind === 4 ? 1 : 0.85;
  const shadowFrac = 0.3;
  let shadowCount = mainStart;
  let shadowDone = false;
  for (const c of sorted) {
    if (c.pri > keep) break;
    if (!shadowDone && c.pri > shadowFrac) { shadowCount = B1.idx.length; shadowDone = true; }
    // dropped sprays are compensated by a slightly larger footprint
    cardQuads(B1, sk, c, c.pri < 0.2, 1.12);
  }
  if (!shadowDone) shadowCount = B1.idx.length;
  for (const b of sk.branches) {
    const L = def.lv[b.lv];
    if (L.sides[1] >= 3) tube(B1, sk, b, L.sides[1], L.maxSeg1);
  }
  const lod1 = B1.finish();

  return { lod0, lod1, shadowCount, mainStart, height: top, radius: rad2, extentR: extR, extentTop: extTop };
}

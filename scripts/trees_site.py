#!/usr/bin/env python3
"""Gorge Town trees: where a trunk may stand, and the even thinning of the LiDAR-detected filler (used by trees_build.py).

Site rules (the same ground data the ground shader and `SurfaceTiles.classAt` use):
  - no trunk on asphalt / concrete / special paving / athletic surfaces / unpaved paths, and at least CLEAR m from the edge
    of any of them (ground/a_*.png, b_*.png signed-distance tiles, docs/WORLD_FORMAT.md "Ground surfaces")
  - none inside (or within BLD_CLEAR m of) a building footprint (buildings2.json; bridges / underground excluded)
  - none on a sports pitch or track (OSM pitches incl. natural grass ones, from the ground workstream's cached vectors)
A tree that breaks a rule slides to the nearest legal spot within a short radius (GPS error on surveyed trees, crown
peaks a little off the trunk), else it is dropped.

Thinning: only the detected crowns (the inventory is real, surveyed trees). Trees near a street edge (tree lawns: street
rows) are kept; the rest are thinned evenly, cell by cell, by a stable per-position hash (smaller crowns go first).
"""
import json, os
import numpy as np
from PIL import Image

import trees_lib as L

CLEAR = 0.8          # m from a trunk to the nearest paved / path / athletic edge
BLD_CLEAR = 0.5      # m from a trunk to a footprint
STREET_ROW = 3.9     # m: a detected tree this close to asphalt is a street tree (SDF range is 4 m)
CELL = 40.0          # m, thinning strata
GROUND = os.path.join(L.OUT, "ground")
CLASS_NAMES = ["asphalt", "concrete", "special", "athletic", "unpaved"]


class SurfaceSDF:
    """Signed distance (m, + inside) to each surface class at game (x, z), bilinear from the 0.5 m SDF tiles."""

    def __init__(self):
        m = json.load(open(os.path.join(GROUND, "manifest.json")))
        self.ts, self.px, self.range = float(m["tileSize"]), int(m["px"]), float(m["range"])
        self.tiles = {(int(round(t["minX"] / self.ts)), int(round(t["minZ"] / self.ts))): t for t in m["tiles"]}
        self.cache = {}

    def _tile(self, key):
        if key not in self.cache:
            t = self.tiles.get(key)
            if t is None:
                self.cache[key] = None
            else:
                a = np.asarray(Image.open(os.path.join(L.OUT, t["a"])).convert("RGB"))
                b = np.asarray(Image.open(os.path.join(L.OUT, t["b"])).convert("RGB"))
                # asphalt, concrete, special (a.RGB), athletic (b.R), unpaved (b.B); painted lines (b.G) sit on the others
                self.cache[key] = np.stack([a[..., 0], a[..., 1], a[..., 2], b[..., 0], b[..., 2]], -1)
        return self.cache[key]

    def sample(self, x, z):
        x = np.asarray(x, float); z = np.asarray(z, float)
        out = np.full((len(x), 5), -self.range, np.float32)
        ti = np.floor(x / self.ts).astype(int); tj = np.floor(z / self.ts).astype(int)
        res = self.ts / self.px
        for key in set(zip(ti.tolist(), tj.tolist())):
            sel = np.nonzero((ti == key[0]) & (tj == key[1]))[0]
            a = self._tile(key)
            if a is None:
                continue
            fx = (x[sel] - key[0] * self.ts) / res - 0.5; fz = (z[sel] - key[1] * self.ts) / res - 0.5
            c0 = np.clip(np.floor(fx).astype(int), 0, self.px - 2); r0 = np.clip(np.floor(fz).astype(int), 0, self.px - 2)
            wx = np.clip(fx - c0, 0, 1)[:, None]; wz = np.clip(fz - r0, 0, 1)[:, None]
            v = (a[r0, c0] * (1 - wx) * (1 - wz) + a[r0, c0 + 1] * wx * (1 - wz) + a[r0 + 1, c0] * (1 - wx) * wz
                 + a[r0 + 1, c0 + 1] * wx * wz)
            out[sel] = (v / 255.0 - 0.5) * 2 * self.range
        return out


class Site:
    def __init__(self):
        import pickle, shapely
        from shapely.geometry import Polygon
        from shapely.strtree import STRtree
        self.shapely = shapely
        self.sdf = SurfaceSDF()
        polys = []
        for b in json.load(open(os.path.join(L.OUT, "buildings2.json")))["buildings"]:
            if b.get("kind") in ("bridge", "underground"):
                continue
            try:
                p = Polygon(b["ring"], b.get("holes") or [])
                if not p.is_valid:
                    p = p.buffer(0)
            except Exception:  # noqa
                continue
            if not p.is_empty:
                polys.append(p)
        self.bld = STRtree(polys)
        vp = os.path.join(L.ROOT, "data", "cache", "gis", "build", "vectors.pkl")   # ground_vectors.build() cache
        pitches = pickle.load(open(vp, "rb"))["pitches_all"] if os.path.exists(vp) else []
        self.pitch = STRtree(pitches) if pitches else None
        L.log(f"site: {len(polys)} footprints, {len(pitches)} sports pitches / tracks")

    def check(self, x, z):
        """→ (ok mask, reason codes: 0 ok, 1 paved / path / athletic surface or too close to one, 2 building, 3 pitch;
        sdf distances (n, 5))."""
        x = np.asarray(x, float); z = np.asarray(z, float)
        d = self.sdf.sample(x, z)
        why = np.where(d.max(1) > -CLEAR, 1, 0)
        pts = self.shapely.points(np.column_stack([x, z]))
        hit = self.bld.query(pts, predicate="dwithin", distance=BLD_CLEAR)[0]
        why[np.unique(hit)] = np.where(why[np.unique(hit)] == 0, 2, why[np.unique(hit)])
        if self.pitch is not None:
            hit = np.unique(self.pitch.query(pts, predicate="intersects")[0])
            why[hit] = np.where(why[hit] == 0, 3, why[hit])
        return why == 0, why, d

    def settle(self, x, z, max_move, extra_ok=None, label="trees"):
        """Slide trunks that break a site rule to the nearest legal spot within max_move m. → (x, z, keep, moved, why)."""
        x = np.array(x, float); z = np.array(z, float)
        ok, why, _ = self.check(x, z)
        if extra_ok is not None:
            ok &= extra_ok(x, z)
        bad = np.nonzero(~ok)[0]
        moved = np.zeros(len(x), bool)
        todo = bad.copy()
        ang = np.arange(16) * (np.pi / 8)
        for r in np.arange(0.5, max_move + 1e-6, 0.5):
            if not len(todo):
                break
            ca = np.repeat(todo, 16); aa = np.tile(ang + r * 0.37, len(todo))   # ring offset per radius: no aligned spokes
            cx = x[ca] + r * np.cos(aa); cz = z[ca] + r * np.sin(aa)
            cok, _, cd = self.check(cx, cz)
            if extra_ok is not None:
                cok &= extra_ok(cx, cz)
            # among the legal candidates on this ring, the one deepest in the clear
            score = np.where(cok, -cd.max(1), -np.inf).reshape(len(todo), 16)
            best = score.argmax(1); found = np.isfinite(score[np.arange(len(todo)), best])
            k = todo[found]; bi = np.arange(len(todo))[found] * 16 + best[found]
            x[k] = cx[bi]; z[k] = cz[bi]; moved[k] = True
            todo = todo[~found]
        keep = ok | moved
        names = {1: "paved/path/athletic", 2: "building", 3: "sports pitch"}
        L.log(f"  {label}: {len(x)}; off-site {len(bad)} ("
              + ", ".join(f"{names[c]} {int((why[bad] == c).sum())}" for c in (1, 2, 3))
              + f"); moved ≤ {max_move} m {int(moved.sum())}, dropped {int((~keep).sum())}")
        return x, z, keep, moved, why


def thin_detected(x, z, h, near_street, frac):
    """Deterministic, spatially even thinning: keep ≈ frac of the non-street detected trees in every CELL m square."""
    n = len(x)
    keep = near_street.copy()
    seed = L.stable_seed(x, z).astype(np.float64)
    # smaller crowns go first (understorey), but a hash keeps it from being a hard height cut
    key = seed - 0.35 * np.clip(h / 30.0, 0, 1)
    ci = np.floor(x / CELL).astype(np.int64); cj = np.floor(z / CELL).astype(np.int64)
    cell = ci * 100003 + cj
    idx = np.nonzero(~near_street)[0]
    order = idx[np.lexsort((key[idx], cell[idx]))]
    cs = cell[order]
    starts = np.r_[0, np.nonzero(np.diff(cs))[0] + 1]; ends = np.r_[starts[1:], len(order)]
    for s, e in zip(starts, ends):
        m = e - s
        dither = float(L.stable_seed(np.array([float(cs[s] % 9973)]), np.array([float(cs[s] // 9973)]))[0])
        k = int(np.floor(frac * m + dither))
        keep[order[s:s + k]] = True
    return keep

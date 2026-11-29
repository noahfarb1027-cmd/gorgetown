#!/usr/bin/env python3
"""Gorge Town shells, stage 2: piecewise-planar roof meshes for every building.

  python3 scripts/shells_build.py                 # everything  (2 workers, ~15 min)
  python3 scripts/shells_build.py --only 2013,2010T[,osm123...]   # rebuild only these fac codes / ids, reuse the
                                                  # cached results of the rest (data/cache/shells/results.pkl)
  python3 scripts/shells_build.py --assemble      # just rewrite the output files from the cache

Inputs : data/raw/cu_buildings.geojson, data/raw/osm_buildings.geojson (shells_osm.py), data/cache/shells/pts_*.npz
         (shells_points.py), client/public/campus/terrain.*, ortho/campus.jpg, buildings.json (v1: bridge decks, flags),
         data/raw/facilities/<fac>.json.
Outputs: client/public/campus/buildings2.json, shells.pos.bin (float32 xyz), shells.idx.bin (uint32, local indices).
        Then run scripts/pack_campus.py: it re-derives the delivery encodings (shells.enc.bin, buildings2.enc.bin, …).

Method per building (local frame: x east, n north, y = NAVD88 - 230):
  1. LiDAR returns inside the footprint and > 2 m above the terrain, minus non-last returns of multi-return pulses
     (leaf-off canopy over roofs; this removed most tree-inflated house heights).  Tiny roofs with too few returns use
     all returns, capped at 3 m when only canopy is seen.
     Special cases: DOMES (Sibley) -> planar roof + least-squares sphere-cap facets; towers < 150 m2 whose returns peak
     at the centre and > 15 m above grade -> pyramid/spire fan; OVERRIDES (research notes) -> fixed heights / storeys,
     underground, height cap, coarser plane threshold.
  2. Plane segmentation: PCA normals (10-NN) -> seeded region growing (distance + normal test, connected on a 1 m
     grid, 3 refits).  Trees / clutter never form planes and are ignored.
  3. Label raster aligned with the footprint's dominant direction; unlabelled cells take the nearest plane; small
     components removed; 3x3 mode filter.  Near-horizontal planes are made exactly horizontal, pitched planes whose
     fall line is within 8 deg of a building axis are re-fitted exactly along that axis; like neighbours are merged.
  4. Between two planes that really intersect (crease), cells are re-assigned by the min (ridge) / max (valley) rule
     and the boundary becomes the exact plane-plane intersection line.  Other boundaries (height steps) are traced on
     the aligned raster and simplified.  All lines + the footprint ring are noded on a 1 cm grid and polygonised;
     faces vote for a plane; faces of one plane are merged -> one clean polygon per roof plane.
  5. Each polygon is triangulated (constrained Delaunay) at its plane's height; height steps between neighbouring
     polygons get vertical faces; the footprint boundary walk gives `rim`.
  Anything that fails or cannot be supported by the data -> flat roof at the robust height, flag "roof_fallback".

Index order inside a building: up-facing roof triangles first, then the vertical step faces (extra field roof.iw =
number of indices that belong to up-facing triangles).
"""
import json
import math
import os
import pickle
import re
import sys
import time
import traceback

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import shells_lib as L  # noqa: E402

GRID = 0.01  # xz precision of all output geometry (m)
TOL = 0.15  # plane inlier distance (m)
COSANG = math.cos(math.radians(32))
CR_DZ, CR_DIST, CR_PASS, FLAT_MERGE = 1.5, 1.25, 2, 0.6
AMIN_DIV, AMIN_LO, AMIN_HI = 100.0, 4.0, 10.0
RESULTS = os.path.join(L.SH, "results.pkl")
# Per-facility corrections from research notes (see data/raw/SOURCES.shells.md).
#   h: roof height above median grade (m);  floors: storeys (x 4 m);  cap: clip roof parts that rise > 3 m above the
#   building's main roof (neighbour merged into the footprint);  keep_kind: never re-class as "underground".
OVERRIDES = {
    "2631G": {"h": 14.0},              # Meinig Fieldhouse (2026), ~14 m
    "1037": {"h": 19.0},               # Atkinson Hall (2025), ~19 m
    "2044A": {"floors": 5},            # Computing & Information Science (2024)
    "3223": {"floors": 4},             # Hu Shih Hall (2022)
    "3225": {"floors": 4},             # McClintock Hall (2022)
    "3224": {"floors": 5},             # Ginsburg Hall (2022)
    "3222": {"floors": 5},             # Ganedago Hall (2021)
    "5326": {"h": 2.0, "keep_kind": True},  # Sage Substation: equipment in a sunken pit
    "2040B": {"h": 3.0},               # Big Red Barn shed under a tree canopy
    "2043": {"cap": True},
    "2013": {"amin": 3.0},             # Goldwin Smith: coarser plane threshold -> fewer slivers along the hips
    "2603B": {"amin": 3.0},            # Schoellkopf Crescent: one curved canopy, not dozens of facets             # Grumman Hall: Rhodes Hall overhang inside the footprint
    "2088": {"underground": True},     # Cornell Store: mostly underground
    "2047A": {"underground": True},    # Kroch Library: underground under the Arts Quad (returns are trees)
}
DOMES = {"2004"}  # Sibley Hall dome: sphere-cap facets instead of planes
WORDS = {"one": 1, "single": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
         "nine": 9, "ten": 10, "eleven": 11, "twelve": 12}


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ───────────────────────── context (per process) ─────────────────────────
class Ctx:
    def __init__(self):
        from PIL import Image
        Image.MAX_IMAGE_PIXELS = None
        self.terrain = L.Terrain()
        self.ps = L.PointStore()
        self.om = json.load(open(os.path.join(L.OUT, "ortho", "campus.json")))
        self.ortho = np.asarray(Image.open(os.path.join(L.OUT, "ortho", "campus.jpg")).convert("RGB"))
        v1 = json.load(open(os.path.join(L.OUT, "buildings.json")))["buildings"]
        self.v1 = {}
        for b in v1:
            self.v1.setdefault(int(b["id"]), []).append(b)
        self.fac = {}
        fd = os.path.join(L.RAW, "facilities")
        for fn in os.listdir(fd):
            if fn.endswith(".json"):
                try:
                    self.fac[fn[:-5]] = json.load(open(os.path.join(fd, fn)))
                except Exception:  # noqa
                    pass
        self.dem = L.DemStore()


CTX = None


def ctx():
    global CTX
    if CTX is None:
        CTX = Ctx()
    return CTX


# ───────────────────────── small helpers ─────────────────────────
def dominant_angle(poly):
    c = np.asarray(poly.exterior.coords)
    d = np.diff(c, axis=0)
    ln = np.hypot(d[:, 0], d[:, 1])
    a = np.arctan2(d[:, 1], d[:, 0])
    return math.atan2(float((ln * np.sin(4 * a)).sum()), float((ln * np.cos(4 * a)).sum())) / 4.0


def wpercentile(v, w, q):
    v = np.asarray(v, float)
    w = np.asarray(w, float)
    o = np.argsort(v)
    cw = np.cumsum(w[o])
    if cw[-1] <= 0:
        return float(np.median(v))
    return float(v[o][min(np.searchsorted(cw, q / 100.0 * cw[-1]), len(v) - 1)])


def mode3(lab):
    h, w = lab.shape
    p = np.pad(lab, 1, mode="edge")
    sh = [p[i:i + h, j:j + w] for i in range(3) for j in range(3)]
    best = lab.copy()
    bc = np.zeros(lab.shape, np.int8)
    for s in sh:
        bc += (s == lab)
    for s in sh:
        c = np.zeros(lab.shape, np.int8)
        for t in sh:
            c += (t == s)
        m = c > bc
        best[m] = s[m]
        bc[m] = c[m]
    return best


def fill_nearest(lab):
    from scipy import ndimage
    bad = lab < 0
    if not bad.any():
        return lab
    if bad.all():
        return None
    idx = ndimage.distance_transform_edt(bad, return_distances=False, return_indices=True)
    return lab[idx[0], idx[1]]


def drop_small(lab, min_cells):
    """Set connected components (4-conn) smaller than min_cells to -1."""
    from scipy import ndimage
    objs = ndimage.find_objects(lab + 1)
    out = lab.copy()
    for li, sl in enumerate(objs):
        if sl is None:
            continue
        sub = lab[sl] == li
        cl, n = ndimage.label(sub)
        if n == 0:
            continue
        sz = np.bincount(cl.ravel())
        small = np.flatnonzero(sz < min_cells)
        small = small[small > 0]
        if len(small):
            out[sl][np.isin(cl, small)] = -1
    return out


# ───────────────────────── plane segmentation ─────────────────────────
def segment(P, uv, amin, dens):
    """P [n,3] local (x, n, y); uv [n,2] building-frame coords. -> labels [n] (-1 none), planes [(a, b, c)]."""
    from scipy import ndimage
    from scipy.spatial import cKDTree
    n = len(P)
    k = min(10, n)
    tree = cKDTree(P)
    _, ii = tree.query(P, k=k)
    Q = P[ii]
    mu = Q.mean(1)
    X = Q - mu[:, None]
    C = np.einsum("nki,nkj->nij", X, X) / k
    w, v = np.linalg.eigh(C)
    nrm = v[:, :, 0]
    nrm = nrm * np.where(nrm[:, 2:3] < 0, -1.0, 1.0)
    resid = np.sqrt(np.maximum(w[:, 0], 0))
    cu = np.floor(uv[:, 0] - uv[:, 0].min()).astype(int) + 1
    cv = np.floor(uv[:, 1] - uv[:, 1].min()).astype(int) + 1
    W, H = cu.max() + 2, cv.max() + 2
    lab = -np.ones(n, int)
    tried = np.zeros(n, bool)
    order = np.argsort(resid)
    order = order[(resid[order] < 0.07) & (nrm[order, 2] > 0.17)]
    minpts = max(6, int(amin * dens * 0.5))
    planes = []
    fails = 0
    st = np.ones((3, 3), bool)
    un = np.arange(n)
    stale = 0
    for s in order:
        if lab[s] >= 0 or tried[s]:
            continue
        if stale:
            un = np.flatnonzero(lab < 0)
            stale = 0
        Pu, Nu = P[un], nrm[un]
        n0, p0 = nrm[s], mu[s]
        sel = None
        ok = False
        for _ in range(3):
            d = (Pu - p0) @ n0
            cand = (np.abs(d) < TOL) & (np.abs(Nu @ n0) > COSANG)
            g = np.zeros((H, W), bool)
            g[cv[un][cand], cu[un][cand]] = True
            lb, _n = ndimage.label(g, structure=st)
            sl = lb[cv[s], cu[s]]
            if sl == 0:
                ok = False
                break
            sel = cand & (lb[cv[un], cu[un]] == sl)
            m = int(sel.sum())
            if m < minpts:
                ok = False
                break
            Ps = Pu[sel]
            c0 = Ps.mean(0)
            ww, vv = np.linalg.eigh(np.cov((Ps - c0).T))
            n1 = vv[:, 0]
            if n1[2] < 0:
                n1 = -n1
            if n1[2] < 0.17:
                ok = False
                break
            n0, p0, ok = n1, c0, True
        if ok:
            ncell = len(np.unique(cv[un][sel].astype(np.int64) * W + cu[un][sel]))
            ok = ncell >= amin
        if not ok:
            tried[s] = True
            if sel is not None:
                tried[un[sel]] = True
            fails += 1
            if fails > 30:
                break
            continue
        fails = 0
        lab[un[sel]] = len(planes)
        stale = 1
        planes.append(None)
        if len(planes) >= 500:
            break
    out = []
    for i in range(len(planes)):
        out.append(fit_plane(P[lab == i]))
    return lab, out


def fit_plane(Ps):
    """Least-squares z = a x + b n + c (PCA for steep planes)."""
    c0 = Ps.mean(0)
    ww, vv = np.linalg.eigh(np.cov((Ps - c0).T))
    nv = vv[:, 0]
    if nv[2] < 0:
        nv = -nv
    nz = max(nv[2], 0.05)
    if nz > 0.5:
        A = np.column_stack([Ps[:, 0], Ps[:, 1], np.ones(len(Ps))])
        sol, *_ = np.linalg.lstsq(A, Ps[:, 2], rcond=None)
        r = Ps[:, 2] - A @ sol
        m = np.abs(r) < max(2.5 * np.std(r), 0.05)
        if m.sum() >= 3:
            sol, *_ = np.linalg.lstsq(A[m], Ps[m, 2], rcond=None)
        return [float(sol[0]), float(sol[1]), float(sol[2])]
    a, b = -nv[0] / nz, -nv[1] / nz
    return [float(a), float(b), float(c0[2] - a * c0[0] - b * c0[1])]


def regularise(pl, Ps, th):
    """Flatten near-horizontal planes; snap the fall line of pitched planes to the building axes."""
    a, b, c = pl
    g = math.hypot(a, b)
    if math.degrees(math.atan(g)) < 3.0:
        return [0.0, 0.0, float(np.median(Ps[:, 2]))]
    ct, stn = math.cos(th), math.sin(th)
    gu, gv = a * ct + b * stn, -a * stn + b * ct
    phi = math.degrees(math.atan2(gv, gu))
    near = round(phi / 90.0) * 90.0
    if abs(phi - near) < 8.0 and len(Ps) >= 6:
        ax = (math.cos(math.radians(near)), math.sin(math.radians(near)))  # in (u, v)
        dx, dn = ax[0] * ct - ax[1] * stn, ax[0] * stn + ax[1] * ct  # in (x, n)
        t = Ps[:, 0] * dx + Ps[:, 1] * dn
        A = np.column_stack([t, np.ones(len(t))])
        sol, *_ = np.linalg.lstsq(A, Ps[:, 2], rcond=None)
        r = Ps[:, 2] - A @ sol
        m = np.abs(r) < max(2.5 * np.std(r), 0.05)
        if m.sum() >= 3:
            sol, *_ = np.linalg.lstsq(A[m], Ps[m, 2], rcond=None)
        return [float(sol[0] * dx), float(sol[0] * dn), float(sol[1])]
    return [a, b, c]


# ───────────────────────── label raster -> clean polygons ─────────────────────────
class Frame:
    def __init__(self, poly, cell):
        c = poly.centroid
        self.cx, self.cy = c.x, c.y
        self.th = dominant_angle(poly)
        self.ct, self.st = math.cos(self.th), math.sin(self.th)
        xy = np.asarray(poly.exterior.coords)
        uv = self.to_uv(xy[:, 0], xy[:, 1])
        self.cell = cell
        pad = 2
        self.u0 = uv[:, 0].min() - pad * cell
        self.v0 = uv[:, 1].min() - pad * cell
        self.W = int(math.ceil((uv[:, 0].max() - self.u0) / cell)) + pad
        self.H = int(math.ceil((uv[:, 1].max() - self.v0) / cell)) + pad

    def to_uv(self, x, n):
        x = np.asarray(x) - self.cx
        n = np.asarray(n) - self.cy
        return np.column_stack([x * self.ct + n * self.st, -x * self.st + n * self.ct])

    def loc(self, u, v):
        """building-frame -> centred local (x, n)"""
        return u * self.ct - v * self.st, u * self.st + v * self.ct

    def centres(self):
        u = self.u0 + (np.arange(self.W) + 0.5) * self.cell
        v = self.v0 + (np.arange(self.H) + 0.5) * self.cell
        uu, vv = np.meshgrid(u, v)
        return self.loc(uu, vv)


def grid_edges(lab):
    """Cell edges between different labels: A, B (labels each side), n0, n1 (node coords [m,2] as (col,row)),
    ca, cb (cell (row,col) each side)."""
    r, c = np.nonzero(lab[:, :-1] != lab[:, 1:])
    r2, c2 = np.nonzero(lab[:-1, :] != lab[1:, :])
    A = np.concatenate([lab[r, c], lab[r2, c2]])
    B = np.concatenate([lab[r, c + 1], lab[r2 + 1, c2]])
    n0 = np.concatenate([np.column_stack([c + 1, r]), np.column_stack([c2, r2 + 1])])
    n1 = np.concatenate([np.column_stack([c + 1, r + 1]), np.column_stack([c2 + 1, r2 + 1])])
    ca = np.concatenate([np.column_stack([r, c]), np.column_stack([r2, c2])])
    cb = np.concatenate([np.column_stack([r, c + 1]), np.column_stack([r2 + 1, c2])])
    return A, B, n0, n1, ca, cb


def snap_runs(lab, crease_v, maxdev):
    """Straighten height-step boundaries that run along the raster columns: every run of vertical cell edges between
    the same two labels that stays within +-maxdev cells of its median column is moved onto that column."""
    diff = lab[:, :-1] != lab[:, 1:]
    if crease_v is not None:
        diff &= ~crease_v
    r, c = np.nonzero(diff)
    if not len(r):
        return
    X, Y = lab[r, c], lab[r, c + 1]
    open_, done = {}, []
    for i in range(len(r)):
        k = (int(X[i]), int(Y[i]))
        lst = open_.setdefault(k, [])
        best = None
        for ch in lst:
            if ch[0] == r[i] - 1 and abs(ch[1] - c[i]) <= 2 and (best is None or abs(ch[1] - c[i]) < abs(best[1] - c[i])):
                best = ch
        if best is None:
            best = [r[i], c[i], []]
            lst.append(best)
            if len(lst) > 6:
                keep = [ch for ch in lst if ch[0] >= r[i] - 1]
                done += [ch for ch in lst if ch[0] < r[i] - 1]
                lst[:] = keep
        best[0], best[1] = r[i], c[i]
        best[2].append(i)
    for lst in open_.values():
        done += lst
    for ch in done:
        ii = ch[2]
        if len(ii) < 3:
            continue
        cs = c[ii]
        cstar = int(round(float(np.median(cs))))
        if np.abs(cs - cstar).max() > maxdev:
            continue
        x, y = X[ii[0]], Y[ii[0]]
        for rr, cc in zip(r[ii], cs):
            if cc < cstar:
                seg = lab[rr, cc + 1:cstar + 1]
                seg[seg == y] = x
            elif cc > cstar:
                seg = lab[rr, cstar + 1:cc + 1]
                seg[seg == x] = y


def crease_masks(fr, planes, lab):
    A, B, n0, n1, ca, cb = grid_edges(lab)
    cv = np.zeros((lab.shape[0], lab.shape[1] - 1), bool)
    chh = np.zeros((lab.shape[0] - 1, lab.shape[1]), bool)
    if len(A):
        crease, _, _ = classify_edges(fr, planes, A, B, n0, n1)
        nv = int((lab[:, :-1] != lab[:, 1:]).sum())
        cv[ca[:nv, 0], ca[:nv, 1]] = crease[:nv]
        chh[ca[nv:, 0], ca[nv:, 1]] = crease[nv:]
    return cv, chh


def classify_edges(fr, planes, A, B, n0, n1):
    """-> crease mask, midpoints local (x, n)"""
    PA = planes[A]
    PB = planes[B]
    mu = fr.u0 + (n0[:, 0] + n1[:, 0]) * 0.5 * fr.cell
    mv = fr.v0 + (n0[:, 1] + n1[:, 1]) * 0.5 * fr.cell
    x, n = fr.loc(mu, mv)
    dz = (PA[:, 0] - PB[:, 0]) * x + (PA[:, 1] - PB[:, 1]) * n + (PA[:, 2] - PB[:, 2])
    g = np.hypot(PA[:, 0] - PB[:, 0], PA[:, 1] - PB[:, 1])
    crease = (g > 0.1) & (np.abs(dz) < CR_DZ) & (np.abs(dz) < CR_DIST * g)
    return crease, x, n


def roof_partition(poly, fr, lab, planes, inside):
    """lab: label raster (H, W) fully filled. planes: ndarray [k,3] in centred local coords.
    -> list of (label, shapely Polygon in absolute local coords), covering poly."""
    import shapely
    from scipy import ndimage
    K = len(planes)
    cell = fr.cell
    ptype = {}
    cxl, cnl = fr.centres()
    # ── crease refinement on the raster
    for _pass in range(CR_PASS):
        A, B, n0, n1, ca, cb = grid_edges(lab)
        if not len(A):
            break
        crease, _, _ = classify_edges(fr, planes, A, B, n0, n1)
        lo, hi = np.minimum(A, B), np.maximum(A, B)
        key = lo.astype(np.int64) * K + hi
        for kk in np.unique(key[crease]):
            m = crease & (key == kk)
            if m.sum() < 2:
                continue
            a, b = int(kk // K), int(kk % K)
            cells = np.vstack([ca[m], cb[m]])
            R = 3
            r0, r1 = max(cells[:, 0].min() - R, 0), min(cells[:, 0].max() + R + 1, fr.H)
            c0, c1 = max(cells[:, 1].min() - R, 0), min(cells[:, 1].max() + R + 1, fr.W)
            near = np.zeros((r1 - r0, c1 - c0), bool)
            near[cells[:, 0] - r0, cells[:, 1] - c0] = True
            near = ndimage.binary_dilation(near, iterations=R)
            Lw = lab[r0:r1, c0:c1]
            sel = near & ((Lw == a) | (Lw == b))
            xx, nn = cxl[r0:r1, c0:c1], cnl[r0:r1, c0:c1]
            za = planes[a, 0] * xx + planes[a, 1] * nn + planes[a, 2]
            zb = planes[b, 0] * xx + planes[b, 1] * nn + planes[b, 2]
            s = np.where(Lw == a, zb - za, za - zb)[sel].sum()
            ridge = bool(s > 0)
            ptype[(a, b)] = ridge
            cond = (za < zb) if ridge else (za > zb)
            Lw[sel] = np.where(cond, a, b)[sel]
        lab = fill_nearest(drop_small(lab, 4))
    # ── straighten height steps along the building axes
    md = max(1, int(round(1.0 / cell)))
    for _ in range(2):
        cv, _h = crease_masks(fr, planes, lab)
        snap_runs(lab, cv, md)
        _v, chh = crease_masks(fr, planes, lab)
        lt = np.ascontiguousarray(lab.T)
        snap_runs(lt, np.ascontiguousarray(chh.T), md)
        lab = np.ascontiguousarray(lt.T)
    lab = fill_nearest(drop_small(lab, 4))
    # ── linework
    A, B, n0, n1, ca, cb = grid_edges(lab)
    lines = [poly.boundary]
    if len(A):
        crease, mx, mn = classify_edges(fr, planes, A, B, n0, n1)
        lo, hi = np.minimum(A, B), np.maximum(A, B)
        key = lo.astype(np.int64) * K + hi
        for kk in np.unique(key[crease]):
            m = np.flatnonzero(crease & (key == kk))
            if len(m) < 2:
                crease[m] = False
                continue
            a, b = int(kk // K), int(kk % K)
            dg = planes[a, :2] - planes[b, :2]
            dc = planes[a, 2] - planes[b, 2]
            g2 = float(dg @ dg)
            p0 = -dc * dg / g2
            t = np.array([-dg[1], dg[0]]) / math.sqrt(g2)
            s = (mx[m] - p0[0]) * t[0] + (mn[m] - p0[1]) * t[1]
            ext = 2.0 * cell + 2.0
            e0 = p0 + t * (s.min() - ext)
            e1 = p0 + t * (s.max() + ext)
            lines.append(shapely.LineString([(e0[0] + fr.cx, e0[1] + fr.cy), (e1[0] + fr.cx, e1[1] + fr.cy)]))
            # connectors: run ends -> foot on the crease line
            nodes = np.vstack([n0[m], n1[m]])
            un, cnt = np.unique(nodes, axis=0, return_counts=True)
            for nd in un[cnt == 1]:
                x, n = fr.loc(fr.u0 + nd[0] * cell, fr.v0 + nd[1] * cell)
                sp = (x - p0[0]) * t[0] + (n - p0[1]) * t[1]
                f = p0 + t * sp
                if math.hypot(f[0] - x, f[1] - n) < 3.0:
                    lines.append(shapely.LineString([(x + fr.cx, n + fr.cy), (f[0] + fr.cx, f[1] + fr.cy)]))
        st = np.flatnonzero(~crease)
        if len(st):
            x0, y0 = fr.loc(fr.u0 + n0[st, 0] * cell, fr.v0 + n0[st, 1] * cell)
            x1, y1 = fr.loc(fr.u0 + n1[st, 0] * cell, fr.v0 + n1[st, 1] * cell)
            seg = np.stack([np.column_stack([x0 + fr.cx, y0 + fr.cy]), np.column_stack([x1 + fr.cx, y1 + fr.cy])], 1)
            ml = shapely.line_merge(shapely.multilinestrings([shapely.linestrings(seg)])[0])
            lines.append(shapely.simplify(ml, 0.75 * cell, preserve_topology=False))
    noded = shapely.union_all(lines, grid_size=GRID)
    faces = [f for f in shapely.get_parts(shapely.polygonize(shapely.get_parts(noded))) if f.area > 0]
    shapely.prepare(poly)
    reps = shapely.point_on_surface(faces)
    keep = shapely.contains(poly, reps)
    faces = [f for f, k_ in zip(faces, keep) if k_]
    reps = reps[keep]
    if not faces:
        raise RuntimeError("no faces")
    # ── vote
    F = len(faces)
    rr, cc = np.nonzero(inside)
    if len(rr) > 250000:
        sub = (rr % 2 == 0) & (cc % 2 == 0)
        rr, cc = rr[sub], cc[sub]
    pts = shapely.points(cxl[rr, cc] + fr.cx, cnl[rr, cc] + fr.cy)
    tree = shapely.STRtree(faces)
    qi, fi = tree.query(pts, predicate="within")
    votes = np.bincount(fi.astype(np.int64) * K + lab[rr[qi], cc[qi]], minlength=F * K).reshape(F, K)
    nv = votes.sum(1)
    flab = votes.argmax(1)
    rxy = shapely.get_coordinates(reps)
    ruv = fr.to_uv(rxy[:, 0], rxy[:, 1])
    for i in np.flatnonzero(nv < 4):
        c = int(np.clip((ruv[i, 0] - fr.u0) / cell, 0, fr.W - 1))
        r = int(np.clip((ruv[i, 1] - fr.v0) / cell, 0, fr.H - 1))
        cur = int(lab[r, c])
        cands = set(np.unique(lab[max(r - 1, 0):r + 2, max(c - 1, 0):c + 2]).tolist())
        x, n = rxy[i, 0] - fr.cx, rxy[i, 1] - fr.cy
        for _ in range(3):
            ch = False
            for m in cands:
                if m == cur:
                    continue
                rd = ptype.get((min(cur, m), max(cur, m)))
                if rd is None:
                    continue
                zc = planes[cur] @ (x, n, 1.0)
                zm = planes[m] @ (x, n, 1.0)
                if (zm < zc) if rd else (zm > zc):
                    cur, ch = m, True
            if not ch:
                break
        flab[i] = cur
    # ── merge faces by label
    parts = []
    for li in np.unique(flab):
        u = shapely.union_all([faces[i] for i in np.flatnonzero(flab == li)])
        for g in shapely.get_parts(u):
            if g.geom_type == "Polygon" and g.area > 0:
                parts.append([int(li), g])
    # absorb slivers into the neighbour with the longest shared boundary
    amin = max(1.0, 3 * cell * cell)
    if len(parts) > 1:
        small = [i for i, (_, g) in enumerate(parts) if g.area < amin or g.area / max(g.length, 1e-6) < 0.2]
        if small:
            tree = shapely.STRtree([g for _, g in parts])
            ss = set(small)
            ch = False
            for i in small:
                g = parts[i][1]
                best, bl = None, 0.0
                for j in tree.query(g):
                    if j == i or j in ss:
                        continue
                    ln = g.boundary.intersection(parts[j][1].boundary).length
                    if ln > bl:
                        best, bl = j, ln
                if best is not None:
                    parts[i][0] = parts[best][0]
                    ch = True
            if ch:
                merged = []
                for li in sorted({p[0] for p in parts}):
                    u = shapely.union_all([g for l_, g in parts if l_ == li])
                    for g in shapely.get_parts(u):
                        if g.geom_type == "Polygon" and g.area > 0:
                            merged.append([li, g])
                parts = merged
    return [(l_, g) for l_, g in parts]


# ───────────────────────── meshing ─────────────────────────
def kxy(p):
    return (int(round(p[0] * 100)), int(round(p[1] * 100)))


def build_mesh(poly, parts, planes, cx, cy):
    """parts [(label, Polygon abs local)], planes[label] = (a, b, c) centred at (cx, cy).
    -> pos [n,3] (x, n, y), idx_up [m,3], idx_wall [w,3], rim [[x,n,y]], holeRims, part areas."""
    import shapely
    from scipy.spatial import cKDTree
    from shapely.geometry import Polygon
    from shapely.geometry.polygon import orient

    def zof(li, p):
        a, b, c = planes[li]
        return round(float(a * (p[0] - cx) + b * (p[1] - cy) + c), 3)

    rings = []
    for pi, (li, pg) in enumerate(parts):
        pg = orient(pg, 1.0)
        rings.append((pi, 0, np.round(np.asarray(pg.exterior.coords)[:-1], 2)))
        for h in pg.interiors:
            rings.append((pi, 1, np.round(np.asarray(h.coords)[:-1], 2)))
    fr = [np.round(np.asarray(poly.exterior.coords)[:-1], 2)] + [np.round(np.asarray(h.coords)[:-1], 2) for h in poly.interiors]
    allv = np.vstack([r for _, _, r in rings] + fr)
    uniq = np.unique(np.round(allv * 100).astype(np.int64), axis=0) / 100.0
    tree = cKDTree(uniq)
    dens = []
    for pi, hole, r in rings:
        a = r
        b = np.roll(r, -1, 0)
        d = b - a
        ln = np.hypot(d[:, 0], d[:, 1])
        cand = tree.query_ball_point((a + b) / 2, ln / 2 + 0.004)
        out = []
        for i in range(len(a)):
            out.append(a[i])
            if len(cand[i]) > 2 and ln[i] > 0.015:
                q = uniq[cand[i]]
                rel = q - a[i]
                t = (rel @ d[i]) / ln[i]
                perp = np.abs(rel[:, 0] * d[i, 1] - rel[:, 1] * d[i, 0]) / ln[i]
                m = (t > 0.006) & (t < ln[i] - 0.006) & (perp < 0.004)
                if m.any():
                    qq, tt = q[m], t[m]
                    for j in np.argsort(tt):
                        out.append(qq[j])
        dens.append((pi, hole, np.array(out)))
    pos, tri_up, tri_wall = [], [], []
    E = {}
    vmap = {}
    areas = np.zeros(len(parts))
    for pi, (li, _) in enumerate(parts):
        ext = [r for p_, h, r in dens if p_ == pi and h == 0][0]
        holes = [r for p_, h, r in dens if p_ == pi and h == 1]
        pg = Polygon(ext, holes)
        for r in [ext] + holes:
            ks = [kxy(p) for p in r]
            for i in range(len(ks)):
                if ks[i] != ks[(i + 1) % len(ks)]:
                    E[(ks[i], ks[(i + 1) % len(ks)])] = pi
        tris = shapely.get_parts(shapely.constrained_delaunay_triangles(pg))
        if len(tris) == 0:
            continue
        tc = shapely.get_coordinates(tris).reshape(-1, 4, 2)[:, :3]
        ar = 0.5 * ((tc[:, 1, 0] - tc[:, 0, 0]) * (tc[:, 2, 1] - tc[:, 0, 1]) - (tc[:, 2, 0] - tc[:, 0, 0]) * (tc[:, 1, 1] - tc[:, 0, 1]))
        areas[pi] = np.abs(ar).sum()
        for t, a_ in zip(tc, ar):
            if abs(a_) < 1e-7:
                continue
            ids = []
            for p in (t if a_ > 0 else t[::-1]):
                k = (pi, kxy(p))
                if k not in vmap:
                    vmap[k] = len(pos)
                    pos.append((round(float(p[0]), 2), round(float(p[1]), 2), zof(li, p)))
                ids.append(vmap[k])
            tri_up.append(ids)
    if abs(areas.sum() - poly.area) > max(0.02 * poly.area, 0.5):
        raise RuntimeError(f"area mismatch {areas.sum():.1f} vs {poly.area:.1f}")
    # vertical step faces
    for (ka, kb), pi in E.items():
        tw = E.get((kb, ka))
        if tw is None or tw <= pi:
            continue
        la, lb = parts[pi][0], parts[tw][0]
        pa, pb = (ka[0] / 100.0, ka[1] / 100.0), (kb[0] / 100.0, kb[1] / 100.0)
        zaa, zab, zba, zbb = zof(la, pa), zof(la, pb), zof(lb, pa), zof(lb, pb)
        if max(abs(zaa - zba), abs(zab - zbb)) < 0.03:
            continue
        b0 = len(pos)
        pos += [(pa[0], pa[1], zaa), (pb[0], pb[1], zab), (pb[0], pb[1], zbb), (pa[0], pa[1], zba)]  # aA bA bB aB
        if (zaa + zab) >= (zba + zbb):
            cand = [(b0, b0 + 3, b0 + 2), (b0, b0 + 2, b0 + 1)]
        else:
            cand = [(b0, b0 + 2, b0 + 3), (b0, b0 + 1, b0 + 2)]
        if abs(zaa - zba) < 0.002:
            cand = [c for c in cand if not (b0 in c and b0 + 3 in c)]
        if abs(zab - zbb) < 0.002:
            cand = [c for c in cand if not (b0 + 1 in c and b0 + 2 in c)]
        tri_wall += cand
    # rim walk
    nxt = {}
    for (ka, kb), pi in E.items():
        if (kb, ka) not in E:
            nxt.setdefault(ka, []).append((kb, pi))

    def walk(start, line):
        out = []
        k = kxy(start)
        k0 = k
        for _ in range(len(E) + 2):
            if k not in nxt or not nxt[k]:
                raise RuntimeError(f"rim walk broken at {k} start {k0} n {len(out)} holes {len(fr)-1}")
            if len(nxt[k]) > 1:  # pinch (ring touches itself / a hole): stay on this ring
                j = int(np.argmin([line.distance(shapely.Point((k[0] + c_[0][0]) / 200.0, (k[1] + c_[0][1]) / 200.0)) for c_ in nxt[k]]))
                kb, pi = nxt[k].pop(j)
            else:
                kb, pi = nxt[k].pop()
            li = parts[pi][0]
            for kk in (k, kb):
                p = (kk[0] / 100.0, kk[1] / 100.0)
                q = [p[0], p[1], zof(li, p)]
                if not out or out[-1] != q:
                    out.append(q)
            k = kb
            if k == k0:
                break
        else:
            raise RuntimeError("rim walk open")
        if len(out) > 1 and out[0] == out[-1]:
            out.pop()
        return out

    rim = walk(fr[0][0], poly.exterior)
    hrims = [walk(h[0], hl) for h, hl in zip(fr[1:], poly.interiors)]
    return np.array(pos, np.float64), np.array(tri_up, np.int64).reshape(-1, 3), np.array(tri_wall, np.int64).reshape(-1, 3), rim, hrims, areas


def flat_mesh(poly, y):
    import shapely
    y = round(float(y), 3)
    tris = shapely.get_parts(shapely.constrained_delaunay_triangles(poly))
    tc = np.round(shapely.get_coordinates(tris).reshape(-1, 4, 2)[:, :3], 2)
    pos, vm, tri = [], {}, []
    for t in tc:
        a_ = (t[1, 0] - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[2, 0] - t[0, 0]) * (t[1, 1] - t[0, 1])
        if abs(a_) < 1e-7:
            continue
        ids = []
        for p in (t if a_ > 0 else t[::-1]):
            k = kxy(p)
            if k not in vm:
                vm[k] = len(pos)
                pos.append((float(p[0]), float(p[1]), y))
            ids.append(vm[k])
        tri.append(ids)
    rim = [[round(float(p[0]), 2), round(float(p[1]), 2), y] for p in np.asarray(poly.exterior.coords)[:-1]]
    hr = [[[round(float(p[0]), 2), round(float(p[1]), 2), y] for p in np.asarray(h.coords)[:-1]] for h in poly.interiors]
    return np.array(pos, np.float64), np.array(tri, np.int64).reshape(-1, 3), np.zeros((0, 3), np.int64), rim, hr


# ───────────────────────── per building ─────────────────────────
def planar_roof(poly, P, amin_scale=1.0):
    """-> (parts, planes ndarray, frame, label raster, inside mask) or raises."""
    import shapely
    area = poly.area
    cell = 0.5 if area < 2500 else (0.75 if area < 9000 else 1.0)
    fr = Frame(poly, cell)
    Pl = P - np.array([fr.cx, fr.cy, 0.0])
    uv = fr.to_uv(P[:, 0], P[:, 1])
    dens = len(P) / area
    amin = float(np.clip(area / AMIN_DIV, AMIN_LO, AMIN_HI)) * amin_scale
    lab, planes = segment(Pl, uv, amin, dens)
    if not planes:
        raise RuntimeError("no planes")
    K = len(planes)
    # label raster
    ci = np.clip(((uv[:, 0] - fr.u0) / cell).astype(int), 0, fr.W - 1)
    ri = np.clip(((uv[:, 1] - fr.v0) / cell).astype(int), 0, fr.H - 1)
    m = lab >= 0
    key = (ri[m].astype(np.int64) * fr.W + ci[m]) * K + lab[m]
    uk, cnt = np.unique(key, return_counts=True)
    o = np.argsort(cnt, kind="stable")
    G = -np.ones(fr.H * fr.W, int)
    G[uk[o] // K] = uk[o] % K
    G = G.reshape(fr.H, fr.W)
    cxl, cnl = fr.centres()
    inside = shapely.contains_xy(poly, cxl + fr.cx, cnl + fr.cy)
    mc = max(3, int(amin / (cell * cell)))
    # data support: where are there returns at all?
    from scipy import ndimage
    has = np.zeros((fr.H, fr.W), bool)
    has[ri, ci] = True
    dist = ndimage.distance_transform_edt(~has) * cell
    ninside = max(int(inside.sum()), 1)
    if (inside & (dist <= 1.0)).sum() < 0.4 * ninside:
        raise RuntimeError("low coverage")
    pseudo = set()
    planes = list(planes)
    el, ne = ndimage.label(inside & (dist > 2.5))
    if ne:
        C = ctx()
        for j, sl in enumerate(ndimage.find_objects(el)):
            mk = el[sl] == j + 1
            if mk.sum() * cell * cell < 12.0:
                continue
            zz = C.dem.sample("dsm", cxl[sl][mk] + fr.cx + L.E0, cnl[sl][mk] + fr.cy + L.N0) - L.Y_OFFSET
            if np.isfinite(zz).mean() < 0.5:
                continue
            pseudo.add(len(planes))
            planes.append([0.0, 0.0, float(np.nanmedian(zz))])
            G[sl][ndimage.binary_dilation(mk, iterations=max(1, int(1.5 / cell))) & (G[sl] < 0)] = len(planes) - 1
    K0, K = K, len(planes)
    G = fill_nearest(G)
    if G is None:
        raise RuntimeError("empty raster")
    G = mode3(G)
    G = fill_nearest(drop_small(G, mc))
    if G is None:
        raise RuntimeError("empty raster")
    # regularise planes + merge like neighbours
    planes = [regularise(planes[i], Pl[lab == i], fr.th) if i < K0 else planes[i] for i in range(K)]
    par = list(range(K))

    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i

    pa = np.array(planes)
    A, B, n0, n1, _, _ = grid_edges(G)
    if len(A):
        mu = fr.u0 + (n0[:, 0] + n1[:, 0]) * 0.5 * cell
        mv = fr.v0 + (n0[:, 1] + n1[:, 1]) * 0.5 * cell
        x, n = fr.loc(mu, mv)
        dz = np.abs((pa[A, 0] - pa[B, 0]) * x + (pa[A, 1] - pa[B, 1]) * n + (pa[A, 2] - pa[B, 2]))
        g = np.hypot(pa[A, 0] - pa[B, 0], pa[A, 1] - pa[B, 1])
        lo, hi = np.minimum(A, B), np.maximum(A, B)
        key = lo.astype(np.int64) * K + hi
        for kk in np.unique(key):
            mm = key == kk
            a, b = int(kk // K), int(kk % K)
            if a in pseudo or b in pseudo:
                continue
            flat2 = pa[a, 0] == 0 and pa[a, 1] == 0 and pa[b, 0] == 0 and pa[b, 1] == 0
            if (flat2 and abs(pa[a, 2] - pa[b, 2]) < FLAT_MERGE) or (g[mm][0] < 0.09 and np.median(dz[mm]) < 0.22):
                par[find(a)] = find(b)
    roots = sorted({find(i) for i in range(K)})
    if len(roots) < K:
        remap = {r: j for j, r in enumerate(roots)}
        lut = np.array([remap[find(i)] for i in range(K)])
        newp = []
        for r in roots:
            mem = [i for i in range(K) if find(i) == r]
            if len(mem) == 1:
                newp.append(planes[r])
            else:
                Ps = Pl[np.isin(lab, mem)]
                newp.append(regularise(fit_plane(Ps), Ps, fr.th))
        lab = np.where(lab >= 0, lut[np.maximum(lab, 0)], -1)
        G = lut[G]
        planes = newp
        pseudo = {remap[find(i)] for i in pseudo}
    planes = np.array(planes, float)
    parts = roof_partition(poly, fr, G.copy(), planes, inside)
    # support check: a plane may not be extrapolated far above / below the returns that define it
    zr = {}
    for i in range(len(planes)):
        if i not in pseudo:
            zz = Pl[lab == i, 2]
            if len(zz):
                zr[i] = (float(np.percentile(zz, 1)), float(np.percentile(zz, 99)))
    extra = []
    out = []
    for li, g in parts:
        if li in zr:
            xy = np.asarray(g.exterior.coords)
            zv = planes[li, 0] * (xy[:, 0] - fr.cx) + planes[li, 1] * (xy[:, 1] - fr.cy) + planes[li, 2]
            lo, hi_ = zr[li]
            if zv.max() > hi_ + 2.0 or zv.min() < lo - 2.0:
                c = g.representative_point()
                zc = planes[li, 0] * (c.x - fr.cx) + planes[li, 1] * (c.y - fr.cy) + planes[li, 2]
                extra.append([0.0, 0.0, float(np.clip(zc, lo, hi_))])
                out.append((len(planes) + len(extra) - 1, g))
                continue
        out.append((li, g))
    if extra:
        planes = np.vstack([planes, np.array(extra)])
    return out, planes, fr


def _tri_parts(tris, poly, zs):
    """tris: list of 3x2 abs local xy, zs: 3 heights each -> parts/planes (one plane per triangle), clipped to poly."""
    import shapely
    from shapely.geometry import Polygon
    parts, planes = [], []
    for t, z in zip(tris, zs):
        A = np.column_stack([t, np.ones(3)])
        try:
            pl = np.linalg.solve(A, z)
        except np.linalg.LinAlgError:
            continue
        g = shapely.set_precision(Polygon(t), GRID)
        if g.is_empty or g.area < 1e-4:
            continue
        g = shapely.set_precision(g.intersection(poly), GRID)
        for gg in shapely.get_parts(g):
            if gg.geom_type == "Polygon" and gg.area > 1e-4:
                parts.append((len(planes), gg))
        planes.append([float(pl[0]), float(pl[1]), float(pl[2])])
    return parts, planes


def tower_roof(poly, P):
    """Small tower with a pointed roof (spire / pyramid): fan of planes from the footprint ring to an apex.
    -> (parts, planes, centre, curved) or None when the returns do not show a peak near the centre."""
    import shapely
    if len(P) < 40:
        return None
    c = poly.centroid
    r = np.hypot(P[:, 0] - c.x, P[:, 1] - c.y)
    R = math.sqrt(poly.area / math.pi)
    d = shapely.distance(poly.exterior, shapely.points(P[:, 0], P[:, 1]))
    edge = P[d < 1.2, 2]
    core = P[r < 0.35 * R, 2]
    if len(edge) < 15 or len(core) < 5:
        return None
    ze = float(np.percentile(edge, 75))
    za = float(np.percentile(core, 98))
    if za - ze < max(4.0, 0.8 * R) or float(np.percentile(P[:, 2], 99.5)) - za > 1.5:
        return None
    gz = ctx().terrain.height(np.array([c.x]), np.array([-c.y]))[0]
    if za - gz < 15.0:  # a tower, not a house with a pyramid hip
        return None
    # the peak must really be central: highest returns lie near the centroid
    top = P[P[:, 2] > za - 1.0]
    if np.hypot(top[:, 0].mean() - c.x, top[:, 1].mean() - c.y) > 0.3 * R:
        return None
    if np.sqrt(np.linalg.eigvalsh(np.cov(top[:, :2].T)).max()) > 0.3 * R if len(top) > 3 else False:
        return None  # an elongated top is a ridge, not a point
    ring = np.round(np.asarray(poly.exterior.coords)[:-1], 2)
    ap = (round(c.x, 2), round(c.y, 2))
    tris = [np.array([ring[i], ring[(i + 1) % len(ring)], ap]) for i in range(len(ring))]
    zs = [np.array([ze, ze, za]) for _ in tris]
    if poly.interiors:
        return None
    parts, planes = _tri_parts(tris, poly, zs)
    return parts, np.array(planes), (0.0, 0.0), False


def dome_roof(poly, P):
    """Planar roof everywhere except a sphere-cap dome (least-squares sphere through the returns around the highest
    point) faceted as a polar triangle grid; the drum below becomes a vertical step."""
    import shapely
    from shapely.geometry import Polygon
    parts0, planes0, fr = planar_roof(poly, P, 1.0)
    planes0 = np.asarray(planes0, float)
    top = P[P[:, 2] > np.percentile(P[:, 2], 99.0)]
    cx, cy = float(np.median(top[:, 0])), float(np.median(top[:, 1]))
    rr = np.hypot(P[:, 0] - cx, P[:, 1] - cy)
    ring_z = float(np.median(P[(rr > 18) & (rr < 30), 2]))
    sel = (rr < 16) & (rr > 2.5) & (P[:, 2] > ring_z + 1.5)  # skip the lantern
    Q = P[sel]
    A = np.column_stack([2 * Q[:, 0], 2 * Q[:, 1], 2 * Q[:, 2], np.ones(len(Q))])
    bb = (Q ** 2).sum(1)
    for _ in range(3):
        sol, *_ = np.linalg.lstsq(A, bb, rcond=None)
        a, b_, c_, k = sol
        Rs = math.sqrt(k + a * a + b_ * b_ + c_ * c_)
        res = np.abs(np.sqrt(((Q - [a, b_, c_]) ** 2).sum(1)) - Rs)
        m = res < max(2.5 * np.median(res), 0.15)
        A, bb, Q = A[m], bb[m], Q[m]
    rb = float(np.percentile(np.hypot(Q[:, 0] - a, Q[:, 1] - b_), 97))
    zf = lambda rad: c_ + math.sqrt(max(Rs * Rs - rad * rad, 0.0))  # noqa: E731
    NS, NR = 32, 6
    rads = [rb * (1 - i / NR) for i in range(NR)]  # outer -> inner
    ang = [2 * math.pi * j / NS for j in range(NS)]
    pt = lambda rad, t: (round(a + rad * math.cos(t), 2), round(b_ + rad * math.sin(t), 2))  # noqa: E731
    tris, zs = [], []
    for i in range(NR):
        r0 = rads[i]
        r1 = rads[i + 1] if i + 1 < NR else 0.0
        for j in range(NS):
            t0, t1 = ang[j], ang[(j + 1) % NS]
            if r1 > 0:
                q = [pt(r0, t0), pt(r0, t1), pt(r1, t1), pt(r1, t0)]
                tris += [np.array([q[0], q[1], q[2]]), np.array([q[0], q[2], q[3]])]
                zs += [np.array([zf(r0), zf(r0), zf(r1)]), np.array([zf(r0), zf(r1), zf(r1)])]
            else:
                tris.append(np.array([pt(r0, t0), pt(r0, t1), (round(a, 2), round(b_, 2))]))
                zs.append(np.array([zf(r0), zf(r0), zf(0.0)]))
    disk = shapely.set_precision(Polygon([pt(rb, t) for t in ang]), GRID)
    dparts, dplanes = _tri_parts(tris, poly, zs)
    # outer planes are centred at (fr.cx, fr.cy): re-express them about (0, 0)
    out, planes = [], []
    for li, g in parts0:
        pa_, pb_, pc_ = planes0[li]
        g2 = shapely.set_precision(g.difference(disk), GRID)
        for gg in shapely.get_parts(g2):
            if gg.geom_type == "Polygon" and gg.area > 0.05:
                out.append((len(planes), gg))
                planes.append([pa_, pb_, pc_ - pa_ * fr.cx - pb_ * fr.cy])
    k0 = len(planes)
    out += [(li + k0, g) for li, g in dparts]
    planes += dplanes
    return out, np.array(planes), (0.0, 0.0), True


def cap_roof(parts, planes, areas, fr):
    """Parts that rise > 3 m above the area-weighted median roof height become flat at that height."""
    zc = []
    for li, g in parts:
        c = g.representative_point()
        zc.append(planes[li, 0] * (c.x - fr.cx) + planes[li, 1] * (c.y - fr.cy) + planes[li, 2])
    zc = np.array(zc)
    ar = np.array([g.area for _, g in parts])
    med = wpercentile(zc, ar, 50)
    planes = np.vstack([planes, [[0.0, 0.0, med]]])
    k = len(planes) - 1
    return [(k if z > med + 3.0 else li, g) for (li, g), z in zip(parts, zc)], planes


def classify(parts, planes, areas, curved=False):
    pit = np.degrees(np.arctan(np.hypot(planes[:, 0], planes[:, 1])))
    lab = np.array([l_ for l_, _ in parts])
    ar = np.asarray(areas, float)
    tot = ar.sum()
    pp = pit[lab]
    flat = ar[pp < 5].sum() / tot
    if flat > 0.7:
        return "flat", 0.0
    sl = pp >= 5
    pitch = wpercentile(pp[sl], ar[sl], 50)
    steep = ar[pp >= 55].sum() / tot
    # sloped area per plane label
    by = {}
    for l_, a_ in zip(lab[sl], ar[sl]):
        by[l_] = by.get(l_, 0) + a_
    sa = sum(by.values())
    major = [(l_, a_) for l_, a_ in by.items() if a_ >= 0.08 * sa]
    az = {l_: math.degrees(math.atan2(-planes[l_, 0], -planes[l_, 1])) % 360 for l_, _ in major}  # downslope bearing-ish
    if curved:
        return "dome", round(pitch, 1)
    if steep > 0.45 and tot < 500:
        return "spire", round(pitch, 1)
    if steep > 0.08 and flat + ar[(pp >= 5) & (pp < 35)].sum() / tot > 0.3 and steep < 0.6:
        return "mansard", round(pitch, 1)
    if len(major) == 1 and by[major[0][0]] > 0.75 * sa:
        return "shed", round(pitch, 1)
    major.sort(key=lambda t: -t[1])
    if len(major) >= 2:
        d = abs((az[major[0][0]] - az[major[1][0]] + 180) % 360 - 180)
        two = (major[0][1] + major[1][1]) / sa
        if d > 150 and two > 0.62:
            return "gable", round(pitch, 1)
        quad = {int(((a_ + 45) % 360) // 90) for a_ in az.values()}
        if len(quad) >= 3 and len(major) <= 6 and flat < 0.4:
            return "hip", round(pitch, 1)
    return "complex", round(pitch, 1)


def roof_colour(C, poly):
    import shapely
    om = C.om
    g = poly.buffer(-1.5)
    if g.is_empty or g.area < 6:
        g = poly
    minx, miny, maxx, maxy = g.bounds  # (x, n)
    c0, c1 = int(math.floor(minx - om["minX"])), int(math.ceil(maxx - om["minX"]))
    r0, r1 = int(math.floor(-maxy - om["minZ"])), int(math.ceil(-miny - om["minZ"]))
    c0, r0 = max(c0, 0), max(r0, 0)
    c1, r1 = min(c1, C.ortho.shape[1] - 1), min(r1, C.ortho.shape[0] - 1)
    if c1 <= c0 or r1 <= r0:
        return [128, 128, 128]
    cc, rr = np.meshgrid(np.arange(c0, c1 + 1), np.arange(r0, r1 + 1))
    m = shapely.contains_xy(g, om["minX"] + cc + 0.5, -(om["minZ"] + rr + 0.5))
    px = C.ortho[rr[m], cc[m]] if m.any() else C.ortho[(r0 + r1) // 2:(r0 + r1) // 2 + 1, (c0 + c1) // 2]
    return [int(v) for v in np.median(px.reshape(-1, 3), axis=0)]


def roof_mat(rgb, form, kind):
    r, g, b = rgb
    lum = 0.3 * r + 0.59 * g + 0.11 * b
    pitched = form not in ("flat", "none")
    if pitched and g > r + 10 and g >= b - 4 and lum > 95:
        return "copper_green"
    if pitched and r > g + 28 and r > b + 28:
        return "tile_red"
    if not pitched:
        return "membrane_light" if lum > 150 else ("membrane_dark" if lum < 85 else "gravel")
    if lum > 165:
        return "metal_standing_seam"
    return "slate" if kind == "cu" else "asphalt_shingle"


def est_height(C, meta, area_total):
    ov = OVERRIDES.get(meta.get("fac") or "", {})
    if "h" in ov:
        return float(ov["h"]), ov.get("floors") or max(1, int(round(ov["h"] / 4.0)))
    if "floors" in ov:
        return 4.0 * ov["floors"], int(ov["floors"])
    f = C.fac.get(meta.get("fac") or "", {})
    d = (f.get("description") or "").lower()
    floors = None
    m = re.search(r"\b(\d+|one|single|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[- ]?(?:and[- ]a[- ]half[- ])?stor(?:y|ey|ies)", d)
    if m:
        floors = int(m.group(1)) if m.group(1).isdigit() else WORDS[m.group(1)]
    src = "storeys in facility description"
    if floors is None:
        try:
            gsf = float(f.get("gsf") or 0) * 0.092903
        except ValueError:
            gsf = 0
        if gsf > 0 and area_total > 0:
            floors = int(np.clip(round(gsf / area_total), 1, 12))
            src = "gsf / footprint"
    if floors is None:
        if meta.get("osm_height"):
            return float(meta["osm_height"]), None
        if meta.get("osm_num_floors"):
            return 3.2 * float(meta["osm_num_floors"]) + 1.0, int(meta["osm_num_floors"])
        return (6.0 if area_total > 60 else 3.0), None
    return 4.0 * floors, floors


def process(item):
    meta, wkb, fac_area = item
    try:
        return _process(meta, wkb, fac_area)
    except Exception as e:  # noqa
        return {"id": meta["id"], "error": f"{type(e).__name__}: {e}\n{traceback.format_exc()[-600:]}"}


def _process(meta, wkb, fac_area):
    import shapely
    from shapely.geometry.polygon import orient
    C = ctx()
    pu = shapely.from_wkb(wkb)
    poly = shapely.transform(pu, lambda c: c - np.array([L.E0, L.N0]))
    poly = shapely.set_precision(poly, GRID)
    if poly.geom_type == "MultiPolygon":
        poly = max(poly.geoms, key=lambda g: g.area)
    if poly.is_empty or poly.geom_type != "Polygon" or poly.area < 2:
        return {"id": meta["id"], "skip": "degenerate footprint"}
    poly = orient(poly, 1.0)
    area = poly.area
    ring = np.round(np.asarray(poly.exterior.coords)[:-1], 2)
    grade = C.terrain.height(ring[:, 0], -ring[:, 1])
    base = float(grade.min())
    gmed = float(np.median(grade))
    flags = []
    kind = meta["kind"]
    fac = meta.get("fac")
    f = C.fac.get(fac or "", {})
    rec = {"id": meta["id"]}
    if fac:
        rec["fac"] = fac
    rec["name"] = meta.get("name")
    year = None
    m = re.search(r"(1[6-9]\d\d|20\d\d)", str(f.get("built") or ""))
    if m:
        year = int(m.group(1))
    v1 = None
    if meta["id"].startswith("cu"):
        oid = int(meta["id"][2:].split(".")[0])
        cands = C.v1.get(oid, [])
        if cands:
            c = poly.centroid
            v1 = min(cands, key=lambda b: abs(np.mean([p[0] for p in b["ring"]]) - c.x) + abs(np.mean([p[1] for p in b["ring"]]) + c.y))
    # points
    b = pu.bounds
    q = C.ps.query(b[0] - 0.5, b[1] - 0.5, b[2] + 0.5, b[3] + 0.5)
    x, n, y = q["x"] - L.E0, q["y"] - L.N0, q["z"].astype(np.float64) - L.Y_OFFSET
    ins = shapely.contains_xy(poly, x, n) if len(x) else np.zeros(0, bool)
    # tree filter: non-last returns of multi-return pulses are canopy (leaf-off 2020 flight) or eave edges -> drop
    keep = ~((q["nr"][ins] > 1) & (q["rn"][ins] < q["nr"][ins]))
    hag_all = (y[ins] - C.terrain.height(x[ins], -n[ins])) if ins.any() else np.zeros(0)
    x, n, y, nr = x[ins][keep], n[ins][keep], y[ins][keep], q["nr"][ins][keep]
    hag = y - C.terrain.height(x, -n) if len(x) else np.zeros(0)
    hi = hag > 2.0
    P = np.column_stack([x[hi], n[hi], y[hi]])
    parts = planes = None
    curved = False
    mode = "lidar"
    floors = None
    est = (v1 is not None and "not_in_2020_lidar" in (v1.get("flags") or [])) or (year is not None and year >= 2021)
    if kind == "bridge":
        mode = "bridge"
        deck = v1.get("deck") if v1 else None
        if deck is None:
            deck = float(np.median(y[hag > 0.5])) if (hag > 0.5).sum() > 5 else gmed + 0.3
        roof_y = float(deck)
    elif "h" in OVERRIDES.get(fac or "", {}) and not est:
        mode = "override"
        roof_y = (base if OVERRIDES[fac].get("keep_kind") else gmed) + OVERRIDES[fac]["h"]
        flags.append("height_override")
    elif est:
        mode = "est"
        hh, floors = est_height(C, meta, fac_area or area)
        roof_y = gmed + hh
        flags.append("height_estimated")
    elif len(P) < max(12, 0.15 * area):
        low = hag[hag > 0.3]
        hl = float(np.percentile(low, 75)) if len(low) > max(5, 0.1 * area) else 0.0
        if hl < 2.5:  # small roofs return split pulses (edge + ground): fall back to all returns, canopy-capped
            low = hag_all[hag_all > 0.3]
            hla = float(np.percentile(low, 75)) if len(low) > max(5, 0.1 * area) else 0.0
            hl = max(hl, min(hla, 3.0) if hla > 2.5 else hla)
        if kind == "osm" and hl < 2.0:
            mode = "est"
            hh, floors = est_height(C, meta, area)
            roof_y = gmed + hh
            flags.append("height_estimated")
        else:
            mode = "low"
            if area < 40 and hl > 4.0:  # sheds / kiosks under canopy: sparse returns are branches
                hl = 3.0
            roof_y = gmed + max(hl, 0.2)
    else:
        single = P[nr[hi] == 1]
        roof_y = float(np.median(single[:, 2] if len(single) > 20 else P[:, 2]))
        err = None
        special = None
        try:
            if fac in DOMES:
                special = dome_roof(poly, P)
            elif area < 150:
                special = tower_roof(poly, P)
        except Exception as e:  # noqa
            special, err = None, f"special: {type(e).__name__}: {e}"
        s0 = OVERRIDES.get(fac or "", {}).get("amin", 1.0)
        for scale in ((s0, 2.5 * s0, 6.0 * s0) if special is None else ()):
            try:
                parts, planes, fr = planar_roof(poly, P, scale)
                pos, tu, tw, rim, hrims, pareas = build_mesh(poly, parts, planes, fr.cx, fr.cy)
                if len(tu) + len(tw) > 3000:
                    parts = None
                    err = f"{len(tu) + len(tw)} triangles"
                    continue
                err = None
                break
            except Exception as e:  # noqa
                parts = None
                err = f"{type(e).__name__}: {e}"
                if "no planes" in err or "low coverage" in err:
                    break
        if special is not None:
            parts, planes, (cx_, cy_), curved = special
            pos, tu, tw, rim, hrims, pareas = build_mesh(poly, parts, planes, cx_, cy_)
        elif parts is not None and OVERRIDES.get(fac or "", {}).get("cap"):
            parts, planes = cap_roof(parts, planes, pareas, fr)
            pos, tu, tw, rim, hrims, pareas = build_mesh(poly, parts, planes, fr.cx, fr.cy)
        if parts is None:
            rec["_why"] = err
            if kind == "osm" and err and "low coverage" in err:
                mode = "est"
                hh, floors = est_height(C, meta, area)
                roof_y = gmed + hh
                flags.append("height_estimated")
            else:
                flags.append("roof_fallback")
    if parts is None:
        pos, tu, tw, rim, hrims = flat_mesh(poly, roof_y)
        form, pitch = ("none", 0.0) if mode in ("bridge", "low") or (mode == "override" and roof_y - base < 2.5) else ("flat", 0.0)
        ys = np.array([roof_y])
        wts = np.array([1.0])
    else:
        form, pitch = classify(parts, planes, pareas, curved)
        # area-weighted height statistics from the triangles
        t = pos[tu]
        wts = 0.5 * np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1]))
        ys = t[:, :, 2].mean(1)
    p90 = wpercentile(ys, wts, 90)
    top = max(wpercentile(ys, wts, 99), float(pos[:, 2].max()) if form == "spire" else -1e9)
    r = np.array(rim)
    seg = np.hypot(*(np.roll(r[:, :2], -1, 0) - r[:, :2]).T)
    eave = wpercentile((r[:, 2] + np.roll(r[:, 2], -1)) / 2, seg + 1e-9, 25)
    h = p90 - base
    if OVERRIDES.get(fac or "", {}).get("underground"):
        kind, form = "underground", "none"
    if kind != "bridge" and mode not in ("est", "override") and h < 2.5:
        kind = "underground" if kind in ("cu", "outline") else kind
        if kind == "underground":
            form = "none"
    rgb = roof_colour(C, poly)
    rec.update({
        "kind": kind,
        "ring": [[float(p[0]), round(float(-p[1]), 2)] for p in ring],
        "grade": [round(float(g), 2) for g in grade],
        "base": round(base, 2), "h": round(float(h), 2), "top": round(float(top), 2), "eave": round(float(eave), 2),
        "rim": [[p[0], round(-p[1], 2), p[2]] for p in rim],
    })
    if poly.interiors:
        rec["holes"] = [[[float(p[0]), round(float(-p[1]), 2)] for p in np.round(np.asarray(hh_.coords)[:-1], 2)] for hh_ in poly.interiors]
        rec["holeRims"] = [[[p[0], round(-p[1], 2), p[2]] for p in hr] for hr in hrims]
    rec["roof"] = {"form": form, "pitch": pitch, "color": "#%02x%02x%02x" % tuple(rgb), "mat": roof_mat(rgb, form, meta["kind"])}
    if mode == "bridge":
        rec["deck"] = round(roof_y, 2)
    if year:
        rec["year"] = year
    try:
        if f.get("gsf"):
            rec["gsf"] = int(float(f["gsf"]))
    except ValueError:
        pass
    if floors:
        rec["floors"] = int(floors)
    if v1 and v1.get("flags"):
        flags += [fl for fl in v1["flags"] if fl in ("deck_from_dsm", "not_in_2020_lidar")]
    if flags:
        rec["flags"] = flags
    P3 = np.column_stack([pos[:, 0], pos[:, 2], -pos[:, 1]]).astype(np.float32)
    idx = np.vstack([tu, tw]).astype(np.uint32)
    return {"id": meta["id"], "rec": rec, "pos": P3, "idx": idx, "iw": int(len(tu) * 3),
            "nplanes": 0 if parts is None else len({l_ for l_, _ in parts})}


# ───────────────────────── driver ─────────────────────────
def all_items():
    import shapely
    cu = L.load_cu_polys()
    osm = L.load_osm_polys()
    fa = {}
    for m, p in cu:
        if m["fac"]:
            fa[m["fac"]] = fa.get(m["fac"], 0) + p.area
    return [(m, shapely.to_wkb(p), fa.get(m.get("fac"))) for m, p in cu + osm]


def assemble(res, order):
    recs, pos, idx = [], [], []
    v0 = i0 = 0
    errs = 0
    for bid in order:
        r = res.get(bid)
        if r is None or "rec" not in r:
            errs += r is not None and "error" in r
            continue
        rec = dict(r["rec"])
        rec.pop("_why", None)
        rec["roof"] = dict(rec["roof"], v0=v0, vn=len(r["pos"]), i0=i0, **{"in": int(r["idx"].size)}, iw=r["iw"])
        v0 += len(r["pos"])
        i0 += int(r["idx"].size)
        pos.append(r["pos"])
        idx.append(r["idx"].ravel())
        recs.append(rec)
    out = {"version": 2,
           "origin": {"lon": L.LON0, "lat": L.LAT0, "yOffset": L.Y_OFFSET, "utmE": L.E0, "utmN": L.N0},
           "source": "Cornell Facilities GIS CU Buildings; OpenStreetMap contributors (ODbL) via Overture Maps; "
                     "NYSGPO Central Finger Lakes 2020 LiDAR; NYS ITS orthoimagery. Built by scripts/shells_build.py",
           "buildings": recs}
    with open(os.path.join(L.OUT, "buildings2.json"), "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    np.concatenate(pos).astype("<f4").tofile(os.path.join(L.OUT, "shells.pos.bin"))
    np.concatenate(idx).astype("<u4").tofile(os.path.join(L.OUT, "shells.idx.bin"))
    log(f"wrote {len(recs)} buildings, {v0:,} vertices, {i0 // 3:,} triangles ({errs} errors)")
    return recs


def report(res, order):
    from collections import Counter
    recs = [res[b] for b in order if b in res and "rec" in res[b]]
    print("kind:", dict(Counter(r["rec"]["kind"] for r in recs)))
    print("form:", dict(Counter(r["rec"]["roof"]["form"] for r in recs)))
    tr = np.array([r["idx"].size // 3 for r in recs])
    print(f"triangles: total {tr.sum():,} median {int(np.median(tr))} p90 {int(np.percentile(tr, 90))} "
          f"p99 {int(np.percentile(tr, 99))} max {tr.max()}  (>400: {(tr > 400).sum()}, >3000: {(tr > 3000).sum()})")
    fl = Counter(f for r in recs for f in r["rec"].get("flags", []))
    print("flags:", dict(fl))
    why = Counter()
    for r in recs:
        if "roof_fallback" in r["rec"].get("flags", []):
            why[(r["rec"]["kind"], re.sub(r"[\d.]+", "#", (r["rec"].get("_why") or "?"))[:60])] += 1
    print("fallback reasons:", dict(why))
    bad = [(b, res[b].get("error") or res[b].get("skip")) for b in order if b in res and "rec" not in res[b]]
    print("errors/skips:", len(bad), bad[:5])


def main():
    only = None
    if "--only" in sys.argv:
        only = set(sys.argv[sys.argv.index("--only") + 1].split(","))
    items = all_items()
    order = [it[0]["id"] for it in items]
    res = {}
    if (only or "--assemble" in sys.argv) and os.path.exists(RESULTS):
        res = pickle.load(open(RESULTS, "rb"))
    todo = items
    if "--assemble" in sys.argv:
        todo = []
    elif only:
        todo = [it for it in items if it[0]["id"] in only or (it[0].get("fac") in only)]
    log(f"{len(items)} footprints, building {len(todo)}")
    if len(todo) > 40:
        import multiprocessing as mp
        # big buildings first so the pool stays balanced
        with mp.Pool(2) as pool:
            for i, r in enumerate(pool.imap_unordered(process, todo, chunksize=8)):
                res[r["id"]] = r
                if i % 500 == 0:
                    log(f"  {i}/{len(todo)}")
    else:
        for it in todo:
            t = time.time()
            r = process(it)
            res[r["id"]] = r
            if "rec" in r:
                rc = r["rec"]
                log(f"  {r['id']} {rc.get('fac')} {rc['name']}: {rc['kind']} {rc['roof']['form']} pitch {rc['roof']['pitch']} "
                    f"h {rc['h']} planes {r['nplanes']} tris {r['idx'].size // 3} {rc.get('flags', '')} {rc.get('_why', '')} {time.time() - t:.1f}s")
            else:
                log("  ", r)
    pickle.dump(res, open(RESULTS, "wb"))
    assemble(res, order)
    report(res, order)


if __name__ == "__main__":
    main()

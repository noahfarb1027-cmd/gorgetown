#!/usr/bin/env python3
"""Gorge Town trees, stage 2: inventory + LiDAR crown detection → client/public/campus/trees.bin / trees.json.

  python3 scripts/trees_fetch.py     # Cornell GIS layers + NYS ortho tiles      (cached)
  python3 scripts/trees_lidar.py     # per-cell LiDAR return statistics          (cached)
  python3 scripts/trees_build.py     # this file, ~1–2 min, single thread

1. Canopy height model  chm = dsm − dtm  on the 1 m LiDAR mosaic; a cell is *vegetation* when the pulses split there
   (multi-return fraction), which is what separates crowns from roofs; campus footprints (+2 m) are masked as well.
2. Inventory trees (Cornell Tree Inventory 2024, + Village of Cayuga Heights street trees): exact position, species →
   kind, height = canopy model around the point (bounded by DBH allometry), crown = inventory spread or CHM profile.
3. Everything else: smoothed local maxima of the masked CHM with a height-dependent window (≥ 4 m), minus crowns that an
   inventory tree explains, minus trunks on asphalt / athletic fields / water (ground preview classes).
   Site rules for every trunk (scripts/trees_site.py): ≥ 0.8 m off asphalt / concrete / pavers / paths / athletic surfaces
   (the SDF ground tiles), out of building footprints and sports pitches; off-site trunks slide a little or are dropped.
   Then the detected crowns (not the surveyed inventory, not street rows) are thinned evenly to DETECTED_KEEP.
4. Evergreen vs. bare: logistic model on leaf-off ortho (RGB + colour-infrared) and LiDAR penetration, trained on the
   inventory trees (labels = genus).
Record: Float32 × 8  x, z, groundY, height, crownRadius, kind, speciesIndex|−1, seed.
"""
import json, os, sys
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import trees_lib as L
import trees_site as TS
from trees_lib import log

MAX_TREES = 70000
H_MIN, H_MAX = 4.0, 40.0
ASPHALT, ATHLETIC, WATER = (0x3d, 0x3f, 0x42), (0x3f, 0x8f, 0x55), (0x3b, 0x6e, 0x8f)
KIND_RGB = [(60, 220, 60), (0, 110, 255), (255, 80, 200), (255, 220, 0), (255, 140, 0)]
Image.MAX_IMAGE_PIXELS = None


# ───────────────────────────────────────── rasters ─────────────────────────────────────────
def load_ortho(G, tag):
    out = np.zeros((G.H, G.W, 3), np.uint8)
    import glob
    for mp in sorted(glob.glob(os.path.join(L.CACHE, f"ortho_{tag}_*.json"))):
        m = json.load(open(mp))
        a = np.asarray(Image.open(mp[:-5] + ".jpg").convert("RGB"))
        c = int(round(m["e0"] - G.X0)); r = int(round(G.Y1 - m["n1"]))
        r0, c0 = max(0, -r), max(0, -c)
        r1, c1 = min(a.shape[0], G.H - r), min(a.shape[1], G.W - c)
        if r1 > r0 and c1 > c0:
            out[r + r0:r + r1, c + c0:c + c1] = a[r0:r1, c0:c1]
    return out


def building_mask(G, buf=2.0):
    p2 = os.path.join(L.OUT, "buildings2.json")   # v2 includes ~4k non-Cornell (OSM) footprints
    b = json.load(open(p2 if os.path.exists(p2) else os.path.join(L.OUT, "buildings.json")))["buildings"]
    polys = []
    for x in b:
        for ring_key in ("ring",):
            rg = np.asarray(x[ring_key], float)
            polys.append((np.column_stack([rg[:, 0] + G.E0, G.N0 - rg[:, 1]]), []))
    m = L.raster_polys(G, polys).astype(bool)
    return ndi.binary_dilation(m, structure=L.disk(buf))


def ground_classes(G):
    """bad-ground mask on the grid from the 2 m class-colour preview (asphalt / athletic / water)."""
    im = np.asarray(Image.open(os.path.join(L.OUT, "ground", "preview_full.png")).convert("RGB")).astype(np.int16)
    bad = np.zeros(im.shape[:2], np.uint8)
    for i, col in enumerate((ASPHALT, ATHLETIC, WATER)):
        d = np.abs(im - np.array(col, np.int16)).sum(2)
        bad[d < 14] = i + 1
    rows = np.arange(G.H); cols = np.arange(G.W)
    pi = np.floor((G.z_of(rows + 0.5) - L.GZ0) / 2.0).astype(int)
    pj = np.floor((G.x_of(cols + 0.5) - L.GX0) / 2.0).astype(int)
    ok_r = (pi >= 0) & (pi < bad.shape[0]); ok_c = (pj >= 0) & (pj < bad.shape[1])
    out = np.full((G.H, G.W), 255, np.uint8)                     # 255 = outside the playable extent
    out[np.ix_(ok_r, ok_c)] = bad[np.ix_(pi[ok_r], pj[ok_c])]
    return out


def sample(a, r, c):
    return a[np.clip(np.round(r).astype(int), 0, a.shape[0] - 1), np.clip(np.round(c).astype(int), 0, a.shape[1] - 1)]


def disk_max(a, r, c, radius):
    """max of raster a in a disk around each (row, col) point."""
    dy, dx = L.disk_offsets(radius)
    ri = np.round(r).astype(int)[:, None] + dy[None]; ci = np.round(c).astype(int)[:, None] + dx[None]
    ok = (ri >= 0) & (ri < a.shape[0]) & (ci >= 0) & (ci < a.shape[1])
    v = np.where(ok, a[np.clip(ri, 0, a.shape[0] - 1), np.clip(ci, 0, a.shape[1] - 1)], 0)
    return v.max(1)


def crown_profile(chm, r, c, h, rmax=12):
    """median over 16 directions of the distance at which the canopy drops below 40 % of the tree height."""
    n = len(r)
    ang = np.arange(16) * (np.pi / 8)
    res = np.full((n, 16), float(rmax))
    done = np.zeros((n, 16), bool)
    for d in np.arange(1.0, rmax + 0.1, 1.0):
        rr = r[:, None] + d * np.sin(ang)[None]; cc = c[:, None] + d * np.cos(ang)[None]
        v = sample(chm, rr, cc)
        end = (v < 0.4 * h[:, None]) & ~done
        res[end] = d - 0.5
        done |= end
    return np.median(res, 1)


def allometric_height(dbh_in, kind):
    d = np.asarray(dbh_in, float) * 2.54
    h = 1.3 + 35.0 * (1 - np.exp(-0.02 * d))
    f = np.where(np.isin(kind, (L.KIND_ORNAMENTAL, L.KIND_SHRUB)), 0.6, 1.0)
    return h * f


# ───────────────────────────────────────── inventory ─────────────────────────────────────────
def latest(p, keys):
    for k in keys:
        v = L.fnum(p.get(k))
        if v > 0:
            return v
    return 0.0


def load_inventory(G):
    rows = []
    f = L.fwd()
    cu = json.load(open(os.path.join(L.RAW, "cu_trees_2024.geojson")))["features"]
    for ft in cu:
        g = ft.get("geometry"); p = ft["properties"]
        if not g:
            continue
        e, n = f.transform(*g["coordinates"][:2])
        sp, genus, cult = L.norm_species(p.get("Botanic"), p.get("Genus") or "")
        kind, ever = L.kind_of(sp, genus, cult, p.get("Common") or "")
        dbh = latest(p, ["DBH_2025", "DBH_2024", "DBH_2023", "DBH_2022", "DBH_2021", "DBH", "DBH_2019", "DBH_2018", "DBH_2016",
                         "DBH_2014", "DBH_2012", "DBH_2009", "DBH_2008"])
        spr = latest(p, ["SPRD_2025", "SPRD_2024", "SPRD_2023", "Spread_2022", "SPRD_2021", "Spread_202", "Spread"])
        planted = L.fnum(p.get("YearPlanted"))
        rows.append((e, n, sp, kind, ever, dbh, spr, planted, 0, p.get("OBJECTID", 0)))
    n_cu = len(rows)
    ch_path = os.path.join(L.RAW, "cayuga_heights_trees.geojson")
    if os.path.exists(ch_path):
        for ft in json.load(open(ch_path))["features"]:
            g = ft.get("geometry"); p = ft["properties"]
            if not g:
                continue
            e, n = f.transform(*g["coordinates"][:2])
            sp, genus, cult = L.norm_species(p.get("BotanicNam"), p.get("Genus") or "")
            if sp is None or (p.get("CommonName") or "").lower().startswith(("vacant", "stump")) or "stump" in (p.get("BotanicNam") or "").lower():
                continue
            kind, ever = L.kind_of(sp, genus, cult, p.get("CommonName") or "")
            rows.append((e, n, sp, kind, ever, L.fnum(p.get("DBH")), 0.0, 0.0, 1, p.get("OBJECTID", 0)))
    log(f"inventory: Cornell {n_cu}, Cayuga Heights {len(rows) - n_cu}")
    E = np.array([r[0] for r in rows]); N = np.array([r[1] for r in rows])
    x = E - G.E0; z = G.N0 - N
    keep = (x > L.GX0 + 1) & (x < L.GX1 - 1) & (z > L.GZ0 + 1) & (z < L.GZ1 - 1)
    # de-duplicate coincident points (same stem entered twice): keep the highest OBJECTID of the Cornell layer
    order = np.lexsort((-np.array([r[9] for r in rows]), np.array([r[8] for r in rows])))
    seen = set(); uniq = np.zeros(len(rows), bool)
    for i in order:
        if not keep[i]:
            continue
        k = (int(round(x[i] * 2)), int(round(z[i] * 2)))
        if k in seen:
            continue
        seen.add(k); uniq[i] = True
    idx = np.nonzero(uniq)[0]
    log(f"  in extent {int(keep.sum())}, after de-duplication {len(idx)}")
    return dict(x=x[idx], z=z[idx], species=[rows[i][2] for i in idx], kind=np.array([rows[i][3] for i in idx]),
                ever=np.array([rows[i][4] for i in idx]), dbh=np.array([rows[i][5] for i in idx]),
                spread=np.array([rows[i][6] for i in idx]), planted=np.array([rows[i][7] for i in idx]),
                src=np.array([rows[i][8] for i in idx]))


# ───────────────────────────────────────── classifier ─────────────────────────────────────────
def fit_logistic(X, y, iters=800, lr=0.3, l2=1e-3):
    mu, sd = X.mean(0), X.std(0) + 1e-6
    Z = (X - mu) / sd
    w = np.zeros(Z.shape[1]); b = 0.0
    wt = np.where(y > 0, 0.5 / max(y.mean(), 1e-3), 0.5 / max(1 - y.mean(), 1e-3))        # balance classes
    for _ in range(iters):
        p = 1 / (1 + np.exp(-(Z @ w + b)))
        g = (p - y) * wt
        w -= lr * (Z.T @ g / len(y) + l2 * w); b -= lr * g.mean()
    return mu, sd, w, b


def predict(model, X):
    mu, sd, w, b = model
    return 1 / (1 + np.exp(-(((X - mu) / sd) @ w + b)))


# ───────────────────────────────────────── preview ─────────────────────────────────────────
def render_preview(G, rgb, T, bbox_ll, mpp, path, labels=True):
    f = L.fwd()
    e0, n0 = f.transform(bbox_ll[0], bbox_ll[1]); e1, n1 = f.transform(bbox_ll[2], bbox_ll[3])
    c0, c1 = int(e0 - G.X0), int(e1 - G.X0); r0, r1 = int(G.Y1 - n1), int(G.Y1 - n0)
    c0, r0 = max(c0, 0), max(r0, 0); c1, r1 = min(c1, G.W), min(r1, G.H)
    s = 1.0 / mpp
    im = Image.fromarray(rgb[r0:r1, c0:c1] if s >= 1 else (rgb[r0:r1, c0:c1] * 0.45).astype(np.uint8)).resize((int((c1 - c0) * s), int((r1 - r0) * s)), Image.BICUBIC)
    d = ImageDraw.Draw(im)
    col = (G.col(T["x"]) - c0) * s; row = (G.row(T["z"]) - r0) * s
    ok = (col > -20) & (col < im.size[0] + 20) & (row > -20) & (row < im.size[1] + 20)
    for i in np.nonzero(ok)[0]:
        k = int(T["kind"][i]); rad = T["r"][i] * s; cx, cy = col[i], row[i]
        if s >= 1:
            d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], outline=KIND_RGB[k], width=2 if T["inv"][i] else 1)
            if T["inv"][i]:
                d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=(255, 255, 255))
            else:
                d.point([(cx, cy), (cx + 1, cy), (cx, cy + 1), (cx + 1, cy + 1)], fill=(0, 0, 0))
        else:
            d.rectangle([cx - 1, cy - 1, cx, cy], fill=KIND_RGB[k])
    im.save(path)
    log(f"  preview {os.path.relpath(path, L.ROOT)} {im.size}")


# ───────────────────────────────────────── main ─────────────────────────────────────────
def main():
    G = L.Grid(margin=30)
    log(f"grid {G.W} x {G.H}")
    dtm = L.fill_holes(G.dtm)
    dsm = np.where(np.isfinite(G.dsm), G.dsm, dtm)
    chm = np.clip(dsm - dtm, 0, 60).astype(np.float32)
    bld = building_mask(G, 2.0)
    ground = ground_classes(G)

    # vegetation evidence: share of returns that come from split pulses, 5×5 window
    U = lambda a: ndi.uniform_filter(a.astype(np.float32), 5)
    split = (U(G.nfm) + U(G.nsub)) / (U(G.nf) + U(G.nsub) + 0.04)
    pen = U(G.nsub) / (U(G.nf) + 0.04)                               # under-canopy returns per first return
    inten = U(G.isum) / (U(G.nf) + 0.04)
    cir = load_ortho(G, "cir")
    c0, c1 = cir[..., 0].astype(np.float32), cir[..., 1].astype(np.float32)
    ndvi5 = ndi.uniform_filter((c0 - c1) / (c0 + c1 + 1), 5)
    has_img = ndi.uniform_filter((c0 + c1 > 0).astype(np.float32), 5) > 0.99
    # crowns split pulses (roofs: median 0.06, trees: p3 0.68) and are not grey in leaf-off CIR (roofs: NDVI ≈ 0.06)
    veg = (split > VEG_T) & ~bld & (chm >= 2.0) & ((ndvi5 > NDVI_T) | ~has_img)
    veg = ndi.binary_opening(veg, structure=np.ones((3, 3), bool))   # wires, poles, roof edges
    chm_t = np.where(veg, chm, 0).astype(np.float32)
    log(f"canopy ≥ 2 m: {veg.mean() * 100:.1f} % of the grid; split fraction on roofs p90 = "
        f"{np.percentile(split[bld & (chm > 3)], 90):.2f}, on canopy p10 = {np.percentile(split[veg], 10):.2f}")

    rgb = load_ortho(G, "rgb")
    S = lambda a: ndi.uniform_filter(a.astype(np.float32), 3)
    R, Gr, B = (S(rgb[..., i]) for i in range(3))
    NIR, Rc = S(cir[..., 0]), S(cir[..., 1])
    bright = (R + Gr + B) / 3
    feats = [(NIR - Rc) / (NIR + Rc + 1), bright / 255, (Gr - (R + B) / 2) / (bright + 1), NIR / 255,
             (R - B) / (bright + 1), np.minimum(pen, 4), split, np.minimum(inten, 60000) / 1000]
    FN = ["ndvi", "bright", "green", "nir", "r-b", "pen", "split", "inten"]

    def features(r, c, h):
        return np.column_stack([sample(f, r, c) for f in feats] + [np.log(np.maximum(h, 2))])

    # ── inventory ──
    I = load_inventory(G)
    site = TS.Site()
    dry = lambda x, z: sample(ground, G.row(z) - 0.5, G.col(x) - 0.5) != 3          # not in water (ground preview)
    sx, sz, skeep, _, _ = site.settle(I["x"], I["z"], 2.5, dry, "inventory trees")
    I["x"], I["z"] = sx, sz
    for k in ("x", "z", "kind", "ever", "dbh", "spread", "planted", "src"):
        I[k] = I[k][skeep]
    I["species"] = [s_ for s_, kp in zip(I["species"], skeep) if kp]
    ir, ic = G.row(I["z"]) - 0.5, G.col(I["x"]) - 0.5
    n = len(ir)
    h_l = np.maximum(disk_max(chm_t, ir, ic, 2.5), 0)
    has_dbh = I["dbh"] > 0
    h_a = allometric_height(np.where(has_dbh, I["dbh"], 6), I["kind"])
    recent = I["planted"] >= 2020
    gone = (h_l < 2.5) & (I["dbh"] >= 10) & ~recent & (sample(bld, ir, ic) == 0)
    h = np.where(h_l >= 2.5, np.minimum(h_l, np.where(has_dbh, 1.6 * h_a + 4, 60)), np.where(has_dbh, np.minimum(h_a, 9), 5.0))
    h = np.where(recent & (I["dbh"] < 4), np.minimum(h, 6.0), h)
    h = np.clip(h, H_MIN, H_MAX)
    # leaf-off crowns are spiky in the CHM: measure crown extent on a closed (5 m max → 1 m blur) surface
    chm_c = ndi.gaussian_filter(ndi.maximum_filter(chm_t, footprint=L.disk(2)), 1.0)
    r_prof = np.maximum(crown_profile(chm_c, ir, ic, h) - 1.5, 1.0)
    r_sp = I["spread"] * 0.3048 / 2
    r_inv = np.where(r_sp > 0.5, r_sp, np.where(h_l >= 2.5, r_prof, 0.18 * h + 0.6))
    r_cap = np.where(I["kind"] == L.KIND_CONIFER, 0.16 * h + 1.5, 0.24 * h + 2.5)
    r_cap = np.where(I["kind"] == L.KIND_COLUMNAR, 0.10 * h + 1.0, r_cap)
    r_inv = np.clip(np.minimum(r_inv, np.maximum(r_cap, r_sp)), 1.0, 14.0)
    keep = ~gone
    log(f"  canopy at the point: {int((h_l >= 2.5).sum())} of {n}; dropped as gone (DBH ≥ 10 in, no canopy in 2020 LiDAR): {int(gone.sum())}")
    for k in ("x", "z", "kind", "ever", "dbh", "spread", "planted", "src"):
        I[k] = I[k][keep]
    I["species"] = [s for s, kp in zip(I["species"], keep) if kp]
    ir, ic, h, r_inv, h_l = ir[keep], ic[keep], h[keep], r_inv[keep], h_l[keep]

    # ── crown detection ──
    sm = ndi.gaussian_filter(chm_t, SIGMA)
    rr_, cc_ = np.mgrid[0:G.H, 0:G.W]
    sm = sm + (((rr_ * 73856093) ^ (cc_ * 19349663)) % 1000).astype(np.float32) * 1e-6      # deterministic tie-break
    del rr_, cc_
    peak = np.zeros(sm.shape, bool)
    win = np.clip(np.round(WIN_A + WIN_B * sm), 2, 6).astype(np.int8)
    for wr in range(2, 7):
        mf = ndi.maximum_filter(sm, footprint=L.disk(wr))
        peak |= (win == wr) & (sm == mf)
    peak &= veg & (sm >= 2.5)
    pr, pc = np.nonzero(peak)
    ph = disk_max(chm_t, pr, pc, 2.0)
    ok = ph >= H_MIN
    pr, pc, ph = pr[ok].astype(float), pc[ok].astype(float), ph[ok]
    log(f"crown peaks ≥ {H_MIN} m: {len(pr)}")

    # explained by an inventory tree?
    it = cKDTree(np.column_stack([ir, ic]))
    dd, ii = it.query(np.column_stack([pr, pc]), k=3)
    expl = np.zeros(len(pr), bool)
    for k in range(3):
        j = np.minimum(ii[:, k], len(ir) - 1)
        expl |= np.isfinite(dd[:, k]) & (dd[:, k] < np.maximum(0.9 * r_inv[j], 2.5)) & (ph <= np.maximum(h_l[j], h[j]) + 3.0)
    log(f"  explained by inventory trees: {int(expl.sum())}")
    pr, pc, ph = pr[~expl], pc[~expl], ph[~expl]

    # trunks off asphalt / athletic / water: slide to the nearest clear canopy cell within 3 m, else drop
    badg = ground != 0
    dist, (nr_, nc_) = ndi.distance_transform_edt(badg | ~veg, return_indices=True)
    pri, pci = pr.astype(int), pc.astype(int)
    onbad = badg[pri, pci]
    d_ = dist[pri, pci]
    mv = onbad & (d_ <= 3.0)
    pr[mv] = nr_[pri[mv], pci[mv]]; pc[mv] = nc_[pri[mv], pci[mv]]
    drop = onbad & ~mv
    log(f"  on asphalt/field/water: moved {int(mv.sum())}, dropped {int(drop.sum())}")
    pr, pc, ph = pr[~drop], pc[~drop], ph[~drop]
    del dist, nr_, nc_

    # site rules on the SDF ground (0.8 m clearance), footprints, pitches; then even thinning of the filler
    dx, dz, dkeep, _, _ = site.settle(G.x_of(pc + 0.5), G.z_of(pr + 0.5), 3.0, dry, "detected crowns")
    dx, dz, ph = dx[dkeep], dz[dkeep], ph[dkeep]
    street = site.sdf.sample(dx, dz)[:, 0] > -TS.STREET_ROW
    tk = TS.thin_detected(dx, dz, ph, street, DETECTED_KEEP)
    log(f"  thinned detected crowns {len(dx)} -> {int(tk.sum())} (street rows kept: {int(street.sum())}, others x {DETECTED_KEEP})")
    dx, dz, ph = dx[tk], dz[tk], ph[tk]
    pr, pc = G.row(dz) - 0.5, G.col(dx) - 0.5

    # crown radius: CHM profile, limited by the spacing to neighbours and by height
    allp = np.column_stack([np.concatenate([ir, pr]), np.concatenate([ic, pc])])
    nn = cKDTree(allp).query(np.column_stack([pr, pc]), k=3)[0]
    pr_r = np.maximum(crown_profile(chm_c, pr, pc, ph) - 1.5, 1.0)
    pr_r = np.minimum(pr_r, np.maximum(0.8 * nn[:, 1:].mean(1), 1.5))

    # ── evergreen classifier (trained on inventory genera) ──
    Xi = features(ir, ic, h)
    tr = (h_l >= 6) & (I["src"] == 0) & (I["kind"] != L.KIND_SHRUB) & (rgb[..., 0][ir.astype(int), ic.astype(int)] > 0)
    # only trees that own their canopy: no taller inventory neighbour within 4 m
    d2, j2 = it.query(np.column_stack([ir, ic]), k=2)
    tr &= ~((d2[:, 1] < 4) & (h_l[j2[:, 1]] >= h_l) & (I["ever"][j2[:, 1]] != I["ever"]))
    y = I["ever"].astype(float)
    rng = np.random.RandomState(7)
    fold = rng.rand(len(y)) < 0.25
    m = fit_logistic(Xi[tr & ~fold], y[tr & ~fold])
    pt = predict(m, Xi[tr & fold]) > P_EVER
    yt = y[tr & fold] > 0
    acc = float((pt == yt).mean()); rec_ev = float((pt & yt).sum() / max(yt.sum(), 1)); prec = float((pt & yt).sum() / max(pt.sum(), 1))
    log(f"evergreen classifier: train {int((tr & ~fold).sum())} (evergreen {int(y[tr & ~fold].sum())}), hold-out {int((tr & fold).sum())}: "
        f"accuracy {acc:.3f}, evergreen precision {prec:.3f} recall {rec_ev:.3f}")
    log("  weights: " + ", ".join(f"{k} {w:+.2f}" for k, w in zip(FN + ["logh"], m[2])))
    m = fit_logistic(Xi[tr], y[tr])
    pe = predict(m, features(pr, pc, ph))
    cover = ndi.uniform_filter(veg.astype(np.float32), 31)
    pk = np.where(pe > P_EVER, L.KIND_CONIFER, L.KIND_DECIDUOUS)
    pk = np.where((pk == L.KIND_DECIDUOUS) & (ph < 6.5) & (sample(cover, pr, pc) < 0.5), L.KIND_ORNAMENTAL, pk)
    pr_r = np.clip(np.minimum(pr_r, np.where(pk == L.KIND_CONIFER, 0.16 * ph + 1.5, 0.24 * ph + 2.5)), 1.0, 12.0)
    ph = np.clip(ph, H_MIN, H_MAX)

    # ── cap ──
    budget = MAX_TREES - len(ir)
    n_det = len(pr)
    if n_det > budget:
        o = np.argsort(-ph, kind="stable")[:budget]
        o.sort()
        pr, pc, ph, pr_r, pk = pr[o], pc[o], ph[o], pr_r[o], pk[o]
        log(f"  thinned detected crowns {n_det} -> {budget} (smallest first; cut-off height {ph.min():.1f} m)")

    # ── assemble ──
    names = sorted({s for s in I["species"] if s})
    sidx = {s: i for i, s in enumerate(names)}
    x = np.concatenate([I["x"], G.x_of(pc + 0.5)]); z = np.concatenate([I["z"], G.z_of(pr + 0.5)])
    T = dict(x=x, z=z, h=np.concatenate([h, ph]), r=np.concatenate([r_inv, pr_r]), kind=np.concatenate([I["kind"], pk]),
             sp=np.concatenate([[sidx.get(s, -1) if s else -1 for s in I["species"]], np.full(len(pr), -1)]),
             inv=np.concatenate([np.ones(len(ir), bool), np.zeros(len(pr), bool)]))
    inside = (x >= L.GX0) & (x <= L.GX1) & (z >= L.GZ0) & (z <= L.GZ1)
    T = {k: v[inside] for k, v in T.items()}
    ter = L.Terrain()
    rec = np.column_stack([T["x"], T["z"], ter.height(T["x"], T["z"]), T["h"], T["r"], T["kind"], T["sp"],
                           L.stable_seed(T["x"], T["z"])]).astype("<f4")
    assert np.isfinite(rec).all()
    rec.tofile(os.path.join(L.OUT, "trees.bin"))
    from collections import Counter
    spc = Counter(names[int(i)] for i in T["sp"] if i >= 0)
    n_inv = int(T["inv"].sum())
    src_inv = I["src"][inside[:len(ir)]]
    meta = {"count": int(len(rec)), "stride": 8, "fields": ["x", "z", "groundY", "height", "crownRadius", "kind", "species", "seed"],
            "species": names, "kinds": L.KIND_NAMES,
            "counts": {"inventoryCornell": int((src_inv == 0).sum()), "inventoryCayugaHeights": int((src_inv == 1).sum()),
                       "lidarDetected": int(len(rec) - n_inv),
                       "byKind": {L.KIND_NAMES[k]: int((T["kind"] == k).sum()) for k in range(5)},
                       "byKindInventory": {L.KIND_NAMES[k]: int(((T["kind"] == k) & T["inv"]).sum()) for k in range(5)},
                       "topSpecies": spc.most_common(15)},
            "site": {"clearanceM": TS.CLEAR, "rules": "no trunk on or within clearanceM of asphalt / concrete / pavers / unpaved paths / "
                     "athletic surfaces (ground SDF tiles), in a building footprint or on a sports pitch; detected crowns off the "
                     "street rows thinned evenly", "detectedKeep": DETECTED_KEEP},
            "classifier": {"holdoutAccuracy": round(acc, 3), "evergreenPrecision": round(prec, 3), "evergreenRecall": round(rec_ev, 3)},
            "source": "Cornell Facilities GIS Tree Inventory 2024 (positions, species, DBH, spread) + Village of Cayuga Heights "
                      "street-tree inventory; heights/crowns and all non-inventoried trees from NYSGPO Central Finger Lakes 2020 "
                      "LiDAR canopy height model (1 m); evergreen/deciduous from NYS orthoimagery (RGB + CIR, leaf-off)."}
    json.dump(meta, open(os.path.join(L.OUT, "trees.json"), "w"), separators=(",", ":"))
    log(f"trees.bin: {len(rec)} trees ({n_inv} inventory, {len(rec) - n_inv} detected); kinds {meta['counts']['byKind']}")
    log(f"  detected kinds: conifer {int(((T['kind'] == 1) & ~T['inv']).sum())}, ornamental {int(((T['kind'] == 2) & ~T['inv']).sum())}")
    log(f"  top species: {spc.most_common(10)}")
    log(f"  height p5/50/95: {np.percentile(T['h'], [5, 50, 95]).round(1)}, crown r p5/50/95: {np.percentile(T['r'], [5, 50, 95]).round(1)}")

    render_preview(G, rgb, T, (-76.4885, 42.4458, -76.4812, 42.4508), 0.5, os.path.join(L.OUT, "trees_preview_artsquad.png"))
    render_preview(G, rgb, T, (-76.5030, 42.4330, -76.4565, 42.4660), 2.0, os.path.join(L.OUT, "trees_preview.png"))


VEG_T = 0.60      # split-pulse share above which a ≥ 2 m cell is vegetation
NDVI_T = 0.09
SIGMA = 1.2
WIN_A, WIN_B = 1.0, 0.09   # local-maximum window radius (m) = A + B · smoothed height
P_EVER = 0.5
DETECTED_KEEP = 0.52   # share of the off-street detected crowns kept (overall ≈ 65 % of the 54 295 trees before thinning)

if __name__ == "__main__":
    main()

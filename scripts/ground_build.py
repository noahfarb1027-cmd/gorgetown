#!/usr/bin/env python3
"""Gorge Town — GROUND DATA build (roads, paths, plazas, lots, fields, stairs, water, props).

  python3 scripts/ground_build.py                 # everything (downloads only what is not cached)
  python3 scripts/ground_build.py --tiles 2,3 3,3 # rebuild selected SDF tiles only (+ manifest, previews)
  python3 scripts/ground_build.py --only water stairs roads props previews
  python3 scripts/ground_build.py --asphalt-walks concrete   # put asphalt-surfaced footpaths in a.G instead of a.R
  python3 scripts/ground_build.py --workers 1

Outputs (formats: docs/WORLD_FORMAT.md)
  client/public/campus/ground/a_<ix>_<iz>.png, b_<ix>_<iz>.png, manifest.json     SDF surface tiles
  client/public/campus/ground/stairs.json, roads.json, lines.json                  stairs, centre-lines, vector paint
  client/public/campus/ground/preview_full.png, preview_artsquad.png               rendered from the tiles
  client/public/campus/ground/water_bed.bin (+.json)   optional: terrain-congruent bed heights so water is not buried
Then re-run scripts/pack_campus.py: it writes the .webp twins of the tiles and preview_full the client loads first.
  client/public/campus/water.json, client/public/campus/props.json

Pipeline: ground_fetch.py (cached downloads) -> ground_vectors.py (classification) -> ground_tiles.py (SDF tiles,
previews) + ground_extras.py (water / stairs / roads / props). Sources and licences: data/raw/SOURCES.ground.md.
"""
import argparse, json, os, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ground_lib as L            # noqa: E402
import ground_fetch as GF         # noqa: E402
import ground_vectors as GV       # noqa: E402
import ground_tiles as GT         # noqa: E402
import ground_extras as GX        # noqa: E402

ARTSQUAD = (-76.4885, 42.4508, -76.4812, 42.4458)   # lon W, lat N, lon E, lat S — same frame as the reference aerial


def write_manifest(osm_source, stats, cov, asphalt_walks):
    tiles = []
    for ix, iz in GT.present_tiles():
        x0, z0 = GT.tile_origin(ix, iz)
        tiles.append({"ix": ix, "iz": iz, "minX": x0, "minZ": z0, "a": f"ground/a_{ix}_{iz}.png", "b": f"ground/b_{ix}_{iz}.png"})
    man = {
        "tileSize": L.TILE, "px": L.PX, "range": L.RANGE, "tiles": tiles,
        "classes": {"a.R": "asphalt", "a.G": "concrete", "a.B": "special", "b.R": "athletic", "b.G": "lines", "b.B": "unpaved"},
        "encoding": "v = clamp(0.5 + d/(2*range), 0, 1)*255, d = signed distance in metres (+ inside); RGB 8-bit, pixel (0,0) = NW corner",
        "grid": {"originX": L.GRID_X0, "originZ": L.GRID_Z0, "nx": L.NX, "nz": L.NZ},
        "notes": {
            "exclusive": "asphalt / concrete / special / athletic / unpaved never overlap; neighbouring classes share their boundary",
            "asphaltWalks": f"footpaths whose surveyed material is asphalt are in the '{asphalt_walks}' channel",
            "lines": f"painted lines are encoded {GV.LINE_W} m wide (a 0.5 m grid cannot hold a 0.1 m stripe); "
                     "true centre-lines are in ground/lines.json. Crosswalks are continental bars "
                     f"({GV.CW_BAR} m bars every {GV.CW_PERIOD} m) placed on surveyed/striped crossings only.",
            "bridges": "surfaces on bridge decks are painted like any other road; mask them under the deck if the terrain shows through",
        },
        "extras": {"stairs": "ground/stairs.json", "roads": "ground/roads.json", "lines": "ground/lines.json",
                   "previewFull": "ground/preview_full.png", "previewArtsQuad": "ground/preview_artsquad.png"},
        "coveragePct": cov,
        "sourceCounts": stats,
        "osmSource": osm_source,
        "attribution": "Cornell Facilities GIS; © OpenStreetMap contributors (ODbL)" + (", via Overture Maps Foundation" if osm_source == "overture" else "")
                       + "; NYS GPO LiDAR 2020",
        "generated": time.strftime("%Y-%m-%d"),
    }
    json.dump(man, open(os.path.join(L.OUT, "manifest.json"), "w"), indent=1)
    return man


def previews():
    bl = [g for _, g in GV.load_buildings()]
    x0, z0, x1, z1 = L.extent()
    s1 = GT.render_preview(x0, z0, x1, z1, 2.0, os.path.join(L.OUT, "preview_full.png"))          # far-colour map: no buildings
    ax0, az0 = L.ll_to_game(ARTSQUAD[0], ARTSQUAD[1]); ax1, az1 = L.ll_to_game(ARTSQUAD[2], ARTSQUAD[3])
    s2 = GT.render_preview(float(ax0), float(az0), float(ax1), float(az1), 0.5, os.path.join(L.OUT, "preview_artsquad.png"), bl)
    GV.log(f"  preview_full {s1}, preview_artsquad {s2}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tiles", nargs="*", help="ix,iz pairs to rebuild (default: all)")
    ap.add_argument("--only", nargs="*", choices=["tiles", "water", "stairs", "roads", "props", "previews"], help="run only these stages")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--asphalt-walks", choices=["asphalt", "concrete"], default="asphalt")
    ap.add_argument("--force-vectors", action="store_true", help="re-run the classification even if cached")
    a = ap.parse_args()
    want = set(a.only or ["tiles", "water", "stairs", "roads", "props", "previews"])
    t0 = time.time()
    os.makedirs(L.OUT, exist_ok=True)

    GV.log("[1/4] sources (cached downloads)")
    _, osm_source, _ = GF.fetch_all()
    GV.log("[2/4] classify")
    lay, V = GV.build(a.force_vectors)

    lidar = terrain = None
    if want & {"water", "stairs"}:
        lidar, terrain = L.Lidar(), L.Terrain()
    GV.log("[3/4] vectors out")
    if "water" in want:
        water = GX.build_water(lay, lidar, terrain)
        GX.build_water_bed(water, terrain)
    if "stairs" in want:
        GX.build_stairs(lay, V, lidar, terrain)
    if "roads" in want:
        GX.build_roads(lay, V)
        GX.write_lines(V)
    if "props" in want:
        GX.build_props(lay)
    del lidar

    GV.log("[4/4] SDF tiles")
    if "tiles" in want:
        tiles = [tuple(int(v) for v in t.split(",")) for t in a.tiles] if a.tiles else None
        GT.build_tiles(V, tiles, workers=max(1, min(a.workers, 2)),
                       asphalt_walks_as=GV.ASPHALT if a.asphalt_walks == "asphalt" else GV.CONCRETE)
    if want & {"tiles", "previews"}:
        cov = GT.coverage()
        cov["grass_or_other"] = round(100 - sum(v for k, v in cov.items() if k != "lines"), 3)
        write_manifest(osm_source, V["stats"], cov, a.asphalt_walks)
        previews()
        GV.log(f"  coverage % of playable extent: {cov}")
    GV.log(f"done in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()

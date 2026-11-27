# Building shells (buildings2.json, shells.pos.bin, shells.idx.bin)

Built by `scripts/shells_points.py` (LiDAR extract) -> `scripts/shells_osm.py` (non-Cornell footprints) ->
`scripts/shells_build.py` (roof meshes; `--only <fac|id,...>` to rebuild a few, `--assemble` to rewrite outputs).

| Input | Source / licence |
|---|---|
| Cornell footprints | `data/raw/cu_buildings.geojson`, Cornell Facilities GIS "CU Buildings" |
| Non-Cornell footprints | `data/raw/osm_buildings.geojson`: Overture Maps 2026-11-18.0 buildings theme, rows sourced from OpenStreetMap only (© OpenStreetMap contributors, ODbL). Dropped where > 30 % overlaps a Cornell footprint. |
| Roof points | NYSGPO Central Finger Lakes 2020 LiDAR (9 tiles, EPSG:6347 + NAVD88), cached in `data/cache/shells/pts_*.npz` |
| Terrain | `client/public/campus/terrain.bin` (v1) |
| Roof colour | NYS ITS orthoimagery mosaic `client/public/campus/ortho/campus.jpg` (eroded-roof median) |
| Year / gsf / storeys | `data/raw/facilities/<fac>.json` (Cornell facility pages) |

Known limits: the LiDAR is from 2020 and is leaf-off; buildings finished after it get a flat box at an estimated
height (flag `height_estimated`). Hand corrections (`OVERRIDES` in shells_build.py), from research notes:
Meinig Fieldhouse 2631G 14 m, Atkinson 1037 19 m, CIS 2044A 5 floors, Hu Shih 3223 / McClintock 3225 4 floors,
Ginsburg 3224 / Ganędagǫ: 3222 5 floors (4 m per floor); Sage Substation 5326 sunken pit 2 m; Big Red Barn shed 2040B
3 m (under canopy); Grumman 2043 capped at its own roof (Rhodes overhang); Cornell Store 2088 and Kroch Library 2047A
underground; Goldwin Smith 2013 / Schoellkopf Crescent 2603B coarser plane threshold.

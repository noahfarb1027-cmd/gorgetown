# Vegetation sources

All vegetation art is procedural and generated in the browser at start-up; no third-party meshes or textures are shipped.

- Tree skeletons, limb tubes and spray cards: `client/src/world/veg/treegen.ts` from the parameter sets in `variants.ts`.
- Twig / leaf / needle / blossom atlas and bark texture: painted to canvas in `client/src/world/veg/textures.ts`.
- Impostor atlases: baked at init (and on season change) from the same meshes, `impostor.ts`.
- Species habit, bark tone, spring / fall / marcescent-leaf behaviour by genus: hand-authored table in `species.ts`
  (general dendrology knowledge of northeastern US trees; no dataset copied).
- Tree positions, heights, crown radii and species come from `client/public/campus/trees.bin` / `trees.json`
  (see that pipeline's own SOURCES entry: Cornell Facilities tree inventory + NYS LiDAR canopy model).
- Visual reference only (not redistributed): Cornell aerial orthoimagery and facility photos under /tmp/claude-0/ref.

/**
 * Render layers. Layer 0 is the normal scene. SHADOW_LAYER holds shadow-only casters (cheap merged / far-LOD
 * stand-ins for detailed meshes): the sun's shadow camera renders layers 0 + SHADOW_LAYER, the main camera only 0.
 */
export const SHADOW_LAYER = 1;

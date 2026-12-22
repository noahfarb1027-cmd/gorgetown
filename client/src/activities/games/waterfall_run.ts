import type { Activity } from "../types";
import { CHECKPOINTS, MAX_SCORE, START, minRunMs } from "../waterfall/route";

/**
 * WATERFALL RUN — registry entry (marker, Phone → Activities, minimap mark). The run itself is OPEN-WORLD, not a
 * runner stage: main.ts hands this key to activities/waterfall/run.ts (timer HUD, checkpoints, splits, personal bests,
 * payout). The wallet posts per-mode keys (waterfall_run_foot / _bike / _gorge); see docs/WATERFALL_RUN.md.
 */
const waterfallRun: Activity = {
  key: "waterfall_run",
  title: "Waterfall Run",
  kicker: "CASCADILLA GORGE · SPEEDRUN",
  headline: "Seven Overlooks. One Clock.",
  dek: "Race across campus to the gorge bridges and waterfall overlooks, from Cascadilla to Horseshoe Falls, on foot or on wheels. Paths, bridges and rims only.",
  goal: `Reach all ${CHECKPOINTS.length} checkpoints in order. Follow the gold beacon.`,
  controls: [
    { key: "WASD / stick", does: "Run (Shift), or ride the scooter (B; Story Mode: from a station)" },
    { key: "Hold L", does: "Give up the run" },
  ],
  venue: { marker: { x: START.x, z: START.z, label: "Waterfall Run" } },
  units: "time",
  higherIsBetter: false,
  minDurationMs: minRunMs("gorge"),
  maxScore: MAX_SCORE,
  start() {
    // played in the open world (main.ts routes this key to the WaterfallRun controller), never as a stage
    throw new Error("waterfall_run is an open-world activity: start it from its marker on campus");
  },
};
export default waterfallRun;

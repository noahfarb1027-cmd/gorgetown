import type { BuildingRecord, BuildingStyle, PlaceFacts } from "../world/types";
/** Everything a room builder knows about the building it is inside. */
export interface Ctx {
  rec: BuildingRecord; style: BuildingStyle | null; facts: PlaceFacts | null;
  quality: "high" | "low";
  /** Display name, built year (when known), campus zone. */
  name: string; year?: number; zone: string;
}

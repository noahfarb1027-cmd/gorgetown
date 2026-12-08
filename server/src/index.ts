import { defineServer, defineRoom } from "colyseus";
import { CampusRoom } from "./CampusRoom.js";
import { NET } from "../../shared/config.js";
import { DORM } from "../../shared/dorm.js";
import { DormRoom } from "./dorm.js";
import { mountStats } from "./stats.js";

// Crash reporting (P0.6): log loudly with a stack and keep serving — every room lives in this one process, so exiting
// would drop every player. Ten in a minute means something is badly wrong: exit non-zero so Fly restarts the machine.
let crashes: number[] = [];
const crash = (kind: string) => (err: unknown) => {
  console.error(`[FATAL ${kind}] ${new Date().toISOString()}`, err instanceof Error ? err.stack ?? err : err);
  const now = Date.now(); crashes = crashes.filter((t) => now - t < 60_000); crashes.push(now);
  if (crashes.length >= 10) { console.error("[FATAL] 10 uncaught errors within a minute; exiting so the machine restarts"); process.exit(1); }
};
process.on("uncaughtException", crash("uncaughtException"));
process.on("unhandledRejection", crash("unhandledRejection"));

const server = defineServer({
  express: (app) => mountStats(app), // GET /stats: live player count for the landing card (stats.ts)
  rooms: {
    [NET.roomName]: defineRoom(CampusRoom),
    [DORM.roomName]: defineRoom(DormRoom), // private, invitation-only; room id = owner id (SPECS §10)
  },
});

const port = Number(process.env.PORT ?? 2567);
server.listen(port).then(() => console.log(`Gorge Town server on :${port}`), (e) => { console.error("[FATAL] listen failed", e); process.exit(1); });

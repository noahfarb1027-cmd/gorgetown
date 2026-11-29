/**
 * Side effect only: start the campus downloads (prefetch.ts startCampusLoad). main.ts imports this module first, so the
 * requests go out as soon as the bundle starts to run, before three.js and the game modules are evaluated.
 */
import { startCampusLoad } from "./prefetch";

startCampusLoad("/campus");

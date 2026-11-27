// Stub harness page for the slope_sprint activity: /dev/game-slope_sprint.html (?auto=1 ?ff=10 ?world=1 ?touch=1 …)
import activity from "../activities/games/slope_sprint";
import { runHarness } from "../activities/games/slope_sprint/harness";
runHarness(activity).catch((e) => { console.error(e); document.body.insertAdjacentHTML("beforeend", `<pre style="color:#f88">${e.stack ?? e}</pre>`); });

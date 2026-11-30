#!/usr/bin/env node
/**
 * Dorm screenshots (docs/DORMS.md): for each major hall, its student room (Cornell's furniture, no decor), the
 * corridor / unit hall, the bathroom and the lounge of its residential floor, via the QA dev page
 * (client/dev/interior.html ?fac=&room=&x=&z=&yaw=). Writes docs/screens/dorm-<hall>-<view>.png and prints the draw
 * calls of every view.
 *
 * Usage: node scripts/qa/dorm_screens.cjs [base=http://localhost:4491] [--out docs/screens] [--only donlon,balch]
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2), opt = (k, d) => { const x = a.find((s) => s.startsWith(`--${k}=`)); return x ? x.slice(k.length + 3) : d; };
const base = (a.find((s) => !s.startsWith("--")) || "http://localhost:4491").replace(/\/$/, "");
const OUT = opt("out", path.join(__dirname, "../../docs/screens")), ONLY = opt("only", "").split(",").filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });
// room boxes from shared/dorm.ts ROOM_DIMS: the room view stands in the corner across from the door
const DIMS = {};
for (const m of fs.readFileSync(path.join(__dirname, "../../shared/dorm.ts"), "utf8").matchAll(/^\s+(\w+): \{ t: "\w+", w: ([\d.]+), d: ([\d.]+), h: [\d.]+, door: (-?[\d.]+)/gm)) DIMS[m[1]] = { w: +m[2], d: +m[3], door: +m[4] };

// floor geometry (client/src/interiors/rooms/hallfloor.ts plan): corridor x ±0.95 along −z; communal bath west
// x −5.65…−1.25, z −10.5…−4.6; cluster/pod/suite bath west x −4.25…−1.25, z −11.6…−8.3; lounge east x 1.25…7.45,
// z −10.6…−3.6. Townhouse: living room z 0…−6.2, kitchen west / bathroom east behind it.
const V = {
  corridor: { bath: { x: -3.45, z: -4.95, yaw: 0 }, lounge: { x: 1.55, z: -3.9, yaw: -50 } },
  cluster: { bath: { x: -2.75, z: -8.45, yaw: 0 }, lounge: { x: 1.55, z: -3.9, yaw: -50 } },
  apartment: { bath: { x: 1.85, z: -6.75, yaw: 0 }, lounge: { x: -1.5, z: -6.75, yaw: 0 } },
};
const HALLS = [
  ["balch", "3009", "balch_double", "corridor"], ["dickson", "3018", "dickson_double", "corridor"], ["donlon", "3026", "donlon_double", "corridor"],
  ["lowrise", "3206", "lowrise_double", "cluster"], ["highrise", "3205", "highrise_double", "cluster"], ["ckb", "3202", "ckb_double", "corridor"],
  ["mews", "3203", "mews_double", "cluster"], ["rbg", "3224", "ncre_double", "corridor"], ["morrison", "3221", "modern", "cluster"],
  ["risley", "3003", "risley_double", "corridor"], ["townhouse", "3030A", "townhouse_double", "apartment"], ["cook", "3031", "westhouse", "corridor"],
  ["gothic", "3004T", "gothic", "corridor"], ["cascadilla", "3001", "cascadilla_single", "corridor"], ["eco", "3127", "eco_double", "corridor"],
];
const SIG = [["highrise", "3205", "skylounge"], ["jam", "3209", "pspace"], ["risley", "3003", "theatre"]];

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  // walk: [x, z] — after loading, walk from the spawn toward (x, z) with the room's collision (never ends inside furniture)
  const shoot = async (file, q, walk) => {
    const p = await b.newPage({ viewport: { width: 960, height: 600 } }), errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(`${base}/dev/interior.html?${new URLSearchParams({ hour: "14", fov: "78", clean: "1", ...q })}`, { timeout: 180000 });
    await p.waitForFunction(() => window.__ready, null, { timeout: 240000 });
    if (walk) await p.evaluate(([x, z]) => window.__walk(x, z, 2000), walk);
    await p.addStyleTag({ content: "#prompt,.dm-ui,#info{display:none!important}" });
    await p.waitForTimeout(1200);
    const info = await p.evaluate(() => { const h = window.__handle(); return { title: h.title, id: h.id }; });
    await p.screenshot({ path: path.join(OUT, file) });
    await p.close();
    console.log(`${errs.length ? "ERR " : "ok  "} ${file.padEnd(30)} ${info.id}  ${errs.slice(0, 1).join("")}`);
    return !errs.length;
  };
  let bad = 0;
  for (const [nm, fac, room, st] of HALLS) {
    if (ONLY.length && !ONLY.includes(nm)) continue;
    const v = V[st];
    const D = DIMS[room], sx = D.door > 0 ? -1 : 1, rx = sx * (D.w / 2 - 0.32);
    // from the doorway (spawn) toward the corner across from the door, looking back into the room
    bad += !(await shoot(`dorm-${nm}-room.png`, { fac, room: `dorm:@${room}`, yaw: String(sx * 32), pitch: "-14" }, [rx, -0.3]));
    // Ecology House: the bathroom is the room's own en-suite (the closed box by the door), seen from the window end
    if (nm === "eco") { bad += !(await shoot(`dorm-${nm}-bathroom.png`, { fac, room: `dorm:@${room}`, yaw: "180", pitch: "-10" }, [0, -D.d + 1.2])); }
    bad += !(await shoot(`dorm-${nm}-corridor.png`, { fac, room: "floor" }));
    if (nm !== "eco") bad += !(await shoot(`dorm-${nm}-bathroom.png`, { fac, room: "floor", x: String(v.bath.x), y: "1.6", z: String(v.bath.z), yaw: String(v.bath.yaw), pitch: "-8" }));
    bad += !(await shoot(`dorm-${nm}-lounge.png`, { fac, room: "floor", x: String(v.lounge.x), y: "1.6", z: String(v.lounge.z), yaw: String(v.lounge.yaw), pitch: "-6" }));
  }
  for (const [nm, fac, what] of SIG) {
    if (ONLY.length && !ONLY.includes(nm)) continue;
    bad += !(await shoot(`dorm-${nm}-${what}.png`, { fac, room: "floor:sig" }));
  }
  await b.close();
  console.log(bad ? `${bad} view(s) had page errors` : "all views rendered");
  process.exit(bad ? 1 : 0);
})();

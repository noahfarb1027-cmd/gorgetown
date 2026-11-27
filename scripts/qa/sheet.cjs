#!/usr/bin/env node
// Visual regression sheet: renders fixed viewpoints of the real world and pairs each with Cornell's facility photo.
// Usage: node scripts/qa/sheet.cjs [out.png] [--base http://localhost:5173] [--set 1|2] [--only fac1,fac2] [--hour 14]
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf("--" + k); return i >= 0 ? a[i + 1] : d; };
const out = a[0] && !a[0].startsWith("--") ? a[0] : "/tmp/claude-0/qa/sheet.png";
const base = opt("base", "http://localhost:5173"), hour = opt("hour", "14");
// fac, label, camera (bearing camera sits at, elevation, distance, target height[, fov — narrow for telephoto photos])
const VIEWS = [
  ["2010T", "McGraw Tower", 180, 2, 190, 30, 28], ["2010", "Uris Library", 250, 12, 70, 10], ["2013", "Goldwin Smith", 250, 10, 75, 10],
  ["2003", "McGraw Hall", 100, 10, 70, 10], ["2002", "White Hall", 100, 10, 60, 10], ["2004", "Sibley Hall", 180, 12, 90, 12],
  ["2020", "Willard Straight", 95, 7, 72, 8], ["2005", "Sage Chapel", 160, 10, 60, 10], ["2009", "Barnes Hall", 90, 10, 55, 10],
  ["3002", "Sage Hall", 85, 4, 55, 10], ["1001", "Barton Hall", 300, 12, 120, 14], ["2047", "Olin Library", 120, 10, 80, 12],
  ["1027", "Mann Library", 200, 10, 80, 10], ["2033A", "Statler Hotel", 200, 10, 90, 15], ["2087", "Uris Hall", 200, 10, 70, 10],
  ["3009", "Balch Hall", 225, 12, 90, 10], ["3004T", "Baker Tower", 45, 3, 50, 12], ["2000", "Duffield Hall", 180, 10, 80, 12],
  ["2086", "Johnson Museum", 140, 4, 70, 14], ["3003", "Risley Hall", 180, 10, 75, 10],
];
// set 2: the next most-visited buildings, cameras matched to each facility photo's viewpoint
const VIEWS2 = [
  ["2026", "Day Hall", 220, 2, 75, 10], ["2008", "Lincoln Hall", 120, 20, 95, 8, 50], ["2007", "Tjaden Hall", 215, 5, 45, 14, 65],
  ["2014", "Rockefeller Hall", 235, 2, 140, 8, 45], ["2019", "Baker Laboratory", 250, 6, 60, 12], ["2081", "Malott Hall", 270, 3, 70, 8],
  ["1024", "Bailey Hall", 180, 2, 60, 9], ["1080S", "Kennedy Hall", 100, 3, 130, 8, 50], ["1026", "Warren Hall", 190, 6, 75, 10],
  ["2611", "Teagle Hall", 200, 2, 70, 8], ["2616", "Helen Newman Hall", 20, 2, 140, 4, 45], ["2613", "Lynah Rink", 200, 4, 95, 4],
  ["3018", "Clara Dickson Hall", 315, 1, 65, 8], ["3026", "Donlon Hall", 120, 3, 95, 12], ["2044", "Gates Hall", 255, 4, 55, 12, 65],
  ["2013A", "Klarman Hall", 75, 0, 45, 6, 70], ["2017", "Rand Hall", 170, 12, 75, 8, 45], ["2045", "Upson Hall", 170, 3, 70, 10],
  ["1014", "Weill Hall", 250, 20, 130, 10, 45], ["3221", "Toni Morrison Hall", 135, 3, 120, 8], ["2001", "Morrill Hall", 169, 20, 100, 8, 45],
];
(async () => {
  const only = opt("only", null)?.split(",");
  const views = (opt("set", "1") === "2" ? VIEWS2 : VIEWS).filter((v) => !only || only.includes(v[0]));
  fs.mkdirSync("/tmp/claude-0/qa/views", { recursive: true });
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 640, height: 400 } });
  p.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 200)));
  const files = [];
  for (const [fac, label, az, el, dist, ty, fov] of views) {
    const f = `/tmp/claude-0/qa/views/${fac}.png`;
    try {
      await p.goto(`${base}/dev/world.html?fac=${fac}&az=${az}&el=${el}&dist=${dist}&ty=${ty}${fov ? `&fov=${fov}` : ""}&hour=${hour}&q=low&wx=clear`, { timeout: 120000 });
      await p.waitForFunction(() => window.__ready, null, { timeout: 120000 });
      await p.waitForTimeout(5000);
      await p.screenshot({ path: f });
      files.push([fac, label, f]);
      process.stdout.write(".");
    } catch (e) { console.log("\nfail", fac, e.message.slice(0, 100)); }
  }
  await b.close();
  // tile: [render | reference photo] pairs, 2 pairs per row
  fs.writeFileSync("/tmp/claude-0/qa/sheet.json", JSON.stringify(files));
  execFileSync("python3", ["-I", "-c", `
import json
from PIL import Image, ImageDraw
files = json.load(open('/tmp/claude-0/qa/sheet.json'))
W, H = 400, 250
rows = (len(files) + 1) // 2
sheet = Image.new('RGB', (4 * W + 30, rows * (H + 24)), 'white')
d = ImageDraw.Draw(sheet)
for i, (fac, label, f) in enumerate(files):
    x0 = (i % 2) * (2 * W + 30); y0 = (i // 2) * (H + 24)
    sheet.paste(Image.open(f).convert('RGB').resize((W, H)), (x0, y0 + 20))
    try:
        ref = Image.open('/tmp/claude-0/ref/fac/' + fac + '.jpg').convert('RGB'); ref.thumbnail((W, H)); sheet.paste(ref, (x0 + W, y0 + 20))
    except Exception: d.text((x0 + W + 10, y0 + 120), 'no reference photo', fill='gray')
    d.text((x0 + 4, y0 + 4), f'{fac}  {label}   (left: game  right: Cornell photo)', fill='black')
sheet.save('${out}')
print('sheet', '${out}', sheet.size)
`], { stdio: "inherit" });
})();

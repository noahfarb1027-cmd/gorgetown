#!/usr/bin/env node
/**
 * Interior screenshots (docs/INTERIORS.md): one or more views of each researched non-dorm space via the QA dev page
 * (client/dev/interior.html ?fac=&room=&x=&z=&yaw=). Writes <out>/int-<name>.png and prints tris / draw calls per view.
 *
 * Usage: node scripts/qa/int_screens.cjs [base=http://localhost:4521] [--out=docs/screens] [--only=okenshields,uris] [--prefix=int-]
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2), opt = (k, d) => { const x = a.find((s) => s.startsWith(`--${k}=`)); return x ? x.slice(k.length + 3) : d; };
const base = (a.find((s) => !s.startsWith("--")) || "http://localhost:4521").replace(/\/$/, "");
const OUT = (opt("out", "") || require("./lib/docs.cjs").shotsDir("int_screens")), ONLY = opt("only", "").split(",").filter(Boolean), PRE = opt("prefix", "int-");
fs.mkdirSync(OUT, { recursive: true });
// [file name, query, optional walk target [x, z] from the spawn]
const VIEWS = [
  ["okenshields", { fac: "2020", room: "s5" }],
  ["okenshields-servery", { fac: "2020", room: "s5", x: "0.5", y: "1.6", z: "-9.5", yaw: "40" }],
  ["northstar", { fac: "3204", room: "r0" }],
  ["northstar-kitchen", { fac: "3204", room: "r0", x: "1.2", y: "1.6", z: "-11", yaw: "-90" }],
  ["becker", { fac: "3032", room: "r0" }],
  ["becker-stage", { fac: "3032", room: "r0", x: "3", y: "1.6", z: "-12.5", yaw: "0" }],
  ["cook", { fac: "3031", room: "r0" }],
  ["cook-partition", { fac: "3031", room: "r0", x: "4", y: "1.6", z: "-6.8", yaw: "200" }],
  ["bethe", { fac: "3033", room: "r0" }],
  ["keeton", { fac: "3034", room: "r0" }],
  ["rose", { fac: "3035", room: "r0", yaw: "10" }],
  ["104west", { fac: "4759", room: "r0" }],
  ["uris-lounge", { fac: "2010", room: "s2" }],
  ["uris-lounge-view", { fac: "2010", room: "s2", x: "-6", y: "1.6", z: "-8", yaw: "60" }],
  ["straight-browsing", { fac: "2020", room: "s1" }],
  ["bailey", { fac: "1024", room: "r0", pitch: "-12" }],
  ["bailey-hall", { fac: "1024", room: "r0", x: "0", y: "-1.0", z: "-21.2", yaw: "180", pitch: "18" }],
  // Stone Row in the White Hall style (rooms/stonerow.ts): shoot with --prefix= to get docs/screens/white-*.png / stonerow-*.png
  ["white-atrium", { fac: "2002", pitch: "8" }],
  ["white-arch", { fac: "2002", x: "-1.5", y: "1.5", z: "-13.7", yaw: "-104", pitch: "7", fov: "84" }],
  ["white-hall", { fac: "2002", x: "0", y: "1.5", z: "-15.4", yaw: "180", pitch: "13", fov: "90" }],
  ["white-corridor", { fac: "2002", x: "4.6", y: "1.6", z: "-14.1", yaw: "-90" }],
  ["white-mezzanine", { fac: "2002", x: "2.0", y: "6.7", z: "-6.3", yaw: "35", pitch: "-14" }],
  ["white-stair", { fac: "2002", x: "2.0", y: "5.3", z: "-2.2", yaw: "20", pitch: "-4", fov: "84" }],
  ["white-lounge", { fac: "2002", room: "lounge" }],
  ["stonerow-morrill", { fac: "2001", pitch: "6" }],
  ["stonerow-morrill-corridor", { fac: "2001", x: "-1.0", y: "1.6", z: "-8.35", yaw: "-90" }],
  ["stonerow-mcgraw", { fac: "2003", pitch: "6" }],
  ["stonerow-mcgraw-lecture", { fac: "2003", room: "lecture" }],
];

// --set=name:fac:room[:yaw],… replaces the list (e.g. to shoot the rooms as they were before a change)
if (opt("set", "")) VIEWS.splice(0, VIEWS.length, ...opt("set").split(",").map((v) => { const [n, fac, room, yaw] = v.split(":"); return [n, { fac, ...(room ? { room } : {}), ...(yaw ? { yaw } : {}) }]; }));

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  let bad = 0;
  for (const [nm, q0, walk] of VIEWS) {
    if (ONLY.length && !ONLY.some((o) => nm === o || nm.startsWith(o + "-"))) continue;
    const p = await b.newPage({ viewport: { width: 960, height: 600 } }), errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    try {
      await p.goto(`${base}/dev/interior.html?${new URLSearchParams({ hour: "13", fov: "78", ...q0 })}`, { timeout: 180000 });
      await p.waitForFunction(() => window.__ready, null, { timeout: 240000 });
      if (walk) await p.evaluate(([x, z]) => window.__walk(x, z, 2000), walk);
      await p.waitForTimeout(1500);
      await p.waitForFunction(() => /draws \d+/.test(document.getElementById("info").textContent || ""), null, { timeout: 20000 }).catch(() => {});
      const info = await p.evaluate(() => { const h = window.__handle(); const t = document.getElementById("info").textContent; return { title: h.title, id: h.id, t }; });
      await p.addStyleTag({ content: "#prompt,#info{display:none!important}" });
      await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, `${PRE}${nm}.png`) });
      const m = /tris (\d+)\s+draws (\d+)/.exec(info.t) || [];
      console.log(`${errs.length ? "ERR " : "ok  "} ${(PRE + nm).padEnd(28)} ${String(info.id).padEnd(22)} tris ${m[1]} draws ${m[2]} ${errs.slice(0, 1).join("")}`);
      if (errs.length) bad++;
    } catch (e) { bad++; console.log(`ERR  ${nm}: ${String(e.message).split("\n")[0]}`); }
    await p.close();
  }
  await b.close();
  process.exit(bad ? 1 : 0);
})();

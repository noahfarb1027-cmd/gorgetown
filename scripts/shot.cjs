#!/usr/bin/env node
// Screenshot helper (headless Chromium + software WebGL).
// Usage: node scripts/shot.cjs <url> <out.png> [--w 1280] [--h 800] [--wait 3000] [--sel "#ready"] [--eval "js to run before shot"] [--full]
// Prints console errors/warnings and the JSON result of --eval (if any). Exit code 1 on page error.
const { chromium } = require("playwright");
const a = process.argv.slice(2);
const url = a[0], out = a[1];
const opt = (k, d) => { const i = a.indexOf("--" + k); return i >= 0 ? a[i + 1] : d; };
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const p = await b.newPage({ viewport: { width: +opt("w", 1280), height: +opt("h", 800) }, deviceScaleFactor: 1 });
  let bad = false;
  p.on("console", (m) => { const t = m.text(); if ((m.type() === "error" || m.type() === "warning") && !/GPU stall|GL Driver Message/.test(t)) console.log(`[${m.type()}]`, t.slice(0, 300)); });
  p.on("pageerror", (e) => { bad = true; console.log("[pageerror]", e.message); });
  await p.goto(url, { waitUntil: "load", timeout: 120000 });
  const sel = opt("sel", null);
  if (sel) await p.waitForSelector(sel, { timeout: 180000 }).catch(() => console.log("[warn] selector not found:", sel));
  await p.waitForTimeout(+opt("wait", 3000));
  const ev = opt("eval", null);
  if (ev) { try { console.log(JSON.stringify(await p.evaluate(ev))); } catch (e) { console.log("[eval error]", e.message); } await p.waitForTimeout(600); }
  await p.screenshot({ path: out, fullPage: a.includes("--full") });
  await b.close();
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });

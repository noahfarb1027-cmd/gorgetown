#!/usr/bin/env node
/**
 * Indoor player-shadow check ("a shadow of the user appears when inside a building").
 * Inside a room the sun is not in the scene and the room lights cast no shadow maps, so the only thing the player's
 * avatar can darken around itself is screen-space AO (post.ts, N8AO). With the outdoor AO radius (2.2 m) that was a big
 * blotchy dark halo on the floor around the player. This renders the same frame with and without the avatar and measures
 * the darkening it adds OUTSIDE its own silhouette (the silhouette comes from a flat-colour render of the avatar):
 *   indoors  halo must be small and close to the feet (a contact shadow), lights must cast no shadows
 *   outdoors the sun still casts the player's shadow (darkening on the ground), unchanged
 * q=high (AO on). Screenshots: --shots=docs/screens → bug-shadow-<room>.png (halo in magenta) + bug-shadow-outdoor.png
 * Usage: node scripts/qa/indoor_shadow.cjs [base=http://localhost:4601] [--rooms=2004,3009,3009:dorm] [--shots=dir]
 */
const { chromium } = require("playwright");
const fs = require("fs");
const args = process.argv.slice(2);
const opt = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const base = (args.find((a) => !a.startsWith("--")) || "http://localhost:4601").replace(/\/$/, "");
const ROOMS = opt("rooms", "2004,3009,3009:dorm").split(","), SHOTS = opt("shots", null);
const HALO_MAX = +opt("halo", 1200); // px (at 640×400) the avatar may darken outside its silhouette indoors

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/?hour=14&wx=clear&q=high&intro=0&guest=1&life=0", { timeout: 120000 });
  await page.evaluate(() => localStorage.setItem("gt_look_set", "1"));
  await page.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 300000 });
  await page.waitForTimeout(3000);
  const results = []; const ok = (n, pass, note = "") => { results.push(pass); console.log(`${pass ? "PASS" : "FAIL"}  ${n}${note ? `  (${note})` : ""}`); };

  /** In-page: photo with / without the avatar + a flat silhouette; returns halo stats and a visualisation (data URL). */
  const measure = () => page.evaluate(async () => {
    const g = window.__gt, av = g.player.avatar.root;
    const grab = async () => { const bl = await g.host.photograph(); const bm = await createImageBitmap(bl); const c = new OffscreenCanvas(bm.width, bm.height), x = c.getContext("2d"); x.drawImage(bm, 0, 0); return x.getImageData(0, 0, bm.width, bm.height); };
    const W = await grab();
    av.visible = false; const O = await grab(); av.visible = true;
    // silhouette: the avatar in flat magenta (unlit), everything else as is
    const swaps = []; av.traverse((o) => { if (o.isMesh) { swaps.push([o, o.material]); o.material = new window.__qaFlat({ color: 0xff00ff }); } });
    const M = await grab(); swaps.forEach(([o, m]) => { o.material.dispose(); o.material = m; });
    const w = W.width, h = W.height, sil = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) { const r = M.data[i * 4], gg = M.data[i * 4 + 1], b = M.data[i * 4 + 2]; if (r > 200 && b > 200 && gg < 90) sil[i] = 1; }
    // dilate the silhouette by 3 px (edges / antialiasing)
    const dil = sil.slice(); for (let k = 0; k < 3; k++) { const s = dil.slice(); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!s[i] && (s[i - 1] || s[i + 1] || s[i - w] || s[i + w])) dil[i] = 1; } }
    let halo = 0, sum = 0, minX = w, maxX = 0, minY = h, maxY = 0, sMinX = w, sMaxX = 0, sMaxY = 0, silN = 0;
    const lum = (D, i) => 0.3 * D.data[i * 4] + 0.59 * D.data[i * 4 + 1] + 0.11 * D.data[i * 4 + 2];
    const vis = new ImageData(new Uint8ClampedArray(W.data), w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (sil[i]) { silN++; sMinX = Math.min(sMinX, x); sMaxX = Math.max(sMaxX, x); sMaxY = Math.max(sMaxY, y); }
      if (dil[i]) continue;
      const d = lum(O, i) - lum(W, i);
      if (d > 8) { halo++; sum += d; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); vis.data[i * 4] = 255; vis.data[i * 4 + 1] = 0; vis.data[i * 4 + 2] = 255; }
    }
    const c = new OffscreenCanvas(w, h); c.getContext("2d").putImageData(vis, 0, 0);
    const blob = await c.convertToBlob({ type: "image/png" }); const buf = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode(...buf.subarray(i, i + 32768));
    // lights that cast shadows in the scene being drawn
    let sc = av; while (sc.parent) sc = sc.parent; const casters = []; sc.traverse((o) => { if (o.isLight && o.castShadow) casters.push(o.type); });
    return { silN, halo, mean: halo ? +(sum / halo).toFixed(1) : 0, haloBox: halo ? [minX, minY, maxX, maxY] : null, silBox: [sMinX, sMaxX, sMaxY], casters, png: btoa(s) };
  });
  // a flat material constructor for the silhouette pass
  await page.evaluate(() => { const g = window.__gt; let T = null; g.world.scene.traverse((o) => { if (!T && o.isMesh && o.material?.isMeshBasicMaterial) T = o.material.constructor; }); window.__qaFlat = T; });

  for (const spec of ROOMS) {
    const [fac, room] = spec.split(":");
    for (let i = 0; i < 10 && !(await page.evaluate(() => !!window.__gt.inside())); i++) {
      await page.evaluate(([f, r]) => (r ? window.__gt.room(f, r) : window.__gt.enter(f)), [fac, room]);
      await page.waitForFunction(() => window.__gt.inside(), null, { timeout: 15000 }).catch(() => {});
    }
    const where = await page.evaluate(() => window.__gt.inside());
    if (!where) { ok(`${spec}: entered`, false); continue; }
    await page.waitForTimeout(3500);
    const r = await measure();
    const tag = spec.replace(":", "-");
    if (SHOTS) fs.writeFileSync(`${SHOTS}/bug-shadow-${tag}.png`, Buffer.from(r.png, "base64"));
    const w = r.silBox[1] - r.silBox[0] + 1;
    const nearFeet = !r.haloBox || (r.haloBox[0] >= r.silBox[0] - w * 0.6 && r.haloBox[2] <= r.silBox[1] + w * 0.6 && r.haloBox[3] <= r.silBox[2] + w * 0.8);
    ok(`${spec} (${where.title}): no shadow-casting light indoors`, r.casters.length === 0, r.casters.join(","));
    ok(`${spec}: avatar's darkening outside its silhouette is a small contact shadow (≤ ${HALO_MAX} px, near the feet)`, r.silN > 200 && r.halo <= HALO_MAX && nearFeet, `avatar ${r.silN} px, halo ${r.halo} px, mean −${r.mean}, box ${JSON.stringify(r.haloBox)}, avatar x/maxY ${JSON.stringify(r.silBox)}`);
    await page.evaluate(() => window.__gt.exit()); await page.waitForTimeout(3500);
  }
  // outdoors: the sun shadow is still there
  await page.evaluate(() => { window.__gt.tp(-60, 30); window.__gt.player.face?.(0.6, 0.35); });
  await page.waitForTimeout(4000);
  const o = await measure();
  if (SHOTS) fs.writeFileSync(`${SHOTS}/bug-shadow-outdoor.png`, Buffer.from(o.png, "base64"));
  ok("outdoors: the sun casts shadows", o.casters.includes("DirectionalLight"), o.casters.join(","));
  ok("outdoors: the player still casts a shadow on the ground", o.halo > 150, `halo ${o.halo} px, mean −${o.mean}`);
  ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close();
  process.exit(results.every(Boolean) ? 0 : 1);
})();

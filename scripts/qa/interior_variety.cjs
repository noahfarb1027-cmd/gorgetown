#!/usr/bin/env node
/**
 * Interior "sameness" meter: renders N interiors through the QA build's dev page (client/dev/interior.html) and scores
 * every pair for visual similarity, so the generator variety pass can be measured before/after.
 *
 *   # 1. build the QA config into a scratch dir and serve it (any free port)
 *   cd client && npx vite build -c vite.qa.config.ts --outDir /tmp/gt-qa && npx vite preview -c vite.qa.config.ts --outDir /tmp/gt-qa --port 4391 --strictPort &
 *   # 2. measure
 *   node scripts/qa/interior_variety.cjs [--base http://localhost:4391] [--n 40] [--seed 1] [--rooms fac[:room],...]
 *        [--out /tmp/variety] [--shots docs/screens/variety-baseline] [--pairs 6] [--distinct] [--views 1|2] [--w 480 --h 300] [--json out.json] [--root <repo checkout for the sample data>]
 *
 * Sample (default): half spec'd buildings (client/public/campus/interiors.json; the entry room or a listed room r<i>),
 * half un-spec'd enterable buildings from places.json (generic fallback, client/src/interiors/rooms/generic.ts pickKind).
 * Each room is shot from its spawn point (?clean=1), optionally also turned 180° (--views 2, the two views are averaged).
 *
 * Features per shot (computed in the browser from the PNG, downscaled):
 *   hist  — 8x4x4 HSV colour histogram (128 bins), compared by histogram intersection (1 = identical colour mix)
 *   edge  — Sobel edge-magnitude map on a 32x20 grid, normalised; 1 - mean |a-b| (layout / furniture silhouettes)
 *   thumb — 16x10 luminance thumbnail, mean-centred; 1 - mean |a-b| (overall light distribution, window/ceiling placement)
 *   score = 0.4*hist + 0.3*edge + 0.3*thumb   (0..1; higher = more alike)
 * Reports mean / median / p90 of all pairs, the means within spec'd, within generic and across, the generic-kind
 * breakdown, and the most-similar pairs (side-by-side PNGs written to <shots>-<i>.png).
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf("--" + k); return i >= 0 ? a[i + 1] : d; };
const BASE = opt("base", "http://localhost:4391"), N = +opt("n", 40), SEED = +opt("seed", 1), VIEWS = +opt("views", 1);
const W = +opt("w", 480), H = +opt("h", 300), PAIRS = +opt("pairs", 6);
const OUT = opt("out", path.join(require("os").tmpdir(), "gt-variety")), SHOTS = opt("shots", null), JSON_OUT = opt("json", null);
const ROOT = opt("root", path.join(__dirname, "../.."));  // repo root whose client/public/campus data drives the sample
fs.mkdirSync(OUT, { recursive: true });

// deterministic PRNG for the sample
let s = SEED >>> 0 || 1; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const shuffle = (l) => { l = l.slice(); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };

function sample() {
  const specs = JSON.parse(fs.readFileSync(path.join(ROOT, "client/public/campus/interiors.json"), "utf8"));
  const places = JSON.parse(fs.readFileSync(path.join(ROOT, "client/public/campus/places.json"), "utf8"));
  if (opt("rooms", null)) return opt("rooms").split(",").map((t) => { const [fac, room] = t.split(":"); return { fac, room: room || null, spec: !!specs[fac], name: specs[fac]?.name ?? places[fac]?.name }; });
  const bl = JSON.parse(fs.readFileSync(path.join(ROOT, "client/public/campus/buildings.json"), "utf8"));
  const hasShell = new Set((Array.isArray(bl) ? bl : bl.buildings).map((b) => String(b.fac ?? b.code)));
  const spec = shuffle(Object.keys(specs).filter((f) => hasShell.has(f))).slice(0, Math.ceil(N / 2)).map((fac) => {
    const nr = (specs[fac].rooms || []).length, pick = Math.floor(rnd() * (nr + 1)); // entry or one of the rooms
    return { fac, room: pick === nr ? null : "r" + pick, spec: true, name: specs[fac].name };
  });
  const gen = shuffle(Object.keys(places).filter((f) => !specs[f] && places[f].enterable && hasShell.has(f))).slice(0, N - spec.length)
    .map((fac) => ({ fac, room: null, spec: false, name: places[fac].name }));
  return [...spec, ...gen];
}

// in-page feature extraction from a PNG data URL
const FEATURES = async (dataUrl) => {
  const img = new Image(); img.src = dataUrl; await img.decode();
  const grab = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
  const px = grab(96, 60), hist = new Array(128).fill(0);
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let hh = 0; if (d > 1e-6) hh = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const sat = mx ? d / mx : 0, hb = Math.min(7, Math.floor(hh / 6 * 8)), sb = Math.min(3, Math.floor(sat * 4)), vb = Math.min(3, Math.floor(mx * 4));
    hist[sat < 0.12 ? (0 * 16 + 0 * 4 + vb) + 0 : hb * 16 + sb * 4 + vb]++; // greys share hue bin 0 / sat bin 0
  }
  const n = px.length / 4; for (let i = 0; i < 128; i++) hist[i] /= n;
  const lum = (d, w, h) => { const o = new Float32Array(w * h); for (let i = 0; i < w * h; i++) o[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255; return o; };
  const L = lum(grab(128, 80), 128, 80), E = new Float32Array(32 * 20);
  for (let y = 1; y < 79; y++) for (let x = 1; x < 127; x++) {
    const p = (xx, yy) => L[yy * 128 + xx];
    const gx = p(x + 1, y - 1) + 2 * p(x + 1, y) + p(x + 1, y + 1) - p(x - 1, y - 1) - 2 * p(x - 1, y) - p(x - 1, y + 1);
    const gy = p(x - 1, y + 1) + 2 * p(x, y + 1) + p(x + 1, y + 1) - p(x - 1, y - 1) - 2 * p(x, y - 1) - p(x + 1, y - 1);
    E[Math.floor(y / 4) * 32 + Math.floor(x / 4)] += Math.hypot(gx, gy);
  }
  let em = 0; for (const v of E) em = Math.max(em, v); for (let i = 0; i < E.length; i++) E[i] = em ? E[i] / em : 0;
  const T = lum(grab(16, 10), 16, 10); let tm = 0; for (const v of T) tm += v / T.length; const thumb = Array.from(T, (v) => v - tm);
  return { hist, edge: Array.from(E), thumb, meanLum: tm, edgeDensity: E.reduce((x, y) => x + y, 0) / E.length };
};

const sim = (A, B) => {
  let hi = 0; for (let i = 0; i < 128; i++) hi += Math.min(A.hist[i], B.hist[i]);
  let ed = 0; for (let i = 0; i < A.edge.length; i++) ed += Math.abs(A.edge[i] - B.edge[i]); ed = 1 - ed / A.edge.length;
  let th = 0; for (let i = 0; i < A.thumb.length; i++) th += Math.abs(A.thumb[i] - B.thumb[i]); th = 1 - Math.min(1, (th / A.thumb.length) * 2);
  return { hist: hi, edge: ed, thumb: th, score: 0.4 * hi + 0.3 * ed + 0.3 * th };
};
const avgFeat = (fs_) => fs_.length === 1 ? fs_[0] : { hist: fs_[0].hist.map((_, i) => fs_.reduce((s, f) => s + f.hist[i], 0) / fs_.length), edge: fs_[0].edge.map((_, i) => fs_.reduce((s, f) => s + f.edge[i], 0) / fs_.length), thumb: fs_[0].thumb.map((_, i) => fs_.reduce((s, f) => s + f.thumb[i], 0) / fs_.length) };
const stats = (l) => { const v = l.slice().sort((x, y) => x - y), m = v.reduce((x, y) => x + y, 0) / (v.length || 1); return { n: v.length, mean: +m.toFixed(4), median: +(v[Math.floor(v.length / 2)] ?? 0).toFixed(4), p90: +(v[Math.floor(v.length * 0.9)] ?? 0).toFixed(4), max: +(v[v.length - 1] ?? 0).toFixed(4) }; };

(async () => {
  const rooms = sample();
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 200)));
  const done = [];
  for (const r of rooms) {
    const shots = [];
    for (let v = 0; v < VIEWS; v++) {
      const q = new URLSearchParams({ fac: r.fac, clean: "1" }); if (r.room) q.set("room", r.room);
      let url = `${BASE}/dev/interior.html?${q}`;
      try {
        await page.goto(url, { waitUntil: "load", timeout: 120000 });
        await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
        if (v === 1) await page.evaluate(() => { const ev = (t) => dispatchEvent(new KeyboardEvent(t, { code: "ArrowLeft" })); ev("keydown"); return new Promise((res) => setTimeout(() => { ev("keyup"); res(); }, 1745)); }); // ~180° at 1.8 rad/s
        await page.addStyleTag({ content: "#prompt,#info{display:none!important}" });
        await page.waitForTimeout(700);
        const meta = await page.evaluate(() => { const h = window.__handle?.(); return h ? { id: h.id, title: h.title } : null; });
        const file = path.join(OUT, `${r.fac}${r.room ? "_" + r.room : ""}_v${v}.png`);
        const buf = await page.screenshot({ path: file });
        const feat = await page.evaluate(FEATURES, "data:image/png;base64," + buf.toString("base64"));
        shots.push({ file, feat, meta });
      } catch (e) { console.log(`[skip] ${r.fac}${r.room ? ":" + r.room : ""} — ${e.message.split("\n")[0]}`); }
    }
    if (!shots.length) continue;
    const kind = String(shots[0].meta?.id ?? "?").split(":").slice(1).join(":") || "?";
    done.push({ ...r, kind, title: shots[0].meta?.title, file: shots[0].file, files: shots.map((s) => s.file), feat: avgFeat(shots.map((s) => s.feat)), meanLum: shots[0].feat.meanLum, edgeDensity: shots[0].feat.edgeDensity });
    process.stdout.write(`. ${r.fac}${r.room ? ":" + r.room : ""} [${r.spec ? "spec" : "generic"}] ${kind}\n`);
  }

  const pairs = [];
  for (let i = 0; i < done.length; i++) for (let j = i + 1; j < done.length; j++) pairs.push({ i, j, ...sim(done[i].feat, done[j].feat) });
  pairs.sort((x, y) => y.score - x.score);
  const pick = (f) => pairs.filter(f).map((p) => p.score);
  const report = {
    base: BASE, rooms: done.length, views: VIEWS, weights: "0.4 hist + 0.3 edge + 0.3 thumb",
    all: stats(pairs.map((p) => p.score)), hist: stats(pairs.map((p) => p.hist)), edge: stats(pairs.map((p) => p.edge)), thumb: stats(pairs.map((p) => p.thumb)),
    specSpec: stats(pick((p) => done[p.i].spec && done[p.j].spec)), genGen: stats(pick((p) => !done[p.i].spec && !done[p.j].spec)), cross: stats(pick((p) => done[p.i].spec !== done[p.j].spec)),
    sameKindGeneric: stats(pick((p) => !done[p.i].spec && !done[p.j].spec && done[p.i].kind === done[p.j].kind)),
    over080: pairs.filter((p) => p.score >= 0.8).length, over085: pairs.filter((p) => p.score >= 0.85).length,
    perRoom: done.map((d, k) => ({ fac: d.fac, room: d.room, spec: !!d.spec, kind: d.kind, name: d.name, meanSim: +stats(pairs.filter((p) => p.i === k || p.j === k).map((p) => p.score)).mean })).sort((x, y) => y.meanSim - x.meanSim),
    top: pairs.slice(0, 20).map((p) => ({ a: `${done[p.i].fac}${done[p.i].room ? ":" + done[p.i].room : ""} ${done[p.i].name ?? ""} [${done[p.i].kind}]`, b: `${done[p.j].fac}${done[p.j].room ? ":" + done[p.j].room : ""} ${done[p.j].name ?? ""} [${done[p.j].kind}]`, score: +p.score.toFixed(4), hist: +p.hist.toFixed(3), edge: +p.edge.toFixed(3), thumb: +p.thumb.toFixed(3) })),
  };
  console.log(JSON.stringify({ ...report, perRoom: report.perRoom.slice(0, 10) }, null, 1));
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(report, null, 1));

  if (SHOTS) { // side-by-side images of the most-similar pairs
    fs.mkdirSync(path.dirname(path.resolve(SHOTS)), { recursive: true });
    const sp = await b.newPage({ viewport: { width: W * 2 + 12, height: H + 40 }, deviceScaleFactor: 1 });
    // --distinct: skip pairs of same-named buildings (e.g. the East Hill Plaza units) and show each room at most once
    const used = new Set(), shotPairs = a.includes("--distinct") ? pairs.filter((p) => { if (done[p.i].name === done[p.j].name || used.has(p.i) || used.has(p.j)) return false; used.add(p.i); used.add(p.j); return true; }) : pairs;
    for (let k = 0; k < Math.min(PAIRS, shotPairs.length); k++) {
      const p = shotPairs[k], A = done[p.i], B = done[p.j];
      const cell = (d) => `<div><img src="data:image/png;base64,${fs.readFileSync(d.file).toString("base64")}"><p>${d.fac}${d.room ? ":" + d.room : ""} ${(d.name ?? "").replace(/</g, "")} · ${d.spec ? "spec" : "generic"} · ${d.kind}</p></div>`;
      await sp.setContent(`<style>body{margin:0;background:#111;color:#eee;font:12px sans-serif}#g{display:flex;gap:12px}img{width:${W}px;height:${H}px;display:block}p{margin:2px 4px}h1{font-size:12px;margin:2px 4px}</style><h1>#${k + 1} similarity ${p.score.toFixed(3)} (hist ${p.hist.toFixed(2)} · edge ${p.edge.toFixed(2)} · thumb ${p.thumb.toFixed(2)})</h1><div id="g">${cell(A)}${cell(B)}</div>`);
      await sp.screenshot({ path: `${SHOTS}-${k + 1}.png`, fullPage: true });
    }
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

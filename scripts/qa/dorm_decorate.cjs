#!/usr/bin/env node
/**
 * Dorm decorate QA (docs/DORMS.md, docs/SPECS.md §10): for several halls, on a fresh free-roam profile, through the real
 * UI — Phone → Store → Decor → "Go to my room", Decorate, pick a piece, click the floor, Place — then checks the layout
 * is saved (localStorage gt_dorm_layout_v1, the hall's template), survives leaving and re-entering, and that every
 * placed piece lies inside that hall's room. Also seeds layouts saved before rooms were per-hall (old template boxes,
 * and Jameson's old "modern" template) and checks they are fitted into the new room and re-saved, not lost.
 * Reports renderer draw calls in the decorated room.
 *
 * Usage: node scripts/qa/dorm_decorate.cjs [base=http://localhost:4173]   (a frozen `vite build --mode qa` build)
 *        GT_QA_OUT=<dir> writes a screenshot per hall; GT_QA_ONLY=3203,3202 runs only those halls (and their legacy seeds).
 */
const { chromium } = require("playwright");
const base = (process.argv[2] || "http://localhost:4173").replace(/\/$/, "");
const out = process.env.GT_QA_OUT || null; if (out) require("fs").mkdirSync(out, { recursive: true });
// hall → room box (shared/dorm.ts ROOM_DIMS) for the bounds check
const HALLS = [
  { fac: "3026", t: "midcentury", w: 3.65, d: 5.45, name: "Mary Donlon" },
  { fac: "3206", t: "midcentury", w: 3.4, d: 4.1, name: "Low Rise 6" },
  { fac: "3221", t: "modern", w: 3.8, d: 4.8, name: "Toni Morrison" },
  { fac: "3009", t: "gothic", w: 3.5, d: 4.9, name: "Balch" },
  { fac: "3203", t: "modern", w: 3.1, d: 4.9, name: "Mews (photo-fitted)" },
  { fac: "3202", t: "modern", w: 3.4, d: 4.4, name: "Court-Kay-Bauer (photo-fitted)" },
];
const ITEMS = { rug_round_cream: 1, beanbag_red: 1, plant_monstera: 1, poster_lake: 1, lamp_desk: 1, bookshelf: 1 };
// layouts saved by the old fixed-size template rooms (shared/dorm.ts TEMPLATES before per-hall rooms)
const LEGACY = {
  "3026": { v: 1, t: "midcentury", items: [{ d: "rug_checker", x: 0, y: 0, z: -2.25, r: 0 }, { d: "fridge_mini", x: 0, y: 0, z: -0.25, r: 2 }, { d: "bookshelf", x: -1.85, y: 0, z: -2.05, r: 1 }, { d: "beanbag_navy", x: 0.25, y: 0, z: -2.5, r: 0 }, { d: "tapestry_sunset", x: -2.0, y: 1.5, z: -3.5, r: 0, s: "w" }, { d: "record_player", x: 0.5, y: 0.74, z: -4.25, r: 0 }] },
  // a Mews layout saved in the old 3.4 × 4.6 m box (before the player-photo refit to 3.1 × 4.9 m)
  "3203": { v: 1, t: "modern", items: [{ d: "rug_shag_red", x: 0, y: 0, z: -2.25, r: 0 }, { d: "lamp_floor", x: -1.25, y: 0, z: -0.75, r: 0 }, { d: "poster_space", x: 1.7, y: 1.5, z: -2.375, r: 0, s: "e" }] },
  "3201": { v: 1, t: "modern", items: [{ d: "rug_shag_red", x: 0, y: 0, z: -2.25, r: 0 }, { d: "lamp_floor", x: -0.75, y: 0, z: -2.0, r: 0 }, { d: "poster_space", x: 1.9, y: 1.5, z: -2.375, r: 0, s: "e" }] },
};
const LEGACY_INV = { rug_checker: 1, fridge_mini: 1, bookshelf: 1, beanbag_navy: 1, tapestry_sunset: 1, record_player: 1, rug_shag_red: 1, lamp_floor: 1, poster_space: 1 };

let failed = 0; const ok = (m, c) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) failed++; };

async function boot(b, setup) {
  const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await p.evaluate((s) => { localStorage.clear(); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); }, setup);
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#no", { timeout: 90000 }); await p.click("button#no"); // landing "Are you at Cornell?" → No = open world
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.phone, null, { timeout: 240000 });
  const cr = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 60000 }).catch(() => null); if (cr) await p.evaluate(() => document.querySelector(".gt-creator [data-a=done]").click());
  const fr = await p.waitForSelector(".sy-opt[data-m=free]", { timeout: 15000 }).catch(() => null); if (fr) await p.evaluate(() => document.querySelector(".sy-opt[data-m=free]").click());
  await p.waitForTimeout(1500);
  return { p, errors };
}
async function goHome(p) {
  await p.evaluate(() => window.__gt.extras.phone.open("Store"));
  await p.waitForTimeout(500);
  // DOM clicks: a software-GL frame can take longer than Playwright's actionability wait
  await p.evaluate(() => document.querySelector("[data-sec=decor]")?.click()); await p.waitForTimeout(400);
  await p.waitForSelector("[data-home]", { timeout: 10000 }); await p.evaluate(() => document.querySelector("[data-home]").click());
  return p.waitForFunction(() => /:dorm:/.test(window.__gt.inside()?.id ?? ""), null, { timeout: 120000, polling: 250 }).then(() => true).catch(() => false);
}
const layout = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("gt_dorm_layout_v1") ?? "null"));
const inBox = (L, H) => (L?.items ?? []).every((it) => it.s === "e" || it.s === "w" ? Math.abs(Math.abs(it.x) - H.w / 2) < 0.02 && it.z <= 0.01 && it.z >= -H.d - 0.01 : Math.abs(it.x) <= H.w / 2 + 0.01 && it.z <= 0.01 && it.z >= -H.d - 0.01);
const draws = (p) => p.evaluate(() => { const r = window.__gt.world?.renderer; return r ? r.info.render.calls : null; });

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const only = (process.env.GT_QA_ONLY || "").split(",").filter(Boolean), want = (fac) => !only.length || only.includes(fac);
  for (const H of HALLS) {
    if (!want(H.fac)) continue;
    const { p, errors } = await boot(b, { gt_dorm: H.fac, gt_decor_v1: { v: 1, items: ITEMS } });
    ok(`${H.name}: Phone → Store → Go to my room enters the room`, await goHome(p));
    await p.waitForTimeout(2000);
    const before = await draws(p);
    const id = await p.evaluate(() => window.__gt.inside()?.id);
    // Decorate → pick the first piece → click the floor in front → Place
    await p.waitForSelector(".dm-ui [data-a=toggle]", { timeout: 20000 }); await p.evaluate(() => document.querySelector(".dm-ui [data-a=toggle]").click()); await p.waitForTimeout(500);
    let placed = 0;
    // two floor pieces and a print on a wall
    // (the last points reach past the player down a narrow room's aisle — Mews: the bed/desk/bureau runs leave a ~1 m aisle)
    const FLOOR = [[0.5, 0.78], [0.42, 0.72], [0.58, 0.72], [0.5, 0.66], [0.35, 0.8], [0.65, 0.8], [0.5, 0.88], [0.3, 0.7], [0.7, 0.7], [0.5, 0.6], [0.5, 0.56], [0.5, 0.52], [0.56, 0.45], [0.6, 0.42], [0.56, 0.38], [0.62, 0.48]];
    const WALL = [[0.5, 0.3], [0.42, 0.25], [0.6, 0.25], [0.3, 0.35], [0.7, 0.35], [0.5, 0.4], [0.2, 0.3], [0.8, 0.3], [0.35, 0.2], [0.65, 0.2], [0.15, 0.2], [0.85, 0.2], [0.1, 0.3], [0.9, 0.3], [0.25, 0.15], [0.75, 0.15], [0.92, 0.16], [0.9, 0.22]];
    // fallback: a fine sweep of the view (right of the decor panel, clear of the HUD) for rooms where only a narrow
    // strip is free (the Mews double: a beanbag fits only on the centre line of the aisle)
    const sweep = (x0, x1, y0, y1) => { const o = []; for (let y = y0; y <= y1 + 1e-6; y += 0.04) for (let x = x0; x <= x1 + 1e-6; x += 0.025) if (!(y < 0.12 && x > 0.68)) o.push([x, y]); return o; };
    for (const [d, pts] of [["rug_round_cream", FLOOR], ["beanbag_red", [...FLOOR, ...sweep(0.36, 0.72, 0.3, 0.62)]], ["poster_lake", [...WALL, ...sweep(0.36, 0.95, 0.06, 0.42)]]]) {
      const got = await p.evaluate((d) => { const it = document.querySelector(`.dm-ui .dm-item[data-d="${d}"]:not([disabled])`); if (!it) return false; it.click(); return true; }, d); if (!got) continue;
      await p.waitForTimeout(500);
      for (const [fx, fy] of pts) {
        const n0 = (await layout(p))?.items?.length ?? 0;
        await p.mouse.move(1100 * fx, 700 * fy); await p.waitForTimeout(400);
        await p.mouse.click(1100 * fx, 700 * fy); await p.waitForTimeout(700);
        if (((await layout(p))?.items?.length ?? 0) > n0) { placed++; break; }
      }
      await p.evaluate(() => document.querySelector(".dm-ui .dm-tool [data-a=cancel]")?.click()); await p.waitForTimeout(300);
    }
    const L = await layout(p);
    ok(`${H.name} (${id}): placed ${placed} piece(s) by clicking the floor; saved layout t=${L?.t} with ${L?.items?.length ?? 0} item(s)`, placed >= 2 && L?.t === H.t && (L?.items?.length ?? 0) === placed);
    ok(`${H.name}: saved pieces inside the ${H.w} × ${H.d} m room`, inBox(L, H));
    const after = await draws(p);
    console.log(`      draw calls in the room: ${before} before decor, ${after} with ${placed} piece(s)`);
    if (out) await p.screenshot({ path: `${out}/decorate-${H.fac}.png` });
    // leave and come back: the layout is still there
    await p.evaluate(() => window.__gt.exit()); await p.waitForTimeout(2500);
    const back = await goHome(p); await p.waitForTimeout(1500); const L2 = await layout(p);
    ok(`${H.name}: re-entering (${back}) keeps the layout (${L2?.items?.length ?? 0} of ${placed}: ${JSON.stringify(L2?.items?.map((i) => i.d))})`, back && (L2?.items?.length ?? 0) === placed);
    ok(`${H.name}: no page errors (${errors.slice(0, 2).join(" | ")})`, errors.length === 0);
    await p.close();
  }
  // layouts saved before rooms became per-hall: fitted, re-saved, nothing silently lost
  for (const [fac, L0] of Object.entries(LEGACY)) {
    if (!want(fac)) continue;
    const H = fac === "3201" ? { fac, t: "midcentury", w: 3.5, d: 4.3, name: "Jameson (was modern)" } : HALLS.find((h) => h.fac === fac);
    const { p, errors } = await boot(b, { gt_dorm: fac, gt_decor_v1: { v: 1, items: LEGACY_INV }, gt_dorm_layout_v1: L0 });
    ok(`${H.name}: legacy layout — enters the room`, await goHome(p));
    await p.waitForTimeout(1500);
    const L = await layout(p), kept = L?.items?.length ?? 0;
    ok(`${H.name}: legacy ${L0.t} layout of ${L0.items.length} fitted as t=${L?.t}: ${kept} kept (${L0.items.length - kept} back in storage), all inside ${H.w} × ${H.d} m`, L?.t === H.t && kept >= L0.items.length - 2 && inBox(L, H));
    ok(`${H.name}: no page errors (${errors.slice(0, 2).join(" | ")})`, errors.length === 0);
    await p.close();
  }
  await b.close();
  console.log(failed ? `\n${failed} check(s) failed` : "\nall dorm decorate checks passed");
  process.exit(failed ? 1 : 0);
})();

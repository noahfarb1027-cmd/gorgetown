#!/usr/bin/env node
// Phone redesign bot (client/src/ui/phone/): five plain tabs, no sub-tabs, one badge, everything within two taps.
//   - tabs: Home / Inbox / Activities / Collection / Settings, no nested tab bars
//   - every feature reachable in ≤ 2 taps after the phone opens (real clicks, counted): store, dorm decor, friends,
//     map / travel, settings (and the full sheet), market, Bux history, inbox, activities, collection;
//     in Story Mode also the current objective, quests and the story record
//   - unread badge: a seeded unread text shows "1" on the phone button and the Inbox tab, Home lists it under New,
//     opening the Inbox clears both
//   - 390 px phone: the sheet fits, no horizontal overflow, every tab label fully visible
//   - no page errors
//   - roominess ("phone way too cramped"), measured before / after at 1280×800, 960×600 and 390×844: panel size, type
//     sizes, row heights, rows that fit on the Activities screen, clipped / overlapping parts
// Usage: node scripts/qa/phone.cjs <afterUrl=http://localhost:4790> [beforeUrl] [midUrl]   (before / mid: screenshots
// and measurements only; mid = an intermediate build to compare, e.g. the first five-tab version)
// Screens: docs/screens/phone-{before,after}-*.png. One headless Chromium at a time.
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const after = process.argv[2] || "http://localhost:4790", before = process.argv[3] || null, mid = process.argv[4] || null;
const shots = require("./lib/docs.cjs").shotsDir("phone"); fs.mkdirSync(shots, { recursive: true });
const results = {}; const ok = (k, v, d = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (d ? `  (${d})` : "")); };
const ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const SEED = { id: 1, kind: "event", from: "Campus alert", text: "Free pizza outside Willard Straight Hall! First ones there get it.", at: Date.now() - 60000, clock: "Mon 2:10 PM" };

async function enter(b, base, o = {}) {
  const ctx = await b.newContext({ viewport: o.vp ?? { width: 1100, height: 700 }, ...(o.mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const p = await ctx.newPage();
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  // a fresh device with one unread text waiting, no first-visit tour (onboarding.ts), look already set
  await p.addInitScript((seed) => {
    if (sessionStorage.getItem("qa_seeded")) return; sessionStorage.setItem("qa_seeded", "1");
    localStorage.setItem("gt_inbox", JSON.stringify([seed])); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_onboard", "done");
    localStorage.setItem("gt_ctl", JSON.stringify({ move: true, e: true, b: true, m: true }));
  }, SEED);
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0", { timeout: 120000 });
  await p.waitForFunction(() => document.querySelector("button#no, button#open, button#yes, #gname"), null, { timeout: 120000 });
  if (o.story) {
    if (await p.locator("button#yes").count()) { await tapEl(p, "button#yes"); await p.waitForTimeout(600); }
    await p.waitForSelector("button#story", { timeout: 15000 }); await tapEl(p, "button#story");
  } else if (await p.locator("button#open").count()) await tapEl(p, "button#open");
  else if (await p.locator("button#no").count()) { await tapEl(p, "button#no"); await p.waitForTimeout(800); if (await p.locator("button#open").count()) await tapEl(p, "button#open"); }
  else { await p.fill("#gname", "Phone Bot"); await p.keyboard.press("Enter"); }
  await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 200000 });
  await p.waitForTimeout(2500);
  for (let i = 0; i < 3; i++) { // creator (Story Mode makes a student once) / story intro cards
    await p.evaluate(() => document.querySelector('.gt-creator-card [data-a="done"]')?.click());
    await p.waitForTimeout(1500);
  }
  return { ctx, p, errors };
}
/** A real click event on the element (Playwright's own click waits for two identical animation frames, which takes
 *  minutes at the ~1 fps software GL draws here). */
const tapEl = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, sel);
const shot = (p, name) => p.screenshot({ path: path.join(shots, name) });
// taps are counted from an open phone; the button may be locked for a while in Story Mode's orientation (story/lock.ts),
// so fall back to opening it directly
const openPhone = async (p) => { await p.evaluate(() => { const ph = window.__gt.extras.phone; ph.close(); document.querySelector(".gt-phone-btn").click(); if (!ph.isOpen) ph.open(); }); await p.waitForTimeout(300); };
/** Click `sels` in order inside the open phone (a real tap each), then check `done`. Returns the taps used or -1. */
async function reach(p, sels, done) {
  await openPhone(p);
  let taps = 0;
  for (const s of sels) {
    const vis = await p.evaluate((q) => { const e = document.querySelector(q); return !!e && e.getClientRects().length > 0; }, s);
    if (!vis) return { taps: -1, why: `missing ${s} · ${await p.evaluate(() => { const ph = document.querySelector(".gt-phone"); return `phone ${ph.hidden ? "closed" : "open"}, tabs ${[...ph.querySelectorAll("[data-tab]")].map((t) => t.dataset.tab).join("/")}, scrim ${!!document.querySelector(".sy-scrim")}`; })}` };
    await tapEl(p, s); taps++; await p.waitForTimeout(350);
  }
  const d = await p.evaluate(done);
  return { taps: d ? taps : -1, why: d ? "" : "not reached" };
}

async function afterChecks(b) {
  if (process.env.PHONE_ONLY === "story") return storyChecks(b);
  const { ctx, p, errors } = await enter(b, after);
  // ── structure ──
  await openPhone(p);
  const tabs = await p.evaluate(() => [...document.querySelectorAll(".gt-phone .ph-tabs [data-tab]")].map((t) => t.dataset.tab));
  ok("five plain tabs: Home / Inbox / Activities / Collection / Settings", tabs.join(",") === "Home,Inbox,Activities,Collection,Settings", tabs.join(", "));
  ok("opens on Home with one lead card", await p.evaluate(() => document.querySelectorAll(".gt-phone .pn-lead").length === 1));
  // ── unread badge (one style, unread texts only) ──
  const badge = await p.evaluate(() => ({ btn: document.querySelector(".gt-phone-btn .ph-badge")?.hidden === false ? document.querySelector(".gt-phone-btn .ph-badge").textContent : null, tab: (() => { const e = document.querySelector('.gt-phone [data-tab="Inbox"] .ph-badge'); return e && !e.hidden ? e.textContent : null; })(), others: document.querySelectorAll(".gt-phone .ph-badge:not([hidden])").length }));
  ok("unread text: badge \"1\" on the phone button and the Inbox tab, nowhere else", badge.btn === "1" && badge.tab === "1" && badge.others === 1, JSON.stringify(badge));
  ok("Home leads with / lists the unread text", await p.evaluate(() => /Free pizza/.test(document.querySelector(".gt-phone .ph-body").innerText)));
  await shot(p, "phone-after-home.png");
  await tapEl(p, '.gt-phone [data-tab="Inbox"]'); await p.waitForTimeout(300);
  await shot(p, "phone-after-inbox.png");
  const cleared = await p.evaluate(() => ({ btn: document.querySelector(".gt-phone-btn .ph-badge").hidden, tab: document.querySelector('.gt-phone [data-tab="Inbox"] .ph-badge').hidden, hl: !!document.querySelector(".gt-phone .pn-msg.new") }));
  ok("opening the Inbox clears the badge (the text stays highlighted while you look)", cleared.btn && cleared.tab && cleared.hl, JSON.stringify(cleared));
  for (const t of ["Activities", "Collection", "Settings"]) { await tapEl(p, `.gt-phone [data-tab="${t}"]`); await p.waitForTimeout(400); await shot(p, `phone-after-${t.toLowerCase()}.png`); }
  ok("no nested tab bars or sub-tabs", await p.evaluate(() => document.querySelectorAll(".gt-phone .ph-tabs").length === 1 && !document.querySelector(".gt-phone [data-sub]")));
  // ── every feature within two taps of opening the phone ──
  const F = {
    "Inbox": [['[data-tab="Inbox"]'], () => !!document.querySelector(".gt-phone .pn-msg")],
    "Activities (games + missions, one list)": [['[data-tab="Activities"]'], () => document.querySelectorAll(".gt-phone .pn-row").length > 3],
    "A game's details (Go there)": [['[data-tab="Activities"]', '.gt-phone .pn-row[data-page^="act:"]'], () => !!document.querySelector('.gt-phone .pn-facts') && !!document.querySelector(".gt-phone [data-go]")],
    "Collection": [['[data-tab="Collection"]'], () => /Rank/.test(document.querySelector(".gt-phone .ph-body").innerText)],
    "Settings": [['[data-tab="Settings"]'], () => !!document.querySelector(".gt-phone [data-q]")],
    "Every setting (full sheet)": [['[data-tab="Settings"]', ".gt-phone [data-allset]"], () => !!window.__gt.settings?.isOpen || !!document.querySelector(".gt-set:not([hidden])")],
    "Store": [['.gt-phone [data-page="Store"]'], () => !!document.querySelector(".gt-phone .ph-custom .st-bal")],
    "Dorm decor": [['.gt-phone [data-page="Dorm"]'], () => !!document.querySelector('.gt-phone [data-sec="decor"].on')],
    "Friends": [['.gt-phone [data-page="Friends"]'], () => /Friends/.test(document.querySelector(".gt-phone .pn-ptitle")?.textContent ?? "")],
    "Map / travel": [['.gt-phone [data-map-open]'], () => !!document.querySelector('.gt-sheet[data-kind="map"][aria-hidden="false"]')],
    "Market": [['[data-tab="Collection"]', '.gt-phone [data-page="Market"]'], () => !!document.querySelector(".gt-phone .ph-custom") && document.querySelector(".gt-phone .pn-ptitle")?.textContent === "Market"],
    "Bux history": [['[data-tab="Collection"]', '.gt-phone [data-page="Wallet"]'], () => !!document.querySelector(".gt-phone .ph-bal")],
  };
  const taps = {};
  for (const [k, [sels, done]] of Object.entries(F)) {
    await p.evaluate(() => { window.__gt.hud.closePanels(); window.__gt.settings?.close?.(); });
    const r = await reach(p, sels.map((s) => (s.startsWith(".gt-phone") ? s : `.gt-phone ${s}`)), done);
    taps[k] = r.taps;
    ok(`${k}: ${r.taps} tap${r.taps === 1 ? "" : "s"}`, r.taps > 0 && r.taps <= 2, r.why);
    if (k === "Dorm decor") await shot(p, "phone-after-dorm.png");
  }
  await p.evaluate(() => { window.__gt.hud.closePanels(); window.__gt.settings?.close?.(); window.__gt.extras.phone.close(); });
  // legacy names still open the right place (story/tutorial.ts, other QA bots)
  const legacy = await p.evaluate(() => { const ph = window.__gt.extras.phone, r = {}; for (const t of ["Story", "Inbox", "Missions", "Store", "Settings", "Activities"]) { ph.open(t); r[t] = ph.view.page ?? ph.view.tab; } ph.close(); return r; });
  ok("legacy tab names map: Story→Home, Missions→Activities, Store→page", legacy.Story === "Home" && legacy.Missions === "Activities" && legacy.Store === "Store" && legacy.Inbox === "Inbox", JSON.stringify(legacy));
  ok(`no page errors (${errors.length})`, errors.length === 0);
  await ctx.close();

  // ── 390 px phone ──
  const m = await enter(b, after, { vp: { width: 390, height: 844 }, mobile: true });
  await tapEl(m.p, ".gt-phone-btn"); await m.p.waitForTimeout(500);
  const fit = await m.p.evaluate(() => {
    const ph = document.querySelector(".gt-phone"), r = ph.getBoundingClientRect(), body = ph.querySelector(".ph-body"), nav = ph.querySelector(".ph-tabs");
    const clipped = [...nav.querySelectorAll("button")].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.dataset.tab);
    return { w: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right), bodyOver: body.scrollWidth - body.clientWidth, navOver: nav.scrollWidth - nav.clientWidth, clipped, page: document.documentElement.scrollWidth };
  });
  ok("390 px: the phone fits the screen, nothing scrolls sideways, every tab label whole", fit.w <= 390 && fit.left >= 0 && fit.right <= 390 && fit.bodyOver <= 1 && fit.navOver <= 1 && !fit.clipped.length && fit.page <= 390, JSON.stringify(fit));
  await shot(m.p, "phone-after-mobile-home.png");
  await tapEl(m.p, '.gt-phone [data-tab="Activities"]'); await m.p.waitForTimeout(400);
  const fit2 = await m.p.evaluate(() => { const body = document.querySelector(".gt-phone .ph-body"); return body.scrollWidth - body.clientWidth; });
  ok("390 px: Activities rows fit", fit2 <= 1, `${fit2}px over`);
  await shot(m.p, "phone-after-mobile-activities.png");
  ok(`390 px: no page errors (${m.errors.length})`, m.errors.length === 0);
  await m.ctx.close();

  await storyChecks(b);
}

async function storyChecks(b) {
  // ── Story Mode (local student in a build without sign-in): objective on Home, quests, the record ──
  const s = await enter(b, after, { story: true }).catch((e) => { console.log("story entry failed:", e.message.slice(0, 120)); return null; });
  if (s) {
    await s.p.evaluate(() => { const st = window.__gt.extras.story; try { st.dev.skipTut(); } catch { /* not in the orientation */ } });
    await s.p.waitForTimeout(1500);
    await s.p.evaluate(() => document.querySelectorAll(".sy-scrim button, .sy-title").forEach((b) => b.click?.())); await s.p.waitForTimeout(800);
    for (let i = 0; i < 40; i++) { // the orientation may (re)start once the intro has played: skip it until it's done
      const t = await s.p.evaluate(() => { const st = window.__gt.extras.story; const t = st.dev.tut(); if (t.stage !== "done" || Object.values(t.locks).some(Boolean)) { try { st.dev.skipTut(); } catch { /* */ } return false; } return true; });
      if (t) break; await s.p.waitForTimeout(1500);
    }
    const active = await s.p.evaluate(() => !!window.__gt.extras.story.active);
    ok("Story Mode is running (local student)", active);
    if (active) {
      const home = await reach(s.p, [], () => /STORY/.test(document.querySelector(".gt-phone .pn-lead")?.innerText ?? ""));
      ok("Story: the current objective leads Home (0 taps)", home.taps === 0, home.why);
      await shot(s.p, "phone-after-story-home.png");
      const q = await reach(s.p, ['.gt-phone [data-tab="Activities"]'], () => /Now/i.test(document.querySelector(".gt-phone .pn-tag.now")?.textContent ?? ""));
      ok("Story: quests in Activities (1 tap)", q.taps === 1, q.why);
      const rec = await reach(s.p, ['.gt-phone [data-tab="Collection"]', '.gt-phone [data-page="Record"]'], () => !!document.querySelector(".gt-phone .sy-req"));
      ok("Story: graduation requirements, transcripts, yearbook: Collection → Your story record (2 taps)", rec.taps === 2, rec.why);
      await shot(s.p, "phone-after-story-collection.png");
      const mode = await reach(s.p, ['.gt-phone [data-tab="Settings"]'], () => !!document.querySelector(".gt-phone .ph-set-extra [data-sw], .gt-phone .ph-set-extra button"));
      ok("Story: switch mode / restart in Settings (1 tap)", mode.taps === 1, mode.why);
      ok("phone.tab reports \"Story\" on Home while a story runs (story/tutorial.ts)", await s.p.evaluate(() => { const ph = window.__gt.extras.phone; ph.close(); ph.open(); const t = ph.tab; ph.close(); return t === "Story"; }));
    }
    ok(`Story: no page errors (${s.errors.length})`, s.errors.length === 0);
    await s.ctx.close();
  }
}

/** Roominess at one viewport: open the phone on its Activities list (every build has one) and measure. */
async function measure(b, base, label, vp) {
  const mobile = vp.width < 500;
  const { ctx, p } = await enter(b, base, { vp, mobile });
  await openPhone(p);
  await tapEl(p, '.gt-phone [data-tab="Activities"]'); await p.waitForTimeout(500);
  const m = await p.evaluate(() => {
    const ph = document.querySelector(".gt-phone"), R = ph.getBoundingClientRect(), body = ph.querySelector(".ph-body"), nav = ph.querySelector(".ph-tabs"), B = body.getBoundingClientRect();
    const fs = (q) => { const e = ph.querySelector(q); return e ? parseFloat(getComputedStyle(e).fontSize) : null; };
    const rows = [...ph.querySelectorAll(".ph-body .pn-row, .ph-body .pn-item, .ph-body .ph-row")];
    const hs = rows.map((r) => r.getBoundingClientRect().height);
    const fit = rows.filter((r) => { const q = r.getBoundingClientRect(); return q.top >= B.top - 1 && q.bottom <= B.bottom + 1; }).length;
    const tabsBtn = [...nav.querySelectorAll("button")];
    const clipped = tabsBtn.filter((t) => t.scrollWidth > t.clientWidth + 1 || [...t.querySelectorAll("span")].some((s) => !s.classList.contains("ph-badge") && s.scrollWidth > s.clientWidth + 1)).map((t) => t.dataset.tab);
    const offscreen = tabsBtn.filter((t) => { const q = t.getBoundingClientRect(); return q.right > R.right + 1 || q.left < R.left - 1; }).map((t) => t.dataset.tab);
    const head = ph.querySelector(".ph-head").getBoundingClientRect(), N = nav.getBoundingClientRect();
    const overlap = (a, c) => a.bottom > c.top + 1 && c.bottom > a.top + 1;
    return { panel: `${Math.round(R.width)}×${Math.round(R.height)}`, panelShare: +(R.width * R.height / (innerWidth * innerHeight)).toFixed(2),
      tabFont: fs(".ph-tabs button"), titleFont: fs(".ph-body .pn-t, .ph-body .ph-t"), metaFont: fs(".ph-body .pn-s, .ph-body .ph-s"), tabHeight: Math.round(tabsBtn[0]?.getBoundingClientRect().height ?? 0),
      rowHeight: hs.length ? Math.round(hs.reduce((a, c) => a + c, 0) / hs.length) : 0, rowsFit: fit, rows: rows.length, tabs: tabsBtn.length,
      clippedTabs: [...clipped, ...offscreen], bodyOverflowX: body.scrollWidth - body.clientWidth, offViewport: R.right > innerWidth + 1 || R.bottom > innerHeight + 1 || R.left < -1,
      overlap: overlap(head, B) || overlap(N, B) };
  });
  await shot(p, `phone-${label}-${vp.width}x${vp.height}.png`);
  await ctx.close();
  return m;
}
const VPS = [{ width: 1280, height: 800 }, { width: 960, height: 600 }, { width: 390, height: 844 }];

async function beforeShots(b) {
  const { ctx, p } = await enter(b, before);
  await p.evaluate(() => document.querySelector(".gt-phone-btn").click()); await p.waitForTimeout(500);
  await shot(p, "phone-before-open.png");
  const tabs = await p.evaluate(() => [...document.querySelectorAll(".gt-phone .ph-tabs [data-tab]")].map((t) => t.dataset.tab));
  console.log("[before] tabs:", tabs.join(", "));
  for (const t of ["Inbox", "Missions", "Collection"]) { if (await tapEl(p, `.gt-phone [data-tab="${t}"]`)) { await p.waitForTimeout(400); await shot(p, `phone-before-${t.toLowerCase()}.png`); } }
  await ctx.close();
  const m = await enter(b, before, { vp: { width: 390, height: 844 }, mobile: true });
  await tapEl(m.p, ".gt-phone-btn"); await m.p.waitForTimeout(500);
  const fit = await m.p.evaluate(() => { const nav = document.querySelector(".gt-phone .ph-tabs"); return { tabs: nav.querySelectorAll("button").length, navOver: nav.scrollWidth - nav.clientWidth }; });
  console.log("[before] 390 px tab bar:", JSON.stringify(fit));
  await shot(m.p, "phone-before-mobile.png");
  await m.ctx.close();
}

(async () => {
  const b = await chromium.launch({ args: ARGS });
  const table = [];
  try {
    if (before && !process.env.PHONE_ONLY) await beforeShots(b);
    for (const [label, url] of [["before", before], ["mid", mid], ["after", after]]) {
      if (!url || process.env.PHONE_ONLY) continue;
      for (const vp of VPS) { const m = await measure(b, url, label, vp); table.push({ build: label, vp: `${vp.width}×${vp.height}`, ...m }); console.log(`[measure] ${label} ${vp.width}×${vp.height}`, JSON.stringify(m)); }
    }
    for (const r of table.filter((t) => t.build === "after")) {
      ok(`roomy at ${r.vp}: type ≥ 15 px, rows ≥ 64 px, tabs whole, nothing clipped or overlapping`, r.metaFont >= 14.5 && r.titleFont >= 20 && r.rowHeight >= 64 && !r.clippedTabs.length && r.bodyOverflowX <= 1 && !r.offViewport && !r.overlap, JSON.stringify(r));
    }
    await afterChecks(b);
  } finally { await b.close(); }
  if (table.length) {
    const cols = ["build", "vp", "panel", "panelShare", "tabFont", "titleFont", "metaFont", "tabHeight", "rowHeight", "rowsFit", "rows", "tabs", "clippedTabs", "bodyOverflowX", "overlap"];
    console.log("\n" + cols.join(" | ")); for (const r of table) console.log(cols.map((c) => Array.isArray(r[c]) ? (r[c].join("/") || "—") : r[c]).join(" | "));
    const outJson = process.env.OUT_JSON || path.join(process.env.GT_QA_OUT || require("os").tmpdir(), "qa-phone-measure.json");
    fs.mkdirSync(path.dirname(outJson), { recursive: true }); fs.writeFileSync(outJson, JSON.stringify(table, null, 1));
  }
  const bad = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(bad.length ? `\n${bad.length} failed: ${bad.join(" · ")}` : "\nall phone checks passed");
  process.exit(bad.length ? 1 : 0);
})();

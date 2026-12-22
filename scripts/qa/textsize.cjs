#!/usr/bin/env node
// A12 legibility (docs/GAME-IMPROVEMENT-PLAN.md; client/src/ui/textsize.ts, styles.css --ts / --fs-min) on phones:
//   1. the 12 px floor: on a phone (portrait 390×844 and landscape 844×390, touch) no visible text on the landing card,
//      the HUD in play, the Phone (Activities, Settings) and the Settings sheet (every tab) is drawn under 12 px;
//   2. Settings → Display & sound → Text size → Larger sets --ts to 1.3 and the Phone's text grows by ~1.3×, while tab
//      labels (Phone tab bar, Settings tabs) stay whole — never cut to "Activiti…" — down to a 360 px phone;
//   3. at Larger the HUD's own controls (bottom row, top bar, touch buttons) stay on screen;
//   4. the choice survives a reload (gt_text_size), and Default brings everything back to the first sizes.
// A desktop page (no touch, wide) has no floor (--fs-min 0) — checked once so the floor stays phone-only.
// Screenshots: $GT_QA_OUT (or a temp dir; docs/screens with GT_QA_DOCS=1).
// Usage: node scripts/qa/textsize.cjs [baseUrl=http://localhost:4913]   (a `vite build --mode qa` build)
const { chromium } = require("playwright");
const path = require("path");
const base = (process.argv[2] || "http://localhost:4913").replace(/\/$/, "");
const shots = require("./lib/docs.cjs").shotsDir("textsize");
const results = {}; const ok = (k, v, d = "") => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (d ? `  (${d})` : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FLOOR = 11.95; // px, rounding slack

/** Every visible element with its own text (a non-blank direct text node): where it is, its font size, a short label. */
function scanText() {
  const out = [];
  const vis = (el) => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if (e.hidden || e.getAttribute("aria-hidden") === "true") return false;
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) return false;
    }
    return true;
  };
  for (const el of document.body.querySelectorAll("*")) {
    if (el.closest("script, style, svg, canvas, noscript, template")) continue;
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
    if (!own) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    if (!vis(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    const cls = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).join(".") : "";
    out.push({ fs, tag: el.tagName.toLowerCase() + cls, text: own.slice(0, 40) });
  }
  return out;
}

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  let errors = 0;

  // ── desktop: no floor ──
  {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
    const p = await ctx.newPage(); p.on("pageerror", (e) => { errors++; console.log("[pageerror]", e.message.slice(0, 200)); });
    await p.goto(base + "/?hour=13&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
    await p.waitForSelector("button#no", { timeout: 90000 });
    const fsMin = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--fs-min").trim());
    ok("desktop: no text floor (--fs-min 0)", parseFloat(fsMin) === 0, fsMin);
    await ctx.close();
  }

  // ── phone ──
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  p.on("pageerror", (e) => { errors++; console.log("[pageerror]", e.message.slice(0, 200)); });
  const gt = (f, a) => p.evaluate(f, a);
  await p.goto(base + "/?hour=13&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); });
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#no", { timeout: 90000 });
  ok("phone: text floor on (--fs-min 12px)", parseFloat(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--fs-min"))) === 12);

  const small = {}; // surface → [under-floor items]
  const check = async (surface) => {
    const items = await p.evaluate(scanText);
    const bad = items.filter((i) => i.fs < FLOOR);
    small[surface] = bad;
    await p.screenshot({ path: path.join(shots, `textsize-${surface}.png`) });
    ok(`${surface}: no text under 12 px`, items.length > 0 && !bad.length, bad.length ? bad.slice(0, 6).map((i) => `${i.tag} ${i.fs}px "${i.text}"`).join(" · ") : `${items.length} text items`);
    return items;
  };
  /** Tab labels (Phone tab bar, Settings tabs) are never cut with an ellipsis. */
  const tabsWhole = async (surface) => {
    const cut = await p.evaluate(() => [...document.querySelectorAll(".pn-tabs button span:not(.ph-badge), .pn-tabs button, .gt-set-tabs [data-tab]")]
      .filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth + 1)
      .map((e) => e.textContent.trim()));
    ok(`${surface}: tab labels whole`, !cut.length, cut.join(", "));
  };
  await check("landing");
  await p.click("button#no");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.player && window.__gt.settings && window.__gt.extras, null, { timeout: 240000 }).then(() => true).catch(() => false));
  await sleep(3000);
  await p.evaluate(() => document.querySelector('.gt-creator-card [data-a="done"]')?.click());
  await gt(() => window.__gt.tp(-30, -230));
  await sleep(2500);
  const quiet = () => gt(() => document.querySelectorAll(".ob-keys, .gt-toast, .gt-hint").forEach((e) => e.remove())); // passing hints come and go
  await quiet();

  /** A few HUD / Phone texts to compare sizes before and after the setting. */
  const sample = () => gt(() => {
    const fs = (s) => { const e = document.querySelector(s); return e ? parseFloat(getComputedStyle(e).fontSize) : null; };
    // the Phone's body text (a list row's title / line), not its tab bar: tab labels keep 13 px (phone.css)
    const row = [...document.querySelectorAll(".pn .pn-body *")].find((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.getBoundingClientRect().height > 0);
    return { root: getComputedStyle(document.documentElement).getPropertyValue("--ts").trim(), btn: fs(".gt-actions .gt-btn"), phone: row ? parseFloat(getComputedStyle(row).fontSize) : null };
  });

  for (const [w, h] of [[390, 844], [844, 390]]) {
    await p.setViewportSize({ width: w, height: h }); await sleep(1200); await quiet();
    const tag = w < h ? "portrait" : "landscape";
    await check(`hud-${tag}`);
    for (const t of ["Activities", "Settings"]) {
      await gt((t) => window.__gt.extras.phone.open(t), t); await sleep(700);
      await check(`phone-${t.toLowerCase()}-${tag}`);
      if (t === "Activities") await tabsWhole(`phone-${tag}`);
    }
    await gt(() => window.__gt.extras.phone.close?.()); await sleep(400);
    if (await gt(() => window.__gt.extras.phone.isOpen)) { await p.keyboard.press("Escape"); await sleep(400); }
    await gt(() => window.__gt.settings.open("Controls")); await sleep(600);
    for (const t of ["Controls", "Camera", "Display & sound", "Play", "Character"]) {
      await p.click(`.gt-set-tabs [data-tab="${t}"]`); await sleep(400);
      await check(`settings-${t.toLowerCase().replace(/[^a-z]+/g, "-")}-${tag}`);
    }
    await gt(() => window.__gt.settings.close()); await sleep(400);
  }

  // ── Text size: Larger ──
  await p.setViewportSize({ width: 390, height: 844 }); await sleep(1000); await quiet();
  await gt(() => window.__gt.extras.phone.open("Activities")); await sleep(600);
  const s0 = await sample();
  await gt(() => window.__gt.extras.phone.close?.()); await sleep(300);
  if (await gt(() => window.__gt.extras.phone.isOpen)) { await p.keyboard.press("Escape"); await sleep(300); }
  await gt(() => window.__gt.settings.open("Display & sound")); await sleep(500);
  ok("Display & sound: Text size has Default / Large / Larger", (await p.locator(".gt-set [data-ts]").count()) === 3);
  await p.click('.gt-set [data-ts="1.3"]'); await sleep(500);
  ok("Larger: its button shows as chosen", await p.locator('.gt-set [data-ts="1.3"].on').count() === 1);
  await check("settings-display-larger");
  await gt(() => window.__gt.settings.close()); await sleep(300);
  await gt(() => window.__gt.extras.phone.open("Activities")); await sleep(600);
  const s1 = await sample();
  const grew = (k) => s0[k] && s1[k] && s1[k] / s0[k] > 1.2 && s1[k] / s0[k] < 1.4;
  ok("Larger: --ts 1.3 on the page", s1.root === "1.3", s1.root);
  ok("Larger: Phone text ~1.3× bigger", grew("phone"), `${s0.phone} → ${s1.phone} px`);
  await check("phone-activities-larger");
  await tabsWhole("phone-larger");
  await p.setViewportSize({ width: 360, height: 740 }); await sleep(800);
  await tabsWhole("phone-larger-360");
  await p.setViewportSize({ width: 390, height: 844 }); await sleep(500);
  await gt(() => window.__gt.extras.phone.close?.()); await sleep(300);
  if (await gt(() => window.__gt.extras.phone.isOpen)) { await p.keyboard.press("Escape"); await sleep(300); }

  await gt(() => window.__gt.settings.open("Display & sound")); await sleep(500);
  await tabsWhole("settings-larger");
  await gt(() => window.__gt.settings.close()); await sleep(300);
  // HUD controls stay on screen at Larger, both orientations
  for (const [w, h] of [[390, 844], [844, 390], [360, 740]]) {
    await p.setViewportSize({ width: w, height: h }); await sleep(1200); await quiet();
    const off = await gt(() => {
      const bad = [];
      for (const el of document.querySelectorAll(".gt-actions .gt-btn, .gt-top .gt-btn, .jump-btn, .boost-btn, .joy, .gt-mm-card")) {
        const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden" || el.closest("[hidden]")) continue;
        const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
        if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) bad.push(`${el.className} ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)}`);
      }
      return bad;
    });
    await p.screenshot({ path: path.join(shots, `textsize-larger-hud-${w}x${h}.png`) });
    ok(`Larger ${w}×${h}: HUD controls on screen`, !off.length, off.join(" · "));
  }

  // persists over a reload; Default undoes it
  ok("Larger saved (gt_text_size)", (await gt(() => localStorage.getItem("gt_text_size"))) === "1.3");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.reload({ timeout: 120000 });
  await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
  ok("after a reload: still Larger (--ts 1.3)", (await gt(() => getComputedStyle(document.documentElement).getPropertyValue("--ts").trim())) === "1.3");
  await check("landing-larger");
  if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
  await p.waitForFunction(() => window.__gt && window.__gt.settings && window.__gt.extras, null, { timeout: 240000 });
  await sleep(2500);
  await p.evaluate(() => document.querySelector('.gt-creator-card [data-a="done"]')?.click());
  await gt(() => window.__gt.settings.open("Display & sound")); await sleep(500);
  await p.click('.gt-set [data-ts="1"]'); await sleep(400);
  await gt(() => window.__gt.settings.close()); await sleep(300);
  await gt(() => window.__gt.extras.phone.open("Activities")); await sleep(600);
  const s2 = await sample();
  ok("Default: sizes back as before", s2.root === "1" && s2.phone === s0.phone, `${s2.root} · ${s2.phone} px`);

  ok("no page errors", errors === 0, `${errors}`);
  await b.close();
  const fails = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
  console.log(fails.length ? `\nFAIL (${fails.length}): ${fails.join(", ")}` : "\nALL PASS");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

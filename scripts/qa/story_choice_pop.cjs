#!/usr/bin/env node
// Story Mode: a long choice's text pop-up (more options than fit as replies: Declare's college list) when its card
// would not open on its own — another quest is tracked (or an activity card is up): the pop-up offers "Decide now" and
// "Later". "Later" leaves it for the tracker (no card); "Decide now" opens the choice card. The quest you're on, with no
// activity up, keeps the plain pop-up ("Got it") and its card opens after it.
// Usage: node scripts/qa/story_choice_pop.cjs [baseUrl=http://localhost:4912]   (a frozen QA build)
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:4912";
const results = {}; const ok = (k, v, extra) => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k + (extra && !v ? `  — ${extra}` : "")); };
const Q = "y2s_declare", TITLE = /Declare your major/;

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await b.newContext({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.setDefaultTimeout(120000);
  p.on("pageerror", (e) => { console.log("[pageerror]", e.message.slice(0, 200)); results.__errors = (results.__errors || 0) + 1; });
  await p.goto(base + "/?hour=13&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ timeout: 120000 });
  await p.waitForSelector("button#yes", { timeout: 90000 }); await p.click("button#yes"); await p.click("button#story");
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 });
  const creator = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 60000 }).catch(() => null);
  if (creator) await p.evaluate(() => document.querySelector(".gt-creator [data-a=done]")?.click());
  await p.waitForSelector(".sy-intro", { timeout: 60000 }).catch(() => null);
  await p.evaluate(() => document.querySelector(".sy-intro [data-a=go]")?.click());
  await p.waitForSelector(".sy-cine-skip", { timeout: 30000 }).then((e) => e.click()).catch(() => {});
  for (let i = 0; i < 60; i++) {
    const t = await p.evaluate(() => { const d = window.__gt.extras.story.dev; document.querySelector(".sy-cine-skip")?.click(); if (d.tut().stage === "orient") d.skipTut(); return d.tut().stage; });
    if (t !== "orient" && !(await p.$(".sy-cine"))) break;
    await p.waitForTimeout(1000);
  }
  // let the opening's pop-ups / pickers go by (the dorm picker: random)
  for (let i = 0, quiet = 0; i < 90 && quiet < 3; i++) {
    const busy = await p.evaluate(() => {
      const sc = document.querySelector(".sy-scrim");
      (sc?.querySelector("[data-a=rand]") ?? sc?.querySelector(".sy-btn.go"))?.click();
      document.querySelector(".sy-cine-skip")?.click(); document.querySelector(".sy-chapter [data-a=go]")?.click();
      return !!document.querySelector(".sy-scrim, .sy-cine, .sy-chapter");
    });
    quiet = busy ? 0 : quiet + 1;
    await p.waitForTimeout(700);
  }

  /** Wait for Declare's pop-up, clearing anything else that comes first (chapter card, other texts, a cinematic). */
  const ourPop = async () => {
    for (let i = 0; i < 120; i++) {
      const s = await p.evaluate((q) => {
        const w = document.querySelector(".sy-popwrap");
        if (w && w.querySelector(".sy-pop-bar")?.textContent.toUpperCase().includes(q)) return {
          ok: w.querySelector("[data-a=ok]")?.textContent.trim() ?? null, later: w.querySelector("[data-a=later]")?.textContent.trim() ?? null, replies: w.querySelectorAll("[data-o]").length,
        };
        if (w) w.querySelector("[data-a=ok], [data-a=later], [data-o]")?.click();
        document.querySelector(".sy-scrim [data-a=rand]")?.click(); // a jumped year's housing pick: random
        document.querySelector(".sy-cine-skip")?.click(); document.querySelector(".sy-chapter [data-a=go]")?.click();
        return null;
      }, "DECLARE");
      if (s) { await p.waitForTimeout(600); return s; } // past the pop-up's 450 ms input guard
      await p.waitForTimeout(500);
    }
    return null;
  };
  const card = () => p.evaluate(() => [...document.querySelectorAll(".sy-scrim .sy-card .sy-h")].map((h) => h.textContent).join(" | "));
  const closeCard = async () => { await p.keyboard.press("Escape"); await p.waitForFunction(() => !document.querySelector(".sy-scrim .sy-card [data-filter]"), null, { timeout: 15000 }).catch(() => {}); };
  const stillChoice = () => p.evaluate((q) => { const s = window.__gt.extras.story.dev.state(); return !s.done[q] && (s.prog[q]?.o ?? 0) === 0; }, Q);

  // 1. Declare's text while a side quest is tracked: the card would not open on its own → "Decide now" / "Later"
  const side = await p.evaluate((q) => { const d = window.__gt.extras.story.dev, all = d.quests(), ch = all.find((x) => x.id === q).ch; return all.find((x) => x.ch === ch && x.side && !x.only)?.id ?? null; }, Q);
  const jumped = await p.evaluate(({ q, side }) => { const st = window.__gt.extras.story, d = st.dev; const j = d.jump(q, 0); st.trackQuest(side); d.pop(q); return j; }, { q: Q, side });
  ok(`jump to ${Q} (a ${"choice"} of 10+ options) with side quest ${side} tracked`, jumped && side);
  const a = await ourPop();
  const focus = await p.evaluate(() => window.__gt.extras.story.dev.current()?.id);
  ok(`the tracked side quest has the focus (${focus})`, focus === side);
  ok(`pop-up offers "Decide now" + "Later", no replies (${JSON.stringify(a)})`, a && a.ok === "Decide now" && a.later === "Later" && a.replies === 0);
  if (a) await p.click(".sy-popwrap [data-a=later]");
  await p.waitForTimeout(5000);
  ok(`"Later": no card opens, the choice waits for the tracker (cards: "${await card()}")`, !TITLE.test(await card()) && !(await p.$(".sy-popwrap")) && (await stillChoice()));

  // 2. again: "Decide now" opens the choice card
  await p.evaluate((q) => window.__gt.extras.story.dev.pop(q), Q);
  const b2 = await ourPop();
  if (b2) await p.click(".sy-popwrap [data-a=ok]");
  const opened = await p.waitForFunction((re) => [...document.querySelectorAll(".sy-scrim .sy-card .sy-h")].some((h) => new RegExp(re).test(h.textContent)), TITLE.source, { timeout: 20000 }).then(() => true).catch(() => false);
  ok(`"Decide now" opens the choice card (cards: "${await card()}")`, b2 && opened);
  await closeCard();
  ok("Esc on the card: decided later, the choice still waits", !TITLE.test(await card()) && (await stillChoice()));

  // 3. the quest you're on, no activity up: the plain pop-up, then its card opens by itself (unchanged)
  await p.evaluate((q) => { window.__gt.extras.story.trackQuest(null); window.__gt.extras.story.dev.pop(q); }, Q);
  const c = await ourPop();
  ok(`focused quest: plain pop-up, no "Decide now" / "Later" (${JSON.stringify(c)})`, c && c.ok !== "Decide now" && !c.later);
  if (c) await p.click(".sy-popwrap [data-a=ok]");
  const auto = await p.waitForFunction((re) => [...document.querySelectorAll(".sy-scrim .sy-card .sy-h")].some((h) => new RegExp(re).test(h.textContent)), TITLE.source, { timeout: 20000 }).then(() => true).catch(() => false);
  ok("focused quest: its card opens after the pop-up", auto);
  await closeCard();

  // 4. "Later" is pressed the moment the pop-up shows: the step's own timer (1.8 s after it starts) must not open the card
  // afterwards. The text queue spaces texts, so let it go quiet first: then the pop-up comes well inside those 1.8 s.
  await p.waitForFunction(() => { const t = window.__gt.extras.story.dev.texts(); return !t.queued.length && !t.popping && t.now - (t.log.at(-1)?.at ?? -1e9) > 3000; }, null, { timeout: 30000 }).catch(() => {});
  const quick = p.evaluate((q) => new Promise((res) => {
    const t0 = performance.now(), iv = setInterval(() => {
      const w = document.querySelector(".sy-popwrap"), mine = w?.querySelector(".sy-pop-bar")?.textContent.toUpperCase().includes(q);
      if (mine) { const later = w.querySelector("[data-a=later]"); later?.click(); clearInterval(iv); res(later ? Math.round(performance.now() - t0) : null); }
      else if (performance.now() - t0 > 60000) { clearInterval(iv); res(null); }
    }, 50);
  }), "DECLARE");
  await p.evaluate(({ q, side }) => { const st = window.__gt.extras.story, d = st.dev; d.jump(q, 0); st.trackQuest(side); d.pop(q); }, { q: Q, side });
  const quickMs = await quick;
  await p.waitForTimeout(5000);
  ok(`"Later" pressed at once (${quickMs} ms after the step starts): no card opens by itself (cards: "${await card()}")`, quickMs !== null && !TITLE.test(await card()) && (await stillChoice()));
  await closeCard();

  ok("no page errors", !results.__errors);
  await b.close();
  const fails = Object.entries(results).filter(([k, v]) => k !== "__errors" && !v);
  console.log(fails.length ? `\n${fails.length} FAILED` : "\nALL PASS");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

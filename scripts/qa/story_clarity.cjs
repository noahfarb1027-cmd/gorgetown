#!/usr/bin/env node
// Story Mode clarity check (docs/STORY.md §3): on a fresh profile, at desktop size and at a phone viewport (390×844,
// touch), the landing card's mode chooser ("Are you at Cornell?" Yes → "Story Mode or Open World?") explains both modes
// and the story intro card (premise, Riley, length, choices that are remembered, how to take a break / leave / switch
// modes) shows before chapter 1 — both fully on screen (no sideways overflow, every button reachable). Desktop then
// starts move-in day; the phone takes "Not now — back to the title" and checks it really lands back on the mode
// chooser, then picks Story Mode again. Also shoots a branch card's "This will be remembered" marker and the
// Phone → Record "Your choices" recap.
// GT_QA_DOCS=1 writes docs/screens/story2-{chooser,intro,remember,recap}-{desktop,phone}.png.
// Usage: node scripts/qa/story_clarity.cjs [baseUrl=http://localhost:4173]
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:4173";
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/story"; require("fs").mkdirSync(out, { recursive: true });
const docsDir = `${__dirname}/../../docs/screens`;
const results = {};
const ok = (k, v) => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k); };

async function run(b, name, ctxOpts, exitToFree) {
  const ctx = await b.newContext(ctxOpts);
  const p = await ctx.newPage();
  p.setDefaultTimeout(120000); // a loaded shared box: clicks can wait a long time for the renderer
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  const S = (f, a) => p.evaluate(f, a);
  const shot = async (tag) => { await p.screenshot({ path: `${out}/clarity_${tag}_${name}.png` }); if (process.env.GT_QA_DOCS) await p.screenshot({ path: `${docsDir}/story2-${tag}-${name}.png` }); };
  // a card is usable when it sits inside the viewport sideways and its buttons can be scrolled to
  const fits = (sel) => S((q) => {
    const c = document.querySelector(q); if (!c) return { ok: false, why: "missing" };
    const r = c.getBoundingClientRect(), W = innerWidth;
    const btns = [...c.querySelectorAll("button")].map((x) => x.getBoundingClientRect());
    const docW = document.documentElement.scrollWidth;
    return { ok: r.left >= 0 && r.right <= W + 0.5 && docW <= W + 1 && btns.every((x) => x.width > 0 && x.right <= W + 0.5), w: Math.round(r.width), W, h: Math.round(r.height), H: innerHeight, scroll: c.scrollHeight > c.clientHeight };
  }, sel);
  // the orientation (scripts/qa/story_tutorial.cjs plays it): skip it here, then answer story text pop-ups as they come
  const skipTutorial = async () => {
    const sk = await p.waitForSelector(".sy-tut [data-skiptut]", { timeout: 20000 }).catch(() => null);
    if (sk) { await sk.click(); await p.waitForSelector(".sy-scrim [data-a=yes]", { timeout: 8000 }).then((e) => e.click()).catch(() => {}); }
    await p.evaluate(() => { window.__qaPop ||= setInterval(() => document.querySelector(".sy-popwrap [data-a=ok]")?.click(), 400); });
    return !!sk;
  };
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await S(() => localStorage.clear());
  await p.reload({ timeout: 120000 });
  // the landing card (scripts/qa/story.cjs, story_tutorial.cjs): "Are you at Cornell?" Yes → "Story Mode or Open World?"
  await p.waitForSelector("button#yes", { timeout: 90000 }); await p.click("button#yes");
  const ch = await p.waitForSelector("button#story", { timeout: 20000 }).catch(() => null);
  ok(`[${name}] mode chooser ("Story Mode or Open World?") after "Are you at Cornell?" → Yes`, ch && (await p.locator("button#open").count()));
  await p.waitForTimeout(600);
  const t = await S(() => document.querySelector(".landing-card")?.innerText ?? "");
  ok(`[${name}] Story Mode: four years, one chapter at a time, saves your progress`, /Story Mode or Open World\?/.test(t) && /Four years at Cornell, one chapter at a time/.test(t) && /save your progress/i.test(t));
  ok(`[${name}] Open World: no sign-in, the campus with everyone on now, every minigame`, /No sign-in/.test(t) && /walk the campus/i.test(t) && /every minigame/i.test(t));
  const f1 = await fits(".landing-card"); ok(`[${name}] chooser fits the screen (${f1.w}×${f1.h} in ${f1.W}×${f1.H}${f1.scroll ? ", scrolls" : ""})`, f1.ok);
  await shot("chooser");
  await p.click("button#story");
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 });
  // the creator, once (Story Mode: no "Later"); a DOM click, no wait for "navigations" on a loaded box
  const creator = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 120000 }).catch(() => null);
  ok(`[${name}] avatar creator before the story`, creator);
  if (creator) { await p.waitForTimeout(800); await S(() => document.querySelector(".gt-creator [data-a=done]")?.click()); }

  // the story intro card
  const it = await p.waitForSelector(".sy-intro", { timeout: 20000 }).catch(() => null);
  ok(`[${name}] story intro card before chapter 1`, it);
  await p.waitForTimeout(600);
  const it2 = it ? await it.innerText() : "";
  ok(`[${name}] premise: a first-year, Riley, four years, about 3–6 hours`, /first-year/.test(it2) && /Riley — your roommate/.test(it2) && /four years/.test(it2) && /3–6 hours/.test(it2));
  ok(`[${name}] choices shape the path ("This will be remembered")`, /This will be remembered/.test(it2) && /quests, people and places/.test(it2));
  ok(`[${name}] how to take a break, leave and switch modes`, /Nothing in Story Mode is on a timer/.test(it2) && /Settings → Play → Switch to open world/.test(it2) && /Continue Story/.test(it2) && /Not now — back to the title/.test(it2));
  const f2 = await fits(".sy-intro"); ok(`[${name}] intro fits the screen (${f2.w}×${f2.h} in ${f2.W}×${f2.H}${f2.scroll ? ", scrolls" : ""})`, f2.ok);
  await shot("intro");
  if (exitToFree) {
    await S(() => document.querySelector(".sy-intro [data-a=free]")?.scrollIntoView());
    // "Not now" reloads onto the title card's mode chooser (mode.ts switchMode), which offers Story Mode again
    await Promise.all([p.waitForNavigation({ timeout: 120000 }).catch(() => {}), p.click(".sy-intro [data-a=free]")]);
    const back = await p.waitForSelector("button#story", { timeout: 90000 }).catch(() => null);
    const bt = await S(() => document.querySelector(".landing-card")?.innerText ?? "");
    ok(`[${name}] "Not now — back to the title" returns to "Story Mode or Open World?" (no cinematic)`, back && /Story Mode or Open World\?/.test(bt) && !(await p.$(".sy-intro, .sy-cine")));
    await p.click("button#story");
    await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 });
    const again = await p.waitForSelector(".gt-creator [data-a=done], .sy-intro", { timeout: 120000 }).catch(() => null);
    if (again && (await p.$(".gt-creator [data-a=done]"))) await S(() => document.querySelector(".gt-creator [data-a=done]")?.click());
    ok(`[${name}] Story Mode from the title again shows the intro card`, await p.waitForSelector(".sy-intro", { timeout: 60000 }).then(() => true).catch(() => false));
  }
  await S(() => document.querySelector(".sy-intro [data-a=go]")?.scrollIntoView());
  await p.click(".sy-intro [data-a=go]").catch(() => {});
  const cine = await p.waitForSelector(".sy-cine", { timeout: 15000 }).catch(() => null);
  ok(`[${name}] "Start move-in day" plays the move-in cinematic`, cine);
  await p.click(".sy-cine-skip").catch(() => {});
  await p.waitForSelector(".sy-title", { timeout: 15000 }).then((e) => e.click()).catch(() => {});
  await p.waitForTimeout(800);
  ok(`[${name}] orientation starts with a visible Skip tutorial (skipped here)`, await skipTutorial());
  // answer the dorm picker, then jump to a branch point and read its card
  await p.waitForSelector(".sy-card [data-a=rand]", { timeout: 15000 }).then((e) => e.click()).catch(() => {});
  await p.waitForFunction(() => !document.querySelector(".sy-sweep"), null, { timeout: 90000, polling: 300 }).catch(() => {});
  await p.waitForFunction(() => { const c = window.__gt.extras.story.dev.current(); return c && !c.busy && !c.overlays; }, null, { timeout: 30000, polling: 300 }).catch(() => {});
  await S(() => window.__gt.exit?.()); await p.waitForTimeout(800);
  await S(() => { const D = window.__gt.extras.story.dev; D.jump("y1s_finals", 1); }); // Finals at Olin: [slope sprint, the FOCUS branch pick]
  const card = await p.waitForSelector(".sy-scrim .sy-remember", { timeout: 10000 }).catch(() => null);
  if (!card) await S(() => document.querySelector('.sy-tracker [data-b="act"]')?.click());
  const rem = await p.waitForSelector(".sy-scrim .sy-remember", { timeout: 10000 }).then((e) => e.innerText()).catch(() => "");
  ok(`[${name}] branch card shows "This will be remembered" ("${rem.replace(/\s+/g, " ").slice(0, 80)}")`, /This will be remembered/.test(rem));
  const f3 = await fits(".sy-scrim .sy-card"); ok(`[${name}] branch card fits the screen`, f3.ok);
  await shot("remember");
  await p.click('.sy-scrim [data-o="scene"]').catch(() => {});
  await p.waitForTimeout(2600);
  // the next quest (the housing lottery) opens its own card: put it off, and move to a quiet sophomore-fall step
  if (await p.$(".sy-scrim .sy-opt")) await p.keyboard.press("Escape");
  await S(() => window.__gt.extras.story.dev.jump("y2f_homecoming", 0)); await p.waitForTimeout(800);
  const br = await S(() => window.__gt.extras.story.dev.branches());
  ok(`[${name}] the pick sets the branch (focus=${br.focus})`, br.focus === "scene");
  // the recap in Phone → Story → Record
  await S(() => { const D = window.__gt.extras.story.dev; const s = window.__gt.extras.story.s; s.choices.college ||= "arts"; s.choices.roomie1 = "avoid"; s.choices.mend = "apologise"; s.choices.club = "band"; s.choices.summer = "research"; });
  await S(() => window.__gt.extras.phone.open("Record")); await p.waitForTimeout(700); // the record lives in Collection → Your story record
  const rec = await S(() => { const d = document.querySelector(".gt-phone .sy-dec"); d?.scrollIntoView({ block: "center" }); return [...(d?.children ?? [])].map((x) => x.innerText.replace(/\s+/g, " ")); });
  ok(`[${name}] Phone → Record recaps your choices (${rec.length}: ${rec.join(" | ").slice(0, 140)}…)`, rec.length >= 5 && rec.some((r) => /Riley/.test(r)) && rec.some((r) => /Summer/i.test(r)));
  await p.waitForTimeout(400); await shot("recap");
  ok(`[${name}] no page errors (${errors.length})`, errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 4).join("\n"));
  await ctx.close();
}

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const which = (process.env.GT_QA_VIEW || "desktop,phone").split(",");
  if (which.includes("desktop")) await run(b, "desktop", { viewport: { width: 1280, height: 800 } }, false);
  if (which.includes("phone")) await run(b, "phone", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, true);
  await b.close();
  const pass = Object.values(results).every(Boolean);
  console.log(pass ? "STORY CLARITY: PASS" : "STORY CLARITY: FAIL");
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

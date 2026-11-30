#!/usr/bin/env node
// Story Mode clarity check (docs/STORY.md §3): on a fresh profile, at desktop size and at a phone viewport (390×844,
// touch), the mode chooser explains Story vs Free roam and the story intro card (premise, Riley, choices that are
// remembered, how to take a break / leave / switch modes) shows before chapter 1 — both fully on screen (no sideways
// overflow, every button reachable). Desktop then starts move-in day; the phone takes "Not now — free roam" and checks
// it really lands in free roam. Also shoots a branch card's "This will be remembered" marker and the Phone → Story →
// Record "Your choices" recap.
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
  await p.waitForSelector("input", { timeout: 90000 }); await p.fill("input", "Clarity Bot"); await p.keyboard.press("Enter");
  await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 });
  const creator = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 60000 }).catch(() => null);
  if (creator) await creator.click();

  // the mode chooser
  const ch = await p.waitForSelector(".sy-mode", { timeout: 20000 }).catch(() => null);
  ok(`[${name}] mode chooser after the creator`, ch);
  await p.waitForTimeout(600);
  const t = ch ? await ch.innerText() : "";
  ok(`[${name}] Story: guided four-year campaign, Move-in → Graduation, hours, choices, saves, free roam still there`, /Move-in Day to Graduation/.test(t) && /3–6 hours/.test(t) && /choices that change your path/i.test(t) && /Saves your progress/.test(t) && /free roam is still there/i.test(t));
  ok(`[${name}] Free roam: open campus, minigames, Bux, multiplayer, no objectives`, /open campus/i.test(t) && /minigame/i.test(t) && /Bux/.test(t) && /Multiplayer/i.test(t) && /No objectives/i.test(t));
  ok(`[${name}] how to switch later is on the chooser`, /Settings → Game mode/.test(t));
  const f1 = await fits(".sy-mode"); ok(`[${name}] chooser fits the screen (${f1.w}×${f1.h} in ${f1.W}×${f1.H}${f1.scroll ? ", scrolls" : ""})`, f1.ok);
  await shot("chooser");
  await p.click(".sy-opt[data-m=story]");

  // the story intro card
  const it = await p.waitForSelector(".sy-intro", { timeout: 20000 }).catch(() => null);
  ok(`[${name}] story intro card before chapter 1`, it);
  await p.waitForTimeout(600);
  const it2 = it ? await it.innerText() : "";
  ok(`[${name}] premise: a first-year, Riley, four years`, /first-year/.test(it2) && /Riley — your roommate/.test(it2) && /four years/.test(it2));
  ok(`[${name}] choices shape the path ("This will be remembered")`, /This will be remembered/.test(it2) && /quests, people and places/.test(it2));
  ok(`[${name}] how to take a break, leave and switch modes`, /Nothing in Story Mode is on a timer/.test(it2) && /Settings → Game mode → Free roam/.test(it2) && /Phone → Story → Resume/.test(it2));
  const f2 = await fits(".sy-intro"); ok(`[${name}] intro fits the screen (${f2.w}×${f2.h} in ${f2.W}×${f2.H}${f2.scroll ? ", scrolls" : ""})`, f2.ok);
  await shot("intro");
  if (exitToFree) {
    await S(() => document.querySelector(".sy-intro [data-a=free]")?.scrollIntoView());
    await p.click(".sy-intro [data-a=free]");
    await p.waitForTimeout(800);
    const m = await S(() => ({ mode: window.__gt.extras.story.mode, intro: window.__gt.extras.story.s.intro, card: !!document.querySelector(".sy-intro, .sy-cine") }));
    ok(`[${name}] "Not now — free roam" leaves Story Mode (mode ${m.mode}, no cinematic)`, m.mode === "free" && !m.intro && !m.card);
    // Phone → Story still offers it, with the same explanation
    await S(() => window.__gt.extras.phone.open("Story")); await p.waitForTimeout(800);
    const tab = await S(() => document.querySelector(".gt-phone .sy-tab")?.innerText ?? "");
    ok(`[${name}] Phone → Story offers Story Mode later (${tab.split("\n").slice(0, 2).join(" / ")})`, /Start Story Mode/.test(tab) && /guided campaign/.test(tab) /* free-roam copy has no story persona (commit 4106862) */);
    await S(() => window.__gt.extras.phone.close());
    await S(() => { void window.__gt.extras.story.startNew(); });
    await p.waitForSelector(".sy-intro", { timeout: 15000 }).catch(() => {});
  }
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
  await S(() => { const D = window.__gt.extras.story.dev; D.jump("y1s_finals", 2); });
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
  await S(() => window.__gt.extras.phone.open("Story")); await p.waitForTimeout(700);
  await S(() => document.querySelector('.gt-phone [data-sub="record"]')?.click()); await p.waitForTimeout(700);
  const rec = await S(() => { const d = document.querySelector(".gt-phone .sy-dec"); d?.scrollIntoView({ block: "center" }); return [...(d?.children ?? [])].map((x) => x.innerText.replace(/\s+/g, " ")); });
  ok(`[${name}] Phone → Story → Record recaps your choices (${rec.length}: ${rec.join(" | ").slice(0, 140)}…)`, rec.length >= 5 && rec.some((r) => /Riley/.test(r)) && rec.some((r) => /Summer/i.test(r)));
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

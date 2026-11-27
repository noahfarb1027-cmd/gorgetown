#!/usr/bin/env node
// Story Mode fast-forward smoke (docs/STORY.md): all 9 chapters on a fresh profile in a few minutes. Cards are
// answered through the real UI (title cards, dorm/housing pickers, choices, dialogues, transcripts, the finale);
// world objectives are skipped with the dev hook. Checks: every chapter opens, 8 transcripts x 15 credits = 120,
// requirements met, Commencement plays (cap toss, credits, diploma), graduation pays, no page errors.
// Usage: node scripts/qa/story_ff.cjs [baseUrl=http://localhost:4173]
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:4173";
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/story"; require("fs").mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  const results = {}; const ok = (k, v) => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k); };
  const S = (f, a) => p.evaluate(f, a);
  // DOM clicks: playwright's actionability waits are too slow on a software-rendered page
  const click = (sel, i = 0) => S(([q, n]) => { const e = document.querySelectorAll(q)[n]; if (e) e.click(); return !!e; }, [sel, i]);
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); });
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&story=1", { timeout: 120000 });
  await p.waitForSelector("input", { timeout: 90000 }); await p.fill("input", "Fast Forward"); await p.keyboard.press("Enter");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 }).then(() => true).catch(() => false));
  const chapters = new Set(); let shotT = false, shotC = false, shotG = false, steps = 0, picks = 0;
  const t0 = Date.now();
  const limit = +(process.env.GT_QA_MINUTES || 12) * 60000;
  while (Date.now() - t0 < limit) {
    if (process.env.GT_QA_DEBUG) console.log("tick", JSON.stringify(await S(() => window.__gt.extras.story.dev.current())).slice(0, 160));
    const st = await S(() => { const s = window.__gt.extras.story.dev.state(); return { ch: s.ch, grad: !!s.gradAt }; });
    chapters.add(st.ch);
    const ui = await S(() => {
      const q = (s) => !!document.querySelector(s);
      return { title: q(".sy-title"), cine: q(".sy-cine"), dlg: q(".sy-dlg"), input: q(".sy-card input"), opt: q(".sy-scrim .sy-opt"), tr: q(".sy-tr"), go: q(".sy-scrim .sy-btn.go"), grad: q(".sy-grad"), diploma: q(".sy-diploma") };
    });
    try {
      if (ui.diploma) { if (!shotG) { shotG = true; await p.screenshot({ path: out + "/10_diploma.png" }); } await click(".sy-diploma .sy-btn.go"); }
      else if (ui.grad) { await p.waitForTimeout(3500); if (!shotC) { shotC = true; await p.screenshot({ path: out + "/09_cap_toss.png" }); } await click(".sy-grad .sy-skip"); }
      else if (ui.title) await click(".sy-title");
      else if (ui.cine) await click(".sy-cine-skip");
      else if (ui.tr) { if (!shotT && st.ch >= 1) { shotT = true; await p.screenshot({ path: out + "/08_transcript.png" }); } await click(".sy-scrim .sy-btn.go"); }
      else if (ui.input) { await click(".sy-card [data-a=rand]"); picks++; }
      else if (ui.dlg) { if (!(await click(".sy-dlg [data-o]"))) await click(".sy-dlg .sy-more button"); }
      else if (ui.opt) { const n = await S(() => document.querySelectorAll(".sy-scrim .sy-opt").length); await click(".sy-scrim .sy-opt", Math.min(n - 1, 1)); }
      else if (ui.go) await click(".sy-scrim .sy-btn.go");
      else if (st.grad) break;
      else {
        const c = await S(() => window.__gt.extras.story.dev.current());
        if (!c || c.busy) { await p.waitForTimeout(400); continue; }
        const k = c.obj && c.obj.k;
        if (k === "talk") await S(() => { void window.__gt.extras.story.dev.talk(); });
        else if (k === "choice" || k === "dorm" || k === "move") await click('.sy-tracker [data-b="act"]');
        else if (k === "ceremony") await p.waitForTimeout(600);
        else if (k === "reqs") { // the degree audit: finish side quests until the points requirement is met
          const sides = await S(() => window.__gt.extras.story.view().sides.map((q) => q.id));
          if (sides.length) await S((id) => { window.__gt.extras.story.trackQuest(id); window.__gt.extras.story.dev.skipObjective(); }, sides[0]);
          else break;
        } else await S(() => window.__gt.extras.story.dev.skipObjective());
        steps++;
      }
    } catch (e) { if (process.env.GT_QA_DEBUG) console.log("loop:", String(e && e.message || e).split("\n")[0]); } // a card closed under us: next loop
    await p.waitForTimeout(250);
  }
  const s = await S(() => window.__gt.extras.story.dev.state());
  const credits = s.transcripts.reduce((a, t) => a + t.credits, 0);
  ok("all 9 chapters reached (" + [...chapters].sort((a, b) => a - b).join(",") + ")", chapters.size >= 9);
  ok("8 transcripts, " + credits + " credits", s.transcripts.length === 8 && credits === 120);
  ok("housing moves: " + s.dorms.join(" > "), s.dorms.length >= 3);
  ok("choices: " + JSON.stringify(s.choices), s.choices.college && s.choices.club);
  ok("graduated (score " + s.gradScore + ")", !!s.gradAt);
  ok("grad_walk done", !!s.done.grad_walk);
  ok("no page errors (" + errors.length + ")", errors.length === 0);
  console.log("objective steps skipped: " + steps + ", pickers: " + picks + ", quests done: " + Object.keys(s.done).length);
  await b.close();
  const pass = Object.values(results).every(Boolean);
  console.log(pass ? "STORY FF: PASS" : "STORY FF: FAIL"); process.exit(pass ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

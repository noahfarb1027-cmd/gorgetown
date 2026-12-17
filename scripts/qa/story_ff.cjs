#!/usr/bin/env node
// Story Mode fast-forward smoke (docs/STORY.md): all 9 chapters on a fresh profile in a few minutes. Cards are
// answered through the real UI (title cards, dorm/housing pickers, choices, dialogues, transcripts, the finale);
// world objectives are skipped with the dev hook. Checks: every chapter opens, 8 transcripts x 15 credits = 120,
// requirements met, Commencement plays (cap toss, credits, diploma), graduation pays, no page errors.
// One run per college (fresh profile each): GT_QA_COLLEGES=ilr,humec,dyson (default) or "all"; clubs rotate across runs
// (GT_QA_CLUBS to pin). Choices pick that college at Convocation, "stay" when declaring, and that club at ClubFest.
// Branches (docs/STORY.md §5b): each run also follows a story path (GT_QA_BRANCHES=A,B,C rotating; default A,B):
//   A  close / books / intern   — owns up to Riley, all in on classes, the internship → return offer accepted
//   B  apart / scene / research — blows Riley off, lets go, puts themselves out there, summer research → PhD
//   C  mended / scene / intern  — blows Riley off, then apologises at the Straight
// and checks the path's own quests were played (and the other paths' weren't), its "remember when…" texts, the
// key-decisions recap on the yearbook page, who's in the stands at Commencement and the epilogue on the diploma.
// Usage: node scripts/qa/story_ff.cjs [baseUrl=http://localhost:4173]
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:4173";
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/story"; require("fs").mkdirSync(out, { recursive: true });
const ALL_COLLEGES = ["cals", "aap", "arts", "bowers", "eng", "humec", "ilr", "brooks", "dyson", "hotel"];
const COLS = (process.env.GT_QA_COLLEGES || "ilr,humec,dyson") === "all" ? ALL_COLLEGES : (process.env.GT_QA_COLLEGES || "ilr,humec,dyson").split(",");
const CLUB_ROT = (process.env.GT_QA_CLUBS || "band,sun,rotc,projteam,hockey,acappella,debate,clubsport,slope,dragon").split(",");
const PATHS = {
  A: { name: "close/books/intern", picks: ["kind", "books", "intern", "swim", "accept"], riley: "close", focus: "books", summer: "intern", advice: "swim",
    want: ["y2f_house", "y2f_prelim.study", "y2s_gardens.ta", "y3s_warm", "y4s_slope"], not: ["y2f_house.rift", "y2f_prelim.scene", "y2s_gardens.mic", "y3s_warm.apart", "y3s_warm.mended", "y4s_slope.apart"],
    texts: ["cb_y2_books", "cb_y3_close", "cb_y4_intern", "cb_y4s_theo"], sides: ["y4s_s_walk", "y4s_s_theo.swim"], stands: /Riley, holding a sign/, epi: /New York/ },
  B: { name: "apart/scene/research", picks: ["avoid", "letgo", "scene", "research", "clubfest", "phd"], riley: "apart", focus: "scene", summer: "research", advice: "clubfest",
    want: ["y2f_house.rift", "y2f_prelim.scene", "y2s_gardens.mic", "y3s_warm.apart", "y4s_slope.apart"], not: ["y2f_house", "y2f_prelim.study", "y2s_gardens.ta", "y3s_warm", "y3s_warm.mended", "y4s_slope"],
    texts: ["cb_y2_scene", "cb_y2_drift", "cb_y3_apart", "cb_y4_research", "cb_y4s_theo"], sides: ["y4s_s_walk.letter", "y4s_s_theo.clubfest"], stands: /livestream/, epi: /PhD/ },
  C: { name: "mended/scene/intern", picks: ["avoid", "apologise", "scene", "intern", "help", "negotiate"], riley: "mended", focus: "scene", summer: "intern", advice: "help",
    want: ["y2f_house.rift", "y2f_prelim.scene", "y2s_gardens.mic", "y3s_warm.mended", "y4s_slope"], not: ["y2f_house", "y3s_warm", "y3s_warm.apart", "y4s_slope.apart"],
    texts: ["cb_y2_scene", "cb_y2_drift", "cb_y3_mended", "cb_y4_intern"], sides: ["y4s_s_walk", "y4s_s_theo.help"], stands: /two coffees/, epi: /September/ },
};
const BR_ROT = (process.env.GT_QA_BRANCHES || "A,B").split(",");
let maxShots = +(process.env.GT_QA_SHOTS ?? 3), shots = 0;
const allResults = {};
async function run(b, college, club, runIdx, P) {
  const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
  p.setDefaultTimeout(120000); // a loaded shared box: clicks can wait a long time for the renderer
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  const results = {}; const ok = (k, v) => { results[k] = !!v; allResults[`${college}/${P.name}: ${k}`] = !!v; console.log((v ? "✓ " : "✗ ") + `[${college} · ${P.name}] ` + k); };
  const shot = async (name) => { if (shots >= maxShots) return; shots++; await p.screenshot({ path: `${out}/ff_${college}_${name}.png` }); };
  const S = (f, a) => p.evaluate(f, a);
  const click = (sel, i = 0) => S(([q, n]) => { const e = document.querySelectorAll(q)[n]; if (e) e.click(); return !!e; }, [sel, i]);
  // pick a wanted option id if the card has it (college, "stay", club, then the path's branch picks), else the 2nd option
  const marked = new Set(); // branch cards seen with "This will be remembered"
  const pickOpt = async (scope) => S(([sc, want]) => {
    const opts = [...document.querySelectorAll(sc + " [data-o]")]; if (!opts.length) return false;
    const by = (id) => opts.find((o) => o.dataset.o === id);
    const o = want.map(by).find(Boolean) ?? opts[Math.min(opts.length - 1, 1)];
    const rem = !!document.querySelector(sc + " .sy-remember");
    o.click(); return (rem ? "◆" : "") + o.dataset.o;
  }, [scope, [college, "stay", club, ...P.picks]]).then((r) => { if (typeof r === "string" && r.startsWith("◆")) marked.add(r.slice(1)); return r; });
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); localStorage.setItem("gt_look_set", "1"); localStorage.setItem("gt_story_hint", "1"); });
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&story=1&tut=0", { timeout: 120000 }); // tut=0: story_tutorial.cjs covers the orientation
  // the landing card picks the mode (a QA build has no Supabase: Story Mode runs signed out); then the creator and the intro
  const landing = await p.waitForSelector("button#yes, input", { timeout: 90000 });
  if (await landing.evaluate((e) => e.tagName === "BUTTON")) { await S(() => document.querySelector("button#yes").click()); await p.waitForSelector("button#story", { timeout: 15000 }); await S(() => document.querySelector("button#story").click()); }
  else { await p.fill("input", "Fast Forward"); await p.keyboard.press("Enter"); }
  await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 120000 }).then(() => S(() => document.querySelector(".gt-creator [data-a=done]").click())).catch(() => {});
  await p.waitForSelector(".sy-intro [data-a=go]", { timeout: 30000 }).then(() => S(() => document.querySelector(".sy-intro [data-a=go]").click())).catch(() => {});
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 }).then(() => true).catch(() => false));
  const chapters = new Set(); let shotT = false, shotG = false, steps = 0, picks = 0;
  // seasons follow the story clock (story/clock.ts + climate.ts): snapshot + check three dates on the way through
  const SNAP = { y1f_fws: { name: "freshman_fall_october", x: -40, z: -265 }, y1s_fws2: { name: "freshman_spring_february", x: -146, z: -134 }, y4s_slope: { name: "senior_spring_may", x: -215, z: -118 } };
  const seen = {};
  const t0 = Date.now();
  const limit = +(process.env.GT_QA_MINUTES || 18) * 60000;
  while (Date.now() - t0 < limit) {
    if (process.env.GT_QA_DEBUG) console.log("tick", JSON.stringify(await S(() => window.__gt.extras.story.dev.current())).slice(0, 160));
    const st = await S(() => { const s = window.__gt.extras.story.dev.state(); return { ch: s.ch, grad: !!s.gradAt }; });
    chapters.add(st.ch);
    const ui = await S(() => {
      const q = (s) => !!document.querySelector(s);
      return { title: q(".sy-title"), cine: q(".sy-cine"), dlg: q(".sy-dlg"), input: q('.sy-card input[aria-label="Residence hall"]'), opt: q(".sy-scrim .sy-opt"), tr: q(".sy-tr"), go: q(".sy-scrim .sy-btn.go"), grad: q(".sy-grad"), diploma: q(".sy-diploma"), yb: q(".sy-yb-card") };
    });
    try {
      if (ui.yb) {
        if (!seen.yb) { seen.yb = await S(() => [...document.querySelectorAll(".sy-yb-card .sy-yb-p")].map((f) => [f.querySelector("b")?.textContent, !!f.querySelector("img")])); seen.dec = await S(() => [...document.querySelectorAll(".sy-yb-card .sy-dec > div")].map((d) => d.innerText.replace(/\s+/g, " "))); await p.waitForTimeout(800); if (runIdx === 0) { await shot("yearbook"); if (require("./lib/docs.cjs").docsOn()) await p.screenshot({ path: `${require("./lib/docs.cjs").DOCS_DIR}/story-yearbook.png` }); } }
        await click(".sy-yb-card [data-a=yb-next]");
      } else if (ui.diploma) { seen.epi ??= await S(() => document.querySelector(".sy-diploma .sy-epi")?.textContent ?? ""); if (!shotG && runIdx === 0) { shotG = true; await shot("diploma"); } await click(".sy-diploma .sy-btn.go"); }
      else if (ui.grad) { seen.call ??= await S(() => document.querySelector(".sy-grad .sy-call")?.innerText ?? ""); await p.waitForTimeout(1500); await click(".sy-grad .sy-skip"); }
      else if (ui.title) await click(".sy-title");
      else if (ui.cine) await click(".sy-cine-skip");
      else if (ui.tr) { if (!shotT && st.ch >= 7 && runIdx === 0) { shotT = true; await shot("transcript"); } await click(".sy-scrim .sy-btn.go"); }
      else if (ui.input) { await click(".sy-card [data-a=rand]"); picks++; }
      else if (ui.dlg) { if (!(await pickOpt(".sy-dlg"))) await click(".sy-dlg .sy-more button"); }
      else if (ui.opt) await pickOpt(".sy-scrim");
      else if (ui.go) await click(".sy-scrim .sy-btn.go");
      else if (st.grad) break;
      else {
        const c = await S(() => window.__gt.extras.story.dev.current());
        if (!c || c.busy) { await p.waitForTimeout(400); continue; }
        const k = c.obj && c.obj.k;
        const slot = c.id.split(".")[0], sn = SNAP[slot]; // by slot: branch variants (y4s_slope.apart) count too
        if (sn && !seen[slot]) {
          await S(([x, z]) => window.__gt.tp(x, z), [sn.x, sn.z]);
          await p.waitForTimeout(7000); // clock time-lapse (≤ 3 s) + weather fades (~4 s)
          seen[slot] = await S(() => ({ now: window.__gt.extras.story.dev.now(), season: window.__gt.world.look.season, snow: +window.__gt.world.look.snow.toFixed(2), chip: document.querySelector(".gt-wx")?.textContent ?? "" }));
          if (runIdx === 0) await shot(sn.name);
          continue;
        }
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
  const colCourses = s.transcripts.flatMap((t) => t.courses).length;
  const variants = Object.keys(s.done).filter((id) => id.split(".")[1] === college);
  const clubDone = Object.keys(s.done).filter((id) => id.endsWith("." + club));
  ok("all 9 chapters reached (" + [...chapters].sort((a, b) => a - b).join(",") + ")", chapters.size >= 9);
  ok("8 transcripts, " + credits + " credits (" + colCourses + " course rows)", s.transcripts.length === 8 && credits === 120);
  ok(`college ${s.choices.college} kept through declaring (${s.choices.declare})`, s.choices.college === college && s.choices.declare === "stay");
  ok(`8 ${college} course quests + capstone done (${variants.length}; capstone ${variants.find((v) => v.startsWith("y4s_cap")) ?? "—"})`, variants.length === 8 && !!s.done[`y4s_cap.${college}.${P.summer}`]);
  // the branch path: its own quests, not the others'; its texts; Commencement and the recap
  const br = await S(() => window.__gt.extras.story.dev.branches());
  ok(`on branch riley=${br.riley} focus=${br.focus} summer=${br.summer} advice=${br.advice}`, br.riley === P.riley && br.focus === P.focus && br.summer === P.summer && br.advice === P.advice);
  ok(`path quests played: ${P.want.filter((id) => s.done[id]).join(", ")}`, P.want.every((id) => !!s.done[id]));
  ok(`other paths' quests not played (${P.not.filter((id) => s.done[id]).join(", ") || "none"})`, P.not.every((id) => !s.done[id]));
  ok(`"remember when…" texts: ${P.texts.filter((id) => s.sent[id]).join(", ")}`, P.texts.every((id) => !!s.sent[id]));
  // side invites drip one every ~75 s, so a fast-forwarded senior spring can graduate before they all arrive: a branch
  // side quest counts if it was texted or is on this path's senior-spring side list (dev.route)
  const routeSides = await S((o) => window.__gt.extras.story.dev.route(o)[7].sides, { college, club, mate: s.choices.mate, riley: P.riley, focus: P.focus, summer: P.summer, advice: P.advice });
  ok(`branch side quests on this path: ${P.sides.map((id) => `${id}${s.sent[id] ? " (texted)" : routeSides.includes(id) ? " (listed)" : " (MISSING)"}`).join(", ")}`, P.sides.every((id) => !!s.sent[id] || routeSides.includes(id)));
  ok(`branch cards marked "This will be remembered": ${[...marked].join(", ")}`, P.picks.every((x) => marked.has(x)));
  ok(`Commencement: "${(seen.call ?? "").split("\n").slice(-1)[0]}"`, P.stands.test(seen.call ?? ""));
  ok(`yearbook recap of key decisions (${(seen.dec ?? []).length}: ${(seen.dec ?? []).join(" | ").slice(0, 160)}…)`, (seen.dec ?? []).length >= 6);
  ok(`diploma epilogue: "${(seen.epi ?? "").slice(0, 120)}"`, P.epi.test(seen.epi ?? ""));
  ok(`club ${s.choices.club}: 3 club quests (${clubDone.length})`, s.choices.club === club && clubDone.length === 3);
  ok("housing moves: " + s.dorms.join(" > "), s.dorms.length >= 3);
  const f = seen.y1f_fws, w = seen.y1s_fws2, m = seen.y4s_slope;
  ok(`Freshman Fall: fall colour in October (season ${f?.season}, "${f?.chip}")`, f && f.season === 3 && /Oct/.test(f.chip) && /Freshman Fall/.test(f.chip));
  ok(`Freshman Spring: snow on the ground in February (snow ${w?.snow}, season ${w?.season}, "${w?.chip}")`, w && w.season === 0 && w.snow > 0.3 && /Feb/.test(w.chip));
  ok(`Senior Spring: May green, no snow (season ${m?.season}, snow ${m?.snow}, "${m?.chip}")`, m && m.season === 1 && m.snow === 0 && /May/.test(m.chip) && /Senior Spring/.test(m.chip));
  ok("graduated (score " + s.gradScore + ")", !!s.gradAt);
  const yb = seen.yb ?? [];
  ok(`yearbook page at Commencement: ${yb.length} photos (${yb.map(([c, i]) => c + (i ? "" : " [no img]")).join(" | ")})`, yb.length >= 5 && yb.filter(([, i]) => i).length >= 4);
  const encs = Object.keys(s.enc ?? {});
  ok(`campus encounters opened: ${encs.join(", ") || "none"} (done ${encs.filter((id) => s.done[id]).length})`, encs.length >= 1);
  ok(`room pact with Riley (${s.choices.mate}): ${Object.keys(s.done).find((id) => id.startsWith("y1f_s_pact")) ?? "—"} · last walk ${s.done.y4s_s_walk ? "done" : "not done"}`, !!s.choices.mate);
  ok("grad_walk done", !!s.done.grad_walk);
  ok("no page errors (" + errors.length + ")", errors.length === 0);
  console.log(`[${college}] objective steps skipped: ${steps}, pickers: ${picks}, quests done: ${Object.keys(s.done).length}, ${Math.round((Date.now() - t0) / 1000)} s`);
  await p.close();
  return Object.values(results).every(Boolean);
}
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  let pass = true;
  for (let i = 0; i < COLS.length; i++) pass = (await run(b, COLS[i], CLUB_ROT[i % CLUB_ROT.length], i, PATHS[BR_ROT[i % BR_ROT.length]])) && pass;
  await b.close();
  console.log(pass ? `STORY FF: PASS (${COLS.map((c, i) => `${c} · ${PATHS[BR_ROT[i % BR_ROT.length]].name}`).join(", ")})` : "STORY FF: FAIL"); process.exit(pass ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

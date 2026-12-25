#!/usr/bin/env node
// Core-loop bot: open-world entry (one tap) → world loads → collect a lost ID (Bux credited) → plaque prompt → activity intro opens → cancel.
// Usage: node scripts/qa/core_loop.cjs [baseUrl=http://localhost:4173]
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:4173";
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa"; require("fs").mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1000, height: 640 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); }); p.on("console", (m) => { if (m.type() === "error") console.log("[console.error]", m.text().slice(0, 200)); });
  const results = {}; const ok = (k, v) => { results[k] = v; console.log((v ? "✓ " : "✗ ") + k); };
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0", { timeout: 120000 });
  await p.evaluate(() => { localStorage.setItem("gt_look_set", "1"); });
  // the landing card (any build): "Play open world" — one tap, no sign-in
  // the landing card: "Are you at Cornell?" → No = the open world, one tap (a reload / a returning player goes straight in)
  await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 }); console.log("landing ok");
  if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 200000 }).then(() => true).catch(() => false));
  await p.waitForTimeout(3000);
  if (await p.locator(".gt-creator-card").waitFor({ timeout: 20000 }).then(() => true).catch(() => false)) await p.locator('.gt-creator-card [data-a="done"]').click();
  // collect: teleport onto the first uncollected ID
  const id = await p.evaluate(async () => { const c = await fetch("/campus/collectibles.json").then((r) => r.json()); return c.ids[0]; });
  const before = await p.evaluate(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? '{"bux":0}').bux ?? 0);
  await p.evaluate((i) => window.__gt.tp(i.x, i.z), id);
  await p.waitForTimeout(6000);
  const after = await p.evaluate(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? '{"bux":0}').bux ?? 0);
  ok(`lost ID collected (+${after - before} Bux)`, after - before >= 10);
  // plaque prompt
  const pl = await p.evaluate(async () => (await fetch("/campus/collectibles.json").then((r) => r.json())).plaques[0]);
  await p.evaluate((q) => window.__gt.tp(q.x + 0.5, q.z), pl);
  // poll (the prompt label animates in): up to 10 s
  await p.waitForFunction(() => /plaque/i.test(document.querySelector(".gt-prompt, [class*=prompt]")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
  const prompt = await p.evaluate(() => document.querySelector(".gt-prompt, [class*=prompt]")?.textContent ?? "");
  ok(`plaque prompt ("${prompt.trim().slice(0, 40)}")`, /plaque/i.test(prompt));
  await p.screenshot({ path: out + "/core_plaque.png" });
  // activity intro from the world
  await p.evaluate(() => { window.__gt.play("prelim"); });
  await p.waitForTimeout(5000);
  const intro = await p.evaluate(() => document.body.innerText.includes("Prelim"));
  ok("activity intro card opens", intro);
  await p.screenshot({ path: out + "/core_intro.png" });
  await p.keyboard.press("Escape"); await p.waitForTimeout(1500); await p.keyboard.press("Escape"); await p.waitForTimeout(1500);
  ok("runner releases after cancel", await p.evaluate(() => !window.__gt.runner.busy));
  // interiors: enter a spec-driven building and a bespoke one, then come back out
  for (const fac of ["2004", "2005"]) {
    await p.evaluate((f) => { window.__gt.enter(f); }, fac);
    const inside = await p.waitForFunction(() => window.__gt.hotspots && document.body.innerText.length > 0 && window.__gt.player.space && window.__gt.player.space !== window.__gt.world, null, { timeout: 60000 }).then(() => true).catch(() => false);
    await p.waitForTimeout(2500); await p.screenshot({ path: out + `/core_inside_${fac}.png` });
    ok(`enter building ${fac}`, inside);
    await p.evaluate(() => window.__gt.exit()); await p.waitForTimeout(2500);
    ok(`exit building ${fac}`, await p.evaluate(() => window.__gt.player.space === window.__gt.world));
  }
  ok(`no page errors (${errors.length})`, errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 5).join("\n"));
  await b.close();
  process.exit(Object.values(results).every(Boolean) ? 0 : 1);
})();

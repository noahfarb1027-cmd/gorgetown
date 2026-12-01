// Signed-in smoke test against a PRODUCTION build (real Supabase): the landing card says "Continue Story" for the test
// account (no email step), Story Mode opens on the avatar creator (first time) or straight in the world, signed in. Usage: node scripts/qa/signed_in.cjs [base=http://localhost:4501]
const { chromium } = require("playwright");
const { signIn } = require("./lib/signin.cjs");
const base = process.argv[2] || "http://localhost:4501";
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1100, height: 700 } });
  const s = await signIn(ctx);
  const page = await ctx.newPage();
  const errs = [], fails = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("requestfailed", (r) => { if (r.url().includes("supabase.co")) fails.push(r.url()); });
  await page.goto(base + "/?q=low", { waitUntil: "domcontentloaded" });
  const ok = (name, v) => { console.log(`${v ? "✓" : "✗"} ${name}`); if (!v) process.exitCode = 1; };
  // the landing card: a signed-in player sees "Continue Story" under "Play open world"
  const cont = await page.waitForSelector("button#story", { timeout: 120000 }).then((e) => e.innerText()).catch(() => "");
  ok(`landing: "${cont}" for the signed-in account`, /Continue Story/.test(cont));
  await page.click("button#story").catch(() => {});
  // The email card must never appear for a signed-in player.
  const t0 = Date.now(); let sawEmail = false, inGame = false;
  while (Date.now() - t0 < 240000) {
    sawEmail ||= await page.locator("#email").isVisible().catch(() => false);
    inGame = await page.evaluate(() => !!(window.__gt && window.__gt.player)).catch(() => false);
    if (inGame || sawEmail) break;
    await page.waitForTimeout(1000);
  }
  ok("no email sign-in card", !sawEmail);
  ok(`reached the world (${Math.round((Date.now() - t0) / 1000)} s)`, inGame);
  // A signed-in player with a profile lands on the avatar creator (first run) or straight in the world.
  const creator = await page.locator("text=Make your student").count();
  // (the name is on the 3D tag, not in the DOM): Story Mode, joined with the account's token
  const hudName = await page.evaluate(() => window.__gt?.mode === "story" && !!window.__gt?.net?.joinOpts?.token).catch(() => false) ? 1 : 0;
  ok(`signed-in UI shown (${creator ? "avatar creator" : hudName ? "HUD" : "neither"})`, creator > 0 || hudName > 0);
  ok(`no Supabase request failures${fails.length ? ": " + fails.slice(0, 3).join(", ") : ""}`, fails.length === 0);
  ok(`no page errors${errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""}`, errs.length === 0);
  await page.screenshot({ path: process.env.GT_QA_SHOT || "/var/tmp/signed_in.png" });
  console.log(`user ${s.user.id.slice(0, 8)}…`);
  await b.close();
})();

// The open world must show no Story-persona text (toasts, inbox, HUD, phone) — on a device that also holds a Story
// sign-in, production build, ~3 min + reload; Story Mode must still show its content (client/src/mode.ts). Usage: node scripts/qa/free_roam_text.cjs <base> <outDir> [minutes=3]
const { chromium } = require("playwright");
const { signIn } = require("./lib/signin.cjs");
const [base, out, mins = "3"] = process.argv.slice(2);
const PERSONA = /fresh(man|men)|first[- ]year|\bRA\b|\bRiley\b|move[- ]in day|moving in|semester|chapter \d|roommate|orientation|prefrosh|sophomore|\bjunior\b|\bMaya\b|\bJordan\b|\bPriya\b|hotelie|commencement|four years/i;
const results = []; const ok = (k, v, x = "") => { results.push(v); console.log((v ? "✓ " : "✗ ") + k + (x ? "  " + x : "")); };
const ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
async function page(b, init) {
  const ctx = await b.newContext({ viewport: { width: 1200, height: 760 } });
  await signIn(ctx);
  await ctx.addInitScript(() => { // every toast that is ever shown
    window.__toasts = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.closest?.(".gt-toasts")) window.__toasts.push(n.textContent); }).observe(document, { subtree: true, childList: true });
  });
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  return { ctx, p, errors };
}
const inWorld = (p) => p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.player, null, { timeout: 600000 }).then(() => true).catch(() => false);
/** The landing card → the mode (open world: "#open"; Story: "#story" = Continue Story). */
async function landing(p, mode) {
  const btn = await p.waitForSelector(mode === "story" ? "button#story" : "button#open", { timeout: 180000 }).catch(() => null);
  if (!btn) return false; await btn.click(); return true;
}
/** The creator, when this character has none yet (Story Mode: once per account, so maybe not). */
async function creator(p, required) {
  const c = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: required ? 90000 : 25000 }).catch(() => null);
  if (!c) return !required;
  await p.waitForTimeout(1200); await p.evaluate(() => document.querySelector(".gt-creator [data-a=done]").click()); return true;
}
async function harvest(p, label) {
  const phone = {};
  await p.keyboard.press("Escape").catch(() => {});
  for (const tab of ["Missions", "Inbox", "Collection", "Story", "Settings", "Activities"]) {
    await p.evaluate((t) => window.__gt.extras.phone.open(t), tab); await p.waitForTimeout(400);
    phone[tab] = await p.evaluate(() => document.querySelector(".gt-phone .ph-body")?.innerText ?? "");
    if (tab === "Inbox") await p.screenshot({ path: `${out}/${label}-inbox.png` });
  }
  await p.evaluate(() => window.__gt.extras.phone.close());
  const hud = await p.evaluate(() => { const u = document.getElementById("ui"); const ph = u.querySelector(".gt-phone"); const was = ph?.hidden; return u.innerText; });
  const toasts = await p.evaluate(() => window.__toasts.slice());
  await p.screenshot({ path: `${out}/${label}-hud.png` });
  return { phone, hud, toasts };
}
function check(label, h) {
  const bad = [];
  for (const t of h.toasts) if (PERSONA.test(t)) bad.push("toast: " + t);
  for (const [k, v] of Object.entries(h.phone)) for (const line of v.split("\n")) if (PERSONA.test(line)) bad.push(`phone ${k}: ${line}`);
  for (const line of h.hud.split("\n")) if (PERSONA.test(line)) bad.push("hud: " + line);
  ok(`${label}: no story-persona text (${h.toasts.length} toasts, ${h.phone.Inbox.split("\n").filter(Boolean).length} inbox lines)`, bad.length === 0, bad.slice(0, 8).join(" || "));
  console.log(`  ${label} toasts:`, JSON.stringify(h.toasts.slice(0, 12)));
  console.log(`  ${label} inbox:`, JSON.stringify(h.phone.Inbox.slice(0, 600)));
  console.log(`  ${label} missions:`, JSON.stringify(h.phone.Missions.slice(0, 400)));
}
(async () => {
  require("fs").mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ARGS });
  if (process.env.ONLY !== "story") // ── open world, fresh device, with a polluted inbox from an older build (legacy RA text + old story texts) ──
  {
    const { p, errors } = await page(b, () => {
      if (sessionStorage.getItem("seeded")) return; sessionStorage.setItem("seeded", "1");
      localStorage.setItem("gt_inbox", JSON.stringify([
        { id: 1, kind: "mission", from: "Maya (your RA)", text: "Welcome to campus!! First things first — find your dorm.", at: Date.now() - 86400000, clock: "" },
        { id: 2, kind: "story", from: "Riley", text: "hey roommate!! move-in is chaos", at: Date.now() - 86000000, clock: "" },
      ]));
    });
    await p.goto(base + "/?q=low&event=food", { timeout: 180000, waitUntil: "domcontentloaded" });
    ok("open world: landing → Play open world", await landing(p, "open"));
    ok("open world: reached the world (this device also holds a Story sign-in)", await inWorld(p));
    ok("open world: no creator in the way (straight in)", await creator(p, false));
    const t0 = Date.now();
    await p.keyboard.down("KeyW"); // wander a little: positional missions / events fire
    while (Date.now() - t0 < +mins * 60000) { await p.waitForTimeout(15000); await p.evaluate(() => { const g = window.__gt; g.player.input.yaw += 0.6; }).catch(() => {}); }
    await p.keyboard.up("KeyW");
    const mode = await p.evaluate(() => [window.__gt.mode, window.__gt.extras.story.active]);
    ok(`open world: mode ${mode[0]}, story inactive`, mode[0] === "open_world" && mode[1] === false);
    check("open world (3 min)", await harvest(p, "free"));
    await p.reload({ timeout: 180000, waitUntil: "domcontentloaded" });
    ok("open world: reload re-enters (same tab, no landing card)", await inWorld(p));
    await p.waitForTimeout(+mins * 20000);
    check("open world after reload", await harvest(p, "free-reload"));
    ok(`open world: no page errors (${errors.length})`, errors.length === 0, errors.slice(0, 3).join(" | "));
  }
  // ── story mode still shows its content ──
  {
    const { p, errors } = await page(b);
    await p.goto(base + "/?q=low", { timeout: 180000, waitUntil: "domcontentloaded" });
    ok("story: landing → Continue Story", await landing(p, "story"));
    ok("story: reached the world", await inWorld(p));
    ok("story: the creator once (if this account has no student yet)", await creator(p, false));
    await p.waitForTimeout(6000);
    const intro = await p.evaluate(() => document.body.innerText);
    const st = await p.evaluate(() => { const s = window.__gt.extras.story.s; return { intro: s.intro, tut: s.tut, done: Object.keys(s.done).length, claimed: Object.keys(s.claimed ?? {}).length, at: s.savedAt, keys: Object.keys(localStorage).filter((k) => /story/.test(k)) }; });
    ok("story: the intro shows the story cast / premise", /Riley|first-year|roommate|Move-in/i.test(intro), JSON.stringify(st) + " " + intro.replace(/\s+/g, " ").slice(0, 120));
    await p.screenshot({ path: `${out}/story-intro.png` });
    // skip the intro + cinematic as a player would (buttons), then check the Story tab and the inbox
    for (let i = 0; i < 12; i++) { const clicked = await p.evaluate(() => { const b = [...document.querySelectorAll(".sy-scrim button, .sy-cine button, .sy-scrim [data-a]")].find((x) => !/free roam|back to the title/i.test(x.textContent)); if (b) { b.click(); return true; } return false; }); if (!clicked) break; await p.waitForTimeout(1500); }
    await p.waitForTimeout(15000);
    await p.evaluate(() => window.__gt.extras.phone.open("Story")); await p.waitForTimeout(600);
    const tab = await p.evaluate(() => document.querySelector(".gt-phone .ph-body")?.innerText ?? "");
    await p.evaluate(() => window.__gt.extras.phone.open("Inbox")); await p.waitForTimeout(600);
    const inboxTxt = await p.evaluate(() => document.querySelector(".gt-phone .ph-body")?.innerText ?? "");
    await p.screenshot({ path: `${out}/story-inbox.png` });
    const toasts = await p.evaluate(() => window.__toasts.slice());
    ok("story: Story tab shows the chapter / quests", PERSONA.test(tab) || /QUESTS|NOW|Move-In|Freshman/i.test(tab), tab.replace(/\s+/g, " ").slice(0, 160));
    ok("story: story texts reach toasts / Inbox", toasts.some((t) => /📱/.test(t)) || /Maya|Riley|Mom|Dad/.test(inboxTxt), JSON.stringify(toasts.slice(0, 4)));
    ok(`story: no page errors (${errors.length})`, errors.length === 0, errors.slice(0, 3).join(" | "));
  }
  await b.close();
  console.log(results.every(Boolean) ? "ALL PASS" : "FAILED");
  process.exit(results.every(Boolean) ? 0 : 1);
})();

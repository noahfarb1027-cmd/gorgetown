import { GAME, isCornellEmail, lastInitialFromNetId, displayName } from "../../../shared/config";
import { supabase, authEnabled, myProfile, detachSupabase, loadSupabase, type Profile } from "../supabase";
import { track, identify, tagSession } from "../analytics";
import { setMode, resumeMode, takePick, openWorldBefore, rememberedEmail, rememberEmail, scopeStory, openWorldName, OPEN_WORLD_BLURB, STORY_BLURB } from "../mode";
import { pullSave } from "../story/account";
import { liveLine } from "./live";
import { $, el, esc, uiRoot } from "./dom";
import type { Session } from "./index";

type Resolve = (s: Session) => void;
type Progress = () => { pct: number; label: string };

const ROLE_OPTS = ["student", "grad", "faculty", "staff", "alum", "other"].map((r) => `<option value="${r}">${r[0].toUpperCase() + r.slice(1)}</option>`).join("");
const YEAR_OPTS = [2027, 2028, 2029, 2030, 2026].map((y) => `<option value="${y}">'${String(y).slice(2)}</option>`).join("") + `<option value="">—</option>`;
const DOMAIN = `@${GAME.allowedEmailDomain}`;

let root: HTMLElement | null = null;
let progress: Progress | null = null;
let timer = 0;

const pct = () => (progress ? Math.max(0, Math.min(100, progress().pct)) : 100);

function mount() {
  if (root?.isConnected) return root;
  // index.html paints a static copy of this card before any JS runs: adopt it so nothing flashes or re-animates
  const boot = document.getElementById("gt-boot");
  if (boot) { root = boot; boot.removeAttribute("id"); } else { root = el("div", "landing"); uiRoot().appendChild(root); }
  clearInterval(timer);
  timer = window.setInterval(paintProgress, 150);
  // the live player count (ui/live.ts): plain HTTP, refreshed every 20 s while the card is up, hidden if unavailable
  if (!root.querySelector(".gt-live")) root.querySelector(".gt-steps-slot")?.insertAdjacentHTML("beforebegin", `<p class="gt-live" hidden aria-live="polite"></p>`);
  const ll = root.querySelector<HTMLElement>(".gt-live");
  if (ll && !live) live = liveLine(ll);
  return root;
}
let live: { stop(): void } | null = null;
function paintProgress() {
  if (!root) return;
  const bar = root.querySelector<HTMLElement>(".gt-load-bar i"), lab = root.querySelector<HTMLElement>(".gt-load-label");
  if (!bar || !lab) return;
  const p = pct();
  bar.style.transform = `scaleX(${p / 100})`;
  lab.textContent = !progress ? "" : p >= 100 ? "Campus ready" : `${progress().label || "Loading campus"} · ${Math.round(p)}%`;
  root.classList.toggle("is-ready", p >= 100);
}

/** Paper card with the masthead; `step` is 1..3 for the sign-in stepper (0 = none). */
function card(html: string, step = 0) {
  const r = mount();
  const date = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/New_York" });
  const steps = !step ? "" : `<ol class="gt-steps" aria-label="Sign-in steps">${["Email", "Code", "Profile"].map((s, i) => `<li class="${i + 1 === step ? "on" : i + 1 < step ? "done" : ""}"><span>${i + 1}</span>${s}</li>`).join("")}</ol>`;
  // keep the masthead and footer (and their entrance animation) across steps; only the steps and form change
  const slot = r.querySelector<HTMLElement>(".gt-steps-slot"), form = r.querySelector<HTMLElement>(".gt-form");
  if (slot && form) {
    slot.innerHTML = steps; form.innerHTML = html;
    paintProgress();
    const f = r.querySelector<HTMLInputElement>("input:not([value]), input");
    if (f && !matchMedia("(pointer: coarse)").matches) f.focus({ preventScroll: true });
    return;
  }
  r.innerHTML = `
  <main class="landing-card" role="dialog" aria-label="${esc(GAME.displayName)}">
    <header class="masthead">
      <div class="masthead-top"><span>Ithaca, N.Y.</span><span>${esc(date)}</span></div>
      <h1>${esc(GAME.displayName)}</h1>
      <div class="masthead-rule"><span class="kicker">The whole campus, online</span></div>
      <p class="dek">Walk the real campus, building for building, with everyone else who's on right now.</p>
    </header>
    <p class="gt-live" hidden aria-live="polite"></p>
    <div class="gt-steps-slot">${steps}</div>
    <div class="gt-form">${html}</div>
    <footer class="landing-foot">
      <div class="gt-load" aria-live="polite"><div class="gt-load-bar"><i></i></div><span class="gt-load-label"></span></div>
      <p class="fine">${esc(GAME.disclaimer)} <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a></p>
    </footer>
  </main>`;
  { const ll = r.querySelector<HTMLElement>(".gt-live"); if (ll && !live) live = liveLine(ll); }
  paintProgress();
  const first = r.querySelector<HTMLInputElement>("input:not([value]), input");
  if (first && !matchMedia("(pointer: coarse)").matches) first.focus({ preventScroll: true });
}

/** Leave the landing once the world is loaded; show a quiet waiting card until then. */
function finish(resolve: Resolve, s: Session) {
  const go = () => {
    clearInterval(timer); live?.stop(); live = null;
    const r = root; root = null;
    if (r) { r.classList.add("is-leaving"); setTimeout(() => r.remove(), 380); }
    resolve(s);
  };
  if (pct() >= 100) return go();
  card(`<p class="gt-wait"><b>Welcome, ${esc(s.name)}.</b> Campus is still arriving — you'll walk in the moment it's ready.</p>`);
  const t = window.setInterval(() => { if (pct() >= 100) { clearInterval(t); go(); } }, 120);
}

/**
 * Resolve once the player is ready to enter the world (mode.ts):
 *  - nobody signed in, first visit: one question, "Are you at Cornell?" — No goes straight into the open world; Yes
 *    asks "Story Mode or Open World?" (Story Mode → Cornell email → code → in).
 *  - a returning open-world player: straight back in, no question (Story Mode is in Settings → Play).
 *  - signed in to Story Mode on this browser: "Continue Story" on top (no email, no code), "Open World" under it.
 *  - a reload in the same tab: straight back into the mode it was in. Settings → Play → Switch asks again.
 */
export function runLanding(opts?: { progress?: Progress }): Promise<Session> {
  progress = opts?.progress ?? null;
  track("landing", { auth: authEnabled });
  return new Promise((resolve) => {
    const resume = resumeMode(), pick = takePick();
    if ((resume === "open_world" && !pick) || pick === "open_world") return enterOpenWorld(resolve, !pick);
    // the client is a lazy chunk (supabase.ts): fetched now, in parallel with the campus; the static boot card shows meanwhile
    void loadSupabase().then((sb) => {
      if (!sb) {
        if (resume === "story" && !pick) return enterLocalStory(resolve);
        if (pick) return modeFlow(resolve);
        return openWorldBefore() ? enterOpenWorld(resolve, true) : cornellFlow(resolve);
      }
      sb.auth.getSession().then(async ({ data }) => {
        const p = data.session ? await myProfile() : null;
        if (resume === "story" && data.session && p && !pick) return enterStory(resolve, data.session.access_token, p, true);
        if (data.session) return signedFlow(resolve, { email: data.session.user.email ?? "", profile: p });
        if (pick === "story") { tagSession({ mode: "story" }); track("story_start", { returning: false, signed_in: false, from: "settings" }); return emailFlow(resolve); }
        if (pick) return modeFlow(resolve);
        if (openWorldBefore()) return enterOpenWorld(resolve, true);
        cornellFlow(resolve);
      });
    });
  });
}

/** First visit: the one question. */
export function cornellFlow(resolve: Resolve) {
  card(`
    <p class="gt-q">Are you at Cornell?</p>
    <div class="gt-yn"><button id="yes" class="big">Yes</button><button id="no" class="big ghost">No</button></div>`);
  $("#no").onclick = () => { track("cornell_no"); enterOpenWorld(resolve, false); };
  $("#yes").onclick = () => { track("cornell_yes"); modeFlow(resolve); };
}

/** "Story Mode or Open World?" (Cornell: yes, or asked from Settings → Play). */
export function modeFlow(resolve: Resolve) {
  card(`
    <p class="gt-q">Story Mode or Open World?</p>
    <button id="story" class="big">Story Mode</button>
    <p class="hint">${esc(STORY_BLURB)}${supabase ? "" : " (Sign-in is off in this build: saved on this device.)"}</p>
    <button id="open" class="big ghost">Open World</button>
    <p class="hint">${esc(OPEN_WORLD_BLURB)}</p>`);
  $("#open").onclick = () => enterOpenWorld(resolve, false);
  $("#story").onclick = () => {
    tagSession({ mode: "story" });
    track("story_start", { returning: false, signed_in: false });
    if (!supabase) return enterLocalStory(resolve);
    emailFlow(resolve);
  };
}

/** Signed in to Story Mode on this browser: no email, no code — one tap. */
export function signedFlow(resolve: Resolve, signed: { email: string; profile: Profile | null }) {
  card(`
    <button id="story" class="big">${signed.profile ? "Continue Story" : "Continue Story Mode"}</button>
    <p class="hint">${signed.profile ? `Signed in as <b>${esc(signed.profile.display_name)}</b>. Your story picks up exactly where you left it.` : "You're signed in: finish your profile to start."}</p>
    <button id="open" class="big ghost">Open World</button>
    <p class="hint">${esc(OPEN_WORLD_BLURB)}</p>
    <button id="signout" class="link">Not you? Sign out</button>`);
  $("#open").onclick = () => enterOpenWorld(resolve, false);
  $("#story").onclick = () => {
    tagSession({ mode: "story" });
    track("story_start", { returning: !!signed.profile, signed_in: true });
    void supabase!.auth.getSession().then(({ data }) => {
      if (!data.session) return emailFlow(resolve);
      if (signed.profile) return enterStory(resolve, data.session.access_token, signed.profile, false);
      profileFlow(resolve, signed.email);
    });
  };
  $("#signout").onclick = async () => { await supabase?.auth.signOut().catch(() => {}); cornellFlow(resolve); };
}

/** Open world: no account, no email, nothing sent to Supabase (detachSupabase); joins the game server anonymously. */
function enterOpenWorld(resolve: Resolve, resumed: boolean) {
  setMode("open_world");
  detachSupabase();
  tagSession({ mode: "open_world" });
  track("open_world_enter", { resumed });
  const name = openWorldName();
  finish(resolve, { mode: "open_world", name, anonName: name });
}

/** A build without Supabase (dev / `vite --mode qa`): Story Mode with no account, saved on this device only. */
function enterLocalStory(resolve: Resolve) {
  setMode("story");
  scopeStory("local");
  tagSession({ mode: "story" });
  finish(resolve, { mode: "story", name: "You", anonName: "Student" });
}

export function emailFlow(resolve: Resolve, err = "") {
  const known = rememberedEmail();
  card(`
    <label>Cornell email<input id="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="netid${DOMAIN}" value="${esc(known)}" /></label>
    <button id="send" class="big">Send my code</button>
    <p class="err" role="alert">${esc(err)}</p>
    <p class="hint">Story Mode saves your student and progress to your Cornell sign-in, so you can pick it up on any browser. We'll send a 6-digit code (no links to click). Your NetID is never shown to anyone.</p>
    <button id="back" class="link">Back · play the open world instead</button>`, 1);
  const send = async () => {
    const email = $<HTMLInputElement>("#email").value.trim().toLowerCase();
    if (!isCornellEmail(email)) { $(".err").textContent = `That needs to be an ${DOMAIN} address.`; return; }
    $<HTMLButtonElement>("#send").disabled = true; $("#send").textContent = "Sending…";
    const ref = new URLSearchParams(location.search).get("ref");
    if (ref) localStorage.setItem("gt_ref", ref);
    const { error } = await supabase!.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) return emailFlow(resolve, error.message);
    rememberEmail(email);
    track("code_sent");
    codeFlow(resolve, email);
  };
  $("#send").onclick = send;
  $("#back").onclick = () => modeFlow(resolve);
  $<HTMLInputElement>("#email").onkeydown = (e) => { if (e.key === "Enter") send(); };
  if (known) $<HTMLButtonElement>("#send").focus({ preventScroll: true }); // only the code left to type
}

const RESEND_S = 60;
let sentAt = 0;
/** The code: focused, paste-friendly (any spacing or dashes), submits itself at 6 digits; resend after a cooldown. */
export function codeFlow(resolve: Resolve, email: string, err = "") {
  if (!err) sentAt = Date.now();
  card(`
    <p class="hint lead">Code sent to <b>${esc(email)}</b>. Check Junk/Quarantine if it's not there in a minute.</p>
    <label>6-digit code<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="14" placeholder="······" class="code" /></label>
    <button id="verify" class="big">Verify</button>
    <p class="err" role="alert">${esc(err)}</p>
    <div class="gt-code-more"><button id="resend" class="link" disabled>Resend code</button><button id="back" class="link">Use a different email</button></div>`, 2);
  const input = $<HTMLInputElement>("#code"), resend = $<HTMLButtonElement>("#resend");
  input.focus({ preventScroll: true }); // the code is all that's left: focus it on every device
  let busy = false;
  const verify = async () => {
    const token = input.value.replace(/\D/g, "").slice(0, 6);
    if (token.length !== 6 || busy) return;
    busy = true; $<HTMLButtonElement>("#verify").disabled = true; $("#verify").textContent = "Checking…"; $(".err").textContent = "";
    const { data, error } = await supabase!.auth.verifyOtp({ email, token, type: "email" });
    if (error || !data.session) return codeFlow(resolve, email, error?.message ?? "That code didn't work.");
    track("verified");
    const p = await myProfile();
    if (p) return enterStory(resolve, data.session.access_token, p, false);
    profileFlow(resolve, email);
  };
  $("#verify").onclick = verify;
  input.oninput = () => { const d = input.value.replace(/\D/g, ""); if (d !== input.value) input.value = d.slice(0, 6); if (d.length >= 6) void verify(); };
  const tick = () => {
    if (!resend.isConnected) return;
    const left = Math.ceil(RESEND_S - (Date.now() - sentAt) / 1000);
    resend.disabled = left > 0; resend.textContent = left > 0 ? `Resend code (${left} s)` : "Resend code";
    if (left > 0) setTimeout(tick, 1000);
  };
  tick();
  resend.onclick = async () => {
    resend.disabled = true;
    const { error } = await supabase!.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) return codeFlow(resolve, email, error.message);
    track("code_sent", { resend: true });
    codeFlow(resolve, email);
  };
  $("#back").onclick = () => emailFlow(resolve);
}

export function profileFlow(resolve: Resolve, email: string, err = "") {
  const netid = email.split("@")[0];
  card(`
    <div class="row2">
      <label>First name<input id="first" maxlength="20" autocomplete="given-name" /></label>
      <label class="narrow">Last initial<input id="li" maxlength="1" value="${esc(lastInitialFromNetId(netid))}" /></label>
    </div>
    <div class="row2">
      <label>Class<select id="year">${YEAR_OPTS}</select></label>
      <label>I'm a<select id="role">${ROLE_OPTS}</select></label>
    </div>
    <p class="hint">Others will see you as <b id="preview">—</b></p>
    <button id="save" class="big">Next: make your student</button>
    <p class="err" role="alert">${esc(err)}</p>`, 3);
  const upd = () => { $("#preview").textContent = displayName($<HTMLInputElement>("#first").value || "First", $<HTMLInputElement>("#li").value) || "—"; };
  $("#first").oninput = upd; $("#li").oninput = upd; upd();
  $("#save").onclick = async () => {
    const first = $<HTMLInputElement>("#first").value.trim();
    if (!first) return;
    const year = $<HTMLSelectElement>("#year").value;
    const { error } = await supabase!.rpc("create_profile", {
      p_first: first, p_last_initial: $<HTMLInputElement>("#li").value.trim().toUpperCase(),
      p_class_year: year ? Number(year) : null, p_role: $<HTMLSelectElement>("#role").value,
      p_ref: localStorage.getItem("gt_ref"),
    });
    if (error) return profileFlow(resolve, email, error.message);
    const { data } = await supabase!.auth.getSession();
    const p = await myProfile();
    track("profile_created", { class_year: year });
    enterStory(resolve, data.session!.access_token, p!, false);
  };
}

/** Story Mode, signed in: this account's storage scope (mode.ts), its saved story (account.ts), then the world. */
async function enterStory(resolve: Resolve, token: string, profile: Profile, resumed: boolean) {
  setMode("story");
  scopeStory(profile.id);
  tagSession({ mode: "story" });
  // Anonymous profile id only; no email or name leaves for analytics (owner's choice, 2026-11-30).
  identify(profile.id, { class_year: profile.class_year, role: profile.role });
  supabase?.rpc("claim_daily");
  await pullSave();
  finish(resolve, { mode: "story", token, profile, name: profile.display_name });
}

/** Dev page only: let a mock supply the progress source before previewing a single step. */
export function _setProgress(p: Progress | null) { progress = p; }

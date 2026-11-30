import { GAME, isCornellEmail, lastInitialFromNetId, displayName } from "../../../shared/config";
import { supabase, authEnabled, myProfile, type Profile } from "../supabase";
import { track, identify, tagSession } from "../analytics";
import { isGuest, setGuest, GUEST_BLURB } from "../guest";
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
  return root;
}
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
    <div class="gt-steps-slot">${steps}</div>
    <div class="gt-form">${html}</div>
    <footer class="landing-foot">
      <div class="gt-load" aria-live="polite"><div class="gt-load-bar"><i></i></div><span class="gt-load-label"></span></div>
      <p class="fine">${esc(GAME.disclaimer)} <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a></p>
    </footer>
  </main>`;
  paintProgress();
  const first = r.querySelector<HTMLInputElement>("input:not([value]), input");
  if (first && !matchMedia("(pointer: coarse)").matches) first.focus({ preventScroll: true });
}

/** Leave the landing once the world is loaded; show a quiet waiting card until then. */
function finish(resolve: Resolve, s: Session) {
  const go = () => {
    clearInterval(timer);
    const r = root; root = null;
    if (r) { r.classList.add("is-leaving"); setTimeout(() => r.remove(), 380); }
    resolve(s);
  };
  if (pct() >= 100) return go();
  card(`<p class="gt-wait"><b>Welcome, ${esc(s.name)}.</b> Campus is still arriving — you'll walk in the moment it's ready.</p>`);
  const t = window.setInterval(() => { if (pct() >= 100) { clearInterval(t); go(); } }, 120);
}

/** Resolve once the player is ready to enter the world. */
export function runLanding(opts?: { progress?: Progress }): Promise<Session> {
  progress = opts?.progress ?? null;
  track("landing", { auth: authEnabled });
  return new Promise((resolve) => {
    if (!supabase) return guestFlow(resolve);
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        setGuest(false); // signed in wins over a remembered guest choice
        const p = await myProfile();
        if (p) return enter(resolve, data.session.access_token, p, data.session.user.email);
        return profileFlow(resolve, data.session.user.email ?? "");
      }
      // guest mode (guest.ts): remembered across reloads, or ?guest=1 in a shared link
      if (isGuest() || new URLSearchParams(location.search).get("guest") === "1") return enterGuest(resolve, isGuest());
      emailFlow(resolve);
    });
  });
}

/** Explore as a guest: solo, local progress only, no game server, no Story Mode (guest.ts). No personal info asked. */
function enterGuest(resolve: Resolve, resumed: boolean) {
  setGuest(true);
  tagSession({ guest: true });
  track("guest_mode", { resumed });
  finish(resolve, { guest: true, name: "Guest" });
}

export function guestFlow(resolve: Resolve) {
  card(`
    <div class="pill">Early preview · Cornell sign-in opens soon</div>
    <label>Your first name<input id="gname" maxlength="20" autocomplete="given-name" placeholder="First name" /></label>
    <button id="go" class="big">Explore campus</button>
    <p class="hint">You'll walk in as a guest. Nothing is saved yet.</p>`);
  const go = () => {
    const n = $<HTMLInputElement>("#gname").value.trim() || "Visitor";
    track("guest_enter");
    finish(resolve, { guestName: n, name: n });
  };
  $("#go").onclick = go;
  $<HTMLInputElement>("#gname").onkeydown = (e) => { if (e.key === "Enter") go(); };
}

export function emailFlow(resolve: Resolve, err = "") {
  card(`
    <label>Cornell email<input id="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="netid${DOMAIN}" /></label>
    <button id="send" class="big">Send my code</button>
    <p class="err" role="alert">${esc(err)}</p>
    <p class="hint">Cornell emails only. We'll send a 6-digit code (no links to click). Your NetID is never shown to anyone.</p>
    <div class="gt-or" role="separator"><span>Not at Cornell?</span></div>
    <button id="guest" class="big ghost">Explore as a guest</button>
    <p class="hint">${esc(GUEST_BLURB)}</p>`, 1);
  const send = async () => {
    const email = $<HTMLInputElement>("#email").value.trim().toLowerCase();
    if (!isCornellEmail(email)) { $(".err").textContent = `That needs to be an ${DOMAIN} address.`; return; }
    $<HTMLButtonElement>("#send").disabled = true; $("#send").textContent = "Sending…";
    const ref = new URLSearchParams(location.search).get("ref");
    if (ref) localStorage.setItem("gt_ref", ref);
    const { error } = await supabase!.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) return emailFlow(resolve, error.message);
    track("code_sent");
    codeFlow(resolve, email);
  };
  $("#send").onclick = send;
  $("#guest").onclick = () => enterGuest(resolve, false);
  $<HTMLInputElement>("#email").onkeydown = (e) => { if (e.key === "Enter") send(); };
}

export function codeFlow(resolve: Resolve, email: string, err = "") {
  card(`
    <p class="hint lead">Code sent to <b>${esc(email)}</b>. Check Junk/Quarantine if it's not there in a minute.</p>
    <label>6-digit code<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······" class="code" /></label>
    <button id="verify" class="big">Verify</button>
    <p class="err" role="alert">${esc(err)}</p>
    <button id="back" class="link">Use a different email</button>`, 2);
  const verify = async () => {
    const token = $<HTMLInputElement>("#code").value.replace(/\D/g, "");
    if (token.length !== 6) return;
    $<HTMLButtonElement>("#verify").disabled = true;
    const { data, error } = await supabase!.auth.verifyOtp({ email, token, type: "email" });
    if (error || !data.session) return codeFlow(resolve, email, error?.message ?? "That code didn't work.");
    track("verified");
    const p = await myProfile();
    if (p) return enter(resolve, data.session.access_token, p, data.session.user.email);
    profileFlow(resolve, email);
  };
  $("#verify").onclick = verify;
  $<HTMLInputElement>("#code").oninput = (e) => { if ((e.target as HTMLInputElement).value.replace(/\D/g, "").length === 6) verify(); };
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
    <button id="save" class="big">Enter campus</button>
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
    enter(resolve, data.session!.access_token, p!, data.session!.user.email);
  };
}

function enter(resolve: Resolve, token: string, profile: Profile, email?: string) {
  // Anonymous profile id only; no email or name leaves for analytics (owner's choice, 2026-11-30).
  void email;
  identify(profile.id, { class_year: profile.class_year, role: profile.role });
  supabase?.rpc("claim_daily");
  finish(resolve, { token, profile, name: profile.display_name });
}

/** Dev page only: let a mock supply the progress source before previewing a single step. */
export function _setProgress(p: Progress | null) { progress = p; }

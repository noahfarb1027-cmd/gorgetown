import { GAME, isCornellEmail, lastInitialFromNetId, displayName } from "../../shared/config";
import { supabase, authEnabled, myProfile, type Profile } from "./supabase";
import { track, identify } from "./analytics";

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const ui = () => document.getElementById("ui")!;

export interface Session {
  token?: string;
  guestName?: string;
  profile?: Profile;
  name: string;
}

function card(html: string) {
  ui().innerHTML = `
  <div class="landing">
    <div class="landing-card">
      <div class="masthead"><span class="kicker">The Campus Daily · Est. today</span><h1>${GAME.displayName}</h1><p class="dek">The whole campus, online. Walk it with everyone else who's on right now.</p></div>
      ${html}
      <p class="fine">${GAME.disclaimer} <a href="/privacy.html" target="_blank">Privacy</a></p>
    </div>
  </div>`;
}

const ROLE_OPTS = ["student", "grad", "faculty", "staff", "alum", "other"].map((r) => `<option value="${r}">${r[0].toUpperCase() + r.slice(1)}</option>`).join("");
const YEAR_OPTS = [2027, 2028, 2029, 2030, 2026].map((y) => `<option value="${y}">'${String(y).slice(2)}</option>`).join("") + `<option value="">—</option>`;

/** Resolve once the player is ready to enter the world. */
export function runLanding(): Promise<Session> {
  track("landing", { auth: authEnabled });
  return new Promise((resolve) => {
    if (!supabase) return guestFlow(resolve);
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        const p = await myProfile();
        if (p) return enter(resolve, data.session.access_token, p);
        return profileFlow(resolve, data.session.user.email ?? "");
      }
      emailFlow(resolve);
    });
  });
}

function guestFlow(resolve: (s: Session) => void) {
  card(`
    <div class="pill">Early preview · Cornell sign-in opens soon</div>
    <label>Your first name<input id="gname" maxlength="20" autocomplete="given-name" placeholder="Noah" /></label>
    <button id="go" class="big">Explore campus</button>`);
  const go = () => {
    const n = $<HTMLInputElement>("#gname").value.trim() || "Visitor";
    track("guest_enter");
    resolve({ guestName: n, name: n });
  };
  $("#go").onclick = go;
  $<HTMLInputElement>("#gname").onkeydown = (e) => { if (e.key === "Enter") go(); };
}

function emailFlow(resolve: (s: Session) => void, err = "") {
  card(`
    <label>Cornell email<input id="email" type="email" inputmode="email" autocomplete="email" placeholder="netid@cornell.edu" /></label>
    <button id="send" class="big">Send my code</button>
    <p class="err">${err}</p>
    <p class="hint">Cornell emails only. We'll send a 6-digit code (no links to click). Your NetID is never shown to anyone.</p>`);
  const send = async () => {
    const email = $<HTMLInputElement>("#email").value.trim().toLowerCase();
    if (!isCornellEmail(email)) { $(".err").textContent = "That needs to be an @cornell.edu address."; return; }
    $<HTMLButtonElement>("#send").disabled = true; $("#send").textContent = "Sending…";
    const ref = new URLSearchParams(location.search).get("ref");
    if (ref) localStorage.setItem("gt_ref", ref);
    const { error } = await supabase!.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) return emailFlow(resolve, error.message);
    track("code_sent");
    codeFlow(resolve, email);
  };
  $("#send").onclick = send;
  $<HTMLInputElement>("#email").onkeydown = (e) => { if (e.key === "Enter") send(); };
}

function codeFlow(resolve: (s: Session) => void, email: string, err = "") {
  card(`
    <p class="hint">Code sent to <b>${email}</b>. Check Junk/Quarantine if it's not there in a minute.</p>
    <label>6-digit code<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" class="code" /></label>
    <button id="verify" class="big">Verify</button>
    <p class="err">${err}</p>
    <button id="back" class="link">Use a different email</button>`);
  const verify = async () => {
    const token = $<HTMLInputElement>("#code").value.replace(/\D/g, "");
    if (token.length !== 6) return;
    $<HTMLButtonElement>("#verify").disabled = true;
    const { data, error } = await supabase!.auth.verifyOtp({ email, token, type: "email" });
    if (error || !data.session) return codeFlow(resolve, email, error?.message ?? "That code didn't work.");
    track("verified");
    const p = await myProfile();
    if (p) return enter(resolve, data.session.access_token, p);
    profileFlow(resolve, email);
  };
  $("#verify").onclick = verify;
  $<HTMLInputElement>("#code").oninput = (e) => { if ((e.target as HTMLInputElement).value.replace(/\D/g, "").length === 6) verify(); };
  $("#back").onclick = () => emailFlow(resolve);
}

function profileFlow(resolve: (s: Session) => void, email: string, err = "") {
  const netid = email.split("@")[0];
  card(`
    <div class="row2">
      <label>First name<input id="first" maxlength="20" autocomplete="given-name" /></label>
      <label class="narrow">Last initial<input id="li" maxlength="1" value="${lastInitialFromNetId(netid)}" /></label>
    </div>
    <div class="row2">
      <label>Class<select id="year">${YEAR_OPTS}</select></label>
      <label>I'm a<select id="role">${ROLE_OPTS}</select></label>
    </div>
    <p class="hint">Others will see you as <b id="preview">—</b></p>
    <button id="save" class="big">Enter campus</button>
    <p class="err">${err}</p>`);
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
    enter(resolve, data.session!.access_token, p!);
  };
}

function enter(resolve: (s: Session) => void, token: string, profile: Profile) {
  identify(profile.id, { class_year: profile.class_year, role: profile.role });
  supabase?.rpc("claim_daily");
  resolve({ token, profile, name: profile.display_name });
}

// ───────────────────────── HUD ─────────────────────────
const PHRASES = ["Hi!", "Go Big Red!", "Race you!", "Nice!", "GG", "Follow me", "Thanks!", "LOL"];
const EMOTES: [string, string][] = [["wave", "👋"], ["cheer", "🙌"], ["dance", "💃"]];

export class Hud {
  root: HTMLElement;
  constructor(private s: Session, private onEmote: (e: string) => void, private onSay: (t: string) => void) {
    ui().innerHTML = `
    <div class="hud">
      <div class="hud-tl"><div class="where"><span class="where-k">You're at</span><span id="where">Campus</span></div></div>
      <div class="hud-tr">
        <div class="chip" id="online">● 1 online</div>
        <div class="chip bux" id="bux">${s.profile ? s.profile.bux : 0} <small>${GAME.currencyShort}</small></div>
        <div class="chip" id="wx">—</div>
      </div>
      <div class="hud-b">
        ${EMOTES.map(([k, e]) => `<button class="emo" data-e="${k}">${e}</button>`).join("")}
        <button class="emo" id="chatbtn">💬</button>
        <div class="phrases" id="phrases" hidden>${PHRASES.map((p) => `<button data-p="${p}">${p}</button>`).join("")}</div>
      </div>
      <div class="toast" id="toast"></div>
      <div class="help" id="help">WASD / joystick to move · Shift to sprint · Space to jump · drag to look</div>
      <div class="foot">${GAME.disclaimer}${s.guestName ? " · Guest preview" : ""}</div>
    </div>`;
    this.root = ui();
    this.root.querySelectorAll<HTMLButtonElement>("[data-e]").forEach((b) => (b.onclick = () => this.onEmote(b.dataset.e!)));
    $("#chatbtn").onclick = () => { const p = $("#phrases"); p.hidden = !p.hidden; };
    this.root.querySelectorAll<HTMLButtonElement>("[data-p]").forEach((b) => (b.onclick = () => { this.onSay(b.dataset.p!); $("#phrases").hidden = true; }));
    setTimeout(() => $("#help")?.classList.add("fade"), 9000);
  }
  where(t: string) { const el = $("#where"); if (el.textContent !== t) el.textContent = t; }
  online(n: number) { $("#online").textContent = `● ${n} online`; }
  weather(t: string) { $("#wx").textContent = t; }
  bux(n: number) { $("#bux").innerHTML = `${n} <small>${GAME.currencyShort}</small>`; }
  toast(t: string, ms = 3500) {
    const el = $("#toast");
    el.textContent = t; el.classList.add("show");
    clearTimeout((el as any)._t);
    (el as any)._t = setTimeout(() => el.classList.remove("show"), ms);
  }
}

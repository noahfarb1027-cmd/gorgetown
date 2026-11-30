/**
 * Story Mode cards (docs/STORY.md §9): mode chooser, move-in cinematic captions, chapter title card, dialogue,
 * choices, dorm picker (type / pick / random), semester transcript. Plain DOM in #ui, keyboard + touch.
 */
import { keymap } from "../input/keymap";
import "./story.css";
import type { ChoiceDef, Chapter } from "./types";
import { TRACKS, YEAR_NAME } from "./types";
import type { CastMember } from "./cast";
import type { Transcript } from "./state";
import { HALL_KIND_LABEL, hallKind, type Hall } from "../dorm/halls";
/** "West Campus · the Gothics", "Cornell Heights · co-op", "Collegetown". */
export const hallLabel = (h: Hall) => { const k = hallKind(h), area = h.area ?? (h.campus === "Collegetown" ? "Collegetown" : `${h.campus} Campus`); return k === "collegetown" || k === "hall" ? area : `${area} · ${HALL_KIND_LABEL[k]}`; };

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const avatar = (c: CastMember, sm = false) => `<span class="sy-av${sm ? " sm" : ""}" style="--c:${c.color}" aria-hidden="true">${esc(c.initials)}</span>`;
const uiRoot = () => document.getElementById("ui") ?? document.body;

/** World actions an overlay swallows (their defaults Tab, E, M, P, Space were the old fixed list). */
const GUARDED = ["phone", "interact", "map", "photo", "jump", "search", "help"] as const;

/** How many story overlays are up (the engine pauses world checks while > 0). */
export let overlays = 0;

/** Mount an overlay that swallows game keys; `onKey` gets them instead. */
function mount(el: HTMLElement, onKey?: (e: KeyboardEvent) => void) {
  overlays++;
  uiRoot().appendChild(el);
  for (const ev of ["pointerdown", "wheel", "touchstart"]) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  const key = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" && e.code !== "Enter" && e.code !== "Escape" && e.code !== "ArrowDown" && e.code !== "ArrowUp") return;
    // the overlay's own keys plus whatever the phone / interact / map / photo / jump actions are bound to (keymap.ts)
    if (["Enter", "Escape"].includes(e.code) || /^Digit/.test(e.code) || keymap.isBound(e.code, GUARDED)) { e.stopPropagation(); if (tag !== "INPUT" || e.code === "Enter") e.preventDefault(); }
    onKey?.(e);
  };
  addEventListener("keydown", key, true);
  let closed = false;
  return () => { if (closed) return; closed = true; overlays--; removeEventListener("keydown", key, true); el.remove(); };
}

/** Mount a full overlay that swallows game keys (finale). Returns its close(). */
export const overlayGuard = (el: HTMLElement, onKey?: (e: KeyboardEvent) => void) => mount(el, onKey);

// ── mode chooser ──
/** Story length shown on the chooser and the intro card (docs/STORY.md: eight semesters + Commencement). */
export const STORY_HOURS = "3–6 hours";
const chips = (xs: string[]) => `<span class="sy-chips">${xs.map((x) => `<i>${esc(x)}</i>`).join("")}</span>`;
export function modeChooser(): Promise<"story" | "free"> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    el.innerHTML = `<div class="sy-card sy-mode" role="dialog" aria-label="Choose how to play"><div class="sy-k">ORIENTATION · STEP 2</div><h2 class="sy-h">How do you want to play?</h2>
      <div class="sy-opts">
        <button class="sy-opt" data-m="story"><kbd>1</kbd><b>Story Mode — four years, one diploma</b><span>A guided campaign from <em>Move-in Day to Graduation</em>, about ${STORY_HOURS}. Quests on the real campus, a roommate and friends, and choices that change your path. Saves your progress; free roam is still there when you want it.</span>${chips(["Guided quests", "Characters", "Choices that matter", "Saves progress"])}</button>
        <button class="sy-opt" data-m="free"><kbd>2</kbd><b>Free roam</b><span>The open campus with no objectives: every minigame and live event, earn and spend Bux, decorate your dorm, play with friends online.</span>${chips(["Open campus", "Minigames", "Bux", "Multiplayer", "No objectives"])}</button>
      </div><p class="sy-note">Switch any time: the Phone button (or Tab) → Settings → Game mode. Story progress waits for you on this device.</p></div>`;
    const done = (m: "story" | "free") => { close(); res(m); };
    const close = mount(el, (e) => { if (e.code === "Digit1") done("story"); if (e.code === "Digit2" || e.code === "Escape") done("free"); });
    el.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => (b.onclick = () => done(b.dataset.m as "story" | "free")));
    el.querySelector<HTMLButtonElement>("[data-m=story]")?.focus();
  });
}

/**
 * Story intro card (before chapter 1): the premise — you're a first-year, here's Riley, your choices shape the four
 * years — and how to take a break, leave Story Mode or switch modes. Resolves "story" (start move-in day) or "free".
 */
export function storyIntro(o: { riley: CastMember; mate: { name: string; blurb: string } }): Promise<"story" | "free"> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    el.innerHTML = `<div class="sy-card sy-intro" role="dialog" aria-label="Story Mode: before you move in"><div class="sy-k">STORY MODE · BEFORE YOU MOVE IN</div><h2 class="sy-h">Four Years on the Hill</h2>
      <p class="sy-p">You're a first-year at Cornell. It's August, move-in day on North Campus, and the next four years — eight semesters and Commencement — are yours to play. About ${STORY_HOURS}.</p>
      <div class="sy-intro-who">${avatar(o.riley)}<div><b>Riley — your roommate</b><span>${esc(o.mate.name)}: ${esc(o.mate.blurb)} You'll meet at the floor meeting. How you treat Riley changes the story, all the way to graduation.</span></div></div>
      <div class="sy-intro-rows">
        <div><b>Your choices shape your path</b><span>Your college, your club, your roommate, your summers. When a card says <em class="sy-remember-i">◆ This will be remembered</em>, the pick changes which quests, people and places you get later.</span></div>
        <div><b>How it plays</b><span>The tracker (top left) shows what to do next and where; <em>Travel</em> takes you there. Texts from your friends arrive on your Phone.</span></div>
        <div><b>Take a break, or leave</b><span>Nothing in Story Mode is on a timer, and it saves as you go. Open the Phone (the phone button, or Tab) any time: <em>Settings → Game mode → Free roam</em> switches to free roam, and <em>Phone → Story → Resume</em> brings you back where you left off.</span></div>
      </div>
      <div class="sy-row"><button class="sy-btn go" data-a="go">Start move-in day</button><button class="sy-btn" data-a="free">Not now — free roam</button></div></div>`;
    const done = (m: "story" | "free") => { close(); res(m); };
    const close = mount(el, (e) => { if (e.code === "Enter") done("story"); if (e.code === "Escape") done("free"); });
    el.querySelector<HTMLButtonElement>("[data-a=go]")!.onclick = () => done("story");
    el.querySelector<HTMLButtonElement>("[data-a=free]")!.onclick = () => done("free");
    el.querySelector<HTMLButtonElement>("[data-a=go]")?.focus();
  });
}

/** "This will be remembered" line on a branch-point choice (docs/STORY.md §5b). */
const remembered = (c: ChoiceDef) => (c.remember ? `<p class="sy-remember" role="note"><b>◆ This will be remembered.</b> ${esc(c.remember)}</p>` : "");

// ── cinematic captions over the live world (letterbox) ──
export function cinematic(kicker: string, lines: string[], perLine = 2600): Promise<void> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-cine";
    el.innerHTML = `<button class="sy-cine-skip">Skip ›</button><div class="sy-cine-t"><div class="sy-k">${esc(kicker)}</div><p></p></div>`;
    let p = el.querySelector("p")!;
    let i = 0, timer = 0, over = false;
    const finish = () => { if (over) return; over = true; clearTimeout(timer); el.style.transition = "opacity .5s"; el.style.opacity = "0"; setTimeout(() => { close(); res(); }, 450); };
    const next = () => {
      if (i >= lines.length) return finish();
      const line = lines[i++];
      // a fresh <p> restarts the CSS fade-in (no timer-driven typewriter: it starves on slow devices)
      const np = document.createElement("p"); np.textContent = line; p.replaceWith(np); p = np;
      timer = window.setTimeout(next, Math.max(perLine, line.length * 45));
    };
    const close = mount(el, (e) => { if (e.code === "Escape") finish(); else if (e.code === "Enter" || e.code === "Space") { clearTimeout(timer); next(); } });
    el.querySelector<HTMLButtonElement>(".sy-cine-skip")!.onclick = finish;
    el.addEventListener("click", (e) => { if (!(e.target as HTMLElement).closest(".sy-cine-skip")) { clearTimeout(timer); next(); } });
    next();
  });
}

// ── chapter title card ──
export function titleCard(c: Chapter, index: number): Promise<void> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-title"; el.setAttribute("role", "dialog");
    const kick = c.term === "Commencement" ? "THE LAST CHAPTER" : `${YEAR_NAME[c.year]} ${c.term} · Chapter ${index + 1}`;
    el.innerHTML = `<div><div class="sy-k">${esc(kick.toUpperCase())}</div><h1>${esc(c.title)}</h1><hr><p>${esc(c.dek)}</p><p class="sy-note" style="color:rgba(255,255,255,.6)">Click or press Enter</p></div>`;
    let t = 0;
    const done = () => { clearTimeout(t); el.style.transition = "opacity .4s"; el.style.opacity = "0"; setTimeout(() => { close(); res(); }, 380); };
    const close = mount(el, (e) => { if (e.code === "Enter" || e.code === "Space" || e.code === "Escape") done(); });
    el.onclick = done; t = window.setTimeout(done, 9000);
  });
}

// ── dialogue ──
export function dialogue(who: CastMember, lines: string[], choice?: ChoiceDef): Promise<string | null> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-dlg"; el.setAttribute("role", "dialog");
    let i = 0;
    const draw = () => {
      const last = i >= lines.length - 1;
      el.innerHTML = `<div class="sy-dlg-h">${avatar(who)}<div><b>${esc(who.name)}</b><span>${esc(who.role)}</span></div></div><p>${esc(lines[i] ?? "")}</p>
        ${last && choice ? `<div class="sy-k" style="margin-top:10px">${esc(choice.title)}</div>${remembered(choice)}<div class="sy-opts">${choice.options.map((o, k) => `<button class="sy-opt" data-o="${esc(o.id)}">${kbd(k) ? `<kbd>${kbd(k)}</kbd>` : ""}<b>${esc(o.label)}</b>${o.blurb ? `<span>${esc(o.blurb)}</span>` : ""}</button>`).join("")}</div>`
          : `<div class="sy-more"><span>${i + 1} / ${lines.length}</span><button class="sy-btn go" style="min-height:36px;border-radius:3px;border:0;padding:0 14px;background:var(--ink);color:#fff;cursor:pointer">${last ? "Done" : "Next"} ›</button></div>`}`;
      el.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => (b.onclick = () => end(b.dataset.o!)));
      el.querySelector<HTMLButtonElement>(".sy-more button")?.addEventListener("click", adv);
    };
    const adv = () => { if (i < lines.length - 1) { i++; draw(); } else if (!choice) end(null); };
    const end = (o: string | null) => { close(); res(o); };
    const close = mount(el, (e) => {
      const last = i >= lines.length - 1;
      if (last && choice && /^Digit[0-9]$/.test(e.code)) { const o = choice.options[digitPick(e.code, choice.options.length)]; if (o) end(o.id); }
      else if (e.code === "Enter" || e.code === "Space" || e.code === "KeyE") adv();
      else if (e.code === "Escape" && !choice) end(null);
    });
    draw();
  });
}

// ── standalone choice ──
const digitPick = (code: string, n: number) => (/^Digit[0-9]$/.test(code) ? (code === "Digit0" ? 10 : +code.slice(5)) - 1 : -1) as number;
const kbd = (k: number) => (k < 9 ? String(k + 1) : k === 9 ? "0" : "");
export function choiceCard(c: ChoiceDef, kicker = "DECISION"): Promise<string | null> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    const many = c.options.length > 6;
    el.innerHTML = `<div class="sy-card" role="dialog"><div class="sy-k">${esc(kicker)}</div><h2 class="sy-h">${esc(c.title)}</h2><p class="sy-p">${esc(c.prompt)}</p>${remembered(c)}
      ${many ? `<input class="sy-input" data-filter placeholder="Type to search, e.g. ${c.id === "college" ? "ilr, humec, a&s, dyson, nolan…" : c.id === "club" ? "band, sun, rotc, solar car…" : "a few letters…"}" autocomplete="off" spellcheck="false" aria-label="Search the options"><p class="sy-note" data-hint>&nbsp;</p>` : ""}
      <div class="sy-opts${many ? " sy-scroll" : ""}">${c.options.map((o, k) => `<button class="sy-opt" data-o="${esc(o.id)}">${kbd(k) ? `<kbd>${kbd(k)}</kbd>` : ""}<b>${esc(o.label)}</b>${o.blurb ? `<span>${esc(o.blurb)}</span>` : ""}</button>`).join("")}</div>
      <p class="sy-note">Esc to decide later (Story tracker → Decide).</p></div>`;
    const end = (o: string | null) => { close(); res(o); };
    const inp = el.querySelector<HTMLInputElement>("[data-filter]"), hint = el.querySelector<HTMLElement>("[data-hint]");
    const look = () => {
      if (!inp || !hint) return null;
      const t = inp.value, id = matchOption(t, c), nt = norm(t);
      el.querySelectorAll<HTMLElement>("[data-o]").forEach((b) => (b.style.display = !nt || norm(b.textContent ?? "").includes(nt) || b.dataset.o === id ? "" : "none"));
      const o = c.options.find((x) => x.id === id);
      hint.textContent = !t ? "\u00a0" : o ? `Press Enter for ${o.label}.` : "Nothing matches — try another name, or pick from the list.";
      return id;
    };
    const close = mount(el, (e) => {
      const inInput = (e.target as HTMLElement)?.tagName === "INPUT";
      if (inInput && e.code === "Enter") { const id = look(); if (id) end(id); return; }
      if (!inInput) { const i = digitPick(e.code, c.options.length); const o = i >= 0 ? c.options[i] : undefined; if (o) end(o.id); }
      if (e.code === "Escape") end(null);
    });
    inp?.addEventListener("input", look);
    el.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => (b.onclick = () => end(b.dataset.o!)));
    if (inp) setTimeout(() => inp.focus(), 50);
  });
}

// ── dorm picker: type, pick, or random ──
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
/** Typed short names / nicknames → facility code (keys are norm()ed: lower case, punctuation → spaces). */
const ALIAS: Record<string, string> = {
  // North first-year halls
  mlc: "3003", risley: "3003", "prudence risley": "3003", dickson: "3018", cd: "3018", mcllu: "3018", donlon: "3026", "mary donlon": "3026", hr5: "3205", "high rise": "3205", lr6: "3206", lr7: "3207",
  ckb: "3202", court: "3202", kay: "3202K", bauer: "3202A", balch: "3009", hu: "3223", "hu shih": "3223", shih: "3223", rbg: "3224", ginsburg: "3224", "ruth bader ginsburg": "3224",
  mcclintock: "3225", "barbara mcclintock": "3225", jameson: "3201", "george jameson": "3201", mews: "3203", loving: "3203", "loving house": "3203",
  // North sophomore halls + program houses
  morrison: "3221", tmh: "3221", "toni morrison": "3221", ganedago: "3222", "ganedago hall": "3222", holland: "3208", hilc: "3208", lr8: "3208", jam: "3209", "just about music": "3209", lr9: "3209",
  ujamaa: "3210", lr10: "3210", akwekon: "3091", "akwe kon": "3091", llc: "3007", "latino living center": "3007", comstock: "3007", "anna comstock": "3007", ecology: "3127", "eco house": "3127", "ecology house": "3127", hurlburt: "3127",
  townhouse: "3030A", townhouses: "3030A", th: "3030A", "townhouse a": "3030A", "townhouse b": "3030B", "townhouse c": "3030C", "townhouse d": "3030D", "townhouse e": "3030E", "townhouse f": "3030F", "townhouse g": "3030G", "townhouse h": "3030H",
  // West
  becker: "3032", bethe: "3033", keeton: "3034", rose: "3035", "flora rose": "3035", cook: "3031", "alice cook": "3031", baker: "3004T", "baker tower": "3004T", "north baker": "3004N", "south baker": "3004S",
  boldt: "3006H", "boldt tower": "3006T", founders: "3005", mcfaddin: "3012", mennen: "3014", lyon: "3011", gothics: "3005", "104 west": "4759", cjl: "4759", "center for jewish living": "4759",
  // co-ops
  coop: "2564", "co op": "2564", wari: "2564", triphammer: "3122", "150 triphammer": "3122", whitby: "4764", "prospect of whitby": "4764", pow: "4764", "228 wait": "4764", "302 wait": "2525", "wait avenue": "2525", "wait ave": "2525",
  "308 wait": "2501", "wait terrace": "2501", redbud: "3121", "von cramm": "3121", vc: "3121", "660 stewart": "4761", "660": "4761", watermargin: "4758", wm: "4758",
  // Collegetown
  cascadilla: "3001", casc: "3001", sheldon: "3090", "sheldon court": "3090", ctown: "3928", collegetown: "3928", apartment: "3928", "409 college": "3928", "college ave": "3928",
  // chapter houses (generic)
  greek: "4724", frat: "4724", fraternity: "4724", sorority: "4724", "chapter house": "4724", "south ave": "4724", "university ave": "4737",
};
/** Typed short names for choice options (colleges, clubs) → option id. Only used when that id is on the card. */
export const OPT_ALIAS: Record<string, string> = {
  // colleges
  cals: "cals", ag: "cals", "ag school": "cals", agriculture: "cals", "life sciences": "cals",
  aap: "aap", architecture: "aap", arch: "aap", art: "aap", planning: "aap", "architecture art and planning": "aap",
  "a s": "arts", as: "arts", "a and s": "arts", cas: "arts", arts: "arts", "arts and sciences": "arts", "arts sciences": "arts",
  bowers: "bowers", cis: "bowers", "cornell bowers": "bowers", cs: "bowers", "computer science": "bowers", "info sci": "bowers", infosci: "bowers", "information science": "bowers", stats: "bowers",
  eng: "eng", engineering: "eng", engr: "eng", duffield: "eng", "cornell engineering": "eng",
  humec: "humec", "hum ec": "humec", he: "humec", "human ecology": "humec", che: "humec",
  ilr: "ilr", "industrial and labor relations": "ilr", labor: "ilr",
  brooks: "brooks", "brooks school": "brooks", pubpol: "brooks", "public policy": "brooks", policy: "brooks", "jeb e brooks": "brooks",
  dyson: "dyson", aem: "dyson", "applied economics": "dyson", business: "dyson", "sc johnson": "dyson", scj: "dyson",
  hotel: "hotel", nolan: "hotel", sha: "hotel", hotelie: "hotel", "hotel school": "hotel", "hotel administration": "hotel", hospitality: "hotel",
  // clubs
  band: "band", brmb: "band", "marching band": "band", "big red marching band": "band", pep: "pep", "pep band": "pep",
  acappella: "acappella", "a cappella": "acappella", "a capella": "acappella", acapella: "acappella", singing: "acappella", choir: "acappella",
  chimes: "chimes", dance: "dance", "dance troupe": "dance", sun: "sun", "daily sun": "sun", "cornell daily sun": "sun", newspaper: "sun", journalism: "sun",
  slope: "slope", "slope media": "slope", video: "slope", radio: "slope", debate: "debate", clubsport: "clubsport", "club sports": "clubsport", "club sport": "clubsport", rugby: "clubsport", ultimate: "clubsport",
  hockey: "hockey", lynah: "hockey", "lynah faithful": "hockey", "student section": "hockey", rotc: "rotc", army: "rotc", navy: "rotc", "air force": "rotc",
  projteam: "projteam", "project team": "projteam", "solar car": "projteam", dragon: "dragon", "dragon day": "dragon", outing: "outing", "outing club": "outing",
  coe: "coe", "outdoor ed": "coe", "outdoor education": "coe", "outdoor odyssey": "coe", climbing: "coe", astro: "astro", astronomy: "astro", culinary: "culinary", cooking: "culinary",
  service: "service", volunteer: "service", volunteering: "service", psc: "service", "public service center": "service", research: "research", lab: "research",
};
export function matchOption(text: string, c: ChoiceDef): string | null {
  const t = norm(text); if (!t) return null;
  const al = OPT_ALIAS[t] ?? OPT_ALIAS[t.replace(/ /g, "")]; if (al && c.options.some((o) => o.id === al)) return al;
  if (c.options.some((o) => o.id === t)) return t;
  let best: string | null = null, bs = 0;
  for (const o of c.options) {
    const n = norm(`${o.label} ${o.blurb ?? ""}`); const l = norm(o.label); let sc = 0;
    if (l === t) sc = 100; else if (l.startsWith(t)) sc = 80; else if (l.includes(t)) sc = 60; else if (n.includes(t)) sc = 40;
    if (sc > bs) { bs = sc; best = o.id; }
  }
  return bs >= 40 ? best : null;
}
export function matchHall(text: string, halls: Hall[]): Hall | null {
  const t = norm(text); if (!t) return null;
  const al = ALIAS[t]; if (al) { const h = halls.find((x) => x.fac === al); if (h) return h; }
  let best: Hall | null = null, bs = 0;
  for (const h of halls) {
    const n = norm(h.name); let s = 0;
    if (n === t) s = 100; else if (n.startsWith(t)) s = 80; else if (n.includes(t)) s = 60;
    else { const tw = t.split(" "); const hit = tw.filter((w) => w.length > 1 && n.includes(w)).length; s = hit ? 20 + (hit / tw.length) * 30 : 0; }
    if (s > bs) { bs = s; best = h; }
  }
  return bs >= 30 ? best : null;
}
export function dormPicker(opts: { halls: Hall[]; all: Hall[]; kicker: string; title: string; lead: string; wrongCampus?: (h: Hall) => string | null; current?: Hall | null }): Promise<Hall | null> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    el.innerHTML = `<div class="sy-card" role="dialog" aria-label="${esc(opts.title)}"><div class="sy-k">${esc(opts.kicker)}</div><h2 class="sy-h">${esc(opts.title)}</h2><p class="sy-p">${esc(opts.lead)}</p>
      <input class="sy-input" placeholder="Type a hall or nickname, e.g. Balch, CKB, RBG, LR7, Watermargin…" autocomplete="off" spellcheck="false" aria-label="Residence hall">
      <p class="sy-note" data-hint>&nbsp;</p>
      <div class="sy-list">${opts.halls.map((h) => `<button class="sy-opt" data-f="${h.fac}"><b>${esc(h.name)}${opts.current?.fac === h.fac ? " · current" : ""}</b><span>${esc(hallLabel(h))}</span></button>`).join("")}</div>
      <div class="sy-row"><button class="sy-btn go" data-a="rand">Surprise me (random hall)</button>${opts.current ? `<button class="sy-btn" data-a="keep">Keep ${esc(opts.current.name)}</button>` : ""}</div></div>`;
    const inp = el.querySelector<HTMLInputElement>("input")!, hint = el.querySelector<HTMLElement>("[data-hint]")!;
    const end = (h: Hall | null) => { close(); res(h); };
    const pick = (h: Hall) => end(h);
    // Enter in the input arrives here (the overlay's capture-phase key guard runs before the input's own listeners)
    const close = mount(el, (e) => { if (e.code === "Escape" && opts.current) end(opts.current); if (e.code === "Enter" && (e.target as HTMLElement)?.tagName === "INPUT") { const h = look(); if (h) pick(h); } });
    const look = () => {
      const t = inp.value; const h = matchHall(t, opts.halls), any = matchHall(t, opts.all);
      el.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => (b.style.display = !t || norm(b.textContent ?? "").includes(norm(t)) || b.dataset.f === h?.fac ? "" : "none"));
      if (!t) hint.innerHTML = "&nbsp;";
      else if (h) hint.textContent = `Press Enter to move into ${h.name}.`;
      else if (any && opts.wrongCampus) hint.textContent = opts.wrongCampus(any) ?? "";
      else hint.textContent = "No hall by that name — try another, or pick from the list.";
      return h;
    };
    inp.addEventListener("input", look);
    el.querySelectorAll<HTMLButtonElement>("[data-f]").forEach((b) => (b.onclick = () => pick(opts.halls.find((h) => h.fac === b.dataset.f)!)));
    el.querySelector<HTMLButtonElement>("[data-a=rand]")!.onclick = () => pick(opts.halls[Math.floor(Math.random() * opts.halls.length)]);
    el.querySelector<HTMLButtonElement>("[data-a=keep]")?.addEventListener("click", () => end(opts.current ?? null));
    setTimeout(() => inp.focus(), 50);
  });
}

// ── semester transcript ──
export function transcriptHtml(t: Transcript, c: Chapter, cum: { gpa: number | null; credits: number }) {
  const maxPts = Math.max(100, ...TRACKS.map((k) => t.pts[k.id] ?? 0));
  return `<div class="sy-tr"><div class="sy-k">OFFICE OF THE REGISTRAR · GRADE REPORT</div><h2 class="sy-h">${esc(YEAR_NAME[c.year])} ${esc(c.term)}</h2>
    <table><tr><th>Course</th><th>Title</th><th>Cr</th><th>Grade</th></tr>${t.courses.map((r) => `<tr><td class="sy-code">${esc(r.code)}</td><td>${esc(r.title)}</td><td>${r.cr}</td><td><b>${esc(r.grade)}</b></td></tr>`).join("")}</table>
    <div class="sy-stats"><div><b>${t.gpa?.toFixed(2) ?? "—"}</b><span>Term GPA</span></div><div><b>${cum.gpa?.toFixed(2) ?? "—"}</b><span>Cumulative</span></div><div><b>${cum.credits}</b><span>Credits / 120</span></div></div>
    <div class="sy-k" style="margin-top:14px">BIG RED POINTS</div><div class="sy-bars">${TRACKS.map((k) => `<div><span>${k.label}</span><i style="--w:${Math.round(((t.pts[k.id] ?? 0) / maxPts) * 100)}%"></i><em>${t.pts[k.id] ?? 0}</em></div>`).join("")}</div>
    <p class="sy-note">S = satisfactory (not in GPA). A+ counts 4.3. Grades come from how many tries a graded activity took.</p></div>`;
}
export function transcriptCard(t: Transcript, c: Chapter, cum: { gpa: number | null; credits: number }, cta = "Continue"): Promise<void> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    el.innerHTML = `<div class="sy-card" role="dialog">${transcriptHtml(t, c, cum)}<div class="sy-row"><button class="sy-btn go">${esc(cta)}</button></div></div>`;
    const end = () => { close(); res(); };
    const close = mount(el, (e) => { if (e.code === "Enter" || e.code === "Escape") end(); });
    el.querySelector<HTMLButtonElement>(".sy-btn")!.onclick = end;
  });
}

/** Simple info card (time skip, notices). */
export function infoCard(kicker: string, title: string, body: string, cta = "Continue"): Promise<void> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    el.innerHTML = `<div class="sy-card" role="dialog"><div class="sy-k">${esc(kicker)}</div><h2 class="sy-h">${esc(title)}</h2><p class="sy-p">${body}</p><div class="sy-row"><button class="sy-btn go">${esc(cta)}</button></div></div>`;
    const end = () => { close(); res(); };
    const close = mount(el, (e) => { if (e.code === "Enter" || e.code === "Escape") end(); });
    el.querySelector<HTMLButtonElement>(".sy-btn")!.onclick = end;
  });
}

// ── an important text: the phone pops up over the game until you read it (and reply right there) ──
/**
 * Phone-style text pop-up (docs/STORY.md §9b): a text that starts a quest or asks you something. It holds the game
 * (the engine freezes the player while it's up) until you dismiss it or reply: Enter / E / Space or tap the main
 * button, 1–9 or tap a reply, Esc = later (when allowed). Keys are ignored for the first moment so a key you were
 * already holding doesn't dismiss it unseen. Resolves "ok", a reply id, or null (later).
 */
export function phonePop(o: { who: CastMember; text: string; kicker?: string; replies?: { id: string; label: string }[]; primary?: string; later?: string | false; clock?: string }): Promise<string | null> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim sy-popwrap";
    const reps = o.replies ?? [];
    el.innerHTML = `<div class="sy-pop" role="alertdialog" aria-label="Text from ${esc(o.who.name)}" aria-describedby="sy-pop-b">
      <div class="sy-pop-bar"><span>${esc(o.kicker ?? "NEW TEXT")}</span><span>${esc(o.clock ?? "now")}</span></div>
      <div class="sy-pop-h">${avatar(o.who)}<div><b>${esc(o.who.name)}</b><span>${esc(o.who.role)}</span></div></div>
      <div class="sy-pop-b" id="sy-pop-b">${esc(o.text)}</div>
      ${reps.length ? `<div class="sy-pop-k">REPLY</div><div class="sy-pop-r">${reps.map((r, i) => `<button type="button" class="sy-opt sy-pop-rep" data-o="${esc(r.id)}">${kbd(i) ? `<kbd>${kbd(i)}</kbd>` : ""}<b>${esc(r.label)}</b></button>`).join("")}</div>` : ""}
      <div class="sy-row">${o.primary !== undefined || !reps.length ? `<button type="button" class="sy-btn go" data-a="ok">${esc(o.primary ?? "Got it")}${o.primary === undefined ? " <kbd>Enter</kbd>" : ""}</button>` : ""}${o.later ? `<button type="button" class="sy-btn" data-a="later">${esc(o.later)}</button>` : ""}</div></div>`;
    const t0 = performance.now();
    const end = (v: string | null) => { close(); res(v); };
    const close = mount(el, (e) => {
      if (performance.now() - t0 < 450) return;
      const i = digitPick(e.code, reps.length);
      if (i >= 0 && reps[i]) return end(reps[i].id);
      if (e.code === "Enter" || e.code === "Space" || e.code === "KeyE") return end(o.primary !== undefined || !reps.length ? "ok" : reps[0].id);
      if (e.code === "Escape" && o.later) end(null);
    });
    el.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => (b.onclick = () => end(b.dataset.o!)));
    el.querySelector<HTMLButtonElement>("[data-a=ok]")?.addEventListener("click", () => end("ok"));
    el.querySelector<HTMLButtonElement>("[data-a=later]")?.addEventListener("click", () => end(null));
    // a click on the dimmed game behind does nothing: the text needs an answer
    setTimeout(() => el.querySelector<HTMLButtonElement>(".sy-pop .sy-btn.go, .sy-pop .sy-opt")?.focus({ preventScroll: true }), 50);
  });
}

/** Two-button confirm card (Skip tutorial?). */
export function confirmCard(kicker: string, title: string, body: string, yes: string, no: string): Promise<boolean> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    el.innerHTML = `<div class="sy-card" role="dialog" aria-label="${esc(title)}"><div class="sy-k">${esc(kicker)}</div><h2 class="sy-h">${esc(title)}</h2><p class="sy-p">${body}</p><div class="sy-row"><button class="sy-btn go" data-a="yes">${esc(yes)}</button><button class="sy-btn" data-a="no">${esc(no)}</button></div></div>`;
    const end = (v: boolean) => { close(); res(v); };
    const close = mount(el, (e) => { if (e.code === "Enter") end(true); if (e.code === "Escape") end(false); });
    el.querySelector<HTMLButtonElement>("[data-a=yes]")!.onclick = () => end(true);
    el.querySelector<HTMLButtonElement>("[data-a=no]")!.onclick = () => end(false);
  });
}

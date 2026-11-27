/**
 * Story Mode cards (docs/STORY.md §9): mode chooser, move-in cinematic captions, chapter title card, dialogue,
 * choices, dorm picker (type / pick / random), semester transcript. Plain DOM in #ui, keyboard + touch.
 */
import "./story.css";
import type { ChoiceDef, Chapter } from "./types";
import { TRACKS, YEAR_NAME } from "./types";
import type { CastMember } from "./cast";
import type { Transcript } from "./state";
import type { Hall } from "../dorm/halls";

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const avatar = (c: CastMember, sm = false) => `<span class="sy-av${sm ? " sm" : ""}" style="--c:${c.color}" aria-hidden="true">${esc(c.initials)}</span>`;
const uiRoot = () => document.getElementById("ui") ?? document.body;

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
    if (["Tab", "KeyE", "Enter", "Space", "Escape", "KeyM", "KeyP"].includes(e.code) || /^Digit/.test(e.code)) { e.stopPropagation(); if (tag !== "INPUT" || e.code === "Enter") e.preventDefault(); }
    onKey?.(e);
  };
  addEventListener("keydown", key, true);
  let closed = false;
  return () => { if (closed) return; closed = true; overlays--; removeEventListener("keydown", key, true); el.remove(); };
}

/** Mount a full overlay that swallows game keys (finale). Returns its close(). */
export const overlayGuard = (el: HTMLElement, onKey?: (e: KeyboardEvent) => void) => mount(el, onKey);

// ── mode chooser ──
export function modeChooser(): Promise<"story" | "free"> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    el.innerHTML = `<div class="sy-card" role="dialog" aria-label="Choose how to play"><div class="sy-k">ORIENTATION · STEP 2</div><h2 class="sy-h">How do you want to play?</h2>
      <div class="sy-opts">
        <button class="sy-opt" data-m="story"><kbd>1</kbd><b>Story Mode — four years, one diploma</b><span>Move in on North Campus, pick your dorm, take prelims in Barton, survive Dragon Day and graduate at Schoellkopf. 3–6 hours.</span></button>
        <button class="sy-opt" data-m="free"><kbd>2</kbd><b>Free roam</b><span>The whole campus, every activity and event, no story. You can start Story any time from Phone → Story.</span></button>
      </div><p class="sy-note">You can switch in Phone → Settings.</p></div>`;
    const done = (m: "story" | "free") => { close(); res(m); };
    const close = mount(el, (e) => { if (e.code === "Digit1") done("story"); if (e.code === "Digit2" || e.code === "Escape") done("free"); });
    el.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => (b.onclick = () => done(b.dataset.m as "story" | "free")));
    el.querySelector<HTMLButtonElement>("[data-m=story]")?.focus();
  });
}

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
        ${last && choice ? `<div class="sy-k" style="margin-top:10px">${esc(choice.title)}</div><div class="sy-opts">${choice.options.map((o, k) => `<button class="sy-opt" data-o="${esc(o.id)}"><kbd>${k + 1}</kbd><b>${esc(o.label)}</b>${o.blurb ? `<span>${esc(o.blurb)}</span>` : ""}</button>`).join("")}</div>`
          : `<div class="sy-more"><span>${i + 1} / ${lines.length}</span><button class="sy-btn go" style="min-height:36px;border-radius:3px;border:0;padding:0 14px;background:var(--ink);color:#fff;cursor:pointer">${last ? "Done" : "Next"} ›</button></div>`}`;
      el.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => (b.onclick = () => end(b.dataset.o!)));
      el.querySelector<HTMLButtonElement>(".sy-more button")?.addEventListener("click", adv);
    };
    const adv = () => { if (i < lines.length - 1) { i++; draw(); } else if (!choice) end(null); };
    const end = (o: string | null) => { close(); res(o); };
    const close = mount(el, (e) => {
      const last = i >= lines.length - 1;
      if (last && choice && /^Digit[1-9]$/.test(e.code)) { const o = choice.options[+e.code.slice(5) - 1]; if (o) end(o.id); }
      else if (e.code === "Enter" || e.code === "Space" || e.code === "KeyE") adv();
      else if (e.code === "Escape" && !choice) end(null);
    });
    draw();
  });
}

// ── standalone choice ──
export function choiceCard(c: ChoiceDef, kicker = "DECISION"): Promise<string | null> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    el.innerHTML = `<div class="sy-card" role="dialog"><div class="sy-k">${esc(kicker)}</div><h2 class="sy-h">${esc(c.title)}</h2><p class="sy-p">${esc(c.prompt)}</p>
      <div class="sy-opts">${c.options.map((o, k) => `<button class="sy-opt" data-o="${esc(o.id)}"><kbd>${k + 1}</kbd><b>${esc(o.label)}</b>${o.blurb ? `<span>${esc(o.blurb)}</span>` : ""}</button>`).join("")}</div>
      <p class="sy-note">Esc to decide later (Story tracker → Decide).</p></div>`;
    const end = (o: string | null) => { close(); res(o); };
    const close = mount(el, (e) => { if (/^Digit[1-9]$/.test(e.code)) { const o = c.options[+e.code.slice(5) - 1]; if (o) end(o.id); } if (e.code === "Escape") end(null); });
    el.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => (b.onclick = () => end(b.dataset.o!)));
  });
}

// ── dorm picker: type, pick, or random ──
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const ALIAS: Record<string, string> = { mlc: "3003", risley: "3003", dickson: "3018", cd: "3018", donlon: "3026", hr5: "3205", lr6: "3206", lr7: "3207", ckb: "3202", court: "3202", kay: "3202K", bauer: "3202A", morrison: "3221", tmh: "3221", ganedago: "3222", rbg: "3224", ginsburg: "3224", "ruth bader ginsburg": "3224", mcclintock: "3225", "barbara mcclintock": "3225", hu: "3223", "hu shih": "3223", shih: "3223", jameson: "3201", mews: "3203", holland: "3208", hilc: "3208", lr8: "3208", jam: "3209", lr9: "3209", ujamaa: "3210", lr10: "3210", akwekon: "3091", "akwe:kon": "3091", llc: "3007", comstock: "3007", balch: "3009", becker: "3032", bethe: "3033", keeton: "3034", rose: "3035", cook: "3031", "alice cook": "3031", cascadilla: "3001", sheldon: "3090", baker: "3004T" };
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
      <input class="sy-input" placeholder="Type your residence hall, e.g. Balch, Dickson, Low Rise 7…" autocomplete="off" spellcheck="false" aria-label="Residence hall">
      <p class="sy-note" data-hint>&nbsp;</p>
      <div class="sy-list">${opts.halls.map((h) => `<button class="sy-opt" data-f="${h.fac}"><b>${esc(h.name)}${opts.current?.fac === h.fac ? " · current" : ""}</b><span>${esc(h.campus)} Campus</span></button>`).join("")}</div>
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

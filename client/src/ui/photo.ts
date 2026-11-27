import { GAME } from "../../../shared/config";
import { track } from "../analytics";
import { ICON, $, $$, el, esc, slug } from "./dom";

type Mode = "full" | "story";
const SERIF = `"Instrument Serif", "Playfair Display", Georgia, serif`, SANS = `"DM Sans", Inter, system-ui, sans-serif`;

/** Draw the frame (optionally cropped 9:16) with a paper caption strip. No logos, just words. */
async function compose(src: ImageBitmap | HTMLImageElement, mode: Mode, caption: string | null): Promise<Blob | null> {
  const sw = src.width, sh = src.height;
  const W = mode === "story" ? 1080 : Math.min(sw, 2400), full = mode === "story" ? 1920 : Math.round((W * sh) / sw);
  const strip = caption ? Math.round(mode === "story" ? 148 : Math.max(64, W * 0.058)) : 0;
  const ih = mode === "story" ? full - strip : full, H = mode === "story" ? full : full + strip;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const k = Math.max(W / sw, ih / sh), dw = sw * k, dh = sh * k;
  g.save(); g.beginPath(); g.rect(0, 0, W, ih); g.clip();
  g.drawImage(src, (W - dw) / 2, (ih - dh) / 2, dw, dh);
  g.restore();
  if (caption) {
    await Promise.all([document.fonts?.load(`${strip * 0.4}px ${SERIF}`), document.fonts?.load(`500 12px ${SANS}`)]).catch(() => {});
    g.fillStyle = "#f3efe7"; g.fillRect(0, ih, W, strip);
    const pad = strip * 0.42, mid = ih + strip / 2;
    g.fillStyle = "#1d1e1a"; g.textBaseline = "middle";
    const small = Math.round(strip * 0.15);
    g.font = `500 ${small}px ${SANS}`;
    try { (g as unknown as { letterSpacing: string }).letterSpacing = `${small * 0.18}px`; } catch { /* older canvas */ }
    const tag = GAME.displayName.toUpperCase(), tw = g.measureText(tag).width;
    g.textAlign = "right"; g.fillStyle = "#6c675c"; g.fillText(tag, W - pad, mid + 1);
    try { (g as unknown as { letterSpacing: string }).letterSpacing = "0px"; } catch { /* */ }
    g.textAlign = "left"; g.fillStyle = "#1d1e1a";
    let size = Math.round(strip * 0.42);
    const room = W - pad * 3 - tw;
    do { g.font = `${size}px ${SERIF}`; } while (g.measureText(caption).width > room && --size > 12);
    g.fillText(caption, pad, mid);
  }
  return new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
}

/** Preview sheet for a captured frame: format, caption, Save, Share. Resolves when dismissed. */
export function photoSheet(parent: HTMLElement, frame: Blob, title: string): Promise<void> {
  return new Promise((done) => {
    const name = title || GAME.displayName;
    const box = el("div", "gt-photo", `
      <div class="gt-photo-card" role="dialog" aria-modal="true" aria-label="Photograph">
        <header class="gt-sheet-head"><span class="gt-kicker">${esc(GAME.displayName)}<i></i>Photograph</span><button type="button" class="gt-x" data-a="close" aria-label="Close">${ICON.close}</button></header>
        <div class="gt-photo-body">
          <figure class="gt-print"><img alt="Your photograph of ${esc(name)}" /></figure>
          <div class="gt-photo-side">
            <p class="gt-crumbs-ink">Taken just now</p>
            <h2 class="gt-h">${esc(name)}</h2>
            <div class="gt-seg" role="group" aria-label="Format"><button type="button" data-mode="full" aria-pressed="true">Full frame</button><button type="button" data-mode="story" aria-pressed="false">Story 9:16</button></div>
            <label class="gt-check"><input type="checkbox" checked /><span>Caption strip</span></label>
            <div class="gt-acts"><button type="button" class="gt-ink" data-a="save">Save</button><button type="button" class="gt-line" data-a="share">Share</button></div>
            <p class="gt-small gt-dim" data-msg></p>
          </div>
        </div>
      </div>`);
    parent.appendChild(box);
    const img = $<HTMLImageElement>("img", box), msg = $("[data-msg]", box), cb = $<HTMLInputElement>("input", box);
    let mode: Mode = "full", out: Blob | null = null, url = "", src: ImageBitmap | HTMLImageElement | null = null, seq = 0;
    const file = () => new File([out!], `${slug(GAME.displayName)}-${slug(name)}${mode === "story" ? "-story" : ""}.jpg`, { type: "image/jpeg" });
    const canShare = () => { try { return "share" in navigator && !!out && (!navigator.canShare || navigator.canShare({ files: [file()] })); } catch { return false; } };
    const render = async () => {
      const my = ++seq;
      src ??= await ("createImageBitmap" in window ? createImageBitmap(frame) : new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(frame); }));
      const b = await compose(src, mode, cb.checked ? name : null);
      if (my !== seq || !b) return;
      out = b;
      if (url) URL.revokeObjectURL(url);
      img.src = url = URL.createObjectURL(b);
      box.classList.toggle("is-story", mode === "story");
      $<HTMLButtonElement>('[data-a="share"]', box).hidden = !canShare();
    };
    const close = () => { removeEventListener("keydown", onKey, true); box.classList.remove("is-open"); setTimeout(() => { box.remove(); if (url) URL.revokeObjectURL(url); }, 240); done(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("keydown", onKey, true);
    box.onclick = async (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>("[data-a],[data-mode]");
      if (e.target === box) return close();
      if (!t) return;
      if (t.dataset.mode) { mode = t.dataset.mode as Mode; $$("[data-mode]", box).forEach((b) => b.setAttribute("aria-pressed", String(b === t))); return render(); }
      if (t.dataset.a === "close") return close();
      if (!out) return;
      if (t.dataset.a === "save") {
        const a = document.createElement("a"); a.href = url; a.download = file().name; a.click();
        msg.textContent = "Saved to your downloads."; track("photo_saved", { mode });
      } else if (t.dataset.a === "share") {
        try { await navigator.share({ files: [file()], title: `${name} · ${GAME.displayName}`, text: `${name} · ${GAME.displayName}` }); track("photo_shared", { mode }); } catch { /* cancelled */ }
      }
    };
    cb.onchange = render;
    render().catch(() => { msg.textContent = "That frame couldn't be read. Try again."; });
    requestAnimationFrame(() => box.classList.add("is-open"));
    $<HTMLButtonElement>('[data-a="save"]', box).focus({ preventScroll: true });
  });
}

/**
 * Text size (docs/GAME-IMPROVEMENT-PLAN.md A12): Settings → Display & sound. Every DOM font-size in the game is
 * written as calc(N * var(--ts, 1)) (styles.css), so one CSS variable on <html> scales the HUD, the Phone, Story cards
 * and the minigame overlays together. Phones also get a 12 px floor on small text (--fs-min, styles.css).
 * Persisted as gt_text_size ("1" | "1.15" | "1.3"); without storage the default applies.
 */
export const TEXT_SIZES = [{ v: 1, label: "Default" }, { v: 1.15, label: "Large" }, { v: 1.3, label: "Larger" }] as const;
const KEY = "gt_text_size";
const read = () => { try { return Number(localStorage.getItem(KEY)); } catch { return NaN; } };
const valid = (v: number) => TEXT_SIZES.find((s) => Math.abs(s.v - v) < 0.01)?.v ?? 1;

export const textSize = {
  scale: valid(read()) as number,
  set(v: number) {
    this.scale = valid(v);
    try { localStorage.setItem(KEY, String(this.scale)); } catch { /* private mode */ }
    this.apply();
  },
  apply() { if (typeof document !== "undefined") document.documentElement.style.setProperty("--ts", String(this.scale)); },
};
textSize.apply();

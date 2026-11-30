/**
 * Dorm room glue (docs/SPECS.md §10), shared by the open-world layer (extras.ts: Store, Friends, invites) and the
 * room scene (interiors/rooms/dorm.ts, loaded with the interiors chunk). One module instance = one source of truth
 * for the home dorm, owned decor, the saved layout and the multiplayer link.
 * Layout: localStorage "gt_dorm_layout_v1"; signed in it is also upserted to public.dorm_rooms (0007_dorm.sql).
 */
import type * as THREE from "three";
import { supabase } from "../supabase";
import { DecorInventory } from "./decor_inv";
import { homeDorm, setHomeDorm, RETEMPLATED, type Hall } from "./halls";
import type { DormLink, Invite, Welcome } from "./link";
import { sanitizeLayout, emptyLayout, layoutCounts, type DormLayout, type TemplateId } from "../../../shared/dorm";
import type { Look } from "../../../shared/config";

export interface DormHooks {
  toast(t: string, ms?: number): void;
  setBux(n: number): void;
  online(): boolean;
  player(): { pos: THREE.Vector3; ry: number; anim: number };
  look(): Look;
  /** Enter `room` of building `fac` from wherever we are (the one main.ts hook). */
  enterRoom(fac: string, room: string): Promise<void>;
  /** Leave the current interior back to campus. */
  leaveInterior(): void;
  /** Moved in somewhere (First Week mission). */
  movedIn(h: Hall): void;
  /** Is our own dorm room the scene right now? */
  inOwnRoom(): boolean;
}

const LS = "gt_dorm_layout_v1";

class DormState {
  hooks: DormHooks | null = null;
  link: DormLink | null = null;
  inv = new DecorInventory(() => !!this.hooks?.online());
  /** Set while visiting a friend's room (consumed by the "dorm:visit" room). */
  visit: (Welcome & { roomId: string }) | null = null;
  /** Which dorm room scene is showing right now (set by interiors/rooms/dorm.ts). */
  current: "own" | "visit" | "dev" | null = null;
  private layoutCbs = new Set<() => void>();

  home() { return homeDorm(); }
  moveIn(fac: string) { const h = setHomeDorm(fac); if (h) this.hooks?.movedIn(h); return h; }

  /** Saved layout for template t (another template's layout is not carried over: items go back to storage). */
  layout(t: TemplateId): DormLayout {
    try {
      const raw = JSON.parse(localStorage.getItem(LS) ?? "null"), L = sanitizeLayout(raw);
      if (L && L.t === t) return L;
      // the home hall moved to another template since this was saved: carry the pieces over (fitted on entry)
      const old = RETEMPLATED[this.home()?.fac ?? ""];
      if (L && old && L.t === old) { const M = sanitizeLayout({ ...raw, t }); if (M) return M; }
    } catch { /* empty */ }
    return emptyLayout(t);
  }
  saveLayout(L: DormLayout) {
    try { localStorage.setItem(LS, JSON.stringify(L)); } catch { /* private mode */ }
    this.link?.sendLayout(L);
    for (const cb of this.layoutCbs) cb();
    if (supabase && this.hooks?.online()) void this.saveRemote(L);
  }
  onLayout(cb: () => void) { this.layoutCbs.add(cb); return () => { this.layoutCbs.delete(cb); }; }
  private saveT: ReturnType<typeof setTimeout> | null = null;
  private async saveRemote(L: DormLayout) {
    if (this.saveT) clearTimeout(this.saveT);
    this.saveT = setTimeout(async () => {
      try {
        const { data: u } = await supabase!.auth.getUser(); if (!u.user) return;
        await supabase!.from("dorm_rooms").upsert({ user_id: u.user.id, dorm_fac: this.home()?.fac ?? null, template: L.t, layout: L, updated_at: new Date().toISOString() });
      } catch { /* local copy stands */ }
    }, 1500);
  }
  /** Units of each decor id placed in the current home room. */
  placed(): Record<string, number> { const h = this.home(); return h ? layoutCounts(this.layout(h.t)) : {}; }

  // ── invites ──
  /** Owner: invite a friend (campus session id). Walks you to your room first, opens it to visitors, then invites. */
  async inviteFriend(sid: string, name: string) {
    const H = this.hooks, link = this.link, home = this.home();
    if (!H || !link) return;
    if (!link.online) return H.toast("Invites need multiplayer — you're exploring solo right now.");
    if (!home) return H.toast("Pick a home dorm first: Phone → Store → Decor, or walk into a residence hall and move in.");
    if (!H.inOwnRoom()) { H.toast(`Heading to your room in ${home.name}…`); await H.enterRoom(home.fac, "dorm"); }
    const ok = await link.host(this.layout(home.t), home.fac);
    if (!ok) return H.toast("Couldn't open your room to visitors. Try again in a moment.");
    link.invite(sid);
    H.toast(`Invited ${name} to your room. The invite lasts 2 minutes.`, 4500);
  }
  /** Visitor: accept and walk into the owner's room. */
  async acceptInvite(inv: Invite) {
    const H = this.hooks, link = this.link; if (!H || !link) return;
    if (Date.now() > inv.exp) return H.toast("That invite expired. Ask for a new one.");
    const w = await link.accept(inv);
    if (!w) return H.toast("Couldn't get in — the invite may have expired or the room is full.");
    this.visit = { ...w, roomId: inv.roomId };
    await H.enterRoom(w.hall || inv.hall || "3009", "dorm:visit");
  }
}

export const dormState = new DormState();

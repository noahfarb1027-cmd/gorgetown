import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * The Supabase client — Story Mode only. Open world never talks to Supabase (mode.ts): entering it calls
 * detachSupabase(), and every module that imports this live binding then sees null (the preview wallet, local
 * inventory and decor), even when this browser also holds a Story sign-in.
 */
export let supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;
export const authEnabled = !!supabase;
export function detachSupabase() {
  try { supabase?.auth.stopAutoRefresh(); } catch { /* ignore */ }
  supabase = null;
}

export interface Profile {
  id: string;
  display_name: string;
  first_name: string;
  last_initial: string;
  class_year: number | null;
  role: string;
  look: Record<string, unknown> | null;
  /** 0015_story_account.sql: the Story character is made (set_story_look); undefined before that migration. */
  look_locked?: boolean;
  bux: number;
  referral_code: string;
}

export async function myProfile(): Promise<Profile | null> {
  if (!supabase) return null;
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return null;
  const { data } = await supabase.from("profiles").select("*").eq("id", u.user.id).maybeSingle();
  return (data as Profile) ?? null;
}

import posthog from "posthog-js";

const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
let on = false;

export function initAnalytics() {
  if (!key) return;
  posthog.init(key, {
    api_host: (import.meta.env.VITE_POSTHOG_HOST as string) || "https://us.i.posthog.com",
    person_profiles: "identified_only",
    capture_pageview: true,
  });
  on = true;
  const ref = new URLSearchParams(location.search).get("ref");
  if (ref) posthog.register_once({ referrer_code: ref });
}

/** Funnel: landing → code_sent → verified → first_activity → (d1 return computed in PostHog). */
export function track(event: string, props?: Record<string, unknown>) {
  if (on) posthog.capture(event, props);
}

export function identify(userId: string, props: Record<string, unknown>) {
  if (on) posthog.identify(userId, props);
}

/** Super-properties on every later event of this session (e.g. { guest: true }). Never personal info. */
export function tagSession(props: Record<string, string | number | boolean>) {
  if (on) posthog.register(props);
}

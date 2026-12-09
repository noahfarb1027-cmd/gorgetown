// posthog-js is ~110 KB gzip: loaded on its own chunk after boot (it was the biggest single module of the entry
// bundle). Calls made before it arrives are queued (bounded) and replayed in order.
type PostHog = typeof import("posthog-js").default;

const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const host = import.meta.env.VITE_POSTHOG_HOST as string | undefined;
let on = false, posthog: PostHog | null = null;
const queue: ((p: PostHog) => void)[] = [];
const run = (f: (p: PostHog) => void) => { if (posthog) f(posthog); else if (on && queue.length < 200) queue.push(f); };

export function initAnalytics() {
  if (!key || !host) {
    if (import.meta.env.DEV) {
      const missingVar = !key ? "VITE_POSTHOG_KEY" : "VITE_POSTHOG_HOST";
      throw new Error(`${missingVar} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVar} is configured`);
    }
    return;
  }

  on = true;
  void import("posthog-js").then(({ default: ph }) => {
    ph.init(key, {
      api_host: host,
      ui_host: "https://us.posthog.com", // api_host may be the same-origin /ingest proxy (deploy-client.sh rewrites)
      person_profiles: "identified_only",
      capture_pageview: true,
      capture_exceptions: {
        capture_unhandled_errors: true,
        capture_unhandled_rejections: true,
        capture_console_errors: false,
      },
      logs: {
        serviceName: "gorgetown-client",
        environment: import.meta.env.MODE,
      },
    });
    const ref = new URLSearchParams(location.search).get("ref");
    if (ref) ph.register_once({ referrer_code: ref });
    posthog = ph;
    for (const f of queue.splice(0)) f(ph);
  }, () => { on = false; queue.length = 0; });
}

/** Funnel: landing → code_sent → verified → first_activity → (d1 return computed in PostHog). */
export function track(event: string, props?: Record<string, unknown>) {
  run((p) => p.capture(event, props));
}

export function identify(userId: string, props: Record<string, unknown>) {
  run((p) => p.identify(userId, props));
}

type LogProperties = Parameters<PostHog["logger"]["info"]>[1];

export function logInfo(message: string, props?: LogProperties) {
  run((p) => p.logger.info(message, props));
}

export function logError(message: string, props?: LogProperties) {
  run((p) => p.logger.error(message, props));
}

/** Super-properties on every later event of this session (e.g. { mode: "open_world" }). Never personal info. */
export function tagSession(props: Record<string, string | number | boolean>) {
  run((p) => {
    p.unregister("guest"); // the super-property before the two modes (mode.ts) — PostHog keeps it otherwise
    p.register(props);
  });
}

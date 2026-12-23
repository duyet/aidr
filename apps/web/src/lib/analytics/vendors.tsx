import { useEffect } from "react";
import { afterLcpPaint } from "./after-lcp-paint";
import { onHumanAction } from "./human";
import { GA_MEASUREMENT_ID } from "./measurement-id";
import { installAnalyticsStubs, posthogArrayScriptUrl } from "./stubs";
import { sanitizedPage } from "./url-privacy";
import { reportWebVitals } from "./web-vitals";

const importMetaEnv =
  typeof import.meta !== "undefined"
    ? ((import.meta as unknown as Record<string, unknown>).env as
        | Record<string, string>
        | undefined)
    : undefined;

const POSTHOG_PROJECT_TOKEN = importMetaEnv?.VITE_POSTHOG_PROJECT_TOKEN?.trim();
const POSTHOG_HOST =
  importMetaEnv?.VITE_POSTHOG_HOST?.trim() || "https://us.i.posthog.com";

const SELINE_TOKEN = importMetaEnv?.VITE_SELINE_TOKEN;

installAnalyticsStubs({
  posthog: POSTHOG_PROJECT_TOKEN
    ? { token: POSTHOG_PROJECT_TOKEN, host: POSTHOG_HOST }
    : undefined,
});

function loadScript(
  src: string,
  attrs?: Record<string, string>
): HTMLScriptElement {
  const el = document.createElement("script");
  el.src = src;
  el.async = true;
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  }
  document.body.appendChild(el);
  return el;
}

type JitsuWindow = Window & {
  jitsuQ?: ((jitsu: { page: (properties: object) => void }) => void)[];
};

function loadJitsu(): void {
  const w = window as JitsuWindow;
  w.jitsuQ = w.jitsuQ || [];
  w.jitsuQ.push((jitsu) => {
    const { url, path, search, referrer } = sanitizedPage();
    jitsu.page({
      url,
      path,
      search,
      hash: "",
      referrer,
      context: { page: { url, path, search, referrer } },
    });
  });
  loadScript("https://j.duyet.net/p.js", { "data-init-only": "true" });
}

/** Most visits never need the 81 KB replay script, so it waits for a person. */
function startReplay(): void {
  const { posthog } = window as Window & {
    posthog?: { startSessionRecording?: () => void };
  };
  posthog?.startSessionRecording?.();
}

function bootstrapAnalytics(): void {
  loadScript(
    `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`
  );

  if (SELINE_TOKEN) {
    loadScript("https://cdn.seline.so/seline.js", {
      "data-token": SELINE_TOKEN,
    });
  }

  if (POSTHOG_PROJECT_TOKEN) {
    loadScript(posthogArrayScriptUrl(POSTHOG_HOST));
    onHumanAction(startReplay);
  }

  loadJitsu();
  void reportWebVitals();
}

export default function AnalyticWrapper() {
  useEffect(() => afterLcpPaint(bootstrapAnalytics), []);

  return null;
}

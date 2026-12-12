import {
  type BrowserEventName,
  EVENTS,
  type EventParams,
  isEventName,
  SINKS,
} from "./events";
import { GA_MEASUREMENT_ID } from "./measurement-id";
import { normalizeParams } from "./schema";
import { gaPageFields } from "./url-privacy";

type Gtag = (...args: unknown[]) => void;
type Posthog = { capture: (event: string, props: object) => void };

function getGtag(): Gtag | undefined {
  if (typeof window === "undefined") return undefined;
  const gtag = (window as Window & { gtag?: unknown }).gtag;
  return typeof gtag === "function" ? (gtag as Gtag) : undefined;
}

function getPosthog(): Posthog | undefined {
  if (typeof window === "undefined") return undefined;
  const ph = (window as Window & { posthog?: { capture?: unknown } }).posthog;
  return typeof ph?.capture === "function" ? (ph as Posthog) : undefined;
}

export function track<N extends BrowserEventName>(
  name: N,
  params: EventParams<N>
): void {
  try {
    if (!isEventName(name)) return;
    const spec = EVENTS[name];
    const clean = normalizeParams(
      spec.params,
      params as Record<string, unknown>
    );
    const sinks: readonly string[] = "sinks" in spec ? spec.sinks : SINKS;
    const gtag = sinks.includes("ga4") ? getGtag() : undefined;
    if (gtag) {
      gtag("set", gaPageFields());
      gtag("event", name, { ...clean, send_to: GA_MEASUREMENT_ID });
    }
    if (sinks.includes("posthog")) {
      getPosthog()?.capture(name, { ...clean, surface: "web" });
    }
  } catch {}
}

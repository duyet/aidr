/**
 * `POST /api/e`: the iPhone app's analytics batch. The app has no analytics
 * SDK and talks to no third party. It posts here, and the Worker forwards the
 * events that pass `IOS_EVENTS` to PostHog's capture API.
 *
 * Privacy rules this file enforces: only the iOS client bucket is read; the id
 * must be a UUID; an unknown event or a required param outside its enum drops
 * the event; keys outside the row never leave; the client IP is not forwarded
 * and GeoIP is off; the time is the Worker's. With no token or host set the
 * batch is accepted and dropped.
 */
import { IOS_EVENTS } from "../src/lib/analytics/events";
import {
  normalizeParams,
  type ParamValue,
  type Spec,
} from "../src/lib/analytics/schema";
import { classifyClient } from "../src/lib/usage";

export const MAX_BODY_BYTES = 4096;
export const MAX_EVENTS = 20;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CaptureEvent {
  event: string;
  distinct_id: string;
  timestamp: string;
  properties: Record<string, ParamValue | boolean>;
}

const isIosEvent = (name: string): name is keyof typeof IOS_EVENTS =>
  Object.hasOwn(IOS_EVENTS, name);

/** The events of one batch that pass the allowlist, or null for a body that is
 *  not `{ id, events: [{ name, params? }] }` with a UUID id. */
export function parseIosBatch(
  body: string,
  appVersion: string,
  now: Date
): CaptureEvent[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const { id, events } = raw as { id?: unknown; events?: unknown };
  if (typeof id !== "string" || !UUID_RE.test(id) || !Array.isArray(events)) {
    return null;
  }
  const out: CaptureEvent[] = [];
  for (const item of events.slice(0, MAX_EVENTS)) {
    if (typeof item !== "object" || item === null) continue;
    const { name, params } = item as { name?: unknown; params?: unknown };
    if (typeof name !== "string" || !isIosEvent(name)) continue;
    const specs = IOS_EVENTS[name].params as Record<string, Spec>;
    const kept = normalizeParams(
      specs,
      typeof params === "object" && params !== null
        ? (params as Record<string, unknown>)
        : undefined
    );
    // A required param that failed its kind would forward a half-empty event.
    if (
      Object.entries(specs).some(([key, s]) => !s.optional && !(key in kept))
    ) {
      continue;
    }
    out.push({
      event: name,
      distinct_id: id.toLowerCase(),
      timestamp: now.toISOString(),
      properties: {
        ...kept,
        platform: "ios",
        app_version: appVersion,
        $process_person_profile: false,
        $geoip_disable: true,
      },
    });
  }
  return out;
}

/** The PostHog batch endpoint for `host`, or null unless it is an https URL. */
export function captureUrl(host: string | undefined): string | null {
  try {
    const url = new URL(host ?? "");
    return url.protocol === "https:" ? `${url.origin}/batch/` : null;
  } catch {
    return null;
  }
}

export interface IosEventsInput {
  headers: Headers;
  body: string;
  ip: string | null;
  limiter: RateLimit | undefined;
  token: string | undefined;
  host: string | undefined;
  now: Date;
  fetcher?: typeof fetch;
}

export interface IosEventsResult {
  status: 204 | 400 | 413;
  /** Hand to `waitUntil`; absent when nothing is forwarded. */
  forward?: Promise<void>;
}

const drop: IosEventsResult = { status: 204 };

export async function decideIosEvents(
  input: IosEventsInput
): Promise<IosEventsResult> {
  const identity = classifyClient(input.headers);
  if (identity.client !== "ios-app") return drop;
  const url = captureUrl(input.host);
  if (!input.token || !url) return drop;
  const declared = Number(input.headers.get("Content-Length") ?? 0);
  if (
    declared > MAX_BODY_BYTES ||
    new TextEncoder().encode(input.body).byteLength > MAX_BODY_BYTES
  ) {
    return { status: 413 };
  }
  if (input.limiter) {
    if (!input.ip) return drop;
    const { success } = await input.limiter.limit({ key: input.ip });
    if (!success) return drop;
  }
  const events = parseIosBatch(input.body, identity.appVersion, input.now);
  if (!events) return { status: 400 };
  if (events.length === 0) return drop;
  const send = input.fetcher ?? fetch;
  const payload = JSON.stringify({ api_key: input.token, batch: events });
  const forward = send(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload,
  }).then(
    (res) => {
      if (!res.ok) console.error("ios-events: capture answered", res.status);
    },
    () => console.error("ios-events: capture failed")
  );
  return { status: 204, forward };
}

export const SAFE_PARAMS: readonly string[] = [
  "lang",
  "locale",
  "ref",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "tab",
  "freq",
  "tag",
  "category",
  "month",
  "aidr",
];

export function sanitizeUrl(raw: string, safe: readonly string[]): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  const kept = new URLSearchParams();
  url.searchParams.forEach((value, key) => {
    if (safe.indexOf(key) !== -1) kept.append(key, value);
  });
  const search = kept.toString();
  return url.origin + url.pathname + (search ? `?${search}` : "");
}

export type SanitizedPage = {
  url: string;
  path: string;
  search: string;
  referrer: string;
};

export function sanitizedPage(): SanitizedPage {
  const url = sanitizeUrl(window.location.href, SAFE_PARAMS);
  const parsed = new URL(url);
  return {
    url,
    path: parsed.pathname,
    search: parsed.search,
    referrer: sanitizeUrl(window.document.referrer, SAFE_PARAMS),
  };
}

export function gaPageFields(): {
  page_location: string;
  page_referrer: string;
} {
  const page = sanitizedPage();
  return { page_location: page.url, page_referrer: page.referrer };
}

function dropUnsafeParams(raw: string): string {
  const hash = raw.indexOf("#");
  const query = raw.indexOf("?");
  if (query === -1 || (hash !== -1 && hash < query)) return raw;
  const end = hash === -1 ? raw.length : hash;
  const pairs = raw.slice(query + 1, end).split("&");
  const kept = pairs.filter((pair) => {
    const key = new URLSearchParams(pair).keys().next().value;
    return key !== undefined && SAFE_PARAMS.includes(key);
  });
  if (kept.length === pairs.length) return raw;
  return (
    raw.slice(0, query) +
    (kept.length ? `?${kept.join("&")}` : "") +
    raw.slice(end)
  );
}

const URL_KEY =
  /^(?:href|attr__href|\$referrer)$|(?:_url|_referrer|pathname|_path)$/;

function isOwnAbsoluteUrl(value: string, origin: string): boolean {
  return (
    value.startsWith(origin) &&
    /^(?:[/?#]|$)/.test(value.slice(origin.length)) &&
    !/\s/.test(value)
  );
}

function scrubString(value: string, key: string, origin: string): string {
  if (isOwnAbsoluteUrl(value, origin)) return dropUnsafeParams(value);
  if (URL_KEY.test(key) && value.startsWith("/") && !value.startsWith("//")) {
    return dropUnsafeParams(value);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const ELEMENT_HREF = /href="([^"]*)"/g;

const LINK_ATTRIBUTES = ["href", "src", "action"];

function scrubSiteUrl(value: string, origin: string): string {
  if (isOwnAbsoluteUrl(value, origin)) return dropUnsafeParams(value);
  if (!/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value) && !/\s/.test(value)) {
    return dropUnsafeParams(value);
  }
  return value;
}

function scrubRecordedNode(value: unknown, origin: string): unknown {
  if (typeof value === "string") {
    return isOwnAbsoluteUrl(value, origin) ? dropUnsafeParams(value) : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubRecordedNode(item, origin));
  }
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (key === "attributes" && isRecord(v)) {
      const attrs: Record<string, unknown> = { ...v };
      for (const name of LINK_ATTRIBUTES) {
        const link = attrs[name];
        if (typeof link === "string") attrs[name] = scrubSiteUrl(link, origin);
      }
      out[key] = attrs;
    } else {
      out[key] = scrubRecordedNode(v, origin);
    }
  }
  return out;
}

export function maskRecordedRequest<R extends { name?: string }>(
  request: R
): R {
  if (typeof request.name !== "string") return request;
  return {
    ...request,
    name: scrubSiteUrl(request.name, window.location.origin),
  };
}

function scrubRecording(events: unknown, origin: string): unknown {
  if (!Array.isArray(events)) return events;
  return events.map((e) => {
    if (!isRecord(e) || !isRecord(e.data)) return e;
    if (e.type === 4 && typeof e.data.href === "string") {
      return {
        ...e,
        data: { ...e.data, href: scrubString(e.data.href, "href", origin) },
      };
    }
    return { ...e, data: scrubRecordedNode(e.data, origin) };
  });
}

export function scrubPosthogEvent<E>(event: E): E {
  const origin = window.location.origin;
  const visit = (value: unknown, key: string): unknown => {
    if (typeof value === "string") {
      if (key === "$elements_chain") {
        return value.replace(
          ELEMENT_HREF,
          (_match, href: string) =>
            `href="${scrubString(href, "href", origin)}"`
        );
      }
      return scrubString(value, key, origin);
    }
    if (key === "$snapshot_data") return scrubRecording(value, origin);
    if (Array.isArray(value)) return value.map((item) => visit(item, key));
    if (isRecord(value)) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        out[scrubString(k, "", origin)] = visit(v, k);
      }
      return out;
    }
    return value;
  };
  return visit(event, "") as E;
}

export type SubscribeLink = {
  kind: "unsubscribe" | "settings";
  token: string;
};

const SUBSCRIBE_LINK_GLOBAL = "__aidrSubscribeLink";

function bootUrlPrivacy(
  sanitize: typeof sanitizeUrl,
  safe: readonly string[],
  linkGlobal: string
): void {
  const w = window as unknown as Record<string, unknown> & {
    dataLayer?: unknown[];
  };
  const url = new URL(location.href);
  if (url.pathname === "/subscribe") {
    for (const kind of ["unsubscribe", "settings"]) {
      const token = url.searchParams.get(kind);
      if (token && !w[linkGlobal]) w[linkGlobal] = { kind, token };
      url.searchParams.delete(kind);
    }
    if (url.href !== location.href) {
      history.replaceState(
        history.state,
        "",
        url.pathname + url.search + url.hash
      );
    }
  }
  const page = {
    page_location: sanitize(location.href, safe),
    page_referrer: sanitize(document.referrer, safe),
  };
  w.dataLayer = w.dataLayer || [];
  const dataLayer = w.dataLayer;
  if (!Array.isArray(dataLayer) || !Object.isExtensible(dataLayer)) return;
  for (const entry of dataLayer) {
    const args = entry as { [i: number]: unknown; length: number } | null;
    if (args && args[0] === "config") {
      args[2] = Object.assign({}, args[2], page);
      if (args.length < 3) args.length = 3;
    }
  }
  const gtag = function gtag() {
    // biome-ignore lint/complexity/noArguments: gtag.js only replays arguments objects
    dataLayer.push(arguments);
  } as (...args: unknown[]) => void;
  gtag("set", page);
}

export const URL_PRIVACY_BOOT_SCRIPT = `(${bootUrlPrivacy})(${sanitizeUrl},${JSON.stringify(SAFE_PARAMS)},${JSON.stringify(SUBSCRIBE_LINK_GLOBAL)});`;

export function subscribeLinkState(
  link: SubscribeLink
): Record<string, unknown> {
  return { [SUBSCRIBE_LINK_STATE]: link };
}

const SUBSCRIBE_LINK_STATE = "aidrSubscribeLink";

let arrivedInUrl = false;

export function adoptSubscribeLink(): void {
  const w = window as unknown as Record<string, unknown>;
  const link = subscribeLinkOf({
    [SUBSCRIBE_LINK_STATE]: w[SUBSCRIBE_LINK_GLOBAL],
  });
  delete w[SUBSCRIBE_LINK_GLOBAL];
  if (!link) return;
  arrivedInUrl = true;
  window.history.replaceState(
    { ...window.history.state, [SUBSCRIBE_LINK_STATE]: link },
    ""
  );
}

export function subscribeLinkOf(state: unknown): SubscribeLink | undefined {
  const link = (state as Record<string, unknown> | null)?.[
    SUBSCRIBE_LINK_STATE
  ] as Partial<SubscribeLink> | undefined;
  if (
    (link?.kind === "unsubscribe" || link?.kind === "settings") &&
    typeof link.token === "string" &&
    link.token
  ) {
    return { kind: link.kind, token: link.token };
  }
  return undefined;
}

const UNSUBSCRIBED_STATE = "aidrUnsubscribed";

export function markUnsubscribed(token: string): void {
  const state = window.history.state;
  if (subscribeLinkOf(state)?.token !== token) return;
  window.history.replaceState({ ...state, [UNSUBSCRIBED_STATE]: token }, "");
}

export function wasUnsubscribed(state: unknown, token: string): boolean {
  return (
    (state as Record<string, unknown> | null)?.[UNSUBSCRIBED_STATE] === token
  );
}

export function subscribeLinkToRender(
  state: unknown,
  hydrated: boolean
): SubscribeLink | undefined {
  return hydrated || arrivedInUrl ? subscribeLinkOf(state) : undefined;
}

/**
 * One way to read a public source for a paper dossier (DESIGN.md §6).
 * When the caller names a Firecrawl page and this run still has a Firecrawl
 * credit and a subrequest, `readSource` scrapes that page first and parses
 * the markdown. No key, a spent cap, a failed scrape, or a parser that finds
 * nothing falls back to the SSRF-safe fetch of the URL. A source with no
 * fallback is fetch only, and Firecrawl is never called twice for one read.
 *
 * Every request, Firecrawl's included, takes one unit of the paper's
 * `SubrequestBudget`. A redirect is a further subrequest the budget cannot
 * see, so the sources read here are ones that answer without one; the
 * tests and the script count real `fetch` calls.
 */
import type { Via } from "../../src/lib/paper-source.js";
import { fetchWithApiKeys, parseApiKeys } from "../api-keys.js";
import { fetchWithSafeRedirects } from "../enrich.js";
import { SOURCE_USER_AGENT } from "../sources/http.js";

/** At most this many subrequests for one paper, Firecrawl included. */
export const PAPER_SUBREQUESTS_MAX = 8;
/** A response over this size is dropped. */
export const SOURCE_MAX_BYTES = 2_500_000;
const READ_TIMEOUT_MS = 15_000;
const FIRECRAWL_TIMEOUT_MS = 45_000;
export const FIRECRAWL_SCRAPE_URL = "https://api.firecrawl.dev/v2/scrape";

export class SubrequestBudget {
  used = 0;
  constructor(readonly max: number = PAPER_SUBREQUESTS_MAX) {}
  take(): boolean {
    if (this.used >= this.max) return false;
    this.used += 1;
    return true;
  }
  get left(): number {
    return this.max - this.used;
  }
}

/** Firecrawl's allowance for one run: a key, a per-run cap and what is left of the day's. */
export class FirecrawlGate {
  used = 0;
  constructor(
    readonly key: string | undefined,
    readonly runMax: number,
    public dayLeft: number,
    /** Counts one scrape against the stored day cap before it is sent, whatever the scrape returns. False: the day is spent. */
    readonly reserve: () => Promise<boolean> = async () => true
  ) {}
  take(): boolean {
    if (!this.key || this.used >= this.runMax || this.dayLeft <= 0)
      return false;
    this.used += 1;
    this.dayLeft -= 1;
    return true;
  }
}

export type MissReason =
  "budget" | "http" | "empty" | "error" | "firecrawl-cap" | "too-large";

export type SourceRead<T> =
  | { ok: true; value: T; via: Via; status: number }
  | { ok: false; reason: MissReason; status: number | null };

export interface ReadOptions<T> {
  parse: (text: string) => T | null;
  /** Firecrawl scrapes this page first. Absent: fetch only. `onNotFound` is unused. */
  fallback?: { url: string; onNotFound?: boolean };
  headers?: Record<string, string>;
}

export interface ReadContext {
  budget: SubrequestBudget;
  firecrawl: FirecrawlGate;
}

/** Reads a response body, or null when it is over `max` bytes. */
async function cappedBody(res: Response, max: number): Promise<string | null> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** Markdown of a page, or null when the scrape failed or the page itself answered an error (a 404 page has markdown too). */
export async function firecrawlScrape(
  url: string,
  key: string
): Promise<string | null> {
  const payload = JSON.stringify({
    url,
    formats: [{ type: "markdown" }],
    onlyMainContent: true,
  });
  const res = await fetchWithApiKeys(
    "firecrawl",
    parseApiKeys(key, "FIRECRAWL_API_KEY"),
    (apiKey) =>
      fetch(FIRECRAWL_SCRAPE_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: payload,
        signal: AbortSignal.timeout(FIRECRAWL_TIMEOUT_MS),
      })
  );
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const body = (await res.json()) as {
    success?: boolean;
    data?: { markdown?: unknown; metadata?: { statusCode?: unknown } };
  };
  const status = body.data?.metadata?.statusCode;
  if (
    typeof status === "number" &&
    status !== 304 &&
    !(status >= 200 && status < 300)
  )
    return null;
  const md = body.data?.markdown;
  return body.success !== false && typeof md === "string" && md.trim() !== ""
    ? md
    : null;
}

export async function readSource<T>(
  url: string,
  ctx: ReadContext,
  opts: ReadOptions<T>
): Promise<SourceRead<T>> {
  // One scrape per read. A miss here, or no credit, falls through to fetch.
  if (opts.fallback && ctx.budget.left > 0 && ctx.firecrawl.take()) {
    ctx.budget.take();
    try {
      const md = (await ctx.firecrawl.reserve())
        ? await firecrawlScrape(opts.fallback.url, ctx.firecrawl.key ?? "")
        : null;
      const value = md === null ? null : opts.parse(md);
      if (value !== null)
        return { ok: true, value, via: "firecrawl", status: 200 };
    } catch {
      // The scrape failed. The fetch below is the backup.
    }
  }
  if (!ctx.budget.take()) return { ok: false, reason: "budget", status: null };
  let status: number | null = null;
  let tooLarge = false;
  try {
    const res = await fetchWithSafeRedirects(url, {
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      headers: { "User-Agent": SOURCE_USER_AGENT, ...opts.headers },
    });
    status = res.status;
    if (res.ok) {
      const text = await cappedBody(res, SOURCE_MAX_BYTES);
      if (text === null) tooLarge = true;
      else {
        const value = opts.parse(text);
        if (value !== null) return { ok: true, value, via: "fetch", status };
      }
    } else await res.body?.cancel().catch(() => undefined);
  } catch {
    status = null;
  }
  const empty = status !== null && status >= 200 && status < 300;
  const reason: MissReason = tooLarge
    ? "too-large"
    : empty
      ? "empty"
      : status === null
        ? "error"
        : "http";
  return { ok: false, reason, status };
}

/** Parses a JSON body with `parse`; a body that is not JSON is empty. */
export function jsonParser<T>(
  parse: (body: unknown) => T | null
): (text: string) => T | null {
  return (text) => {
    try {
      return parse(JSON.parse(text));
    } catch {
      return null;
    }
  };
}

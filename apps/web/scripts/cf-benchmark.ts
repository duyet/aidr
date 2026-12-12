#!/usr/bin/env node
/**
 * Latency, cache and Cloudflare usage benchmark for aidr.today, to compare one
 * run with the next. Read-only: GET requests to the live site, and with
 * `--usage` read-only analytics queries with `CLOUDFLARE_API_TOKEN`.
 *
 *   pnpm --filter @aidr/web run bench:cf
 *   pnpm --filter @aidr/web run bench:cf -- --samples 10 --json bench.json
 *   pnpm --filter @aidr/web run bench:cf -- --usage --markdown bench.md --enforce
 *
 * `--enforce` exits 2 when a budget is broken. `.github/workflows/live-budget.yml`
 * runs it daily and keeps one issue open while a budget is broken.
 * `check-live-budget.ts` stays the gate for the other public surfaces.
 */
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { CF_ACCOUNT_ID, TRAFFIC_SCRIPT_NAME } from "../worker/traffic.js";
import { D1_DATABASE_ID } from "./cf-d1.js";
import { percentile } from "./check-live-budget.js";

const DEFAULT_ORIGIN = "https://aidr.today";
const DEFAULT_SAMPLES = 5;
const USER_AGENT = "aidr-cf-benchmark";
const MAX_HOPS = 3;
/** Newest pictured stories whose thumbnail the resize check asks for. */
const THUMB_PROBES = 8;

export interface Sample {
  /** Time to the final response's headers, redirect hops included. */
  ttfbMs: number;
  totalMs: number;
  /** Every status on the way, e.g. `302>200`. */
  status: string;
  bytes: number;
  cf: string;
  aidr: string;
}

export interface SurfaceSummary {
  name: string;
  ttfbP50: number;
  ttfbP95: number;
  totalP50: number;
  bytes: number;
  status: string;
  cf: string;
  aidr: string;
}

/** TTFB p50 and size ceilings, about 3x the 2026-12-10 baseline. */
export const SURFACE_BUDGETS: Record<
  string,
  { ttfbP50Ms: number; maxBytes: number }
> = {
  home: { ttfbP50Ms: 600, maxBytes: 900_000 },
  "home ?lang=en": { ttfbP50Ms: 600, maxBytes: 900_000 },
  story: { ttfbP50Ms: 1200, maxBytes: 120_000 },
  "story ?lang=en": { ttfbP50Ms: 1200, maxBytes: 120_000 },
  feed: { ttfbP50Ms: 600, maxBytes: 800_000 },
  public: { ttfbP50Ms: 500, maxBytes: 80_000 },
  "og image": { ttfbP50Ms: 1500, maxBytes: 200_000 },
  thumb: { ttfbP50Ms: 1200, maxBytes: 100_000 },
};

export interface UsageMetrics {
  days: number;
  requestsPerDay: number;
  invocationsPerDay: number;
  cpuMsPerDay: number;
  errorsPerDay: number;
  d1RowsReadPerDay: number;
  d1RowsWrittenPerDay: number;
  /** Requests answered by Workers Cache, of all requests. */
  cacheHitShare: number | null;
}

export interface ThumbTally {
  /** Served as a resized WebP. */
  resized: number;
  /** Resized, or sent to the publisher's full image. */
  probed: number;
}

export const USAGE_BUDGETS = {
  requestsPerDay: { max: 300_000 },
  cpuMsPerDay: { max: 4_500_000 },
  errorsPerDay: { max: 100 },
  d1RowsReadPerDay: { max: 90_000_000 },
  d1RowsWrittenPerDay: { max: 100_000 },
  cacheHitShare: { min: 0.45 },
} as const;

const THUMB_MIN_RESIZED_SHARE = 0.5;

/** USD per million, Workers Paid list prices (read 2026-12-10). */
const PRICE = {
  requests: 0.3,
  cpuMs: 0.02,
  d1RowsRead: 0.001,
  d1RowsWritten: 1,
};

export interface UsageRows {
  invocations: { requests: number; errors: number; cpuTimeUs: number }[];
  d1: { rowsRead: number; rowsWritten: number }[];
  cache: { cacheStatus: string; requests: number }[];
}

/** Seconds an edge copy may predate the last content change: clock skew. */
const EDITION_SLACK_S = 30;

export interface EditionProbe {
  /** Epoch seconds of the last content change (`/api/feed/freshness`). */
  changedAt: number;
  /** The purge for the current content version is on record. */
  purged: boolean;
  /** `Age` of the feed the edge served. */
  feedAgeS: number;
  nowS: number;
}

/**
 * The breach when the edge serves a feed stored before the last content
 * change: the purge did not reach it. Null when fresh or not measurable.
 */
export function staleEdition(probe: EditionProbe | null): string | null {
  if (!probe) return null;
  const sinceChange = probe.nowS - probe.changedAt;
  return probe.feedAgeS > sinceChange + EDITION_SLACK_S
    ? `edition: the feed at the edge is ${probe.feedAgeS} s old, content changed ${sinceChange} s ago`
    : null;
}

/** What readers get now. Analytics cannot say: it only counts requests that
 * reached the Worker, and a resized image stays cached far longer than the
 * redirect for a failed one. A 404 is not a failed resize. */
export function tallyThumbs(
  probes: { status: number; type: string }[]
): ThumbTally {
  const resized = probes.filter(
    (p) => p.status === 200 && p.type.startsWith("image/webp")
  ).length;
  return {
    resized,
    probed: probes.filter((p) => p.status === 200 || p.status === 302).length,
  };
}

export function summarize(name: string, samples: Sample[]): SurfaceSummary {
  const sorted = (pick: (s: Sample) => number) =>
    samples.map(pick).sort((a, b) => a - b);
  const tally = (pick: (s: Sample) => string) => {
    const counts = new Map<string, number>();
    for (const s of samples)
      counts.set(pick(s), (counts.get(pick(s)) ?? 0) + 1);
    return [...counts].map(([k, n]) => `${k}:${n}`).join(",");
  };
  return {
    name,
    ttfbP50: Math.round(
      percentile(
        sorted((s) => s.ttfbMs),
        50
      )
    ),
    ttfbP95: Math.round(
      percentile(
        sorted((s) => s.ttfbMs),
        95
      )
    ),
    totalP50: Math.round(
      percentile(
        sorted((s) => s.totalMs),
        50
      )
    ),
    bytes: Math.max(...samples.map((s) => s.bytes)),
    status: tally((s) => s.status),
    cf: tally((s) => s.cf),
    aidr: tally((s) => s.aidr),
  };
}

export function usageMetrics(rows: UsageRows, days: number): UsageMetrics {
  const total = <T>(list: T[], pick: (row: T) => number) =>
    list.reduce((sum, row) => sum + pick(row), 0);
  const requests = total(rows.cache, (r) => r.requests);
  const hits = total(
    rows.cache.filter((r) => r.cacheStatus === "hit"),
    (r) => r.requests
  );
  return {
    days,
    requestsPerDay: Math.round(requests / days),
    invocationsPerDay: Math.round(
      total(rows.invocations, (r) => r.requests) / days
    ),
    cpuMsPerDay: Math.round(
      total(rows.invocations, (r) => r.cpuTimeUs) / 1000 / days
    ),
    errorsPerDay: Math.round(total(rows.invocations, (r) => r.errors) / days),
    d1RowsReadPerDay: Math.round(total(rows.d1, (r) => r.rowsRead) / days),
    d1RowsWrittenPerDay: Math.round(
      total(rows.d1, (r) => r.rowsWritten) / days
    ),
    cacheHitShare: requests > 0 ? hits / requests : null,
  };
}

/** 30 days at list price, ignoring the included allowances: an upper bound. */
export function monthlyUsd(m: UsageMetrics): number {
  return (
    (30 / 1e6) *
    (m.requestsPerDay * PRICE.requests +
      m.cpuMsPerDay * PRICE.cpuMs +
      m.d1RowsReadPerDay * PRICE.d1RowsRead +
      m.d1RowsWrittenPerDay * PRICE.d1RowsWritten)
  );
}

export function breaches(
  surfaces: SurfaceSummary[],
  usage: UsageMetrics | { error: string } | null,
  thumbs: ThumbTally
): string[] {
  const out: string[] = [];
  for (const s of surfaces) {
    if (!s.status.split(",").every((entry) => /(^|>)200:\d+$/.test(entry)))
      out.push(`${s.name}: status ${s.status}`);
    const budget = SURFACE_BUDGETS[s.name];
    if (!budget) continue;
    if (s.ttfbP50 > budget.ttfbP50Ms)
      out.push(`${s.name}: TTFB p50 ${s.ttfbP50} ms > ${budget.ttfbP50Ms} ms`);
    if (s.bytes > budget.maxBytes)
      out.push(`${s.name}: ${s.bytes} B > ${budget.maxBytes} B`);
  }
  if (
    thumbs.probed === 0 ||
    thumbs.resized / thumbs.probed < THUMB_MIN_RESIZED_SHARE
  ) {
    out.push(
      `thumbnails: ${thumbs.resized} of ${thumbs.probed} newest were resized`
    );
  }
  if (!usage) return out;
  // Unreadable usage is a breach: a silent skip would read as healthy.
  if ("error" in usage) return [...out, `usage unreadable: ${usage.error}`];
  for (const [name, budget] of Object.entries(USAGE_BUDGETS)) {
    const value = usage[name as keyof typeof USAGE_BUDGETS];
    if (value === null) out.push(`${name}: no data`);
    else if ("max" in budget && value > budget.max)
      out.push(`${name}: ${value} > ${budget.max}`);
    else if ("min" in budget && value < budget.min)
      out.push(`${name}: ${value.toFixed(2)} < ${budget.min}`);
  }
  return out;
}

export function renderMarkdown(
  surfaces: SurfaceSummary[],
  usage: UsageMetrics | { error: string } | null,
  thumbs: ThumbTally,
  broken: string[]
): string {
  const lines = [
    broken.length
      ? `Budgets broken:\n\n${broken.map((b) => `- ${b}`).join("\n")}`
      : "All budgets met.",
    "",
    "| Surface | TTFB p50 | TTFB p95 | Total p50 | Bytes | Status | cf-cache-status | x-aidr-cache |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...surfaces.map(
      (s) =>
        `| ${s.name} | ${s.ttfbP50} | ${s.ttfbP95} | ${s.totalP50} | ${s.bytes} | ${s.status} | ${s.cf} | ${s.aidr} |`
    ),
    "",
    `Thumbnails resized: ${thumbs.resized} of ${thumbs.probed} newest.`,
  ];
  if (usage && !("error" in usage)) {
    lines.push("", `Usage, average of the last ${usage.days} full days:`, "");
    for (const [name, value] of Object.entries(usage)) {
      if (name === "days") continue;
      const shown =
        value !== null && name.endsWith("Share") ? value.toFixed(2) : value;
      lines.push(`- ${name}: ${shown}`);
    }
    lines.push(
      `- Estimate at list price, before included allowances: $${monthlyUsd(usage).toFixed(2)} per 30 days`
    );
  }
  return `${lines.join("\n")}\n`;
}

/** The newest feed story, and the newest ones with a picture. */
export function pickStories(feed: {
  days?: { items?: { id: string; image_url?: string | null }[] }[];
}): { id: string; images: { id: string; url: string }[] } {
  const items = (feed.days ?? []).flatMap((day) => day.items ?? []);
  if (!items[0]) throw new Error("/api/feed returned no stories");
  return {
    id: items[0].id,
    images: items
      .flatMap((item) =>
        item.image_url ? [{ id: item.id, url: item.image_url }] : []
      )
      .slice(0, THUMB_PROBES),
  };
}

export function ogImageFrom(html: string): string | null {
  const match = /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/.exec(
    html
  );
  return match ? match[1].replaceAll("&amp;", "&") : null;
}

async function sample(url: string, accept: string): Promise<Sample> {
  const start = performance.now();
  const statuses: number[] = [];
  // Our edge's headers: after a redirect the last hop is someone else's.
  let first: Headers | undefined;
  let target = url;
  for (;;) {
    const res = await fetch(target, {
      headers: { accept, "user-agent": USER_AGENT },
      redirect: "manual",
    });
    statuses.push(res.status);
    first ??= res.headers;
    const location = res.headers.get("location");
    if (location && res.status >= 300 && statuses.length <= MAX_HOPS) {
      await res.body?.cancel();
      target = new URL(location, target).toString();
      continue;
    }
    const ttfbMs = performance.now() - start;
    const bytes = (await res.arrayBuffer()).byteLength;
    return {
      ttfbMs,
      totalMs: performance.now() - start,
      status: statuses.join(">"),
      bytes,
      cf: first.get("cf-cache-status") ?? "none",
      aidr: first.get("x-aidr-cache") ?? "none",
    };
  }
}

async function probeThumb(url: string) {
  const res = await fetch(url, {
    headers: { accept: "image/webp,image/*", "user-agent": USER_AGENT },
    redirect: "manual",
  });
  await res.body?.cancel();
  return { status: res.status, type: res.headers.get("content-type") ?? "" };
}

async function benchSurfaces(
  origin: string,
  count: number
): Promise<{ surfaces: SurfaceSummary[]; thumbs: ThumbTally }> {
  const get = async (path: string) => {
    const res = await fetch(origin + path, {
      headers: { "user-agent": USER_AGENT },
    });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.text();
  };
  const { id, images } = pickStories(
    JSON.parse(await get("/api/feed?lang=en"))
  );
  const story = `/${id.slice(0, 8)}`;
  const og = ogImageFrom(await get(`${story}?lang=en`));
  const html = "text/html";
  const json = "application/json";
  const img = "image/webp,image/*";
  const targets: [name: string, url: string, accept: string][] = [
    ["home", `${origin}/`, html],
    ["home ?lang=en", `${origin}/?lang=en`, html],
    ["story", origin + story, html],
    ["story ?lang=en", `${origin}${story}?lang=en`, html],
    ["feed", `${origin}/api/feed?lang=en`, json],
    ["public", `${origin}/api/public?lang=en`, json],
  ];
  if (og) targets.push(["og image", new URL(og, origin).toString(), img]);
  const thumbUrls = images.map(
    (image) =>
      `${origin}/api/thumb/${image.id}?u=${encodeURIComponent(image.url)}`
  );
  if (thumbUrls[0]) targets.push(["thumb", thumbUrls[0], img]);
  const out: SurfaceSummary[] = [];
  for (const [name, url, accept] of targets) {
    const samples: Sample[] = [];
    for (let i = 0; i < count; i++) samples.push(await sample(url, accept));
    out.push(summarize(name, samples));
  }
  const probes: Awaited<ReturnType<typeof probeThumb>>[] = [];
  for (const url of thumbUrls) probes.push(await probeThumb(url));
  return { surfaces: out, thumbs: tallyThumbs(probes) };
}

/** Null before the content version is deployed. */
async function probeEdition(origin: string): Promise<EditionProbe | null> {
  const headers = { "user-agent": USER_AGENT };
  // A query the edge has never seen, so the Worker answers from D1.
  const fresh = await fetch(
    `${origin}/api/feed/freshness?probe=${Date.now()}`,
    { headers }
  );
  const body = (await fresh.json()) as {
    content?: { changedAt: number; purged: boolean } | null;
  };
  if (!body.content) return null;
  const feed = await fetch(`${origin}/api/feed?lang=en`, { headers });
  await feed.body?.cancel();
  return {
    changedAt: body.content.changedAt,
    purged: body.content.purged,
    feedAgeS: Number(feed.headers.get("age") ?? 0),
    nowS: Math.floor(Date.now() / 1000),
  };
}

async function fetchUsage(token: string, days: number): Promise<UsageMetrics> {
  const api = "https://api.cloudflare.com/client/v4";
  const authorization = `Bearer ${token}`;
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.parse(today) - days * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const window = `date_geq: "${from}", date_lt: "${today}"`;
  const worker = `${window}, scriptName: "${TRAFFIC_SCRIPT_NAME}"`;
  const query = `{ viewer { accounts(filter: { accountTag: "${CF_ACCOUNT_ID}" }) {
    invocations: workersInvocationsAdaptive(limit: 1000, filter: { ${worker} }) {
      sum { requests errors cpuTimeUs } }
    d1: d1AnalyticsAdaptiveGroups(limit: 1000, filter: { ${window}, databaseId: "${D1_DATABASE_ID}" }) {
      sum { rowsRead rowsWritten } }
    cache: workersCacheRequestsAdaptiveGroups(limit: 1000, filter: { ${worker} }) {
      sum { requests } dimensions { cacheStatus } }
  } } }`;
  const graphql = await fetch(`${api}/graphql`, {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const body = (await graphql.json()) as {
    errors?: { message: string }[] | null;
    data?: {
      viewer: {
        accounts: {
          invocations: { sum: UsageRows["invocations"][number] }[];
          d1: { sum: UsageRows["d1"][number] }[];
          cache: {
            sum: { requests: number };
            dimensions: { cacheStatus: string };
          }[];
        }[];
      };
    } | null;
  };
  const account = body.data?.viewer.accounts[0];
  if (body.errors?.length || !account) {
    throw new Error(
      body.errors?.[0]?.message ?? `analytics HTTP ${graphql.status}`
    );
  }
  return usageMetrics(
    {
      invocations: account.invocations.map((r) => r.sum),
      d1: account.d1.map((r) => r.sum),
      cache: account.cache.map((r) => ({ ...r.sum, ...r.dimensions })),
    },
    days
  );
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const origin = (arg("--origin") ?? DEFAULT_ORIGIN).replace(/\/$/, "");
  const { surfaces, thumbs } = await benchSurfaces(
    origin,
    Number(arg("--samples") ?? DEFAULT_SAMPLES)
  );
  let usage: UsageMetrics | { error: string } | null = null;
  if (process.argv.includes("--usage")) {
    const token = process.env.CLOUDFLARE_API_TOKEN;
    try {
      if (!token) throw new Error("CLOUDFLARE_API_TOKEN is not set");
      usage = await fetchUsage(token, Number(arg("--days") ?? 7));
    } catch (error) {
      usage = { error: error instanceof Error ? error.message : String(error) };
    }
  }
  const broken = breaches(surfaces, usage, thumbs);
  const edition = await probeEdition(origin);
  const stale = staleEdition(edition);
  if (stale) broken.push(stale);
  const markdown =
    renderMarkdown(surfaces, usage, thumbs, broken) +
    (edition
      ? `\nEdition at the edge: feed age ${edition.feedAgeS} s, content changed ${edition.nowS - edition.changedAt} s ago, purge on record: ${edition.purged ? "yes" : "no"}.\n`
      : "\nEdition at the edge: no content version deployed.\n");
  console.log(markdown);
  const markdownPath = arg("--markdown");
  if (markdownPath) writeFileSync(markdownPath, markdown);
  const jsonPath = arg("--json");
  if (jsonPath) {
    writeFileSync(
      jsonPath,
      `${JSON.stringify({ at: new Date().toISOString(), origin, surfaces, thumbs, usage, edition, broken }, null, 2)}\n`
    );
  }
  if (broken.length && process.argv.includes("--enforce")) process.exitCode = 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

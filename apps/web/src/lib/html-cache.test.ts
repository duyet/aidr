import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DAY_PAGE_SETTLED_CACHE_CONTROL } from "./day-archive";
import { ASSET_RETENTION_MS } from "./deploy-assets";
import {
  EDGE_CACHE_FRESH_MAX_S,
  EDGE_CACHE_STALE_S,
  edgeCacheKey,
} from "./edge-cache";
import { HOME_FACET_FRESH_S } from "./edge-cache-routes";
import {
  EDGE_CACHE_SETTLED_FRESH_S,
  STORY_SETTLED_FRESH_S,
} from "./edge-cache-window";

const WEB_ROOT = fileURLToPath(new URL("../..", import.meta.url));

const HTML_POLICY_FILES: Record<string, string> = {
  "src/lib/locale-response.ts": "/?lang=en",
  "src/routes/$slug.tsx": "/74c9e10c?lang=en",
  "src/routes/week.$week.tsx": "/week/2026-W01?lang=en",
  "src/routes/calendar.tsx": "/calendar?lang=en",
  "src/routes/weeks.tsx": "/weeks?lang=en",
  "src/lib/paper-api.ts": "/papers?lang=en",
  "src/routes/models.tsx": "/models?lang=en",
  "src/routes/models_.$source.$org.$name.tsx":
    "/models/hf/qwen/qwen4-35b-a3b?lang=en",
  "src/routes/models_.benchmarks.$benchmark.tsx":
    "/models/benchmarks/gpqa_diamond?lang=en",
  "src/lib/day-archive.ts": "/date/2026-01-01?lang=en",
  "src/lib/week.ts": "/week/2026-W01?lang=en",
  "src/routes/api/subscribe.preview.ts": "/api/subscribe/preview?lang=en",
};

const NON_HTML_FILES = new Set([
  "src/lib/agent-discovery.ts",
  "src/lib/changelog/feed-path.ts",
  "src/lib/clerk-proxy-config.ts",
  "src/lib/day-og-render.ts",
  "src/lib/edge-lang-redirect.ts",
  "src/lib/feed-freshness.ts",
  "src/lib/lang.ts",
  "src/lib/llms-txt.ts",
  "src/lib/models-api.ts",
  "src/lib/og-cache.ts",
  "src/lib/og-cards.ts",
  "src/lib/paper-thumb-serve.ts",
  "src/lib/page-markdown.ts",
  "src/lib/public-api.ts",
  "src/lib/rss.ts",
  "src/lib/sitemap.ts",
  "src/lib/story-markdown.ts",
  "src/lib/system-api.ts",
  "src/lib/week-markdown.ts",
  "src/routes/api/calendar.ts",
  "src/routes/api/feed.ts",
  "src/routes/api/health.ts",
  "src/routes/api/models.ts",
  "src/routes/api/week.$week.ts",
  "src/routes/api/og.$id.tsx",
  "src/routes/api/og.date.$date.tsx",
  "src/routes/api/story.$id.ts",
  "src/routes/api/tag-logos.ts",
  "src/routes/api/tags.ts",
  "src/routes/api/thumb.$id.ts",
  "src/lib/story-thumb.ts",
  "worker/apple-app-site-association.ts",
  "worker/public-assets.ts",
]);

const ZONE_BROWSER_TTL_S = 14_400;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

const LIFETIME_LITERAL =
  /(["'`])([^"'`\n]*(?:max-age|s-maxage|stale-while-revalidate)=\d+[^"'`\n]*)\1/g;

const cacheLiterals = new Map<string, string[]>();
for (const file of ["src", "worker"].flatMap((dir) =>
  sourceFiles(join(WEB_ROOT, dir))
)) {
  const literals = [
    ...readFileSync(file, "utf8").matchAll(LIFETIME_LITERAL),
  ].map((match) => match[2]);
  if (literals.length > 0)
    cacheLiterals.set(relative(WEB_ROOT, file), literals);
}

function seconds(cacheControl: string, directive: string): number {
  const match = new RegExp(`(?:^|[\\s,])${directive}=(\\d+)`).exec(
    cacheControl
  );
  return match ? Number(match[1]) : 0;
}

function htmlLifetimeSeconds(cacheControl: string, samplePage: string): number {
  const workerCached =
    edgeCacheKey(
      new Request(`https://aidr.today${samplePage}`, {
        headers: { accept: "text/html" },
      })
    ) !== null;
  const sMaxAge = seconds(cacheControl, "s-maxage");
  const stale = seconds(cacheControl, "stale-while-revalidate");
  const browser = workerCached
    ? Math.max(seconds(cacheControl, "max-age"), ZONE_BROWSER_TTL_S)
    : seconds(cacheControl, "max-age");
  return (
    (workerCached
      ? Math.min(sMaxAge, EDGE_CACHE_FRESH_MAX_S) + EDGE_CACHE_STALE_S
      : 0) + Math.max(sMaxAge + stale, browser + stale)
  );
}

describe("HTML cache lifetime", () => {
  it("classifies every file that sets a cache lifetime", () => {
    const unclassified = [...cacheLiterals.keys()].filter(
      (file) => !(file in HTML_POLICY_FILES || NON_HTML_FILES.has(file))
    );
    expect(unclassified).toEqual([]);
  });

  it.each(
    Object.entries(HTML_POLICY_FILES).flatMap(([file, page]) =>
      (cacheLiterals.get(file) ?? []).map((cc) => [file, cc, page] as const)
    )
  )("%s %j stays inside asset retention", (_, cacheControl, page) => {
    expect(htmlLifetimeSeconds(cacheControl, page) * 1000).toBeLessThanOrEqual(
      ASSET_RETENTION_MS
    );
  });

  it("finds a policy in every HTML file it lists", () => {
    const empty = Object.keys(HTML_POLICY_FILES).filter(
      (file) => !cacheLiterals.has(file)
    );
    expect(empty).toEqual([]);
  });

  it("keeps a settled story inside asset retention", () => {
    const cc = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
    const lifetime =
      STORY_SETTLED_FRESH_S +
      EDGE_CACHE_STALE_S +
      htmlLifetimeSeconds(cc, "/74c9e10c?lang=en") -
      (300 + EDGE_CACHE_STALE_S);
    expect(lifetime * 1000).toBeLessThanOrEqual(ASSET_RETENTION_MS);
  });

  it("keeps a settled day inside asset retention", () => {
    const cc = DAY_PAGE_SETTLED_CACHE_CONTROL;
    const page = "/date/2026-01-01?lang=en";
    const declared = Number(/s-maxage=(\d+)/.exec(cc)?.[1]);
    const lifetime =
      Math.max(declared, EDGE_CACHE_SETTLED_FRESH_S) +
      EDGE_CACHE_STALE_S +
      htmlLifetimeSeconds(cc, page) -
      (Math.min(declared, EDGE_CACHE_FRESH_MAX_S) + EDGE_CACHE_STALE_S);
    expect(lifetime * 1000).toBeLessThanOrEqual(ASSET_RETENTION_MS);
  });

  it("keeps a faceted homepage inside asset retention", () => {
    const cc = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
    const lifetime =
      HOME_FACET_FRESH_S +
      EDGE_CACHE_STALE_S +
      htmlLifetimeSeconds(cc, "/?lang=en") -
      (300 + EDGE_CACHE_STALE_S);
    expect(lifetime * 1000).toBeLessThanOrEqual(ASSET_RETENTION_MS);
  });

  it("adds the Worker cache layer for pages behind it", () => {
    const cc = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
    expect(htmlLifetimeSeconds(cc, "/?lang=en")).toBe(
      300 + 3600 + 14_400 + 600
    );
    expect(htmlLifetimeSeconds(cc, "/date/2026-01-01?lang=en")).toBe(
      300 + 3600 + 14_400 + 600
    );
  });
});

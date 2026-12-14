#!/usr/bin/env tsx
/**
 * Runs in the deploy, after the build checks and before
 * `carry-live-assets.ts` (plans/static-pages-2026-12.md). Writes settled
 * story pages into `dist/client` as static files, plus the manifest the next
 * deploy carries them from:
 *
 * 1. Carry: download every page the live manifest lists from the live site.
 *    Those are static asset requests and run no Worker. A page ships again
 *    only if the sitemap still lists its story with the same `lastmod` and
 *    its bytes match the manifest's sha256.
 *    Pages rendered by other story page code than this build's are dropped
 *    (scripts/story-render-version.ts).
 * 2. Capture: fetch up to `--max-captures` newly settled pages from the live
 *    site (one Worker render each) and keep those that pass `captureProblem`
 *    and load only chunks the live site still serves. The live site runs the
 *    previous deploy, so a page it renders with other story page code than
 *    this build's is not kept, and the run stops capturing.
 *
 * The live site never fails the deploy: anything unreadable ships fewer
 * static pages, and the Worker renders the rest as before.
 *
 * Usage: tsx scripts/static-pages.ts [--base https://aidr.today]
 *   [--max-captures 400] [--max-pages 90000]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ASSET_HISTORY_PATH,
  assetRefs,
  readBuildAssets,
  timedFetch,
} from "../src/lib/deploy-assets";
import { STORY_RENDER_HEADER } from "../src/lib/edge-cache-window";
import {
  type CapturedPage,
  captureProblem,
  carryProblem,
  parseSitemapStories,
  parseStaticManifest,
  planStaticPages,
  type SitemapStory,
  STATIC_MANIFEST_PATH,
  type StaticPageEntry,
  serializeStaticManifest,
  sha256Hex,
  staticStoryFile,
  staticStoryPath,
  stripEdgeInsertions,
} from "../src/lib/static-pages";
import { storyRenderVersion } from "./story-render-version";

const clientRoot = resolve(
  fileURLToPath(new URL("..", import.meta.url)),
  "dist/client"
);
const USER_AGENT = "aidr-static-pages/1 (+https://aidr.today)";
const CARRY_CONCURRENCY = 16;
const CAPTURE_CONCURRENCY = 4;
const DEADLINE_MS = 6 * 60 * 1000;

function flag(argv: string[], name: string, fallback: string): string {
  const i = argv.indexOf(name);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
}

function count(argv: string[], name: string, fallback: number): number {
  const value = Number(flag(argv, name, String(fallback)));
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number`);
  }
  return value;
}

const get = (url: string, accept = "*/*") =>
  timedFetch(url, { headers: { accept, "user-agent": USER_AGENT } });

async function liveManifest(base: string, now: number) {
  const res = await get(`${base}/${STATIC_MANIFEST_PATH}?t=${now}`);
  if (res.status === 404) return { render: null, pages: [] };
  if (!res.ok) throw new Error(`${STATIC_MANIFEST_PATH} -> HTTP ${res.status}`);
  return parseStaticManifest(await res.json());
}

async function sitemapStories(base: string): Promise<SitemapStory[]> {
  const index = await (await get(`${base}/sitemap.xml`)).text();
  const shards = [
    ...index.matchAll(
      /<loc>([^<]*\/sitemaps\/sitemap-\d{4}-\d{2}(?:-\d+)?\.xml)<\/loc>/g
    ),
  ].map((m) => m[1].replace(/^https:\/\/aidr\.today/, base));
  if (shards.length === 0)
    throw new Error("sitemap index lists no month shard");
  const stories: SitemapStory[] = [];
  for (const shard of shards) {
    const res = await get(shard);
    if (!res.ok) throw new Error(`${shard} -> HTTP ${res.status}`);
    stories.push(...parseSitemapStories(await res.text()));
  }
  return stories;
}

async function liveAssets(base: string, now: number): Promise<Set<string>> {
  const res = await get(`${base}/${ASSET_HISTORY_PATH}?t=${now}`);
  if (!res.ok) throw new Error(`${ASSET_HISTORY_PATH} -> HTTP ${res.status}`);
  const history = (await res.json()) as {
    built: string[];
    retired: Record<string, number>;
  };
  return new Set([...history.built, ...Object.keys(history.retired)]);
}

async function retry<T>(read: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (e) {
      if (attempt >= attempts) throw e;
      await new Promise((done) => setTimeout(done, attempt * 1000));
    }
  }
}

async function pool<T>(
  items: readonly T[],
  size: number,
  until: number,
  run: (item: T) => Promise<void>
): Promise<number> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (queue.length > 0 && Date.now() < until) {
        await run(queue.shift() as T);
      }
    })
  );
  return queue.length;
}

function writePage(entry: Pick<StaticPageEntry, "id" | "lang">, html: string) {
  const out = join(clientRoot, staticStoryFile(entry));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
}

async function main() {
  const argv = process.argv.slice(2);
  const base = flag(argv, "--base", "https://aidr.today").replace(/\/$/, "");
  const maxCaptures = count(argv, "--max-captures", 400);
  const maxPages = count(argv, "--max-pages", 90_000);
  const render = storyRenderVersion();
  const now = Date.now();
  const until = now + DEADLINE_MS;
  const warn = (message: string) =>
    console.log(
      process.env.GITHUB_ACTIONS === "true"
        ? `::warning::${message}`
        : `WARNING ${message}`
    );

  let live: Awaited<ReturnType<typeof liveManifest>>;
  try {
    live = await retry(() => liveManifest(base, now));
  } catch (e) {
    warn(`static pages skipped, live manifest unreadable: ${String(e)}`);
    return;
  }
  const [sitemap, serving] = await Promise.all([
    retry(() => sitemapStories(base)).catch((e) => {
      warn(`sitemap unreadable, keeping the live static pages: ${String(e)}`);
      return null;
    }),
    retry(() => liveAssets(base, now)).catch((e) => {
      warn(`asset history unreadable, capturing nothing: ${String(e)}`);
      return null;
    }),
  ]);
  const plan = planStaticPages({
    live: live.pages,
    liveRender: live.render,
    render,
    sitemap,
    nowMs: now,
    maxCaptures: serving ? maxCaptures : 0,
    maxPages,
  });
  if (plan.held) warn(`kept every live static page: ${plan.held}`);
  const built = new Set(readBuildAssets(clientRoot));
  const shipped: StaticPageEntry[] = [];
  let carried = 0;
  const carryMisses = new Map<string, number>();
  const miss = (reason: string) =>
    carryMisses.set(reason, (carryMisses.get(reason) ?? 0) + 1);

  const carryLeft = await pool(
    plan.keep,
    CARRY_CONCURRENCY,
    until,
    async (entry) => {
      try {
        const res = await get(`${base}${staticStoryPath(entry)}`, "text/html");
        const html = stripEdgeInsertions(await res.text());
        const problem = await carryProblem(entry, { status: res.status, html });
        if (!problem) {
          writePage(entry, html);
          shipped.push(entry);
          carried++;
          return;
        }
        miss(problem);
      } catch (e) {
        miss(`fetch failed: ${String(e)}`);
      }
    }
  );

  const rejected: string[] = [];
  let liveRunsOtherCode = false;
  const captureLeft = await pool(
    plan.capture,
    CAPTURE_CONCURRENCY,
    until,
    async (story) => {
      const label = `${story.lang}/${story.id}`;
      if (liveRunsOtherCode) return;
      try {
        const res = await get(
          `${base}/${story.id}?lang=${story.lang}`,
          "text/html"
        );
        const page: CapturedPage = {
          status: res.status,
          contentLanguage: res.headers.get("content-language"),
          render: res.headers.get(STORY_RENDER_HEADER),
          html: stripEdgeInsertions(await res.text()),
        };
        const problem = captureProblem(story, page, render);
        if (problem) {
          if (res.status === 200 && page.render !== render) {
            liveRunsOtherCode = true;
          }
          rejected.push(`${label}: ${problem}`);
          return;
        }
        const assets = assetRefs(page.html, base).map((ref) => ref.slice(1));
        const gone = assets.filter((a) => !built.has(a) && !serving?.has(a));
        if (gone.length > 0) {
          rejected.push(
            `${label}: loads ${gone[0]}, which the live site no longer serves`
          );
          return;
        }
        writePage(story, page.html);
        shipped.push({ ...story, sha256: await sha256Hex(page.html), assets });
      } catch (e) {
        rejected.push(`${label}: ${String(e)}`);
      }
    }
  );

  shipped.sort((a, b) =>
    `${a.lang}/${a.id}`.localeCompare(`${b.lang}/${b.id}`)
  );
  writeFileSync(
    join(clientRoot, STATIC_MANIFEST_PATH),
    serializeStaticManifest(shipped, render)
  );
  for (const [reason, n] of carryMisses) warn(`not carried: ${n} x ${reason}`);
  for (const line of rejected.slice(0, 20)) warn(`not captured: ${line}`);
  if (carryLeft + captureLeft > 0) {
    warn(
      `stopped at the ${DEADLINE_MS / 1000}s deadline; ${carryLeft} carry and ${captureLeft} capture(s) not tried`
    );
  }
  if (liveRunsOtherCode) {
    warn(
      `captured nothing: the live site renders story pages with other code than build ${render}; the next deploy captures them`
    );
  }
  const missed = [...carryMisses.values()].reduce((a, b) => a + b, 0);
  console.log(
    `Static pages: ${shipped.length} shipped (${carried} carried, ${shipped.length - carried} captured), ${plan.dropped} dropped as changed or gone, ${plan.stale} dropped for older story page code, ${missed} carry miss(es), ${rejected.length} capture(s) rejected; the sitemap lists ${sitemap?.length ?? "?"} story pages`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

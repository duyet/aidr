#!/usr/bin/env tsx
/**
 * Resizes feed thumbnails off the Worker and uploads them to the `aidr-og` R2
 * bucket, so `/api/thumb/$id` serves them without a Cloudflare Images
 * transformation.
 *
 * Flow: GET /api/admin/og-cards/candidates, newest first → HEAD
 * og.aidr.today/<key> → for each picture not stored: fetch, resize with
 * sharp, PUT /api/admin/thumbs/<id>?u=<source>. R2 is the only state, so
 * re-running is safe. A publisher that fails is tried again while its story is
 * among the newest checked.
 *
 * Env: NEWS_ADMIN_TOKEN. Optional: AIDR_BASE_URL, THUMBS_SCAN (newest stories
 * to check, default 200; 2000 backfills the 14-day candidate window). A
 * missing token exits 0 with a notice, so the scheduled job stays green.
 *
 * Run: pnpm --filter @aidr/web exec tsx scripts/render-thumbs.ts
 */
import { MAX_CANDIDATE_ROWS } from "../src/lib/og-cards";
import {
  fetchThumbSource,
  MAX_RENDER_SOURCE_BYTES,
  MAX_THUMB_BYTES,
  storyThumbKey,
  storyThumbPublicUrl,
  thumbSourcesFromRows,
} from "../src/lib/story-thumb";
import { resizeStoryThumb } from "../src/lib/story-thumb-resize";

const MAX_SCAN = 2000;
const CONCURRENCY = 6;
/** No reader is waiting: on 2026-12-10, 6 of 8 pictures that missed the
 *  route's 5 s answered within 20 s. */
const FETCH_TIMEOUT_MS = 20_000;

const base = (process.env.AIDR_BASE_URL ?? "https://aidr.today").replace(
  /\/$/,
  ""
);
const token = process.env.NEWS_ADMIN_TOKEN;
const scan = Math.min(Number(process.env.THUMBS_SCAN) || 200, MAX_SCAN);

if (!token) {
  console.log("thumbs: skipped, missing NEWS_ADMIN_TOKEN");
  process.exit(0);
}

const auth = { Authorization: `Bearer ${token}` };

const rows = new Map<string, Record<string, unknown>>();
let before: number | undefined;
while (rows.size < scan) {
  const query = new URLSearchParams({ limit: String(MAX_CANDIDATE_ROWS) });
  if (before !== undefined) query.set("before", String(before));
  const res = await fetch(`${base}/api/admin/og-cards/candidates?${query}`, {
    headers: auth,
  });
  if (!res.ok) throw new Error(`candidate list failed: HTTP ${res.status}`);
  const page = (await res.json()) as { rows: Record<string, unknown>[] };
  const known = rows.size;
  for (const row of page.rows) {
    rows.set(String(row.id), row);
    before = Number(row.published_at);
  }
  if (rows.size === known) break;
}

const stories = thumbSourcesFromRows([...rows.values()].slice(0, scan));
const count = { stored: 0, present: 0, unreadable: 0, failed: 0 };

async function render({ id, source }: (typeof stories)[number]) {
  const url = storyThumbPublicUrl(await storyThumbKey(source));
  const head = await fetch(url, { method: "HEAD" });
  if (head.ok) {
    count.present++;
    return;
  }
  // Not a miss, but the upload is write-once, so drawing again is safe.
  if (head.status !== 404) {
    console.log(`::warning::thumbs: HEAD ${url} answered ${head.status}`);
  }
  const bytes = await fetchThumbSource(
    source,
    FETCH_TIMEOUT_MS,
    MAX_RENDER_SOURCE_BYTES
  );
  const thumb = bytes && (await resizeStoryThumb(bytes));
  if (!thumb || thumb.byteLength > MAX_THUMB_BYTES) {
    // The publisher's side: the page keeps loading its own URL.
    count.unreadable++;
    return;
  }
  const put = await fetch(
    `${base}/api/admin/thumbs/${id}?u=${encodeURIComponent(source)}`,
    {
      method: "PUT",
      body: thumb,
      headers: { ...auth, "Content-Type": "image/webp" },
    }
  );
  if (!put.ok) throw new Error(`upload HTTP ${put.status}`);
  count.stored++;
}

const queue = [...stories];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let story = queue.shift(); story; story = queue.shift()) {
      try {
        await render(story);
      } catch (error) {
        count.failed++;
        console.error(
          `thumbs: ${story.id.slice(0, 8)} failed: ${(error as Error).message}`
        );
      }
    }
  })
);

console.log(
  `thumbs: checked ${Math.min(rows.size, scan)} stories, ${stories.length} with a picture; stored ${count.stored}, already stored ${count.present}, unreadable ${count.unreadable}, failed ${count.failed}`
);
if (count.failed > 0) process.exitCode = 1;

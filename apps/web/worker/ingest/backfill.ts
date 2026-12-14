import {
  BACKFILL_BATCH_SIZE,
  BACKFILL_CONTENT_CAP,
  buildMissingImageQuery,
  buildMissingMediaQuery,
  buildMissingSummaryQuery,
  huggingNewsDetailUrl,
  IMAGE_FINDER_VERSION,
  planBackfillUpdate,
  UNCHECKED_MEDIA_SQL,
} from "../backfill.js";
import { chunk } from "../chunk.js";
import {
  buildItemSourceBindArgs,
  nn,
  prepareItemContentChangeLog,
  prepareTranslationQaInvalidation,
} from "../d1-bind.js";
import { fetchOgData, findItemMedia } from "../enrich.js";
import { parseMediaManifest, serializeMediaManifest } from "../media.js";
import { isMediaManifestSchemaError } from "../media-schema.js";
import { recordStep } from "../run-stats.js";
import { fetchStoryDetailByUrl } from "../sources/huggingnews.js";
import type { FetchedItem, FetchedItemSource } from "../sources/types.js";
import type { Env } from "../types.js";
import { safeStep } from "../workflow-step.js";
import { type IngestContext, RANK_RECOMPUTE_WINDOW_SEC } from "./context.js";
import { INSERT_ITEM_SOURCE_SQL } from "./write.js";

export function uniqueById<T extends { id: string }>(rows: readonly T[]): T[] {
  return rows.filter(
    (row, index, list) =>
      list.findIndex((candidate) => candidate.id === row.id) === index
  );
}

export function backfillSourceLang(value: string): "vi" | "en" {
  return value === "vi" ? "vi" : "en";
}

export function sliceOffsets(length: number, size: number): number[] {
  const offsets: number[] = [];
  for (let offset = 0; offset < length; offset += size) offsets.push(offset);
  return offsets;
}

export function backfillTranslateSummary(
  attempted: number,
  translated: number,
  failed: boolean
): { summary: string; detail: string | undefined } {
  return {
    summary:
      translated === 0
        ? attempted === 0
          ? "0 candidates"
          : failed
            ? `translated 0/${attempted}`
            : `kept the stored text of ${attempted} rows`
        : `translated ${translated} summaries`,
    detail:
      attempted > 0 && translated === 0 && failed
        ? "translateItems.batch_failed — missing title_vi not backfilled"
        : undefined,
  };
}

interface ContentBackfillRow {
  id: string;
  url: string;
  source_id: string;
  summary: string | null;
  image_url: string | null;
  media_manifest: string | null;
}

async function backfillContentRow(
  env: Env,
  row: ContentBackfillRow,
  checkSummary: boolean,
  onPlanned: () => void
): Promise<void> {
  let fetched: {
    summary?: string;
    imageUrl?: string;
    mediaManifest?: FetchedItem["mediaManifest"];
  };
  let sources: FetchedItemSource[] = [];

  if (row.source_id === "huggingnews" || row.source_id === "marketbrief") {
    const detail = await fetchStoryDetailByUrl(huggingNewsDetailUrl(row.url));
    fetched = { summary: detail.summary };
    sources = detail.sources;
  } else {
    const og = await fetchOgData(row.url);
    fetched = {
      summary: og.description,
      imageUrl: og.imageUrl,
      mediaManifest: og.mediaManifest,
    };
  }

  if (checkSummary) {
    await env.DB.prepare(
      `UPDATE items SET summary_checked_at = ?
       WHERE id = ? AND summary_checked_at IS NULL AND summary IS ?`
    )
      .bind(Math.floor(Date.now() / 1000), nn(row.id), row.summary)
      .run();
  }

  const plan = planBackfillUpdate(
    {
      summary: row.summary,
      imageUrl: row.image_url,
      mediaManifest: row.media_manifest,
      articleUrl: row.url,
    },
    fetched
  );
  if (!plan) {
    await env.DB.prepare(
      `UPDATE items SET media_manifest = ? WHERE id = ? AND ${UNCHECKED_MEDIA_SQL}`
    )
      .bind(
        serializeMediaManifest(
          parseMediaManifest(row.media_manifest, row.image_url, row.url)
        ),
        nn(row.id)
      )
      .run();
    return;
  }
  onPlanned();

  const statements: D1PreparedStatement[] = [];
  if (plan.summary !== null) {
    statements.push(
      prepareItemContentChangeLog(env.DB, {
        id: row.id,
        field: "summary",
        text: plan.summary,
        reason: "backfill",
      })
    );
  }
  statements.push(
    env.DB.prepare(
      `UPDATE items SET
                       summary = COALESCE(?, summary),
                       image_url = ?,
                       media_manifest = ?
                     WHERE id = ?`
    ).bind(
      nn(plan.summary),
      nn(plan.imageUrl),
      serializeMediaManifest(plan.mediaManifest),
      nn(row.id)
    )
  );
  if (plan.summary !== null) {
    statements.push(prepareTranslationQaInvalidation(env.DB, row.id));
  }
  if (sources.length > 0) {
    statements.push(
      env.DB.prepare("DELETE FROM item_sources WHERE item_id = ?").bind(
        nn(row.id)
      ),
      ...buildItemSourceBindArgs(row.id, sources).map((args) =>
        env.DB.prepare(INSERT_ITEM_SOURCE_SQL).bind(...args)
      )
    );
  }
  await env.DB.batch(statements);
}

async function retryImageRow(
  env: Env,
  row: ContentBackfillRow,
  sources: FetchedItemSource[]
): Promise<boolean> {
  const item: FetchedItem = {
    url: row.url,
    title: "",
    publishedAt: 0,
    sources,
    mediaManifest: parseMediaManifest(
      row.media_manifest,
      row.image_url,
      row.url
    ),
  };
  await findItemMedia(item);
  const plan = planBackfillUpdate(
    {
      summary: row.summary,
      imageUrl: row.image_url,
      mediaManifest: row.media_manifest,
      articleUrl: row.url,
    },
    { imageUrl: item.imageUrl, mediaManifest: item.mediaManifest }
  );
  const found = plan?.imageUrl != null;
  await env.DB.prepare(
    `UPDATE items SET
       image_url = COALESCE(?, image_url),
       media_manifest = COALESCE(?, media_manifest),
       image_checked_version = ?
     WHERE id = ? AND (image_url IS NULL OR image_url = '')`
  )
    .bind(
      nn(plan?.imageUrl ?? null),
      plan ? serializeMediaManifest(plan.mediaManifest) : null,
      IMAGE_FINDER_VERSION,
      nn(row.id)
    )
    .run();
  return found;
}

async function retryMissingImages(
  env: Env
): Promise<{ tried: number; found: number }> {
  let tried = 0;
  let found = 0;
  try {
    const since = Math.floor(Date.now() / 1000) - RANK_RECOMPUTE_WINDOW_SEC;
    const { results } = await env.DB.prepare(
      buildMissingImageQuery(since)
    ).all<ContentBackfillRow>();
    const rows = results ?? [];
    if (rows.length === 0) return { tried, found };
    const { results: sourceResults } = await env.DB.prepare(
      `SELECT item_id, url FROM item_sources
       WHERE kind = 'source' AND url IS NOT NULL
         AND item_id IN (${rows.map(() => "?").join(", ")})
       ORDER BY item_id, position`
    )
      .bind(...rows.map((row) => nn(row.id)))
      .all<{ item_id: string; url: string }>();
    const sourceRows = sourceResults ?? [];
    for (const batch of chunk(rows, BACKFILL_BATCH_SIZE)) {
      await Promise.all(
        batch.map(async (row) => {
          try {
            const sources = sourceRows
              .filter((source) => source.item_id === row.id)
              .map((source) => ({ kind: "source" as const, url: source.url }));
            tried++;
            if (await retryImageRow(env, row, sources)) found++;
          } catch (error) {
            console.error(
              `backfill-content image retry failed (${row.id}):`,
              error
            );
          }
        })
      );
    }
  } catch (error) {
    console.error("backfill-content image retry failed:", error);
  }
  return { tried, found };
}

export async function backfillContent(ctx: IngestContext): Promise<number> {
  const { step, env, steps } = ctx;
  const backfilled = await safeStep(
    step,
    "backfill-content",
    0,
    async () => {
      let count = 0;
      try {
        const { results } = await env.DB.prepare(
          buildMissingSummaryQuery(BACKFILL_CONTENT_CAP)
        ).all<ContentBackfillRow>();
        const summaryIds = new Set((results ?? []).map((row) => row.id));
        const mediaOnlyRows = await env.DB.prepare(
          buildMissingMediaQuery(BACKFILL_CONTENT_CAP)
        ).all<ContentBackfillRow>();
        const allRows = uniqueById([
          ...(results ?? []),
          ...(mediaOnlyRows.results ?? []),
        ]);

        for (const batch of chunk(allRows, BACKFILL_BATCH_SIZE)) {
          await Promise.all(
            batch.map((row) =>
              backfillContentRow(env, row, summaryIds.has(row.id), () => {
                count++;
              })
            )
          );
        }
      } catch (error) {
        if (isMediaManifestSchemaError(error)) throw error;
        console.error("backfill-content step failed:", error);
      }
      return count;
    },
    { rethrowErrors: true }
  );
  const images = await safeStep(
    step,
    "backfill-content-images",
    { tried: 0, found: 0 },
    () => retryMissingImages(env)
  );
  recordStep(
    steps,
    "backfill-content",
    backfilled === 0
      ? "0 candidates backfilled"
      : `backfilled ${backfilled} summaries`,
    images.tried === 0
      ? undefined
      : `picture retry: found ${images.found} of ${images.tried} imageless stories`
  );
  return backfilled;
}

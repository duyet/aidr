import {
  BACKFILL_BATCH_SIZE,
  BACKFILL_CONTENT_CAP,
  buildMissingMediaQuery,
  buildMissingSummaryQuery,
  huggingNewsDetailUrl,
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
import { fetchOgData } from "../enrich.js";
import { parseMediaManifest, serializeMediaManifest } from "../media.js";
import { isMediaManifestSchemaError } from "../media-schema.js";
import { recordStep } from "../run-stats.js";
import { fetchStoryDetailByUrl } from "../sources/huggingnews.js";
import type { FetchedItem, FetchedItemSource } from "../sources/types.js";
import type { Env } from "../types.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";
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

  if (row.source_id === "huggingnews") {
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
  recordStep(
    steps,
    "backfill-content",
    backfilled === 0
      ? "0 candidates backfilled"
      : `backfilled ${backfilled} summaries`
  );
  return backfilled;
}

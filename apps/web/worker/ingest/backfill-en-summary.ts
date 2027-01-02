import { clearLlmTries, recordLlmTries } from "../backfill.js";
import {
  BACKFILL_EN_SUMMARY_CAP,
  buildEmptyPageSummaryRetryQuery,
  buildMissingEnSummaryQuery,
  EN_SUMMARY_BATCH_SIZE,
  EN_SUMMARY_NO_TEXT,
  EN_SUMMARY_UPDATE_SQL,
  isDeclined,
  pageHasNoText,
  sameLanguageSummarySource,
} from "../en-summary.js";
import { summarizeEnglish } from "../llm/translate.js";
import { recordStep } from "../run-stats.js";
import { llmStep, safeStep } from "../workflow-step.js";
import { sliceOffsets } from "./backfill.js";
import { BACKFILL_TRANSLATE_STEP, type IngestContext } from "./context.js";

interface MissingEnSummaryRow {
  id: string;
  title: string;
  summary: string | null;
  source_revision: number;
  discussion?: string;
}

interface RowRejection {
  id: string;
  issues: string[];
}

const NOTE_MAX_ROWS = 3;

function capped(parts: readonly string[], separator: string): string {
  const more = parts.length - NOTE_MAX_ROWS;
  return `${parts.slice(0, NOTE_MAX_ROWS).join(separator)}${more > 0 ? `${separator}+${more} more` : ""}`;
}

function stepNote(input: {
  emptyPageIds: readonly string[];
  declinedIds: readonly string[];
  rejected: readonly RowRejection[];
  unanswered: boolean;
}): string | undefined {
  const parts = [
    input.emptyPageIds.length > 0
      ? `page body empty, summarized from title: ${capped(
          input.emptyPageIds.map((id) => id.slice(0, 8)),
          ", "
        )}`
      : "",
    input.declinedIds.length > 0
      ? `no fact beyond the title: ${capped(
          input.declinedIds.map((id) => id.slice(0, 8)),
          ", "
        )}`
      : "",
    input.rejected.length > 0
      ? `rejected ${capped(
          input.rejected.map(
            (r) => `${r.id.slice(0, 8)}: ${r.issues.join(", ")}`
          ),
          "; "
        )}`
      : "",
    input.unanswered
      ? "summarizeEnglish returned no usable rows; raw summaries stay on screen"
      : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join("; ") : undefined;
}

async function loadDiscussion(
  db: D1Database,
  ids: readonly string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const marks = ids.map(() => "?").join(",");
  const { results } = await db
    .prepare(
      `SELECT item_id, quote FROM item_sources
       WHERE item_id IN (${marks}) AND quote IS NOT NULL AND TRIM(quote) != ''
       ORDER BY item_id, position`
    )
    .bind(...ids)
    .all<{ item_id: string; quote: string }>();
  for (const row of results ?? []) {
    const quote = row.quote.trim();
    if (!quote) continue;
    const prev = out.get(row.item_id);
    out.set(row.item_id, prev ? `${prev}\n${quote}` : quote);
  }
  return out;
}

/**
 * Writes the LLM English summary (`items.summary_en`) for English-source
 * stories that lack one for their current source revision, newest first.
 * A story with a title and an empty page body is still sent: the model sees
 * the title, any short text, and discussion quotes already stored. Runs after
 * `write` and `backfill-content`, so fresh stories and replaced teasers get
 * theirs before tldr/email/notify in the same run. Never touches
 * `items.summary`. Same load + one durable step per slice shape as
 * backfill-translate.
 */
export async function backfillEnSummaries(
  ctx: IngestContext
): Promise<{ written: number; tokens: number; ids: string[] }> {
  const { step, env, runId, steps } = ctx;
  const missing = await safeStep(
    step,
    "backfill-en-summary-load",
    [] as MissingEnSummaryRow[],
    async () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const { results } = await env.DB.prepare(
        buildMissingEnSummaryQuery(BACKFILL_EN_SUMMARY_CAP, nowSec)
      ).all<MissingEnSummaryRow>();
      const fresh = results ?? [];
      const seen = new Set(fresh.map((row) => row.id));
      const room = BACKFILL_EN_SUMMARY_CAP - fresh.length;
      const retries =
        room > 0
          ? ((
              await env.DB.prepare(
                buildEmptyPageSummaryRetryQuery(room)
              ).all<MissingEnSummaryRow>()
            ).results ?? [])
          : [];
      const rows = [
        ...fresh,
        ...retries.filter(
          (row) => !seen.has(row.id) && pageHasNoText(row.summary)
        ),
      ];
      const discussion = await loadDiscussion(
        env.DB,
        rows.map((row) => row.id)
      );
      return rows.map((row) => ({
        ...row,
        discussion: discussion.get(row.id) ?? "",
      }));
    }
  );

  const candidates = missing;
  const emptyPage = candidates.filter((row) => pageHasNoText(row.summary));

  let written = 0;
  let tokens = 0;
  const rejected: RowRejection[] = [];
  const declined: string[] = [];
  const ids: string[] = [];
  for (const offset of sliceOffsets(candidates.length, EN_SUMMARY_BATCH_SIZE)) {
    let part: {
      count: number;
      tokens: number;
      rejected?: RowRejection[];
      declined?: string[];
      ids?: string[];
    } = {
      count: 0,
      tokens: 0,
    };
    try {
      part = await llmStep(
        step,
        env,
        runId,
        `backfill-en-summary-${offset}`,
        {
          count: 0,
          tokens: 0,
          rejected: [] as RowRejection[],
          declined: [] as string[],
          ids: [] as string[],
        },
        async () => {
          const rows = candidates.slice(offset, offset + EN_SUMMARY_BATCH_SIZE);
          let count = 0;
          let partTokens = 0;
          let partRejected: RowRejection[] = [];
          const partDeclined: string[] = [];
          const partIds: string[] = [];
          try {
            await recordLlmTries(
              env.DB,
              "en-summary",
              rows.map((row) => row.id),
              Math.floor(Date.now() / 1000)
            );
            const out = await summarizeEnglish(
              env,
              rows.map((row, i) => ({
                i,
                title: row.title,
                summary: sameLanguageSummarySource({
                  title: row.title,
                  summary: row.summary,
                  discussion: row.discussion,
                }),
              }))
            );
            partTokens = out.tokens;
            partRejected = out.rejected.flatMap((r) => {
              const row = rows[r.i];
              return row && !isDeclined(r.issues)
                ? [{ id: row.id, issues: r.issues }]
                : [];
            });
            const save = async (
              row: MissingEnSummaryRow,
              summary: string,
              clearTries: boolean
            ): Promise<boolean> => {
              const res = await env.DB.prepare(EN_SUMMARY_UPDATE_SQL)
                .bind(summary, row.source_revision, row.id, row.source_revision)
                .run();
              if ((res.meta?.changes ?? 0) === 0) return false;
              if (clearTries)
                await clearLlmTries(env.DB, "en-summary", [row.id]);
              return true;
            };
            for (const result of out.results) {
              const row = rows[result.i];
              if (row && (await save(row, result.summary, true))) {
                count++;
                partIds.push(row.id);
              }
            }
            for (const r of out.rejected) {
              const row = rows[r.i];
              if (!row || !isDeclined(r.issues)) continue;
              // An empty page keeps its try row, so the one retry above does
              // not ask again. A real page still clears, and the empty mark
              // keeps it out of the main queue.
              if (
                await save(row, EN_SUMMARY_NO_TEXT, !pageHasNoText(row.summary))
              ) {
                partDeclined.push(row.id);
              }
            }
          } catch (error) {
            console.error("backfill-en-summary batch failed:", error);
          }
          return {
            count,
            tokens: partTokens,
            rejected: partRejected,
            declined: partDeclined,
            ids: partIds,
          };
        },
        { config: BACKFILL_TRANSLATE_STEP }
      );
    } catch (error) {
      console.error(`backfill-en-summary-${offset} step failed:`, error);
    }
    written += part.count;
    tokens += part.tokens;
    rejected.push(...(part.rejected ?? []));
    declined.push(...(part.declined ?? []));
    ids.push(...(part.ids ?? []));
  }

  const action = [
    candidates.length > 0
      ? `wrote ${written}/${candidates.length} English summaries`
      : "",
    declined.length > 0 ? `declined ${declined.length}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  recordStep(
    steps,
    "backfill-en-summary",
    action || "0 candidates",
    stepNote({
      emptyPageIds: emptyPage.map((row) => row.id),
      declinedIds: declined,
      rejected,
      unanswered:
        candidates.length > 0 &&
        written === 0 &&
        rejected.length === 0 &&
        declined.length === 0,
    })
  );
  return { written, tokens, ids };
}

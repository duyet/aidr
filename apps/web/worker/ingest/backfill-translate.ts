import {
  BACKFILL_TRANSLATE_CAP,
  buildMissingTranslationQuery,
  buildStoredTranslationQuery,
  clearLlmTries,
  MARK_TRANSLATION_RECHECKED_SQL,
  RECHECK_TRANSLATE_CAP,
  RECHECK_TRANSLATE_WINDOW_SEC,
  recordLlmTries,
} from "../backfill.js";
import { prepareLoggedTranslationUpsert } from "../d1-bind.js";
import { sameLanguageSummarySource } from "../en-summary.js";
import {
  TRANSLATE_BATCH_SIZE,
  type TranslateInput,
  translatedRowIssues,
  translateItems,
} from "../llm/translate.js";
import { recordStep } from "../run-stats.js";
import { reportedTranslationIds } from "../summary-lengths/repair.js";
import {
  mergeViEnglish,
  tallyViEnglish,
  type ViEnglishRow,
  type ViEnglishTally,
} from "../translation-english.js";
import {
  type KnowledgeRule,
  loadActiveRules,
} from "../translation-knowledge.js";
import { llmStep, safeStep } from "../workflow-step.js";
import {
  backfillSourceLang,
  backfillTranslateSummary,
  sliceOffsets,
} from "./backfill.js";
import { BACKFILL_TRANSLATE_STEP, type IngestContext } from "./context.js";

interface MissingTranslationRow {
  id: string;
  title: string;
  summary: string | null;
  source_lang: string;
  en_summary?: string | null;
  en_no_text?: number | null;
  discussion?: string | null;
  storedIssues?: number;
}

interface StoredTranslationRow extends MissingTranslationRow {
  vi_title: string;
  vi_summary: string | null;
}

export function translateInput(
  row: MissingTranslationRow,
  i: number
): TranslateInput {
  const source = sameLanguageSummarySource({
    title: row.title,
    summary: row.en_no_text ? "" : row.summary,
    discussion: row.discussion,
  });
  return {
    i,
    title: row.title,
    summary: source || undefined,
    ...(row.en_summary ? { enSummary: row.en_summary } : {}),
    sourceLang: backfillSourceLang(row.source_lang),
  };
}

interface SliceResult {
  count: number;
  tokens: number;
  viEnglish?: ViEnglishTally;
  failed?: boolean;
  /** The stories that got a Vietnamese title and summary. */
  ids?: string[];
}

async function translateSlice(
  ctx: IngestContext,
  name: string,
  rows: MissingTranslationRow[]
): Promise<SliceResult> {
  const { step, env, runId } = ctx;
  return llmStep(
    step,
    env,
    runId,
    name,
    { count: 0, tokens: 0, viEnglish: {}, failed: true } as SliceResult,
    async () => {
      let count = 0;
      let partTokens = 0;
      let titled = 0;
      const written: ViEnglishRow[] = [];
      const ids: string[] = [];
      let failed = false;
      try {
        const rechecked = rows.filter((row) => row.storedIssues !== undefined);
        const now = Math.floor(Date.now() / 1000);
        await recordLlmTries(
          env.DB,
          "translate",
          rows.filter((row) => row.storedIssues === undefined).map((r) => r.id),
          now
        );
        if (rechecked.length > 0) {
          await env.DB.batch(
            rechecked.map((row) =>
              env.DB.prepare(MARK_TRANSLATION_RECHECKED_SQL).bind(row.id, now)
            )
          );
        }
        const inputs = rows.map(translateInput);
        const translated = await translateItems(env, inputs);
        const rules = rechecked.length > 0 ? await loadActiveRules(env) : [];
        for (const result of translated) {
          partTokens += result.tokens;
          const row = rows[result.i];
          if (!row || !result.title) continue;
          titled++;
          const title = result.title;
          const summary = result.summary ?? "";
          if (
            row.storedIssues !== undefined &&
            translatedRowIssues(
              inputs[result.i],
              { title, summary },
              false,
              rules
            ).length >= row.storedIssues
          )
            continue;
          await env.DB.batch(
            prepareLoggedTranslationUpsert(env.DB, {
              id: row.id,
              lang: "vi",
              sourceLang: backfillSourceLang(row.source_lang),
              targetLang: "vi",
              title,
              summary,
              reason: "backfill",
            })
          );
          count++;
          written.push({ model: result.model, summary });
          if (summary) {
            ids.push(row.id);
            await clearLlmTries(env.DB, "translate", [row.id]);
          }
        }
        failed = titled < rows.length;
      } catch (error) {
        console.error("backfill-translate batch failed:", error);
        failed = true;
      }
      return {
        count,
        tokens: partTokens,
        viEnglish: tallyViEnglish(written),
        failed,
        ids,
      };
    },
    { config: BACKFILL_TRANSLATE_STEP }
  );
}

export function storedRowIssues(
  row: MissingTranslationRow,
  vi: { title: string; summary: string },
  rules: KnowledgeRule[]
): number {
  const staleSummary = row.en_no_text && vi.summary.trim() ? 1 : 0;
  return (
    translatedRowIssues(translateInput(row, 0), vi, false, rules).length +
    staleSummary
  );
}

async function loadFlaggedTranslations(
  ctx: IngestContext
): Promise<MissingTranslationRow[]> {
  const { step, env } = ctx;
  return safeStep(
    step,
    "backfill-translate-recheck-load",
    [] as MissingTranslationRow[],
    async () => {
      const since =
        Math.floor(Date.now() / 1000) - RECHECK_TRANSLATE_WINDOW_SEC;
      const [{ results }, rules] = await Promise.all([
        env.DB.prepare(buildStoredTranslationQuery())
          .bind(since)
          .all<StoredTranslationRow>(),
        loadActiveRules(env),
      ]);
      const reported = await reportedTranslationIds(env.DB, Date.now());
      const flagged: MissingTranslationRow[] = [];
      for (const { vi_title, vi_summary, ...row } of results ?? []) {
        if (flagged.length >= RECHECK_TRANSLATE_CAP) break;
        // Two readers reported this summary: recheck it even when the draft
        // check finds nothing, and keep the new text only if it is clean.
        const issues = Math.max(
          storedRowIssues(
            row,
            { title: vi_title, summary: vi_summary ?? "" },
            rules
          ),
          reported.has(row.id) ? 1 : 0
        );
        if (issues > 0) flagged.push({ ...row, storedIssues: issues });
      }
      return flagged;
    }
  );
}

export async function backfillTranslations(ctx: IngestContext): Promise<{
  translated: number;
  tokens: number;
  viEnglish: ViEnglishTally;
  ids: string[];
}> {
  const { step, env, steps } = ctx;
  const missingTranslations = await safeStep(
    step,
    "backfill-translate-load",
    [] as MissingTranslationRow[],
    async () => {
      const { results } = await env.DB.prepare(
        buildMissingTranslationQuery(
          BACKFILL_TRANSLATE_CAP,
          Math.floor(Date.now() / 1000)
        )
      ).all<MissingTranslationRow>();
      return results ?? [];
    }
  );

  let translatedCount = 0;
  let tokens = 0;
  let viEnglish: ViEnglishTally = {};
  let failed = false;
  const ids: string[] = [];
  const run = async (name: string, rows: MissingTranslationRow[]) => {
    try {
      const part = await translateSlice(ctx, name, rows);
      translatedCount += part.count;
      tokens += part.tokens;
      ids.push(...(part.ids ?? []));
      viEnglish = mergeViEnglish(viEnglish, part.viEnglish ?? {});
      failed ||= part.failed === true;
    } catch (error) {
      console.error(`${name} step failed:`, error);
      failed = true;
    }
  };

  for (const offset of sliceOffsets(
    missingTranslations.length,
    TRANSLATE_BATCH_SIZE
  )) {
    await run(
      `backfill-translate-${offset}`,
      missingTranslations.slice(offset, offset + TRANSLATE_BATCH_SIZE)
    );
  }

  let flagged: MissingTranslationRow[] = [];
  if (missingTranslations.length < BACKFILL_TRANSLATE_CAP && !failed) {
    flagged = await loadFlaggedTranslations(ctx);
    if (flagged.length > 0) await run("backfill-translate-recheck", flagged);
  }

  const { summary, detail } = backfillTranslateSummary(
    missingTranslations.length + flagged.length,
    translatedCount,
    failed
  );
  recordStep(steps, "backfill-translate", summary, detail);
  return { translated: translatedCount, tokens, viEnglish, ids };
}

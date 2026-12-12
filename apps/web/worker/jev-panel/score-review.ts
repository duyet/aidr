import { mapWithConcurrency } from "../concurrency.js";
import { currentLlmCallRunId } from "../llm/call-log.js";
import type { Env } from "../types.js";
import { buildJevVerdictRow, recordJevPanelVerdict } from "./audit.js";
import {
  type JevPanelFailMode,
  type JevPanelPurpose,
  resolveJevPanelWorkflowConfig,
} from "./config.js";
import { type JevPanelResult, runJevPanel } from "./core.js";
import { createJevJudgeExecutor } from "./executor.js";

const JEV_PANEL_DEFAULT_ITEM_BUDGET_MS = 40_000;

const JEV_PANEL_MAX_JUDGE_TIMEOUT_MS = 25_000;

const JEV_PANEL_CONCURRENCY = 2;

export const JEV_PANEL_MAX_ITEMS_PER_STEP = 10;

const JEV_PANEL_MEMO_LIMIT = 512;

export type JevReviewOutcomeKind =
  /** `JEV_PANEL_ENABLED` is not set. The pre-existing path, unchanged. */
  | "disabled"
  /** Enabled, but the config cannot supply a usable diverse panel. */
  | "misconfigured"
  /** Reused a memoized panel result for this run/decision identity. */
  | "replayed"
  /** Panel reached quorum and did not lower the score. */
  | "unchanged"
  /** Panel reached quorum and lowered the relevance ceiling. */
  | "demoted"
  /** Panel reached quorum and voted against publication. */
  | "opposed"
  /** No decision; the primary score was kept (`JEV_PANEL_FAIL_MODE=open`). */
  | "degraded_open"
  /** No decision; relevance forced to 0 (`JEV_PANEL_FAIL_MODE=closed`). */
  | "degraded_closed"
  /** The panel itself threw. The primary score was kept. */
  | "error";

export interface JevScoreReviewOutcome {
  readonly kind: JevReviewOutcomeKind;
  readonly reason: string;
  readonly recommendation: string | null;
  readonly quorumReached: boolean;
  readonly idempotencyKey: string | null;
  readonly relevanceBefore: number;
  readonly relevanceAfter: number;
  readonly category: string | null;
  readonly categoryApplied: boolean;
}

export interface JevScoreItem {
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  readonly source: string;
}

interface MemoEntry {
  readonly panel: JevPanelResult;
  readonly appliedRelevance: number;
  readonly category: string | null;
}

type ReviewedRow =
  | { readonly id: string; readonly from: "memo"; readonly entry: MemoEntry }
  | {
      readonly id: string;
      readonly from: "panel";
      readonly relevance: number;
      readonly category: string | null;
      readonly outcome: JevScoreReviewOutcome;
    };

const panelMemo = new Map<string, MemoEntry>();

export function resetJevScoreReviewMemo(): void {
  panelMemo.clear();
}

function memoize(key: string, entry: MemoEntry): void {
  panelMemo.delete(key);
  panelMemo.set(key, entry);
  while (panelMemo.size > JEV_PANEL_MEMO_LIMIT) {
    const oldest = panelMemo.keys().next();
    if (oldest.done) break;
    panelMemo.delete(oldest.value);
  }
}

function contentTag(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function memoKey(runId: string, item: JevScoreItem): string {
  return [
    runId,
    item.id,
    contentTag(`${item.title}\u0000${item.summary ?? ""}\u0000${item.source}`),
  ].join("\u0000");
}

function boundedBudget(env: Env): number {
  const parsed = Number((env.JEV_PANEL_BUDGET_MS ?? "").trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return JEV_PANEL_DEFAULT_ITEM_BUDGET_MS;
  }
  return Math.min(Math.floor(parsed), 5 * JEV_PANEL_DEFAULT_ITEM_BUDGET_MS);
}

function categoryAllowed(env: Env): boolean {
  return (env.JEV_PANEL_APPLY_CATEGORY ?? "").trim().toLowerCase() === "1";
}

function baseOutcome(
  kind: JevReviewOutcomeKind,
  reason: string,
  relevance: number
): JevScoreReviewOutcome {
  return {
    kind,
    reason,
    recommendation: null,
    quorumReached: false,
    idempotencyKey: null,
    relevanceBefore: relevance,
    relevanceAfter: relevance,
    category: null,
    categoryApplied: false,
  };
}

function applyPanel(
  panel: JevPanelResult,
  failMode: JevPanelFailMode,
  relevance: number,
  allowCategory: boolean,
  categoryOptions: readonly string[]
): {
  relevance: number;
  category: string | null;
  outcome: JevScoreReviewOutcome;
} {
  const aggregate = panel.finalAggregate;
  const common = {
    recommendation: panel.recommendation,
    quorumReached: aggregate.quorumReached,
    idempotencyKey: panel.idempotencyKey,
    relevanceBefore: relevance,
  };

  if (panel.recommendation === "human_review") {
    const reasons = aggregate.unresolvedReasons.join(",") || "unresolved";
    if (failMode === "closed") {
      return {
        relevance: 0,
        category: null,
        outcome: {
          ...common,
          kind: "degraded_closed",
          reason: `panel unresolved (${reasons}); fail mode closed`,
          relevanceAfter: 0,
          category: null,
          categoryApplied: false,
        },
      };
    }
    return {
      relevance,
      category: null,
      outcome: {
        ...common,
        kind: "degraded_open",
        reason: `panel unresolved (${reasons}); fail mode open`,
        relevanceAfter: relevance,
        category: null,
        categoryApplied: false,
      },
    };
  }

  const categoryTied = aggregate.unresolvedReasons.includes("category_tie");
  const category =
    allowCategory && !categoryTied && aggregate.category !== null
      ? (categoryOptions.find((option) => option === aggregate.category) ??
        null)
      : null;

  if (panel.recommendation === "oppose") {
    return {
      relevance: 0,
      category,
      outcome: {
        ...common,
        kind: "opposed",
        reason: "panel voted against publication; relevance forced to 0",
        relevanceAfter: 0,
        category,
        categoryApplied: category !== null,
      },
    };
  }

  if (aggregate.score === null) {
    return {
      relevance,
      category,
      outcome: {
        ...common,
        kind: "unchanged",
        reason: "panel reached quorum without a mean score",
        relevanceAfter: relevance,
        category,
        categoryApplied: category !== null,
      },
    };
  }

  const next = Math.min(relevance, aggregate.score);
  return {
    relevance: next,
    category,
    outcome: {
      ...common,
      kind: next < relevance ? "demoted" : "unchanged",
      reason:
        next < relevance
          ? `panel relevance ceiling ${aggregate.score} below primary ${relevance}`
          : "panel did not lower the primary relevance",
      relevanceAfter: next,
      category,
      categoryApplied: category !== null,
    },
  };
}

export interface JevScoreReviewRequest {
  readonly items: readonly JevScoreItem[];
  readonly relevanceById: ReadonlyMap<string, number>;
  readonly categoryOptions: readonly string[];
}

export type JevScoreReviewResult = ReadonlyMap<string, JevScoreReviewOutcome>;

export interface JevScoreReviewSummary {
  readonly outcomes: JevScoreReviewResult;
  readonly configReason: string;
  readonly configEnabled: boolean;
  readonly failMode: JevPanelFailMode;
}

/**
 * Run the panel over already-scored items. Never throws: a panel problem is
 * reported through the returned outcome, and the caller keeps its primary rows.
 */
export async function reviewScoredItemsWithJevPanel(
  env: Env,
  request: JevScoreReviewRequest
): Promise<JevScoreReviewSummary> {
  const config = resolveJevPanelWorkflowConfig(env, request.categoryOptions);
  const outcomes = new Map<string, JevScoreReviewOutcome>();
  const summaryBase = {
    configReason: config.reason,
    configEnabled: config.enabled,
    failMode: config.failMode,
  };

  if (!config.enabled) {
    return { outcomes, ...summaryBase };
  }

  if (!config.panel) {
    const kind: JevReviewOutcomeKind = "misconfigured";
    for (const item of request.items) {
      const relevance = request.relevanceById.get(item.id);
      if (relevance === undefined) continue;
      outcomes.set(
        item.id,
        baseOutcome(kind, `panel unusable: ${config.reason}`, relevance)
      );
    }
    return { outcomes, ...summaryBase };
  }

  const panel = config.panel;
  const chains = new Map<string, readonly string[]>(
    panel.judges.map((slot, index) => [slot.id, config.chains[index] ?? []])
  );
  const allowCategory = categoryAllowed(env);
  const runId = currentLlmCallRunId() ?? "no-run";

  const budgetMs = boundedBudget(env);
  const reviewed = await mapWithConcurrency(
    request.items
      .filter((item) => request.relevanceById.has(item.id))
      .slice(0, JEV_PANEL_MAX_ITEMS_PER_STEP),
    JEV_PANEL_CONCURRENCY,
    async (item): Promise<ReviewedRow | null> => {
      const relevance = request.relevanceById.get(item.id);
      if (relevance === undefined) return null;

      const key = memoKey(runId, item);
      const memo = panelMemo.get(key);
      if (memo) return { id: item.id, from: "memo", entry: memo };

      const fallback = (): ReviewedRow => ({
        id: item.id,
        from: "panel",
        relevance,
        category: null,
        outcome: baseOutcome(
          "error",
          "panel threw; primary score kept",
          relevance
        ),
      });

      try {
        const result = await runJevPanel({
          panel,
          subject: {
            id: item.id,
            untrustedContent: JSON.stringify({
              title: item.title,
              summary: item.summary ?? "",
              source: item.source,
            }),
            version: runId,
          },
          execute: createJevJudgeExecutor(env, {
            chains,
            categoryOptions: request.categoryOptions,
            timeoutMs: JEV_PANEL_MAX_JUDGE_TIMEOUT_MS,
            deadlineMs: Date.now() + budgetMs,
          }),
        });
        const applied = applyPanel(
          result,
          config.failMode,
          relevance,
          allowCategory,
          request.categoryOptions
        );
        const entry: MemoEntry = {
          panel: result,
          appliedRelevance: applied.relevance,
          category: applied.category,
        };
        memoize(key, entry);
        await recordJevPanelVerdict(
          env,
          buildJevVerdictRow(result, {
            runId,
            purpose: "score",
            outcomeKind: applied.outcome.kind,
            outcomeReason: applied.outcome.reason,
            relevanceBefore: relevance,
            relevanceAfter: applied.relevance,
            category: applied.category,
          })
        );
        return {
          id: item.id,
          from: "panel",
          relevance: applied.relevance,
          category: applied.category,
          outcome: applied.outcome,
        };
      } catch (error) {
        console.error("jev panel review failed:", error);
        return fallback();
      }
    }
  );

  for (const row of reviewed) {
    if (!row) continue;
    if (row.from === "memo") {
      const memo = row.entry;
      outcomes.set(row.id, {
        kind: "replayed",
        reason: "reused the memoized panel result for this run and item",
        recommendation: memo.panel.recommendation,
        quorumReached: memo.panel.finalAggregate.quorumReached,
        idempotencyKey: memo.panel.idempotencyKey,
        relevanceBefore:
          request.relevanceById.get(row.id) ?? memo.appliedRelevance,
        relevanceAfter: memo.appliedRelevance,
        category: memo.category,
        categoryApplied: memo.category !== null,
      });
      continue;
    }
    outcomes.set(row.id, row.outcome);
  }

  return { outcomes, ...summaryBase };
}

export function jevPanelRelevance(
  primary: number,
  outcome: JevScoreReviewOutcome | undefined
): number {
  if (!outcome) return primary;
  return Math.min(primary, Math.max(0, Math.min(1, outcome.relevanceAfter)));
}

export interface JevPanelGateRequest {
  readonly purpose: JevPanelPurpose;
  readonly subjectId: string;
  readonly content: Readonly<Record<string, string>>;
  readonly primary: number;
}

export async function runJevPanelGate(
  env: Env,
  request: JevPanelGateRequest
): Promise<JevScoreReviewOutcome | null> {
  const config = resolveJevPanelWorkflowConfig(env, [], request.purpose);
  if (!config.enabled) return null;
  if (!config.panel) {
    return baseOutcome(
      "misconfigured",
      `panel unusable: ${config.reason}`,
      request.primary
    );
  }
  const panel = config.panel;
  const runId = currentLlmCallRunId() ?? "no-run";
  try {
    const result = await runJevPanel({
      panel,
      subject: {
        id: request.subjectId,
        untrustedContent: JSON.stringify(request.content),
        version: runId,
      },
      execute: createJevJudgeExecutor(env, {
        chains: new Map(
          panel.judges.map((slot, index) => [
            slot.id,
            config.chains[index] ?? [],
          ])
        ),
        categoryOptions: [],
        timeoutMs: JEV_PANEL_MAX_JUDGE_TIMEOUT_MS,
        deadlineMs: Date.now() + boundedBudget(env),
      }),
    });
    const applied = applyPanel(
      result,
      config.failMode,
      request.primary,
      false,
      []
    );
    await recordJevPanelVerdict(
      env,
      buildJevVerdictRow(result, {
        runId,
        purpose: request.purpose,
        outcomeKind: applied.outcome.kind,
        outcomeReason: applied.outcome.reason,
        relevanceBefore: request.primary,
        relevanceAfter: applied.relevance,
        category: null,
      })
    );
    return applied.outcome;
  } catch (error) {
    console.error("jev panel gate failed:", error);
    return baseOutcome(
      "error",
      "panel threw; primary value kept",
      request.primary
    );
  }
}

import type { WorkflowStep } from "cloudflare:workers";
import type { RunStepInfo } from "../run-stats.js";
import type { FetchedItem } from "../sources/types.js";
import type { Env } from "../types.js";
import type { IngestMode } from "./mode.js";

export interface IngestContext {
  step: WorkflowStep;
  env: Env;
  runId: string;
  steps: RunStepInfo[];
  mode: IngestMode;
}

export const RELEVANCE_THRESHOLD = 0.4;
export const RANK_RECOMPUTE_WINDOW_SEC = 72 * 60 * 60;
export const SINCE_WINDOW_SEC = 26 * 60 * 60;
export const MERGE_LOOKBACK_SEC = RANK_RECOMPUTE_WINDOW_SEC;
export const MERGE_CANDIDATE_LIMIT = 300;

export const BACKFILL_TRANSLATE_STEP = {
  retries: { limit: 0, delay: 0 },
  timeout: "5 minutes",
} as const;

export const LLM_STEP = {
  retries: { limit: 0, delay: 0 },
  timeout: "5 minutes",
} as const;

export const TLDR_STEP = {
  retries: { limit: 1, delay: 10_000 },
  timeout: "4 minutes",
} as const;

export interface SourceRow {
  id: string;
  type: string;
  config: string;
  enabled: number;
}

export interface NewRow {
  id: string;
  source: SourceRow;
  item: FetchedItem;
}
